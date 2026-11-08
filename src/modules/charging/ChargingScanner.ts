/**
 * 充电视频扫描器：接收 FilterEngine 的卡片和 BV 号，进入视口后限流查询。
 * 设置切换沿用现有观察器及请求队列，查询完成时应用最新模式。
 */
import { ChargingService } from './ChargingService';
import { ChargingUI } from './ChargingUI';
import { FilterEngine, FilterMode } from '../../services/FilterEngine';

const MAX_CONCURRENT = 4;

interface PendingCard {
  bvid: string;
  card: HTMLElement;
  queued: boolean;
}

export class ChargingScanner {
  private queue: PendingCard[] = [];
  private activeRequests = 0;
  private viewportObserver: IntersectionObserver;
  private pendingCards = new WeakMap<HTMLElement, PendingCard>();
  private mode: FilterMode = 'off';

  constructor(private service: ChargingService, private ui: ChargingUI) {
    // 在订阅同步扫描前建立视口观察器，首批卡片也能正常入队。
    this.viewportObserver = new IntersectionObserver((entries) => {
      entries.forEach(entry => {
        if (!entry.isIntersecting) return;
        const card = entry.target as HTMLElement;
        const pending = this.pendingCards.get(card);
        this.viewportObserver.unobserve(card);
        // 同批视口通知可能包含同一卡片多次进入记录，只入队一次。
        if (!pending || pending.queued) return;
        if (this.service.isCoolingDown()) {
          this.pendingCards.delete(card);
          return;
        }
        pending.queued = true;
        this.queue.push(pending);
        this.processQueue();
      });
    }, { rootMargin: '100px' });
  }

  /** 更新后续扫描和在途请求使用的视觉模式。 */
  public updateMode(newMode: FilterMode) {
    this.mode = newMode;
  }

  /** 订阅共享扫描器；模块初始化时调用一次。 */
  public start() {
    const engine = FilterEngine.getInstance();
    engine.onScan((card, bvid) => this.processCard(card, bvid));
    engine.start();
  }

  /** 优先使用卡片文字和已确认缓存，其余卡片等待进入视口。 */
  private processCard(card: HTMLElement, bvid: string | null) {
    if (card.innerText.includes('充电专属') || (bvid && this.service.isKnownCharging(bvid))) {
      this.applyCharging(card);
      return;
    }
    if (!bvid) return;
    if (this.service.isKnownSafe(bvid)) {
      this.ui.markSafe(card);
      return;
    }
    if (this.pendingCards.has(card) || this.service.isCoolingDown()) return;
    this.pendingCards.set(card, { bvid, card, queued: false });
    this.viewportObserver.observe(card);
  }

  /** 统一按当前模式展示已确认的充电视频。 */
  private applyCharging(card: HTMLElement) {
    if (this.mode === 'off') {
      this.ui.applyBadge(card);
    } else {
      this.ui.applyVisuals(card, this.mode);
    }
  }

  /** 限制并发，风控期间停止新请求；失败结果不标记为非充电。 */
  private processQueue() {
    if (this.service.isCoolingDown()) {
      this.queue.forEach(item => this.pendingCards.delete(item.card));
      this.queue = [];
      return;
    }

    while (this.activeRequests < MAX_CONCURRENT && this.queue.length > 0) {
      const item = this.queue.shift()!;
      this.activeRequests++;
      this.service.checkChargingStatus(item.bvid)
        .then(isCharging => {
          if (isCharging) {
            this.applyCharging(item.card);
          } else if (this.service.isKnownSafe(item.bvid)) {
            this.ui.markSafe(item.card);
          }
        })
        .catch(error => {
          console.warn('[ChargingScanner] 更新充电视频状态失败:', item.bvid, error);
        })
        .finally(() => {
          this.pendingCards.delete(item.card);
          this.activeRequests--;
          this.processQueue();
        });
    }
  }
}
