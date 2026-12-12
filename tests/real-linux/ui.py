"""Run in the disposable Debian guest. Talk to the local Electron renderer."""
import base64, json, time, subprocess, urllib.request, websocket
from pathlib import Path

out = Path('/result')
doc = Path('/home/editor/smoke.mmd')
before = doc.read_text()
def until(description, check, seconds=20):
    deadline = time.monotonic() + seconds
    while time.monotonic() < deadline:
        value = check()
        if value:
            return value
        time.sleep(.2)
    raise TimeoutError(description)

def target():
    try:
        with urllib.request.urlopen('http://127.0.0.1:9230/json/list', timeout=2) as response:
            return next((item for item in json.load(response) if item['url'] == 'mermaid://editor/index.html'), None)
    except OSError:
        return None

page = until('desktop renderer', target)
ws = websocket.create_connection(page['webSocketDebuggerUrl'], suppress_origin=True, timeout=12)
seq = 0
def cdp(method, **kwargs):
    global seq
    seq += 1
    ws.send(json.dumps(dict(id=seq, method=method, params=kwargs)))
    while True:
        data = json.loads(ws.recv())
        if data.get('id') == seq:
            if 'error' in data:
                raise RuntimeError(data)
            return data['result']

def js(expression):
    result = cdp('Runtime.evaluate', expression=expression, returnByValue=True)
    if 'exceptionDetails' in result:
        raise RuntimeError(result)
    return result['result'].get('value')

def capture(name):
    data = cdp('Page.captureScreenshot', format='png')['data']
    (out / (name + '.png')).write_bytes(base64.b64decode(data))

def wait_for_svg(label):
    until('rendered label ' + label, lambda: js(
        f'document.querySelector("#drawing svg")?.textContent.includes({json.dumps(label)})'))

def click(selector):
    xy = js(f'''(() => {{
        const rect = document.querySelector({json.dumps(selector)}).getBoundingClientRect()
        return {{x:rect.x + 10, y:rect.y + rect.height / 2}}
    }})()''')
    for event in ['mousePressed', 'mouseReleased']:
        cdp('Input.dispatchMouseEvent', type=event, button='left', clickCount=1, **xy)

print('User agent:', js('navigator.userAgent'))
wait_for_svg('ENDPOINT')
assert js('document.querySelector("#filename").innerText') == 'smoke.mmd'
assert js('window.mermaidNative.platform') == 'desktop'
assert js('!!document.querySelector("#editor .monaco-editor")')
assert js('document.querySelector("#drawing svg").textContent.includes("启动")')
print('PASS: CLI open, Monaco and Chinese SVG')
capture('launch')
click('#editor .monaco-editor .view-lines .view-line:nth-child(4)')
for event in ['keyDown', 'keyUp']:
    cdp('Input.dispatchKeyEvent', type=event, key='End', code='End', windowsVirtualKeyCode=35)
cdp('Input.insertText', text='2')
wait_for_svg('ENDPOINT2')
assert js('!document.querySelector("#dirty").hidden')
click('#save')
until('save', lambda: js('document.querySelector("#dirty").hidden'))
assert doc.read_text().rstrip() == before.rstrip() + '2'
(out / 'saved.mmd').write_bytes(doc.read_bytes())
capture('edit')
print('PASS: edit, SVG redraw, save and file readback')

def xdo(*args):
    return subprocess.run(['xdotool', *args], text=True, stdout=subprocess.PIPE,
                          check=False, timeout=5).stdout.strip()

def gtk_dialog():
    for window in xdo('search', '--onlyvisible', '--maxdepth', '1', '--name', '.*').splitlines():
        props = subprocess.run(['xprop', '-id', window, '_NET_WM_NAME', '_NET_WM_WINDOW_TYPE'],
                               text=True, stdout=subprocess.PIPE, timeout=3).stdout
        if '_NET_WM_WINDOW_TYPE_DIALOG' in props or '导出图片' in props:
            print('Native dialog:', props.strip())
            return window

def capture_x11(name):
    # Include the GTK dialog, which lives outside the Chromium renderer.
    import ctypes as c, struct, zlib
    x = c.CDLL('libX11.so.6')
    x.XOpenDisplay.restype = x.XGetImage.restype = c.c_void_p
    display = c.c_void_p(x.XOpenDisplay(None))
    w, h = 1366, 900
    img = x.XGetImage(display, x.XDefaultRootWindow(display), 0, 0, w, h, -1, 2)
    data = c.string_at(c.c_void_p.from_address(img + 16).value, w*h*4)
    rgb = bytearray(w*h*3)
    for channel in range(3):
        rgb[channel::3] = data[2-channel::4]
    def chunk(tag, payload):
        return struct.pack('>I', len(payload)) + tag + payload + struct.pack('>I', zlib.crc32(tag + payload))
    rows = b''.join(b'\0' + rgb[i:i+w*3] for i in range(0, len(rgb), w*3))
    (out / name).write_bytes(b'\x89PNG\r\n\x1a\n' + chunk(b'IHDR', struct.pack('>IIBBBBB', w,h,8,2,0,0,0))
        + chunk(b'IDAT', zlib.compress(rows)) + chunk(b'IEND', b''))
    x.XDestroyImage(c.c_void_p(img))
    x.XCloseDisplay(display)

for fmt in ['svg', 'png']:
    dest = doc.parent / ('export.' + fmt)
    click('#export')
    click('#' + fmt)
    time.sleep(1.5)
    dialog = until('GTK export dialog', gtk_dialog, 6)
    xdo('windowfocus', '--sync', dialog)
    xdo('key', 'ctrl+l')
    xdo('key', 'ctrl+a')
    xdo('type', '--delay', '30', dest.name)
    time.sleep(.4)
    capture_x11('dialog-' + fmt + '.png')
    geometry = dict(line.split('=', 1) for line in xdo('getwindowgeometry', '--shell', dialog).splitlines())
    xdo('mousemove', '--window', dialog, str(int(geometry['WIDTH']) - 48), str(int(geometry['HEIGHT']) - 24))
    xdo('click', '1')
    until(fmt + ' file saved by GTK dialog', dest.exists, 8)
    content = dest.read_bytes()
    if fmt == 'svg':
        assert '<svg' in content.decode() and 'ENDPOINT2' in content.decode()
    else:
        assert content.startswith(b'\x89PNG\r\n\x1a\n') and len(content) > 1000
    (out / dest.name).write_bytes(content)
    print('PASS: native export', fmt, len(content), 'bytes')
ws.close()
