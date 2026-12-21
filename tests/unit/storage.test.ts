// 后台并发操作与旧数据迁移必须保持提交顺序和已保存配置。
import { afterEach, expect, test, vi } from 'vitest';
import { initializeFilterSettings } from '../../src/services/filterSettingsMigration';
import { clearDownloadHistory, syncDownloadHistory } from '../../src/services/historyOperations';

afterEach(() => { vi.unstubAllGlobals(); });

test('历史同步合并，清空分隔前后两次同步，异常响应不覆盖上一次提交', async () => {
    const set = vi.fn(async (_data: unknown) => {});
    vi.stubGlobal('chrome', { storage: { local: { set } } });
    const network = vi.fn()
        .mockResolvedValueOnce(Response.json({ success: true, data: ['first'] }))
        .mockResolvedValueOnce(Response.json({ success: true, data: ['second'] }))
        .mockResolvedValueOnce(Response.json({ success: true, data: [42] }));
    vi.stubGlobal('fetch', network);
    const first = syncDownloadHistory();
    expect(syncDownloadHistory()).toBe(first);
    const clear = clearDownloadHistory();
    const second = syncDownloadHistory();
    await expect(Promise.all([first, clear, second])).resolves.toEqual([['first'], [], ['second']]);
    await expect(syncDownloadHistory()).rejects.toThrow('格式无效');
    expect(set.mock.calls.map(([data]) => data)).toEqual([
        { download_history: ['first'] }, { download_history: [] }, { download_history: ['second'] }
    ]);
    expect(network).toHaveBeenCalledTimes(3);
});

test('迁移失败不删除旧设置，重试保留已有处理方式并合并并发初始化', async () => {
    const sync = {
        get: vi.fn(async () => ({ hide_charging_videos: 'off', video_filter_mode: 'mask' })),
        set: vi.fn().mockRejectedValueOnce(new Error('写入失败')).mockResolvedValueOnce(undefined),
        remove: vi.fn()
    };
    vi.stubGlobal('chrome', { storage: { sync } });
    await expect(initializeFilterSettings()).rejects.toThrow('写入失败');
    expect(sync.remove).not.toHaveBeenCalled();
    await Promise.all([initializeFilterSettings(), initializeFilterSettings()]);
    expect(sync.get).toHaveBeenCalledTimes(2);
    expect(sync.set).toHaveBeenLastCalledWith({ enable_charging_filter: false });
    expect(sync.remove).toHaveBeenCalledExactlyOnceWith(['hide_charging_videos']);
});
