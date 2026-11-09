// 为播放页主标题应用状态高亮；每次检查隔离旧异步结果，并使用最新设置和下载历史。
import { DownloadHistoryService } from '../../services/downloadHistory';
import { VideoDataCenter } from '../../services/DataCenter';
import { SELECTORS } from '../../constants/selectors';
import { extractBvid } from '../../utils/dom';
import { ThumbnailSettings } from './types';
import { extensionContext } from '../../services/extensionContext';

const TITLE_SELECTOR = SELECTORS.PLAY_PAGE.MAIN_VIDEO_TITLE.join(', ');
const HIGHLIGHT_CLASSES = ['bili-title-favorited', 'bili-title-downloaded', 'bili-title-liked'];

/** 专门处理视频详情页标题样式，由 thumbnailEnhancer 的页面和状态事件触发。 */
export class TitleBadgeManager {
    private target: { url: string; title: HTMLElement } | null = null;

    constructor(private settings: ThumbnailSettings) { }

    /** 按下载、收藏、点赞顺序更新；停用设置或切换目标时立即清除旧高亮。 */
    public async check() {
        if (!extensionContext.isActive()) return;
        this.target = null;
        const title = document.querySelector<HTMLElement>(TITLE_SELECTOR);
        if (!title) return;
        this.applyHighlight(title, null);

        const isVideoPage = location.pathname.startsWith('/video/') || location.pathname.startsWith('/list/');
        const bvid = extractBvid(location.href);
        if (!isVideoPage || !bvid || (!this.settings.enableDownloaded && !this.settings.enableStatus)) return;

        const target = { url: location.href, title };
        this.target = target;
        const relation = this.settings.enableStatus ? await VideoDataCenter.getVideoRelation(bvid) : null;
        // 新检查、路由变化或标题节点替换都会使当前结果过期。
        if (!extensionContext.isActive() || this.target !== target || location.href !== target.url ||
            document.querySelector(TITLE_SELECTOR) !== target.title) return;

        // 请求期间下载记录与设置都可能改变，只使用检查完成时的值。
        const downloaded = this.settings.enableDownloaded && DownloadHistoryService.getInstance().has(bvid);
        const activeClass = downloaded ? 'bili-title-downloaded' :
            this.settings.enableStatus && relation?.fav ? 'bili-title-favorited' :
            this.settings.enableStatus && relation?.like ? 'bili-title-liked' : null;
        this.applyHighlight(target.title, activeClass);
    }

    /** 只写入实际变化的类，避免状态通知引起重复 DOM 变更。 */
    private applyHighlight(title: HTMLElement, activeClass: string | null) {
        HIGHLIGHT_CLASSES.forEach(className => {
            const active = className === activeClass;
            if (title.classList.contains(className) !== active) title.classList.toggle(className, active);
        });
    }
}
