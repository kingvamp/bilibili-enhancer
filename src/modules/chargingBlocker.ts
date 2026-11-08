/**
 * 充电视频模块：连接设置、状态服务、扫描器和视觉层。
 * 扫描及风控订阅只启动一次，模式切换仅重新应用当前卡片效果。
 */
import { Module } from '../types';
import { STORAGE_KEYS } from '../constants';
import { FilterEngine } from '../services/FilterEngine';
import { ChargingService } from './charging/ChargingService';
import { ChargingUI } from './charging/ChargingUI';
import { ChargingScanner } from './charging/ChargingScanner';
import { readChargingMode } from './charging/settings';

const service = ChargingService.getInstance();
const ui = new ChargingUI();
const scanner = new ChargingScanner(service, ui);

export const ChargingBlockerModule: Module = {
  init: () => {
    ui.injectStyle();
    service.onBlock(() => {
      ui.showToast('已触发 B 站风控，充电视频拦截部分功能将暂停 10 分钟以保护账号安全。');
    });

    chrome.storage.sync.get([STORAGE_KEYS.HIDE_CHARGING], (result) => {
      scanner.updateMode(readChargingMode(result[STORAGE_KEYS.HIDE_CHARGING]));
      scanner.start();
    });

    chrome.storage.onChanged.addListener((changes, area) => {
      if (area !== 'sync' || !changes[STORAGE_KEYS.HIDE_CHARGING]) return;
      scanner.updateMode(readChargingMode(changes[STORAGE_KEYS.HIDE_CHARGING].newValue));
      ui.clearVisuals();
      FilterEngine.getInstance().reprocess();
    });
  }
};