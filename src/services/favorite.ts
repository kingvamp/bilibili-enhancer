// 统一执行快捷收藏，并通过 DataCenter 和订阅事件同步卡片及播放页状态。
import type { LocalData } from '../types/storage';
import { BILIBILI_API, STORAGE_KEYS } from '../constants';
import { VideoDataCenter } from './DataCenter';
import { bvToAv } from '../bilibili';
import { extensionContext } from './extensionContext';

export class FavoriteService {
    private static instance: FavoriteService;
    private defaultFolderId: string | null = null;
    private listeners: Set<(bvid: string) => void> = new Set();

    private constructor() {
        extensionContext.onInvalidated(() => this.listeners.clear());
        void this.loadFolderCache();
    }

    /** 读取本地收藏夹，失效后的旧读取结果不再进入内存。 */
    private async loadFolderCache(): Promise<void> {
        if (!extensionContext.isActive()) return;
        try {
            const res = await chrome.storage.local.get([STORAGE_KEYS.DEFAULT_FAV_FOLDER_ID]);
            if (!extensionContext.isActive()) return;
            if (res[STORAGE_KEYS.DEFAULT_FAV_FOLDER_ID]) {
                this.defaultFolderId = res[STORAGE_KEYS.DEFAULT_FAV_FOLDER_ID] as string | null;
            }
        } catch (error) {
            if (extensionContext.isInvalidationError(error)) return;
            console.error('[FavoriteService] 读取默认收藏夹失败:', error);
        }
    }

    public static getInstance(): FavoriteService {
        if (!FavoriteService.instance) {
            FavoriteService.instance = new FavoriteService();
        }
        return FavoriteService.instance;
    }

    /** 数量与快捷收藏共用当前账号的列表请求，角标只统计默认收藏夹。 */
    private async fetchFolders(): Promise<{id: number; title: string; media_count: number}[]> {
        extensionContext.assertActive();
        const get = async (url: string) => {
            const response = await fetch(url, {
                credentials: 'include', cache: 'no-store', signal: extensionContext.signal
            });
            if (!response.ok) throw new Error('HTTP ' + response.status);
            const result = await response.json();
            extensionContext.assertActive();
            if (result.code === -101) return null;
            if (result.code !== 0 || !result.data) throw new Error('收藏接口异常 ' + result.code);
            return result.data;
        };
        const nav = await get(BILIBILI_API.NAV);
        if (!nav?.isLogin) return [];
        const data = await get(BILIBILI_API.FAVORITE_FOLDERS + '?up_mid=' + nav.mid + '&type=2');
        if (!data) return [];
        if (!Array.isArray(data.list)) throw new Error('收藏夹列表格式错误');
        return data.list;
    }

    public async getDefaultFolderCount(): Promise<number> {
        const folder = (await this.fetchFolders()).find(f => f.title === '默认收藏夹');
        if (!folder) return 0;
        if (!Number.isSafeInteger(folder.media_count) || folder.media_count < 0) {
            throw new Error('默认收藏夹数量无效');
        }
        return folder.media_count;
    }

    public getCsrf(): string | undefined {
        return (document.cookie.match(/bili_jct=([^;]+)/) || [])[1];
    }

    /**
     * 获取用户默认收藏夹 ID
     */
    public async getDefaultFolderId(): Promise<string | null> {
        extensionContext.assertActive();
        if (this.defaultFolderId) return this.defaultFolderId;

        try {
            const folders = await this.fetchFolders();
            if (folders.length) {
                const defaultFolder = folders.find(f => f.title === '默认收藏夹') || folders[0];
                if (defaultFolder) {
                    this.defaultFolderId = defaultFolder.id.toString();
                    chrome.storage.local.set({ [STORAGE_KEYS.DEFAULT_FAV_FOLDER_ID]: this.defaultFolderId } satisfies Partial<LocalData>).catch(error => {
                        if (extensionContext.isInvalidationError(error)) return;
                        console.error('[FavoriteService] 保存默认收藏夹失败:', error);
                    });
                    return this.defaultFolderId;
                }
            }
            return null;
        } catch (err) {
            if (extensionContext.isInvalidationError(err)) throw err;
            console.error('[FavoriteService] Failed to fetch folder:', err);
            return null;
        }
    }

    /**
     * 执行收藏操作，成功后先更新对应视频缓存，再通知界面刷新。
     */
    public async doFavorite(bvid: string): Promise<boolean> {
        extensionContext.assertActive();
        const aid = bvToAv(bvid);
        if (!aid || aid === bvid) throw new Error('获取 AID 失败');
        const folderId = await this.getDefaultFolderId();
        extensionContext.assertActive();
        if (!folderId) throw new Error('无法获取收藏夹');

        const csrf = this.getCsrf();
        if (!csrf) throw new Error('未授权 (未登录或 CSRF 缺失)');

        const url = 'https://api.bilibili.com/x/v3/fav/resource/deal';
        const body = new URLSearchParams({
            rid: aid,
            type: '2',
            add_media_ids: folderId,
            csrf: csrf
        });

        const res = await fetch(url, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/x-www-form-urlencoded',
                'Referer': 'https://www.bilibili.com/'
            },
            body: body.toString(),
            credentials: 'include',
            signal: extensionContext.signal
        });

        const data = await res.json();
        extensionContext.assertActive();
        if (data.code === 0 || data.code === 11007) {
            VideoDataCenter.setRelation(bvid, { fav: true });
            this.notify(bvid);
            return true;
        } else {
            throw new Error(data.message || `API错误(${data.code})`);
        }
    }

    /** 订阅收藏成功事件，接收发生变化的视频 BV 号。 */
    public subscribe(callback: (bvid: string) => void) {
        if (!extensionContext.isActive()) return () => {};
        this.listeners.add(callback);
        return () => this.listeners.delete(callback);
    }

    /** 通知订阅方刷新对应视频。 */
    private notify(bvid: string) {
        if (!extensionContext.isActive()) return;
        this.listeners.forEach(cb => cb(bvid));
    }

    /**
     * 检查是否已收藏 (复用 ApiService)
     */
    public async checkIsFavorited(bvid: string): Promise<boolean> {
        extensionContext.assertActive();
        const relation = await VideoDataCenter.getVideoRelation(bvid);
        extensionContext.assertActive();
        return !!relation?.fav;
    }
}
