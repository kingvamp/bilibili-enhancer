// 缩略图增强的设置及已定位的渲染目标，供渲染器、角标和详情页标题共用。
import { CardIdentity } from '../../services/FilterEngine';
export interface ThumbnailSettings {
    enableStatus: boolean;
    enableRes: boolean;
    enablePCount: boolean;
    enableDownloaded: boolean;
    styleMode: string;
}

export interface ThumbnailTarget {
    element: HTMLElement;
    bvid: string;
    identity: CardIdentity;
    card: HTMLElement;
    titleEl: HTMLElement | null;
    container: HTMLElement;
}
