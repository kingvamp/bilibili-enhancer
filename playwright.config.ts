// 端到端测试独立启动带扩展的 Chromium，不连接日常浏览器。
import { defineConfig } from 'playwright/test';

export default defineConfig({
    testDir: 'tests/e2e',
    preserveOutput: 'failures-only',
    workers: 1,
    reporter: 'list',
    timeout: 45_000,
    expect: { timeout: 10_000 }
});
