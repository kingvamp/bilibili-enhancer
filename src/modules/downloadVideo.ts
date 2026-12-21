// 播放页下载指令入口；上下文失效后停止旧按钮及未完成提示。
import { Module } from '../types';
import { extensionContext } from '../services/extensionContext';
import { showToast } from '../utils/toast';
import { DOM_IDS, STORAGE_KEYS } from '../constants';
import { ToolbarManager } from '../services/toolbarManager';
import { ICONS } from '../constants/icons';


// --- 类型定义 ---
interface VideoState {
    bvid: string | null;
    p: number;
}

let isEnabled = false;

// --- 核心逻辑 ---
function getCurrentState(): VideoState {
    const params = new URLSearchParams(window.location.search);
    let bvid = params.get('bvid');
    if (!bvid) {
        const match = window.location.pathname.match(/(BV\w+)/i);
        if (match) bvid = match[1];
    }
    let p = params.get('p') || '1';
    return { bvid, p: parseInt(p) };
}

async function startDownload() {
    if (!extensionContext.isActive()) return;
    const state = getCurrentState();
    if (!state.bvid) {
        showToast('❌ 无法获取BV号，请检查视频页面URL');
        return;
    }

    try {
        const videoUrl = `https://www.bilibili.com/video/${state.bvid}/?p=${state.p}`;
        const specialCommand = `Enhancer_Download||${videoUrl}`;
        await navigator.clipboard.writeText(specialCommand);
        if (!extensionContext.isActive()) return;
        showToast('✅ 指令已复制到剪贴板');
    } catch (err: any) {
        if (extensionContext.isInvalidationError(err)) return;
        showToast(`❌ 操作出错: ${err.message || err.toString()}`);
    }
}

function renderButton(container: HTMLElement) {
    if (!extensionContext.isActive()) return;
    if (!isEnabled) {
        container.style.display = 'none';
        return;
    }
    container.style.display = 'inline-flex';

    if (container.dataset.rendered === 'true') return;
    container.dataset.rendered = 'true';

    container.innerHTML = `${ICONS.DOWNLOAD}<span style="padding-top: 1px;">下载</span>`;
    container.addEventListener('click', startDownload, { signal: extensionContext.signal });
}

export const VideoDownloadModule: Module = {
    init: () => {
        if (!extensionContext.isActive()) return;
        chrome.storage.sync.get([STORAGE_KEYS.DOWNLOAD_VIDEO], (result) => {
            const error = chrome.runtime.lastError;
            if (error) {
                if (!extensionContext.isInvalidationError(error)) console.error('[VideoDownload] 读取设置失败:', error.message);
                return;
            }
            if (!extensionContext.isActive()) return;
            isEnabled = (result[STORAGE_KEYS.DOWNLOAD_VIDEO] !== undefined ? result[STORAGE_KEYS.DOWNLOAD_VIDEO] : false) as boolean;
        });

        chrome.storage.onChanged.addListener((changes) => {
            if (!extensionContext.isActive()) return;
            if (changes[STORAGE_KEYS.DOWNLOAD_VIDEO]) {
                isEnabled = changes[STORAGE_KEYS.DOWNLOAD_VIDEO].newValue as boolean;
                ToolbarManager.getInstance().refresh();
            }
        });

        ToolbarManager.getInstance().register({
            id: DOM_IDS.VIDEO_DOWNLOAD_BTN,
            order: 30,
            render: renderButton
        });
    }
};