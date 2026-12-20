// 固定的下载、互动和视频信息角标，由 ThumbnailRenderer 按优先级调用。
import { SELECTORS } from '../../constants/selectors';
import { FilterEngine } from '../../services/FilterEngine';
import { VideoDataCenter } from '../../services/DataCenter';
import { DownloadHistoryService } from '../../services/downloadHistory';
import { isFavoritePage } from '../../utils/dom';
import { ThumbnailSettings, ThumbnailTarget } from './types';

/** 下载状态来自本地历史，同步更新角标及标题，优先于收藏和点赞。 */
export function renderDownloadedBadge(target: ThumbnailTarget, settings: ThumbnailSettings) {
    const { element, bvid, titleEl, container } = target;
    if (!settings.enableDownloaded) return;

    const isDownloaded = DownloadHistoryService.getInstance().has(bvid);
    container.querySelectorAll('.tag-downloaded').forEach(el => el.remove());

    if (isDownloaded) {
        // 下载标优先级最高，移除已有的点赞和收藏角标。
        container.querySelectorAll('.my-status-tag:not(.tag-downloaded)').forEach(el => el.remove());

        // 仅为扫描器确认具有可见封面的元素添加角标。
        if (element.dataset.showBadge === 'true') {
            const tag = document.createElement('div');
            tag.className = 'my-status-tag tag-downloaded';
            if (settings.styleMode === 'text') tag.innerText = '已下载';
            container.appendChild(tag);
        }

        // 标题不受封面是否足够显示角标的限制。
        titleEl?.classList.add('bili-title-downloaded');
    } else {
        titleEl?.classList.remove('bili-title-downloaded');
    }
}

/** 查询互动状态并更新角标；收藏夹内不重复显示已收藏标签。 */
export async function renderStatusBadge(target: ThumbnailTarget, settings: ThumbnailSettings) {
    const { element, bvid, titleEl, container } = target;
    if (!settings.enableStatus || (settings.enableDownloaded && DownloadHistoryService.getInstance().has(bvid))) return;

    const data = await VideoDataCenter.getVideoRelation(bvid);
    // 查询期间可能关闭功能或下载视频，写入时仍遵守当前开关与下载优先级。
    if (!isCurrentTarget(target) || !settings.enableStatus ||
        (settings.enableDownloaded && DownloadHistoryService.getInstance().has(bvid))) return;
    if (!data) {
        titleEl?.classList.remove('bili-title-favorited', 'bili-title-liked');
        return;
    }

    let type: 'fav' | 'like' | null = null;
    const inPanel = element.matches(SELECTORS.DYNAMIC_VIDEO);
    if (data.fav && (inPanel || !isFavoritePage())) type = 'fav';
    else if (!inPanel && data.like) type = 'like';

    container.querySelectorAll('.my-status-tag:not(.tag-downloaded)').forEach(el => el.remove());
    if (type && element.dataset.showBadge === 'true') {
        const tag = document.createElement('div');
        tag.className = `my-status-tag tag-${type}`;
        if (settings.styleMode === 'text') tag.innerText = type === 'fav' ? '已收藏' : '已点赞';
        container.appendChild(tag);
    }

    titleEl?.classList.remove('bili-title-favorited', 'bili-title-liked');
    if (type === 'fav') titleEl?.classList.add('bili-title-favorited');
    else if (type === 'like') titleEl?.classList.add('bili-title-liked');
}

/** 从统一数据中心获取视频信息，渲染分辨率与分 P 数，不再重复缓存。 */
export async function renderInfoBadges(target: ThumbnailTarget, settings: ThumbnailSettings) {
    const { element, bvid, container } = target;
    if (element.matches(SELECTORS.DYNAMIC_VIDEO) || (!settings.enableRes && !settings.enablePCount)) return;

    const data = await VideoDataCenter.getVideoInfo(bvid);
    if (!data || !isCurrentTarget(target) || (!settings.enableRes && !settings.enablePCount) ||
        target.titleEl?.classList.contains('bili-title-downloaded')) return;

    container.querySelector('.bili-res-badge')?.remove();
    if (settings.enableRes && data.resolution && element.dataset.showBadge === 'true') {
        const badge = document.createElement('div');
        badge.className = `bili-res-badge ${data.resolution.class}`;
        badge.innerText = data.resolution.text;
        container.appendChild(badge);
    }

    container.querySelector('.bili-p-count')?.remove();
    if (settings.enablePCount && data.pageCount > 1 && element.dataset.showBadge === 'true') {
        const badge = document.createElement('div');
        badge.className = 'bili-p-count';
        badge.innerText = data.pageCount + 'P';
        container.appendChild(badge);
    }
}

/** 网络响应只写入仍在页面内、且仍对应同一视频的目标。 */
export function isCurrentTarget(target: ThumbnailTarget): boolean {
    return FilterEngine.getInstance().isCurrent(target.element, target.identity) &&
        target.container.isConnected && target.card.contains(target.container) &&
        (!target.titleEl || (target.titleEl.isConnected && target.card.contains(target.titleEl)));
}
