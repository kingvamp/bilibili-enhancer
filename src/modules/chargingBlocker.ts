/**
 * 充电视频模块：连接设置、状态服务、扫描器和视觉层。
 * 扫描及风控订阅只启动一次；本模块只控制充电条件，共用处理方式由引擎决定。
 */
import { Module } from '../types';
import { STORAGE_KEYS } from '../constants';
import { DEFAULT_CHARGING_FILTER_ENABLED } from '../constants/filters';
import { FilterEngine } from '../services/FilterEngine';
import { extensionContext } from '../services/extensionContext';
import { ChargingService } from './charging/ChargingService';
import { ChargingUI } from './charging/ChargingUI';
import { ChargingScanner } from './charging/ChargingScanner';

export const ChargingBlockerModule: Module = {
  init: () => {
    if (!extensionContext.isActive()) return;
    const service = ChargingService.getInstance();
    const ui = new ChargingUI();
    const scanner = new ChargingScanner(service, ui);
    ui.injectStyle();
    service.onBlock(() => {
      ui.showToast('已触发 B 站风控，充电视频拦截部分功能将暂停 10 分钟以保护账号安全。');
    });

    let changedDuringLoad = false;
    const onChanged = (changes: Record<string, chrome.storage.StorageChange>, area: string) => {
      if (!extensionContext.isActive() || area !== 'sync' || !changes[STORAGE_KEYS.CHARGING_FILTER_ENABLE]) return;
      changedDuringLoad = true;
      scanner.updateEnabled(!!(changes[STORAGE_KEYS.CHARGING_FILTER_ENABLE].newValue ?? DEFAULT_CHARGING_FILTER_ENABLED));
      ui.clearVisuals();
      FilterEngine.getInstance().reprocess();
    };
    chrome.storage.onChanged.addListener(onChanged);
    extensionContext.onInvalidated(() => chrome.storage.onChanged.removeListener(onChanged));

    chrome.storage.sync.get([STORAGE_KEYS.CHARGING_FILTER_ENABLE], (result) => {
      const error = chrome.runtime.lastError;
      if (!extensionContext.isActive() || (error && extensionContext.isInvalidationError(error))) return;
      if (error) {
          console.error('[chargingBlocker] 读取充电筛选设置失败:', error.message);
          return;
      }
      if (!changedDuringLoad) scanner.updateEnabled(!!(result[STORAGE_KEYS.CHARGING_FILTER_ENABLE] ?? DEFAULT_CHARGING_FILTER_ENABLED));
      scanner.start();
    });
  }
};
