// 四类筛选共用的处理方式与初始值，供筛选引擎、控件和设置迁移使用。
export type FilterMode = 'hide' | 'dim' | 'mask' | 'off';

export const DEFAULT_FILTER_MODE: FilterMode = 'hide';
export const DEFAULT_CHARGING_FILTER_ENABLED = true;

// 仅供后台一次性迁移，运行中的筛选模块不再读取旧处理方式。
export const LEGACY_FILTER_KEYS = {
    CHARGING_MODE: 'hide_charging_videos',
    DURATION_MODE: 'duration_filter_mode'
};

/** 未设置时使用默认隐藏；无效配置明确报错，不解释成另一种处理方式。 */
export function readFilterMode(value: unknown): FilterMode {
    if (value === undefined) return DEFAULT_FILTER_MODE;
    if (value === 'hide' || value === 'dim' || value === 'mask' || value === 'off') return value;
    throw new Error('筛选处理方式无效');
}
