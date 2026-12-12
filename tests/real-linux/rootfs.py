"""Build a throwaway Linux root in a newc archive; don't unpack .debs onto macOS."""
from pathlib import Path
import hashlib, gzip, tarfile, json, io, os, subprocess, stat

cache=Path('.cache/real-linux')
packages=cache/'deb'
archive=gzip.open(cache/'initrd.gz','wb',compresslevel=1)
included=set()
def add(name, mode, data=b'', major=0, minor=0):
    name=name.strip('/')
    if not name or name in included: return
    if '/' in name: add(name.rsplit('/',1)[0],stat.S_IFDIR|0o755)
    included.add(name)
    filename=name.encode()+b'\0'
    fields=[len(included),mode,0,0,1,0,len(data),0,0,major,minor,len(filename),0]
    head=b'070701'+''.join('%08x'%n for n in fields).encode()+filename
    archive.write(head+b'\0'*(-len(head)%4)+data+b'\0'*(-len(data)%4))
for d in 'sys proc dev tmp run etc var root bin sbin lib lib64 opt rosetta input result usr/bin usr/sbin'.split():
    add(d,stat.S_IFDIR|0o755)
add('dev/console',stat.S_IFCHR|0o600,major=5,minor=1)
add('dev/null',stat.S_IFCHR|0o666,major=1,minor=3)
add('init',stat.S_IFREG|0o755,Path('tests/real-linux/init.sh').read_bytes())
add('bin/sh',stat.S_IFLNK|0o777,b'busybox')
add('etc/passwd',stat.S_IFREG|0o644,b'root:x:0:0:Linux guest:/root:/bin/sh\neditor:x:1000:1000:Mermaid user:/home/editor:/bin/sh\n')
add('etc/group',stat.S_IFREG|0o644,b'root:x:0:\neditor:x:1000:\n')
add('etc/hosts',stat.S_IFREG|0o644,b'127.0.0.1 localhost linux-test\n')
add('etc/machine-id',stat.S_IFREG|0o644,b'74a68cf23a1148f1bc45fa328b817ac4\n')
modules='virtio_pci_modern_dev virtio_pci_legacy_dev virtio_pci virtio_mmio virtio_console virtio-rng fuse virtiofs binfmt_misc'.split()
for name,sha in json.loads((packages/'manifest.json').read_text()).items():
    path=packages/name
    if hashlib.sha256(path.read_bytes()).hexdigest()!=sha: raise ValueError(name)
    files=subprocess.check_output(['ar','t',path]).decode().splitlines()
    data=next(x for x in files if x.startswith('data.tar'))
    payload=subprocess.check_output(['ar','p',path,data])
    archive_in=tarfile.open(fileobj=io.BytesIO(payload),mode='r:*')
    for item in archive_in:
        label=item.name.removeprefix('./').strip('/')
        if label.startswith('boot/vmlinuz'):
            kernel=archive_in.extractfile(item).read()
            if kernel.startswith(b'\x1f\x8b'): kernel=gzip.decompress(kernel)
            (cache/'Image').write_bytes(kernel)
            print('Kernel header',kernel[:8].hex(),kernel[56:60])
            continue
        if label.startswith(('usr/share/man/','usr/share/doc/','usr/share/locale/','usr/share/info/','usr/share/lintian/')): continue
        if label.startswith('lib/modules/'):
            if Path(label).stem not in modules: continue
            label='mods/'+Path(label).name
        if item.isdir(): add(label,stat.S_IFDIR|0o755)
        elif item.issym(): add(label,stat.S_IFLNK|0o777,item.linkname.encode())
        elif item.isfile() or item.islnk(): add(label,stat.S_IFREG|(item.mode & 0o777),archive_in.extractfile(item).read())
add('TRAILER!!!',0)
archive.close()
print('initramfs',len(included),'files')
