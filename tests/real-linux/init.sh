#!/bin/busybox sh
export PATH=/bin:/sbin:/usr/bin:/usr/sbin
/bin/busybox --install -s /bin
mount -t devtmpfs devtmpfs /dev
mount -t proc proc /proc
mount -t sysfs sysfs /sys
for mod in virtio_pci_modern_dev virtio_pci_legacy_dev virtio_pci virtio_mmio virtio_console virtio-rng fuse virtiofs binfmt_misc; do
    insmod /mods/$mod.ko
done
sleep 1
exec >/dev/hvc0 2>&1
echo "Linux guest"
uname -a
mount -t virtiofs input /input
mount -t virtiofs result /result
mount -t virtiofs rosetta /rosetta
mount -t binfmt_misc binfmt_misc /proc/sys/fs/binfmt_misc
echo ':rosetta:M::\x7fELF\x02\x01\x01\x00\x00\x00\x00\x00\x00\x00\x00\x00\x02\x00\x3e\x00:\xff\xff\xff\xff\xff\xff\xff\x00\xff\xff\xff\xff\xff\xff\xff\xff\xfe\xff\xff\xff:/rosetta/rosetta:OCF' >/proc/sys/fs/binfmt_misc/register
mkdir -p /dev/shm /dev/pts /var/tmp /var/log /home/editor /run/user/1000
mount -t devpts devpts /dev/pts
mount -t tmpfs -o mode=1777,size=512M tmpfs /dev/shm
chmod 1777 /tmp /var/tmp
chown -R 1000:1000 /home/editor /run/user/1000
chmod 700 /run/user/1000
ip link set lo up
hostname linux-test
sh /input/guest.sh
echo "Guest finished: $?"
sync
poweroff -f
