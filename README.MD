# SingleFile MV3 个人修改版

在 Edge 或 Chrome 里把网页保存成单个 HTML 文件。为每个网站设置一次规则，就能把文章自动分到指定的下载子目录，也可以只保留标题、正文和评论。

[下载 MV3 源码 ZIP](https://github.com/Timor88/SingleFile/archive/refs/heads/codex/mv3.zip) · [使用与构建指南](README.zh-CN.md) · [Firefox 版](https://github.com/Timor88/SingleFile/tree/main)

## 安装与更新

解压后打开 `edge://extensions/` 或 `chrome://extensions/`，开启开发人员模式，点击「加载解压缩的扩展」，选择含 `manifest.json` 的根目录。本分支包含已构建的 `lib/`，可以直接加载。

更新时，把新文件放回原目录，在扩展管理页点击「重新加载」，再刷新已经打开的网页。更换目录前建议先导出设置。

## 第一次保存

在网页上右键，选择「SingleFile → 为此网站选择保存元素…」。点击需要的区域，按住 Shift 点击可以扩大到父元素。确认匹配数量后点击「保存规则」，再点击工具栏上的 SingleFile 图标保存网页。

也可以在「选项 → 网站保存规则」中直接填写。下图为 MV3 版设置页。

<img src="docs/site-rules.png" width="347" alt="网站保存规则面板，包含域名、下载子目录、CSS 白名单、居中开关和编辑删除按钮">

| 域名 | 下载子目录 | CSS 白名单 | 示例效果 |
| --- | --- | --- | --- |
| `www.v2ex.com` | `文章/V2EX` | `#Main` | 保存主题和回复，MV3 可勾选水平居中 |
| `linux.do` | `文章/Linux DO` | `#main-outlet` | 在 MV3 另勾选「完整保存 Linux DO 文章和评论」 |
| `news.example.com` | `阅读/新闻` | `h1, article` | 合并保留匹配的标题和正文 |

规则按完整域名匹配。子目录相对于浏览器默认下载目录，支持多级路径。白名单留空时保留整页，填写后若所有选择器均未命中，扩展会提示并停止保存。

Linux DO 的楼层上限包含首帖。填 `100` 表示保留到第 100 楼，遇到跳号时条数可能少于 100。留空会尝试保存当前账号可访问的全部楼层。请留意离线文件中可能包含登录后才能查看的内容，分享前先检查。

## 常用设置

- **水平居中**。填写 CSS 白名单后勾选「水平居中保存的内容」，可消除侧栏留下的偏移，保持正文原有的文字对齐方式。该选项默认关闭。
- **Linux DO 主题**。在 `linux.do` 规则中勾选完整保存，使用普通「保存页面」。扩展通过当前会话按批读取楼层，复用原站样式和可用的图片。
- **保存失败**。遇到 403 时，扩展会尝试利用同一主题预载的楼层索引。无法补齐指定范围的评论时会停止保存。个别图片无法离线保存时会保留正文并显示提示。

## 构建与测试

准备 Node.js 26、npm、zip 和 jq，在仓库根目录运行以下命令。

```sh
npm run build
npm run test:unit
npx eslint .
```

构建后，Edge 使用 `singlefile-extension-edge.zip`，Chrome 使用 `singlefile-extension-chromium.zip`。解压对应文件后加载。浏览器回归测试见[使用与构建指南](README.zh-CN.md)。

## 来源和许可

本分支基于 Gildas Lormeau 的 [SingleFile-MV3 1.48.0](https://github.com/gildas-lormeau/SingleFile-MV3/tree/4d1eb904352a561bd57461e8d98db36ea5a6b027)，由 Timor88 维护。项目沿用 [AGPL-3.0-or-later](LICENSE)。[上游说明](README.upstream.md) · [隐私说明](privacy.md)
