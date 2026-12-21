# Bilibili-Enhancer 项目架构

通过 Bilibili API 和页面 DOM 增强提供筛选、角标、播放器工具及空间动态投稿。

## 扩展入口和构建

- [WXT 入口](https://wxt.dev/guide/essentials/entrypoints)统一管理 `src/entrypoints/content.ts`、`background.ts` 和 `popup/index.html`。`wxt.config.ts` 维护站点权限、图标和最低版本，版本号来自 `package.json`，图标来自 `public/icons`。内容脚本直接引入四份样式，由清单在 `document_idle` 加载。宿主页面增强继续使用原生 DOM，设置页保留独立 HTML 和 CSS。
- [Vite 仅转译 TypeScript](https://vite.dev/guide/features#typescript)，所以 `scripts/build.mjs` 先执行 `tsc --noEmit`，按 Chrome 102 生成脚本和 CSS。在独立目录完成打包后才切换固定的 `dist`，避免 WXT 清空正在使用的扩展。切换失败恢复原目录。
- [WXT 开发模式](https://wxt.dev/guide/resources/how-wxt-works#dev-mode)会动态注册内容脚本并[增加开发权限](https://wxt.dev/guide/essentials/config/manifest#permissions)。本项目用 `scripts/watch.mjs` 监听源码、静态资源和全部受检测试及配置文件，串行调用同一构建入口。构建期间又发生修改时丢弃该轮结果并重建，成功后后台通过 `dev-build.json` 识别新版本，仅调用 `chrome.runtime.reload()`。发布版移除开发入口和标记，两种模式均只声明 `storage` 及原有主机权限。
- 发布 ZIP 通过 WXT 的 `zip()` 同时构建和打包，压缩包与 `dist` 来自同一份发布产物，禁止混入开发重载。
- [Vitest](https://vitest.dev/guide/features) 直接导入 TypeScript 业务模块，覆盖请求、数据及异常分支。[Playwright](https://playwright.dev/docs/chrome-extensions) 通过独立的持久化 Chromium 上下文验证实际加载后的 manifest、内容脚本、后台、设置面板及监听重载。

## 核心服务

### 内容脚本生命周期（src/services/extensionContext.ts）
- 内容入口将 [WXT 的 ContentScriptContext](https://wxt.dev/guide/essentials/content-scripts#context) 作为唯一的取消控制器，设置页使用独立的 AbortController。WXT 发出的取消和扩展 API 失效都触发同一清理流程。
- 任务入口、异步结果返回及页面重新激活时检查扩展上下文；首次失效永久取消本页旧实例，停止观察器、轮询、延迟任务与待处理队列，并撤销 DOM 事件监听。
- 内容端后台消息统一经 `sendExtensionMessage` 处理同步抛错、回调错误和等待期间的取消；设置写入使用 `saveExtensionSettings` 捕获同步与异步失败。普通网络/接口错误不触发停机。
- 已失效的异步结果不再提交缓存、更新界面或追加业务错误提示。可取消的直接请求共用 AbortSignal；已经交给后台或浏览器的操作不回滚。
- 刷新提示复用 showToast，每个旧页面实例仅显示一次；后台标签页等到可见时再提示。恢复增强功能由刷新网页加载新内容脚本完成。

### FilterEngine（src/services/FilterEngine.ts）
- 统一观察节点、时长文字和视频链接变化，向模块分发卡片扫描和页面变化通知；不再每 5 秒重复全页扫描。
- 通过当前卡片身份隔离复用节点和旧异步结果，身份变化时清除上一视频的筛选效果。
- 各筛选器通过 `setMatch()` 提交布尔命中结果；任一命中就使用 `video_filter_mode` 的唯一处理方式（隐藏／半透明／遮罩／不处理，默认隐藏），多项命中不叠加，不再保留规则间效果优先级。
- 共用处理方式由引擎统一订阅，初始读取期间的新通知优先；切换时核对卡片身份并重绘已有命中结果，不主动重查条件，未完成初始设置读取前不施加效果。“不处理”使用引擎既有 off 状态清除效果，保留各规则命中结果和条件；刷新、跨页同步均支持 off，重置仍恢复隐藏。
- 模块设置变更使用 `reprocess()`，不重建扫描订阅；上下文失效后断开共享观察、释放监听和队列，`isCurrent()` 拒绝全部旧结果。

### VideoDataCenter（src/services/DataCenter.ts）
- 模块直接导出唯一实例，集中缓存视频信息和互动状态，合并同 BV 的在途请求；角标、分辨率、封面和充电识别共用一次视频详情。
- 详情接口的 HTTP 412 或风控 HTML 统一触发十分钟冷却，已确认缓存仍可读取，结束后通过事件恢复处理。
- 快捷收藏只更新已确认的收藏字段；未知点赞状态不按未点赞处理。
- 发布已确认互动状态供当前页统计同步，防止较早的查询覆盖本地收藏结果。

### ApiService / background（src/services/api.ts、src/entrypoints/background.ts）
- `src/types/messages.ts` 约束八类后台请求的参数和结果，设置页给当前标签页的关注同步通知独立声明。后台入口同步注册监听，`src/services/backgroundMessages.ts` 校验参数并分发，Chrome 102 使用返回 true 的异步响应方式。
- `src/types/storage.ts` 和 `src/constants.ts` 定义同步设置及本地数据的键和值类型，保留原有同步区、本地区及账号缓存格式。`src/services/historyOperations.ts` 负责后台历史提交顺序。
- ApiService 负责内容脚本到后台的消息调用和视频信息转换。
- background 负责 Bilibili 接口、本地下载器历史及封面图片代理。
- 快捷收藏保留内容脚本中的直接请求；充电识别统一走后台详情入口，保留登录凭据和风控信号。
- 下载历史同步与清空在后台按操作顺序提交，同期同步共用请求；界面通过本地存储订阅更新，清空不会自动重新同步。

### 关注列表同步（src/services/followList.ts）
- 后台合并同一账号的在途同步，完整分页成功后一次性提交 `{ uid, list, updatedAt }`；空列表有效，接口失败或分页重复时明确报错，不提交半份数据。
- 通过 `follow_list_cache:<uid>` 隔离账号，保留 24 小时缓存；未绑定账号的旧缓存不再读取。内容脚本通过消息取得初始快照，并订阅当前账号的存储变更，使其他已打开标签页同步更新。

### DownloadHistoryService（src/services/downloadHistory.ts）
- 首先读取本地历史，订阅后续存储变更；网络刷新不阻塞角标初始化，失败保留已知记录并报告日志。
- popup 打开时仅展示本地计数，显式更新或清空各提交一次后台操作。

### ToolbarManager（src/services/toolbarManager.ts）
- 管理播放页按钮注册、排序及 DOM 挂载。
- 每次刷新将当前容器直接交给渲染函数，不保存额外的容器状态或同步重入锁。

### WBI 签名与字幕服务（src/utils/md5.ts、src/services/wbi.ts、src/services/subtitle.ts）
- `md5.ts` 提供零外部依赖的标准 RFC 1321 UTF-8 MD5 实现，仅供 WBI 参数签名计算使用。
- `wbi.ts` 从 `/x/web-interface/nav` 获取 WBI `img_key`/`sub_key`，按东八区自然日缓存并合并并发请求；按 `SocialSisterYi/bilibili-API-collect` 规范的 64 位 `mixinKeyEncTab` 与字符过滤规则生成 `wts` / `w_rid`。
- `subtitle.ts` 按 URL 契约解析当前播放目标（普通视频/多 P、列表播放页 `bvid`/`oid`、番剧 `ep`/`ss`），调用 `/x/web-interface/view` 或 `/pgc/view/web/season` 获取精确 `aid`/`cid`，再通过带 WBI 签名的 `/x/player/wbi/v2` 拉取字幕轨道列表；显式区分可用、无字幕、需登录（`need_login_subtitle` / `login_mid === 0`）与 AI 字幕生成中，并对 `subtitle_url` 做 HTTPS 规范化与 `hdslb.com`/`bilibili.com` 域名校验后以 `credentials: 'omit'` 拉取 JSON，在本地按整数毫秒转换标准 SRT 或逐行纯文本 TXT。
- 选型依据：调研 Skills.sh（依赖外部 BBDown CLI，不适用纯扩展内下载）与 GitHub `bilibili-API-collect`（旧版 `/x/player/v2` 易返回空或错位字幕，且 MV3 Service Worker 无法伪造 `Referer`）。因此选择在内容脚本中复用页面真实 `Origin`/`Referer`/Cookie 直接请求官方 WBI 接口，避免新增权限与运行时依赖。

## 功能模块

### 缩略图增强
- `thumbnailEnhancer` 连接设置、扫描器和状态订阅。
- `thumbnail/PageScanner` 发现目标并监听视口；DOM 标记用于识别保留外层节点的页面重绘。
- `thumbnail/ThumbnailRenderer` 固定调用下载、互动、视频信息三种角标，下载即时显示，网络任务保留三个并发。
- `thumbnail/badges` 负责具体角标与标题样式；信息缓存统一使用 VideoDataCenter，不再维护渲染器缓存、动态插件注册和通用参数链。
- 网络响应写入前检查目标身份及当前展示条件，避免将旧结果写入已更换的节点。

### 筛选与充电视频
- DurationFilter 使用卡片时长；InteractionFilter 和 ResolutionFilter 使用统一视频数据中心；最终视觉效果均交给 FilterEngine。
- 时长筛选继续使用既有开关和秒数上下限，默认关闭、上下限为 0（不限）；范围外命中。状态和分辨率继续按勾选项目命中，条件变化不修改共用处理方式。
- InlineFilterBar 提供唯一的“处理”下拉框和充电勾选开关；充电以 `enable_charging_filter` 保存布尔值，未配置时保持启用，关闭后仍显示充电专属角标。
- `filterSettingsMigration.ts` 在后台合并初始化请求，一次性将旧充电 off／false 转为关闭、mask／hide／true 转为启用；其他条件不变，共用处理方式初始为隐藏。新字段已存在时保留其值，写入完成后移除旧独立处理方式字段，运行中的模块只使用新设置。内容脚本等待迁移完成才启动筛选和筛选条，失败明确提示；其他增强模块不受阻塞。
- ChargingService 只维护充电/非充电已确认集合并发布确认通知，请求合并和风控冷却由 VideoDataCenter 负责。
- ChargingScanner 接收 FilterEngine 提供的 BV 号，在视口内限流查询；观察器和风控通知只初始化一次，开关切换沿用现有队列，在途响应使用当前开关提交命中结果。
- ChargingUI 复用 StyleManager 注入样式，处理充电角标及提示；查询失败保持未知，不标记为已确认非充电。

### 空间动态投稿
- `DynamicVideoService.fetchBatch` 接收上一批状态，最多获取 10 页或至少 18 个动态视频后返回完整的新状态；接口失败向界面报告。
- `SpaceDynamicModule` 持有当前用户的原始视频数组和分页位置，共享当前批次 Promise 防止重复推进分页。
- 渲染与会话缓存直接使用原始数据，保留日期、时长和作者；不从 DOM 反向读取数据。旧请求可保存自身用户缓存，但不更新其他用户或已脱离页面的列表。
- 同页切换复用当前状态，跨页面从 30 分钟有效的 sessionStorage 缓存恢复。

### 当前页视频统计
- SpaceVideoStats 在投稿视频页排序按钮组后挂载，不依赖可选的“更多筛选”按钮。
- 从当前列表提取 BV 并去重，包含插件隐藏项，不抓取其他分页；列表替换时清理队列，以条目身份隔离过期异步响应。
- 统计查询限制为三个视频并发；订阅 VideoDataCenter、DownloadHistoryService 和 ChargingService 的已确认数据变化，不依赖定时扫描刷新。
- 保留查询中、部分已确认和无法获取的区别，不把未知结果统计为零。

### 设置与播放器生命周期
- `content.ts` 在 `#app` 仍带 `data-server-rendered` 时只观察标记移除或根节点替换，站点同步挂载结束后才启动所有增强模块；避免提前插入角标/按钮导致 Vue 放弃服务端 DOM、重建页面并重复挂载顶栏。没有该标记的页面直接启动，首次主动检查播放器，后续沿用共享 DOM 通知。
- InlineFilterBar 用固定控件表渲染和绑定常驻筛选条；四类条件与共用处理方式均跨页同步；界面最前面依次显示同排“视频过滤”小标题和共用处理方式下拉框，充电与状态合为一组，状态和分辨率组均只显示勾选项，关闭时长只禁用范围输入，重置关闭全部条件并恢复默认隐藏。初始读取完成前禁用控件，读取期间的存储更新优先于初始快照。废弃拖动、展开和坐标存储逻辑，旧位置数据不再使用。
- `filterBarPages.ts` 按主机名和路径定义明确的原生锚点；`filterBarMount.ts` 通过 FilterEngine 的共享 DOM 通知及 Chrome Navigation API 的 `currententrychange` 维护唯一实例，不轮询或修改站点路由。非目标页移除实例的 DOM，返回时复用控件和存储订阅；原生重绘后恢复到指定位置。
- 筛选条位于列表网格外，空列表不影响操作；投稿统计栏保持原位。稍后再看以原生标题栏的内容盒为对齐基准，测量时扣除边框及内边距，并相对父级内容盒同步筛选条宽度和左边距；ResizeObserver 同时观察标题栏和父级，窗口缩放时同步位置。切换页面清除专用宽度／左边距，其他页面继续使用所在内容区宽度。上下文失效时释放路由、尺寸和存储订阅。
- `inlineFilterBar.css` 通过独立根 ID 限定筛选条样式，采用无外框、浅底分组及末尾重置的紧凑布局；文字继承页面字体，字号为 14px、颜色使用 B 站 text2，输入占位使用 text3；仅对紧邻筛选条的投稿列表将原生 30px 上边距改为 8px。正常状态不额外占用标题／状态行，设置读取失败时单独提示；样式由内容入口引入。Chrome 最低版本为 102（Navigation API）。
- HighlightFollowed 每次按当前链接和关注快照增删标记，包含已不再是空间链接的旧标记节点；FilterEngine 同样通知非 BV 链接变化。页面变化、重新激活及同步时检查登录账号，账号切换立即丢弃旧内存关系；关闭或切换账号后丢弃旧响应，存储更新优先于尚未返回的旧读取。
- Milliseconds 的设置订阅只初始化一次，播放器 DOM 更换时重新挂载元素，移除元素或关闭功能后停止刷新循环。
- 快捷收藏复用 FilterEngine 的页面变化通知；卡片和播放页按钮分别保留目标身份校验，BV 转 AID 统一在收藏服务执行。
- 封面预览复用共享详情，旧响应不覆盖新浮层；封面下载失败明确提示并统一恢复按钮，不再自动打开标签页。
- 字幕下载（`src/modules/subtitleDownload.ts`）通过 `ToolbarManager` 注册在封面按钮旁，点击时按当前目标标识键现查字幕列表，不增加进页请求；多轨字幕通过独立定位的浮层按轨道选择导出 SRT 或 TXT，同一浮层内复用单轨内容请求；切视频/切分 P（`navigation.currententrychange`）、点击外部、按 Esc、滚出视口或扩展上下文失效时自动关闭并中止监听与旧请求。
- 播放页标题仅按启用项查询数据，关闭时清理样式，异步完成后复核当前视频、标题节点和最新设置。
- 旋转和截图沿用各自功能模块。

## 数据流向

```mermaid
graph TD
    DOM((Bilibili DOM)) --> FE[FilterEngine]
    FE --> Modules[筛选与界面模块]
    Modules --> DC[VideoDataCenter]
    DC --> API[ApiService]
    API --> BG[Background]
    Dynamic[SpaceDynamicModule 原始数据与分页状态] --> DS[DynamicVideoService]
    DS --> API
```

## 顶栏数量

`src/modules/header.ts` 通过 FilterEngine 跟踪顶栏挂载，FavoriteService 按当前账号查询默认收藏夹的 media_count，快捷收藏成功后通知角标刷新。
