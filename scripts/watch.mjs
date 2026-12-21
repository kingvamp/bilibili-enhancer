// 每轮使用新的 WXT 进程读取配置和入口。文件变更只排队一轮，禁止并行写入 dist。
import { fork } from 'node:child_process';
import { resolve } from 'node:path';
import { watch } from 'chokidar';

let dirty = false;
let running = false;
// 与 tsconfig.json 检查范围一致，修复测试或配置中的类型错误也必须重新构建。
const watcher = watch(['src', 'tests', 'public', 'package.json', 'tsconfig.json', 'wxt.config.ts', 'playwright.config.ts'], {
    cwd: resolve(import.meta.dirname, '..'),
    ignoreInitial: true
});
watcher.on('error', error => { throw error; });
watcher.once('ready', () => {
    watcher.on('all', requestBuild);
    requestBuild();
});

function requestBuild() {
    if (running) {
        dirty = true;
        return;
    }
    running = true;
    dirty = false;
    const child = fork(new URL('./build.mjs', import.meta.url), ['--watch-build']);
    child.once('message', () => child.send(!dirty));
    child.once('exit', code => {
        running = false;
        if (code !== 0) console.error('[B站增强] 构建失败，等待修正');
        if (dirty) requestBuild();
    });
}
