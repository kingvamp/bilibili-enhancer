/**
 * B 站 Web 端 WBI 鉴权签名服务：按 UTC+8 自然日缓存密钥并合并并发拉取。
 * 依赖 src/utils/md5.ts 与 src/services/extensionContext.ts，供字幕等 WBI 接口复用。
 */
import { BILIBILI_API } from '../constants';
import { md5 } from '../utils/md5';
import { extensionContext } from './extensionContext';

// 来自 bilibili-API-collect 的 64 位 WBI 密钥混排置换表。
const MIXIN_KEY_ENC_TAB: readonly number[] = [
    46, 47, 18, 2, 53, 8, 23, 32, 15, 50, 10, 31, 58, 3, 45, 35,
    27, 43, 5, 49, 33, 9, 42, 19, 29, 28, 14, 39, 12, 38, 41, 13,
    37, 48, 7, 16, 24, 55, 40, 61, 26, 17, 0, 1, 60, 51, 30, 4,
    22, 25, 54, 21, 56, 59, 6, 63, 57, 62, 11, 36, 20, 34, 44, 52
];

// WBI 签名规范要求从参数值中移除的特殊字符。
const WBI_CHR_FILTER = /[!'()*]/g;
const SHANGHAI_OFFSET_MS = 8 * 60 * 60 * 1000;

export interface WbiKeys {
    imgKey: string;
    subKey: string;
    dayKey: string;
}

interface NavResponse {
    code?: number;
    message?: string;
    data?: {
        wbi_img?: {
            img_url?: string;
            sub_url?: string;
        };
    };
}

let cachedKeys: WbiKeys | null = null;
let inFlightKeys: Promise<WbiKeys> | null = null;

extensionContext.onInvalidated(() => {
    cachedKeys = null;
    inFlightKeys = null;
});

/** 计算东八区日期键，与 B 站每日零点轮换 WBI 密钥的周期对齐。 */
function getShanghaiDayKey(timestampMs: number = Date.now()): string {
    return new Date(timestampMs + SHANGHAI_OFFSET_MS).toISOString().slice(0, 10);
}

/** 从 wbi_img 链接中提取不含扩展名的密钥文件名。 */
function extractWbiKey(url: string | undefined, label: string): string {
    if (!url) throw new Error(`导航接口缺少 WBI ${label}`);
    const fileName = url.slice(url.lastIndexOf('/') + 1);
    const dotIndex = fileName.indexOf('.');
    const key = dotIndex > 0 ? fileName.slice(0, dotIndex) : fileName;
    if (!key) throw new Error(`无法解析 WBI ${label}`);
    return key;
}

/** 按混排映射表对 imgKey 与 subKey 重排并截取前 32 位生成 mixinKey。 */
export function createMixinKey(imgKey: string, subKey: string): string {
    const raw = imgKey + subKey;
    let mixed = '';
    for (const index of MIXIN_KEY_ENC_TAB) {
        if (index < raw.length) mixed += raw[index];
    }
    return mixed.slice(0, 32);
}

/** 为请求参数附加 wts 与 w_rid，返回已编码的查询字符串。 */
export function signWbiParams(
    params: Record<string, string | number>,
    imgKey: string,
    subKey: string,
    wts: number = Math.round(Date.now() / 1000)
): string {
    const mixinKey = createMixinKey(imgKey, subKey);
    const payload: Record<string, string | number> = { ...params, wts };
    delete payload.w_rid;

    const query = Object.keys(payload)
        .sort()
        .map(key => {
            const cleaned = String(payload[key]).replace(WBI_CHR_FILTER, '');
            return `${encodeURIComponent(key)}=${encodeURIComponent(cleaned)}`;
        })
        .join('&');

    const wRid = md5(query + mixinKey);
    return `${query}&w_rid=${wRid}`;
}

/** 从导航接口拉取当前 WBI 密钥；未登录状态（code=-101）同样会返回 wbi_img。 */
async function fetchWbiKeys(): Promise<WbiKeys> {
    extensionContext.assertActive();
    const response = await fetch(BILIBILI_API.NAV, {
        credentials: 'include',
        signal: extensionContext.signal
    });
    if (response.status === 412) {
        throw new Error('获取 WBI 签名密钥触发风控（HTTP 412）');
    }
    if (!response.ok) {
        throw new Error(`获取 WBI 签名密钥失败：HTTP ${response.status}`);
    }
    const payload = (await response.json()) as NavResponse;
    extensionContext.assertActive();

    const wbiImg = payload?.data?.wbi_img;
    const imgKey = extractWbiKey(wbiImg?.img_url, 'img_url');
    const subKey = extractWbiKey(wbiImg?.sub_url, 'sub_url');
    return { imgKey, subKey, dayKey: getShanghaiDayKey() };
}

/** 清除当日 WBI 密钥缓存，用于服务端返回签名失效码后强制重新获取。 */
export function invalidateWbiKeys(): void {
    cachedKeys = null;
}

/** 获取当日有效的 WBI 密钥，并发调用共用同一请求。 */
export async function getWbiKeys(): Promise<WbiKeys> {
    extensionContext.assertActive();
    const today = getShanghaiDayKey();
    if (cachedKeys && cachedKeys.dayKey === today) {
        return cachedKeys;
    }
    if (inFlightKeys) return inFlightKeys;

    const task = fetchWbiKeys()
        .then(keys => {
            if (extensionContext.isActive()) cachedKeys = keys;
            return keys;
        })
        .finally(() => {
            if (inFlightKeys === task) inFlightKeys = null;
        });
    inFlightKeys = task;
    return task;
}
