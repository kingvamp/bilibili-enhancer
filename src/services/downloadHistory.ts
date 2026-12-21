/**
 * 下载历史服务
 * 负责与本地下载器服务同步历史记录，并提供查询接口
 */

import { STORAGE_KEYS } from '../constants';
import { extensionContext, sendExtensionMessage } from './extensionContext';

export class DownloadHistoryService {
    private static instance: DownloadHistoryService;
    private history: Set<string> = new Set();
    public loadState: 'loading' | 'ready' | 'error' = 'loading';
    private listeners: Set<(history: Set<string>) => void> = new Set();
    private refreshRequest: Promise<void> | null = null;

    private constructor() {
        extensionContext.onInvalidated(() => this.listeners.clear());
        if (!extensionContext.isActive()) return;
        // 同步其他页面、下载完成和清空历史的存储变更。
        chrome.storage.onChanged.addListener((changes, area) => {
            if (!extensionContext.isActive()) return;
            if (area !== 'local' || !changes[STORAGE_KEYS.DOWNLOAD_HISTORY]) return;
            this.history = new Set(changes[STORAGE_KEYS.DOWNLOAD_HISTORY].newValue as string[] | undefined);
            this.loadState = 'ready';
            this.notify();
        });
        void this.loadFromCache();
    }

    public static getInstance(): DownloadHistoryService {
        if (!DownloadHistoryService.instance) {
            DownloadHistoryService.instance = new DownloadHistoryService();
        }
        return DownloadHistoryService.instance;
    }

    /** 读取期间失效则丢弃结果，较晚读取也不能覆盖已收到的存储通知。 */
    private async loadFromCache(): Promise<void> {
        try {
            extensionContext.assertActive();
            const cache = await chrome.storage.local.get([STORAGE_KEYS.DOWNLOAD_HISTORY]);
            if (!extensionContext.isActive() || this.loadState !== 'loading') return;
            const history = cache[STORAGE_KEYS.DOWNLOAD_HISTORY];
            this.history = new Set(Array.isArray(history) ? history : []);
            this.loadState = 'ready';
        } catch (error) {
            if (extensionContext.isInvalidationError(error) || this.loadState !== 'loading') return;
            this.loadState = 'error';
            console.warn('[DownloadHistoryService] 读取下载历史失败:', error);
        }
        this.notify();
    }

    /** 合并本页同时发起的同步；已提交的历史统一由存储变更通知。 */
    public refresh(): Promise<void> {
        if (!extensionContext.isActive()) return Promise.resolve();
        if (this.refreshRequest) return this.refreshRequest;
        this.refreshRequest = this.requestRefresh().finally(() => {
            this.refreshRequest = null;
        });
        return this.refreshRequest;
    }

    /** 写入相同历史不一定触发存储事件；仅在读取失败后重读本地已提交的数据。 */
    public retryCacheRead(): void {
        if (!extensionContext.isActive() || this.loadState !== 'error') return;
        this.loadState = 'loading';
        void this.loadFromCache();
    }

    /** 后台确认同步后结束请求，必要时重读此前读取失败的本地记录。 */
    private async requestRefresh(): Promise<void> {
        try {
            const response = await sendExtensionMessage({ action: 'fetchDownloadHistory' });
            if (!response?.success) throw new Error(response?.error || '后台未确认下载历史同步成功');
            this.retryCacheRead();
        } catch (error) {
            if (extensionContext.isInvalidationError(error)) return;
            console.warn('[DownloadHistoryService] 同步下载历史失败，保留现有记录:', error);
        }
    }

    public has(bvid: string): boolean {
        return this.history.has(bvid);
    }

    public subscribe(callback: (history: Set<string>) => void) {
        if (!extensionContext.isActive()) return () => {};
        this.listeners.add(callback);
        return () => this.listeners.delete(callback);
    }

    private notify() {
        if (!extensionContext.isActive()) return;
        this.listeners.forEach(cb => cb(this.history));
    }
}
