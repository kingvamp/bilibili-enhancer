// 根据当前账号的关注快照协调页面高亮；复用 FilterEngine 通知和后台同步服务。
import { SYNC_FOLLOW_LIST, type PageMessage } from '../types/messages';
import { Module } from '../types';
import { showToast } from '../utils/toast';
import { SELECTORS } from '../constants/selectors';
import { STORAGE_KEYS } from '../constants';
import { extractUid } from '../utils/dom';
import { FilterEngine } from '../services/FilterEngine';
import { getFollowListStorageKey, isFollowListSnapshot } from '../services/followList';
import { extensionContext, sendExtensionMessage } from '../services/extensionContext';

// CSS 样式 (玫红色高亮)
const CSS = `
    .bili-followed-user {
        color: #ff005c !important;
        font-weight: bold;
        background-color: transparent !important;
        text-decoration: none !important;
    }
    .bili-followed-avatar img {
        box-shadow: 0 0 0 2px #ff005c !important;
        border-radius: 50%;
    }
`;

let isRunning = false;
let activeUID: string | null = null;
let followSet = new Set<number>();
let styleEl: HTMLStyleElement | null = null;
let requestVersion = 0;
let cacheVersion = 0;

/** 读取当前登录账号；退出登录不再使用上一账号的关注关系。 */
function getMyUID(): string | null {
    const match = document.cookie.match(/(?:^|;\s*)DedeUserID=([1-9]\d*)(?:;|$)/);
    return match ? match[1] : null;
}

/** 注入本模块样式，关闭时统一移除。 */
function injectStyle(): void {
    styleEl = document.getElementById('bili-highlight-style') as HTMLStyleElement | null;
    if (styleEl) return;
    styleEl = document.createElement('style');
    styleEl.id = 'bili-highlight-style';
    styleEl.textContent = CSS;
    document.head.appendChild(styleEl);
}

/** 只在状态变化时写 class，避免共享观察器反复触发无效扫描。 */
function setHighlightClass(element: HTMLElement, name: string, enabled: boolean): void {
    if (element.classList.contains(name) !== enabled) element.classList.toggle(name, enabled);
}

/** 每轮按当前链接重新判定，同时撤销取关、节点复用和空列表留下的旧标记。 */
function highlight(): void {
    const links = document.querySelectorAll<HTMLElement>(
        `${SELECTORS.USER.SPACE_LINK}, .bili-followed-user, .bili-followed-avatar`
    );
    for (const element of links) {
        const uid = element instanceof HTMLAnchorElement ? extractUid(element.href) : null;
        const followed = isRunning && uid !== null && followSet.has(uid) && !element.closest(SELECTORS.DYNAMIC_PANEL);
        const hasImage = !!element.querySelector('img');
        setHighlightClass(element, 'bili-followed-avatar', followed && hasImage);
        setHighlightClass(element, 'bili-followed-user', followed && !hasImage &&
            element.innerText.trim().length > 0 && !element.classList.contains('bili-header-m-avatar-icon'));
    }
}

/** 账号变化时立即丢弃旧内存关系，并失效上一账号的异步请求。 */
function updateAccount(): boolean {
    const uid = getMyUID();
    if (uid === activeUID) return false;
    activeUID = uid;
    followSet.clear();
    requestVersion++;
    return true;
}

/** 统一处理页面变化和标签页重新激活；账号更换后重新读取对应快照。 */
function refreshHighlights(): void {
    if (!isRunning) return;
    if (!extensionContext.isActive()) {
        stop();
        return;
    }
    if (updateAccount()) void syncFollowList(false);
    highlight();
}

/** 仅接受当前启用轮次、当前账号的响应；后收到的旧读取不能覆盖存储通知。 */
async function syncFollowList(force: boolean): Promise<void> {
    if (!extensionContext.isActive()) return;
    updateAccount();
    highlight();
    const uid = activeUID;
    if (!uid) {
        if (force) showToast('❌ 未登录，无法获取关注列表');
        return;
    }
    const version = ++requestVersion;
    const observedCacheVersion = cacheVersion;
    if (force) showToast('🔄 开始同步关注列表...');
    try {
        const response = await sendExtensionMessage({
            action: 'fetchFollowList', vmid: uid, force
        });
        if (!extensionContext.isActive()) return;
        if (!response?.success) throw new Error(response?.error || '后台未确认关注列表同步成功');
        if (!isFollowListSnapshot(response.data, uid)) throw new Error('关注列表快照无效');
        if (!isRunning || version !== requestVersion) return;
        if (getMyUID() !== uid) {
            refreshHighlights();
            return;
        }
        if (observedCacheVersion === cacheVersion) {
            followSet = new Set(response.data.list);
            highlight();
        }
        if (force) showToast(`✅ 同步完成，共 ${followSet.size} 人`);
    } catch (error) {
        if (extensionContext.isInvalidationError(error)) return;
        console.error('[HighlightFollowed] 同步关注列表失败:', error);
        refreshHighlights();
        if (force && isRunning && version === requestVersion) {
            showToast(`❌ 同步失败：${error instanceof Error ? error.message : String(error)}`);
        }
    }
}

/** 开启时读取当前账号；后台决定使用有效缓存还是执行完整同步。 */
function start(): void {
    if (!extensionContext.isActive() || isRunning) return;
    isRunning = true;
    injectStyle();
    void syncFollowList(false);
}

/** 关闭后失效在途响应并撤销标记，存储通知不得重新添加样式。 */
function stop(): void {
    isRunning = false;
    requestVersion++;
    followSet.clear();
    styleEl?.remove();
    styleEl = null;
    highlight();
}

export const HighlightFollowedModule: Module = {
    init: () => {
        if (!extensionContext.isActive()) return;
        extensionContext.onInvalidated(stop);
        // 共享观察器已合并页面变化，无需再叠加会被持续变化推迟的防抖。
        FilterEngine.getInstance().onMutation(refreshHighlights);
        window.addEventListener('focus', refreshHighlights, { signal: extensionContext.signal });
        document.addEventListener('visibilitychange', () => {
            if (!document.hidden) refreshHighlights();
        }, { signal: extensionContext.signal });

        // 先订阅再读取设置，防止较晚返回的初始化读取覆盖用户刚刚关闭的状态。
        let settingsChanged = false;
        chrome.storage.onChanged.addListener((changes, area) => {
            if (!extensionContext.isActive()) return;
            if (area === 'sync' && changes[STORAGE_KEYS.HIGHLIGHT]) {
                settingsChanged = true;
                (changes[STORAGE_KEYS.HIGHLIGHT].newValue ?? true) ? start() : stop();
            }
            if (area !== 'local' || !isRunning) return;
            if (getMyUID() !== activeUID) refreshHighlights();
            if (!activeUID) return;
            const change = changes[getFollowListStorageKey(activeUID)];
            if (!change) return;
            cacheVersion++;
            if (isFollowListSnapshot(change.newValue, activeUID)) {
                followSet = new Set(change.newValue.list);
            } else {
                followSet.clear();
                if (change.newValue !== undefined) console.error('[HighlightFollowed] 关注列表缓存格式无效');
            }
            highlight();
        });
        chrome.storage.sync.get([STORAGE_KEYS.HIGHLIGHT], result => {
            const error = chrome.runtime.lastError;
            if (!extensionContext.isActive() || (error && extensionContext.isInvalidationError(error))) return;
            if (error) {
                console.error('[HighlightFollowed] 读取高亮设置失败:', error.message);
                return;
            }
            if (!settingsChanged && (result[STORAGE_KEYS.HIGHLIGHT] ?? true)) start();
        });

        // Popup 只需通知当前页面；后台提交后所有标签页都会收到同一份快照。
        chrome.runtime.onMessage.addListener((request: PageMessage) => {
            if (!extensionContext.isActive()) return;
            if (request?.action !== SYNC_FOLLOW_LIST) return;
            if (isRunning) void syncFollowList(true);
            else showToast('请先开启高亮功能');
        });
    }
};