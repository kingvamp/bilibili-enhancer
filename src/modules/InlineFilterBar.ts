/**
 * 页面内嵌筛选条：提供常驻控件，沿用既有全局筛选设置及重置语义。
 * 页面位置由 filterBarMount 管理，实际筛选仍由各筛选模块和 FilterEngine 执行。
 */
import type { SyncSettings, ToggleKey } from '../types/storage';
import { Module } from '../types';
import { STORAGE_KEYS } from '../constants';
import { DEFAULT_CHARGING_FILTER_ENABLED, DEFAULT_FILTER_MODE, readFilterMode } from '../constants/filters';
import { FILTER_BAR_ID } from '../constants/filterBarPages';
import { extensionContext, saveExtensionSettings } from '../services/extensionContext';
import { mountFilterBar } from './filterBarMount';

const BOOLEAN_GROUPS: {
    label: string;
    includeCharging: boolean;
    items: { key: ToggleKey; label: string }[];
}[] = [
    {
        label: '充电与状态',
        includeCharging: true,
        items: [
            { key: STORAGE_KEYS.FILTER_LIKED, label: '已点赞' },
            { key: STORAGE_KEYS.FILTER_FAVORITED, label: '已收藏' },
            { key: STORAGE_KEYS.FILTER_DOWNLOADED, label: '已下载' }
        ]
    },
    {
        label: '分辨率',
        includeCharging: false,
        items: [
            { key: STORAGE_KEYS.FILTER_RESOLUTION_8K, label: '8K' },
            { key: STORAGE_KEYS.FILTER_RESOLUTION_4K, label: '4K' },
            { key: STORAGE_KEYS.FILTER_RESOLUTION_2K, label: '2K' },
            { key: STORAGE_KEYS.FILTER_RESOLUTION_1080P, label: '1080P' },
            { key: STORAGE_KEYS.FILTER_RESOLUTION_720P, label: '720P' },
            { key: STORAGE_KEYS.FILTER_RESOLUTION_SD, label: 'SD' }
        ]
    }
];

let initialized = false;

export const InlineFilterBarModule: Module = {
    /** 每个文档只初始化一次，即使当前页面没有挂载点也保留路由订阅。 */
    init() {
        if (initialized || !extensionContext.isActive()) return;
        initialized = true;
        const bar = createBar();
        bindControls(bar);
        mountFilterBar(bar);
    }
};

/** 创建无外框的紧凑筛选条，详细含义交给控件标签及悬停提示，重置排在末尾。 */
function createBar(): HTMLElement {
    const bar = document.createElement('section');
    bar.id = FILTER_BAR_ID;
    bar.setAttribute('aria-label', 'B站增强视频筛选，全局设置');
    bar.setAttribute('aria-busy', 'true');
    bar.innerHTML = `
        <fieldset class="bili-filter-fields" disabled>
            <legend class="bili-filter-sr-only">视频过滤</legend>
            <span class="bili-filter-title" aria-hidden="true">视频过滤</span>
            <div class="bili-filter-group">
                <label title="任一筛选条件命中时，统一使用此处理方式">处理
                    <select data-control="filter-mode" aria-label="所有筛选共用的处理方式"><option value="hide">隐藏</option><option value="dim">半透明</option><option value="mask">遮罩</option><option value="off">不处理</option></select>
                </label>
            </div>
            <div class="bili-filter-group bili-filter-duration">
                <label class="bili-filter-check" title="处理时长范围外的视频，0 或留空表示不限制对应边界"><input type="checkbox" data-control="duration-enable" aria-label="启用时长范围外筛选">时长</label>
                <div class="bili-filter-duration-controls">
                    <div class="bili-filter-range">
                        <input type="number" data-control="duration-min" placeholder="0" aria-label="最短时长（秒），0 或留空不限" title="最短时长（秒），0 或留空不限">
                        <span aria-hidden="true">—</span>
                        <input type="number" data-control="duration-max" placeholder="∞" aria-label="最长时长（秒），0 或留空不限" title="最长时长（秒），0 或留空不限">
                        <span aria-hidden="true">秒</span>
                    </div>
                </div>
            </div>
            ${BOOLEAN_GROUPS.map(group => `
                <div class="bili-filter-group" role="group" aria-label="${group.label}">
                    <div class="bili-filter-checks">
                        ${group.includeCharging ? '<label class="bili-filter-check" title="处理充电专属视频"><input type="checkbox" data-control="charging" aria-label="启用充电视频筛选">充电</label>' : ''}
                        ${group.items.map(item => `<label class="bili-filter-check" title="处理${item.label}的视频"><input type="checkbox" data-setting="${item.key}">${item.label}</label>`).join('')}
                    </div>
                </div>
            `).join('')}
            <button type="button" class="bili-filter-reset" title="重置所有页面共用的筛选条件，需再次点击确认">重置</button>
        </fieldset>
        <span class="bili-filter-error" role="alert" hidden></span>
    `;
    return bar;
}

/** 将唯一控件实例绑定到全局设置；脱离 DOM 后仍可接收其他标签页的更新。 */
function bindControls(bar: HTMLElement): void {
    const fields = bar.querySelector<HTMLFieldSetElement>('.bili-filter-fields')!;
    const enabled = bar.querySelector<HTMLInputElement>('[data-control="duration-enable"]')!;
    const min = bar.querySelector<HTMLInputElement>('[data-control="duration-min"]')!;
    const max = bar.querySelector<HTMLInputElement>('[data-control="duration-max"]')!;
    const mode = bar.querySelector<HTMLSelectElement>('[data-control="filter-mode"]')!;
    const charging = bar.querySelector<HTMLInputElement>('[data-control="charging"]')!;
    const reset = bar.querySelector<HTMLButtonElement>('.bili-filter-reset')!;
    const errorMessage = bar.querySelector<HTMLElement>('.bili-filter-error')!;
    const booleans = BOOLEAN_GROUPS.flatMap(group => group.items).map(item => ({
        key: item.key, input: bar.querySelector<HTMLInputElement>(`[data-setting="${item.key}"]`)!
    }));
    const keys = [
        STORAGE_KEYS.DURATION_FILTER_ENABLE, STORAGE_KEYS.DURATION_FILTER_MIN,
        STORAGE_KEYS.DURATION_FILTER_MAX, STORAGE_KEYS.FILTER_MODE,
        STORAGE_KEYS.CHARGING_FILTER_ENABLE, ...booleans.map(item => item.key)
    ];
    let ready = false;
    const changedDuringLoad = new Set<string>();
    let resetTimer: number | undefined;

    /** 关闭时长筛选只禁用范围输入，共用处理方式始终可以调整。 */
    const updateDurationState = () => {
        [min, max].forEach(input => { input.disabled = !enabled.checked; });
    };

    /** 仅更新本次变更的字段，避免跨标签页更新无关项时打断正在输入的秒数。 */
    const apply = (values: Record<string, unknown>) => {
        if (STORAGE_KEYS.DURATION_FILTER_ENABLE in values) enabled.checked = !!values[STORAGE_KEYS.DURATION_FILTER_ENABLE];
        if (STORAGE_KEYS.DURATION_FILTER_MIN in values) min.value = String(values[STORAGE_KEYS.DURATION_FILTER_MIN] ?? '');
        // 0 仍按原有规则保存为不限；读取时用空值展示 ∞ 占位，减少范围含义歧义。
        if (STORAGE_KEYS.DURATION_FILTER_MAX in values) max.value = String(values[STORAGE_KEYS.DURATION_FILTER_MAX] || '');
        if (STORAGE_KEYS.FILTER_MODE in values) mode.value = readFilterMode(values[STORAGE_KEYS.FILTER_MODE]);
        if (STORAGE_KEYS.CHARGING_FILTER_ENABLE in values) charging.checked = !!(values[STORAGE_KEYS.CHARGING_FILTER_ENABLE] ?? DEFAULT_CHARGING_FILTER_ENABLED);
        booleans.forEach(({ key, input }) => { if (key in values) input.checked = !!values[key]; });
        if (ready) updateDurationState();
    };

    /** 原生控件本地变化同步时长输入可用状态，保存与筛选执行复用现有存储通知。 */
    const save = <K extends keyof SyncSettings>(key: K, value: SyncSettings[K]) => {
        if (!ready || !extensionContext.isActive()) return;
        void saveExtensionSettings({ [key]: value });
        updateDurationState();
    };
    const options = { signal: extensionContext.signal };
    enabled.addEventListener('change', () => save(STORAGE_KEYS.DURATION_FILTER_ENABLE, enabled.checked), options);
    min.addEventListener('input', () => save(STORAGE_KEYS.DURATION_FILTER_MIN, parseInt(min.value) || 0), options);
    max.addEventListener('input', () => save(STORAGE_KEYS.DURATION_FILTER_MAX, parseInt(max.value) || 0), options);
    mode.addEventListener('change', () => save(STORAGE_KEYS.FILTER_MODE, readFilterMode(mode.value)), options);
    charging.addEventListener('change', () => save(STORAGE_KEYS.CHARGING_FILTER_ENABLE, charging.checked), options);
    booleans.forEach(({ key, input }) => input.addEventListener('change', () => save(key, input.checked), options));

    /** 重置仍需三秒内再次点击，保持原有“关闭所有筛选”的含义。 */
    const cancelReset = () => {
        window.clearTimeout(resetTimer);
        resetTimer = undefined;
        reset.textContent = '重置';
        reset.classList.remove('bili-filter-confirming');
    };
    reset.addEventListener('click', () => {
        if (!ready || !extensionContext.isActive()) return;
        if (resetTimer === undefined) {
            reset.textContent = '确认重置';
            reset.classList.add('bili-filter-confirming');
            resetTimer = window.setTimeout(cancelReset, 3000);
            return;
        }
        cancelReset();
        const values = {
            [STORAGE_KEYS.DURATION_FILTER_ENABLE]: false,
            [STORAGE_KEYS.DURATION_FILTER_MIN]: 0,
            [STORAGE_KEYS.DURATION_FILTER_MAX]: 0,
            [STORAGE_KEYS.FILTER_MODE]: DEFAULT_FILTER_MODE,
            [STORAGE_KEYS.CHARGING_FILTER_ENABLE]: false,
            ...Object.fromEntries(booleans.map(({ key }) => [key, false]))
        };
        void saveExtensionSettings(values);
    }, options);

    /** 先订阅再读取，读取期间收到的字段更新优先于较早的初始快照。 */
    const onChanged = (changes: Record<string, chrome.storage.StorageChange>, area: string) => {
        if (!extensionContext.isActive() || area !== 'sync') return;
        const values: Record<string, unknown> = {};
        for (const key of keys) {
            if (!(key in changes)) continue;
            if (!ready) changedDuringLoad.add(key);
            values[key] = changes[key].newValue;
        }
        apply(values);
    };
    chrome.storage.onChanged.addListener(onChanged);
    extensionContext.onInvalidated(() => {
        cancelReset();
        chrome.storage.onChanged.removeListener(onChanged);
    });

    /** 初始读取失败时保留明确提示并禁用控件，不把未读到的设置当成默认值写回。 */
    const load = async () => {
        try {
            const values = await chrome.storage.sync.get(keys);
            if (!extensionContext.isActive()) return;
            apply(Object.fromEntries(keys.filter(key => !changedDuringLoad.has(key)).map(key => [key, values[key]])));
            changedDuringLoad.clear();
            ready = true;
            fields.disabled = false;
            bar.setAttribute('aria-busy', 'false');
            updateDurationState();
        } catch (error) {
            if (extensionContext.isInvalidationError(error)) return;
            console.error('[InlineFilterBar] 读取筛选设置失败:', error);
            bar.setAttribute('aria-busy', 'false');
            errorMessage.textContent = '读取筛选设置失败，请刷新页面';
            errorMessage.hidden = false;
        }
    };
    void load();
}
