/**
 * 充电视频模块：连接设置、状态服务、扫描器和视觉层。
 * 扫描及风控订阅只启动一次，模式切换仅重新应用当前卡片效果。
 */
import { Module } from '../types';
import { STORAGE_KEYS } from '../constants';
import { FilterEngine, FilterMode } from '../services/FilterEngine';
import { ChargingService } from './charging/ChargingService';
import { ChargingUI } from './charging/ChargingUI';
import { ChargingScanner } from './charging/ChargingScanner';

const service = ChargingService.getInstance();
const ui = new ChargingUI();
const scanner = new ChargingScanner(service, ui);

/** 读取已有配置，保留旧版布尔值对应的隐藏/关闭含义。 */
function readMode(value: unknown): FilterMode {
  if (typeof value === 'boolean') return value ? 'hide' : 'off';
  return (value || 'hide') as FilterMode;
}

export const ChargingBlockerModule: Module = {
  init: () => {
    ui.injectStyle();
    service.onBlock(() => {
      ui.showToast('已触发 B 站风控，充电视频拦截部分功能将暂停 10 分钟以保护账号安全。');
    });

    chrome.storage.sync.get([STORAGE_KEYS.HIDE_CHARGING], (result) => {
      scanner.updateMode(readMode(result[STORAGE_KEYS.HIDE_CHARGING]));
      scanner.start();
    });

    chrome.storage.onChanged.addListener((changes, area) => {
      if (area !== 'sync' || !changes[STORAGE_KEYS.HIDE_CHARGING]) return;
      scanner.updateMode(readMode(changes[STORAGE_KEYS.HIDE_CHARGING].newValue));
      ui.clearVisuals();
      FilterEngine.getInstance().reprocess();
    });
  }
};