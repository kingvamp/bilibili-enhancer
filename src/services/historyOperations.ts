// 后台串行提交下载历史，避免并发同步、清空跨越各自操作边界。
import { STORAGE_KEYS } from '../constants';
import type { LocalData } from '../types/storage';

let historyOperations: Promise<void> = Promise.resolve();
let historySync: Promise<string[]> | null = null;

/** 串行提交下载历史，保证先发出的同步不能在清空完成后写回。 */
function enqueueHistoryOperation(operation: () => Promise<string[]>): Promise<string[]> {
    const task = historyOperations.then(operation);
    // 错误由当前请求的响应报告；后续操作仍应继续执行。
    historyOperations = task.then(() => undefined, () => undefined);
    return task;
}

/** 同一轮同步共用一次请求；存储写入完成后才报告成功。 */
export function syncDownloadHistory(): Promise<string[]> {
    if (historySync) return historySync;
    const task = enqueueHistoryOperation(async () => {
        const response = await fetch('http://127.0.0.1:16889/history');
        if (!response.ok) throw new Error(`下载历史请求失败：HTTP ${response.status}`);
        const result = await response.json();
        if (!result.success || !Array.isArray(result.data) ||
            !result.data.every((bvid: unknown) => typeof bvid === 'string')) {
            throw new Error('下载历史响应格式无效');
        }
        const history: string[] = result.data;
        await chrome.storage.local.set({ [STORAGE_KEYS.DOWNLOAD_HISTORY]: history } satisfies Partial<LocalData>);
        return history;
    }).finally(() => {
        if (historySync === task) historySync = null;
    });
    historySync = task;
    return task;
}

/** 清空形成新的操作边界，之后显式发起的同步排在清空之后。 */
export function clearDownloadHistory(): Promise<string[]> {
    historySync = null;
    return enqueueHistoryOperation(async () => {
        await chrome.storage.local.set({ [STORAGE_KEYS.DOWNLOAD_HISTORY]: [] } satisfies Partial<LocalData>);
        return [];
    });
}
