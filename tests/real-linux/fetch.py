"""Download only SHA-256 checked Debian packages for the isolated guest."""
from pathlib import Path
from concurrent.futures import ThreadPoolExecutor
import hashlib, lzma, re, subprocess, sys, json

cache = Path('.cache/real-linux/deb').resolve()
cache.mkdir(parents=True,exist_ok=True)
repository='https://deb.debian.org/debian/'
def sha(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()

def get(url, target, digest=None):
    if target.exists() and (not digest or digest == sha(target)):
        return
    tmp = target.with_suffix(target.suffix+'.part')
    subprocess.run(['curl','-fsSL','--proto','=https','--retry','2','--max-time','180',url,'-o',tmp], check=True)
    if digest and sha(tmp) != digest:
        raise ValueError(f'Checksum mismatch: {target.name}')
    tmp.replace(target)
    print('Downloaded',target.name,flush=True)

def verify():
    key = cache/'archive-key-12.asc'
    get('https://ftp-master.debian.org/keys/archive-key-12.asc', key)
    group=cache/'gnupg'
    group.mkdir(mode=0o700,exist_ok=True)
    subprocess.run(['gpg','--batch','--yes','--homedir',group,'--dearmor','-o',key.with_suffix('.gpg'),key],check=True)
    release=cache/'InRelease'
    get(repository+'dists/bookworm/InRelease',release)
    check=subprocess.run(['gpgv','--homedir',group,'--keyring',key.with_suffix('.gpg'),'--status-fd','1',release],
        text=True,capture_output=True)
    # InRelease may also be signed by a newer Debian key. Require the pinned Bookworm key.
    if not re.search(r'^\[GNUPG:\] VALIDSIG [^\n]+ B8B80B5B623EAB6AD8775C45B7C5D7D6350947F8$',check.stdout,re.M):
        raise ValueError('Missing Debian 12 signature')
    return release.read_text()

def index(arch, release):
    name = f'main/binary-{arch}/Packages.xz'
    digest = re.search(r'^ ([0-9a-f]{64}) +\d+ '+re.escape(name)+'$',release,re.M)[1]
    path=cache/(arch+'.xz')
    get(repository+'dists/bookworm/'+name, path, digest)
    result={}
    for package in lzma.open(path,'rt').read().split('\n\n'):
        record = dict(re.findall(r'^(Package|Filename|SHA256|Depends|Pre-Depends|Size): (.*)$',package,re.M))
        if record:
            result[record['Package']]=record
    return result

def collect(db, start):
    seen=set()
    walk=start.split()
    while walk:
        key=walk.pop()
        if key in seen: continue
        seen.add(key)
        entry = db[key]
        yield entry
        # Guest userspace only needs directly invoked programs and shared libraries.
        # Never run package-maintainer scripts or install into a host prefix.
        if key.startswith('linux-image-'): continue
        for field in ['Depends','Pre-Depends']:
            for dep in entry.get(field,'').split(','):
                name=dep.strip().split(' ')[0].split(':')[0]
                if (name.startswith('lib') or name == 'zlib1g') and name in db and not name.endswith(('-bin','-dev')):
                    walk.append(name)

def grab(entry):
    get(repository+entry['Filename'],cache/Path(entry['Filename']).name,entry['SHA256'])

if __name__=='__main__':
    release=verify()
    packages={}
    for arch,start in [
        ('arm64', '''busybox-static linux-image-arm64 x11-xkb-utils xkb-data xvfb xdotool x11-common
            python3.11 python3.11-minimal python3-websocket libglib2.0-bin gsettings-desktop-schemas
            fonts-wqy-zenhei fonts-dejavu-core fontconfig fontconfig-config shared-mime-info
            libglib2.0-data libgtk-3-common hicolor-icon-theme xserver-common x11-utils'''),
        ('amd64','''libgtk-3-0 libasound2 libatk1.0-0 libatk-bridge2.0-0 libcups2 libdrm2 libgbm1
            libnss3 libxss1 libxtst6 libxshmfence1 libxkbcommon0 libxcomposite1 libxrandr2
            libxdamage1 libxfixes3 libx11-xcb1 libxext6 libxcb1 libxrender1 libxi6 libcurl4
            libstdc++6 libatspi2.0-0 libnotify4 libsecret-1-0 libxkbfile1 libxinerama1
            libxkbcommon-x11-0 libnspr4 libdbus-1-3''')]:
        db=index(arch,release)
        if arch=='arm64':
            start+=' '+db['linux-image-arm64']['Depends'].split()[0]
        for entry in collect(db,start):
            packages[Path(entry['Filename']).name]=entry
    print(f"{len(packages)} packages, {sum(int(p['Size']) for p in packages.values()) // 1048576} MiB",flush=True)
    (cache/'manifest.json').write_text(json.dumps({name:entry['SHA256'] for name,entry in sorted(packages.items())},indent=2))
    if '--fetch' in sys.argv:
        with ThreadPoolExecutor(8) as workers:
            list(workers.map(grab,packages.values()))
