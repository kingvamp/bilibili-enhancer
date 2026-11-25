/**
 * 播放页字幕下载模块：向 ToolbarManager 注册“字幕”按钮，点击后弹出字幕轨道与格式（SRT/TXT）选择浮层。
 * 依赖 src/services/subtitle.ts、src/services/toolbarManager.ts 与 src/services/extensionContext.ts。
 */
import { Module } from '../types';
import { DOM_IDS } from '../constants';
import { ICONS } from '../constants/icons';
import { ToolbarManager } from '../services/toolbarManager';
import { extensionContext } from '../services/extensionContext';
import { showToast } from '../utils/toast';
import {
    SubtitleCue,
    SubtitleFormat,
    SubtitleQueryResult,
    SubtitleTarget,
    SubtitleTrack,
    buildSubtitleFileName,
    convertCuesToSrt,
    convertCuesToTxt,
    fetchSubtitleCues,
    getPlayPageTargetKey,
    querySubtitles
} from '../services/subtitle';

interface ActivePopover {
    element: HTMLElement;
    anchor: HTMLElement;
    targetKey: string;
    controller: AbortController;
}

const POPOVER_GAP_PX = 8;
const VIEWPORT_MARGIN_PX = 12;
const OBJECT_URL_REVOKE_DELAY_MS = 1000;

let activePopover: ActivePopover | null = null;
let activeQueryToken = 0;
let activeQueryButton: HTMLElement | null = null;
let activeQueryTargetKey: string | null = null;

/** 恢复按钮的默认空闲文案与状态。 */
function resetButtonState(container: HTMLElement): void {
    delete container.dataset.loading;
    const textSpan = container.querySelector<HTMLElement>('.gm-subtitle-text');
    if (textSpan) textSpan.textContent = '字幕';
}

/** 取消当前尚未返回的列表查询状态，防止切页后按钮停留在加载中。 */
function cancelPendingQuery(): void {
    activeQueryToken++;
    activeQueryTargetKey = null;
    if (activeQueryButton) {
        if (activeQueryButton.isConnected) resetButtonState(activeQueryButton);
        activeQueryButton = null;
    }
}

/** 关闭并清理字幕选择浮层及其所有临时事件监听。 */
function closePopover(): void {
    if (!activePopover) return;
    const current = activePopover;
    activePopover = null;
    current.controller.abort();
    current.element.remove();
}

/** 扩展上下文失效时统一清理所有浮层与查询状态。 */
function resetAll(): void {
    cancelPendingQuery();
    closePopover();
}

/** 路由变化时仅在实际视频或分 P 切换后清理旧状态，避免跟踪参数改写误关浮层。 */
function handleRouteChange(): void {
    const currentKey = getPlayPageTargetKey(location.href);
    if (activePopover && activePopover.targetKey !== currentKey) {
        closePopover();
    }
    if (activeQueryButton && activeQueryTargetKey !== currentKey) {
        cancelPendingQuery();
    }
}

/** 按按钮当前视口位置定位浮层，优先置于上方且不超出左右边界。 */
function positionPopover(popover: HTMLElement, anchor: HTMLElement): void {
    if (!anchor.isConnected) {
        closePopover();
        return;
    }
    const anchorRect = anchor.getBoundingClientRect();
    // 按钮完全滚出视口时关闭浮层，避免脱离上下文悬空显示。
    if (anchorRect.bottom < 0 || anchorRect.top > window.innerHeight) {
        closePopover();
        return;
    }

    const popoverRect = popover.getBoundingClientRect();
    const maxLeft = Math.max(VIEWPORT_MARGIN_PX, window.innerWidth - popoverRect.width - VIEWPORT_MARGIN_PX);
    const centeredLeft = anchorRect.left + (anchorRect.width - popoverRect.width) / 2;
    const left = Math.min(maxLeft, Math.max(VIEWPORT_MARGIN_PX, centeredLeft));

    const preferredTop = anchorRect.top - popoverRect.height - POPOVER_GAP_PX;
    const top = preferredTop >= VIEWPORT_MARGIN_PX
        ? preferredTop
        : Math.min(
            Math.max(VIEWPORT_MARGIN_PX, anchorRect.bottom + POPOVER_GAP_PX),
            Math.max(VIEWPORT_MARGIN_PX, window.innerHeight - popoverRect.height - VIEWPORT_MARGIN_PX)
        );

    popover.style.left = `${Math.round(left)}px`;
    popover.style.top = `${Math.round(top)}px`;
}

/** 触发浏览器将 UTF-8 字幕文本保存为本地文件。 */
function triggerTextDownload(content: string, fileName: string): void {
    const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
    const objectUrl = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = objectUrl;
    link.download = fileName;
    document.body.appendChild(link);
    try {
        link.click();
    } finally {
        link.remove();
        window.setTimeout(() => URL.revokeObjectURL(objectUrl), OBJECT_URL_REVOKE_DELAY_MS);
    }
}

/** 拉取指定轨道内容并导出为目标格式；同一浮层会话内复用同轨道内容请求。 */
async function downloadTrackFormat(
    target: SubtitleTarget,
    track: SubtitleTrack,
    format: SubtitleFormat,
    button: HTMLButtonElement,
    cueCache: Map<string, Promise<SubtitleCue[]>>
): Promise<void> {
    if (!extensionContext.isActive() || button.disabled) return;
    const idleLabel = format.toUpperCase();
    button.disabled = true;
    button.textContent = '...';

    try {
        let cuesPromise = cueCache.get(track.subtitleUrl);
        if (!cuesPromise) {
            cuesPromise = fetchSubtitleCues(track.subtitleUrl).catch(error => {
                // 失败结果不缓存，允许用户再次点击重试。
                cueCache.delete(track.subtitleUrl);
                throw error;
            });
            cueCache.set(track.subtitleUrl, cuesPromise);
        }

        const cues = await cuesPromise;
        if (!extensionContext.isActive()) return;

        const content = format === 'srt' ? convertCuesToSrt(cues) : convertCuesToTxt(cues);
        const fileName = buildSubtitleFileName(target, track, format);
        triggerTextDownload(content, fileName);
        showToast(`✅ 已下载 ${idleLabel} 字幕`);
    } catch (error) {
        if (extensionContext.isInvalidationError(error)) return;
        console.error('[SubtitleDownload] 字幕下载失败:', error);
        showToast(`❌ 字幕下载失败: ${error instanceof Error ? error.message : String(error)}`);
    } finally {
        if (extensionContext.isActive() && button.isConnected) {
            button.disabled = false;
            button.textContent = idleLabel;
        }
    }
}

/** 创建单条字幕轨道行（左侧语言名，右侧 SRT / TXT 下载按钮）。 */
function createTrackRow(
    target: SubtitleTarget,
    track: SubtitleTrack,
    cueCache: Map<string, Promise<SubtitleCue[]>>,
    signal: AbortSignal
): HTMLElement {
    const row = document.createElement('div');
    row.className = 'gm-subtitle-track-row';

    const label = document.createElement('span');
    label.className = 'gm-subtitle-track-label';
    label.textContent = track.lanDoc;
    label.title = track.lanDoc;

    const actions = document.createElement('div');
    actions.className = 'gm-subtitle-track-actions';

    for (const format of ['srt', 'txt'] as const) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'gm-subtitle-format-btn';
        btn.textContent = format.toUpperCase();
        btn.addEventListener('click', (event) => {
            event.stopPropagation();
            void downloadTrackFormat(target, track, format, btn, cueCache);
        }, { signal });
        actions.appendChild(btn);
    }

    row.append(label, actions);
    return row;
}

/** 在按钮旁打开字幕选择浮层，并绑定外部点击、Esc 及滚动/缩放监听。 */
function openPopover(anchor: HTMLElement, targetKey: string, result: SubtitleQueryResult): void {
    closePopover();
    if (!extensionContext.isActive() || !anchor.isConnected) return;

    const controller = new AbortController();
    const popover = document.createElement('div');
    popover.id = DOM_IDS.SUBTITLE_POPOVER;
    popover.className = 'gm-subtitle-popover';
    popover.style.visibility = 'hidden';

    const header = document.createElement('div');
    header.className = 'gm-subtitle-popover-header';

    const titleWrap = document.createElement('div');
    titleWrap.className = 'gm-subtitle-popover-title-wrap';

    const title = document.createElement('span');
    title.className = 'gm-subtitle-popover-title';
    title.textContent = '选择字幕';
    titleWrap.appendChild(title);

    if (result.target.partLabel) {
        const part = document.createElement('span');
        part.className = 'gm-subtitle-popover-part';
        part.textContent = result.target.partLabel;
        part.title = result.target.partLabel;
        titleWrap.appendChild(part);
    }

    const closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.className = 'gm-subtitle-popover-close';
    closeBtn.textContent = '×';
    closeBtn.title = '关闭';
    closeBtn.addEventListener('click', (event) => {
        event.stopPropagation();
        closePopover();
    }, { signal: controller.signal });

    header.append(titleWrap, closeBtn);

    const list = document.createElement('div');
    list.className = 'gm-subtitle-popover-list';
    const cueCache = new Map<string, Promise<SubtitleCue[]>>();
    for (const track of result.tracks) {
        list.appendChild(createTrackRow(result.target, track, cueCache, controller.signal));
    }

    popover.append(header, list);
    document.body.appendChild(popover);

    activePopover = { element: popover, anchor, targetKey, controller };
    positionPopover(popover, anchor);
    // 定位时若因按钮脱出视口触发关闭，则不再显示浮层或绑定监听。
    if (!activePopover) return;
    popover.style.visibility = 'visible';

    const syncPosition = (event: Event) => {
        // 浮层内部轨道列表滚动不影响锚点位置。
        if (event.type === 'scroll' && event.target instanceof Node && popover.contains(event.target)) return;
        if (activePopover?.element === popover) {
            positionPopover(popover, anchor);
        }
    };
    const handleOutsideClick = (event: MouseEvent) => {
        const targetNode = event.target as Node | null;
        if (!targetNode) return;
        if (!popover.contains(targetNode) && !anchor.contains(targetNode)) {
            closePopover();
        }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
        if (event.key === 'Escape') closePopover();
    };

    document.addEventListener('click', handleOutsideClick, { capture: true, signal: controller.signal });
    document.addEventListener('keydown', handleKeyDown, { signal: controller.signal });
    window.addEventListener('resize', syncPosition, { signal: controller.signal });
    window.addEventListener('scroll', syncPosition, { capture: true, passive: true, signal: controller.signal });
}

/** 点击工具栏“字幕”按钮：已打开同目标浮层则收起，否则按当前页面现查字幕列表。 */
async function handleButtonClick(container: HTMLElement): Promise<void> {
    if (!extensionContext.isActive()) return;
    const requestUrl = location.href;
    const targetKey = getPlayPageTargetKey(requestUrl);

    if (activePopover && activePopover.anchor === container && targetKey && activePopover.targetKey === targetKey) {
        closePopover();
        return;
    }
    closePopover();
    if (container.dataset.loading === 'true') return;

    const token = ++activeQueryToken;
    activeQueryButton = container;
    activeQueryTargetKey = targetKey;
    container.dataset.loading = 'true';
    const textSpan = container.querySelector<HTMLElement>('.gm-subtitle-text');
    if (textSpan) textSpan.textContent = '获取中...';

    try {
        const result = await querySubtitles(requestUrl);
        // 请求期间发生扩展失效、切视频/切分 P 或新查询时丢弃过期结果。
        if (!extensionContext.isActive() || token !== activeQueryToken ||
            !container.isConnected || getPlayPageTargetKey(location.href) !== targetKey || !targetKey) {
            return;
        }

        if (result.status === 'login_required') {
            showToast('⚠️ 请先登录 B 站账号后再获取字幕');
            return;
        }
        if (result.status === 'ai_generating') {
            showToast('ℹ️ AI 字幕正在生成中，请稍后再试');
            return;
        }
        if (result.status === 'empty') {
            showToast('ℹ️ 当前视频暂无可用字幕');
            return;
        }
        openPopover(container, targetKey, result);
    } catch (error) {
        if (extensionContext.isInvalidationError(error)) return;
        if (token !== activeQueryToken || getPlayPageTargetKey(location.href) !== targetKey) return;
        console.error('[SubtitleDownload] 查询字幕列表失败:', error);
        showToast(`❌ 获取字幕失败: ${error instanceof Error ? error.message : String(error)}`);
    } finally {
        if (token === activeQueryToken) {
            activeQueryButton = null;
            activeQueryTargetKey = null;
            if (extensionContext.isActive() && container.isConnected) {
                resetButtonState(container);
            }
        }
    }
}

/** 渲染工具栏“字幕”按钮；已渲染节点直接复用。 */
function renderButton(container: HTMLElement): void {
    if (!extensionContext.isActive()) return;
    if (container.dataset.rendered === 'true') return;
    container.dataset.rendered = 'true';

    container.innerHTML = `${ICONS.SUBTITLE}<span class="gm-subtitle-text">字幕</span>`;
    container.addEventListener('click', () => {
        void handleButtonClick(container);
    }, { signal: extensionContext.signal });
}

export const SubtitleDownloadModule: Module = {
    init: () => {
        if (!extensionContext.isActive()) return;
        extensionContext.onInvalidated(resetAll);
        window.navigation.addEventListener('currententrychange', handleRouteChange, { signal: extensionContext.signal });

        ToolbarManager.getInstance().register({
            id: DOM_IDS.SUBTITLE_DOWNLOAD_BTN,
            order: 25,
            render: renderButton
        });
    }
};
