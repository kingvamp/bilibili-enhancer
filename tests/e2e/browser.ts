// 使用真实 MV3 扩展运行模拟站点；全部网络数据来自测试，不借用用户登录状态。
import { chromium, expect, type BrowserContext, type Page, type Worker } from 'playwright/test';

export const home = 'https://www.bilibili.com/';
const header = `<div class="right-entry__main">
    <div class="right-entry__item" data-v-fixture><a class="right-entry__item-trigger" href="//t.bilibili.com/">动态</a></div>
    <div class="right-entry__item"><a data-header-fav-entry><div class="trigger-icon-wrap">收藏</div></a></div>
</div>`;
const markup = `<!doctype html><meta charset="utf-8"><title>回归测试</title>
<div id="app" data-server-rendered="true">${header}
    <div class="bili-feed4-layout"><section class="feed2">
        <article class="bili-video-card"><a href="/video/BV1111111111/"><div class="cover">测试封面</div></a>
        <span class="duration">00:05</span></article>
    </section></div>
    <div class="video-toolbar-left"></div>
</div>`;

export async function openExtension(directory: string) {
    const context = await chromium.launchPersistentContext('', {
        channel: 'chromium',
        headless: true,
        args: ['--disable-extensions-except=' + directory, '--load-extension=' + directory]
    });
    try {
        const worker = context.serviceWorkers()[0] ?? await context.waitForEvent('serviceworker');
        const id = new URL(worker.url()).host;
        await mockWorker(worker);
        await context.route('**/*', async route => {
            const url = new URL(route.request().url());
            if (url.protocol === 'chrome-extension:') return route.continue();
            if (url.hostname === 'www.bilibili.com' && route.request().isNavigationRequest()) {
                return route.fulfill({ contentType: 'text/html', body: markup });
            }
            const replies: Record<string, unknown> = {
                '/x/v2/history/toview': { count: 123 },
                '/x/web-interface/nav': { isLogin: true, mid: 42 },
                '/x/v3/fav/folder/created/list-all': { list: [{ title: '默认收藏夹', media_count: 456 }] }
            };
            if (url.hostname !== 'api.bilibili.com' || !(url.pathname in replies)) return route.abort();
            return route.fulfill({
                json: { code: 0, data: replies[url.pathname] },
                headers: { 'access-control-allow-origin': new URL(home).origin, 'access-control-allow-credentials': 'true' }
            });
        });
        return { context, worker, id };
    } catch (error) {
        await context.close();
        throw error;
    }
}

export async function openHome(context: BrowserContext): Promise<Page> {
    const page = await context.newPage();
    await page.goto(home);
    await expect(page.locator('.be-watch-later')).toHaveCount(0);
    await page.locator('#app').evaluate(app => app.removeAttribute('data-server-rendered'));
    await expect(page.locator('.be-watch-later-count')).toHaveText('123');
    await expect(page.locator('.be-favorite-count')).toHaveText('456');
    await expect(page.locator('[data-control=filter-mode]')).toBeEnabled();
    return page;
}

async function mockWorker(worker: Worker) {
    // 保留扩展自身的资源读取，拦截后台发往下载器和站点的请求。
    await worker.evaluate(() => {
        const originalFetch = globalThis.fetch;
        globalThis.fetch = async (input, init) => {
            const url = String(input);
            if (url.startsWith('chrome-extension://')) return originalFetch(input, init);
            if (url === 'http://127.0.0.1:16889/history') return Response.json({ success: true, data: ['BV1111111111'] });
            if (url === 'https://i0.hdslb.com/test.jpg') return new Response('cover', { headers: { 'Content-Type': 'image/jpeg' } });
            if (url.includes('/x/web-interface/view?')) return Response.json({ code: 0, data: { videos: 2 } });
            if (url.includes('/archive/relation?')) return Response.json({ code: 0, data: { like: 0, favorite: 0 } });
            throw new Error('意外的后台请求 ' + url);
        };
    });
}
