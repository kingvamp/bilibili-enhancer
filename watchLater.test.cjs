// 用模拟响应验证内容脚本的角标更新，不访问实际账号。
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const ts = require('typescript');

test('稍后再看角标显示总数，隐藏空值和错误，忽略过期响应', async () => {
    const source = fs.readFileSync('src/content.ts', 'utf8');
    const code = source.slice(source.indexOf('let watchLaterRequest'), source.indexOf('function ensureWatchLaterEntry'));
    const badge = {};
    const document = { querySelector: () => badge, querySelectorAll: () => [badge] };
    let result;
    const fetch = async () => ({ ok: true, json: () => result });
    const warnings = [];
    const refresh = Function('document', 'fetch', 'extensionContext', 'BILIBILI_API', 'console',
        ts.transpile(code, {target: ts.ScriptTarget.ES2020}) + ';return refreshWatchLaterCount'
    )(document, fetch, { isActive: () => true }, {}, { warn: e => warnings.push(e) });
    for (const count of [1, 123, 0, -1, '5', null]) {
        result = {code: 0, data: {count}};
        await refresh();
        const expected = [1, 123].includes(count) ? String(count) : '';
        assert.equal(badge.textContent, expected);
        assert.equal(badge.hidden, !expected);
    }
    result = {code: -101};
    await refresh();
    assert.equal(badge.hidden, true);
    assert.equal(warnings.length, 3);
    let resolve;
    result = new Promise(done => { resolve = done; });
    const old = refresh();
    await Promise.resolve();
    result = {code: 0, data: {count: 9}};
    await refresh();
    resolve({code: 0, data: {count: 3}});
    await old;
    assert.equal(badge.textContent, '9');
});
