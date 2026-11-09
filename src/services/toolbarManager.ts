// 管理播放页增强按钮的注册、排序与挂载，供封面、下载和收藏模块复用。
import { SELECTORS } from '../constants/selectors';
import { extensionContext } from './extensionContext';

export interface ToolbarItem {
    id: string;
    order: number; // 排序权重，小的排在前面
    render: (container: HTMLElement) => void;
}

export class ToolbarManager {
    private static instance: ToolbarManager;
    private items: ToolbarItem[] = [];

    private observer: MutationObserver | null = null;
    private refreshTimer: ReturnType<typeof setTimeout> | undefined;
    private navigationTimer: ReturnType<typeof setTimeout> | undefined;
    private urlTimer: ReturnType<typeof setInterval> | undefined;

    private constructor() {
        extensionContext.onInvalidated(() => this.stop());
    }

    /** 上下文失效后释放观察器与所有延迟刷新，旧页面不再挂载按钮。 */
    private stop() {
        this.observer?.disconnect();
        this.observer = null;
        clearTimeout(this.refreshTimer);
        clearTimeout(this.navigationTimer);
        clearInterval(this.urlTimer);
        this.items = [];
    }

    public static getInstance(): ToolbarManager {
        if (!ToolbarManager.instance) {
            ToolbarManager.instance = new ToolbarManager();
        }
        return ToolbarManager.instance;
    }

    /**
     * 注册按钮
     */
    public register(item: ToolbarItem) {
        if (!extensionContext.isActive()) return;
        if (this.items.some(i => i.id === item.id)) return;
        this.items.push(item);
        this.items.sort((a, b) => a.order - b.order);
    }

    /** 根据当前播放页 DOM 挂载工具栏并渲染按钮。 */
    public refresh() {
        if (!extensionContext.isActive()) return;
        const toolbar = document.querySelector<HTMLElement>(SELECTORS.PLAY_PAGE.TOOLBAR_LEFT.join(', '));
        if (!toolbar) return;

        let group = document.getElementById('gm-enhancer-toolbar-group');
        if (!group) {
            group = document.createElement('div');
            group.id = 'gm-enhancer-toolbar-group';
            group.className = 'gm-toolbar-group';
        }

        // 只有当 group 不在当前 toolbar 下时才执行插入。
        if (group.parentElement !== toolbar) {
            toolbar.appendChild(group);
        }
        this.renderItems(group);
    }

    /** 使用本次找到的容器渲染按钮，不保留可失效的 DOM 引用。 */
    private renderItems(group: HTMLElement) {
        this.items.forEach((item, index) => {
            if (!extensionContext.isActive()) return;
            let itemContainer = document.getElementById(item.id);
            if (!itemContainer) {
                itemContainer = document.createElement('div');
                itemContainer.id = item.id;
                itemContainer.className = 'gm-toolbar-item';
            }

            // 只有当位置不对时才执行 appendChild (减少 DOM 变动通知)
            if (group.children[index] !== itemContainer) {
                group.insertBefore(itemContainer, group.children[index] || null);
            }

            item.render(itemContainer);
        });
    }

    /**
     * 启动监听 (SPA 兼容)
     */
    public startObserver() {
        if (!extensionContext.isActive() || this.observer) return;

        // 1. 尝试寻找更窄的观察范围
        const targetNode = document.querySelector(SELECTORS.PLAY_PAGE.INFO_CONTAINER.join(', ')) || document.body;

        this.observer = new MutationObserver((mutations) => {
            if (!extensionContext.isActive()) return;

            const isRelevant = mutations.some(m => {
                const target = m.target as HTMLElement;
                if (!target || !target.classList) return false;

                // 排除顶栏和导航栏的日常闪烁，不理会它们的变动
                if (target.closest(SELECTORS.SCANNER.EXCLUDED_AREAS.join(', '))) return false;

                // 仅关注工具栏或相关业务容器
                return SELECTORS.PLAY_PAGE.TOOLBAR_LEFT.some(s => target.classList.contains(s.slice(1))) ||
                    target.id === 'arc_toolbar_report' ||
                    target.classList.contains('video-info-container');
            });

            if (isRelevant) {
                clearTimeout(this.refreshTimer);
                this.refreshTimer = setTimeout(() => this.refresh(), 50);
            }
        });

        this.observer.observe(targetNode, { childList: true, subtree: true });
        this.refresh();
        if (!extensionContext.isActive()) return;

        // 2. 增加 URL 变更监听 (处理 SPA 切换)
        let lastUrl = location.href;
        this.urlTimer = setInterval(() => {
            if (!extensionContext.isActive()) return;
            const currentUrl = location.href;
            if (currentUrl !== lastUrl) {
                lastUrl = currentUrl;
                // URL 变更后，可能 DOM 还没更新，稍微延迟一点刷新
                clearTimeout(this.navigationTimer);
                this.navigationTimer = setTimeout(() => this.refresh(), 500);
            }
        }, 1000);
    }
}
