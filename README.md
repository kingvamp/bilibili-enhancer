# Bilibili Enhancer (B站增强插件)

[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](https://opensource.org/licenses/MIT)
![TypeScript](https://img.shields.io/badge/TypeScript-007ACC?style=flat&logo=typescript&logoColor=white)
![Webpack](https://img.shields.io/badge/Webpack-8DD6F9?style=flat&logo=webpack&logoColor=black)

基于 TypeScript 和 Manifest V3 开发的 Chrome 浏览器扩展，全方位提升 Bilibili 网页版的使用体验。

它集成了 **缩略图信息增强**、**封面工具箱**、**播放器增强**、**社交关系辅助** 以及 **视频下载与自动化** 五大核心模块。

---

## ✨ 核心功能 (Features)

### 1. 🏷️ 视频缩略图增强
在浏览首页、推荐列表或个人空间时，直接在视频封面上显示关键信息，**无需点击**即可掌握视频状态。

* **状态标记**：自动检测并显示你对该视频的 **“已收藏”** 或 **“已点赞”** 状态，支持 **文字标签** 或 **三角角标** 两种风格，切换时**即时生效**无需刷新。
* **视频信息**：显示视频 **分辨率** (4K/1080P) 和 **分P数量**。
* **充电专属视频处理**：统一在页面筛选面板的“充电拦截”中设置，支持 **已关闭**、**显示遮罩**、**完全隐藏**。未保存配置时默认完全隐藏；关闭后仍显示充电专属角标。
* **智能加载**：仅请求可视区域内的视频数据，流畅不卡顿。

> **效果预览：**
>
> | 文字标签 | 三角角标 |推荐视频列表 |
> | :---: | :---: | :---: |
> | <img src="docs/images/thumbnail-enhancer1.png" width="100%" /> | <img src="docs/images/thumbnail-enhancer2.png" width="100%" /> |<img src="docs/images/thumbnail-enhancer-TJ.png" width="100%" /> |

### 2. 📥 封面预览与下载
* **悬停预览**：在任意视频列表，鼠标指向封面即可在左侧浮现高清大图。
* **一键下载**：在视频播放页工具栏新增 **“封面”** 按钮，点击即可下载高清原图（自动命名）。
* **尺寸统一**：支持 **小/中/大** 三种尺寸设置，预览和下载体验高度统一。

> **效果预览：**
>
> | 列表悬停预览 | 播放页下载按钮 |
> | :---: | :---: |
> | <img src="docs/images/cover-preview.png" width="100%" /> | <img src="docs/images/cover-download.png" width="100%" /> |

### 3. 📺 播放器增强
* **视频旋转**：支持向左/向右 90° 旋转，拯救方向错误的手机投稿。
* **快捷截图**：`Shift + S` 极速截图，自动携带时间戳和 BV 号。
* **毫秒时间**：进度条显示精确到毫秒（如 `03:14.159`），助你精准空降。

> **效果预览：**
>
> ![播放器增强功能展示](docs/images/player-tools.png)

### 4. 🌟 已关注UP主高亮
在茫茫评论区或推荐流中，一眼认出“自己人”(需先在插件面板点击同步按钮更新关注列表）
* **醒目高亮**：已关注的 UP 主名字显示为 **玫红色粗体**。

> **效果预览：**
>
> ![关注高亮效果展示](docs/images/highlight-user.png)

### 5. 🚀 视频下载与自动化
打通视频下载与收藏的闭环工作流。
* **联动视频下载**：无缝对接 [Bilibili Downloader](https://github.com/kingvamp/bilibili-downloader) 程序，支持快捷调用进行视频解析与下载。
*   **按需开启**：可在设置面板中一键开启或关闭下载功能，保持界面清爽。
*   **下载历史管理**：设置面板打开时展示本地记录总数；“更新”同步下载器历史，“清空”只清除插件本地缓存，不会立即重新拉取。之后再次同步会恢复下载器中的记录。
*   **下载后自动收藏**：支持在设置面板自定义配置 **收藏夹ID**。当视频下载完成后，插件会自动将其加入该指定收藏夹，实现全自动归档。
6. **📊 动态投稿聚合 (New)**
* **无缝桥接**：在个人空间“投稿”页左侧新增“动态投稿”分类。
* **聚合展示**：一键查看原本不显示在投稿列表中的动态视频，支持所有增强标记。

---

## ⚙️ 设置面板

时长筛选和充电拦截统一在页面悬浮筛选面板中调整。时长范围按秒输入，0 或留空表示不限制对应边界，支持完全隐藏或半透明；默认关闭时长筛选，已有范围和模式会继续保留。

点击浏览器右上角的插件图标，体验全新设计的现代化设置面板：

* **🎨 卡片式布局**：功能分区清晰，视觉整洁，遵循 B 站原生蓝色调设计。
* **💡 智能提示**：鼠标悬停在功能名称旁的问号图标上，即可查看详细的功能说明，采用磨砂玻璃风格设计。
* **🔗 动态交互**：设置项之间存在联动关系（如关闭“视频下载”会自动隐藏“自动收藏”选项），界面更简洁。
* **🔘 快捷交互**：封面大小、状态显示等选项采用 **分段控制器 (Segmented Control)**，一键切换，直观高效。
* **⚡️ 即时响应**：所有设置修改后立即保存并生效，无需手动刷新页面。

> **面板预览：**
>
> <div align="center">
>   <img src="docs/images/settings-panel.png" width="300" alt="现代化设置面板" />
> </div>

---

## 🛠️ 安装与开发

### 安装方式
1.  下载本项目 Release 页面的 `zip` 包，进行解压
2.  打开 Chrome 扩展管理页 `chrome://extensions/`。
3.  开启右上角 **"开发者模式"**。
4.  点击 **"加载已解压的扩展程序"**，选择 `zip` 解压目录。

### 从源码构建
在项目根目录执行：

```powershell
npm ci
npx tsc --noEmit
npm run build
```

已安装依赖时可跳过 `npm ci`。构建结果位于项目的 `dist` 目录；在 Chrome 扩展管理页选择“加载已解压的扩展程序”并加载该目录。后续重新构建后，点击扩展的“重新加载”，再刷新 Bilibili 页面。


---

## 当前页视频统计

- 投稿视频页排序按钮组右侧显示已点赞、已收藏、已下载、充电视频数量，不依赖“更多筛选”按钮是否存在。
- 仅统计当前页已加载的视频，按 BV 号去重，包含被插件隐藏的卡片；四项独立计数。
- 翻页、列表更新、快捷收藏以及下载历史同步/清空后更新；查询未完成显示 `…`，部分已确认显示 `数量+`，无法获取且无已确认数量显示 `—`，悬停可查看说明。
- 2026-11-08 本轮精简与异步修复已通过 TypeScript 类型检查和生产构建；尚未进行浏览器运行验证，需回归面板布局、卡片复用、筛选切换、历史同步/清空、快捷收藏及接口失败场景。

## 内部结构

- 缩略图使用固定角标调用，视频信息、封面和充电识别共用详情缓存与在途请求，统一处理风控冷却。
- 卡片筛选、缩略图和快捷收藏复用页面变化通知，卡片复用时丢弃旧结果；下载、互动及充电状态通过订阅更新，移除筛选引擎定时全页扫描。
- 动态投稿直接保存原始视频数据和分页位置，初始加载与加载更多共用批次获取逻辑。
- 详细模块职责及调用关系见 [ARCHITECTURE.md](ARCHITECTURE.md)。本轮不新增依赖、不更改构建命令。

## 🔍 搜索记录

### 2026-11-02 当前页视频统计
- 搜索主题：Skills.sh 浏览器扩展 DOM 统计、GitHub Bilibili 空间页增强及统计。
- [Skills.sh Browser Extension Connector](https://www.skills.sh/timerise-ai/browser-extension-connector/browser-extension-connector) 为通用浏览器连接方案；[GitHub 空间导航资料](https://github.com/browser-use/browser-harness/blob/main/agent-workspace/domain-skills/bilibili/navigation.md) 描述空间导航。本次检索未找到可直接复用的四项当前页统计组件。
- 实现决定：不新增依赖，复用 FilterEngine、VideoDataCenter、DownloadHistoryService、ChargingService；通过只读查看实际空间页 DOM 确定挂载和列表选择器。


### 2026-06-22 分辨率筛选功能参考方案
*   **搜索主题**：Bilibili 视频分辨率过滤与画质设置浏览器扩展
*   **GitHub/Skills.sh 搜索结论**：
    *   **Bilibili-Auto-Quality (哔哩哔哩自动画质)**：该脚本通过模拟点击或直接调用播放器 API 在视频加载时自动切换最高画质（Dolby/8K/4K 等），常以 Userscript 形式存在。
    *   **Bilibili Auto Highest Quality (Chrome Extension)**：一款专用的 Chrome 插件，旨在检测 B 站视频维度分辨率信息，并强制以最高画质进行播放。
    *   **架构参考**：对 DOM 内的视频标题和卡片元素没有自带分辨率元数据的情况，参考上述方案，本项目通过 `VideoDataCenter.getVideoInfo(bvid)` 异步调用 B 站后台 API 获取视频实际维度（`width` / `height`），并通过 `getResolutionLabel` 计算出具体分辨率级别（如 8K/4K/2K/1080P/720P/SD），为过滤模块提供了可靠的元数据支持。