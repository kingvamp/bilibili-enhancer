// 等待站点接管服务端 DOM 后启动增强模块，避免首次挂载重建页面及顶栏。
import { RotationModule } from './modules/rotation';
import { ScreenshotModule } from './modules/screenshot';
import { MillisecondsModule } from './modules/milliseconds';
import { CoverPreviewModule } from './modules/coverPreview';
import { HighlightFollowedModule } from './modules/highlightFollowed';
import { CoverDownloadModule } from './modules/coverDownload';
import { SubtitleDownloadModule } from './modules/subtitleDownload';
import { ThumbnailEnhancerModule } from './modules/thumbnailEnhancer';
import { VideoDownloadModule } from './modules/downloadVideo';
import { ChargingBlockerModule } from './modules/chargingBlocker';
import { DurationFilterModule } from './modules/durationFilter';
import { OneClickFavoriteModule } from './modules/oneClickFavorite';
import { InlineFilterBarModule } from './modules/InlineFilterBar';
import { InteractionFilterModule } from './modules/interactionFilter';
import { ResolutionFilterModule } from './modules/resolutionFilter';
import { SpaceDynamicModule } from './modules/SpaceDynamicModule';
import { SpaceVideoStatsModule } from './modules/SpaceVideoStats';
import { FilterEngine } from './services/FilterEngine';
import { ToolbarManager } from './services/toolbarManager';
import { FavoriteService } from './services/favorite';
import { BILIBILI_API } from './constants';
import { SELECTORS } from './constants/selectors';
import { extensionContext, sendExtensionMessage } from './services/extensionContext';
import { showToast } from './utils/toast';

/** 顶栏重建或连续触发刷新时，仅允许最后一次请求更新角标。 */
let watchLaterRequest = 0;
async function refreshWatchLaterCount(): Promise<void> {
    if (!extensionContext.isActive() || document.hidden || !document.querySelector('.be-watch-later-count')) return;
    const request = ++watchLaterRequest;
    let count = 0;
    try {
        const response = await fetch(BILIBILI_API.WATCH_LATER, {
            credentials: 'include', cache: 'no-store', signal: extensionContext.signal
        });
        if (!response.ok) throw new Error('HTTP ' + response.status);
        const result = await response.json();
        if (result.code !== -101) {
            if (result.code !== 0 || !Number.isSafeInteger(result.data?.count) || result.data.count < 0) {
                throw new Error('无效的稍后再看响应，状态码 ' + result.code);
            }
            count = result.data.count;
        }
    } catch (error) {
        if (!extensionContext.isActive()) return;
        console.warn('[Bilibili Enhancer] 获取稍后再看数量失败', error);
    }
    if (request !== watchLaterRequest || !extensionContext.isActive()) return;
    document.querySelectorAll<HTMLElement>('.be-watch-later-count').forEach(badge => {
        badge.textContent = count ? String(count) : '';
        badge.hidden = !count;
    });
}

/** 在原生收藏图标容器内挂载角标，保留站点的弹窗和链接。 */
let favoriteRequest = 0;
async function refreshFavoriteCount(): Promise<void> {
    if (!extensionContext.isActive() || document.hidden || !document.querySelector('.be-favorite-count')) return;
    const request = ++favoriteRequest;
    let count = 0;
    try {
        count = await FavoriteService.getInstance().getDefaultFolderCount();
    } catch (error) {
        if (!extensionContext.isActive()) return;
        console.warn('[Bilibili Enhancer] 获取默认收藏夹数量失败', error);
    }
    if (request !== favoriteRequest || !extensionContext.isActive()) return;
    document.querySelectorAll<HTMLElement>('.be-favorite-count').forEach(badge => {
        badge.textContent = count ? String(count) : '';
        badge.hidden = !count;
    });
}

function ensureFavoriteBadge(): void {
    document.querySelectorAll<HTMLElement>('a[data-header-fav-entry] > .trigger-icon-wrap').forEach(wrap => {
        if (wrap.querySelector('.be-favorite-count')) return;
        const badge = document.createElement('span');
        badge.className = 'be-favorite-count';
        badge.hidden = true;
        wrap.append(badge);
        wrap.addEventListener('mouseenter', refreshFavoriteCount, { signal: extensionContext.signal });
        void refreshFavoriteCount();
    });
}

/** 复用动态入口的布局类，独立创建链接，避免继承弹窗及埋点。 */
function ensureWatchLaterEntry(): void {
    document.querySelectorAll<HTMLElement>('.right-entry__main > .right-entry__item').forEach(item => {
        const dynamic = item.querySelector<HTMLAnchorElement>('a.right-entry__item-trigger[href*="//t.bilibili.com/"]');
        if (!dynamic || item.nextElementSibling?.classList.contains('be-watch-later')) return;

        // 保留顶栏的 Vue 样式作用域，避免复制动态组件的事件与角标。
        const entry = document.createElement('div');
        entry.className = 'right-entry__item be-watch-later';
        for (const name of item.getAttributeNames()) {
            if (name.startsWith('data-v-')) entry.setAttribute(name, '');
        }
        const link = document.createElement('a');
        link.className = dynamic.className;
        link.href = 'https://www.bilibili.com/watchlater/list';
        link.target = '_blank';
        link.rel = 'noopener';
        link.style.whiteSpace = 'nowrap';
        link.innerHTML = `<span style="position:relative;display:inline-flex"><svg class="trigger-icon" width="22" height="22" viewBox="0 0 24 24"
            fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" aria-hidden="true">
            <circle cx="12" cy="12" r="9.5"/><path d="M10 8l6 4-6 4z"/>
        </svg><span hidden class="be-watch-later-count"></span></span><span class="trigger-text">稍后再看</span>`;
        link.addEventListener('mouseenter', refreshWatchLaterCount, { signal: extensionContext.signal });
        entry.append(link);
        item.after(entry);
        void refreshWatchLaterCount();
    });
}

/** 统一启动全局模块，所有原生 DOM 写入均位于站点首次挂载之后。 */
function initializeEnhancements(): void {
    if (!extensionContext.isActive()) return;

    // 封面预览不依赖播放器，其他全局模块继续按既有顺序启动。
    CoverPreviewModule.init();
    HighlightFollowedModule.init();
    ThumbnailEnhancerModule.init();
    void initializeFilters();
    OneClickFavoriteModule.init();
    SpaceDynamicModule.init();
    SpaceVideoStatsModule.init();
    MillisecondsModule.init();

    // 保留工具栏的既有延后启动，先注册按钮，避免首次刷新时遗漏按钮。
    const toolbarTimer = window.setTimeout(() => {
        if (!extensionContext.isActive()) return;
        CoverDownloadModule.init();
        SubtitleDownloadModule.init();
        VideoDownloadModule.init();
        ToolbarManager.getInstance().startObserver();
    }, 2000);
    extensionContext.onInvalidated(() => window.clearTimeout(toolbarTimer));

    // 通过 FilterEngine 的统一 Observer 监听 DOM 变化，因为 B 站是单页应用(SPA)，播放器可能是后加载出来的
    FilterEngine.getInstance().onMutation(checkPlayer);
    // 就绪后页面可能已稳定，首次挂载不能再依赖下一次 DOM 变化。
    checkPlayer();
    FilterEngine.getInstance().onMutation(ensureWatchLaterEntry);
    document.addEventListener('visibilitychange', refreshWatchLaterCount, { signal: extensionContext.signal });
    ensureWatchLaterEntry();
    FilterEngine.getInstance().onMutation(ensureFavoriteBadge);
    document.addEventListener('visibilitychange', refreshFavoriteCount, { signal: extensionContext.signal });
    extensionContext.onInvalidated(FavoriteService.getInstance().subscribe(refreshFavoriteCount));
    ensureFavoriteBadge();
}

/** 先完成一次性设置迁移，再启动筛选与控件；其他增强模块不等待迁移。 */
async function initializeFilters(): Promise<void> {
    try {
        const result = await sendExtensionMessage<{ success: boolean; error?: string }>({ action: 'initializeFilterSettings' });
        extensionContext.assertActive();
        if (!result.success) throw new Error(result.error || '初始化筛选设置失败');
        ChargingBlockerModule.init();
        DurationFilterModule.init();
        InteractionFilterModule.init();
        ResolutionFilterModule.init();
        InlineFilterBarModule.init();
    } catch (error) {
        if (extensionContext.isInvalidationError(error)) return;
        console.error('[Bilibili Enhancer] 启动筛选失败:', error);
        showToast('筛选设置初始化失败，请刷新页面重试');
    }
}

/** 仅在原生控制栏存在时挂载播放器工具，后续节点替换复用同一入口。 */
function checkPlayer(): void {
    if (!extensionContext.isActive()) return;
    const controls = document.querySelector('.bpx-player-control-bottom-right') ||
        document.querySelector('.bilibili-player-video-control-bottom-right');
    if (!(controls instanceof HTMLElement)) return;
    RotationModule.init(controls);
    ScreenshotModule.init(controls);

    // 修复跨域。
    const video = document.querySelector('video');
    if (video && !video.getAttribute('crossOrigin')) {
        video.setAttribute('crossOrigin', 'anonymous');
    }
}

/** 等待服务端根节点完成接管；没有待接管标记的页面直接启动。 */
function initializeWhenPageReady(): void {
    if (!extensionContext.isActive()) return;
    const { ROOT, SSR_ATTRIBUTE } = SELECTORS.PAGE_LIFECYCLE;
    const isPending = () => document.querySelector(ROOT)?.hasAttribute(SSR_ATTRIBUTE) === true;
    if (!isPending()) {
        initializeEnhancements();
        return;
    }

    console.info('[Bilibili Enhancer] 等待 B 站完成服务端页面挂载后启动增强功能。');
    const observer = new MutationObserver(() => {
        if (!extensionContext.isActive() || isPending()) return;
        observer.disconnect();
        // Vue 在同步挂载过程中移除标记；观察通知在该调用栈结束后派发。
        initializeEnhancements();
    });
    extensionContext.onInvalidated(() => observer.disconnect());
    // 同时覆盖原根移除标记和根节点被替换，不以固定等待时间推测就绪。
    observer.observe(document.documentElement, {
        childList: true,
        subtree: true,
        attributes: true,
        attributeFilter: [SSR_ATTRIBUTE]
    });
}

initializeWhenPageReady();