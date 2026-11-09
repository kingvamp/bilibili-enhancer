// 互动与下载筛选：复用共享卡片身份及数据订阅，不用网络查询替代本地判断。
import { Module } from '../types';
import { STORAGE_KEYS } from '../constants';
import { VideoDataCenter } from '../services/DataCenter';
import { DownloadHistoryService } from '../services/downloadHistory';
import { FilterEngine } from '../services/FilterEngine';
import { extensionContext } from '../services/extensionContext';

/**
 * 互动状态过滤模块 (Refactored to use FilterEngine)
 */

interface InteractionSettings {
    filterLiked: boolean;
    filterFavorited: boolean;
    filterDownloaded: boolean;
}

const settings: InteractionSettings = {
    filterLiked: false,
    filterFavorited: false,
    filterDownloaded: false
};

/** 按当前设置计算本地下载状态，必要时再查询点赞与收藏。 */
function checkAndApply(card: HTMLElement, bvid: string | null) {
    const engine = FilterEngine.getInstance();
    const history = DownloadHistoryService.getInstance();
    if (!bvid) {
        engine.apply(card, 'interaction', 'off');
        return;
    }
    const identity = engine.getIdentity(card);
    if (settings.filterDownloaded && history.has(bvid)) {
        engine.apply(card, 'interaction', 'hide');
        return;
    }
    if (!settings.filterLiked && !settings.filterFavorited) {
        engine.apply(card, 'interaction', 'off');
        return;
    }
    VideoDataCenter.getVideoRelation(bvid).then(relation => {
        if (!engine.isCurrent(card, identity)) return;
        // 请求期间下载历史或开关可能变化，写入时统一按最新状态计算。
        const hidden = (settings.filterDownloaded && history.has(bvid)) ||
            (settings.filterLiked && relation?.like) || (settings.filterFavorited && relation?.fav);
        engine.apply(card, 'interaction', hidden ? 'hide' : 'off');
    });
}

export const InteractionFilterModule: Module = {
    init: () => {
        if (!extensionContext.isActive()) return;
        const engine = FilterEngine.getInstance();
        const history = DownloadHistoryService.getInstance();
        engine.onScan(checkAndApply);
        history.subscribe(() => {
            if (settings.filterDownloaded) engine.reprocess();
        });
        VideoDataCenter.subscribeRelation(bvid => {
            if (settings.filterLiked || settings.filterFavorited) engine.reprocess(bvid);
        });

        chrome.storage.sync.get([
            STORAGE_KEYS.FILTER_LIKED,
            STORAGE_KEYS.FILTER_FAVORITED,
            STORAGE_KEYS.FILTER_DOWNLOADED
        ], (result) => {
            const error = chrome.runtime.lastError;
            if (!extensionContext.isActive() || (error && extensionContext.isInvalidationError(error))) return;
            if (error) {
                console.error('[interactionFilter] 读取互动筛选设置失败:', error.message);
                return;
            }
            settings.filterLiked = !!result[STORAGE_KEYS.FILTER_LIKED];
            settings.filterFavorited = !!result[STORAGE_KEYS.FILTER_FAVORITED];
            settings.filterDownloaded = !!result[STORAGE_KEYS.FILTER_DOWNLOADED];
            
            // 初始缓存可能已读取完成，立即应用；后续同步由存储订阅通知。
            engine.reprocess();
            if (settings.filterDownloaded) void history.refresh();
        });

        chrome.storage.onChanged.addListener((changes, area) => {
            if (!extensionContext.isActive()) return;
            if (area !== 'sync') return;
            let changed = false;
            if (changes[STORAGE_KEYS.FILTER_LIKED]) {
                settings.filterLiked = !!changes[STORAGE_KEYS.FILTER_LIKED].newValue;
                changed = true;
            }
            if (changes[STORAGE_KEYS.FILTER_FAVORITED]) {
                settings.filterFavorited = !!changes[STORAGE_KEYS.FILTER_FAVORITED].newValue;
                changed = true;
            }
            if (changes[STORAGE_KEYS.FILTER_DOWNLOADED]) {
                settings.filterDownloaded = !!changes[STORAGE_KEYS.FILTER_DOWNLOADED].newValue;
                if (settings.filterDownloaded) void history.refresh();
                changed = true;
            }

            if (changed) engine.reprocess();
        });
    }
};
