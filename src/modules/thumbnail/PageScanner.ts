// 从共享 DOM 通知发现封面，并用 FilterEngine 身份隔离复用节点和旧视口通知。
import { SELECTORS } from '../../constants/selectors';
import { isInsideExcludedArea, findCoverInElement, hasMarker, findClosestVideoCard, findTitleInCard } from '../../utils/dom';
import { CardIdentity, FilterEngine } from '../../services/FilterEngine';
import { extensionContext } from '../../services/extensionContext';

interface DiscoveredTarget {
    identity: CardIdentity;
    card: HTMLElement;
    cover: HTMLElement | null;
    title: HTMLElement | null;
}

export class PageScanner {
    private isRunning = false;
    private viewportObserver: IntersectionObserver | null = null;
    private targets = new Map<HTMLElement, DiscoveredTarget>();
    private unsubscribe: (() => void) | null = null;

    constructor(private onDiscover: (element: HTMLElement, bvid: string) => void) {
        extensionContext.onInvalidated(() => this.stop());
    }

    /** 保留视口懒加载；卡片身份变化后重新观察，不能沿用旧 processed 标记。 */
    public start() {
        if (!extensionContext.isActive() || this.isRunning) return;
        this.isRunning = true;
        const engine = FilterEngine.getInstance();
        this.viewportObserver = new IntersectionObserver(entries => {
            if (!extensionContext.isActive() || !this.isRunning) return;
            for (const entry of entries) {
                if (!entry.isIntersecting) continue;
                const element = entry.target as HTMLElement;
                const identity = this.targets.get(element)?.identity;
                if (!identity?.bvid || !engine.isCurrent(element, identity)) continue;
                // 封面进入视口后才确认尺寸，动态加载前的零尺寸不能决定角标布局。
                const cover = findCoverInElement(element);
                const rect = cover?.getBoundingClientRect();
                element.dataset.showBadge = String(!!rect && rect.width > 20 && rect.height > 20);
                this.onDiscover(element, identity.bvid);
                this.viewportObserver?.unobserve(element);
            }
        }, { rootMargin: '150px' });
        this.unsubscribe = engine.onMutation(() => this.scan());
        this.scan();
    }

    /** 停止观察并释放已脱离页面后仍可能保留的引用。 */
    public stop() {
        this.isRunning = false;
        this.viewportObserver?.disconnect();
        this.viewportObserver = null;
        this.unsubscribe?.();
        this.unsubscribe = null;
        this.targets.clear();
    }

    /** 合并链接与原生 data-key 两种入口，保留各自的封面及区域判断。 */
    private scan() {
        if (!extensionContext.isActive() || !this.isRunning) return;
        const engine = FilterEngine.getInstance();
        for (const element of this.targets.keys()) {
            if (!element.isConnected || !engine.getIdentity(element).bvid) {
                this.clearTarget(element);
                this.viewportObserver?.unobserve(element);
                this.targets.delete(element);
                delete element.dataset.biliEnhancedProcessed;
                delete element.dataset.showBadge;
            }
        }
        const elements = document.querySelectorAll<HTMLElement>(
            SELECTORS.SCANNER.VIDEO_LINK + ', ' + SELECTORS.SCANNER.DATA_KEY_BV
        );
        elements.forEach(element => {
            if (isInsideExcludedArea(element)) return;
            const elementCover = findCoverInElement(element);
            if (element instanceof HTMLAnchorElement ? !elementCover : !elementCover && element.innerText.length > 50) return;
            const identity = engine.getIdentity(element);
            if (!identity.bvid) return;
            const card = findClosestVideoCard(element) || element;
            const target: DiscoveredTarget = {
                identity, card,
                cover: findCoverInElement(card) || elementCover,
                title: findTitleInCard(card, identity.bvid)
            };
            const previous = this.targets.get(element);
            // 挂载点必须一致，且实际角标容器内的 marker 仍在，才能跳过局部重绘。
            if (previous?.identity === identity && previous.card === card && previous.cover === target.cover &&
                previous.title === target.title && hasMarker(target.cover || element)) return;
            if (previous) this.clearTarget(element);
            this.targets.set(element, target);
            element.dataset.biliEnhancedProcessed = 'true';
            this.viewportObserver?.observe(element);
        });
    }

    /** 旧视频或失效链接的装饰不随复用节点保留。 */
    private clearTarget(element: HTMLElement) {
        const card = findClosestVideoCard(element) || element;
        card.querySelectorAll('.my-status-tag, .bili-res-badge, .bili-p-count, .bili-enhanced-marker')
            .forEach(badge => badge.remove());
        findTitleInCard(card)?.classList.remove('bili-title-downloaded', 'bili-title-favorited', 'bili-title-liked');
    }
}
