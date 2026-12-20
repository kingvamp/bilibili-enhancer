// 仅由 webpack watch 打包到后台，成功构建的标记与当前版本不同时重载。
let checking = false;
async function checkBuild() {
    if (checking) return;
    checking = true;
    try {
        const response = await fetch(chrome.runtime.getURL('dev-build.json'), { cache: 'no-store' });
        if (!response.ok) throw new Error('HTTP ' + response.status);
        const { build } = await response.json();
        if (build && build !== DEV_BUILD_ID) {
            chrome.runtime.reload();
            return;
        }
    } catch (error) {
        console.warn('[开发重载] 无法读取构建标记', error);
    }
    checking = false;
}

// 只在开发时保持后台活动，避免没有前台页面时错过构建。
setInterval(() => chrome.runtime.getPlatformInfo(), 20000);
setInterval(checkBuild, 2000);
chrome.runtime.onInstalled.addListener(async ({ reason }) => {
    if (reason !== 'update') return;
    const tabs = await chrome.tabs.query({ url: '*://*.bilibili.com/*' });
    for (const tab of tabs) {
        if (tab.id !== undefined) {
            chrome.tabs.reload(tab.id).catch(error => console.warn('[开发重载] 页面刷新失败', error));
        }
    }
});
