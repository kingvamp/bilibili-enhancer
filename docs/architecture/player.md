# 播放页与字幕

[架构总览](../../ARCHITECTURE.md) · [入口与内容脚本生命周期](runtime.md) · [数据服务与后台消息](data.md)

## ToolbarManager（src/services/toolbarManager.ts）
- 管理播放页按钮注册、排序及 DOM 挂载。
- 每次刷新将当前容器直接交给渲染函数，不保存额外的容器状态或同步重入锁。

## WBI 签名与字幕服务（src/utils/md5.ts、src/services/wbi.ts、src/services/subtitle.ts）
- `md5.ts` 提供零外部依赖的标准 RFC 1321 UTF-8 MD5 实现，仅供 WBI 参数签名计算使用。
- `wbi.ts` 从 `/x/web-interface/nav` 获取 WBI `img_key`/`sub_key`，按东八区自然日缓存并合并并发请求；按 `SocialSisterYi/bilibili-API-collect` 规范的 64 位 `mixinKeyEncTab` 与字符过滤规则生成 `wts` / `w_rid`。
- `subtitle.ts` 按 URL 契约解析当前播放目标（普通视频/多 P、列表播放页 `bvid`/`oid`、番剧 `ep`/`ss`），调用 `/x/web-interface/view` 或 `/pgc/view/web/season` 获取精确 `aid`/`cid`，再通过带 WBI 签名的 `/x/player/wbi/v2` 拉取字幕轨道列表；显式区分可用、无字幕、需登录（`need_login_subtitle` / `login_mid === 0`）与 AI 字幕生成中，并对 `subtitle_url` 做 HTTPS 规范化与 `hdslb.com`/`bilibili.com` 域名校验后以 `credentials: 'omit'` 拉取 JSON，在本地按整数毫秒转换标准 SRT 或逐行纯文本 TXT。
- 选型依据：调研 Skills.sh（依赖外部 BBDown CLI，不适用纯扩展内下载）与 GitHub `bilibili-API-collect`（旧版 `/x/player/v2` 易返回空或错位字幕，且 MV3 Service Worker 无法伪造 `Referer`）。因此选择在内容脚本中复用页面真实 `Origin`/`Referer`/Cookie 直接请求官方 WBI 接口，避免新增权限与运行时依赖。

## 播放器生命周期

- Milliseconds 的设置订阅只初始化一次，播放器 DOM 更换时重新挂载元素，移除元素或关闭功能后停止刷新循环。
- 快捷收藏复用 FilterEngine 的页面变化通知；卡片和播放页按钮分别保留目标身份校验，BV 转 AID 统一在收藏服务执行。
- 封面预览复用共享详情，旧响应不覆盖新浮层；封面下载失败明确提示并统一恢复按钮，不再自动打开标签页。
- 字幕下载（`src/modules/subtitleDownload.ts`）通过 `ToolbarManager` 注册在封面按钮旁，点击时按当前目标标识键现查字幕列表，不增加进页请求；多轨字幕通过独立定位的浮层按轨道选择导出 SRT 或 TXT，同一浮层内复用单轨内容请求；切视频/切分 P（`navigation.currententrychange`）、点击外部、按 Esc、滚出视口或扩展上下文失效时自动关闭并中止监听与旧请求。
- 播放页标题仅按启用项查询数据，关闭时清理样式，异步完成后复核当前视频、标题节点和最新设置。
- 旋转和截图沿用各自功能模块。
