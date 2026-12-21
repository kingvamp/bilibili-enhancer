// 验证内容脚本到真实后台分发的契约、请求合并、缓存和失效行为。
import { afterEach, beforeAll, beforeEach, expect, expectTypeOf, test, vi } from 'vitest';
import { respondToMessage } from '../../src/services/backgroundMessages';
import { DynamicVideoService } from '../../src/services/DynamicVideoService';
import { VideoDataCenter } from '../../src/services/DataCenter';
import { extensionContext, sendExtensionMessage } from '../../src/services/extensionContext';
import type { BackgroundRequest, BackgroundResponse } from '../../src/types/messages';

const runtime = {
    id: 'test',
    sendMessage: vi.fn((request: BackgroundRequest, callback: (result: unknown) => void) => {
        void respondToMessage(request).then(callback);
    })
};
beforeAll(() => {
    vi.stubGlobal('window', new EventTarget());
    vi.stubGlobal('document', Object.assign(new EventTarget(), { hidden: true }));
    extensionContext.start(new AbortController());
});

beforeEach(() => {
    vi.stubGlobal('chrome', { runtime });
    vi.stubGlobal('window', Object.assign(new EventTarget(), { setTimeout, clearTimeout }));
    vi.stubGlobal('document', Object.assign(new EventTarget(), { hidden: true }));
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    vi.spyOn(console, 'error').mockImplementation(() => {});
    runtime.sendMessage.mockClear();
});

afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
});

test('消息名决定入参和返回值，非法请求不会访问网络或存储', async () => {
    const network = vi.fn();
    vi.stubGlobal('fetch', network);
    expectTypeOf(sendExtensionMessage<'fetchVideoInfo'>).returns.toEqualTypeOf<Promise<BackgroundResponse<'fetchVideoInfo'>>>();
    if (false) {
        // @ts-expect-error 查询详情必须传入 BV 号
        void sendExtensionMessage({ action: 'fetchVideoInfo' });
        // @ts-expect-error 空间动态的 mid 必须是数字
        void sendExtensionMessage({ action: 'fetchSpaceDynamics', mid: '42', offset: '' });
        // @ts-expect-error 历史记录不能被推断成封面图片
        const wrong: Promise<BackgroundResponse<'fetchImageBlob'>> = sendExtensionMessage({ action: 'fetchDownloadHistory' });
    }
    for (const request of [null, { action: 'unknown' }, { action: 'fetchVideoInfo', bvid: 'BV' },
        { action: 'fetchImageBlob', url: 'https://hdslb.com.example.org/a' },
        { action: 'fetchSpaceDynamics', mid: -1, offset: '' }]) {
        expect(await respondToMessage(request)).toMatchObject({ success: false });
    }
    expect(network).not.toHaveBeenCalled();
});

test('视频详情合并在途请求，风控期间只读已有缓存', async () => {
    const network = vi.fn()
        .mockResolvedValueOnce(Response.json({ code: 0, data: { videos: 2, dimension: { width: 1920, height: 1080 } } }))
        .mockResolvedValueOnce(new Response('', { status: 412 }));
    vi.stubGlobal('fetch', network);
    const bvid = 'BV1111111111';
    const results = await Promise.all([VideoDataCenter.getVideoInfo(bvid), VideoDataCenter.getVideoInfo(bvid)]);
    expect(results[0]).toEqual(results[1]);
    expect(results[0]).toMatchObject({ pageCount: 2, resolution: { text: '1080P' } });
    expect(await VideoDataCenter.getVideoInfo('BV2222222222')).toBeNull();
    expect(VideoDataCenter.isInfoCoolingDown()).toBe(true);
    expect(await VideoDataCenter.getVideoInfo('BV3333333333')).toBeNull();
    expect(await VideoDataCenter.getVideoInfo(bvid)).toBe(results[0]);
    expect(network).toHaveBeenCalledTimes(2);
});

test('不完整的互动响应保持未知，重新查询时保留较晚的本地收藏', async () => {
    const network = vi.fn()
        .mockResolvedValueOnce(Response.json({ code: 0, data: { like: 1 } }))
        .mockResolvedValueOnce(Response.json({ code: 0, data: { like: true, favorite: 0 } }));
    vi.stubGlobal('fetch', network);
    const bvid = 'BV4444444444';
    expect(await VideoDataCenter.getVideoRelation(bvid)).toBeNull();
    const pending = VideoDataCenter.getVideoRelation(bvid);
    VideoDataCenter.setRelation(bvid, { fav: true });
    expect(await pending).toEqual({ fav: true, like: true });
    expect(network).toHaveBeenCalledTimes(2);
});

test('动态分页正确传递游标，拒绝缺失的下一页位置', async () => {
    const network = vi.fn()
        .mockResolvedValueOnce(Response.json({ code: 0, data: { items: [], has_more: true, offset: 'a+b&c' } }))
        .mockResolvedValueOnce(Response.json({ code: 0, data: { items: [], has_more: false, offset: 'end' } }))
        .mockResolvedValueOnce(Response.json({ code: 0, data: { items: [], has_more: true } }));
    vi.stubGlobal('fetch', network);
    expect(await DynamicVideoService.fetchBatch(42, null)).toEqual({ videos: [], hasMore: false, offset: 'end' });
    expect(new URL(network.mock.calls[1][0]).searchParams.get('offset')).toBe('a+b&c');
    await expect(DynamicVideoService.fetchBatch(42, null)).rejects.toThrow('分页位置无效');
});

test('关注列表只读取当前账号的有效缓存', async () => {
    const snapshot = { uid: '42', updatedAt: Date.now(), list: [1, 2] };
    const get = vi.fn(async () => ({ 'follow_list_cache:42': snapshot }));
    vi.stubGlobal('chrome', { runtime, storage: { local: { get } } });
    const result = await sendExtensionMessage({ action: 'fetchFollowList', vmid: '42', force: false });
    expect(result).toEqual({ success: true, data: snapshot });
    expect(get).toHaveBeenCalledExactlyOnceWith('follow_list_cache:42');
});

test('同步抛错和空响应不停止页面，失效取消待处理请求并只清理一次', async () => {
    vi.resetModules();
    const { extensionContext, sendExtensionMessage } = await import('../../src/services/extensionContext');
    const controller = new AbortController();
    extensionContext.start(controller);
    runtime.sendMessage.mockImplementationOnce(() => { throw new Error('通信失败'); });
    await expect(sendExtensionMessage({ action: 'fetchDownloadHistory' })).rejects.toThrow('通信失败');
    runtime.sendMessage.mockImplementationOnce((_request, callback) => callback(undefined));
    await expect(sendExtensionMessage({ action: 'fetchDownloadHistory' })).rejects.toThrow('未返回响应');
    expect(extensionContext.isActive()).toBe(true);
    const cleanup = vi.fn();
    extensionContext.onInvalidated(cleanup);
    let complete!: (result: unknown) => void;
    runtime.sendMessage.mockImplementationOnce((_request, callback) => { complete = callback; });
    const pending = sendExtensionMessage({ action: 'fetchDownloadHistory' });
    controller.abort();
    complete({ success: true, data: ['late'] });
    await expect(pending).rejects.toThrow('Extension context invalidated');
    await expect(sendExtensionMessage({ action: 'fetchDownloadHistory' })).rejects.toThrow('Extension context invalidated');
    expect(cleanup).toHaveBeenCalledTimes(1);
});
