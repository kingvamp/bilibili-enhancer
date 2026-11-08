// 快捷收藏只在入口读取启用设置，列表变化复用 FilterEngine 的共享通知。
import { Module } from '../types';
import { STORAGE_KEYS } from '../constants';
import { FilterEngine } from '../services/FilterEngine';
import { ThumbnailFavButton } from './favorite/ThumbnailFavButton';
import { ToolbarFavButton } from './favorite/ToolbarFavButton';

export const OneClickFavoriteModule: Module = {
    init: () => {
        chrome.storage.sync.get([STORAGE_KEYS.ONE_CLICK_FAVORITE], (result) => {
            if (!(result[STORAGE_KEYS.ONE_CLICK_FAVORITE] ?? true)) return;
            const thumbnails = new ThumbnailFavButton();
            // 工具栏按钮在构造时注册，由 ToolbarManager 负责挂载。
            new ToolbarFavButton();
            thumbnails.process();
            FilterEngine.getInstance().onMutation(() => {
                if (!chrome.runtime?.id) return;
                thumbnails.process();
            });
        });
    }
};
