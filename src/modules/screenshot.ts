// 管理播放器截图和快捷键；上下文失效后停止新操作并丢弃旧截图回调。
import { Module } from '../types';
import { showToast } from '../utils/toast';
import { DOM_IDS } from '../constants';
import { ICONS } from '../constants/icons';
import { extensionContext } from '../services/extensionContext';


// 数字补零辅助函数
function pad(n: number): string { return n.toString().padStart(2, '0'); }

/**
 * 执行截图操作
 */
function capture(): void {
    if (!extensionContext.isActive()) return;
    const video = document.querySelector('video') as HTMLVideoElement | null;
    if (!video) {
        showToast('❌ 未找到视频');
        return;
    }

    // 设置 crossOrigin 属性以允许跨域截图（如果服务器支持）
    if (!video.getAttribute('crossOrigin')) video.setAttribute('crossOrigin', 'anonymous');

    try {
        // 创建画布并绘制当前视频帧
        const canvas = document.createElement('canvas');
        canvas.width = video.videoWidth;
        canvas.height = video.videoHeight;
        
        const ctx = canvas.getContext('2d');
        if (!ctx) return;
        ctx.drawImage(video, 0, 0);

        // 获取视频标题并清理非法文件名字符
        let title = document.title.replace('_哔哩哔哩_bilibili', '').trim();
        const titleEl = document.querySelector('.video-title') || document.querySelector('.tit');
        if (titleEl && titleEl instanceof HTMLElement) title = titleEl.innerText;
        title = title.replace(/[\\/:*?"<>|]/g, '').substring(0, 50);

        // 获取 BV 号
        let bvid = '';
        const match = location.href.match(/(BV[A-Za-z0-9]+)/);
        if (match) bvid = `[${match[1]}]`;

        // 获取当前播放时间
        const m = Math.floor(video.currentTime / 60);
        const s = Math.floor(video.currentTime % 60);
        // 拼接文件名
        const filename = `${title} ${bvid} [${pad(m)}-${pad(s)}].png`.replace(/\s+/g, ' ').trim();

        // 导出图片并下载
        canvas.toBlob(blob => {
            if (!extensionContext.isActive()) return;
            if (!blob) {
                showToast('❌ 截图空白(可能受DRM保护)');
                return;
            }
            const url = URL.createObjectURL(blob);
            const a = document.createElement('a');
            a.href = url;
            a.download = filename;
            a.click();
            // 释放 URL 对象
            setTimeout(() => URL.revokeObjectURL(url), 100);
            showToast(`📸 已保存: ${filename}`);
        }, 'image/png');
    } catch (e) {
        if (extensionContext.isInvalidationError(e)) return;
        console.error(e);
        showToast('❌ 截图失败(跨域限制)');
    }
}

// 绑定全局快捷键（只绑定一次）
let isKeyBound = false;
function bindKey() {
    if (isKeyBound || !extensionContext.isActive()) return;
    document.addEventListener('keydown', (e: KeyboardEvent) => {
        if (!extensionContext.isActive()) return;
        const target = e.target as HTMLElement;
        // 避免在输入框中触发
        if (['INPUT', 'TEXTAREA'].includes(target.tagName) || target.isContentEditable) return;
        
        if (e.key.toUpperCase() === HOTKEY.key && e.shiftKey === HOTKEY.shift) {
            e.preventDefault();
            capture();
        }
    }, { signal: extensionContext.signal });
    isKeyBound = true;
}

// 快捷键配置：Shift + S
const HOTKEY = { key: 'S', shift: true };

export const ScreenshotModule: Module = {
    init: (container?: HTMLElement) => {
        if (!container || !extensionContext.isActive()) return;
        bindKey(); // 确保快捷键生效

        if (document.getElementById(DOM_IDS.SCREENSHOT_BTN)) return;
        
        // 创建截图按钮
        const btn = document.createElement('div');
        btn.id = DOM_IDS.SCREENSHOT_BTN;
        btn.className = 'bpx-player-ctrl-btn bpx-player-ctrl-setting';
        btn.style.cssText = 'margin-right: 10px; cursor: pointer;';
        btn.innerHTML = ICONS.CAMERA;
        btn.title = `截图 (Shift+S)`;
        btn.addEventListener('click', capture, { signal: extensionContext.signal });
        
        container.insertBefore(btn, container.firstChild);
    }
};