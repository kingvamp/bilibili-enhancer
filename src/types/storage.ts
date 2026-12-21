// 统一约束设置面板、筛选控件和后台写入的 Chrome Storage 键和值，不改变既有持久化格式。
import { STORAGE_KEYS as K } from '../constants';
import type { FilterMode } from '../constants/filters';
import type { FollowListSnapshot } from '../services/followList';

interface Options {
    [K.COVER_SIZE]: 'off' | 'small' | 'medium' | 'large';
    [K.THUMB_STYLE]: 'text' | 'triangle';
    [K.DURATION_FILTER_MIN]: number;
    [K.DURATION_FILTER_MAX]: number;
    [K.FILTER_MODE]: FilterMode;
}

export type LocalData = {
    [K.DEFAULT_FAV_FOLDER_ID]: string;
    [K.DOWNLOAD_HISTORY]: string[];
    [key: `follow_list_cache:${string}`]: FollowListSnapshot;
};

export type ToggleKey = Exclude<typeof K[keyof typeof K], keyof LocalData | keyof Options>;
export type SyncSettings = Options & Record<ToggleKey, boolean>;
