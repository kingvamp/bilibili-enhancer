// 管理播放页快捷收藏按钮；每次视频或按钮挂载变化建立独立目标身份。
import { FavoriteService } from '../../services/favorite';
import { ICONS } from '../../constants/icons';
import { extractBvid } from '../../utils/dom';
import { ToolbarManager } from '../../services/toolbarManager';
import { extensionContext } from '../../services/extensionContext';

interface FavoriteTarget {
    bvid: string;
    button: HTMLElement;
}

export class ToolbarFavButton {
    private service = FavoriteService.getInstance();
    private target: FavoriteTarget | null = null;
    private resetTimer: number | undefined;

    constructor() {
        extensionContext.onInvalidated(() => {
            window.clearTimeout(this.resetTimer);
            if (this.target) this.target.button.onclick = null;
            this.target = null;
        });
        ToolbarManager.getInstance().register({
            id: 'gm-one-click-fav-btn',
            order: 10,
            render: container => this.renderInternal(container)
        });
    }

    /** 只在当前视频或按钮实例变化时重新绑定和查询。 */
    private renderInternal(btn: HTMLElement) {
        if (!extensionContext.isActive()) return;
        const bvid = extractBvid(location.href);
        btn.style.display = bvid ? 'inline-flex' : 'none';
        if (!bvid) {
            this.target = null;
            return;
        }
        if (this.target?.bvid === bvid && this.target.button === btn && btn.innerHTML) return;
        const target: FavoriteTarget = { bvid, button: btn };
        this.target = target;
        this.resetButton(btn);
        this.service.checkIsFavorited(bvid).then(isFav => {
            if (isFav && this.isCurrent(target)) this.markAsSuccess(btn);
        }).catch(error => {
            if (extensionContext.isInvalidationError(error)) return;
            console.error('[ToolbarFavButton] 查询收藏状态失败:', error);
        });

        btn.onclick = async () => {
            if (!this.isCurrent(target) || btn.dataset.loading === 'true') return;
            btn.dataset.loading = 'true';
            const span = btn.querySelector('span')!;
            span.innerText = '稍等...';
            try {
                await this.service.doFavorite(bvid);
                if (this.isCurrent(target)) this.markAsSuccess(btn);
            } catch (error) {
                if (extensionContext.isInvalidationError(error)) return;
                console.error('[ToolbarFavButton] 收藏失败:', error);
                if (!this.isCurrent(target)) return;
                span.innerText = '错误';
                btn.title = String(error);
                window.clearTimeout(this.resetTimer);
                this.resetTimer = window.setTimeout(() => {
                    this.resetTimer = undefined;
                    if (!this.isCurrent(target)) return;
                    span.innerText = '一键收藏';
                    btn.dataset.loading = 'false';
                }, 2000);
            }
        };
    }

    /** 旧视频的查询或收藏结果不能覆盖当前按钮。 */
    private isCurrent(target: FavoriteTarget): boolean {
        return extensionContext.isActive() && this.target === target &&
            target.button.isConnected && extractBvid(location.href) === target.bvid;
    }

    /** 恢复新视频的可点击收藏按钮。 */
    private resetButton(btn: HTMLElement) {
        btn.innerHTML = ICONS.HEART + '<span>一键收藏</span>';
        btn.classList.remove('gm-fav-success', 'gm-item-active');
        btn.style.pointerEvents = 'auto';
        btn.dataset.loading = 'false';
        btn.title = '';
    }

    /** 展示已确认的收藏结果。 */
    private markAsSuccess(btn: HTMLElement) {
        btn.innerHTML = ICONS.CHECK + '<span>已收藏</span>';
        btn.classList.add('gm-fav-success', 'gm-item-active');
        btn.style.pointerEvents = 'none';
    }
}
