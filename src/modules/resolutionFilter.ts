/**
 * 分辨率筛选：设置与清晰度标签使用同一映射，异步结果仅应用于当前卡片身份。
 * 关联 FilterEngine、VideoDataCenter 与 STORAGE_KEYS。
 */
import { Module } from '../types';
import { STORAGE_KEYS } from '../constants';
import { VideoDataCenter } from '../services/DataCenter';
import { FilterEngine } from '../services/FilterEngine';
import { extensionContext } from '../services/extensionContext';

const RESOLUTION_KEYS = [
    ['8K', STORAGE_KEYS.FILTER_RESOLUTION_8K],
    ['4K', STORAGE_KEYS.FILTER_RESOLUTION_4K],
    ['2K', STORAGE_KEYS.FILTER_RESOLUTION_2K],
    ['1080P', STORAGE_KEYS.FILTER_RESOLUTION_1080P],
    ['720P', STORAGE_KEYS.FILTER_RESOLUTION_720P],
    ['SD', STORAGE_KEYS.FILTER_RESOLUTION_SD]
] as const;
const selectedResolutions = new Set<string>();

/** 查询视频清晰度，响应返回时使用最新设置并确认节点未被复用。 */
function checkAndApply(card: HTMLElement, bvid: string | null) {
    const engine = FilterEngine.getInstance();
    if (!bvid || selectedResolutions.size === 0) {
        engine.setMatch(card, 'resolution', false);
        return;
    }
    const identity = engine.getIdentity(card);
    VideoDataCenter.getVideoInfo(bvid).then(info => {
        if (!engine.isCurrent(card, identity)) return;
        const matched = info?.resolution && selectedResolutions.has(info.resolution.text.toUpperCase());
        engine.setMatch(card, 'resolution', !!matched);
    });
}

export const ResolutionFilterModule: Module = {
    /** 订阅卡片与设置变化，不维护第二套清晰度开关命名。 */
    init: () => {
        if (!extensionContext.isActive()) return;
        const engine = FilterEngine.getInstance();
        engine.onScan(checkAndApply);
        chrome.storage.sync.get(RESOLUTION_KEYS.map(([, key]) => key), result => {
            const error = chrome.runtime.lastError;
            if (!extensionContext.isActive() || (error && extensionContext.isInvalidationError(error))) return;
            if (error) {
                console.error('[resolutionFilter] 读取分辨率筛选设置失败:', error.message);
                return;
            }
            for (const [resolution, key] of RESOLUTION_KEYS) {
                if (result[key]) selectedResolutions.add(resolution);
            }
            engine.reprocess();
        });
        chrome.storage.onChanged.addListener((changes, area) => {
            if (!extensionContext.isActive()) return;
            if (area !== 'sync') return;
            let changed = false;
            for (const [resolution, key] of RESOLUTION_KEYS) {
                if (!changes[key]) continue;
                if (changes[key].newValue) selectedResolutions.add(resolution);
                else selectedResolutions.delete(resolution);
                changed = true;
            }
            if (changed) engine.reprocess();
        });
    }
};
