# 在 Apple Silicon 上复测 Linux 发行包

这是独立的可选测试。使用预装 Linux Rosetta 的 Apple Silicon Mac、Swift、
Python 3.9+、GnuPG 和 macOS 虚拟化权限。准备阶段下载 Debian 12 的官方
InRelease、索引和软件包，校验签名与 SHA-256，不在宿主系统安装这些包。

在项目根目录执行。不要在 macOS 上运行 `init.sh`、`guest.sh` 或 `ui.py`。

```sh
set -e
cache=.cache/real-linux
mkdir -p "$cache"/input "$cache"/result "$cache"/modules
python3 tests/real-linux/fetch.py --fetch
python3 tests/real-linux/rootfs.py
swiftc -module-cache-path "$cache"/modules tests/real-linux/VM.swift -o "$cache"/VM
codesign -f -s - --entitlements tests/real-linux/VM.entitlements "$cache"/VM
cp tests/real-linux/guest.sh tests/real-linux/ui.py release/Mermaid-Desk-Linux-x64.tar.gz "$cache"/input/
(cd "$cache" && ./VM > boot.log 2>&1)
cat "$cache"/boot.log
grep -q '^Guest finished: 0' "$cache"/boot.log
```

虚拟机使用 4 GiB 内存、Debian ARM64 内核和 Xvfb，通过 Rosetta 执行发行包
内的 Linux x86-64 程序。虚拟机没有网卡，只有回环接口。它将 input 以只读
方式挂载，将截图、文件和 Electron 日志写入 result。以普通用户身份解压并
启动，保留 Electron 沙箱，禁用 GPU，使用虚拟机内的调试端口操作编辑器。
测试打开命令行传入的中文文档，在 Monaco 中输入后检查 SVG 更新和文件回读，
再用 xdotool 操作真实 GTK 对话框，分别保存并检查 SVG 和 PNG。脚本按 Xvfb 中
默认 GTK 主题的按钮位置点击 Save，若更换主题需核对 dialog-*.png 中的布局。
精简系统没有运行 D-Bus，Electron 会记录连接失败，日志位于 result/electron.log。
这项测试无法证明原生 x64 CPU、物理 GPU、完整桌面环境或 Wayland 兼容性。

复测时请以本次 boot.log 中的各项 PASS 和 Guest finished 为准。虚拟机正常
关机并不保证断言通过，失败时 result 中可能保留前次运行的文件。
