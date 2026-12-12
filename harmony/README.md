# Mermaid Desk · HarmonyOS

本目录是 HarmonyOS NEXT 的 Stage 模型应用，使用 ArkTS、ArkUI 和 ArkWeb。面向手机、平板和二合一设备，兼容版本从 HarmonyOS 5.0.0（API 12）开始。目标 SDK 为 6.1.1（API 24）。最低版本来自项目声明，尚未覆盖所有版本的设备测试。

## 构建

在仓库根目录安装前端依赖。构建机需要 Node.js、JDK 和 [HarmonyOS 命令行工具](https://developer.huawei.com/consumer/cn/download/)。本项目已用 macOS arm64 版 Command Line Tools 6.1.1.280 和 JDK 21 编译。工具不随源码分发。

```sh
npm ci
export COMMANDLINE_TOOL_DIR="/path/to/command-line-tools"
bash harmony/build.sh
```

已配置好 `ohpm`、`hvigorw` 和 SDK 环境时，可以省略 `COMMANDLINE_TOOL_DIR`。脚本也能识别本地 `harmony/.toolchain/command-line-tools`。首次执行需要获取构建依赖。运行客户端时无须这些工具。

运行 `npm run build` 会同时生成 `web-dist/` 和 `harmony/entry/src/main/resources/rawfile/web/`。已运行此命令时可以直接执行 `bash harmony/build.sh --no-web`。若使用 DevEco Studio，先运行前端构建，再用 IDE 打开 `harmony/`。

默认生成 `harmony/entry/build/default/outputs/default/entry-default-unsigned.hap`。脚本会检查发布模式、ArkTS 字节码，以及包中的 HTML、JS、CSS 和许可证是否与本次 Web 构建逐字节一致。

该包未签名。按[华为安装说明](https://developer.huawei.com/consumer/cn/doc/App/agc-help-releasefaq-0000001110342644/)，模拟器可使用未签名包。真机调试需要匹配应用标识和设备 UDID 的调试证书与 Profile。正式发布另需发布签名。仓库中不含签名材料。

## 离线工作方式

- ArkWeb 采用[华为本地资源拦截方案](https://developer.huawei.com/consumer/cn/doc/HarmonyOS-Guides/web-cross-origin/)。`https://mermaid-desk.invalid/index.html` 是虚拟入口，四项资源直接从 HAP 读取，无需 DNS、外部服务器或历史缓存。
- JS 桥仅允许编辑器入口请求打开、保存、导出及复制图片。文件选择器返回的 URI 只在应用侧使用。每次保存都由系统选择器确认位置。可打开 UTF-8 的 `.mmd`、`.mermaid` 和 `.txt`，文档上限为 16 MiB。图片经系统剪贴板仅在本机复制。
- 保存或导出时请选择新文件名。应用先检查系统返回的文件扩展名，只向空文件写入。目标已有内容时会请你换名，避免覆盖原件。写入或同步失败后会尝试将目标恢复为空文件。如果收到文件可能不完整的提示，请保留当前文档并另存。
- Web 页面处理草稿、历史记录及渲染。未接入远程备份。

## 检验

在仓库根目录执行。第二项依赖应用构建产物和 Google Chrome，使用临时浏览器配置。

```sh
node --test harmony/tests/bridge.test.mjs
node harmony/tests/host.mjs
```

第一项对实际 ArkTS 桥逻辑做转译测试，覆盖 URL 限制、短读写、取消、非空文件保护、写入失败清理、后缀校验及图片复制。第二项把 HAP 中的资源加载到离线触屏模式的 Chromium，使用内存文件和剪贴板验证中文编辑、CRLF 文档粘贴多行 LF 文本、预览、保存、SVG 与 PNG 导出和许可证查看。系统选择器、真实剪贴板、原生确认弹窗、软键盘及 ArkWeb 的兼容性仍需设备或系统模拟器验证。

## 已有设备的启动检查（待验）

仅在已获授权且已通过 HDC 连接的专用测试设备上运行。脚本不会接受协议、下载镜像、签名或覆盖已有的同包名应用。它会安装并保留测试应用，截取设备屏幕并在本机保存 UI 树，请使用没有个人信息的独立环境。

```sh
# 在项目根目录执行，HDC 可设为 hdc 可执行文件的绝对路径
node tests/real-harmony/smoke.mjs <HDC目标标识> [适用的HAP文件路径]
```

默认使用 release 下的未签名 HAP。成功判据包括进程存活、界面截图、渲染状态和示例节点。ArkWeb 未向 UiTest 暴露文本时会报未确认，须查验截图。结果保存在 `artifacts/real-harmony/` 的独立子目录。此项只测安装、启动和初始预览，断网编辑与导出还需另行实测。
