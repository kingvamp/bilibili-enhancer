// 用模拟的 B 站与 Chrome 接口检查收藏数量、构建标记和刷新范围。
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const ts = require('typescript');

test('读取当前用户默认收藏夹数量，不使用其他收藏夹的数量', async () => {
    const source = fs.readFileSync('src/services/favorite.ts', 'utf8');
    const code = ts.transpile(source, { target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.CommonJS });
    const exports = {};
    let list = [{title: '其他', media_count: 88}];
    const context = {assertActive() {}, onInvalidated() {}, isActive: () => false};
    vm.runInNewContext(code, {
        exports, require: () => ({extensionContext: context, BILIBILI_API: {NAV:'nav', FAVORITE_FOLDERS:'folders'}}),
        fetch: async url => ({ok:true, json: async () => ({
            code:0, data:url === 'nav' ? {mid:42, isLogin:true} : {list}
        })})
    });
    const service = exports.FavoriteService.getInstance();
    assert.equal(await service.getDefaultFolderCount(), 0);
    list.push({title:'默认收藏夹', media_count:123});
    assert.equal(await service.getDefaultFolderCount(), 123);
    list[1].media_count = -1;
    await assert.rejects(service.getDefaultFolderCount(), /数量无效/);
});

test('开发版只重载新构建一次，并在更新后刷新 B 站标签页', async () => {
    let check, installed, build = 'a', reloads = 0;
    const refreshed = [];
    const chrome = {
        runtime: {getURL: x => x, reload: () => reloads++, onInstalled: {addListener: fn => installed = fn}},
        tabs: {
            query: async ({url}) => {assert.equal(url, '*://*.bilibili.com/*'); return [{id:4},{id:5}];},
            reload: async id => refreshed.push(id)
        }
    };
    vm.runInNewContext(fs.readFileSync('devReload.js','utf8'), {
        chrome, DEV_BUILD_ID:'a', setInterval: (fn,ms) => {if (ms === 2000) check = fn;},
        fetch: async () => ({ok:true, json: async () => ({build})})
    });
    await check();
    assert.equal(reloads, 0);
    build = 'b';
    await check();
    await check();
    assert.equal(reloads, 1);
    await installed({reason:'install'});
    assert.deepEqual(refreshed, []);
    await installed({reason:'update'});
    assert.deepEqual(refreshed, [4,5]);
});
