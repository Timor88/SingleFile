# SingleFile 个人修改版

把网页保存成一个可以离线打开的 HTML 文件。这个版本可以为每个网站指定下载子目录，点选要保留的正文和评论，再用同一条规则保存其他页面。

**使用 Edge 或 Chrome，请下载 [MV3 分支 ZIP](https://github.com/Timor88/SingleFile/archive/refs/heads/codex/mv3.zip)。** 当前 `main` 分支是 Firefox 版。

| 功能 | [Edge / Chrome · MV3](https://github.com/Timor88/SingleFile/tree/codex/mv3) | [Firefox · MV2](https://github.com/Timor88/SingleFile/tree/main) |
| --- | --- | --- |
| 按网站指定下载子目录 | 支持 | 支持 |
| 点选元素、CSS 白名单、未匹配时停止保存 | 支持 | 支持 |
| 按网站水平居中局部存档 | 支持 | — |
| Linux DO 补齐评论、限制楼层、提示缺图 | 支持 | — |

## 安装

### Edge 和 Chrome

1. 下载并解压 [MV3 分支 ZIP](https://github.com/Timor88/SingleFile/archive/refs/heads/codex/mv3.zip)，保留解压后的文件夹。仓库包含已构建的 `lib/`。
2. 打开 `edge://extensions/` 或 `chrome://extensions/`，开启开发人员模式，点击「加载解压缩的扩展」。
3. 选择直接包含 `manifest.json` 的目录，刷新要保存的网页。更新时在原目录替换文件，然后重新加载扩展。

[查看 MV3 使用说明、故障排查和打包命令](https://github.com/Timor88/SingleFile/blob/codex/mv3/README.zh-CN.md)

### Firefox

下载并解压 [Firefox 分支 ZIP](https://github.com/Timor88/SingleFile/archive/refs/heads/main.zip)。在桌面版 Firefox 打开 `about:debugging#/runtime/this-firefox`，选择「临时载入附加组件」，打开解压目录中的 `manifest.json`。重启浏览器后需重新临时载入。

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

## Firefox 开发与构建

使用 Node.js 26、npm 和 zip。在当前分支根目录运行以下命令。

```sh
npm ci
npm test
npm run build
```

构建产物为 `singlefile-extension-firefox.zip`。更多细节见[保存流程与源码导航](ARCHITECTURE.zh-CN.md)和[构建说明](README-BUILD.md)。

## 来源和许可

这是 Timor88 维护的个人修改版，基于 Gildas Lormeau 的 [SingleFile](https://github.com/gildas-lormeau/SingleFile) 和 [SingleFile-MV3](https://github.com/gildas-lormeau/SingleFile-MV3) 1.48.0。浏览器商店中的官方版本独立发布。

项目沿用 [AGPL-3.0-or-later](LICENSE)。[上游说明及第三方致谢](README.upstream.md) · [隐私说明](privacy.md)
