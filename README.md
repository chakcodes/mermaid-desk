# Mermaid Desk 0.1.1

中文界面的离线 Mermaid 编辑器。安装好客户端后，首次启动即可作图，不要求登录、联网、安装 Node.js 或启动服务器。

## 开源许可

Mermaid Desk 采用 [MIT 许可证](LICENSE)，与 [Mermaid Live Editor](https://github.com/mermaid-js/mermaid-live-editor/blob/develop/LICENSE) 一致。引入的上游代码保留[原始版权声明和许可证](vendor/live/LICENSE)。其他第三方依赖各自适用其许可证，可在客户端的「开源许可」中查看。

## 直接使用

源码仓库不包含安装包。按下文构建后，客户端和离线 HTML 位于本机的 `release/` 目录。Mac ARM64、Windows Server 2025 x64 与 Ubuntu 24.04 x64 均已实测离线编辑和导出，另有无网卡 Debian 虚拟机实测。HarmonyOS NEXT 已构建，尚未在系统内运行。详见[测试记录](TESTING.md)。

| 目标 | 交付物 | 启动方式 |
| --- | --- | --- |
| Mac Apple Silicon | `Mermaid Desk.app` 或 `Mermaid-Desk-macOS-arm64.zip` | 本机直接打开应用。压缩包需先解压。本地临时签名，未做 Developer ID 签名和公证。 |
| Windows x64 | `Mermaid-Desk-Windows-x64.zip` | 完整解压，运行文件夹内的 `Mermaid Desk.exe`。未做代码签名。 |
| Linux x64 | `Mermaid-Desk-Linux-x64.tar.gz` | 在图形桌面中解压，执行 `./mermaid-desk/mermaid-desk`。需要系统支持 Electron 所用的图形库和沙箱。 |
| HarmonyOS NEXT | `Mermaid-Desk-HarmonyOS-unsigned.hap` | Release 工程及包均已生成。真机安装需要匹配的签名证书和 Profile，详见 [HarmonyOS 工程](harmony/README.md)。 |
| 浏览器 | `Mermaid Desk.html` | 在支持现代 Web API 的浏览器中直接打开此单文件，已用 Chrome 断网验证。保存会发起下载。 |

第一次打开会看到可编辑的中文流程图。点击「示例库」可切换图表，点击标题栏文件名可另存为、导入 Mermaid Live 的 pako/base64 链接或查看开源许可。链接导入只提取图表代码。桌面端可使用 ⌘ / Ctrl + N、O、S 和 Shift + S，滚轮缩放，拖动平移，双击空白画布适应窗口。窄屏使用「代码」和「预览」切换。可导出 SVG、PNG 或单独的 MMD 副本。

## 更新上游

日常开发直接克隆本仓库即可。官方 [Mermaid Live Editor](https://github.com/mermaid-js/mermaid-live-editor) 作为子模块锁定版本，构建使用随仓库提交的三个模块和本地补丁。初次运行同步命令才需要下载上游仓库。

- 在 GitHub 的 **Actions → Sync Mermaid Live Editor** 手动运行。有更新时会生成独立分支，审核后再合并。
- 在本地运行 `npm run upstream:sync` 拉取上游并应用补丁，再运行 `npm run upstream:check` 核对生成结果。不会自行提交或推送。
- 同步范围、依赖升级和冲突处理见[同步说明](vendor/live/README.md)。

## 文件与数据

- 桌面端原生打开 UTF-8 的 `.mmd`、`.mermaid`。保存会核对当前文档，另存为成功后绑定新的路径。只读文件请另存。拖入的文件、恢复的草稿与示例首次保存需选择位置。
- HarmonyOS 每次保存都通过系统选择器确认。请使用新文件名，客户端会拒绝向已有内容的文件写入。源码可保存为 `.mmd`、`.mermaid` 或 `.txt`。
- 独立 HTML 版保存时请求浏览器下载文件。请在下载完成后点击底部「确认已下载」。取消下载或继续编辑均会保留未保存状态。每个标签页分别保存草稿，刷新可恢复当前页。在「本地历史」中可以恢复其他标签页、上次会话和旧版的草稿。
- MMD 保存源码。预览配色、编辑器明暗模式等属于本机偏好。如需携带主题设置，在图表源码中使用 Mermaid YAML 文件头。
- 编辑器使用本机存储保留恢复草稿及最近的历史快照，历史最多 30 份，并受存储配额限制。历史面板可清空快照。正式保存文件仍需执行保存操作。
- 备份仅定义在 [web/backup.ts](web/backup.ts)，没有服务实现、账号、云 SDK 或上传任务。
- 随包提供 Mermaid、示例、编辑器、图标资源及 Worker。编辑器限制外部资源、远程图片、第三方脚本及页面跳转，图表应使用本地可解析的内容。已有语法错误时保留上次预览并禁止从旧预览导出图片。
- 文件读取上限 16 MiB，单图超过 500,000 字符时仍可保存源码，请拆分后预览或导出图片。复杂图的可用大小还取决于运行环境。PNG 优先以两倍尺寸绘制，同时限制长边与总像素。SVG 为普通节点和边标签提供纯文本回退。富文本与图标在部分阅读器中的显示可能有差异，需要固定外观时可使用 PNG。

## 开发

三套桌面包共用 Electron 主进程和预加载脚本，HarmonyOS 使用 ArkTS、ArkUI 与 ArkWeb。各端共用 TypeScript 编辑器、Mermaid.js 和 [Mermaid Live Editor 固定版本模块](vendor/live/README.md)。上游 MIT 许可随包提供。桌面编辑使用 Monaco，触屏使用 CodeMirror 6。应用只需本机资源，首次安装构建工具和依赖通常需要联网。

使用 Node.js 24 LTS 或 26 和 npm。当前开发机使用 Node.js 26.12.1。若工作区已安装依赖，可以跳过 npm ci。

```sh
npm ci
npm run check
npm test
npm run start
```

`npm run build` 同时生成桌面静态资源、HarmonyOS 的 rawfile 资源和独立 HTML。开发时在 `web/` 和 `desktop/` 修改源码。

```sh
# 当前主机的桌面包
npm run package

# 在 Apple Silicon Mac 上生成三份桌面包
npm run package -- all

# 在已配置 HarmonyOS SDK 的环境生成并核对未签名 HAP
bash harmony/build.sh --no-web
cp harmony/entry/build/default/outputs/default/entry-default-unsigned.hap release/Mermaid-Desk-HarmonyOS-unsigned.hap
```

打包脚本从 Electron 官方发布页获取运行时，按 npm 包提供的 SHA-256 核对。缓存目录为 `.cache/electron/`。HarmonyOS 工具链及缓存位于 `harmony/.toolchain/`，未纳入源码和分发包。

## 验证

```sh
npm run test:ui
npm run test:desktop
PACKAGED_APP="$PWD/release/Mermaid Desk.app/Contents/MacOS/Mermaid Desk" node tests/desktop.mjs
PACKAGED_APP="$PWD/release/Mermaid Desk.app/Contents/MacOS/Mermaid Desk" npm run test:stability
node harmony/tests/host.mjs
# 仅在四个平台均已从同一份源码重新构建后执行
node tests/release.mjs
```

早期发行包和本次编辑闪烁修复的测试范围见 [TESTING.md](TESTING.md)。如已生成校验清单，可在 release 目录运行 `shasum -a 256 -c SHA256SUMS`。

测试需要先构建对应产物。界面测试使用本机 Chrome 的空白配置。桌面端通用测试在临时目录读写真实文件，用模拟接口代替系统选择器和剪贴板。设置 `EVIDENCE_DIR` 可保留截图、导出物和运行报告。另有[无网卡 Linux 复测说明](tests/real-linux/README.md)。归档检查在 Mac 上运行，解压并验证三套桌面包、Mac 签名与四个平台的共享资源，同时生成 `release/SHA256SUMS`。详细范围参见 [验证记录](TESTING.md)。仓库中的手动触发工作流可在各桌面系统独立执行打包与客户端测试。
