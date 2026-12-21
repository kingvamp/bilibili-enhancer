// 动态视频的数据获取与会话缓存，分页状态由 SpaceDynamicModule 显式持有。
import type { DynamicItem } from '../types/messages';
import { ApiService } from './api';
import { extensionContext } from './extensionContext';
import { extractBvid } from '../utils/dom';

/**
 * 动态视频数据接口
 */
export interface BiliDynamicVideo {
    bvid: string;
    title: string;
    cover: string;
    duration: string;
    pubDate: number;
    playCount: string;
    danmakuCount: string;
    author: string;
}

/** 同一用户的原始视频列表及与之对应的分页位置。 */
export interface DynamicVideoState {
    videos: BiliDynamicVideo[];
    offset: string;
    hasMore: boolean;
}

export const DynamicVideoService = {
    /**
     * 获取一批动态视频；满 18 条、达到 10 页或没有更多动态时停止。
     * 完整返回后才由调用方提交列表与游标，失败不会跳过已请求的页面。
     */
    async fetchBatch(mid: number, previous: DynamicVideoState | null): Promise<DynamicVideoState> {
        extensionContext.assertActive();
        const videos: BiliDynamicVideo[] = [];
        let offset = previous?.offset ?? '';
        let hasMore = previous?.hasMore ?? true;

        for (let page = 0; page < 10 && videos.length < 18 && hasMore; page++) {
            extensionContext.assertActive();
            const response = await ApiService.fetchSpaceDynamics(mid, offset);
            extensionContext.assertActive();
            if (!response || response.code !== 0 || !response.data) {
                throw new Error(response?.message || '获取空间动态失败');
            }
            videos.push(...this.mapDynamicsToVideos(response.data.items || []));
            hasMore = !!response.data.has_more;
            offset = response.data.offset;
        }
        return { videos: [...(previous?.videos ?? []), ...videos], offset, hasMore };
    },

    /**
     * 缓存管理：保存当前状态到 session
     */
    saveStateToSession(mid: number, state: DynamicVideoState) {
        extensionContext.assertActive();
        const key = `bili_enhanced_dynamic_cache_${mid}`;
        sessionStorage.setItem(key, JSON.stringify({ ...state, timestamp: Date.now() }));
    },

    /**
     * 缓存管理：从 session 恢复状态
     */
    loadStateFromSession(mid: number): DynamicVideoState | null {
        if (!extensionContext.isActive()) return null;
        const key = `bili_enhanced_dynamic_cache_${mid}`;
        const raw = sessionStorage.getItem(key);
        if (!raw) return null;

        try {
            const state = JSON.parse(raw);
            // 缓存 30 分钟内有效
            if (Date.now() - state.timestamp > 30 * 60 * 1000) {
                sessionStorage.removeItem(key);
                return null;
            }
            return { videos: state.videos, offset: state.offset, hasMore: state.hasMore };
        } catch (e) {
            console.warn('[DynamicVideoService] 无法读取动态视频缓存', e);
            return null;
        }
    },

    /**
     * 将原始动态列表映射为视频格式
     */
    mapDynamicsToVideos(items: DynamicItem[]): BiliDynamicVideo[] {
        const videos: BiliDynamicVideo[] = [];

        for (const item of items) {
            const major = item.modules?.module_dynamic?.major;
            if (!major) continue;
            const type = major.type;
            
            // 支持多种视频类型：ARCHIVE, UGC_SEASON, PGC
            if (type !== 'MAJOR_TYPE_ARCHIVE' && type !== 'MAJOR_TYPE_UGC_SEASON' && type !== 'MAJOR_TYPE_PGC') {
                continue;
            }

            let archiveData;
            if (type === 'MAJOR_TYPE_ARCHIVE') {
                archiveData = major.archive;
            } else if (type === 'MAJOR_TYPE_UGC_SEASON') {
                archiveData = major.ugc_season;
            } else if (type === 'MAJOR_TYPE_PGC') {
                archiveData = major.pgc;
            }

            if (!archiveData) continue;

            // 过滤掉常规投稿视频：这类视频通常 badge 为 "投稿视频"
            // 动态视频通常 badge 为 "动态视频" 或没有该字段
            if (archiveData.badge?.text === '投稿视频') {
                continue;
            }

            videos.push({
                bvid: archiveData.bvid || extractBvid(archiveData.jump_url ?? null) || '',
                title: archiveData.title,
                cover: archiveData.cover,
                duration: archiveData.duration_text || '',
                pubDate: (item.modules?.module_author?.pub_ts ?? 0) * 1000,
                playCount: archiveData.stat?.play || archiveData.stat?.view || '0',
                danmakuCount: archiveData.stat?.danmaku || '0',
                author: item.modules?.module_author?.name || ''
            });
        }

        return videos;
    }
};
