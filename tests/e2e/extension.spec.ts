// 生产产物、设置面板、顶栏重建、路由变化、跨页通知及卡片身份回归。
import { readFileSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { expect, test } from 'playwright/test';
import { openExtension, openHome } from './browser';

const dist = resolve('dist');
const manifest = JSON.parse(readFileSync(resolve(dist, 'manifest.json'), 'utf8'));

test('发布清单与权限、脚本及样式齐全，产物无开发重载', () => {
    expect(manifest).toMatchObject({
        name: 'B站增强',
        version: JSON.parse(readFileSync('package.json', 'utf8')).version,
        minimum_chrome_version: '102',
        manifest_version: 3,
        action: { default_popup: 'popup.html' }
    });
    expect(manifest.permissions).toEqual(['storage']);
    expect(manifest.host_permissions.sort()).toEqual(['*://api.bilibili.com/*', '*://*.hdslb.com/*', 'http://127.0.0.1/*'].sort());
    expect(manifest.content_scripts).toHaveLength(1);
    const entry = manifest.content_scripts[0];
    expect(entry.matches).toEqual(['*://*.bilibili.com/*']);
    expect(entry.run_at ?? 'document_idle').toEqual('document_idle');
    expect(entry.js).toHaveLength(1);
    expect(entry.css.length).toBeGreaterThan(0);
    const files = [...entry.js, ...entry.css, manifest.action.default_popup, ...Object.values(manifest.icons)];
    for (const file of files) expect(existsSync(resolve(dist, file))).toBe(true);
    expect(existsSync(resolve(dist, 'dev-build.json'))).toBe(false);
    expect(readFileSync(resolve(dist, manifest.background.service_worker), 'utf8')).not.toMatch(/dev-build\.json|runtime\.reload/);
});

test('保留原有配置，顶栏重建不重复，面板设置同步到页面，路由切换恢复筛选条', async () => {
    const { context, worker, id } = await openExtension(dist);
    try {
        await worker.evaluate(async () => {
            await chrome.storage.sync.set({ hide_charging_videos: 'off', video_filter_mode: 'mask', enable_download_video: true });
            await chrome.storage.local.set({ default_fav_folder_id: '1234' });
        });
        const page = await openHome(context);
        await expect(page.locator('[data-control=filter-mode]')).toHaveValue('mask');
        await expect(page.locator('[data-control=charging]')).not.toBeChecked();
        await expect(page.locator('.be-watch-later a')).toHaveAttribute('target', '_blank');
        await page.locator('.right-entry__main').evaluate(el => {
            el.querySelector('.be-watch-later')!.remove();
            el.querySelector('.be-favorite-count')!.remove();
            el.replaceWith(el.cloneNode(true));
        });
        await expect(page.locator('.be-watch-later-count')).toHaveText('123');
        await expect(page.locator('.be-favorite-count')).toHaveText('456');
        await expect(page.locator('#bili-video-download-btn-ffmpeg')).toBeVisible();
        await expect(page.locator('#bili-subtitle-download-btn')).toBeVisible();
        await page.evaluate(() => history.pushState(null, '', '/video/BV1111111111/'));
        await expect(page.locator('#bili-enhancer-filter-bar')).toHaveCount(0);
        await page.evaluate(() => history.pushState(null, '', '/'));
        await expect(page.locator('#bili-enhancer-filter-bar')).toHaveCount(1);
        const popup = await context.newPage();
        await popup.goto('chrome-extension://' + id + '/popup.html');
        await expect(popup.locator('#app-version')).toHaveText('v' + manifest.version);
        await expect(popup.locator('#toggle-download-video')).toBeChecked();
        await expect(popup.locator('#downloaded-count')).toHaveText('(1)');
        const cover = await popup.evaluate(() => chrome.runtime.sendMessage({
            action: 'fetchImageBlob', url: 'https://i0.hdslb.com/test.jpg'
        }));
        expect(cover).toEqual({ success: true, data: 'data:image/jpeg;base64,Y292ZXI=' });
        popup.once('dialog', dialog => dialog.accept());
        await popup.locator('#btn-clear-history').click();
        await expect(popup.locator('#downloaded-count')).toHaveText('');
        await popup.locator('#btn-update-history').click();
        await expect(popup.locator('#downloaded-count')).toHaveText('(1)');
        await popup.locator('label:has(#toggle-download-video)').click();
        await expect(page.locator('#bili-video-download-btn-ffmpeg')).toBeHidden();
        const saved = await worker.evaluate(() => chrome.storage.local.get('default_fav_folder_id'));
        expect(saved.default_fav_folder_id).toBe('1234');
    } finally {
        await context.close();
    }
});

test('跨标签页同步筛选条件，复用原卡片后的新视频清除旧效果', async () => {
    const { context } = await openExtension(dist);
    try {
        const first = await openHome(context);
        const second = await openHome(context);
        await second.locator('[data-control=filter-mode]').selectOption('dim');
        await second.locator('[data-control=duration-enable]').check();
        await second.locator('[data-control=duration-min]').fill('10');
        await expect(first.locator('[data-control=duration-min]')).toHaveValue('10');
        const card = first.locator('.bili-video-card');
        await expect(card).toHaveCSS('opacity', '0.2');
        await card.evaluate(element => {
            element.querySelector('a')!.href = '/video/BV2222222222/';
            element.querySelector('.duration')!.textContent = '00:10';
        });
        await expect(card).toHaveCSS('opacity', '1');
        await expect(second.locator('.bili-video-card')).toHaveCSS('opacity', '0.2');
    } finally {
        await context.close();
    }
});
