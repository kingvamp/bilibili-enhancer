/**
 * 充电状态服务：维护会话内已确认集合，详情请求和风控交给 VideoDataCenter。
 * 扫描器与统计栏继续通过此服务区分已确认充电、非充电和未知状态。
 */
import { VideoDataCenter } from '../../services/DataCenter';
import { extensionContext } from '../../services/extensionContext';

const CACHE_KEY = 'Gemini_Bvid_Cache';

interface StorageCache {
  safe: string[];
  charging: string[];
}

export class ChargingService {
  private static instance: ChargingService;
  private safeSet = new Set<string>();
  private chargingSet = new Set<string>();
  private saveCacheTimer: number | null = null;
  private listeners = new Set<(bvid: string) => void>();

  private constructor() {
    extensionContext.onInvalidated(() => {
      if (this.saveCacheTimer !== null) window.clearTimeout(this.saveCacheTimer);
      this.saveCacheTimer = null;
      this.listeners.clear();
    });
    if (extensionContext.isActive()) this.loadCache();
  }

  /** 返回扫描器与统计栏共享的充电状态服务。 */
  public static getInstance(): ChargingService {
    if (!ChargingService.instance) {
      ChargingService.instance = new ChargingService();
    }
    return ChargingService.instance;
  }

  /** 将统一详情入口的风控事件交给界面展示。 */
  public onBlock(callback: () => void) {
    return VideoDataCenter.onInfoBlock(callback);
  }

  /** 冷却结束后由扫描器重新处理未确认的视频。 */
  public onCooldownEnd(callback: () => void) {
    return VideoDataCenter.onInfoCooldownEnd(callback);
  }

  /** 查询统一详情接口的冷却状态。 */
  public isCoolingDown(): boolean {
    return VideoDataCenter.isInfoCoolingDown();
  }

  /** 读取已确认的会话缓存，读取失败保留空集合并记录原因。 */
  private loadCache(): void {
    try {
      const stored = sessionStorage.getItem(CACHE_KEY);
      if (stored) {
        const data: StorageCache = JSON.parse(stored);
        this.safeSet = new Set(data.safe);
        this.chargingSet = new Set(data.charging);
      }
    } catch (e) {
      console.warn('[ChargingService] 读取充电状态缓存失败', e);
    }
  }

  /** 保存已确认集合，不把失败查询写成非充电。 */
  private saveCache(): void {
    if (!extensionContext.isActive()) return;
    try {
      const data: StorageCache = {
        safe: Array.from(this.safeSet),
        charging: Array.from(this.chargingSet)
      };
      sessionStorage.setItem(CACHE_KEY, JSON.stringify(data));
    } catch (e) {
      console.warn('[ChargingService] 保存充电状态缓存失败', e);
    }
  }

  /** 防抖写入，避免每个视频完成时都全量序列化会话缓存。 */
  private scheduleSaveCache(): void {
    if (!extensionContext.isActive()) return;
    if (this.saveCacheTimer) window.clearTimeout(this.saveCacheTimer);
    this.saveCacheTimer = window.setTimeout(() => {
      this.saveCache();
      this.saveCacheTimer = null;
    }, 1000);
  }

  /** 是否已确认该视频为充电视频。 */
  public isKnownCharging(bvid: string): boolean {
    return this.chargingSet.has(bvid);
  }

  /** 是否已确认该视频为非充电视频。 */
  public isKnownSafe(bvid: string): boolean {
    return this.safeSet.has(bvid);
  }

  /** 订阅首次确认的 BV，供统计栏读取最新集合，不另外发起查询。 */
  public subscribe(callback: (bvid: string) => void) {
    if (!extensionContext.isActive()) return () => {};
    this.listeners.add(callback);
    return () => this.listeners.delete(callback);
  }

  /**
   * 使用共享详情确认充电状态；失败返回 false，但不加入安全集合。
   * 调用方须通过 isKnownSafe 区分非充电和查询未知。
   */
  public async checkChargingStatus(bvid: string): Promise<boolean> {
    if (!extensionContext.isActive()) return false;
    if (this.chargingSet.has(bvid)) return true;
    if (this.safeSet.has(bvid)) return false;

    const info = await VideoDataCenter.getVideoInfo(bvid);
    if (!extensionContext.isActive() || !info) return false;
    const confirmed = info.isCharging ? this.chargingSet : this.safeSet;
    // 同 BV 的多个调用可能共同等待详情，仅首次写入确认结果时发布一次。
    if (!confirmed.has(bvid)) {
      confirmed.add(bvid);
      this.scheduleSaveCache();
      this.listeners.forEach(callback => callback(bvid));
    }
    return info.isCharging;
  }
}
