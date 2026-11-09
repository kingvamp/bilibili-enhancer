// 供 PageScanner 和状态订阅调度卡片渲染，下载即时显示，网络查询限制并发。
import { CardIdentity, FilterEngine } from '../../services/FilterEngine';
import { extensionContext } from '../../services/extensionContext';
import { renderDownloadedBadge, renderStatusBadge, renderInfoBadges, isCurrentTarget } from './badges';
import { ThumbnailSettings, ThumbnailTarget } from './types';
import { findTitleInCard, findClosestVideoCard, findCoverInElement, ensureLayeredContext, addMarker } from '../../utils/dom';

interface RenderTask {
    bvid: string;
    element: HTMLElement;
    identity: CardIdentity;
}

export class ThumbnailRenderer {
    private queue: RenderTask[] = [];
    // 为了兼顾性能与安全性（防止 B 站 API 频率限制），将并发数控制在 3 个
    private maxConcurrency = 3;
    private activeTasks = 0;

    constructor(private settings: ThumbnailSettings) {
        extensionContext.onInvalidated(() => { this.queue = []; });
    }

    /**
     * 将元素加入渲染队列
     */
    public enqueue(element: HTMLElement, bvid: string) {
        if (!extensionContext.isActive()) return;
        const identity = FilterEngine.getInstance().getIdentity(element);
        if (identity.bvid !== bvid) return;
        // 同一节点的新身份替换尚未开始的旧任务；已开始任务在写入前检查身份。
        this.queue = this.queue.filter(task => task.element !== element);

        // 1. 第一阶段：即时渲染 (同步/本地数据)
        // 确保本地状态（如：已下载变色）能够瞬间响应，不进并发队列
        const target = this.findTarget(element, bvid, identity);
        target.container.querySelectorAll('.my-status-tag, .bili-res-badge, .bili-p-count').forEach(badge => badge.remove());
        target.titleEl?.classList.remove('bili-title-downloaded', 'bili-title-favorited', 'bili-title-liked');
        renderDownloadedBadge(target, this.settings);
        // 标记写入实际角标容器，原生重绘容器内部时也能被扫描器重新发现。
        addMarker(target.container);

        // 2. 第二阶段：进队列排队处理异步/网络任务
        this.queue.push({ bvid, element, identity });
        this.startProcessing();
    }

    /** 重新渲染已扫描的视频封面，响应设置和下载历史变化。 */
    public refreshAll() {
        if (!extensionContext.isActive()) return;
        const processed = document.querySelectorAll('[data-bili-enhanced-processed="true"]');
        processed.forEach(el => {
            const element = el as HTMLElement;
            const bvid = FilterEngine.getInstance().getIdentity(element).bvid;
            if (bvid) this.enqueue(element, bvid);
        });
    }

    /** 刷新指定视频的所有已扫描卡片，复用现有角标样式和标题状态优先级。 */
    public refreshVideo(bvid: string) {
        if (!extensionContext.isActive()) return;
        const processed = document.querySelectorAll<HTMLElement>('[data-bili-enhanced-processed="true"]');
        processed.forEach(element => {
            if (FilterEngine.getInstance().getIdentity(element).bvid === bvid) this.enqueue(element, bvid);
        });
    }

    /** 按固定并发数取出任务，每个任务结束后继续消费队列。 */
    private startProcessing() {
        while (extensionContext.isActive() && this.activeTasks < this.maxConcurrency && this.queue.length > 0) {
            const task = this.queue.shift()!;
            this.activeTasks++;
            this.processTask(task).finally(() => {
                this.activeTasks--;
                this.startProcessing();
            });
        }
    }

    /** 固定先处理互动、再处理视频信息；单项失败保留日志并继续下一项。 */
    private async processTask(task: RenderTask) {
        const { bvid, element, identity } = task;
        if (!FilterEngine.getInstance().isCurrent(element, identity)) return;
        const target = this.findTarget(element, bvid, identity);
        if (!target.titleEl || !isCurrentTarget(target)) return;

        // 下载标优先，已下载时不再请求互动与分辨率信息。
        if (!target.titleEl.classList.contains('bili-title-downloaded')) {
            try {
                await renderStatusBadge(target, this.settings);
            } catch (error) {
                if (!extensionContext.isInvalidationError(error)) {
                    console.error('[ThumbnailRenderer] 渲染互动角标失败:', error);
                }
            }
        }

        // 查询期间可能有下载历史更新，继续处理前按最新标题状态决定优先级。
        if (isCurrentTarget(target) && !target.titleEl.classList.contains('bili-title-downloaded')) {
            try {
                await renderInfoBadges(target, this.settings);
            } catch (error) {
                if (!extensionContext.isInvalidationError(error)) {
                    console.error('[ThumbnailRenderer] 渲染视频信息角标失败:', error);
                }
            }
        }
        if (isCurrentTarget(target)) addMarker(target.container);
    }

    /** 即时渲染和出队时分别定位，避免排队期间的 DOM 重绘留下旧挂载点。 */
    private findTarget(element: HTMLElement, bvid: string, identity: CardIdentity): ThumbnailTarget {
        const card = findClosestVideoCard(element) || element;
        const titleEl = findTitleInCard(card, bvid);
        const coverEl = findCoverInElement(card) || findCoverInElement(element);
        const container = coverEl || element;
        ensureLayeredContext(container);
        return { element, bvid, identity, card, titleEl, container };
    }
}
