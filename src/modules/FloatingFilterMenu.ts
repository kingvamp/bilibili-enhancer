/**
 * Floating Filter Menu Module
 * 为 B 站特定页面（投稿、搜索、稍后再看）提供一个精致的悬浮筛选菜单。
 */

import { Module } from '../types';
import { STORAGE_KEYS } from '../constants';
import { extensionContext, saveExtensionSettings } from '../services/extensionContext';
import { readChargingMode } from './charging/settings';
import { bindFilterMenuDrag, getAlignmentClass, setAlignmentClass } from './floatingFilterMenuDrag';





export const FloatingFilterMenuModule: Module = {
    init: () => {
        if (!extensionContext.isActive()) return;
        createMenu();
        startVisibilityMonitor();
    }
};

/**
 * 判断当前是否为视频播放页
 */
function isPlaybackPage() {
    const path = window.location.pathname;
    return path.startsWith('/video/') || 
           path.startsWith('/bangumi/play/') ||
           path.startsWith('/list/');
}

/**
 * 启动可见性监听器 (适配 SPA)
 */
function startVisibilityMonitor() {
    const check = () => {
        if (!extensionContext.isActive()) return;
        const container = document.getElementById('gemini-floating-filter');
        if (!container) return;
        
        const shouldHide = isPlaybackPage();
        if (shouldHide) {
            container.style.display = 'none';
        } else {
            container.style.display = 'flex';
        }
    };

    // 初始检查
    check();
    
    // 定时检查以适配单页跳转
    const timer = setInterval(check, 1000);
    extensionContext.onInvalidated(() => clearInterval(timer));
}



function createMenu() {
    if (!extensionContext.isActive()) return;
    if (document.getElementById('gemini-floating-filter')) return;

    const container = document.createElement('div');
    container.id = 'gemini-floating-filter';
    container.innerHTML = `
        <div id="gemini-filter-panel">
            <div class="gemini-filter-row" id="gemini-duration-row">
                <span class="gemini-filter-label">时长筛选</span>
                <label class="gemini-switch">
                    <input type="checkbox" id="gemini-duration-enable">
                    <span class="gemini-slider"></span>
                </label>
                <div class="gemini-duration-controls" id="gemini-duration-controls">
                    <div class="gemini-divider-v"></div>
                    <div class="gemini-filter-group">
                        <span class="gemini-sub-label">范围</span>
                        <input type="number" id="gemini-duration-min" class="gemini-filter-input" placeholder="0">
                        <span style="color:#cbd5e1">-</span>
                        <input type="number" id="gemini-duration-max" class="gemini-filter-input" placeholder="∞">
                    </div>
                    <div class="gemini-divider-v"></div>
                    <div class="gemini-filter-group">
                        <span class="gemini-sub-label">模式</span>
                        <select id="gemini-duration-mode" class="gemini-select">
                            <option value="hide">完全隐藏</option>
                            <option value="dim">半透明</option>
                        </select>
                    </div>
                </div>
            </div>

            <div class="gemini-filter-row">
                <span class="gemini-filter-label">互动过滤</span>
                <div class="gemini-checkbox-group">
                    <label class="gemini-checkbox-item">
                        <input type="checkbox" id="gemini-filter-liked">
                        <span>已点赞</span>
                    </label>
                    <label class="gemini-checkbox-item">
                        <input type="checkbox" id="gemini-filter-favorited">
                        <span>已收藏</span>
                    </label>
                    <label class="gemini-checkbox-item">
                        <input type="checkbox" id="gemini-filter-downloaded">
                        <span>已下载</span>
                    </label>
                </div>
            </div>

            <div class="gemini-filter-row">
                <span class="gemini-filter-label">分辨率过滤</span>
                <div class="gemini-checkbox-group">
                    <label class="gemini-checkbox-item">
                        <input type="checkbox" id="gemini-filter-res-8k">
                        <span>8K</span>
                    </label>
                    <label class="gemini-checkbox-item">
                        <input type="checkbox" id="gemini-filter-res-4k">
                        <span>4K</span>
                    </label>
                    <label class="gemini-checkbox-item">
                        <input type="checkbox" id="gemini-filter-res-2k">
                        <span>2K</span>
                    </label>
                    <label class="gemini-checkbox-item">
                        <input type="checkbox" id="gemini-filter-res-1080p">
                        <span>1080P</span>
                    </label>
                    <label class="gemini-checkbox-item">
                        <input type="checkbox" id="gemini-filter-res-720p">
                        <span>720P</span>
                    </label>
                    <label class="gemini-checkbox-item">
                        <input type="checkbox" id="gemini-filter-res-sd">
                        <span>SD</span>
                    </label>
                </div>
            </div>

            <div class="gemini-filter-row">
                <span class="gemini-filter-label">充电拦截</span>
                <div class="gemini-segmented" id="gemini-charging-segmented">
                    <div class="gemini-segment-item" data-value="off">已关闭</div>
                    <div class="gemini-segment-item" data-value="mask">显示遮罩</div>
                    <div class="gemini-segment-item" data-value="hide">完全隐藏</div>
                </div>
                <div id="gemini-filter-reset" title="重置所有筛选器">
                    <svg viewBox="0 0 24 24" width="14" height="14" stroke="currentColor" stroke-width="2.5" fill="none" stroke-linecap="round" stroke-linejoin="round">
                        <path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"></path>
                        <polyline points="3 3 3 8 8 8"></polyline>
                    </svg>
                </div>
                <div id="gemini-filter-close" title="收起面板">
                    <svg viewBox="0 0 24 24" width="14" height="14" stroke="currentColor" stroke-width="3" fill="none" stroke-linecap="round" stroke-linejoin="round">
                        <polyline points="18 15 12 9 6 15"></polyline>
                    </svg>
                </div>
            </div>
        </div>
        <div id="gemini-filter-toggle" title="展开筛选菜单">
            <svg viewBox="0 0 24 24" width="24" height="24" stroke="currentColor" stroke-width="2" fill="none" stroke-linecap="round" stroke-linejoin="round">
                <polygon points="22 3 2 3 10 12.46 10 19 14 21 14 12.46 22 3"></polygon>
            </svg>
        </div>
    `;

    document.body.appendChild(container);

    const toggle = document.getElementById('gemini-filter-toggle')!;
    const panel = document.getElementById('gemini-filter-panel')!;
    const closeBtn = document.getElementById('gemini-filter-close')!;
    const resetBtn = document.getElementById('gemini-filter-reset')!;

    // 按钮和展开面板共用拖动、边界限制与位置保存。
    bindFilterMenuDrag(container, toggle, panel);

    closeBtn.addEventListener('click', (e) => {
        if (!extensionContext.isActive()) return;
        e.stopPropagation();
        panel.classList.remove('active');
        toggle.classList.remove('hidden');
        void saveExtensionSettings({ [STORAGE_KEYS.FILTER_PANEL_EXPANDED]: false });
    }, { signal: extensionContext.signal });

    // === 重置确认逻辑 ===
    let resetTimer: number | null = null;
    extensionContext.onInvalidated(() => {
        if (resetTimer !== null) clearTimeout(resetTimer);
        container.remove();
    });
    resetBtn.addEventListener('click', (e) => {
        if (!extensionContext.isActive()) return;
        e.stopPropagation();
        if (resetBtn.classList.contains('gemini-confirming')) {
            resetBtn.classList.remove('gemini-confirming');
            resetBtn.setAttribute('title', '重置所有筛选器');
            if (resetTimer) {
                clearTimeout(resetTimer);
                resetTimer = null;
            }
            void saveExtensionSettings({
                [STORAGE_KEYS.DURATION_FILTER_ENABLE]: false,
                [STORAGE_KEYS.DURATION_FILTER_MIN]: 0,
                [STORAGE_KEYS.DURATION_FILTER_MAX]: 0,
                [STORAGE_KEYS.DURATION_FILTER_MODE]: 'hide',
                [STORAGE_KEYS.FILTER_LIKED]: false,
                [STORAGE_KEYS.FILTER_FAVORITED]: false,
                [STORAGE_KEYS.FILTER_DOWNLOADED]: false,
                [STORAGE_KEYS.HIDE_CHARGING]: 'off',
                [STORAGE_KEYS.FILTER_RESOLUTION_8K]: false,
                [STORAGE_KEYS.FILTER_RESOLUTION_4K]: false,
                [STORAGE_KEYS.FILTER_RESOLUTION_2K]: false,
                [STORAGE_KEYS.FILTER_RESOLUTION_1080P]: false,
                [STORAGE_KEYS.FILTER_RESOLUTION_720P]: false,
                [STORAGE_KEYS.FILTER_RESOLUTION_SD]: false
            });
        } else {
            resetBtn.classList.add('gemini-confirming');
            resetBtn.setAttribute('title', '再次点击确定重置');
            resetTimer = window.setTimeout(() => {
                if (!extensionContext.isActive()) return;
                resetBtn.classList.remove('gemini-confirming');
                resetBtn.setAttribute('title', '重置所有筛选器');
                resetTimer = null;
            }, 3000);
        }
    }, { signal: extensionContext.signal });

    bindData();
}

/** 绑定本面板的固定控件，复用布尔项映射并从当前控件状态计算激活提示。 */
function bindData() {
    if (!extensionContext.isActive()) return;
    const durationEnable = document.getElementById('gemini-duration-enable') as HTMLInputElement;
    const durationMin = document.getElementById('gemini-duration-min') as HTMLInputElement;
    const durationMax = document.getElementById('gemini-duration-max') as HTMLInputElement;
    const durationMode = document.getElementById('gemini-duration-mode') as HTMLSelectElement;
    const durationControls = document.getElementById('gemini-duration-controls')!;
    const toggle = document.getElementById('gemini-filter-toggle')!;
    const chargingItems = Array.from(document.querySelectorAll<HTMLElement>('#gemini-charging-segmented .gemini-segment-item'));
    const booleanControls = [
        ['gemini-filter-liked', STORAGE_KEYS.FILTER_LIKED],
        ['gemini-filter-favorited', STORAGE_KEYS.FILTER_FAVORITED],
        ['gemini-filter-downloaded', STORAGE_KEYS.FILTER_DOWNLOADED],
        ['gemini-filter-res-8k', STORAGE_KEYS.FILTER_RESOLUTION_8K],
        ['gemini-filter-res-4k', STORAGE_KEYS.FILTER_RESOLUTION_4K],
        ['gemini-filter-res-2k', STORAGE_KEYS.FILTER_RESOLUTION_2K],
        ['gemini-filter-res-1080p', STORAGE_KEYS.FILTER_RESOLUTION_1080P],
        ['gemini-filter-res-720p', STORAGE_KEYS.FILTER_RESOLUTION_720P],
        ['gemini-filter-res-sd', STORAGE_KEYS.FILTER_RESOLUTION_SD]
    ].map(([id, key]) => ({ key, input: document.getElementById(id) as HTMLInputElement }));

    /** 关闭时长筛选只禁用输入，保留已设置的范围和模式。 */
    function updateDurationControlsState() {
        const disabled = !durationEnable.checked;
        durationControls.classList.toggle('gemini-disabled', disabled);
        durationMin.disabled = disabled;
        durationMax.disabled = disabled;
        durationMode.disabled = disabled;
    }

    /** 充电显示与执行层共用模式读取规则。 */
    function updateChargingMode(value: unknown) {
        const mode = readChargingMode(value);
        chargingItems.forEach(item => item.classList.toggle('active', item.dataset.value === mode));
    }

    /** 控件已包含当前配置，不再为激活提示重复读取存储。 */
    function updateActiveBadgeState() {
        const active = durationEnable.checked || booleanControls.some(({ input }) => input.checked) ||
            chargingItems.some(item => item.classList.contains('active') && item.dataset.value !== 'off');
        toggle.classList.toggle('gemini-active', active);
    }

    const keys = [
        STORAGE_KEYS.DURATION_FILTER_ENABLE,
        STORAGE_KEYS.DURATION_FILTER_MIN,
        STORAGE_KEYS.DURATION_FILTER_MAX,
        STORAGE_KEYS.DURATION_FILTER_MODE,
        STORAGE_KEYS.HIDE_CHARGING,
        ...booleanControls.map(({ key }) => key),
        STORAGE_KEYS.FILTER_PANEL_EXPANDED,
        STORAGE_KEYS.FILTER_PANEL_X,
        STORAGE_KEYS.FILTER_PANEL_Y,
        STORAGE_KEYS.FILTER_PANEL_ALIGNMENT
    ];

    chrome.storage.sync.get(keys, (res) => {
        const error = chrome.runtime.lastError;
        if (error) {
            if (!extensionContext.isInvalidationError(error)) console.error('[FloatingFilterMenu] 读取筛选设置失败:', error.message);
            return;
        }
        if (!extensionContext.isActive()) return;
        const container = document.getElementById('gemini-floating-filter')!;
        const expanded = !!res[STORAGE_KEYS.FILTER_PANEL_EXPANDED];
        const panel = document.getElementById('gemini-filter-panel')!;

        const posX = res[STORAGE_KEYS.FILTER_PANEL_X] as number | undefined;
        const posY = res[STORAGE_KEYS.FILTER_PANEL_Y] as number | undefined;
        if (typeof posX === 'number' && typeof posY === 'number') {
            container.style.left = `${posX}%`;
            container.style.top = `${posY}%`;
            container.style.transform = 'none';
            const savedAlignment = res[STORAGE_KEYS.FILTER_PANEL_ALIGNMENT];
            const alignment = typeof savedAlignment === 'string' && ['gemini-align-left', 'gemini-align-right', 'gemini-align-center'].includes(savedAlignment)
                ? savedAlignment : getAlignmentClass(posX);
            setAlignmentClass(container, alignment);
        } else {
            container.classList.remove('gemini-align-left', 'gemini-align-right');
            container.classList.add('gemini-align-center');
        }

        if (expanded) {
            panel.classList.add('active');
            toggle.classList.add('hidden');
        }

        durationEnable.checked = !!res[STORAGE_KEYS.DURATION_FILTER_ENABLE];
        durationMin.value = (res[STORAGE_KEYS.DURATION_FILTER_MIN] as number)?.toString() || '';
        durationMax.value = (res[STORAGE_KEYS.DURATION_FILTER_MAX] as number)?.toString() || '';
        durationMode.value = (res[STORAGE_KEYS.DURATION_FILTER_MODE] as string) || 'hide';
        updateDurationControlsState();
        booleanControls.forEach(({ key, input }) => { input.checked = !!res[key]; });
        updateChargingMode(res[STORAGE_KEYS.HIDE_CHARGING]);
        updateActiveBadgeState();
    });

    // 监听输入并更新；激活提示在本地相关控件变化后立即刷新。
    durationEnable.addEventListener('change', () => {
        if (!extensionContext.isActive()) return;
        void saveExtensionSettings({ [STORAGE_KEYS.DURATION_FILTER_ENABLE]: durationEnable.checked });
        updateDurationControlsState();
        updateActiveBadgeState();
    }, { signal: extensionContext.signal });
    durationMin.addEventListener('input', () => {
        if (!extensionContext.isActive()) return;
        void saveExtensionSettings({ [STORAGE_KEYS.DURATION_FILTER_MIN]: parseInt(durationMin.value) || 0 });
    }, { signal: extensionContext.signal });
    durationMax.addEventListener('input', () => {
        if (!extensionContext.isActive()) return;
        void saveExtensionSettings({ [STORAGE_KEYS.DURATION_FILTER_MAX]: parseInt(durationMax.value) || 0 });
    }, { signal: extensionContext.signal });
    durationMode.addEventListener('change', () => {
        if (!extensionContext.isActive()) return;
        void saveExtensionSettings({ [STORAGE_KEYS.DURATION_FILTER_MODE]: durationMode.value });
    }, { signal: extensionContext.signal });
    booleanControls.forEach(({ key, input }) => {
        input.addEventListener('change', () => {
            if (!extensionContext.isActive()) return;
            void saveExtensionSettings({ [key]: input.checked });
            updateActiveBadgeState();
        }, { signal: extensionContext.signal });
    });
    chargingItems.forEach(item => {
        item.addEventListener('click', () => {
            if (!extensionContext.isActive()) return;
            void saveExtensionSettings({ [STORAGE_KEYS.HIDE_CHARGING]: item.dataset.value });
        }, { signal: extensionContext.signal });
    });

    // 外部变化只更新关联控件；坐标、展开状态等变化无需重算筛选提示。
    chrome.storage.onChanged.addListener((changes, area) => {
        if (!extensionContext.isActive() || area !== 'sync') return;
        if (changes[STORAGE_KEYS.DURATION_FILTER_ENABLE]) {
            durationEnable.checked = !!changes[STORAGE_KEYS.DURATION_FILTER_ENABLE].newValue;
            updateDurationControlsState();
        }
        if (changes[STORAGE_KEYS.DURATION_FILTER_MIN]) {
            durationMin.value = (changes[STORAGE_KEYS.DURATION_FILTER_MIN].newValue as number)?.toString() || '';
        }
        if (changes[STORAGE_KEYS.DURATION_FILTER_MAX]) {
            durationMax.value = (changes[STORAGE_KEYS.DURATION_FILTER_MAX].newValue as number)?.toString() || '';
        }
        if (changes[STORAGE_KEYS.DURATION_FILTER_MODE]) {
            durationMode.value = (changes[STORAGE_KEYS.DURATION_FILTER_MODE].newValue as string) || 'hide';
        }
        booleanControls.forEach(({ key, input }) => {
            if (changes[key]) input.checked = !!changes[key].newValue;
        });
        if (changes[STORAGE_KEYS.HIDE_CHARGING]) {
            updateChargingMode(changes[STORAGE_KEYS.HIDE_CHARGING].newValue);
        }
        if (changes[STORAGE_KEYS.DURATION_FILTER_ENABLE] || changes[STORAGE_KEYS.HIDE_CHARGING] ||
            booleanControls.some(({ key }) => changes[key])) {
            updateActiveBadgeState();
        }
    });
}
