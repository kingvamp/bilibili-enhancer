# Bilibili-Enhancer 项目架构

通过 Bilibili API 和页面 DOM 增强提供筛选、角标、播放器工具及空间动态投稿。

## 核心服务

### 内容脚本生命周期（src/services/extensionContext.ts）
- 任务入口、异步结果返回及页面重新激活时检查扩展上下文；首次失效永久取消本页旧实例，停止观察器、轮询、延迟任务与待处理队列，并撤销 DOM 事件监听。
- 内容端后台消息统一经 `sendExtensionMessage` 处理同步抛错、回调错误和等待期间的取消；设置写入使用 `saveExtensionSettings` 捕获同步与异步失败。普通网络/接口错误不触发停机。
- 已失效的异步结果不再提交缓存、更新界面或追加业务错误提示。可取消的直接请求共用 AbortSignal；已经交给后台或浏览器的操作不回滚。
- 刷新提示复用 showToast，每个旧页面实例仅显示一次；后台标签页等到可见时再提示。恢复增强功能由刷新网页加载新内容脚本完成。

### FilterEngine（src/services/FilterEngine.ts）
- 统一观察节点、时长文字和视频链接变化，向模块分发卡片扫描和页面变化通知；不再每 5 秒重复全页扫描。
- 通过当前卡片身份隔离复用节点和旧异步结果，身份变化时清除上一视频的筛选效果。
- 按隐藏、遮罩、透明、关闭的优先级合并各筛选器效果，避免模块相互覆盖。
- 模块设置变更使用 `reprocess()`，不重建扫描订阅；上下文失效后断开共享观察、释放监听和队列，`isCurrent()` 拒绝全部旧结果。

### VideoDataCenter（src/services/DataCenter.ts）
- 模块直接导出唯一实例，集中缓存视频信息和互动状态，合并同 BV 的在途请求；角标、分辨率、封面和充电识别共用一次视频详情。
- 详情接口的 HTTP 412 或风控 HTML 统一触发十分钟冷却，已确认缓存仍可读取，结束后通过事件恢复处理。
- 快捷收藏只更新已确认的收藏字段；未知点赞状态不按未点赞处理。
- 发布已确认互动状态供当前页统计同步，防止较早的查询覆盖本地收藏结果。

### ApiService / background（src/services/api.ts、src/background.ts）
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

## 功能模块

### 缩略图增强
- `thumbnailEnhancer` 连接设置、扫描器和状态订阅。
- `thumbnail/PageScanner` 发现目标并监听视口；DOM 标记用于识别保留外层节点的页面重绘。
- `thumbnail/ThumbnailRenderer` 固定调用下载、互动、视频信息三种角标，下载即时显示，网络任务保留三个并发。
- `thumbnail/badges` 负责具体角标与标题样式；信息缓存统一使用 VideoDataCenter，不再维护渲染器缓存、动态插件注册和通用参数链。
- 网络响应写入前检查目标身份及当前展示条件，避免将旧结果写入已更换的节点。

### 筛选与充电视频
- DurationFilter 使用卡片时长；InteractionFilter 和 ResolutionFilter 使用统一视频数据中心；最终视觉效果均交给 FilterEngine。
- 时长筛选仅在 FloatingFilterMenu 中设置，继续使用既有开关、秒数上下限和处理模式存储键；popup 不再保留对应控件、格式转换和绑定。默认关闭，上下限为 0（不限），模式为隐藏。
- 充电模式仅在 FloatingFilterMenu 中设置；`charging/settings.ts` 统一读取规则，面板选中项、激活提示和实际拦截均默认隐藏，已保存模式优先。
- ChargingService 只维护充电/非充电已确认集合并发布确认通知，请求合并和风控冷却由 VideoDataCenter 负责。
- ChargingScanner 接收 FilterEngine 提供的 BV 号，在视口内限流查询；观察器和风控通知只初始化一次，模式切换沿用现有队列。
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
- FloatingFilterMenu 用固定控件表绑定布尔设置，并按控件状态计算激活提示；floatingFilterMenuDrag 处理拖动、边界及位置/展开方向保存，保留方向变化时的位置补偿。
- HighlightFollowed 每次按当前链接和关注快照增删标记，包含已不再是空间链接的旧标记节点；FilterEngine 同样通知非 BV 链接变化。页面变化、重新激活及同步时检查登录账号，账号切换立即丢弃旧内存关系；关闭或切换账号后丢弃旧响应，存储更新优先于尚未返回的旧读取。
- Milliseconds 的设置订阅只初始化一次，播放器 DOM 更换时重新挂载元素，移除元素或关闭功能后停止刷新循环。
- 快捷收藏复用 FilterEngine 的页面变化通知；卡片和播放页按钮分别保留目标身份校验，BV 转 AID 统一在收藏服务执行。
- 封面预览复用共享详情，旧响应不覆盖新浮层；封面下载失败明确提示并统一恢复按钮，不再自动打开标签页。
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
