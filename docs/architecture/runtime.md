# 入口与内容脚本生命周期

[架构总览](../../ARCHITECTURE.md) · [数据服务与后台消息](data.md) · [卡片扫描与筛选](filters.md)

## 扩展入口和构建

- [WXT 入口](https://wxt.dev/guide/essentials/entrypoints)统一管理 `src/entrypoints/content.ts`、`background.ts` 和 `popup/index.html`。`wxt.config.ts` 维护站点权限、图标和最低版本，版本号来自 `package.json`，图标来自 `public/icons`。内容脚本直接引入四份样式，由清单在 `document_idle` 加载。宿主页面增强继续使用原生 DOM，设置页保留独立 HTML 和 CSS。
- [Vite 仅转译 TypeScript](https://vite.dev/guide/features#typescript)，所以 `scripts/build.mjs` 先执行 `tsc --noEmit`，按 Chrome 102 生成脚本和 CSS。在独立目录完成打包后才切换固定的 `dist`，避免 WXT 清空正在使用的扩展。切换失败恢复原目录。
- [WXT 开发模式](https://wxt.dev/guide/resources/how-wxt-works#dev-mode)会动态注册内容脚本并[增加开发权限](https://wxt.dev/guide/essentials/config/manifest#permissions)。本项目用 `scripts/watch.mjs` 监听源码、静态资源和全部受检测试及配置文件，串行调用同一构建入口。构建期间又发生修改时丢弃该轮结果并重建，成功后后台通过 `dev-build.json` 识别新版本，仅调用 `chrome.runtime.reload()`。发布版移除开发入口和标记，两种模式均只声明 `storage` 及原有主机权限。
- 发布 ZIP 通过 WXT 的 `zip()` 同时构建和打包，压缩包与 `dist` 来自同一份发布产物，禁止混入开发重载。
- [Vitest](https://vitest.dev/guide/features) 直接导入 TypeScript 业务模块，覆盖请求、数据及异常分支。[Playwright](https://playwright.dev/docs/chrome-extensions) 通过独立的持久化 Chromium 上下文验证实际加载后的 manifest、内容脚本、后台、设置面板及监听重载。

## 内容脚本生命周期（src/services/extensionContext.ts）
- 内容入口将 [WXT 的 ContentScriptContext](https://wxt.dev/guide/essentials/content-scripts#context) 作为唯一的取消控制器，设置页使用独立的 AbortController。WXT 发出的取消和扩展 API 失效都触发同一清理流程。
- 任务入口、异步结果返回及页面重新激活时检查扩展上下文；首次失效永久取消本页旧实例，停止观察器、轮询、延迟任务与待处理队列，并撤销 DOM 事件监听。
- 内容端后台消息统一经 `sendExtensionMessage` 处理同步抛错、回调错误和等待期间的取消；设置写入使用 `saveExtensionSettings` 捕获同步与异步失败。普通网络/接口错误不触发停机。
- 已失效的异步结果不再提交缓存、更新界面或追加业务错误提示。可取消的直接请求共用 AbortSignal；已经交给后台或浏览器的操作不回滚。
- 刷新提示复用 showToast，每个旧页面实例仅显示一次；后台标签页等到可见时再提示。恢复增强功能由刷新网页加载新内容脚本完成。

## 页面初始化

- `content.ts` 在 `#app` 仍带 `data-server-rendered` 时只观察标记移除或根节点替换，站点同步挂载结束后才启动所有增强模块；避免提前插入角标/按钮导致 Vue 放弃服务端 DOM、重建页面并重复挂载顶栏。没有该标记的页面直接启动，首次主动检查播放器，后续沿用共享 DOM 通知。
