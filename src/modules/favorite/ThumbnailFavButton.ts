// 在列表封面提供快捷收藏；卡片复用时替换绑定，异步结果只更新原来的目标。
import { FavoriteService } from '../../services/favorite';
import { FilterEngine, CardIdentity } from '../../services/FilterEngine';
import { SELECTORS } from '../../constants/selectors';
import { isFavoritePage, findCoverInElement } from '../../utils/dom';
import { extensionContext } from '../../services/extensionContext';

interface FavoriteBinding {
    identity: CardIdentity;
    button: HTMLElement;
    dispose: () => void;
}

export class ThumbnailFavButton {
    private service = FavoriteService.getInstance();
    private bindings = new WeakMap<HTMLElement, FavoriteBinding>();
    private timers = new Set<number>();

    constructor() {
        extensionContext.onInvalidated(() => {
            this.timers.forEach(timer => window.clearTimeout(timer));
            this.timers.clear();
        });
    }

    /** 识别新封面或被复用的链接，不再单独维护启用状态。 */
    public process() {
        if (!extensionContext.isActive()) return;
        // 收藏夹内不重复显示快捷收藏入口。
        if (isFavoritePage()) return;
        const engine = FilterEngine.getInstance();
        document.querySelectorAll<HTMLAnchorElement>(SELECTORS.SCANNER.VIDEO_LINK).forEach(anchor => {
            const identity = engine.getIdentity(anchor);
            const previous = this.bindings.get(anchor);
            if (previous?.identity === identity &&
                (previous.button.isConnected || previous.button.classList.contains('gm-fav-success'))) return;
            previous?.dispose();
            this.bindings.delete(anchor);

            if (!identity.bvid || anchor.closest(SELECTORS.SCANNER.EXCLUDED_AREAS.join(', '))) return;
            if (!findCoverInElement(anchor)) return;
            const bvid = identity.bvid;
            anchor.classList.add('gm-fav-rel-parent');
            const btn = document.createElement('div');
            btn.className = 'gm-quick-fav-hover';
            btn.innerText = '❤+';
            btn.title = '一键收藏到默认收藏夹';

            // 请求期间可发生 A→B→A，使用身份对象而非仅比较 BV 字符串。
            const isCurrent = () => extensionContext.isActive() && btn.isConnected &&
                this.bindings.get(anchor)?.identity === identity && engine.isCurrent(anchor, identity);
            let hasCheckedStatus = false;
            const checkStatus = async () => {
                if (!isCurrent() || hasCheckedStatus) return;
                hasCheckedStatus = true;
                try {
                    const isFav = await this.service.checkIsFavorited(bvid);
                    if (isCurrent() && isFav) this.markAsSuccess(btn);
                } catch (error) {
                    if (extensionContext.isInvalidationError(error)) return;
                    console.error('[ThumbnailFavButton] 查询收藏状态失败:', error);
                }
            };
            const onClick = async (event: MouseEvent) => {
                if (!isCurrent()) return;
                event.preventDefault();
                event.stopPropagation();
                if (btn.dataset.loading === 'true') return;
                btn.dataset.loading = 'true';
                const originalText = btn.innerText;
                btn.innerText = '...';
                try {
                    await this.service.doFavorite(bvid);
                    if (!isCurrent()) return;
                    this.markAsSuccess(btn);
                    const timer = window.setTimeout(() => {
                        this.timers.delete(timer);
                        if (isCurrent()) btn.remove();
                    }, 1500);
                    this.timers.add(timer);
                } catch (error) {
                    if (extensionContext.isInvalidationError(error)) return;
                    console.error('[ThumbnailFavButton] 收藏失败:', error);
                    if (!isCurrent()) return;
                    btn.innerText = '!';
                    btn.title = String(error);
                    const timer = window.setTimeout(() => {
                        this.timers.delete(timer);
                        if (!isCurrent()) return;
                        btn.innerText = originalText;
                        btn.dataset.loading = 'false';
                    }, 2000);
                    this.timers.add(timer);
                }
            };
            anchor.addEventListener('mouseenter', checkStatus, { signal: extensionContext.signal });
            btn.addEventListener('click', onClick, { signal: extensionContext.signal });
            this.bindings.set(anchor, {
                identity, button: btn,
                dispose: () => {
                    anchor.removeEventListener('mouseenter', checkStatus);
                    btn.removeEventListener('click', onClick);
                    btn.remove();
                }
            });
            anchor.appendChild(btn);
        });
    }

    /** 标记已确认收藏的按钮，阻止重复提交。 */
    private markAsSuccess(btn: HTMLElement) {
        btn.innerText = '✔';
        btn.style.backgroundColor = '#4caf50';
        btn.style.pointerEvents = 'none';
        btn.classList.add('gm-fav-success');
    }
}
