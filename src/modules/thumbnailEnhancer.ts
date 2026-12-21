// 连接缩略图设置、卡片扫描与状态订阅；下载同步不阻塞界面初始化。
import { Module } from '../types';
import { STORAGE_KEYS } from '../constants';
import { SELECTORS } from '../constants/selectors';
import { FilterEngine } from '../services/FilterEngine';
import { VideoDataCenter } from '../services/DataCenter';
import { DownloadHistoryService } from '../services/downloadHistory';
import { FavoriteService } from '../services/favorite';
import { ThumbnailRenderer } from './thumbnail/ThumbnailRenderer';
import { PageScanner } from './thumbnail/PageScanner';
import { TitleBadgeManager } from './thumbnail/TitleBadge';
import { ThumbnailSettings } from './thumbnail/types';
import { showToast } from '../utils/toast';
import { extensionContext } from '../services/extensionContext';

let isRunning = false;
let lastUrl: string;
let refreshTimer: number | undefined;
const settings: ThumbnailSettings = {
    enableStatus: true,
    enableRes: true,
    enablePCount: true,
    enableDownloaded: true,
    styleMode: 'text'
};

// --- 子模块单例 ---
let renderer: ThumbnailRenderer;
let scanner: PageScanner;
let titleBadge: TitleBadgeManager;

/** 应用角标样式设置。 */
function updateStyles() {
    document.body.classList.remove('bili-thumb-style-text', 'bili-thumb-style-triangle');
    document.body.classList.add(`bili-thumb-style-${settings.styleMode}`);
}

/** 先建立订阅并启动扫描，再异步同步下载历史。 */
function start() {
    if (!extensionContext.isActive() || isRunning) return;
    isRunning = true;
    lastUrl = location.href;

    updateStyles();

    // 1. 初始化固定顺序的角标渲染器
    renderer = new ThumbnailRenderer(settings);

    // 2. 初始化扫描器
    scanner = new PageScanner((el: HTMLElement, bvid: string) => {
        renderer.enqueue(el, bvid);
    });


    // 3. 初始化标题标
    titleBadge = new TitleBadgeManager(settings);

    // 先订阅历史初始化和后续变化，不让同步请求决定界面何时可用。
    const historyService = DownloadHistoryService.getInstance();
    const unsubscribeHistory = historyService.subscribe(() => {
        refreshAll('历史变化刷新');
    });
    const unsubscribeCooldown = VideoDataCenter.onInfoCooldownEnd(() => renderer.refreshAll());
    const unsubscribeFavorite = FavoriteService.getInstance().subscribe((bvid) => {
        if (!extensionContext.isActive()) return;
        showToast('收藏变化刷新');
        renderer.refreshVideo(bvid);
        titleBadge.check();
    });

    // 页面标题变化仍负责 SPA 路由切换后的刷新。
    const titleTag = document.querySelector('title');
    let titleObserver: MutationObserver | null = null;
    if (titleTag) {
        titleObserver = new MutationObserver(() => {
            refreshAll('二级导航切换');
        });
        titleObserver.observe(titleTag, { childList: true });
    }

    // 主标题可能晚于模块启动挂载；只在节点替换时检查，不以固定等待猜测加载时间。
    let mainTitle: Element | null = null;
    const titleSelector = SELECTORS.PLAY_PAGE.MAIN_VIDEO_TITLE.join(', ');
    const checkTitleMount = () => {
        if (!extensionContext.isActive()) return;
        const currentTitle = document.querySelector(titleSelector);
        if (currentTitle === mainTitle) return;
        mainTitle = currentTitle;
        titleBadge.check();
    };
    const unsubscribeTitle = FilterEngine.getInstance().onMutation(checkTitleMount);
    extensionContext.onInvalidated(() => {
        isRunning = false;
        window.clearTimeout(refreshTimer);
        refreshTimer = undefined;
        titleObserver?.disconnect();
        unsubscribeHistory();
        unsubscribeCooldown();
        unsubscribeFavorite();
        unsubscribeTitle();
    });
    scanner.start();
    checkTitleMount();
    void historyService.refresh();
    if (extensionContext.isActive()) showToast('视频增强模块加载完成');

}

export const ThumbnailEnhancerModule: Module = {
    init: () => {
        if (!extensionContext.isActive()) return;
        chrome.storage.sync.get([
            STORAGE_KEYS.THUMB_STATUS,
            STORAGE_KEYS.THUMB_RES,
            STORAGE_KEYS.THUMB_PCOUNT,
            STORAGE_KEYS.THUMB_DOWNLOADED,
            STORAGE_KEYS.THUMB_STYLE
        ], (result) => {
            const error = chrome.runtime.lastError;
            if (error) {
                if (!extensionContext.isInvalidationError(error)) {
                    console.error('[ThumbnailEnhancer] 读取角标设置失败:', error.message);
                }
                return;
            }
            if (!extensionContext.isActive()) return;
            Object.assign(settings, {
                enableStatus: result[STORAGE_KEYS.THUMB_STATUS] ?? true,
                enableRes: result[STORAGE_KEYS.THUMB_RES] ?? true,
                enablePCount: result[STORAGE_KEYS.THUMB_PCOUNT] ?? true,
                enableDownloaded: result[STORAGE_KEYS.THUMB_DOWNLOADED] ?? true,
                styleMode: result[STORAGE_KEYS.THUMB_STYLE] || 'text'
            });

            if (settings.enableStatus || settings.enableRes || settings.enablePCount || settings.enableDownloaded) {
                start();
            }
        });

        // 监听存储变化，动态开关功能
        chrome.storage.onChanged.addListener((changes) => {
            if (!extensionContext.isActive()) return;
            const keys = [
                STORAGE_KEYS.THUMB_STATUS, STORAGE_KEYS.THUMB_RES,
                STORAGE_KEYS.THUMB_PCOUNT, STORAGE_KEYS.THUMB_DOWNLOADED,
                STORAGE_KEYS.THUMB_STYLE
            ];

            if (keys.some(k => changes[k])) {
                if (changes[STORAGE_KEYS.THUMB_STATUS]) settings.enableStatus = changes[STORAGE_KEYS.THUMB_STATUS].newValue as boolean;
                if (changes[STORAGE_KEYS.THUMB_RES]) settings.enableRes = changes[STORAGE_KEYS.THUMB_RES].newValue as boolean;
                if (changes[STORAGE_KEYS.THUMB_PCOUNT]) settings.enablePCount = changes[STORAGE_KEYS.THUMB_PCOUNT].newValue as boolean;
                if (changes[STORAGE_KEYS.THUMB_DOWNLOADED]) settings.enableDownloaded = changes[STORAGE_KEYS.THUMB_DOWNLOADED].newValue as boolean;
                if (changes[STORAGE_KEYS.THUMB_STYLE]) {
                    settings.styleMode = changes[STORAGE_KEYS.THUMB_STYLE].newValue as string;
                    updateStyles();
                }

                if (!isRunning && (settings.enableStatus || settings.enableRes || settings.enablePCount || settings.enableDownloaded)) {
                    start();
                } else if (isRunning) {
                    refreshAll("设置刷新");
                }
            }
        });
    }
};

/** 执行合并后的刷新，失效时不继续更新标题、角标或业务提示。 */
function applyRefresh(reason: string) {
    if (!extensionContext.isActive() || !isRunning) return;
    const currentUrl = location.href;
    // 如果 URL 没变且是由二级导航切换（标题改变）触发的刷新，则认为是冗余触发，跳过
    if (currentUrl === lastUrl && reason === '二级导航切换') {
        return;
    }
    lastUrl = currentUrl;
    showToast(reason);
    renderer.refreshAll();
    titleBadge.check();
}

/** 合并刷新通知，并允许上下文失效时取消尚未执行的任务。 */
function refreshAll(toast: string = '刷新') {
    if (!extensionContext.isActive() || !isRunning) return;
    window.clearTimeout(refreshTimer);
    refreshTimer = window.setTimeout(() => {
        refreshTimer = undefined;
        applyRefresh(toast);
    }, 300);
}