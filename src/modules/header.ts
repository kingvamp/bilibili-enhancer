// 顶栏入口与数量角标共用 FilterEngine 的页面变化通知，快捷收藏成功后同步刷新。
import { BILIBILI_API } from '../constants';
import { FavoriteService } from '../services/favorite';
import { FilterEngine } from '../services/FilterEngine';
import { extensionContext } from '../services/extensionContext';

/** 各角标独立排序，顶栏重建或连续触发刷新时只提交最后一次响应。 */
function countRefresher(selector: string, label: string, load: () => Promise<number>) {
    let version = 0;
    return async () => {
        if (!extensionContext.isActive() || document.hidden || !document.querySelector(selector)) return;
        const request = ++version;
        let count = 0;
        try {
            count = await load();
        } catch (error) {
            if (!extensionContext.isActive()) return;
            console.warn('[Bilibili Enhancer] 获取' + label + '数量失败', error);
        }
        if (request !== version || !extensionContext.isActive()) return;
        document.querySelectorAll<HTMLElement>(selector).forEach(badge => {
            badge.textContent = count ? String(count) : '';
            badge.hidden = !count;
        });
    };
}

export const refreshWatchLaterCount = countRefresher('.be-watch-later-count', '稍后再看', async () => {
    const response = await fetch(BILIBILI_API.WATCH_LATER, {
        credentials: 'include', cache: 'no-store', signal: extensionContext.signal
    });
    if (!response.ok) throw new Error('HTTP ' + response.status);
    const result = await response.json();
    if (result.code === -101) return 0;
    if (result.code !== 0 || !Number.isSafeInteger(result.data?.count) || result.data.count < 0) {
        throw new Error('无效的稍后再看响应，状态码 ' + result.code);
    }
    return result.data.count;
});

const refreshFavoriteCount = countRefresher('.be-favorite-count', '默认收藏夹',
    () => FavoriteService.getInstance().getDefaultFolderCount());

/** 在原生收藏图标容器内挂载角标，保留站点的弹窗和链接。 */
function ensureFavoriteBadge(): void {
    document.querySelectorAll<HTMLElement>('a[data-header-fav-entry] > .trigger-icon-wrap').forEach(wrap => {
        if (wrap.querySelector('.be-favorite-count')) return;
        const badge = document.createElement('div');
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
        link.innerHTML = `<div class="trigger-icon-wrap"><svg class="trigger-icon" width="22" height="22" viewBox="0 0 24 24"
            fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" aria-hidden="true">
            <circle cx="12" cy="12" r="9.5"/><path d="M10 8l6 4-6 4z"/>
        </svg><div hidden class="be-watch-later-count"></div></div><span class="trigger-text">稍后再看</span>`;
        link.addEventListener('mouseenter', refreshWatchLaterCount, { signal: extensionContext.signal });
        entry.append(link);
        item.after(entry);
        void refreshWatchLaterCount();
    });
}

export function initializeHeader(): void {
    FilterEngine.getInstance().onMutation(ensureWatchLaterEntry);
    document.addEventListener('visibilitychange', refreshWatchLaterCount, { signal: extensionContext.signal });
    ensureWatchLaterEntry();
    FilterEngine.getInstance().onMutation(ensureFavoriteBadge);
    document.addEventListener('visibilitychange', refreshFavoriteCount, { signal: extensionContext.signal });
    extensionContext.onInvalidated(FavoriteService.getInstance().subscribe(refreshFavoriteCount));
    ensureFavoriteBadge();
}
