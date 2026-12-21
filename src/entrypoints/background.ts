// MV3 后台入口。同步注册消息监听，在 Chrome 102 上通过返回 true 保持异步响应通道。
import { defineBackground } from 'wxt/utils/define-background';
import { respondToMessage } from '../services/backgroundMessages';
import { startDevReload } from '../services/devReload';

declare const __DEV_BUILD_ID__: string;

export default defineBackground(() => {
    chrome.runtime.onMessage.addListener((request: unknown, _sender, sendResponse) => {
        void respondToMessage(request).then(sendResponse);
        return true;
    });
    if (__DEV_BUILD_ID__) startDevReload(__DEV_BUILD_ID__);
});
