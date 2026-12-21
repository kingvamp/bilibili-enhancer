// 后台统一同步关注列表；内容脚本共用账号缓存结构，通过存储通知更新高亮。
import type { LocalData } from '../types/storage';

const CACHE_PREFIX = 'follow_list_cache:';
const CACHE_TIME = 24 * 60 * 60 * 1000;
const PAGE_SIZE = 50;
const PAGE_INTERVAL = 200;
const FOLLOWINGS_URL = 'https://api.bilibili.com/x/relation/followings';

export interface FollowListSnapshot {
    uid: string;
    list: number[];
    updatedAt: number;
}

const pendingSyncs = new Map<string, Promise<FollowListSnapshot>>();

/** 每个账号独立保存完整快照，不再读取没有账号归属的旧列表。 */
export function getFollowListStorageKey(uid: string): `follow_list_cache:${string}` {
    return `${CACHE_PREFIX}${uid}`;
}

/** 同时校验账号和数据结构；空列表是有效的同步结果。 */
export function isFollowListSnapshot(value: unknown, uid: string): value is FollowListSnapshot {
    if (!value || typeof value !== 'object') return false;
    const snapshot = value as FollowListSnapshot;
    return snapshot.uid === uid && Number.isSafeInteger(snapshot.updatedAt) && snapshot.updatedAt > 0 &&
        Array.isArray(snapshot.list) && snapshot.list.every(mid => Number.isSafeInteger(mid) && mid > 0);
}

/** 同一账号的并发同步共用后台任务，避免不同标签页把旧结果写回。 */
export async function syncFollowList(uid: string, force: boolean): Promise<FollowListSnapshot> {
    if (typeof uid !== 'string' || !/^[1-9]\d*$/.test(uid)) throw new Error('关注列表账号无效');
    const pending = pendingSyncs.get(uid);
    if (pending) return pending;

    if (!force) {
        const key = getFollowListStorageKey(uid);
        const stored = await chrome.storage.local.get(key);
        // 读取期间可能已有其他标签发起强制同步，必须使用该任务的结果。
        const started = pendingSyncs.get(uid);
        if (started) return started;
        const snapshot: unknown = stored[key];
        if (isFollowListSnapshot(snapshot, uid)) {
            const age = Date.now() - snapshot.updatedAt;
            if (age >= 0 && age < CACHE_TIME) return snapshot;
        } else if (snapshot !== undefined) {
            console.warn('[FollowList] 当前账号的关注缓存格式无效，将重新同步');
        }
    }

    const task = fetchFollowList(uid).finally(() => {
        pendingSyncs.delete(uid);
    });
    pendingSyncs.set(uid, task);
    return task;
}

/** 所有分页成功后一次性提交；接口失败或无效数据不能覆盖已保存的完整列表。 */
async function fetchFollowList(uid: string): Promise<FollowListSnapshot> {
    const followed = new Set<number>();
    for (let page = 1; ; page++) {
        const url = new URL(FOLLOWINGS_URL);
        url.search = new URLSearchParams({ vmid: uid, pn: String(page), ps: String(PAGE_SIZE) }).toString();
        // 保留登录凭据，使接口能够返回当前账号的完整关注列表。
        const response = await fetch(url, { credentials: 'include' });
        if (!response.ok) throw new Error(`关注列表第 ${page} 页请求失败：HTTP ${response.status}`);
        const result = await response.json();
        if (result?.code !== 0) {
            throw new Error(`关注列表第 ${page} 页请求失败：${result?.message || result?.code || '无效响应'}`);
        }
        const list: unknown = result.data?.list;
        if (!Array.isArray(list) || list.length > PAGE_SIZE ||
            !list.every(item => item && Number.isSafeInteger(item.mid) && item.mid > 0)) {
            throw new Error(`关注列表第 ${page} 页数据格式无效`);
        }
        for (const item of list) {
            if (followed.has(item.mid)) throw new Error('关注列表分页出现重复用户，请重新同步');
            followed.add(item.mid);
        }
        if (list.length < PAGE_SIZE) break;
        // 保留原有分页间隔，避免连续请求触发风控。
        await new Promise(resolve => setTimeout(resolve, PAGE_INTERVAL));
    }

    const snapshot: FollowListSnapshot = { uid, list: [...followed], updatedAt: Date.now() };
    await chrome.storage.local.set({ [getFollowListStorageKey(uid)]: snapshot } satisfies Partial<LocalData>);
    return snapshot;
}
