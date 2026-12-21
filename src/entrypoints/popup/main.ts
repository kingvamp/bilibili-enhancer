// 设置面板绑定及下载历史操作；历史展示复用 DownloadHistoryService 的本地存储订阅。
import { STORAGE_KEYS } from '../../constants';
import { DownloadHistoryService } from '../../services/downloadHistory';

import { extensionContext, saveExtensionSettings, sendExtensionMessage } from '../../services/extensionContext';
import { SYNC_FOLLOW_LIST, type PageMessage } from '../../types/messages';
import type { ToggleKey } from '../../types/storage';

extensionContext.start(new AbortController());

// === 1. 辅助函数 ===
function setupToggle(element: HTMLInputElement | null, key: ToggleKey, defaultValue: boolean = true) {
    if (!element) return;
    chrome.storage.sync.get([key], (result) => {
        const val = (result[key] !== undefined ? result[key] : defaultValue) as boolean;
        element.checked = val;
    });
    element.addEventListener('change', () => {
        void saveExtensionSettings({ [key]: element.checked });
    });
}

// === 2. 获取 DOM 元素 ===

// 常规设置 - 开关
const toggleMs = document.getElementById('toggle-ms') as HTMLInputElement;

// 常规设置 - 封面尺寸 (Radio 组)
const coverRadios = document.querySelectorAll('input[name="cover-size"]');

// 缩略图增强 - 开关
const toggleThumbRes = document.getElementById('toggle-thumb-res') as HTMLInputElement;
const toggleThumbPCount = document.getElementById('toggle-thumb-pcount') as HTMLInputElement;
const toggleThumbDownloaded = document.getElementById('toggle-thumb-downloaded') as HTMLInputElement;
const downloadedCountEl = document.getElementById('downloaded-count') as HTMLElement;
const toggleDownloadVideo = document.getElementById('toggle-download-video') as HTMLInputElement;

// 缩略图增强 - 状态与样式 (Radio 组)
const statusRadios = document.querySelectorAll('input[name="status-mode"]');

// 社交增强
const toggleHighlight = document.getElementById('toggle-highlight') as HTMLInputElement;
const btnUpdate = document.getElementById('btn-force-update') as HTMLButtonElement;

// 下载记录增强
const btnUpdateHistory = document.getElementById('btn-update-history') as HTMLButtonElement;
const btnClearHistory = document.getElementById('btn-clear-history') as HTMLButtonElement;


// === 3. 初始化简单开关 ===
setupToggle(toggleMs, STORAGE_KEYS.MS_DISPLAY);
setupToggle(toggleHighlight, STORAGE_KEYS.HIGHLIGHT);
setupToggle(toggleThumbRes, STORAGE_KEYS.THUMB_RES);
setupToggle(toggleThumbPCount, STORAGE_KEYS.THUMB_PCOUNT);
setupToggle(toggleThumbDownloaded, STORAGE_KEYS.THUMB_DOWNLOADED);
setupToggle(toggleDownloadVideo, STORAGE_KEYS.DOWNLOAD_VIDEO, false);

// === 4. 初始化封面尺寸选择 (Radio) ===
if (coverRadios.length > 0) {
    chrome.storage.sync.get([STORAGE_KEYS.COVER_SIZE], (result) => {
        const val = (result[STORAGE_KEYS.COVER_SIZE] || 'medium') as string;
        coverRadios.forEach((radio) => {
            const r = radio as HTMLInputElement;
            if (r.value === val) r.checked = true;
        });
    });

    coverRadios.forEach((radio) => {
        radio.addEventListener('change', (e) => {
            const target = e.target as HTMLInputElement;
            const size = target.value;
            if (size === 'off' || size === 'small' || size === 'medium' || size === 'large') {
                void saveExtensionSettings({ [STORAGE_KEYS.COVER_SIZE]: size });
            }
        });
    });
}


// === 5. 初始化缩略图状态 (Radio) ===
if (statusRadios.length > 0) {
    chrome.storage.sync.get([STORAGE_KEYS.THUMB_STATUS, STORAGE_KEYS.THUMB_STYLE], (result) => {
        const isEnable = (result[STORAGE_KEYS.THUMB_STATUS] ?? true) as boolean;
        const style = (result[STORAGE_KEYS.THUMB_STYLE] || 'text') as string;

        let targetValue = 'off';
        if (isEnable) {
            targetValue = style === 'triangle' ? 'triangle' : 'text';
        }

        statusRadios.forEach((radio) => {
            const r = radio as HTMLInputElement;
            if (r.value === targetValue) r.checked = true;
        });
    });

    statusRadios.forEach((radio) => {
        radio.addEventListener('change', (e) => {
            const target = e.target as HTMLInputElement;
            const val = target.value;

            if (val === 'off') {
                void saveExtensionSettings({ [STORAGE_KEYS.THUMB_STATUS]: false });
            } else if (val === 'text' || val === 'triangle') {
                void saveExtensionSettings({
                    [STORAGE_KEYS.THUMB_STATUS]: true,
                    [STORAGE_KEYS.THUMB_STYLE]: val
                });
            }
        });
    });
}


// === 6. 初始化强制同步按钮与联动 ===
if (btnUpdate) {
    if (toggleHighlight) {
        chrome.storage.sync.get([STORAGE_KEYS.HIGHLIGHT], (res) => {
            const val = res[STORAGE_KEYS.HIGHLIGHT] !== undefined ? res[STORAGE_KEYS.HIGHLIGHT] : true;
            btnUpdate.style.display = val ? 'flex' : 'none';
        });
        toggleHighlight.addEventListener('change', () => {
            btnUpdate.style.display = toggleHighlight.checked ? 'flex' : 'none';
        });
    }

    btnUpdate.addEventListener('click', () => {
        const originalHTML = btnUpdate.innerHTML;
        btnUpdate.innerText = "请求已发送...";
        btnUpdate.disabled = true;
        btnUpdate.style.cursor = "not-allowed";
        btnUpdate.style.opacity = "0.7";

        chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
            if (tabs[0] && tabs[0].id) {
                void chrome.tabs.sendMessage(tabs[0].id, { action: SYNC_FOLLOW_LIST } satisfies PageMessage)
                    .catch(error => console.error('[Popup] 通知当前页面同步关注列表失败:', error));
            }
        });

        setTimeout(() => {
            btnUpdate.innerHTML = originalHTML;
            btnUpdate.disabled = false;
            btnUpdate.style.cursor = "pointer";
            btnUpdate.style.opacity = "1";
        }, 2000);
    });
}


// === 7. 已下载数量展示与历史操作 ===
/** 只展示已提交的本地记录，读取或清空数量不会触发网络同步。 */
function renderDownloadedCount(count: number) {
    downloadedCountEl.innerText = count > 0 ? `(${count})` : '';
}

const downloadHistory = DownloadHistoryService.getInstance();
downloadHistory.subscribe(history => renderDownloadedCount(history.size));

/** 每次点击只发送一次历史操作；响应仅结束按钮状态，数据以存储通知为准。 */
async function changeDownloadHistory(action: 'fetchDownloadHistory' | 'clearDownloadHistory', button: HTMLButtonElement) {
    const isClear = action === 'clearDownloadHistory';
    const originalHTML = button.innerHTML;
    button.innerText = isClear ? '清理中...' : '同步中...';
    button.disabled = true;
    try {
        const response = await sendExtensionMessage({ action });
        if (!response?.success) throw new Error(response?.error || '后台未确认操作成功');
        downloadHistory.retryCacheRead();
    } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        console.error('[Popup] 下载历史操作失败:', action, error);
        alert(`${isClear ? '清空' : '更新'}失败: ${message}`);
    } finally {
        button.innerHTML = originalHTML;
        button.disabled = false;
    }
}

btnUpdateHistory.addEventListener('click', () => {
    void changeDownloadHistory('fetchDownloadHistory', btnUpdateHistory);
});

btnClearHistory.addEventListener('click', () => {
    if (!confirm('确定要清空插件本地的下载记录缓存吗？\n(注意：这不会删除下载器中的原始记录，下次同步时记录会恢复)')) return;
    void changeDownloadHistory('clearDownloadHistory', btnClearHistory);
});


// === 8. 页脚功能 ===
const versionEl = document.getElementById('app-version');
if (versionEl) {
    const manifest = chrome.runtime.getManifest();
    versionEl.innerText = `v${manifest.version}`;
}

const githubLink = document.getElementById('github-star');
if (githubLink) {
    githubLink.addEventListener('click', () => {
        chrome.tabs.create({ url: 'https://github.com/kingvamp/bilibili-enhancer' });
    });
}
