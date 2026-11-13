// 统一卡片身份、DOM 通知与多规则视觉效果，供筛选器和增强模块复用。
import { SELECTORS } from '../constants/selectors';
import { STORAGE_KEYS } from '../constants';
import { FilterMode, readFilterMode } from '../constants/filters';
import { extensionContext } from './extensionContext';
import { findVideoCardWrapper, extractBvid, findCoverInElement, isInsideExcludedArea } from '../utils/dom';

/**
 * Filter Engine Service
 * 
 * 统一管理视频卡片的过滤状态与视觉表现。
 * 各过滤器只报告条件是否命中，任一命中时应用唯一的共用处理方式。
 */

type FilterId = 'duration' | 'charging' | 'interaction' | 'resolution';

/** 引用本身表示一次卡片身份；同 BV 再次出现也可属于新的身份。 */
export interface CardIdentity {
    readonly bvid: string | null;
}

interface CardState {
    identity: CardIdentity;
    filters: Map<FilterId, boolean>;
    currentMode: FilterMode;
    wrapper: HTMLElement | null;
    mask: HTMLElement | null;
}

export class FilterEngine {
    private static instance: FilterEngine;
    private states: Map<HTMLElement, CardState> = new Map();
    private observer: MutationObserver | null = null;
    private scanListeners: ((card: HTMLElement, bvid: string | null) => void)[] = [];
    private mutationListeners: (() => void)[] = [];
    private scanTimeout: number | undefined;
    private scanStarted = false;
    private mode: FilterMode | null = null;

    private constructor() {
        extensionContext.onInvalidated(() => this.stop());
        this.observeMode();
    }

    /** 处理方式只在引擎读取一次；切换时重绘已有命中结果，不重新请求视频数据。 */
    private observeMode(): void {
        let changedDuringLoad = false;
        const update = (value: unknown) => {
            this.mode = readFilterMode(value);
            this.flushMutations();
            for (const [card, state] of this.states) {
                if (!card.isConnected || isInsideExcludedArea(card)) {
                    this.clearStyle(state);
                    this.states.delete(card);
                    continue;
                }
                // 切换效果前核对身份，不能重用上一视频的命中结果。
                this.getIdentity(card);
                this.recompute(card);
            }
        };
        const onChanged = (changes: Record<string, chrome.storage.StorageChange>, area: string) => {
            if (!extensionContext.isActive() || area !== 'sync' || !changes[STORAGE_KEYS.FILTER_MODE]) return;
            changedDuringLoad = true;
            try {
                update(changes[STORAGE_KEYS.FILTER_MODE].newValue);
            } catch (error) {
                console.error('[FilterEngine] 更新筛选处理方式失败:', error);
            }
        };
        chrome.storage.onChanged.addListener(onChanged);
        extensionContext.onInvalidated(() => chrome.storage.onChanged.removeListener(onChanged));
        void chrome.storage.sync.get(STORAGE_KEYS.FILTER_MODE).then(values => {
            if (extensionContext.isActive() && !changedDuringLoad) update(values[STORAGE_KEYS.FILTER_MODE]);
        }).catch(error => {
            if (!extensionContext.isInvalidationError(error)) {
                console.error('[FilterEngine] 读取筛选处理方式失败:', error);
            }
        });
    }

    /** 上下文失效后终止共享扫描，并释放旧任务和节点引用。 */
    private stop() {
        this.observer?.disconnect();
        this.observer = null;
        window.clearTimeout(this.scanTimeout);
        this.scanTimeout = undefined;
        this.scanStarted = false;
        this.scanListeners = [];
        this.mutationListeners = [];
        this.states.clear();
    }

    public static getInstance(): FilterEngine {
        if (!FilterEngine.instance) {
            FilterEngine.instance = new FilterEngine();
        }
        return FilterEngine.instance;
    }

    /**
     * 注册扫描监听器（视频卡片级别）
     */
    public onScan(callback: (card: HTMLElement, bvid: string | null) => void) {
        if (!extensionContext.isActive()) return;
        this.scanListeners.push(callback);
        // 如果扫描已启动，立即扫一遍
        if (this.scanStarted) this.scan();
    }

    /**
     * 注册通用 DOM 变化监听器，避免各模块各自创建 MutationObserver
     */
    public onMutation(callback: () => void) {
        if (!extensionContext.isActive()) return () => {};
        this.mutationListeners.push(callback);
        this.ensureObserver();
        return () => { this.mutationListeners = this.mutationListeners.filter(listener => listener !== callback); };
    }

    /** 启动共享观察，覆盖节点替换、文本更新及用户/视频链接变化。 */
    private ensureObserver() {
        if (!extensionContext.isActive() || this.observer) return;
        this.observer = new MutationObserver(records => this.handleMutations(records));
        this.observer.observe(document.body, {
            childList: true, subtree: true, characterData: true,
            attributes: true, attributeOldValue: true,
            // 根节点完成站点接管时，也通知等待挂载的内嵌筛选条。
            attributeFilter: ['href', 'data-key', 'class', SELECTORS.PAGE_LIFECYCLE.SSR_ATTRIBUTE]
        });
    }

    /** 插件装饰内部变化不影响原生卡片，避免渲染触发下一轮渲染。 */
    private isDecoration(node: Node): boolean {
        const element = node instanceof Element ? node : node.parentElement;
        return !!element?.closest(
            '.my-status-tag, .bili-res-badge, .bili-p-count, .bili-enhanced-marker, ' +
            '.gemini-charging-badge, .gemini-universal-mask, .gm-quick-fav-hover, ' +
            '.gm-toolbar-group, .bili-space-video-stats, .gemini-toast, ' +
            '#bili-enhancer-filter-bar, #bili-ms-display, #bili-enhancer-toast-container, #bili-hover-preview'
        );
    }

    /** 先失效旧身份再批量通知，保留一次观察批次内 A→B→A 的变化。 */
    private handleMutations(records: MutationRecord[]) {
        if (!extensionContext.isActive()) return;
        const invalidated = new Set<HTMLElement>();
        let changed = false;
        for (const record of records) {
            if (this.isDecoration(record.target)) continue;
            if (record.type === 'attributes') {
                const target = record.target as HTMLElement;
                const name = record.attributeName!;
                if (name === 'class') {
                    // 原生骨架、卡片类型及导航激活态可能只修改 class。
                    if (record.oldValue !== target.getAttribute(name)) changed = true;
                    continue;
                }
                const currentValue = target.getAttribute(name);
                // 用户空间链接没有 BV，但其变化仍须通知高亮等通用订阅者。
                if (record.oldValue !== currentValue) changed = true;
                if (extractBvid(record.oldValue) === extractBvid(currentValue)) continue;
                for (const element of this.states.keys()) {
                    if (element === target || element.contains(target)) invalidated.add(element);
                }
            } else if (record.type === 'childList') {
                const removed = Array.from(record.removedNodes);
                // 只添加装饰不需要扫描；装饰被原生重绘移除时仍须恢复。
                if (!removed.length && Array.from(record.addedNodes).every(node => this.isDecoration(node))) continue;
                for (const element of this.states.keys()) {
                    if (removed.some(node => node === element || node.contains(element))) {
                        invalidated.add(element);
                    } else if (element.contains(record.target) && removed.some(node => node instanceof Element &&
                        (node.matches(SELECTORS.SCANNER.VIDEO_LINK + ', ' + SELECTORS.SCANNER.DATA_KEY_BV) ||
                         node.querySelector(SELECTORS.SCANNER.VIDEO_LINK + ', ' + SELECTORS.SCANNER.DATA_KEY_BV)))) {
                        invalidated.add(element);
                    }
                }
            }
            changed = true;
        }
        for (const element of invalidated) this.resetState(element, this.tryExtractBvid(element));
        if (changed) this.debouncedScan();
    }

    /** 在异步结果写入前读取尚未派发的身份变化，避免微任务顺序留下旧写入窗口。 */
    private flushMutations() {
        const records = this.observer?.takeRecords();
        if (records?.length) this.handleMutations(records);
    }

    /** 返回当前 DOM 对应的身份对象，可用于保存异步任务的起点。 */
    public getIdentity(card: HTMLElement): CardIdentity {
        if (!extensionContext.isActive()) return { bvid: null };
        this.ensureObserver();
        this.flushMutations();
        const bvid = this.tryExtractBvid(card);
        const state = this.states.get(card);
        return state && state.identity.bvid === bvid ? state.identity : this.resetState(card, bvid).identity;
    }

    /** 同时校验节点存活、扫描区域、当前 BV 与身份引用，拒绝旧一轮响应。 */
    public isCurrent(card: HTMLElement, identity: CardIdentity): boolean {
        return extensionContext.isActive() && card.isConnected &&
            !isInsideExcludedArea(card) && this.getIdentity(card) === identity;
    }

    /** 身份变化时移除旧筛选效果，不把上一视频的结果带到复用节点。 */
    private resetState(card: HTMLElement, bvid: string | null): CardState {
        const previous = this.states.get(card);
        if (previous) this.clearStyle(previous);
        const state: CardState = { identity: { bvid }, filters: new Map(), currentMode: 'off', wrapper: null, mask: null };
        this.states.set(card, state);
        return state;
    }

    /**
     * 更新单条规则的命中结果，处理方式由引擎统一决定。
     */
    public setMatch(card: HTMLElement, filterId: FilterId, matched: boolean) {
        if (!extensionContext.isActive()) return;
        this.getIdentity(card);
        const state = this.states.get(card)!;
        // 设置重处理或异步回调可能直接写入，不能只依赖扫描入口排除顶栏。
        if (isInsideExcludedArea(card)) {
            this.clearStyle(state);
            this.states.delete(card);
            return;
        }
        state.filters.set(filterId, matched);
        this.recompute(card);
    }

    /**
     * 启动视频卡片扫描引擎
     */
    public start() {
        if (!extensionContext.isActive() || this.scanStarted) return;
        this.scanStarted = true;

        this.ensureObserver();
        this.scan();
    }

    /**
     * 强制重新扫描并应用所有过滤器
     */
    public reprocess(bvid?: string) {
        if (!extensionContext.isActive()) return;
        this.scanStarted = true;
        this.ensureObserver();
        this.scan(bvid);
    }

    /** 合并一批变更，不因持续 DOM 更新无限推迟处理。 */
    private debouncedScan() {
        if (!extensionContext.isActive() || this.scanTimeout !== undefined) return;
        this.scanTimeout = window.setTimeout(() => {
            this.scanTimeout = undefined;
            for (const callback of this.mutationListeners) {
                if (!extensionContext.isActive()) return;
                callback();
            }
            if (this.scanStarted) this.scan();
        }, 200);
    }

    private scan(onlyBvid?: string) {
        if (!extensionContext.isActive()) return;
        this.flushMutations();
        // 清理已脱离 DOM 或移入排除区域的状态，恢复旧过滤效果并失效在途结果。
        for (const [card, state] of this.states) {
            if (!card.isConnected || isInsideExcludedArea(card) ||
                (state.filters.size > 0 && !card.matches(SELECTORS.VIDEO_CARD.ENTITY.join(', ')))) {
                this.clearStyle(state);
                this.states.delete(card);
            }
        }
        const cards = document.querySelectorAll<HTMLElement>(SELECTORS.VIDEO_CARD.ENTITY.join(', '));
        cards.forEach(card => {
            // 顶栏和弹层也使用 .item 等通用类，不能作为视频卡片分发给筛选器。
            if (isInsideExcludedArea(card)) return;
            const identity = this.getIdentity(card);
            if (onlyBvid !== undefined && identity.bvid !== onlyBvid) return;
            for (const callback of this.scanListeners) {
                if (!extensionContext.isActive()) return;
                callback(card, identity.bvid);
            }
        });
    }

    private recompute(card: HTMLElement) {
        const state = this.states.get(card);
        if (!state) return;

        const matched = Array.from(state.filters.values()).some(Boolean);
        // 不处理时只移除视觉效果，保留命中结果供再次切换处理方式时使用。
        const finalMode: FilterMode = matched && this.mode ? this.mode : 'off';

        const wrapperChanged = (finalMode === 'hide' || finalMode === 'dim') && state.wrapper !== findVideoCardWrapper(card);
        const maskMissing = finalMode === 'mask' && (!state.mask?.isConnected || !card.contains(state.mask));
        if (state.currentMode !== finalMode || wrapperChanged || maskMissing) this.applyStyle(card, finalMode, state);
    }

    /** 清理实际写入过的节点，卡片脱离旧包装层后也能恢复旧布局。 */
    private clearStyle(state: CardState) {
        if (state.currentMode === 'hide') state.wrapper?.style.removeProperty('display');
        if (state.currentMode === 'dim') state.wrapper?.style.removeProperty('opacity');
        state.mask?.remove();
        state.wrapper = null;
        state.mask = null;
        state.currentMode = 'off';
    }

    /** 清除旧作用点后，在当前包装层或封面应用新的过滤效果。 */
    private applyStyle(card: HTMLElement, mode: FilterMode, state: CardState) {
        this.clearStyle(state);
        if (mode === 'hide' || mode === 'dim') {
            state.wrapper = findVideoCardWrapper(card);
            if (mode === 'hide') state.wrapper.style.setProperty('display', 'none', 'important');
            else state.wrapper.style.setProperty('opacity', '0.2', 'important');
        } else if (mode === 'mask') {
            state.mask = this.addMask(card);
        }
        state.currentMode = mode;
    }

    private tryExtractBvid(card: HTMLElement): string | null {
        // 视频身份只来自链接自身与原生 data-key，不维护第二份 BV 镜像。
        if (card instanceof HTMLAnchorElement) {
            return extractBvid(card.getAttribute('href')) || extractBvid(card.getAttribute('data-key'));
        }
        if (card.dataset.key?.startsWith('BV')) return extractBvid(card.dataset.key);
        const link = card.querySelector<HTMLAnchorElement>(SELECTORS.SCANNER.VIDEO_LINK);
        if (link) return extractBvid(link.getAttribute('href'));
        const withKey = card.querySelector<HTMLElement>(SELECTORS.SCANNER.DATA_KEY_BV);
        if (withKey) return extractBvid(withKey.dataset.key ?? null);
        return null;
    }

    private addMask(card: HTMLElement): HTMLElement {
        const cover = findCoverInElement(card) || card;
        if (getComputedStyle(cover).position === 'static') {
            cover.style.position = 'relative';
        }

        let mask = cover.querySelector<HTMLElement>('.gemini-universal-mask');
        if (!mask) {
            mask = document.createElement('div');
            mask.className = 'gemini-universal-mask';
            // 参考 ChargingUI 的样式，但更通用
            mask.setAttribute('style', `
                position: absolute; top: 0; left: 0; width: 100%; height: 100%;
                background: rgba(0, 0, 0, 0.65); z-index: 10;
                display: flex; align-items: center; justify-content: center;
                backdrop-filter: blur(1px); border-radius: inherit;
                pointer-events: none; color: white;
            `);
            mask.innerHTML = `<span style="font-size:14px;">已屏蔽</span>`;
            cover.appendChild(mask);
        }
        return mask;
    }
}
