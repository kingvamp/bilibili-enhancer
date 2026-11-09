import { ApiService, VideoRelation, VideoInfo, VideoInfoError } from './api';
import { extensionContext } from './extensionContext';

/**
 * 统一管理全站视频数据的缓存、在途请求和详情接口风控冷却。
 * 信息角标、封面预览和充电判断共用同一份详情数据。
 */

const INFO_COOLDOWN_MS = 10 * 60 * 1000;

class DataCenter {
    // 收藏接口只确认收藏状态；未查询到的点赞状态保持未知，避免覆盖已有数据。
    private relationCache = new Map<string, Partial<VideoRelation>>();
    private infoCache = new Map<string, VideoInfo>();
    private relationListeners = new Set<(bvid: string, relation: Partial<VideoRelation>) => void>();
    
    private inFlightRelation = new Map<string, Promise<Partial<VideoRelation> | null>>();
    private inFlightInfo = new Map<string, Promise<VideoInfo | null>>();
    private infoCoolingDown = false;
    private cooldownTimer: number | undefined;
    private infoBlockListeners = new Set<() => void>();
    private infoCooldownEndListeners = new Set<() => void>();

    constructor() {
        extensionContext.onInvalidated(() => {
            window.clearTimeout(this.cooldownTimer);
            this.inFlightRelation.clear();
            this.inFlightInfo.clear();
            this.relationListeners.clear();
            this.infoBlockListeners.clear();
            this.infoCooldownEndListeners.clear();
        });
    }

    /**
     * 获取视频互动状态 (带缓存与去重)
     */
    public async getVideoRelation(bvid: string): Promise<Partial<VideoRelation> | null> {
        if (!extensionContext.isActive()) return null;
        const cached = this.relationCache.get(bvid);
        if (cached?.fav !== undefined && cached.like !== undefined) return cached;
        if (this.inFlightRelation.has(bvid)) return this.inFlightRelation.get(bvid)!;

        const promise = ApiService.getVideoRelationRaw(bvid).then(res => {
            if (!extensionContext.isActive()) return null;
            // 请求期间可能已完成收藏，已确认的本地更新优先于较早发出的查询结果。
            const relation = { ...res, ...this.relationCache.get(bvid) };
            this.setRelation(bvid, relation);
            return relation;
        }).catch(error => {
            if (extensionContext.isInvalidationError(error)) return null;
            console.warn('[DataCenter] 获取视频互动状态失败:', bvid, error);
            return this.relationCache.get(bvid) ?? null;
        }).finally(() => this.inFlightRelation.delete(bvid));

        this.inFlightRelation.set(bvid, promise);
        return promise;
    }

    /**
     * 获取完整视频详情；风控期间仍可读取已确认缓存，不再发送新请求。
     */
    public async getVideoInfo(bvid: string): Promise<VideoInfo | null> {
        if (!extensionContext.isActive()) return null;
        if (this.infoCache.has(bvid)) return this.infoCache.get(bvid)!;
        if (this.inFlightInfo.has(bvid)) return this.inFlightInfo.get(bvid)!;
        if (this.infoCoolingDown) return null;

        const promise = ApiService.getVideoInfoRaw(bvid).then(res => {
            if (!extensionContext.isActive()) return null;
            this.infoCache.set(bvid, res);
            return res;
        }).catch(error => {
            if (extensionContext.isInvalidationError(error)) return null;
            if (error instanceof VideoInfoError && error.riskControl) this.startInfoCooldown();
            console.warn('[DataCenter] 获取视频详细信息失败:', bvid, error);
            return null;
        }).finally(() => this.inFlightInfo.delete(bvid));

        this.inFlightInfo.set(bvid, promise);
        return promise;
    }

    /** 详情请求共享冷却状态，扫描器据此停止排队。 */
    public isInfoCoolingDown(): boolean {
        return this.infoCoolingDown;
    }

    /** 订阅首次进入风控冷却，用于展示一次暂停提示。 */
    public onInfoBlock(callback: () => void) {
        if (!extensionContext.isActive()) return () => {};
        this.infoBlockListeners.add(callback);
        return () => this.infoBlockListeners.delete(callback);
    }

    /** 冷却结束后通知扫描器重新处理尚未确认的卡片。 */
    public onInfoCooldownEnd(callback: () => void) {
        if (!extensionContext.isActive()) return () => {};
        this.infoCooldownEndListeners.add(callback);
        return () => this.infoCooldownEndListeners.delete(callback);
    }

    /** HTTP 412 或风控 HTML 响应触发一次十分钟冷却。 */
    private startInfoCooldown() {
        if (!extensionContext.isActive() || this.infoCoolingDown) return;
        this.infoCoolingDown = true;
        console.warn('[DataCenter] 视频详情接口触发风控，暂停请求 10 分钟。');
        this.cooldownTimer = window.setTimeout(() => {
            this.cooldownTimer = undefined;
            if (!extensionContext.isActive()) return;
            this.infoCoolingDown = false;
            console.log('[DataCenter] 视频详情接口冷却结束。');
            this.infoCooldownEndListeners.forEach(callback => callback());
        }, INFO_COOLDOWN_MS);
        this.infoBlockListeners.forEach(callback => callback());
    }

    /**
     * 合并已确认的互动状态，只更新传入字段，保留其他已知状态。
     */
    public setRelation(bvid: string, data: Partial<VideoRelation>) {
        if (!extensionContext.isActive()) return;
        const relation = { ...this.relationCache.get(bvid), ...data };
        this.relationCache.set(bvid, relation);
        this.relationListeners.forEach(callback => callback(bvid, relation));
    }

    /** 订阅已确认的互动状态，供当前页统计同步查询和快捷收藏结果。 */
    public subscribeRelation(callback: (bvid: string, relation: Partial<VideoRelation>) => void) {
        if (!extensionContext.isActive()) return () => {};
        this.relationListeners.add(callback);
        return () => this.relationListeners.delete(callback);
    }
}

export const VideoDataCenter = new DataCenter();
