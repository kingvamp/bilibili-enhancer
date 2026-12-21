// 页面、后台和设置面板共享的存储键、DOM 标识和接口地址。

// 定义封面预览的宽度 (单位: px)
// 高度会在代码中根据 16:9 比例自动计算
export const COVER_SIZES: Record<string, number> = {
    small:  320,
    medium: 480,
    large:  640
};

// 存储 Key 也建议放在这里，防止写错
export const STORAGE_KEYS = {
    MS_DISPLAY: 'enable_ms_display',
    DOWNLOAD_VIDEO: 'enable_download_video',
    DOWNLOAD_HISTORY: 'download_history',
    COVER_SIZE: 'cover_preview_size',
    HIGHLIGHT: 'enable_highlight_follow',

    // === 新增：缩略图增强相关 ===
    THUMB_STATUS: 'enable_thumb_status',       // 开关：收藏/点赞状态
    THUMB_RES: 'enable_thumb_resolution',      // 开关：分辨率
    THUMB_PCOUNT: 'enable_thumb_pcount',       // 开关：分P数
    THUMB_DOWNLOADED: 'enable_thumb_downloaded', // 开关：已下载角标
    THUMB_STYLE: 'thumb_status_style',         // 样式：'text' 或 'triangle'

    // 所有筛选条件共用处理方式；充电条件只保存是否启用。
    FILTER_MODE: 'video_filter_mode',          // 'hide' | 'dim' | 'mask' | 'off'
    CHARGING_FILTER_ENABLE: 'enable_charging_filter',
    
    // === 新增：时长筛选相关 ===
    DURATION_FILTER_ENABLE: 'enable_duration_filter',
    DURATION_FILTER_MIN: 'duration_filter_min',
    DURATION_FILTER_MAX: 'duration_filter_max',

    // === 新增：一键收藏相关 ===
    ONE_CLICK_FAVORITE: 'enable_one_click_favorite', // 开关：一键收藏
    DEFAULT_FAV_FOLDER_ID: 'default_fav_folder_id',   // 缓存：默认收藏夹 ID

    // === 新增：状态过滤相关 ===
    FILTER_LIKED: 'filter_liked_videos',      // 过滤已点赞
    FILTER_FAVORITED: 'filter_favorited_videos', // 过滤已收藏
    FILTER_DOWNLOADED: 'filter_downloaded_videos', // 过滤已下载

    // === 新增：分辨率过滤相关 ===
    FILTER_RESOLUTION_8K: 'filter_res_8k',
    FILTER_RESOLUTION_4K: 'filter_res_4k',
    FILTER_RESOLUTION_2K: 'filter_res_2k',
    FILTER_RESOLUTION_1080P: 'filter_res_1080p',
    FILTER_RESOLUTION_720P: 'filter_res_720p',
    FILTER_RESOLUTION_SD: 'filter_res_sd'
} as const;

// === 新增：DOM 元素 ID 常量 ===
export const DOM_IDS = {
    // 封面下载按钮
    COVER_DOWNLOAD_BTN: 'bili-cover-download-btn-integrated',
    // 封面预览图
    COVER_PREVIEW_IMG: 'bili-cover-preview-img',
    // 字幕下载按钮
    SUBTITLE_DOWNLOAD_BTN: 'bili-subtitle-download-btn',
    // 字幕轨道选择浮层
    SUBTITLE_POPOVER: 'bili-subtitle-popover',
    // 视频下载按钮
    VIDEO_DOWNLOAD_BTN: 'bili-video-download-btn-ffmpeg',
    // 截图按钮
    SCREENSHOT_BTN: 'bili-screenshot-btn',
    // 旋转按钮
    ROTATION_LEFT_BTN: 'bili-rot-l',
    ROTATION_RIGHT_BTN: 'bili-rot-r',
    // 毫秒显示
    MS_DISPLAY: 'bili-ms-display',
    // 提示框
    TOAST: 'bili-enhancer-toast',
    // 悬浮预览框
    HOVER_PREVIEW: 'bili-hover-preview'
};

// B 站接口与域名配置，集中管理避免分散硬编码。
export const BILIBILI_API = {
    FAVORITE_FOLDERS: 'https://api.bilibili.com/x/v3/fav/folder/created/list-all',
    WATCH_LATER: 'https://api.bilibili.com/x/v2/history/toview',
    NAV: 'https://api.bilibili.com/x/web-interface/nav',
    VIDEO_RELATION: 'https://api.bilibili.com/x/web-interface/archive/relation',
    SPACE_DYNAMICS: 'https://api.bilibili.com/x/polymer/web-dynamic/v1/feed/space',
    VIDEO_VIEW: 'https://api.bilibili.com/x/web-interface/view',
    PGC_SEASON: 'https://api.bilibili.com/pgc/view/web/season',
    PLAYER_WBI_V2: 'https://api.bilibili.com/x/player/wbi/v2',
    SUBTITLE_ALLOWED_HOSTS: ['hdslb.com', 'bilibili.com'] as readonly string[]
};