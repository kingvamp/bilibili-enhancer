# 数据服务与后台消息

[架构总览](../../ARCHITECTURE.md) · [入口与内容脚本生命周期](runtime.md) · [个人空间与顶栏](space.md)

## VideoDataCenter（src/services/DataCenter.ts）
- 模块直接导出唯一实例，集中缓存视频信息和互动状态，合并同 BV 的在途请求；角标、分辨率、封面和充电识别共用一次视频详情。
- 详情接口的 HTTP 412 或风控 HTML 统一触发十分钟冷却，已确认缓存仍可读取，结束后通过事件恢复处理。
- 快捷收藏只更新已确认的收藏字段；未知点赞状态不按未点赞处理。
- 发布已确认互动状态供当前页统计同步，防止较早的查询覆盖本地收藏结果。

## ApiService / background（src/services/api.ts、src/entrypoints/background.ts）
- `src/types/messages.ts` 约束八类后台请求的参数和结果，设置页给当前标签页的关注同步通知独立声明。后台入口同步注册监听，`src/services/backgroundMessages.ts` 校验参数并分发，Chrome 102 使用返回 true 的异步响应方式。
- `src/types/storage.ts` 和 `src/constants.ts` 定义同步设置及本地数据的键和值类型，保留原有同步区、本地区及账号缓存格式。`src/services/historyOperations.ts` 负责后台历史提交顺序。
- ApiService 负责内容脚本到后台的消息调用和视频信息转换。
- background 负责 Bilibili 接口、本地下载器历史及封面图片代理。
- 快捷收藏保留内容脚本中的直接请求；充电识别统一走后台详情入口，保留登录凭据和风控信号。
- 下载历史同步与清空在后台按操作顺序提交，同期同步共用请求；界面通过本地存储订阅更新，清空不会自动重新同步。

## 关注列表同步（src/services/followList.ts）
- 后台合并同一账号的在途同步，完整分页成功后一次性提交 `{ uid, list, updatedAt }`；空列表有效，接口失败或分页重复时明确报错，不提交半份数据。
- 通过 `follow_list_cache:<uid>` 隔离账号，保留 24 小时缓存；未绑定账号的旧缓存不再读取。内容脚本通过消息取得初始快照，并订阅当前账号的存储变更，使其他已打开标签页同步更新。

## DownloadHistoryService（src/services/downloadHistory.ts）
- 首先读取本地历史，订阅后续存储变更；网络刷新不阻塞角标初始化，失败保留已知记录并报告日志。
- popup 打开时仅展示本地计数，显式更新或清空各提交一次后台操作。
