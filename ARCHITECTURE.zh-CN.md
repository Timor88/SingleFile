# SingleFile 保存流程与源码导航

本文对应 [Timor88/SingleFile 的 24f89372](https://github.com/Timor88/SingleFile/tree/24f893720ab2499f3d734bb5ccd98cd1ba441437)。[manifest.json](manifest.json) 声明扩展版本 1.48.0、Manifest V2。[package-lock.json](package-lock.json) 锁定网页处理引擎 `single-file-core` 1.33.1。

**先看三个位置**。后台的 [business.js](src/core/bg/business.js) 决定保存哪些标签、什么时候运行。网页里的 [content.js](src/core/content/content.js) 访问当前 DOM，组织采集。依赖包中的 `single-file-core/core/index.js` 负责将页面与资源转换成可保存的数据。要改图片、字体或 CSS 的内嵌方式，重点在第三处。

## 本地新增功能 · 网站保存规则

在「选项 → 网站保存规则」输入域名和子文件夹，或右键网页选择「SingleFile → 为此网站选择保存元素…」。点击要保留的元素可多选，Shift 点击选上一级，Esc 取消。面板会显示匹配数，最多绘制 100 个匹配框，保存时处理全部匹配项。点击「保存规则」只记录规则，随后用原有按钮保存网页。

例如为 `news.example.com` 填写子文件夹 `阅读/资讯` 和白名单 `h1, article`，本地下载就会在浏览器下载目录下的 `阅读/资讯/` 使用原有文件名模板。两栏至少填一项。白名单为空时按原有配置保存，有多个选择器时取匹配结果的并集。全部未命中时停止文件输出，页面仍打开时显示错误。显式保存选区或框架时优先采用手动范围。选择器只匹配主文档正文内的元素。

| 位置 | 职责 |
| --- | --- |
| [配置存储](src/core/bg/config.js) | `siteRules` 与配置文件分开保存，按 HTTP(S) 主机名精确匹配，不含端口和路径。手动、自动保存共用。 |
| [设置页](src/ui/bg/ui-site-rules.js) 和 [可视化点选](src/ui/content/site-picker.js) | 新增、编辑和删除规则，生成选择器并实时显示命中项。 |
| [保存规则处理](src/core/common/site-rules.js) | 校验相对目录，准备选择器和后台下载选项，输出前核对是否命中。单页本地下载才加目录前缀。 |
| [Rollup 集成](rollup.site-selection.js) | 在构建时读取引擎实际查询到的元素，清除非选中祖先的直接文本，避免无匹配时回退整页。升级引擎时需核对 `selectElements()`，并同时重建 `lib/`。 |

运行 `npm test` 验证规则存储和路径校验。构建后，设置 `SF_FIREFOX_PATH` 和 `SF_GECKODRIVER_PATH` 指向两个可执行文件，再运行 `node tools/site-rules-firefox.mjs`。该脚本使用临时扩展副本和本地网页，验证配置表单、点选、撤销、下载文件和自动保存。它通过扩展消息触发点选和保存，不操作浏览器原生菜单。

## 点击工具栏图标后发生了什么

以下追踪普通网页、手动保存、后台下载 HTML 的路径。

```mermaid
sequenceDiagram
    participant B as 扩展后台
    participant C as 网页内容脚本
    participant K as 网页中的 single-file-core
    participant D as 浏览器下载服务
    C->>B: bootstrap.init（页面开始加载）
    B-->>C: 配置、自动保存状态、标签信息
    B->>B: 点击图标 → saveTabs → 匹配配置、注入脚本、排队
    B->>C: content.save（options 含 taskId）
    C->>C: 处理选区、懒加载、子框架
    C->>K: run() → getPageData()
    K-->>C: pageData
    C->>B: downloads.download（文件名、Blob 等）
    B->>D: browser.downloads.download()
    D-->>B: 下载状态变化
    B-->>C: 返回下载处理结果
    C->>B: downloads.end（taskId）
    B->>B: onSaveEnd → done → 调度后续任务
```

1. **页面加载**。[清单](manifest.json) 在 `document_start` 加载框架脚本、页面主环境钩子和顶层引导脚本。[content-bootstrap.js](src/core/content/content-bootstrap.js) 发送 `bootstrap.init`，拿到手动及自动保存配置。后台由 [background.html](src/core/bg/background.html) 启动。[bg/index.js](src/core/bg/index.js) 按消息前缀分发业务请求，资源请求另由 [single-file/background.js](src/lib/single-file/background.js) 引入的监听器处理。
2. **选择目标与配置**。[ui-button.js](src/ui/bg/ui-button.js) 处理点击。多选时保存所有高亮标签，单个标签正在保存时再次点击会取消。[config.js](src/core/bg/config.js) 的 `getRule` 先尝试正则，再尝试 URL 子串和通配符，同类按规则字符串长度降序匹配。手动读取 `profile`，自动读取 `autoSaveProfile`。未命中时使用当前配置或默认配置。
3. **注入与调度**。`saveTabs` 跳过禁用的页面，通过 [scripts.js](src/lib/single-file/core/bg/scripts.js) 按需注入引擎和主内容脚本。任务由 `pending` 转为 `processing`，`runTasks` 按 `maxParallelWorkers` 限制并发，前台处理模式限制为 1。`runTask` 用 `browser.tabs.sendMessage` 发送 `content.save`。
4. **抓取页面**。[content.js](src/core/content/content.js) 的 `savePage → processPage → getPage` 按选项标记选区、触发懒加载、采集 iframe，然后把当前文档或目标框架快照交给 `new singlefile.SingleFile(options)`。进度通过 `ui.processProgress` 回传。判断页面缺失内容时，可以先看调用 `processor.run()` 前的数据是否齐全。
5. **交付文件**。[common/download.js](src/core/common/download.js) 的 `downloadPage` 选择前台或后台路径。普通后台下载先传 Blob 和对象 URL，后台返回读取错误时再分块传输。[bg/downloads.js](src/core/bg/downloads.js) 选择本地下载、编辑器或远端服务。本地下载由 [download-util.js](src/core/bg/download-util.js) 调用浏览器 API 并监听状态。
6. **结束任务**。普通保存成功后，`downloads.end` 通过 `taskId` 找回任务，`business.onSaveEnd` 处理自动关闭标签，`done()` 移除任务并继续调度。若文件已经生成但队列没有前进，可跟踪同一 `taskId` 的结束消息。

## 一个 HTML 如何装下整个页面

运行 `npm ci` 后可在 `node_modules/single-file-core/` 读到对应版本的源码。入口是 `single-file.js`，处理顺序由 `core/index.js` 的 `STAGES` 和 `Runner` 定义。

| 阶段 | 主要工作 |
| --- | --- |
| 采集和解析 | 记录表单值、Canvas、Shadow DOM 等状态，解析样式表和框架地址，按配置过滤元素。 |
| 处理资源 | `BatchRequest` 组织请求，处理 CSS、图片、字体等，随后合并重复资源、处理子文档，按需裁剪字体。 |
| 回写与输出 | 回写样式、清理临时标记、生成页面信息。`getPageData()` 序列化 HTML 并计算文件名，返回含 `content`、`filename`、`mimeType`、`title` 等字段的对象。 |

默认 `compressHTML=true` 用于精简 HTML，`compressContent=false` 表示使用内嵌模式。`core/lib/processor-helper-inline.js` 处理资源的 `data:` 地址与框架的 `srcdoc` 等。开启 `compressContent` 后，引擎保留独立资源，后台 `downloadCompressedContent` 再调用压缩处理器生成归档或自解压文件。

**图片缺失时**，先检查懒加载和过滤配置，再看 [content-fetch.js](src/lib/single-file/fetch/content/content-fetch.js) 的 `fetchResource`。它先从页面侧尝试请求，遇到 401、403、404 时会视策略尝试去掉来源信息，仍被拒绝或请求异常时转交 [后台请求模块](src/lib/single-file/fetch/bg/fetch.js)。若响应正常，再检查引擎的资源回写。

## 其他入口如何复用保存流程

| 场景 | 与普通手动保存的区别 |
| --- | --- |
| 批量 URL | `business.saveUrls` 先将 URL 入队，轮到任务时才创建后台标签、等待加载、注入脚本，正常结束后关闭临时标签。 |
| 自动保存 | [content-bootstrap.js](src/core/content/content-bootstrap.js) 监听加载或卸载等事件，发送 `autosave.save` 和页面快照。[autosave.js](src/core/bg/autosave.js) 按触发条件决定何时处理，常规路径在后台调用 [src/index.js](src/index.js) 的 `getPageData`。 |
| 多页归档 | 即时归档按原顺序收集各页，任务全部结束后由 `downloadArchive` 合并成功的页面。持续追加模式将页面写入 [archive-store.js](src/core/bg/archive-store.js) 管理的 IndexedDB，之后由 [archive.js](src/core/bg/archive.js) 发起导出。 |
| 外部扩展获取页面 | [external-messages.js](src/core/bg/external-messages.js) 收到 `capture-page` 并确认调用方获准后，调用 `captureTab`。内容脚本收到 `content.capture` 后直接返回页面数据，不触发下载。 |

## 修改与验证

- 修改按钮、菜单、快捷键时从 [src/ui/bg](src/ui/bg) 进入。新增选项还需核对默认配置、设置页面、外部消息、翻译和帮助文档，详见 [REVIEW.md](REVIEW.md)。
- [rollup.config.js](rollup.config.js) 记录源码和 `lib/` 的映射。浏览器加载打包后的后台和内容脚本，设置页等页面也直接引用部分源码模块。修改打包入口后运行 `./build.sh`，按项目要求一并提交对应的 `lib/` 产物。
- [构建说明](README-BUILD.md) 和 [CI](.github/workflows/ci.yml) 使用 Node.js 26。安装依赖用 `npm ci`，单测用 `npm test`，静态检查用 `npx eslint .`。完整打包用 `./build-extension.sh`，需要 `zip`。`npm run dev` 会从上级目录解析本地的 `single-file-core`，适合两仓库联调。
