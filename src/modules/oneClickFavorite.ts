// 快捷收藏只在入口读取启用设置，列表变化复用 FilterEngine 的共享通知。
import { Module } from '../types';
import { STORAGE_KEYS } from '../constants';
import { FilterEngine } from '../services/FilterEngine';
import { ThumbnailFavButton } from './favorite/ThumbnailFavButton';
import { ToolbarFavButton } from './favorite/ToolbarFavButton';
import { extensionContext } from '../services/extensionContext';

export const OneClickFavoriteModule: Module = {
    init: async () => {
        if (!extensionContext.isActive()) return;
        try {
            const result = await chrome.storage.sync.get([STORAGE_KEYS.ONE_CLICK_FAVORITE]);
            if (!extensionContext.isActive()) return;
            if (!(result[STORAGE_KEYS.ONE_CLICK_FAVORITE] ?? true)) return;
            const thumbnails = new ThumbnailFavButton();
            // 工具栏按钮在构造时注册，由 ToolbarManager 负责挂载。
            new ToolbarFavButton();
            thumbnails.process();
            FilterEngine.getInstance().onMutation(() => {
                if (!extensionContext.isActive()) return;
                thumbnails.process();
            });
        } catch (error) {
            if (extensionContext.isInvalidationError(error)) return;
            console.error('[OneClickFavorite] 读取快捷收藏设置失败:', error);
        }
    }
};
