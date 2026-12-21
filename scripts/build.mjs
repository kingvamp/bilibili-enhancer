// 生产与监听共用同一构建流程。WXT 会清空输出目录，只允许它操作本轮独立的暂存目录。
import { spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { existsSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { build, zip } from 'wxt';

process.chdir(resolve(import.meta.dirname, '..'));
const id = randomUUID();
const stage = resolve('.output', id);
const target = resolve('dist');
const previous = resolve('.output', 'previous-' + id);
const watchBuild = process.argv.includes('--watch-build');
const archive = process.argv.includes('--zip');
if (watchBuild && archive) throw new Error('开发监听不能生成发布包');

// Vite 不执行完整类型检查。先检查所有入口、共享协议及测试，再构建同一版本的资源。
const require = createRequire(import.meta.url);
const check = spawnSync(process.execPath, [require.resolve('typescript/bin/tsc'), '--noEmit'], { stdio: 'inherit' });
if (check.error) throw check.error;
if (check.status !== 0) process.exit(check.status ?? 1);
process.env.BE_WATCH_BUILD = watchBuild ? id : '';
try {
    // WXT 的 zip 已包含完整构建，压缩包和 dist 始终取自同一次输出。
    const bundle = archive ? zip : build;
    await bundle({ outDir: '.output', outDirTemplate: id });
    if (watchBuild) writeFileSync(resolve(stage, 'dev-build.json'), JSON.stringify({ build: id }));
    // 监听期间如有新输入，交给下一轮构建。过时产物绝不触发重载。
    if (watchBuild) {
        const publish = await new Promise(resolve => {
            process.once('message', resolve);
            process.once('disconnect', () => resolve(false));
            process.send({ ready: true });
        });
        // 与监听进程只通信一次，主动关闭通道，避免 disconnect 监听阻止子进程退出。
        if (process.connected) process.disconnect();
        if (publish) publishBuild();
    } else {
        publishBuild();
    }
} finally {
    if (existsSync(stage)) rmSync(stage, { recursive: true });
}

/** 在同一卷上切换完整目录，切换失败立即恢复上一版。 */
function publishBuild() {
    if (existsSync(target)) renameSync(target, previous);
    try {
        renameSync(stage, target);
    } catch (error) {
        if (existsSync(previous)) renameSync(previous, target);
        throw error;
    }
    console.log('[B站增强] 已发布 dist');
    if (existsSync(previous)) {
        try {
            rmSync(previous, { recursive: true });
        } catch (error) {
            console.warn('[B站增强] 已切换到新版，旧构建目录清理失败', previous, error);
        }
    }
}
