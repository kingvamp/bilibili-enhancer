// 在隔离副本中启动真实监听，不修改工作区源码或已加载的 dist。
import { spawn } from 'node:child_process';
import { cpSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test } from 'playwright/test';
import { openExtension, openHome } from './browser';

test('监听拒绝类型和打包错误，修正后仅重载扩展', async ({}, info) => {
    test.setTimeout(120_000);
    const root = info.outputPath('workspace');
    for (const name of ['package.json', 'tsconfig.json', 'wxt.config.ts', 'playwright.config.ts', 'src', 'public', 'scripts', 'tests']) {
        cpSync(name, join(root, name), { recursive: true });
    }
    const dist = join(root, 'dist');
    const marker = () => readFileSync(join(dist, 'dev-build.json'), 'utf8');
    const source = join(root, 'src/modules/header.ts');
    const original = readFileSync(source, 'utf8');
    const watcher = spawn(process.execPath, ['scripts/watch.mjs'], { cwd: root, windowsHide: true });
    let output = '';
    watcher.stdout.on('data', bytes => { output += bytes; });
    watcher.stderr.on('data', bytes => { output += bytes; });
    const waitFor = async (message: string) => {
        await expect.poll(() => output, { timeout: 35_000 }).toContain(message);
        output = '';
    };
    try {
        await waitFor('已发布 dist');
        const before = marker();
        const bundle = () => readFileSync(join(dist, 'content-scripts/content.js'), 'utf8');
        const originalBundle = bundle();
        const typecheckFile = join(root, 'tests/typecheck.ts');
        writeFileSync(typecheckFile, 'const invalid: number = "错误";\n');
        await waitFor('构建失败');
        expect(marker()).toEqual(before);
        expect(bundle()).toEqual(originalBundle);
        writeFileSync(typecheckFile, 'const valid: number = 1;\n');
        await waitFor('已发布 dist');
        const repaired = marker();
        expect(repaired).not.toEqual(before);
        const { context, worker, id } = await openExtension(dist);
        try {
            // 临时配置通过命令行首次加载后，Chrome 会在下次重载时检查开发者模式。
            const extensions = await context.newPage();
            await extensions.goto('chrome://extensions/');
            const developerMode = extensions.locator('extensions-toolbar #devMode');
            if (!await developerMode.evaluate(toggle => toggle.hasAttribute('checked'))) {
                await developerMode.click();
            }
            await expect(extensions.locator('extensions-toolbar #loadUnpacked')).toBeVisible();
            await extensions.close();
            // 关闭缩略图请求，重载后的新后台也不会访问实际下载器。
            await worker.evaluate(() => chrome.storage.sync.set({
                enable_thumb_status: false, enable_thumb_resolution: false,
                enable_thumb_pcount: false, enable_thumb_downloaded: false
            }));
            const page = await openHome(context);
            const documentId = await page.evaluate(() => performance.timeOrigin);
            // 样式声明能通过 tsc，但 Vite 必须解析实际文件。
            writeFileSync(source, original + "\nimport './missing.css';\n");
            await waitFor('构建失败');
            expect(marker()).toEqual(repaired);
            expect(bundle()).toEqual(originalBundle);
            await expect(page.locator('.be-watch-later')).toHaveCount(1);
            writeFileSync(source, original.replace('right-entry__item be-watch-later', 'right-entry__item be-watch-later after-rebuild'));
            await waitFor('已发布 dist');
            expect(marker()).not.toEqual(repaired);
            // 旧脚本失效后只提示一次，刷新才能运行修改后的入口。
            await expect.poll(async () => {
                await page.evaluate(() => window.dispatchEvent(new Event('focus')));
                return page.getByText('B站增强已失效', { exact: false }).count();
            }, { timeout: 15_000 }).toBe(1);
            expect(await page.evaluate(() => performance.timeOrigin)).toEqual(documentId);
            await expect(page.locator('.after-rebuild')).toHaveCount(0);
            // 旧脚本收到失效信号时浏览器仍在装载新版。用原 ID 访问设置页并唤醒新后台。
            const popup = await context.newPage();
            await popup.goto('chrome-extension://' + id + '/popup.html');
            await expect(popup.locator('#app-version')).toHaveText(/^v\d/);
            await expect(popup.locator('#toggle-thumb-res')).not.toBeChecked();
            expect(await popup.evaluate(() => chrome.runtime.sendMessage({ action: 'initializeFilterSettings' })))
                .toMatchObject({ success: true });
            await page.bringToFront();
            await page.reload();
            await page.locator('#app').evaluate(app => {
                app.querySelector('.bili-video-card')!.remove();
                app.removeAttribute('data-server-rendered');
            });
            await expect(page.locator('.after-rebuild')).toHaveCount(1);
            await expect(page.locator('[data-control=filter-mode]')).toBeEnabled();
        } finally {
            await context.close();
        }
    } finally {
        watcher.kill();
    }
});
