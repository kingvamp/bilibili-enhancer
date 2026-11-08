/**
 * B站 API 服务库：封装后台通信并解析具体业务响应。
 * 视频详情一次返回封面、分辨率、分 P 和充电状态，由 DataCenter 统一缓存。
 */
export interface VideoRelation {
    fav: boolean;
    like: boolean;
}

export interface VideoInfo {
    resolution: { text: string; class: string } | null;
    pageCount: number;
    cover: string | null;
    isCharging: boolean;
}

interface BackgroundResponse<T> {
    success: boolean;
    data?: T;
    error?: string;
    riskControl?: boolean;
}

interface BiliResponse<T> {
    code: number;
    message?: string;
    data?: T;
}

interface VideoInfoData {
    dimension?: { width: number; height: number };
    videos?: number;
    pic?: string;
    is_upower_exclusive?: boolean;
    is_upower_video?: boolean;
    rights?: { elec_pay?: number; arc_pay?: number; is_pay?: number };
    is_pay?: number | boolean;
    badge?: string;
}

/** 详情请求错误携带风控标记，供统一数据入口暂停后续请求。 */
export class VideoInfoError extends Error {
    constructor(message: string, public readonly riskControl = false) {
        super(message);
        this.name = 'VideoInfoError';
    }
}

/** 只处理扩展通信边界；业务数据在 await 后解析，异常不会遗漏在回调内。 */
function sendBackground<T>(request: object): Promise<BackgroundResponse<T>> {
    return new Promise((resolve, reject) => {
        chrome.runtime.sendMessage(request, (response: BackgroundResponse<T> | undefined) => {
            const error = chrome.runtime.lastError;
            if (error) {
                reject(new Error(error.message || '扩展后台通信失败'));
            } else if (!response) {
                reject(new Error('扩展后台未返回响应'));
            } else {
                resolve(response);
            }
        });
    });
}

export const ApiService = {
    /** 获取视频互动状态；失败交给 DataCenter 保留已确认字段。 */
    async getVideoRelationRaw(bvid: string): Promise<VideoRelation> {
        const response = await sendBackground<BiliResponse<{ favorite: boolean | number; like: boolean | number }>>({
            action: 'fetchVideoRelation', bvid
        });
        if (!response.success) throw new Error(response.error || '获取视频互动状态失败');
        const result = response.data;
        if (result?.code !== 0 || !result.data) throw new Error(result?.message || '视频互动状态响应无效');
        return { fav: !!result.data.favorite, like: !!result.data.like };
    },

    /** 获取完整视频详情，保留原有充电标记的判断规则。 */
    async getVideoInfoRaw(bvid: string): Promise<VideoInfo> {
        const response = await sendBackground<BiliResponse<VideoInfoData>>({ action: 'fetchVideoInfo', bvid });
        if (!response.success) {
            throw new VideoInfoError(response.error || '获取视频详情失败', response.riskControl === true);
        }
        const result = response.data;
        if (result?.code !== 0 || !result.data) throw new VideoInfoError(result?.message || '视频详情响应无效');
        const data = result.data;
        // 仅检查已知付费字段，不通过序列化响应或关键词搜索推断状态。
        const isCharging = data.is_upower_exclusive === true || data.is_upower_video === true ||
            data.rights?.elec_pay === 1 || data.rights?.arc_pay === 1 || data.badge === '充电专属' ||
            data.rights?.is_pay === 1 || data.is_pay === 1 || data.is_pay === true;
        return {
            resolution: data.dimension ? this.getResolutionLabel(data.dimension.width, data.dimension.height) : null,
            pageCount: data.videos || 1,
            cover: data.pic || null,
            isCharging
        };
    },

    /** 将视频尺寸转换为现有分辨率标签。 */
    getResolutionLabel(width: number, height: number) {
        const maxDim = Math.max(width, height);
        if (maxDim >= 7680) return { text: '8K', class: 'res-8k' };
        if (maxDim >= 3840) return { text: '4K', class: 'res-normal' };
        if (maxDim >= 2560) return { text: '2K', class: 'res-normal' };
        if (maxDim >= 1920) return { text: '1080P', class: 'res-normal' };
        if (maxDim >= 1280) return { text: '720P', class: 'res-normal' };
        return { text: 'SD', class: 'res-normal' };
    },

    /** 获取空间动态原始响应，由动态服务处理分页和业务状态。 */
    async fetchSpaceDynamics(mid: number, offset: string = ''): Promise<any> {
        const response = await sendBackground<any>({ action: 'fetchSpaceDynamics', mid, offset });
        if (!response.success) throw new Error(response.error || '获取空间动态失败');
        return response.data;
    },

    /** 获取封面图片 DataURL，下载失败时保留后台的明确原因。 */
    async fetchImageData(url: string): Promise<string> {
        const response = await sendBackground<string>({ action: 'fetchImageBlob', url });
        if (!response.success || !response.data) throw new Error(response.error || '获取封面图片失败');
        return response.data;
    }
};
