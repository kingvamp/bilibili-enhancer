// 内容脚本、设置页和后台共用的消息契约。action 同时决定请求字段与成功响应。
import type { FollowListSnapshot } from '../services/followList';

export interface BiliResponse<T> {
    code: number;
    message?: string;
    data?: T;
}

export interface VideoInfoData {
    dimension?: { width: number; height: number };
    videos?: number;
    pic?: string;
    is_upower_exclusive?: boolean;
    is_upower_video?: boolean;
    rights?: { elec_pay?: number; arc_pay?: number; is_pay?: number };
    is_pay?: number | boolean;
    badge?: string;
}

interface DynamicArchive {
    bvid?: string;
    jump_url?: string;
    title: string;
    cover: string;
    duration_text?: string;
    badge?: { text?: string };
    stat?: { play?: string; view?: string; danmaku?: string };
}

export interface DynamicItem {
    modules?: {
        module_author?: { name?: string; pub_ts?: number };
        module_dynamic?: {
            major?: { type: string; archive?: DynamicArchive; ugc_season?: DynamicArchive; pgc?: DynamicArchive };
        };
    };
}

export interface DynamicsPage {
    items?: DynamicItem[];
    offset: string;
    has_more: boolean;
}

interface Protocol {
    initializeFilterSettings: { params: {}; data: void };
    fetchDownloadHistory: { params: {}; data: string[] };
    clearDownloadHistory: { params: {}; data: string[] };
    fetchFollowList: { params: { vmid: string; force: boolean }; data: FollowListSnapshot };
    fetchVideoInfo: { params: { bvid: string }; data: BiliResponse<VideoInfoData> };
    fetchVideoRelation: {
        params: { bvid: string };
        data: BiliResponse<{ favorite: boolean | number; like: boolean | number }>;
    };
    fetchSpaceDynamics: { params: { mid: number; offset: string }; data: BiliResponse<DynamicsPage> };
    fetchImageBlob: { params: { url: string }; data: string };
}

export type Action = keyof Protocol;
export type BackgroundRequest<A extends Action = Action> = {
    [K in A]: { action: K } & Protocol[K]['params']
}[A];
export type BackgroundResponse<A extends Action> =
    | { success: true; data: Protocol[A]['data'] }
    | { success: false; error: string; riskControl?: boolean };

export type BackgroundHandlers = {
    [K in Action]: (request: BackgroundRequest<K>) => Promise<Protocol[K]['data']>;
};

// 仅发给当前标签的页面通知，不经过后台请求分发。
export const SYNC_FOLLOW_LIST = 'forceUpdateFollowList';
export type PageMessage = { action: typeof SYNC_FOLLOW_LIST };
