// 管理毫秒时间显示；设置只订阅一次，播放器 DOM 更换时重新挂载显示元素。
import { Module } from '../types';
import { DOM_IDS, STORAGE_KEYS } from '../constants';
import { FilterEngine } from '../services/FilterEngine';
import { extensionContext } from '../services/extensionContext';

let msEl: HTMLElement | null = null;
let frameId: number | null = null;
let isEnabled = false;

/** 每帧显示当前播放毫秒，元素离开页面后停止刷新。 */
function update(): void {
    if (!extensionContext.isActive() || !msEl?.isConnected) {
        frameId = null;
        return;
    }
    const video = document.querySelector('video');
    if (video) {
        msEl.innerText = (video.currentTime % 1).toFixed(3).substring(1);
    }
    frameId = requestAnimationFrame(update);
}

/** 挂载到当前播放器时间旁，并确保只存在一个刷新循环。 */
function mount(): void {
    if (!isEnabled) return;
    if (!extensionContext.isActive()) {
        stop();
        return;
    }
    const timeWrap = document.querySelector('.bpx-player-ctrl-time-current') ||
                     document.querySelector('.bilibili-player-video-time-now');
    if (!timeWrap) return;
    if (!msEl) {
        msEl = document.createElement('span');
        msEl.id = DOM_IDS.MS_DISPLAY;
        msEl.style.cssText = 'color:#00A1D6; font-size:14px; margin-left:2px; font-weight:bold; width:34px; display:inline-block; text-align:left; font-family:Consolas, monospace;';
    }
    if (timeWrap.nextElementSibling !== msEl) {
        timeWrap.insertAdjacentElement('afterend', msEl);
    }
    if (frameId === null) update();
}

/** 关闭功能时取消刷新并移除显示元素。 */
function stop(): void {
    if (frameId !== null) cancelAnimationFrame(frameId);
    frameId = null;
    msEl?.remove();
}

/** 应用开关状态，DOM 挂载与设置监听分别管理。 */
function applyEnabled(enabled: boolean): void {
    if (!extensionContext.isActive()) return;
    isEnabled = enabled;
    if (isEnabled) mount();
    else stop();
}

export const MillisecondsModule: Module = {
    init: () => {
        if (!extensionContext.isActive()) return;
        extensionContext.onInvalidated(stop);
        FilterEngine.getInstance().onMutation(mount);
        chrome.storage.sync.get([STORAGE_KEYS.MS_DISPLAY], (result) => {
            const error = chrome.runtime.lastError;
            if (error) {
                if (!extensionContext.isInvalidationError(error)) console.error('[Milliseconds] 读取设置失败:', error.message);
                return;
            }
            if (!extensionContext.isActive()) return;
            applyEnabled((result[STORAGE_KEYS.MS_DISPLAY] as boolean | undefined) ?? true);
        });
        chrome.storage.onChanged.addListener((changes, area) => {
            if (area === 'sync' && changes[STORAGE_KEYS.MS_DISPLAY]) {
                applyEnabled(changes[STORAGE_KEYS.MS_DISPLAY].newValue === true);
            }
        });
    }
};
