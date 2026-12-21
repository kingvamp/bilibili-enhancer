// 直接测试顶栏模块和收藏服务，模拟登录状态变化、接口失败及乱序返回。
import { afterEach, beforeAll, beforeEach, expect, test, vi } from 'vitest';
import { BILIBILI_API } from '../../src/constants';
import { refreshWatchLaterCount } from '../../src/modules/header';
import { extensionContext } from '../../src/services/extensionContext';
import { FavoriteService } from '../../src/services/favorite';

const badge = { textContent: '', hidden: true };
const page = Object.assign(new EventTarget(), {
    hidden: false,
    querySelector: () => badge,
    querySelectorAll: () => [badge]
});
const fetchMock = vi.fn<typeof fetch>();

beforeAll(() => {
    vi.stubGlobal('window', new EventTarget());
    vi.stubGlobal('document', page);
    extensionContext.start(new AbortController());
});

beforeEach(() => {
    vi.stubGlobal('document', page);
    vi.stubGlobal('window', new EventTarget());
    vi.stubGlobal('chrome', { runtime: { id: 'test' }, storage: { local: { get: async () => ({}) } } });
    vi.stubGlobal('fetch', fetchMock.mockReset());
});

afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
});

test('稍后再看显示非零总数，空值、未登录及异常时隐藏', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    for (const count of [1, 123, 0, -1, '5', null]) {
        fetchMock.mockResolvedValueOnce(Response.json({ code: 0, data: { count } }));
        await refreshWatchLaterCount();
        const expected = typeof count === 'number' && count > 0 ? String(count) : '';
        expect(badge).toEqual({ textContent: expected, hidden: !expected });
    }
    fetchMock.mockResolvedValueOnce(Response.json({ code: -101 }));
    await refreshWatchLaterCount();
    expect(badge.hidden).toBe(true);
    expect(warn).toHaveBeenCalledTimes(3);
    fetchMock.mockResolvedValueOnce(new Response('', { status: 502 }));
    await refreshWatchLaterCount();
    expect(warn).toHaveBeenCalledTimes(4);
});

test('顶栏最后发起的请求优先，隐藏标签页不请求', async () => {
    let resolve!: (response: Response) => void;
    fetchMock.mockReturnValueOnce(new Promise(done => { resolve = done; }));
    const old = refreshWatchLaterCount();
    fetchMock.mockResolvedValueOnce(Response.json({ code: 0, data: { count: 9 } }));
    await refreshWatchLaterCount();
    resolve(Response.json({ code: 0, data: { count: 3 } }));
    await old;
    expect(badge.textContent).toBe('9');
    page.hidden = true;
    await refreshWatchLaterCount();
    page.hidden = false;
    expect(fetchMock).toHaveBeenCalledTimes(2);
});

test('只统计当前账号的默认收藏夹，拒绝负数，未登录清零', async () => {
    const list = [{ title: '其他', media_count: 88 }];
    let loggedIn = true;
    fetchMock.mockImplementation(async url => {
        if (url === BILIBILI_API.NAV) return Response.json({ code: 0, data: { mid: 42, isLogin: loggedIn } });
        expect(String(url)).toContain('up_mid=42');
        return Response.json({ code: 0, data: { list } });
    });
    const service = FavoriteService.getInstance();
    expect(await service.getDefaultFolderCount()).toBe(0);
    list.push({ title: '默认收藏夹', media_count: 123 });
    expect(await service.getDefaultFolderCount()).toBe(123);
    list[1].media_count = -1;
    await expect(service.getDefaultFolderCount()).rejects.toThrow('数量无效');
    loggedIn = false;
    expect(await service.getDefaultFolderCount()).toBe(0);
});
