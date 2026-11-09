// 空间动态投稿的模式切换与列表展示；原始视频和分页位置由 DynamicVideoService 获取。
import { SELECTORS } from '../constants/selectors';
import { DynamicVideoService, BiliDynamicVideo, DynamicVideoState } from '../services/DynamicVideoService';
import { extractUid } from '../utils/dom';
import { FilterEngine } from '../services/FilterEngine';
import { extensionContext } from '../services/extensionContext';

interface DynamicViewState {
    mid: number;
    data: DynamicVideoState | null;
    pending: Promise<DynamicVideoState> | null;
}

let isDynamicMode = false;
let viewState: DynamicViewState | null = null;

/** 共享当前批次，避免重复点击或列表重建时重复推进分页。 */
function loadVideos(state: DynamicViewState): Promise<DynamicVideoState> {
    extensionContext.assertActive();
    if (!state.pending) {
        const service = DynamicVideoService;
        state.pending = service.fetchBatch(state.mid, state.data).then(data => {
            extensionContext.assertActive();
            service.saveStateToSession(state.mid, data);
            state.data = data;
            return data;
        }).finally(() => {
            state.pending = null;
        });
    }
    return state.pending;
}

/** 等待动态入口或列表容器，完成、超时及上下文失效共用清理路径。 */
function waitForDynamicTarget(check: () => boolean) {
    if (!extensionContext.isActive()) return;
    let unsubscribe = () => {};
    const stop = () => {
        clearInterval(timer);
        clearTimeout(timeout);
        unsubscribe();
    };
    const timer = setInterval(() => {
        if (!extensionContext.isActive() || check()) stop();
    }, 100);
    const timeout = setTimeout(stop, 5000);
    unsubscribe = extensionContext.onInvalidated(stop);
}

/**
 * 空间动态视频模块
 * 负责在个人空间投稿页注入“动态投稿”分类，并渲染内容。
 */
export const SpaceDynamicModule = {
    init() {
        if (!extensionContext.isActive() || !location.href.includes('space.bilibili.com')) return;
        extensionContext.onInvalidated(() => {
            if (isDynamicMode) this.toggleNativeElements(true);
            isDynamicMode = false;
            viewState = null;
            document.querySelectorAll('.bili-enhanced-dynamic-tag').forEach(item => item.remove());
        });
        this.startObserver();
        this.checkPendingMode();
    },

    /**
     * 检查是否有待处理的动态模式切换（用于跨页面跳转后自动触发）
     */
    checkPendingMode() {
        const pending = sessionStorage.getItem('bili_enhanced_pending_dynamic');
        if (pending) {
            sessionStorage.removeItem('bili_enhanced_pending_dynamic');
            // 等待侧边栏项注入后点击它
            waitForDynamicTarget(() => {
                const dynamicItem = document.querySelector('.bili-enhanced-dynamic-tag') as HTMLElement;
                if (!dynamicItem) return false;
                this.switchToDynamicMode(dynamicItem);
                return true;
            });
        }
    },

    startObserver() {
        // 通过 FilterEngine 的统一 Observer 监听 DOM 变化
        FilterEngine.getInstance().onMutation(() => {
            // 支持在 /upload 及其子目录下注入，不再局限于 /video
            if (location.href.includes('/upload') || location.href.includes('/video')) {
                this.injectSidebarItem();
            }
        });
        
        if (location.href.includes('/upload') || location.href.includes('/video')) {
            this.injectSidebarItem();
        }
    },

    /**
     * 注入侧边栏项
     */
    injectSidebarItem() {
        if (!extensionContext.isActive()) return;
        if (document.querySelector('.bili-enhanced-dynamic-tag')) return;

        const sidebar = this.findSidebar();
        if (!sidebar) return;

        const isNewLayout = sidebar.classList.contains('contribution-side-nav');
        const isContributionSide = sidebar.classList.contains('contribution-side');
        const isSidenav = sidebar.classList.contains('side-nav') || sidebar.querySelector('.side-nav__item');
        const navContainer = isSidenav ? (sidebar.classList.contains('side-nav') ? sidebar : sidebar.querySelector('.side-nav') || sidebar) : sidebar;

        let dynamicItem: HTMLElement;
        if (isSidenav) {
            dynamicItem = document.createElement('div');
            dynamicItem.className = 'side-nav__item bili-enhanced-dynamic-tag';
            dynamicItem.innerHTML = `
                <div class="side-nav__item__main">
                    <span class="side-nav__item__main-text">动态投稿</span>
                </div>
                <div class="side-nav__item__sub" style="display:none;"><span class="side-nav__item__sub-text">0</span></div>
            `;
        } else if (isContributionSide) {
            dynamicItem = document.createElement('div');
            dynamicItem.className = 'contribution-side-item bili-enhanced-dynamic-tag';
            dynamicItem.innerHTML = `
                <div class="side-item-label"><span>动态投稿</span></div>
                <div class="side-item-count" style="display:none;"><span>0</span></div>
            `;
        } else {
            dynamicItem = document.createElement('li');
            dynamicItem.className = isNewLayout ? 'side-nav-item bili-enhanced-dynamic-tag' : 'item bili-enhanced-dynamic-tag';
            dynamicItem.innerHTML = isNewLayout ? 
                `<a class="nav-item"><span class="text">动态投稿</span></a><span class="num" style="display:none;">0</span>` : 
                `<a class="t"><span class="num" style="display: none;">0</span><span class="text">动态投稿</span></a>`;
        }

        dynamicItem.addEventListener('click', (e) => {
            if (!extensionContext.isActive()) return;
            e.preventDefault();
            e.stopPropagation();
            this.switchToDynamicMode(dynamicItem);
        }, { signal: extensionContext.signal });

        // 插入到“视频”之后
        const firstItem = navContainer.querySelector('.item, .side-nav-item, .contribution-side-item, .side-nav__item') || navContainer.firstChild;
        if (firstItem) {
            firstItem.after(dynamicItem);
        } else {
            navContainer.appendChild(dynamicItem);
        }

        // 尝试从缓存中预填数量统计，让用户进页面就能看到
        const mid = extractUid(location.href);
        if (mid) {
            const cached = DynamicVideoService.loadStateFromSession(mid);
            if (cached && cached.videos.length > 0) {
                this.updateTabCount(dynamicItem, cached.videos.length);
            }
        }

        // 监听整个导航容器的点击，使用捕获模式确保优先处理
        navContainer.addEventListener('click', (e) => {
            if (!extensionContext.isActive()) return;
            const target = e.target as HTMLElement;
            const item = target.closest('.item, .side-nav-item, .contribution-side-item, .side-nav__item');
            
            if (item && !item.classList.contains('bili-enhanced-dynamic-tag')) {
                // 如果点击的是原生项，且当前处于动态模式
                if (isDynamicMode) {
                    isDynamicMode = false;
                    
                    // 移除我们的激活状态
                    dynamicItem.classList.remove('active', SELECTORS.SPACE.ACTIVE_CLASS);
                    this.toggleNativeElements(true);
                }
            }
        }, { capture: true, signal: extensionContext.signal });
    },

    findSidebar(): HTMLElement | null {
        for (const selector of SELECTORS.SPACE.SIDEBAR_NAV) {
            const found = document.querySelector(selector);
            if (found) return found as HTMLElement;
        }
        return null;
    },

    /**
     * 切换到动态视频模式
     */
    switchToDynamicMode(activeItem: HTMLElement) {
        if (!extensionContext.isActive()) return;
        // 如果当前不是在投稿页的视频子项中，先跳转过去
        const isVideoPage = location.href.includes('/upload/video') || (location.href.endsWith('/video') && !location.href.includes('/upload'));
        if (!isVideoPage) {
            const mid = extractUid(location.href);
            if (mid) {
                sessionStorage.setItem('bili_enhanced_pending_dynamic', '1');
                location.href = `https://space.bilibili.com/${mid}/upload/video`;
                return;
            }
        }

        isDynamicMode = true;
        const sidebar = this.findSidebar();
        if (sidebar) {
            sidebar.querySelectorAll('.item, .side-nav-item, .contribution-side-item, .side-nav__item').forEach(item => {
                item.classList.remove(SELECTORS.SPACE.ACTIVE_CLASS, 'active', 'on', 'is-active');
            });
        }
        activeItem.classList.add('active', SELECTORS.SPACE.ACTIVE_CLASS);

        // 等待原生容器加载完成
        let nativeContainer = this.findVideoContainer();
        if (!nativeContainer) {
            waitForDynamicTarget(() => {
                if (!isDynamicMode || !activeItem.isConnected) return true;
                nativeContainer = this.findVideoContainer();
                if (!nativeContainer) return false;
                void this.executeSwitchToDynamicMode(activeItem, nativeContainer);
                return true;
            });
            return;
        }

        this.executeSwitchToDynamicMode(activeItem, nativeContainer);
    },

    /**
     * 执行真正的切换逻辑（确保容器已就绪）
     */
    async executeSwitchToDynamicMode(activeItem: HTMLElement, nativeContainer: HTMLElement) {
        if (!extensionContext.isActive()) return;
        // 隐藏原生分页和原生内容
        this.toggleNativeElements(false);
        nativeContainer.style.display = 'none';
        
        // 创建或获取我们的专用容器
        let dynamicContainer = document.getElementById('bili-enhanced-dynamic-container');
        if (!dynamicContainer) {
            dynamicContainer = document.createElement('div');
            dynamicContainer.id = 'bili-enhanced-dynamic-container';
            // 复制所有属性以确保 B 站的 Scoped CSS (data-v-*) 能生效
            for (const attr of nativeContainer.attributes) {
                if (attr.name !== 'id' && attr.name !== 'style') {
                    dynamicContainer.setAttribute(attr.name, attr.value);
                }
            }
            dynamicContainer.classList.add('bili-enhanced-dynamic-mode'); 
            nativeContainer.after(dynamicContainer);
        }
        
        dynamicContainer.style.display = '';

        const mid = extractUid(location.href);
        if (!mid) {
            dynamicContainer.innerHTML = '<div style="text-align: center; color: red;">未识别到 UID</div>';
            return;
        }

        const service = DynamicVideoService;

        // 同页切换保留原始数据；跨子页面加载时从 sessionStorage 恢复。
        if (!viewState || viewState.mid !== mid) {
            viewState = { mid, data: service.loadStateFromSession(mid), pending: null };
        }
        const state = viewState;
        if (state.data) {
            this.updateTabCount(activeItem, state.data.videos.length);
            this.renderVideos(dynamicContainer, state.data.videos);
            if (!state.pending) {
                this.renderLoadMore(dynamicContainer, state);
                return;
            }
        } else {
            dynamicContainer.innerHTML = '<div class="loading-state" style="text-align: center; padding: 20px;">正在加载动态视频...</div>';
        }

        try {
            const data = await loadVideos(state);
            // SPA 切换后，旧请求仍可保存缓存，但不能更新新页面的列表。
            if (!extensionContext.isActive() || viewState !== state || !dynamicContainer.isConnected || extractUid(location.href) !== mid) return;
            this.updateTabCount(activeItem, data.videos.length);
            this.renderVideos(dynamicContainer, data.videos);
            this.renderLoadMore(dynamicContainer, state);
        } catch (error) {
            if (extensionContext.isInvalidationError(error)) return;
            console.error('[SpaceDynamicModule] 获取动态视频失败', error);
            if (viewState === state && dynamicContainer.isConnected && extractUid(location.href) === mid) {
                if (state.data) {
                    this.renderVideos(dynamicContainer, state.data.videos);
                    this.renderLoadMore(dynamicContainer, state);
                } else {
                    dynamicContainer.innerHTML = '<div style="text-align: center; color: red;">获取动态视频失败</div>';
                }
            }
        }
    },

    /**
     * 更新标签上的统计数字
     */
    updateTabCount(activeItem: HTMLElement, count: number) {
        const countEl = activeItem.querySelector('.side-nav__item__sub-text, .side-item-count span, .num');
        const countWrapper = activeItem.querySelector('.side-nav__item__sub, .side-item-count');
        
        if (countEl) {
            countEl.textContent = count.toString();
        }
        if (countWrapper) {
            (countWrapper as HTMLElement).style.display = ''; // 确保显示
        }
    },

    /**
     * 隐藏/显示原生的分页等元素
     */
    toggleNativeElements(show: boolean) {
        const nativePagination = document.querySelector('.be-pager, .pager, .v-pager, .base-pagination-container, .video-footer, .video-pagination, .vui_pagenation');
        if (nativePagination) {
            (nativePagination as HTMLElement).style.display = show ? '' : 'none';
        }
        
        // 如果是切换回原生，则显示原生容器并隐藏我们的
        const nativeContainer = this.findVideoContainer();
        const dynamicContainer = document.getElementById('bili-enhanced-dynamic-container');
        if (show) {
            if (nativeContainer) nativeContainer.style.display = '';
            if (dynamicContainer) dynamicContainer.style.display = 'none';
        }
    },

    /**
     * 渲染加载更多按钮
     */
    renderLoadMore(container: HTMLElement, state: DynamicViewState) {
        // 先移除旧按钮
        const oldBtn = container.querySelector('.dynamic-load-more-btn');
        if (oldBtn) oldBtn.remove();

        const previous = state.data;
        if (!previous?.hasMore) return;

        const btnWrapper = document.createElement('div');
        btnWrapper.className = 'dynamic-load-more-btn';
        btnWrapper.style.cssText = 'text-align: center; padding: 30px 0; margin-top: 20px;';
        
        const btn = document.createElement('button');
        btn.innerText = '点击加载更多动态视频';
        btn.style.cssText = 'padding: 10px 30px; border-radius: 4px; border: 1px solid #00aeec; background: transparent; color: #00aeec; cursor: pointer; transition: all 0.3s;';
        
        btn.addEventListener('mouseover', () => {
            if (!extensionContext.isActive()) return;
            btn.style.background = '#00aeec'; btn.style.color = '#fff';
        }, { signal: extensionContext.signal });
        btn.addEventListener('mouseout', () => {
            if (!extensionContext.isActive()) return;
            btn.style.background = 'transparent'; btn.style.color = '#00aeec';
        }, { signal: extensionContext.signal });

        btn.addEventListener('click', async () => {
            if (!extensionContext.isActive() || state.pending || viewState !== state || !btn.isConnected) return;
            btn.disabled = true;
            btn.innerText = '正在加载...';
            
            try {
                const data = await loadVideos(state);
                // 切回动态模式会重建列表并等待同一请求，由新视图负责显示结果。
                if (!extensionContext.isActive() || viewState !== state || !btn.isConnected || extractUid(location.href) !== state.mid) return;

                // 追加原始数据并保留日期、时长等字段，不再从渲染后的 DOM 反推缓存。
                const added = data.videos.slice(previous.videos.length);
                if (added.length > 0) {
                    container.querySelector('.empty-state')?.remove();
                    this.appendVideos(container, added);
                }
                const dynamicTag = document.querySelector('.bili-enhanced-dynamic-tag') as HTMLElement;
                if (dynamicTag) {
                    this.updateTabCount(dynamicTag, data.videos.length);
                }
                this.renderLoadMore(container, state); // 重新把按钮放到底部
            } catch (error) {
                if (extensionContext.isInvalidationError(error)) return;
                console.error('[SpaceDynamicModule] 加载更多动态视频失败', error);
                btn.innerText = '加载失败，点击重试';
            } finally {
                if (extensionContext.isActive()) btn.disabled = false;
            }
        }, { signal: extensionContext.signal });

        btnWrapper.appendChild(btn);
        container.appendChild(btnWrapper);
    },

    findVideoContainer(): HTMLElement | null {
        for (const selector of SELECTORS.SPACE.VIDEO_LIST_CONTAINER) {
            const found = document.querySelector(selector);
            if (found) return found as HTMLElement;
        }
        return null;
    },

    /**
     * 渲染视频卡片列表
     */
    renderVideos(container: HTMLElement, videos: BiliDynamicVideo[]) {
        if (videos.length === 0) {
            container.innerHTML = '<div class="empty-state" style="text-align: center; padding: 20px;">暂无动态视频内容</div>';
            return;
        }

        container.innerHTML = '';
        this.appendVideos(container, videos);
    },

    /**
     * 追加视频卡片
     */
    appendVideos(container: HTMLElement, videos: BiliDynamicVideo[]) {
        videos.forEach(v => {
            const cardWrapper = document.createElement('div');
            cardWrapper.className = 'upload-video-card grid-mode';
            cardWrapper.dataset.v3852264d = ''; 
            
            const pubDateStr = new Date(v.pubDate).toLocaleDateString('zh-CN', { month: '2-digit', day: '2-digit' }).replace(/\//g, '-');

            cardWrapper.innerHTML = `
                <div class="upload-video-card__left">
                    <div class="upload-video-card__main">
                        <div class="bili-video-card">
                            <div class="bili-video-card__wrap">
                                <div class="bili-video-card__cover">
                                    <a class="bili-cover-card" href="//www.bilibili.com/video/${v.bvid}" target="_blank">
                                        <div class="bili-cover-card__thumbnail">
                                            <img src="${v.cover}@672w_378h_1c.webp" class="b-img__inner" alt="${v.title}">
                                        </div>
                                        <div class="bili-cover-card__stats">
                                            <div class="bili-cover-card__stat">
                                                <i class="sic-BDC-playdata_square_line"></i>
                                                <span>${v.playCount}</span>
                                            </div>
                                            <div class="bili-cover-card__stat">
                                                <i class="sic-BDC-danmu_square_line"></i>
                                                <span>${v.danmakuCount}</span>
                                            </div>
                                            <div class="bili-cover-card__stat">
                                                <span>${v.duration}</span>
                                            </div>
                                        </div>
                                    </a>
                                </div>
                                <div class="bili-video-card__details">
                                    <div class="bili-video-card__title" title="${v.title}">
                                        <a href="//www.bilibili.com/video/${v.bvid}" target="_blank">${v.title}</a>
                                    </div>
                                    <div class="bili-video-card__subtitle">
                                        <span>${pubDateStr}</span>
                                    </div>
                                </div>
                            </div>
                            <span class="bili-enhanced-marker" style="display: none;"></span>
                        </div>
                    </div>
                </div>
            `;
            container.appendChild(cardWrapper);
        });
    }
};
