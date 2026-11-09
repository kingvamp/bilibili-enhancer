// 列表封面悬停预览；通过共享 selectors 排除播放页主标题等非预览区域。
import { Module } from '../types';
import { COVER_SIZES, STORAGE_KEYS, DOM_IDS } from '../constants'; // 引入公共常量
import { SELECTORS } from '../constants/selectors';
import { extractBvid } from '../utils/dom';
import { VideoDataCenter } from '../services/DataCenter';
import { extensionContext } from '../services/extensionContext';

const GAP = 15;

let tooltip: HTMLElement | null = null;
let img: HTMLImageElement | null = null;
let currentBvid: string | null = null;

// 当前使用的宽高 (默认为 medium)
let currentWidth = COVER_SIZES.medium;
let currentHeight = Math.round(COVER_SIZES.medium * 9 / 16); // 自动计算高度

let currentListLeftX = 0;
let isRunning = false;

// === 辅助函数 ===
function createTooltip() {
    if (document.getElementById(DOM_IDS.HOVER_PREVIEW)) return;

    tooltip = document.createElement('div');
    tooltip.id = DOM_IDS.HOVER_PREVIEW;
    tooltip.style.cssText = `
        position: fixed; display: none; z-index: 2147483647;
        background: #fff; border: 1px solid #ddd;
        box-shadow: -4px 4px 16px rgba(0,0,0,0.15);
        border-radius: 6px; padding: 4px;
        width: ${currentWidth}px; min-height: 50px;
        pointer-events: none;
        transition: opacity 0.1s, top 0.08s ease-out;
    `;
    
    img = document.createElement('img');
    img.style.cssText = `width: 100%; height: auto; display: block; border-radius: 4px;`;
    tooltip.appendChild(img);
    document.body.appendChild(tooltip);
}

/** 复用共享详情缓存，旧响应仅能更新仍在预览同一 BV 的同一个浮层。 */
async function loadCover(bvid: string) {
    if (!extensionContext.isActive() || !img || !tooltip || currentBvid === bvid) return;
    currentBvid = bvid;
    const preview = img;

    // 显示加载占位图 (灰色背景)。
    img.src = 'data:image/svg+xml;base64,PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIHdpZHRoPSIzMjAiIGhlaWdodD0iMTgwIj48cmVjdCB3aWR0aD0iMTAwJSIgaGVpZ2h0PSIxMDAlIiBmaWxsPSIjZjJmMmYyIi8+PC9zdmc+';

    const info = await VideoDataCenter.getVideoInfo(bvid);
    if (!extensionContext.isActive() || currentBvid !== bvid || img !== preview || !isRunning) return;
    if (info?.cover) {
        preview.src = info.cover;
    } else {
        console.warn('[CoverPreview] 未获取到视频封面:', bvid);
        hidePreview();
    }
}

/** 隐藏预览并取消当前 BV 身份，防止离开后旧请求更新浮层。 */
function hidePreview() {
    currentBvid = null;
    if (tooltip) tooltip.style.display = 'none';
}

function updatePosition(e: MouseEvent) {
    if (!tooltip) return;

    let left = currentListLeftX - currentWidth - GAP;
    let top = e.clientY - (currentHeight / 2);

    if (top < 10) top = 10;
    if (top + currentHeight > window.innerHeight) top = window.innerHeight - currentHeight - 10;
    if (left < 5) left = 5;

    tooltip.style.left = left + 'px';
    tooltip.style.top = top + 'px';
    
    // 确保宽度也是最新的
    tooltip.style.width = currentWidth + 'px';
}

// === 事件监听器 ===
// 响应可预览入口的悬停，移入屏蔽区域时清理已有预览。
function handleMouseOver(e: MouseEvent) {
    if (!extensionContext.isActive() || !isRunning) return;
    
    const target = e.target as HTMLElement;
    // 屏蔽播放页主标题、已有大封面的区域，以及全局导航排除区。
    const isExcluded = target.closest(SELECTORS.SCANNER.EXCLUDED_AREAS.join(', '));
    const isPreviewBlocked = target.closest(SELECTORS.SCANNER.PREVIEW_BLOCKERS.join(', '));
    if (isExcluded || isPreviewBlocked) {
        hidePreview();
        return;
    }

    let bvid: string | null = null;
    let targetElement: HTMLElement | null = null;

    // 检测逻辑
    const divItem = target.closest(SELECTORS.SCANNER.DATA_KEY_BV) as HTMLElement;
    if (divItem) {
        const key = divItem.getAttribute('data-key');
        if (key && key.startsWith('BV')) {
            bvid = key;
            targetElement = divItem;
        }
    }

    if (!bvid) {
        const linkItem = target.closest('a');
        if (linkItem) {
            // 简单判断：没有包含图片的链接，且宽度不太宽（避免误判大横幅）
            if (!linkItem.querySelector('img') && linkItem.getBoundingClientRect().width < 500) {
                 bvid = extractBvid(linkItem.href);
                 targetElement = linkItem;
            }
        }
    }

    if (bvid && targetElement) {
        if (!tooltip) createTooltip();
        if (tooltip) {
            const rect = targetElement.getBoundingClientRect();
            currentListLeftX = rect.left;
            
            tooltip.style.display = 'block';
            void loadCover(bvid);
            updatePosition(e);
        }
    }
}

const handleMouseMove = (e: MouseEvent) => {
    if (!extensionContext.isActive() || !isRunning) return;
    if (tooltip && tooltip.style.display === 'block') {
        updatePosition(e);
    }
};

const handleMouseOut = (e: MouseEvent) => {
    if (!extensionContext.isActive() || !isRunning || !tooltip) return;
    const item = (e.target as HTMLElement).closest(`${SELECTORS.SCANNER.DATA_KEY_BV}, a`);
    if (item && e.relatedTarget && item.contains(e.relatedTarget as Node)) return;
    hidePreview();
};
// === 状态应用函数 ===
function applySettings(value: string) {
    if (!extensionContext.isActive()) return;
    // 1. 如果是 "off"，直接停止
    if (value === 'off') {
        stop();
        return;
    }
    // 2. 如果是有效尺寸，更新宽高
    if (COVER_SIZES[value]) {
        currentWidth = COVER_SIZES[value];
        // 核心：根据 16:9 计算高度
        currentHeight = Math.round(currentWidth * 9 / 16);
        
        // 如果 tooltip 已经存在，实时更新它的宽度
        if (tooltip) {
            tooltip.style.width = currentWidth + 'px';
        }

        // 确保启动
        if (!isRunning) start();
    }
}
// === 模块控制 ===
function start() {
    if (!extensionContext.isActive() || isRunning) return;
    isRunning = true;
    document.addEventListener('mouseover', handleMouseOver);
    document.addEventListener('mousemove', handleMouseMove);
    document.addEventListener('mouseout', handleMouseOut);
}

function stop() {
    isRunning = false;
    hidePreview();
    document.removeEventListener('mouseover', handleMouseOver);
    document.removeEventListener('mousemove', handleMouseMove);
    document.removeEventListener('mouseout', handleMouseOut);
    if (tooltip) tooltip.remove();
    tooltip = null;
    img = null;
}

export const CoverPreviewModule: Module = {
    init: () => {
        if (!extensionContext.isActive()) return;
        extensionContext.onInvalidated(stop);
        // 使用常量文件里的 KEY
        chrome.storage.sync.get([STORAGE_KEYS.COVER_SIZE], (result) => {
            const error = chrome.runtime.lastError;
            if (error) {
                if (!extensionContext.isInvalidationError(error)) console.error('[CoverPreview] 读取设置失败:', error.message);
                return;
            }
            if (!extensionContext.isActive()) return;
            const val = (result[STORAGE_KEYS.COVER_SIZE] || 'medium') as string;
            applySettings(val);
        });

        chrome.storage.onChanged.addListener((changes) => {
            if (changes[STORAGE_KEYS.COVER_SIZE]) {
                const newVal = changes[STORAGE_KEYS.COVER_SIZE].newValue as string;
                applySettings(newVal);
            }
        });
    }
};
