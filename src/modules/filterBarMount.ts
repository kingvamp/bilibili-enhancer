/**
 * 按明确的页面锚点挂载唯一筛选条；复用 FilterEngine 页面通知及原生路由事件。
 * 与 filterBarPages、InlineFilterBar 配合，不修改站点的路由方法或卡片网格。
 */
import { FILTER_BAR_PAGES, FilterBarPage } from '../constants/filterBarPages';
import { SELECTORS } from '../constants/selectors';
import { FilterEngine } from '../services/FilterEngine';
import { extensionContext } from '../services/extensionContext';

// Chrome 102 起提供 Navigation API，当前 TypeScript DOM 库尚未声明该属性。
declare global {
    interface Window {
        readonly navigation: EventTarget;
    }
}

/** 检查节点是否已位于指定锚点，避免页面通知触发重复移动和输入失焦。 */
function isMounted(bar: HTMLElement, anchor: HTMLElement, page: FilterBarPage): boolean {
    switch (page.position) {
        case 'afterbegin': return anchor.firstElementChild === bar;
        case 'beforeend': return anchor.lastElementChild === bar;
        case 'beforebegin': return anchor.previousElementSibling === bar;
        case 'afterend': return anchor.nextElementSibling === bar;
    }
}

/** 保留同一份控件及订阅，列表替换只重新挂载；非目标页面立即移除。 */
export function mountFilterBar(bar: HTMLElement): void {
    let contentSource: HTMLElement | null = null;
    let layoutParent: HTMLElement | null = null;
    let missingPage = '';

    /** 同步原生内容盒的宽度和左边界，排除标题栏自身的边框与留白。 */
    const syncLayout = () => {
        if (!extensionContext.isActive() || !contentSource?.isConnected || !layoutParent?.isConnected) return;
        const sourceRect = contentSource.getBoundingClientRect();
        const sourceStyle = getComputedStyle(contentSource);
        const parentRect = layoutParent.getBoundingClientRect();
        const parentStyle = getComputedStyle(layoutParent);
        const leftInset = parseFloat(sourceStyle.borderLeftWidth) + parseFloat(sourceStyle.paddingLeft);
        const rightInset = parseFloat(sourceStyle.borderRightWidth) + parseFloat(sourceStyle.paddingRight);
        const width = `${Math.max(0, sourceRect.width - leftInset - rightInset)}px`;
        // 筛选条在父级内容盒内正常排布；margin-left 对齐标题文字，而不是外框。
        const parentContentLeft = parentRect.left + parseFloat(parentStyle.borderLeftWidth) + parseFloat(parentStyle.paddingLeft);
        const marginLeft = `${sourceRect.left + leftInset - parentContentLeft + layoutParent.scrollLeft}px`;
        if (bar.style.width !== width) bar.style.width = width;
        if (bar.style.marginLeft !== marginLeft) bar.style.marginLeft = marginLeft;
    };
    const resizeObserver = new ResizeObserver(syncLayout);

    /** 同时观察内容区和父级，固定宽度内容随窗口居中移动时也同步位置。 */
    const setContentSource = (source: HTMLElement | null) => {
        const parent = source ? bar.parentElement : null;
        if (contentSource !== source || layoutParent !== parent) {
            resizeObserver.disconnect();
            contentSource = source;
            layoutParent = parent;
            bar.style.removeProperty('width');
            bar.style.removeProperty('margin-left');
            if (source) resizeObserver.observe(source);
            if (parent) resizeObserver.observe(parent);
        }
        syncLayout();
    };

    /** 路由和结构同时匹配才挂载，空列表无需查找首张视频卡片。 */
    const sync = () => {
        if (!extensionContext.isActive()) return;
        const page = FILTER_BAR_PAGES.find(candidate =>
            candidate.hostname === location.hostname && candidate.pathname.test(location.pathname));
        const { ROOT, SSR_ATTRIBUTE } = SELECTORS.PAGE_LIFECYCLE;
        if (!page || document.querySelector(ROOT)?.hasAttribute(SSR_ATTRIBUTE)) {
            bar.remove();
            setContentSource(null);
            missingPage = '';
            return;
        }
        const anchor = document.querySelector<HTMLElement>(page.anchor);
        const source = page.contentSource ? document.querySelector<HTMLElement>(page.contentSource) : null;
        if (!anchor || (page.contentSource && !source)) {
            bar.remove();
            setContentSource(null);
            if (missingPage !== page.id) {
                console.warn(`[InlineFilterBar] ${page.label}的挂载区域尚未就绪，等待原生页面更新。`, page.anchor);
                missingPage = page.id;
            }
            return;
        }
        missingPage = '';
        if (bar.dataset.page !== page.id) bar.dataset.page = page.id;
        if (!isMounted(bar, anchor, page)) anchor.insertAdjacentElement(page.position, bar);
        setContentSource(source);
    };

    const unsubscribe = FilterEngine.getInstance().onMutation(sync);
    // Chrome 原生事件同时覆盖 pushState、replaceState 和前进后退，不再每秒轮询。
    window.navigation.addEventListener('currententrychange', sync, { signal: extensionContext.signal });
    window.addEventListener('pageshow', sync, { signal: extensionContext.signal });
    window.addEventListener('resize', syncLayout, { signal: extensionContext.signal });
    extensionContext.onInvalidated(() => {
        unsubscribe();
        resizeObserver.disconnect();
        contentSource = null;
        layoutParent = null;
        bar.remove();
    });
    sync();
}
