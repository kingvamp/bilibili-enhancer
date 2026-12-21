# Bilibili-Enhancer 项目架构

## 项目职责

通过 Bilibili API 和页面 DOM 增强提供筛选、角标、播放器工具及空间动态投稿。

## 按任务查阅

| 任务涉及的内容 | 模块设计 |
| --- | --- |
| 构建、扩展重载、旧页面失效与根节点接管 | [入口与内容脚本生命周期](docs/architecture/runtime.md) |
| 详情缓存、互动状态、后台通信、关注列表和下载历史 | [数据服务与后台消息](docs/architecture/data.md) |
| 缩略图、时长、充电识别、筛选条与关注高亮 | [卡片扫描与筛选](docs/architecture/filters.md) |
| 空间动态、当前页统计和顶栏数量 | [个人空间与顶栏](docs/architecture/space.md) |
| 工具栏、时间显示、快捷收藏、封面、字幕和标题 | [播放页与字幕](docs/architecture/player.md) |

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
