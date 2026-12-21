// 内容脚本的统一生命周期：失效后取消旧任务、拒绝后台通信，并在页面提示一次刷新。
import type { Action, BackgroundRequest, BackgroundResponse } from '../types/messages';
import type { SyncSettings } from '../types/storage';
import { showToast } from '../utils/toast';

const INVALIDATED_MESSAGE = 'Extension context invalidated.';
const REFRESH_NOTICE = 'B站增强已失效，请刷新页面后继续使用。';
const NOTICE_DURATION_MS = 8000;

/** 区分不可恢复的上下文失效与普通网络、接口错误。 */
export class ExtensionContextInvalidatedError extends Error {
    constructor() {
        super(INVALIDATED_MESSAGE);
        this.name = 'ExtensionContextInvalidatedError';
    }
}

class ExtensionContext {
    private controller?: AbortController;
    private cleanups = new Set<() => void>();

    /** 内容脚本直接使用 WXT 的取消信号；设置页由自己的入口传入控制器。 */
    public start(controller: AbortController): void {
        if (this.controller) throw new Error('扩展上下文重复初始化');
        this.controller = controller;
        if (controller.signal.aborted) return this.cleanup();
        controller.signal.addEventListener('abort', () => this.cleanup(), { once: true });
        // 页面重新激活时也检查一次，静止的后台标签页无需额外轮询。
        window.addEventListener('focus', () => this.isActive(), { signal: this.signal });
        document.addEventListener('visibilitychange', () => {
            if (!document.hidden) this.isActive();
        }, { signal: this.signal });
    }

    /** DOM 监听和直接 fetch 共用同一个不可恢复的取消信号。 */
    public get signal(): AbortSignal {
        if (!this.controller) throw new Error('尚未初始化扩展上下文');
        return this.controller.signal;
    }

    /** 任务入口及异步返回处确认上下文仍有效，首次失效执行统一清理。 */
    public isActive(): boolean {
        if (this.signal.aborted) return false;
        if (chrome.runtime?.id) return true;
        this.invalidate();
        return false;
    }

    /** 需要中断异步调用链时抛出统一错误，交由调用方识别取消。 */
    public assertActive(): void {
        if (!this.isActive()) throw new ExtensionContextInvalidatedError();
    }

    /** 注册观察器、计时器和队列的同步清理；失效后注册也立即执行。 */
    public onInvalidated(cleanup: () => void): () => void {
        if (this.controller?.signal.aborted) {
            cleanup();
            return () => {};
        }
        this.cleanups.add(cleanup);
        return () => { this.cleanups.delete(cleanup); };
    }

    /** 只识别明确的失效错误或已经失效的上下文，普通通信失败保持原处理。 */
    public isInvalidationError(error: unknown): boolean {
        if (error instanceof ExtensionContextInvalidatedError ||
            (typeof error === 'object' && error !== null && 'message' in error &&
                error.message === INVALIDATED_MESSAGE)) {
            this.invalidate();
            return true;
        }
        return !this.isActive();
    }

    /** 先永久标记取消，再释放各模块任务，避免清理过程中重新排队。 */
    private invalidate(): void {
        if (this.signal.aborted) return;
        this.controller!.abort(new ExtensionContextInvalidatedError());
    }

    private cleanup(): void {
        for (const cleanup of this.cleanups) {
            try {
                cleanup();
            } catch (error) {
                console.error('[Bilibili Enhancer] 停止旧任务失败:', error);
            }
        }
        this.cleanups.clear();
        this.notifyRefresh();
    }

    /** 后台页等到可见时才提示，避免用户切回前提示已消失。 */
    private notifyRefresh(): void {
        const notify = () => {
            if (document.hidden || !document.body) return;
            document.removeEventListener('visibilitychange', notify);
            document.removeEventListener('DOMContentLoaded', notify);
            showToast(REFRESH_NOTICE, NOTICE_DURATION_MS);
        };
        document.addEventListener('visibilitychange', notify);
        document.addEventListener('DOMContentLoaded', notify);
        notify();
    }
}

export const extensionContext = new ExtensionContext();

/** 页面设置写入也处理异步失败，避免失效时留下未处理的 Promise 拒绝。 */
export async function saveExtensionSettings(items: Partial<SyncSettings>): Promise<void> {
    try {
        extensionContext.assertActive();
        await chrome.storage.sync.set(items);
    } catch (error) {
        if (!extensionContext.isInvalidationError(error)) {
            console.error('[Bilibili Enhancer] 保存设置失败:', error);
        }
    }
}

/** 统一消息边界：覆盖同步抛错、回调错误和等待响应期间的上下文失效。 */
export function sendExtensionMessage<A extends Action>(
    request: BackgroundRequest<A> & { action: A }
): Promise<BackgroundResponse<A>> {
    type T = BackgroundResponse<A>;
    return new Promise((resolve, reject) => {
        extensionContext.assertActive();
        let settled = false;
        let unsubscribe = () => {};
        const finish = (error: unknown, response?: T) => {
            if (settled) return;
            settled = true;
            unsubscribe();
            if (error !== undefined) reject(error);
            else resolve(response!);
        };
        const fail = (error: unknown) => finish(extensionContext.isInvalidationError(error)
            ? new ExtensionContextInvalidatedError() : error);
        unsubscribe = extensionContext.onInvalidated(() => finish(new ExtensionContextInvalidatedError()));
        try {
            chrome.runtime.sendMessage(request, (response: T | undefined) => {
                try {
                    // 即使任务已取消仍读取 lastError，避免浏览器额外输出未处理的回调错误。
                    const error = chrome.runtime.lastError;
                    if (error) throw new Error(error.message || '扩展后台通信失败');
                    extensionContext.assertActive();
                    if (response === undefined) throw new Error('扩展后台未返回响应');
                    finish(undefined, response);
                } catch (error) {
                    fail(error);
                }
            });
        } catch (error) {
            fail(error);
        }
    });
}
