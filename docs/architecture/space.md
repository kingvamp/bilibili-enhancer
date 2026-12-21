# 个人空间与顶栏

[架构总览](../../ARCHITECTURE.md) · [数据服务与后台消息](data.md) · [卡片扫描与筛选](filters.md)

## 空间动态投稿
- `DynamicVideoService.fetchBatch` 接收上一批状态，最多获取 10 页或至少 18 个动态视频后返回完整的新状态；接口失败向界面报告。
- `SpaceDynamicModule` 持有当前用户的原始视频数组和分页位置，共享当前批次 Promise 防止重复推进分页。
- 渲染与会话缓存直接使用原始数据，保留日期、时长和作者；不从 DOM 反向读取数据。旧请求可保存自身用户缓存，但不更新其他用户或已脱离页面的列表。
- 同页切换复用当前状态，跨页面从 30 分钟有效的 sessionStorage 缓存恢复。

## 当前页视频统计
- SpaceVideoStats 在投稿视频页排序按钮组后挂载，不依赖可选的“更多筛选”按钮。
- 从当前列表提取 BV 并去重，包含插件隐藏项，不抓取其他分页；列表替换时清理队列，以条目身份隔离过期异步响应。
- 统计查询限制为三个视频并发；订阅 VideoDataCenter、DownloadHistoryService 和 ChargingService 的已确认数据变化，不依赖定时扫描刷新。
- 保留查询中、部分已确认和无法获取的区别，不把未知结果统计为零。

## 顶栏数量

`src/modules/header.ts` 通过 FilterEngine 跟踪顶栏挂载，FavoriteService 按当前账号查询默认收藏夹的 media_count，快捷收藏成功后通知角标刷新。
