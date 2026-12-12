#!/bin/sh
set -e
export PATH=/usr/bin:/bin:/usr/sbin:/sbin LANG=C.UTF-8 LC_ALL=C.UTF-8 DISPLAY=:99
export GSETTINGS_BACKEND=memory NO_AT_BRIDGE=1 GDK_BACKEND=x11 GTK_USE_PORTAL=0
export XDG_RUNTIME_DIR=/run/user/1000
ls -l /rosetta
cat /proc/sys/fs/binfmt_misc/rosetta
cat /proc/net/dev
sha256sum /input/Mermaid-Desk-Linux-x64.tar.gz
su -p editor -c 'tar -C /home/editor -xzf /input/Mermaid-Desk-Linux-x64.tar.gz'
echo 'Extracted'
/lib64/ld-linux-x86-64.so.2 --list /home/editor/mermaid-desk/mermaid-desk | grep 'not found' || true
[ -x /usr/lib/aarch64-linux-gnu/glib-2.0/glib-compile-schemas ] && /usr/lib/aarch64-linux-gnu/glib-2.0/glib-compile-schemas /usr/share/glib-2.0/schemas
[ -x /usr/bin/glib-compile-schemas ] && glib-compile-schemas /usr/share/glib-2.0/schemas
update-mime-database /usr/share/mime
/usr/lib/x86_64-linux-gnu/gdk-pixbuf-2.0/gdk-pixbuf-query-loaders --update-cache
fc-match sans
python3.11 -c 'import json,websocket; print("Test harness available")'
Xvfb :99 -screen 0 1366x900x24 -nolisten tcp -ac -noreset &
sleep 1
xdpyinfo | grep dimensions
echo 'flowchart LR
    A[启动] --> B{联网状态}
    B -->|离线| C[编辑图表]
    C --> ENDPOINT' >/home/editor/smoke.mmd
chown editor:editor /home/editor/smoke.mmd
cd /home/editor
su -p editor -c 'export HOME=/home/editor USER=editor; /home/editor/mermaid-desk/mermaid-desk --disable-gpu --remote-debugging-port=9230 --user-data-dir=/home/editor/profile --ozone-platform=x11 /home/editor/smoke.mmd' > /tmp/electron.log 2>&1 &
sleep 7
tail -50 /tmp/electron.log
xdotool search --name . getwindowname %@ || true
trap 'cp /tmp/electron.log /result/electron.log' EXIT
python3.11 -u /input/ui.py
