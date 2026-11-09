// 播放页封面预览与下载；图片请求经 ApiService 交给后台，错误显式报告。
import { Module } from '../types';
import { COVER_SIZES, STORAGE_KEYS, DOM_IDS } from '../constants';
import { showToast } from '../utils/toast';
import { ToolbarManager } from '../services/toolbarManager';
import { ICONS } from '../constants/icons';
import { ApiService } from '../services/api';
import { extensionContext } from '../services/extensionContext';


function getCoverUrl(): string | null {
    const meta = document.querySelector('meta[property="og:image"]') as HTMLMetaElement;
    if (meta) {
        let url = meta.content;
        if (url.startsWith('http:')) url = url.replace('http:', 'https:');
        if (url.indexOf('@') > -1) url = url.split('@')[0]; // 去除压缩参数
        return url;
    }
    return null;
}

function getBvId(): string {
    const match = window.location.href.match(/(BV\w{10,12})/);
    return match ? match[1] : 'unknown';
}

function sanitizeFileName(name: string): string {
    return name.replace(/[\\/:*?"<>|]/g, '_').trim();
}

/** 下载点击时的封面，有效上下文内统一恢复按钮，失效响应不再触发下载。 */
async function downloadAction(container: HTMLElement) {
    if (!extensionContext.isActive() || container.dataset.loading === 'true') return;
    container.dataset.loading = 'true';
    const textSpan = container.querySelector<HTMLElement>('.bili-cover-text');
    if (textSpan) textSpan.innerText = '下载中...';
    let link: HTMLAnchorElement | null = null;

    try {
        const coverUrl = getCoverUrl();
        if (!coverUrl) throw new Error('未找到封面信息');
        const titleElement = document.querySelector('h1.video-title') || document.title;
        const titleText = (titleElement instanceof HTMLElement ? titleElement.innerText : titleElement) || 'cover';
        const fileName = sanitizeFileName(`${titleText} [${getBvId()}]`) + '.jpg';
        const imageData = await ApiService.fetchImageData(coverUrl);
        if (!extensionContext.isActive()) return;
        link = document.createElement('a');
        link.href = imageData;
        link.download = fileName;
        document.body.appendChild(link);
        link.click();
        showToast('✅ 封面已下载');
    } catch (error) {
        if (extensionContext.isInvalidationError(error)) return;
        console.error('[CoverDownload] 封面下载失败:', error);
        showToast(`❌ 封面下载失败: ${error instanceof Error ? error.message : String(error)}`);
    } finally {
        link?.remove();
        if (extensionContext.isActive()) {
            delete container.dataset.loading;
            if (textSpan) textSpan.innerText = '封面';
        }
    }
}

function getCurrentWidthStyle(): string {
    if (currentSizeKey === 'off') return '0px';
    const size = COVER_SIZES[currentSizeKey];
    return size ? `${size}px` : `${COVER_SIZES.medium}px`;
}

// 当前预览尺寸 Key (默认为 medium)
let currentSizeKey = 'medium';

function renderButton(container: HTMLElement) {
    if (!extensionContext.isActive()) return;
    if (container.dataset.rendered === 'true') return;
    container.dataset.rendered = 'true';

    container.innerHTML = `${ICONS.COVER}<span class="bili-cover-text" style="padding-top: 2px; min-width: 28px;">封面</span>`;

    // 1. 获取或创建全局预览层（直接挂在 body 下，破除 z-index 限制）
    let previewImg = document.getElementById(DOM_IDS.COVER_PREVIEW_IMG) as HTMLImageElement;
    if (!previewImg) {
        previewImg = document.createElement('img');
        previewImg.id = DOM_IDS.COVER_PREVIEW_IMG;
        previewImg.style.cssText = `
            display: none; position: fixed; 
            border-radius: 4px; box-shadow: 0 4px 12px rgba(0,0,0,0.25);
            z-index: 2147483647; background: #fff; padding: 4px; border: 1px solid #e7e7e7;
            transition: width 0.2s ease; pointer-events: none;
        `;
        document.body.appendChild(previewImg);
    }

    const textSpan = container.querySelector('.bili-cover-text') as HTMLElement;
    container.addEventListener('click', () => { void downloadAction(container); }, { signal: extensionContext.signal });

    container.addEventListener('mouseenter', () => {
        if (!extensionContext.isActive()) return;
        if (container.dataset.loading !== 'true') textSpan.innerText = '下载';
        if (currentSizeKey === 'off') return;
        const url = getCoverUrl();
        if (url) {
            previewImg.src = url;
            const widthStyle = getCurrentWidthStyle();
            previewImg.style.width = widthStyle;
            
            // 2. 动态计算位置（在按钮上方居中）
            const rect = container.getBoundingClientRect();
            const width = parseInt(widthStyle);
            const left = rect.left + (rect.width / 2) - (width / 2);
            
            previewImg.style.left = `${left}px`;
            previewImg.style.bottom = `${window.innerHeight - rect.top + 8}px`; // 按钮上方 8px
            previewImg.style.display = 'block';
        }
    }, { signal: extensionContext.signal });

    container.addEventListener('mouseleave', () => {
        if (!extensionContext.isActive()) return;
        if (container.dataset.loading !== 'true') textSpan.innerText = '封面';
        if (previewImg) previewImg.style.display = 'none';
    }, { signal: extensionContext.signal });
}

export const CoverDownloadModule: Module = {
    init: () => {
        if (!extensionContext.isActive()) return;
        extensionContext.onInvalidated(() => document.getElementById(DOM_IDS.COVER_PREVIEW_IMG)?.remove());
        chrome.storage.sync.get([STORAGE_KEYS.COVER_SIZE], (result) => {
            const error = chrome.runtime.lastError;
            if (error) {
                if (!extensionContext.isInvalidationError(error)) console.error('[CoverDownload] 读取设置失败:', error.message);
                return;
            }
            if (!extensionContext.isActive()) return;
            currentSizeKey = (result[STORAGE_KEYS.COVER_SIZE] || 'medium') as string;
        });

        chrome.storage.onChanged.addListener((changes) => {
            if (!extensionContext.isActive()) return;
            if (changes[STORAGE_KEYS.COVER_SIZE]) {
                currentSizeKey = changes[STORAGE_KEYS.COVER_SIZE].newValue as string;
            }
        });

        ToolbarManager.getInstance().register({
            id: DOM_IDS.COVER_DOWNLOAD_BTN,
            order: 20,
            render: renderButton
        });
    }
};