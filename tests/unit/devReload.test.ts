// 用受控时钟测试开发重载，无需访问用户标签页。
import { afterEach, expect, test, vi } from 'vitest';
import { startDevReload } from '../../src/services/devReload';

afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
});

test('同一构建不重载，读取失败可重试，新构建仅重载一次且不访问标签页', async () => {
    vi.useFakeTimers();
    const reload = vi.fn();
    const tabs = vi.fn();
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    vi.stubGlobal('chrome', { runtime: { getURL: (path: string) => path, reload, getPlatformInfo: vi.fn() }, get tabs() { return tabs(); } });
    const fetchMock = vi.fn()
        .mockResolvedValueOnce(Response.json({ build: 'a' }))
        .mockResolvedValueOnce(new Response('', { status: 404 }))
        .mockResolvedValueOnce(Response.json({ build: 'b' }));
    vi.stubGlobal('fetch', fetchMock);
    startDevReload('a');
    await vi.advanceTimersByTimeAsync(4000);
    expect(reload).not.toHaveBeenCalled();
    expect(warn).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(20000);
    expect(reload).toHaveBeenCalledTimes(1);
    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(tabs).not.toHaveBeenCalled();
});
