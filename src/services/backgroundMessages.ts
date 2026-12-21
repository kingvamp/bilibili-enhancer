// 后台按共享契约分发请求。进入网络和存储边界前先校验消息，所有异步操作统一响应。
import { BILIBILI_API } from '../constants';
import type { Action, BackgroundHandlers, BackgroundRequest, BackgroundResponse } from '../types/messages';
import { initializeFilterSettings } from './filterSettingsMigration';
import { syncFollowList } from './followList';
import { clearDownloadHistory, syncDownloadHistory } from './historyOperations';

class RiskControlError extends Error {}

function isRelationFlag(value: unknown): value is boolean | number {
    return typeof value === 'boolean' || typeof value === 'number';
}

function validRequest(input: unknown): input is BackgroundRequest {
    if (!input || typeof input !== 'object') return false;
    const request = input as Record<string, unknown>;
    switch (request.action) {
        case 'initializeFilterSettings':
        case 'fetchDownloadHistory':
        case 'clearDownloadHistory':
            return true;
        case 'fetchVideoInfo':
        case 'fetchVideoRelation':
            return typeof request.bvid === 'string' && /^BV[A-Za-z0-9]{10}$/.test(request.bvid);
        case 'fetchFollowList':
            return typeof request.vmid === 'string' && /^[1-9]\d*$/.test(request.vmid) && typeof request.force === 'boolean';
        case 'fetchSpaceDynamics':
            return typeof request.mid === 'number' && Number.isSafeInteger(request.mid) && request.mid > 0 &&
                typeof request.offset === 'string';
        case 'fetchImageBlob': {
            if (typeof request.url !== 'string') return false;
            const url = new URL(request.url);
            return url.protocol === 'https:' && !url.username && !url.password &&
                (url.hostname === 'hdslb.com' || url.hostname.endsWith('.hdslb.com'));
        }
        default:
            return false;
    }
}

/** 视频信息、封面及充电识别共用详情请求，保留登录凭据和风控信号。 */
async function fetchVideoInfo({ bvid }: BackgroundRequest<'fetchVideoInfo'>) {
    const response = await fetch(BILIBILI_API.VIDEO_VIEW + '?bvid=' + bvid, {
        credentials: 'include',
        headers: { Referer: 'https://www.bilibili.com/' }
    });
    if (response.status === 412) throw new RiskControlError('视频详情请求触发风控（HTTP 412）');
    const text = await response.text();
    let data;
    try {
        data = JSON.parse(text);
    } catch {
        if (text.includes('<!DOCTYPE html>')) throw new RiskControlError('视频详情响应不是有效 JSON');
        throw new Error('视频详情响应不是有效 JSON');
    }
    if (!response.ok) throw new Error('视频详情请求失败：HTTP ' + response.status);
    if (typeof data?.code !== 'number' || (data.code === 0 &&
        (!data.data || typeof data.data !== 'object' || Array.isArray(data.data)))) {
        throw new Error('视频详情响应无效');
    }
    return data;
}

/** 图片下载失败明确返回错误，不将 HTTP 错误页面当作图片。 */
async function fetchImage({ url }: BackgroundRequest<'fetchImageBlob'>): Promise<string> {
    const response = await fetch(url);
    if (!response.ok) throw new Error('封面下载失败：HTTP ' + response.status);
    const blob = await response.blob();
    return new Promise((resolve, reject) => {
        // 将 Blob 转为 DataURL，交给内容脚本触发下载。
        const reader = new FileReader();
        reader.onload = () => {
            if (typeof reader.result === 'string') resolve(reader.result);
            else reject(new Error('封面图片转换结果无效'));
        };
        reader.onerror = () => reject(reader.error || new Error('封面图片读取失败'));
        reader.onabort = () => reject(new Error('封面图片读取已取消'));
        reader.readAsDataURL(blob);
    });
}

const handlers: BackgroundHandlers = {
    initializeFilterSettings,
    fetchDownloadHistory: syncDownloadHistory,
    clearDownloadHistory,
    fetchFollowList: ({ vmid, force }) => syncFollowList(vmid, force),
    fetchVideoInfo,
    fetchImageBlob: fetchImage,
    async fetchVideoRelation({ bvid }) {
        const response = await fetch(BILIBILI_API.VIDEO_RELATION + '?bvid=' + bvid, {
            credentials: 'include',
            headers: { Referer: 'https://www.bilibili.com/', Origin: 'https://www.bilibili.com' }
        });
        const result = await response.json();
        // 不完整的互动数据不能转换成两个 false 后写入已确认缓存。
        if (typeof result?.code !== 'number' || (result.code === 0 &&
            (!isRelationFlag(result.data?.favorite) || !isRelationFlag(result.data?.like)))) {
            throw new Error('视频互动状态响应无效');
        }
        return result;
    },
    async fetchSpaceDynamics({ mid, offset }) {
        const params = new URLSearchParams({ host_mid: String(mid) });
        if (offset) params.set('offset', offset);
        const response = await fetch(BILIBILI_API.SPACE_DYNAMICS + '?' + params, { credentials: 'include' });
        const result = await response.json();
        if (typeof result?.code !== 'number' || (result.code === 0 &&
            (!result.data || (result.data.items != null && !Array.isArray(result.data.items)) ||
                (result.data.has_more && typeof result.data.offset !== 'string')))) {
            throw new Error('空间动态响应或分页位置无效');
        }
        return result;
    }
};

/** 使用同一个 action 约束处理函数和返回数据，避免请求与响应在分发处失去关联。 */
async function invoke<A extends Action>(request: BackgroundRequest<A>): Promise<BackgroundResponse<A>> {
    const data = await handlers[request.action](request);
    return { success: true, data };
}

export async function respondToMessage(input: unknown): Promise<BackgroundResponse<Action>> {
    try {
        if (!validRequest(input)) throw new Error('后台消息的操作或参数无效');
        return await invoke(input);
    } catch (error) {
        console.error('[Background] 后台请求失败:', error);
        return { success: false, error: String(error), riskControl: error instanceof RiskControlError };
    }
}
