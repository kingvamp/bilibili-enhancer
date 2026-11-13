// 后台请求代理；关注列表与下载历史统一提交，界面通过存储变更读取结果。
import { syncFollowList } from './services/followList';
import { initializeFilterSettings } from './services/filterSettingsMigration';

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
function syncDownloadHistory(): Promise<string[]> {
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
        await chrome.storage.local.set({ download_history: history });
        return history;
    }).finally(() => {
        if (historySync === task) historySync = null;
    });
    historySync = task;
    return task;
}

/** 清空形成新的操作边界，之后显式发起的同步排在清空之后。 */
function clearDownloadHistory(): Promise<string[]> {
    historySync = null;
    return enqueueHistoryOperation(async () => {
        await chrome.storage.local.set({ download_history: [] });
        return [];
    });
}

chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
    // 旧设置只在后台迁移一次，防止多个新页面同时初始化覆盖用户选择。
    if (request.action === 'initializeFilterSettings') {
        initializeFilterSettings().then(() => sendResponse({ success: true })).catch(error => {
            console.error('[Background] 初始化筛选设置失败:', error);
            sendResponse({ success: false, error: String(error) });
        });
        return true;
    }

    // 视频信息、封面及充电识别共用详情请求，保留登录凭据和风控信号。
    if (request.action === 'fetchVideoInfo') {
        const url = `https://api.bilibili.com/x/web-interface/view?bvid=${request.bvid}`;
        fetch(url, {
            credentials: 'include',
            headers: { 'Referer': 'https://www.bilibili.com/' }
        }).then(async response => {
            if (response.status === 412) {
                return { success: false, error: '视频详情请求触发风控（HTTP 412）', riskControl: true };
            }
            const text = await response.text();
            let data: unknown;
            try {
                data = JSON.parse(text);
            } catch {
                return { success: false, error: '视频详情响应不是有效 JSON', riskControl: text.includes('<!DOCTYPE html>') };
            }
            if (!response.ok) {
                throw new Error(`视频详情请求失败：HTTP ${response.status}`);
            }
            return { success: true, data };
        }).then(sendResponse).catch(error => {
            console.error('[Background] 获取视频详情失败:', request.bvid, error);
            sendResponse({ success: false, error: String(error) });
        });
        return true;
    }

    // 关注列表由后台完成整轮同步，多个标签页共用同一账号的在途请求。
    if (request.action === 'fetchFollowList') {
        syncFollowList(request.vmid, request.force === true)
            .then(data => sendResponse({ success: true, data }))
            .catch(error => {
                console.error('[Background] 同步关注列表失败:', error);
                sendResponse({ success: false, error: String(error) });
            });
        return true; // 异步响应
    }
    // 图片下载失败明确返回错误，不将 HTTP 错误页面当作图片。
    if (request.action === 'fetchImageBlob') {
        fetch(request.url)
            .then(response => {
                if (!response.ok) throw new Error(`封面下载失败：HTTP ${response.status}`);
                return response.blob();
            })
            .then(blob => new Promise<string>((resolve, reject) => {
                // 将 Blob 转为 DataURL，交给内容脚本触发下载。
                const reader = new FileReader();
                reader.onload = () => {
                    if (typeof reader.result === 'string') resolve(reader.result);
                    else reject(new Error('封面图片转换结果无效'));
                };
                reader.onerror = () => reject(reader.error || new Error('封面图片读取失败'));
                reader.onabort = () => reject(new Error('封面图片读取已取消'));
                reader.readAsDataURL(blob);
            }))
            .then(data => sendResponse({ success: true, data }))
            .catch(error => {
                console.error('[Background] 下载封面失败:', error);
                sendResponse({ success: false, error: String(error) });
            });
        return true;
    }

    // 同步与清空统一由后台提交，所有页面通过 storage.onChanged 接收一次状态更新。
    if (request.action === 'fetchDownloadHistory' || request.action === 'clearDownloadHistory') {
        const operation = request.action === 'fetchDownloadHistory' ? syncDownloadHistory() : clearDownloadHistory();
        operation.then(data => sendResponse({ success: true, data })).catch(error => {
            console.warn('[Background] 下载历史操作失败:', request.action, error);
            sendResponse({ success: false, error: String(error) });
        });
        return true;
    }

    // 2. 新增：获取视频互动状态 (点赞/收藏)
    if (request.action === 'fetchVideoRelation') {
        const url = `https://api.bilibili.com/x/web-interface/archive/relation?bvid=${request.bvid}`;
        fetch(url, { 
            credentials: 'include',
            headers: {
                'Referer': 'https://www.bilibili.com/',
                'Origin': 'https://www.bilibili.com'
            }
        })
            .then(res => res.json())
            .then(data => sendResponse({ success: true, data: data }))
            .catch(err => sendResponse({ success: false, error: err.toString() }));
        return true;
    }

    // 2. 新增：获取个人空间动态 (抓取动态视频)
    if (request.action === 'fetchSpaceDynamics') {

        const { mid, offset } = request;
        const url = `https://api.bilibili.com/x/polymer/web-dynamic/v1/feed/space?host_mid=${mid}${offset ? `&offset=${offset}` : ''}`;
        
        fetch(url, { credentials: 'include' })
            .then(res => res.json())
            .then(data => {

                sendResponse({ success: true, data: data });
            })
            .catch(err => {
                console.error('[Background] fetchSpaceDynamics error:', err);
                sendResponse({ success: false, error: err.toString() });
            });
        
        return true;
    }

    // === 新增：一键收藏相关已被转移至 content.ts 直接处理 ===
    // (因为 Service Worker 的 Origin 和 Referer 无法彻底欺骗 B 站的 WAF)
    
});