/**
 * 充电视频扫描器：接收 FilterEngine 的卡片和 BV 号，进入视口后限流查询。
 * 设置切换沿用现有观察器及请求队列，查询完成时应用最新模式。
 */
import { ChargingService } from './ChargingService';
import { ChargingUI } from './ChargingUI';
import { CardIdentity, FilterEngine, FilterMode } from '../../services/FilterEngine';
import { extensionContext } from '../../services/extensionContext';

const MAX_CONCURRENT = 4;

interface PendingCard {
  bvid: string;
  card: HTMLElement;
  queued: boolean;
  identity: CardIdentity;
}

export class ChargingScanner {
  private queue: PendingCard[] = [];
  private activeRequests = 0;
  private viewportObserver: IntersectionObserver;
  private pendingCards = new WeakMap<HTMLElement, PendingCard>();
  private mode: FilterMode = 'off';
  private identities = new WeakMap<HTMLElement, CardIdentity>();

  constructor(private service: ChargingService, private ui: ChargingUI) {
    // 在订阅同步扫描前建立视口观察器，首批卡片也能正常入队。
    this.viewportObserver = new IntersectionObserver((entries) => {
      if (!extensionContext.isActive()) return;
      entries.forEach(entry => {
        if (!entry.isIntersecting) return;
        const card = entry.target as HTMLElement;
        const pending = this.pendingCards.get(card);
        this.viewportObserver.unobserve(card);
        // 同批视口通知可能包含同一卡片多次进入记录，只入队一次。
        if (!pending || pending.queued) return;
        if (!FilterEngine.getInstance().isCurrent(card, pending.identity) || this.service.isCoolingDown()) {
          this.pendingCards.delete(card);
          return;
        }
        pending.queued = true;
        this.queue.push(pending);
        this.processQueue();
      });
    }, { rootMargin: '100px' });
    extensionContext.onInvalidated(() => {
      this.viewportObserver.disconnect();
      this.queue = [];
      this.pendingCards = new WeakMap();
      this.identities = new WeakMap();
    });
  }

  /** 更新后续扫描和在途请求使用的视觉模式。 */
  public updateMode(newMode: FilterMode) {
    if (!extensionContext.isActive()) return;
    this.mode = newMode;
  }

  /** 订阅共享扫描器；模块初始化时调用一次。 */
  public start() {
    if (!extensionContext.isActive()) return;
    const engine = FilterEngine.getInstance();
    engine.onScan((card, bvid) => this.processCard(card, bvid));
    const unsubscribe = this.service.onCooldownEnd(() => engine.reprocess());
    extensionContext.onInvalidated(unsubscribe);
    engine.start();
  }

  /** 优先使用卡片文字和已确认缓存，其余卡片等待进入视口。 */
  private processCard(card: HTMLElement, bvid: string | null) {
    if (!extensionContext.isActive()) return;
    const identity = FilterEngine.getInstance().getIdentity(card);
    if (this.identities.get(card) !== identity) {
      // 先移除旧视频的充电角标，避免把插件自己的文字识别成新视频的充电证据。
      card.querySelectorAll('.gemini-charging-badge').forEach(badge => badge.remove());
      this.identities.set(card, identity);
      this.viewportObserver.unobserve(card);
      this.pendingCards.delete(card);
    }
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
    this.pendingCards.set(card, { bvid, card, queued: false, identity });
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
    if (!extensionContext.isActive()) return;
    if (this.service.isCoolingDown()) {
      this.queue.forEach(item => {
        if (this.pendingCards.get(item.card) === item) this.pendingCards.delete(item.card);
      });
      this.queue = [];
      return;
    }

    while (extensionContext.isActive() && this.activeRequests < MAX_CONCURRENT && this.queue.length > 0) {
      const item = this.queue.shift()!;
      if (this.pendingCards.get(item.card) !== item ||
          !FilterEngine.getInstance().isCurrent(item.card, item.identity)) continue;
      this.activeRequests++;
      this.service.checkChargingStatus(item.bvid)
        .then(isCharging => {
          if (!FilterEngine.getInstance().isCurrent(item.card, item.identity)) return;
          if (isCharging) {
            this.applyCharging(item.card);
          } else if (this.service.isKnownSafe(item.bvid)) {
            this.ui.markSafe(item.card);
          }
        })
        .catch(error => {
          if (!extensionContext.isInvalidationError(error)) {
            console.warn('[ChargingScanner] 更新充电视频状态失败:', item.bvid, error);
          }
        })
        .finally(() => {
          // 同一 DOM 可能已排入新身份的请求，旧 finally 不能删除它。
          if (this.pendingCards.get(item.card) === item) this.pendingCards.delete(item.card);
          this.activeRequests--;
          this.processQueue();
        });
    }
  }
}
