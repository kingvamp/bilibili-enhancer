// 后台统一迁移筛选设置；多个页面共用一次操作，完成后才启动筛选模块。
import type { SyncSettings } from '../types/storage';
import { STORAGE_KEYS } from '../constants';
import { DEFAULT_CHARGING_FILTER_ENABLED, DEFAULT_FILTER_MODE, LEGACY_FILTER_KEYS } from '../constants/filters';

let initialization: Promise<void> | null = null;

/** 保留旧充电条件的启用含义；旧独立处理方式不影响新的全局默认值。 */
function chargingEnabledFromLegacy(value: unknown): boolean {
    if (value === undefined) return DEFAULT_CHARGING_FILTER_ENABLED;
    if (typeof value === 'boolean') return value;
    if (value === 'off') return false;
    if (value === 'mask' || value === 'hide') return true;
    throw new Error('旧充电筛选设置无效，无法迁移');
}

/** 只补充尚未建立的新字段，不覆盖用户已经保存的条件和共用处理方式。 */
async function migrateSettings(): Promise<void> {
    const legacyKeys = Object.values(LEGACY_FILTER_KEYS);
    const values = await chrome.storage.sync.get([
        STORAGE_KEYS.FILTER_MODE, STORAGE_KEYS.CHARGING_FILTER_ENABLE, ...legacyKeys
    ]);
    const updates: Partial<SyncSettings> = {};
    if (values[STORAGE_KEYS.FILTER_MODE] === undefined) {
        updates[STORAGE_KEYS.FILTER_MODE] = DEFAULT_FILTER_MODE;
    }
    if (values[STORAGE_KEYS.CHARGING_FILTER_ENABLE] === undefined) {
        updates[STORAGE_KEYS.CHARGING_FILTER_ENABLE] = chargingEnabledFromLegacy(values[LEGACY_FILTER_KEYS.CHARGING_MODE]);
    }
    if (Object.keys(updates).length) await chrome.storage.sync.set(updates);
    // 先提交新设置再移除旧字段；失败重试时已保存的新配置保持不变。
    const obsolete = legacyKeys.filter(key => key in values);
    if (obsolete.length) await chrome.storage.sync.remove(obsolete);
}

/** 后台合并并发初始化；失败交由请求方显示，下一次显式初始化可以重试。 */
export function initializeFilterSettings(): Promise<void> {
    if (!initialization) {
        initialization = migrateSettings().catch(error => {
            initialization = null;
            throw error;
        });
    }
    return initialization;
}
