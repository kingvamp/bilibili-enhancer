/**
 * 下载历史服务
 * 负责与本地下载器服务同步历史记录，并提供查询接口
 */

export class DownloadHistoryService {
    private static instance: DownloadHistoryService;
    private history: Set<string> = new Set();
    public loadState: 'loading' | 'ready' | 'error' = 'loading';
    private listeners: Set<(history: Set<string>) => void> = new Set();
    private refreshRequest: Promise<void> | null = null;

    private constructor() {
        // 同步其他页面、下载完成和清空历史的存储变更。
        chrome.storage.onChanged.addListener((changes, area) => {
            if (area !== 'local' || !changes.download_history) return;
            this.history = new Set(changes.download_history.newValue as string[] | undefined);
            this.loadState = 'ready';
            this.notify();
        });
        this.loadFromCache();
    }

    public static getInstance(): DownloadHistoryService {
        if (!DownloadHistoryService.instance) {
            DownloadHistoryService.instance = new DownloadHistoryService();
        }
        return DownloadHistoryService.instance;
    }

    private loadFromCache() {
        chrome.storage.local.get(['download_history'], (cache) => {
            const error = chrome.runtime.lastError;
            // 后到达的读取不能覆盖已经收到的历史变更。
            if (this.loadState !== 'loading') return;
            if (error) {
                this.loadState = 'error';
                console.warn('[DownloadHistoryService] 读取下载历史失败:', error.message);
            } else {
                this.history = new Set(Array.isArray(cache.download_history) ? cache.download_history : []);
                this.loadState = 'ready';
            }
            this.notify();
        });
    }

    /** 合并本页同时发起的同步；已提交的历史统一由存储变更通知。 */
    public refresh(): Promise<void> {
        if (this.refreshRequest) return this.refreshRequest;
        this.refreshRequest = this.requestRefresh().finally(() => {
            this.refreshRequest = null;
        });
        return this.refreshRequest;
    }

    /** 写入相同历史不一定触发存储事件；仅在读取失败后重读本地已提交的数据。 */
    public retryCacheRead(): void {
        if (this.loadState !== 'error') return;
        this.loadState = 'loading';
        this.loadFromCache();
    }

    /** 后台确认同步后结束请求，必要时重读此前读取失败的本地记录。 */
    private async requestRefresh(): Promise<void> {
        try {
            const response = await chrome.runtime.sendMessage({ action: 'fetchDownloadHistory' });
            if (!response?.success) throw new Error(response?.error || '后台未确认下载历史同步成功');
            this.retryCacheRead();
        } catch (error) {
            console.warn('[DownloadHistoryService] 同步下载历史失败，保留现有记录:', error);
        }
    }

    public has(bvid: string): boolean {
        return this.history.has(bvid);
    }

    public subscribe(callback: (history: Set<string>) => void) {
        this.listeners.add(callback);
        return () => this.listeners.delete(callback);
    }

    private notify() {
        this.listeners.forEach(cb => cb(this.history));
    }
}
