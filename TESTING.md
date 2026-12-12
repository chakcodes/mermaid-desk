# Mermaid Desk 验证记录

## 0.1.1 文件保护与导出修复

2026-12-12 验证。TypeScript、上游模块一致性检查和 25 项自动化测试通过。测试机保留的本次证据位于 `artifacts/0.1.1/`。

| 环境 | 结果与范围 |
| --- | --- |
| macOS arm64、Windows Server 2025 x64、Ubuntu 24.04.5 x64 | 在各系统启动 0.1.1 打包应用，使用独立配置、临时文件和离线页面。延迟选择、过期文档保存保护、另存后绑定、撤销关闭、SVG 和 PNG 导出、导出改名提示均通过。测试替代了系统对话框和剪贴板。 |
| Windows 和 Ubuntu 包校验 | 分别核对 73 和 72 个文件的 SHA-256，测试报告中的来源归档摘要与本地包一致。两端都未观察到外部页面请求。 |
| Debian 12 无网卡虚拟机 | 使用 Apple Silicon 和 Linux Rosetta 运行 x64 包，实际编辑、保存回读和 GTK 对话框导出 SVG、PNG 均通过。 |
| Mac 编辑稳定性 | 打包应用有效输入 150 帧、错误输入 152 帧，预览空白帧均为 0。仅测页面布局与预览，未测物理显示器。 |
| 独立 HTML | 82 个离线示例全部通过。验证双标签页草稿隔离、下载取消与确认、窗口缩小和横屏菜单。还检查了雷达图 PNG 边界、YAML 主题、Resvg 标签像素及超限时仅允许导出源码。 |
| HarmonyOS NEXT | 未签名 Release HAP 构建通过。测试覆盖非空目标保护、短写或同步失败、后缀校验。Chrome 触屏模拟加载 HAP 资源，验证 CRLF 文档粘贴 LF 内容后的行号及保存、导出、剪贴板和许可。尚未验证系统选择器、ArkWeb 或真机。 |

文件保护测试会缩短旧版前端超时的等待时间，延迟模拟选择器返回，再检查旧文档标识的写入被拒绝且磁盘内容未改变。另有只读文件、路径别名和外部修改回归。三套桌面包的 `app.asar` 完全一致，与 HAP 共用的前端资源逐字节相同。

## 0.1.0 历史记录

以下为历史验证记录。测试生成的截图、报告与导出文件保存在测试机的 `artifacts/` 目录，未纳入源码仓库。

验证日期为 2026-12-12。macOS、Windows 和 Linux 均已实际启动打包后的客户端，HarmonyOS NEXT 的系统运行结果待验。

## Mac 编辑闪烁修复

原版把 Mermaid 的临时 SVG 放在窗口的纵向布局里，异步计算图形时会挤压两侧面板。修复版使用独立隐藏容器测量，错误提示保留到语法恢复、清空或切换文档。以下数据来自同一 Mac 上两个打包版本的离线测试，使用临时配置，按屏幕刷新回调采样 DOM 高度，单位为 CSS 像素。

| 操作 | 修复前 `artifacts/mac-edit/before/layout.json` | 修复后 `artifacts/mac-edit/after/layout.json` |
| --- | --- | --- |
| 逐字修改有效流程图，触发 4 次渲染 | 编辑和预览区在 673 与 518 间跳变 | 149 帧内两侧均为 673 |
| 未闭合节点时再输入 3 个字符 | 154 帧中有 73 帧丢失旧预览提示，编辑区反复展开 | 153 帧内提示一直可见，编辑区为 486，预览区为 673 |
| 修复语法 | 恢复预览 | 保持旧图直到替换，正常显示最新节点并清除提示 |

[复测脚本](tests/edit-stability.mjs)同时在插入临时图形时检测布局。修复后测量节点均隐藏，未采到预览空白帧。这是布局回归测试，未测显示器或 GPU 硬件闪烁。修复版另通过 TypeScript、15 项自动化、82 个离线示例、Mac ZIP 解压验签和打包应用文件回归 `artifacts/mac-edit/package/report.json`。

本次只更新 Mac 包、独立 HTML 和源码。以下跨平台实测和四端资源一致性记录来自修复前的同批构建，Windows、Linux 和 HarmonyOS 的现有包未变更。

## 首批构建

| 检查 | 结果 | 范围 |
| --- | --- | --- |
| TypeScript 与静态构建 | 通过 | tsc、esbuild、单文件离线 HTML、桌面与 HarmonyOS 资源 |
| Node 自动化 | 15/15 | 7 项桌面文件和菜单，5 项 ArkTS 桥接，3 项本地历史与分享链接 |
| 无缓存离线 Chrome | 82/82 个示例生成 SVG | 另测编辑、纠错、失效预览禁止导出、草稿恢复、历史、主题、缩放、全屏、链接导入、MMD/SVG/PNG 下载、PNG 非空像素及触屏布局。本轮监听未记录外部页面请求或页面异常。未逐像素核对每个示例。 |
| 打包后的 Mac ARM64 应用 | 启动与操作通过 | Playwright 断网，临时用户配置，真实文件读写。覆盖启动带文件、中文、改动、保存与另存为、PNG/SVG 导出、图片剪贴板数据、未保存提醒与取消。文件对话框、系统剪贴板用替身，未覆盖真实系统交互。 |
| Windows Server 2025 Datacenter x64 | 启动与离线编辑通过 | 系统版本 10.0.26100。原生运行 EXE，测试了中文文件、保存、另存为、预览、SVG 和 PNG 导出及未保存提示。没有覆盖 Windows 10/11 消费版、SmartScreen 或物理显卡。 |
| Ubuntu 24.04.5 LTS x64 | 启动与离线编辑通过 | 直接运行 x86-64 ELF，使用 Xvfb 虚拟显示器。与 Windows 相同的断言全部通过。Playwright 在 Linux 上默认附加 `--no-sandbox`，保留沙箱的验证见下行。没有覆盖 Wayland 或物理显卡。 |
| Debian 12 ARM64 无网卡虚拟机 | 启动与真实 GTK 导出通过 | 直接解压交付的 Linux 压缩包，通过 Linux Rosetta 转译 x86-64，Xvfb、普通用户、保留沙箱、禁用 GPU。启动、编辑、保存回读、实际操作 GTK 对话框导出 SVG 和 PNG。精简系统没有 D-Bus，日志有对应连接警告。 |
| HarmonyOS NEXT | Release 编译和打包通过 | SDK 6.1.1 API 24，实际检查 manifest、ArkTS 字节码与四个共享资源。从 HAP 加载前端至 Chrome 触屏模式，经转译后的 ArkTS 桥接到模拟文件与剪贴板，验证中文编辑、打开、保存、导出和图片复制。未签名，未在 ArkWeb 真机或系统模拟器运行。 |
| 发布校验 | 通过 | Mac 本地 ad-hoc 签名，解压后严格验签通过。未做公证。各归档所含 Web 资源与构建结果逐字节比对。 |

## 桌面客户端实测

Windows 和 Ubuntu 在同一次 GitHub Actions 工作流中完成测试。运行器下载与发行包一致的官方 Electron，再根据归档中的差异数据还原可执行文件和 app.asar。启动前逐文件匹配从本地发行包生成的 SHA-256 清单，Windows 73 个文件、Linux 72 个文件全部通过。未在运行器重编译客户端。报告中的 archiveSha256 表示本地来源归档。

[共用脚本](tests/desktop.mjs)用空白用户目录和 Playwright 的 Electron 离线模式启动应用，验证 packaged 状态、平台、架构及 navigator.onLine。文件内容真实读写，通用测试中系统选择器、确认框与剪贴板使用替身。页面监听未捕获外部请求或页面异常。PNG 经解码及多色像素检查，已另行查看截图和导出图片。同次运行中两端均输出 880 × 188 的 PNG。测试机在准备和回收阶段有网络，整机无网卡测试见单独的 Debian 记录。

| 环境 | 证据 | 导出物 |
| --- | --- | --- |
| Windows x64 | 报告 `artifacts/desktop-ci/48965242721/win32/report.json` · 编辑截图 `artifacts/desktop-ci/48965242721/win32/edit.png` | SVG `artifacts/desktop-ci/48965242721/win32/export.svg` · PNG `artifacts/desktop-ci/48965242721/win32/export.png` |
| Ubuntu x64 | 报告 `artifacts/desktop-ci/48965242721/linux/report.json` · 编辑截图 `artifacts/desktop-ci/48965242721/linux/edit.png` | SVG `artifacts/desktop-ci/48965242721/linux/export.svg` · PNG `artifacts/desktop-ci/48965242721/linux/export.png` |
| Debian 虚拟机 | 日志 `artifacts/real-linux/boot.log` · GTK 对话框 `artifacts/real-linux/dialog-png.png` · [复测步骤](tests/real-linux/README.md) | SVG `artifacts/real-linux/export.svg` · PNG `artifacts/real-linux/export.png` |
| macOS ARM64 | 报告 `artifacts/real-mac/report.json` · 编辑截图 `artifacts/real-mac/edit.png` | SVG `artifacts/real-mac/export.svg` · PNG `artifacts/real-mac/export.png` |

### Windows 原生对话框与系统剪贴板

独立测试的 3 项断言全部通过。测试在一次性 Windows Server 2025 环境中运行，使用系统剪贴板并由 Windows Forms 读回图片。测试通过已核对的 Electron 主进程定位真实保存窗口，接受应用建议的中文文件名。脚本记录系统选择器的返回值，从返回路径读回 SVG（10,778 字节）和 PNG（14,412 字节），并将结果复制到证据目录。未验证手动切换目标目录或修改建议文件名。

运行报告 `artifacts/desktop-ci/48966559223/windows-native/native.json` · 客户端截图 `artifacts/desktop-ci/48966559223/windows-native/native.png` · 剪贴板图片 `artifacts/desktop-ci/48966559223/windows-native/clipboard.png` · 导出 SVG `artifacts/desktop-ci/48966559223/windows-native/离线图.svg` · 导出 PNG `artifacts/desktop-ci/48966559223/windows-native/离线图.png`

早期补充测试出现过超时及自动化失败。定位到启动器进程号与 Electron 主进程号不同，且文件名控件不支持原脚本的自动化读写方式。调整测试脚本后通过，未改变客户端发行包。各次任务记录按运行编号保留在 `artifacts/desktop-ci/`，复测脚本为 [native.mjs](tests/windows/native.mjs) 和 [native.ps1](tests/windows/native.ps1)，仅允许在临时 GitHub 托管 Windows 环境执行。

## HarmonyOS 待验范围

HDC 未列出设备，未发现已安装的系统镜像。未接受新许可或创建模拟器。已准备[专用环境启动脚本](tests/real-harmony/smoke.mjs)，当前仅做语法检查。ArkWeb、输入法、文件选择器和系统剪贴板仍需在已有授权的测试环境验证。

## 浏览器界面截图（本地）

桌面亮色 `artifacts/desktop.png` · 桌面暗色 `artifacts/dark.png` · 触屏代码 `artifacts/phone-code.png` · 触屏预览 `artifacts/phone-preview.png`

截图来自本机 Chrome 的离线模式。触屏截图使用 390 × 844 的模拟视口。
