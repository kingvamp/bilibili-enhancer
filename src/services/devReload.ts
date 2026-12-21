// 仅监听构建启用。标记和后台脚本来自同一份构建，既不访问标签页也不注入内容脚本。
export function startDevReload(currentBuild: string): void {
    let checking = false;
    async function checkBuild() {
        if (checking) return;
        checking = true;
        try {
            const response = await fetch(chrome.runtime.getURL('dev-build.json'), { cache: 'no-store' });
            if (!response.ok) throw new Error('HTTP ' + response.status);
            const { build } = await response.json();
            if (typeof build !== 'string' || !build) throw new Error('无效的构建标记');
            if (build !== currentBuild) {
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
}
