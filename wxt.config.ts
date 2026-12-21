// WXT 管理入口、样式和清单，版本来自 package.json。发布由 scripts/build.mjs 统一完成。
import { defineConfig } from 'wxt';

const minimumChrome = '102';
const icon = 'icons/faviconV2.png';

export default defineConfig({
    srcDir: 'src',
    imports: false,
    manifestVersion: 3,
    manifest: {
        minimum_chrome_version: minimumChrome,
        name: 'B站增强',
        description: 'B站全能助手：集成视频缩略图增强(显示收藏/点赞/分辨率/屏蔽充电视频)、封面预览下载、播放页字幕下载、视频旋转/截图/毫秒时间、已关注UP主高亮功能。',
        icons: { 16: icon, 48: icon, 128: icon },
        action: { default_icon: { 32: icon } },
        permissions: ['storage'],
        host_permissions: ['*://api.bilibili.com/*', '*://*.hdslb.com/*', 'http://127.0.0.1/*']
    },
    vite: () => ({
        build: { target: 'chrome' + minimumChrome, cssTarget: 'chrome' + minimumChrome },
        define: { __DEV_BUILD_ID__: JSON.stringify(process.env.BE_WATCH_BUILD || '') }
    })
});
