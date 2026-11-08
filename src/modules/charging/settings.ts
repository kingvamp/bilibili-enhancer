// 统一充电模式的存储读取规则，供筛选面板和 ChargingBlocker 使用。
type ChargingMode = 'off' | 'mask' | 'hide';
const DEFAULT_CHARGING_MODE: ChargingMode = 'hide';

/** 未保存配置时默认隐藏；保留已有布尔值配置的隐藏/关闭含义。 */
export function readChargingMode(value: unknown): ChargingMode {
    if (typeof value === 'boolean') return value ? 'hide' : 'off';
    return (value || DEFAULT_CHARGING_MODE) as ChargingMode;
}
