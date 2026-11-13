/**
 * 内嵌筛选条的页面与挂载配置；由 filterBarMount 使用。
 * 锚点来自原生页面结构，位于卡片网格之外，不依赖列表是否有视频。
 */
export interface FilterBarPage {
    id: string;
    label: string;
    hostname: string;
    pathname: RegExp;
    anchor: string;
    position: 'beforebegin' | 'afterbegin' | 'beforeend' | 'afterend';
    contentSource?: string;
}

export const FILTER_BAR_ID = 'bili-enhancer-filter-bar';

export const FILTER_BAR_PAGES: readonly FilterBarPage[] = [
    {
        id: 'space-video', label: '投稿视频／动态投稿', hostname: 'space.bilibili.com',
        pathname: /^\/\d+\/upload\/video\/?$/,
        anchor: '.space-upload .video > .video-header', position: 'afterend'
    },
    {
        id: 'search', label: '综合／视频搜索', hostname: 'search.bilibili.com',
        pathname: /^\/(all|video)\/?$/,
        anchor: '.search-header .search-conditions', position: 'beforeend'
    },
    {
        id: 'favorites', label: '收藏夹详情', hostname: 'space.bilibili.com',
        pathname: /^\/\d+\/favlist\/?$/,
        anchor: '.space-favlist .fav-list-main > .fav-list-header', position: 'afterend'
    },
    {
        id: 'watchlater', label: '稍后再看列表', hostname: 'www.bilibili.com',
        pathname: /^\/watchlater\/list\/?$/,
        anchor: '.watchlater-list > .watchlater-list-nav', position: 'afterend',
        // 以始终存在的标题栏内容区为准，排除其边框和内边距后同步宽度及左侧位置。
        contentSource: '.watchlater-list > .watchlater-list-title'
    },
    {
        id: 'history', label: '历史记录', hostname: 'www.bilibili.com',
        pathname: /^\/history\/?$/,
        anchor: '.history-record > .main-content', position: 'afterbegin'
    },
    {
        id: 'home', label: '首页推荐', hostname: 'www.bilibili.com',
        pathname: /^\/$/,
        anchor: '.bili-feed4-layout > .feed2', position: 'afterbegin'
    },
    {
        id: 'dynamic', label: '动态列表', hostname: 't.bilibili.com',
        pathname: /^\/$/,
        anchor: 'main .bili-dyn-list-tabs', position: 'afterend'
    },
    {
        id: 'popular', label: '综合热门', hostname: 'www.bilibili.com',
        pathname: /^\/v\/popular\/all\/?$/,
        anchor: '.popular-list > .popular-tips', position: 'afterend'
    },
    {
        id: 'weekly', label: '每周必看', hostname: 'www.bilibili.com',
        pathname: /^\/v\/popular\/weekly\/?$/,
        anchor: '.weekly-list > .weekly-header', position: 'afterend'
    },
    {
        id: 'popular-history', label: '入站必刷', hostname: 'www.bilibili.com',
        pathname: /^\/v\/popular\/history\/?$/,
        anchor: '.popular-video-container.history-list', position: 'afterbegin'
    },
    {
        id: 'ranking', label: '排行榜', hostname: 'www.bilibili.com',
        pathname: /^\/v\/popular\/rank\/[^/]+\/?$/,
        anchor: '.rank-container > .rank-tab-wrap', position: 'afterend'
    },
    {
        id: 'channel', label: '分区视频列表', hostname: 'www.bilibili.com',
        pathname: /^\/c\/[^/]+\/?$/,
        anchor: '.channel-page > .channel-page__head', position: 'afterend'
    }
];
