#!/usr/bin/env python3
"""Glint CLI: run it inside a film project (the folder with film.html + film.json).

  python <skill>/scripts/glint.py new <dir> --kind list|launch|loop|ident [--format 4:5] [--seconds 30]
  python <skill>/scripts/glint.py doctor
  python <skill>/scripts/glint.py still 2.5 [--n 16] [--res 1x] [--query debug=1]
  python <skill>/scripts/glint.py stills 0,1.5,3,6 [--n 4] [--res half]
  python <skill>/scripts/glint.py preview [--res half] [--sub 1]
  python <skill>/scripts/glint.py sheet --from 20 --to 23 --fps 10      (motion / WOW sheets)
  python <skill>/scripts/glint.py seam                                  (last 8 + first 8 frames of a loop)
  python <skill>/scripts/glint.py time                                  (s/frame at film.json render settings)
  python <skill>/scripts/glint.py final [--chunks DIR] [--fresh]
  python <skill>/scripts/glint.py encode [--chunks DIR]
  python <skill>/scripts/glint.py events | sound | mux | check [out/film.mp4] [--no-audio]
  python <skill>/scripts/glint.py ffmpeg <args...>                      (the bundled ffmpeg)

Needs Python 3.10+, numpy, pillow, playwright (+ its chromium), imageio-ffmpeg or ffmpeg on PATH.
"""
import argparse
import base64
import hashlib
import http.server
import json
import math
import os
import platform
import re
import shutil
import subprocess
import sys
import threading
import time
import urllib.parse
from pathlib import Path

SKILL = Path(__file__).resolve().parent.parent
ENGINE, TEMPLATE, SOUND = SKILL / 'engine', SKILL / 'template', SKILL / 'sound'
FORMATS = {'4:5': (1440, 1800), '16:9': (1920, 1080), '9:16': (1080, 1920), '1:1': (1440, 1440)}
RES = {'half': .5, '1x': 1.0, '1.5x': 1.5, '2x': 2.0}
SOFTWARE = ('swiftshader', 'llvmpipe', 'softpipe', 'software rasterizer', 'microsoft basic render')
PIP_FIX = f'"{sys.executable}" -m pip install numpy scipy pillow playwright imageio-ffmpeg'
PW_FIX = f'"{sys.executable}" -m playwright install chromium'


class FilmError(RuntimeError):
    pass


def die(msg, code=1):
    print('ERROR:', msg, file=sys.stderr)
    sys.exit(code)


def log(*a):
    print(*a, flush=True)


# ============================================================ project + tools
def project():
    return Path(ARGS.project).resolve() if getattr(ARGS, 'project', None) else Path.cwd()


def load_cfg(proj=None):
    p = (proj or project()) / 'film.json'
    if not p.exists():
        die(f'no film.json in {p.parent} (run this inside a film project, or make one: glint.py new <dir>)')
    cfg = json.loads(p.read_text(encoding='utf-8'))
    cfg.setdefault('fps', 60)
    cfg.setdefault('render', {})
    return cfg


def out_dir(sub=''):
    d = project() / 'out' / sub
    d.mkdir(parents=True, exist_ok=True)
    return d


def ffmpeg_bin(required=True):
    try:
        import imageio_ffmpeg
        return imageio_ffmpeg.get_ffmpeg_exe()
    except Exception:
        pass
    p = shutil.which('ffmpeg')
    if p or not required:
        return p
    die('ffmpeg not found. Fix: ' + PIP_FIX + '  (or install ffmpeg on PATH)')


def res_scale(res):
    if res in RES:
        return RES[res]
    try:
        return float(res.rstrip('x'))
    except ValueError:
        die(f'bad --res {res} (half, 1x, 1.5x, 2x)')


# ============================================================ local server (127.0.0.1, free port; /engine/ falls back to the skill's engine)
class Server:
    def __init__(self, root):
        root = Path(root).resolve()

        class H(http.server.SimpleHTTPRequestHandler):
            extensions_map = {**http.server.SimpleHTTPRequestHandler.extensions_map, '.js': 'text/javascript', '.mjs': 'text/javascript', '.json': 'application/json',
                              '.html': 'text/html', '.wasm': 'application/wasm', '.woff2': 'font/woff2', '.woff': 'font/woff', '.ttf': 'font/ttf', '.otf': 'font/otf',
                              '.png': 'image/png', '.jpg': 'image/jpeg', '.glb': 'model/gltf-binary', '.gltf': 'model/gltf+json', '.hdr': 'application/octet-stream'}

            def __init__(self, *a, **k):
                super().__init__(*a, directory=str(root), **k)

            def translate_path(self, path):
                p = super().translate_path(path)
                if not os.path.exists(p):
                    rel = urllib.parse.unquote(path.split('?', 1)[0].split('#', 1)[0]).lstrip('/')
                    if rel.startswith('engine/'):
                        alt = (ENGINE / rel[len('engine/'):]).resolve()
                        if alt.is_file() and ENGINE.resolve() in alt.parents:
                            return str(alt)
                return p

            def do_POST(self):   # frames from window.grabTo(): raw RGBA, kept until the CLI takes them
                n = int(self.headers.get('Content-Length', 0))
                data = self.rfile.read(n)
                with srv.lock:
                    srv.frames[self.path] = data
                self.send_response(204)
                self.end_headers()

            def end_headers(self):
                self.send_header('Cache-Control', 'no-store')
                super().end_headers()

            def log_message(self, *a):
                pass

            def handle(self):
                try:
                    super().handle()
                except (ConnectionResetError, BrokenPipeError):
                    pass

        srv = self
        self.frames, self.lock = {}, threading.Lock()
        self.httpd = http.server.ThreadingHTTPServer(('127.0.0.1', 0), H)
        self.httpd.daemon_threads = True
        self.port = self.httpd.server_address[1]
        self.thread = threading.Thread(target=self.httpd.serve_forever, daemon=True)
        self.thread.start()
        global SRV
        SRV = self

    def url(self, path):
        return f'http://127.0.0.1:{self.port}/{path}'

    def close(self):
        self.httpd.shutdown()
        self.httpd.server_close()


# ============================================================ browser on the GPU
def flag_sets():
    base = ['--ignore-gpu-blocklist', '--enable-gpu', '--disable-gpu-driver-bug-workarounds', '--force-color-profile=srgb']
    s = platform.system()
    if s == 'Windows':
        return [base + ['--use-angle=d3d11'], base + ['--use-angle=gl']]
    if s == 'Darwin':
        return [base + ['--use-angle=metal'], base + ['--use-angle=gl']]
    return [base + ['--use-angle=vulkan', '--enable-features=Vulkan'], base + ['--use-gl=angle', '--use-angle=gl'], base + ['--use-gl=egl']]


PROBE_JS = """() => { const c = document.createElement('canvas'); const g = c.getContext('webgl2'); if (!g) return 'NO_WEBGL2';
  const e = g.getExtension('WEBGL_debug_renderer_info'); return e ? g.getParameter(e.UNMASKED_RENDERER_WEBGL) : g.getParameter(g.RENDERER); }"""


def is_software(name):
    n = (name or '').lower()
    return any(k in n for k in SOFTWARE) or n == 'no_webgl2'


class Browser:
    """Playwright Chromium with the GPU switch for this OS. Refuses software WebGL unless allow_cpu."""

    def __init__(self, allow_cpu=False, quiet=False):
        try:
            from playwright.sync_api import sync_playwright
        except ImportError:
            die('playwright is missing. Fix: ' + PIP_FIX + ' && ' + PW_FIX)
        self.allow_cpu, self.quiet = allow_cpu, quiet
        self.pw = sync_playwright().start()
        self.browser, self.flags, self.gpu = None, None, None
        tried = []
        for fl in flag_sets():
            try:
                b = self.pw.chromium.launch(headless=True, args=fl)
            except Exception as e:
                msg = str(e).splitlines()[0]
                if 'Executable doesn' in msg or 'playwright install' in msg:
                    self.pw.stop()
                    die('Playwright Chromium is not installed. Fix: ' + PW_FIX)
                tried.append((fl[-1], 'launch failed: ' + msg[:120]))
                continue
            p = b.new_page()
            name = p.evaluate(PROBE_JS)
            p.close()
            if not is_software(name):
                self.browser, self.flags, self.gpu = b, fl, name
                break
            tried.append((fl[-1], name))
            b.close()
        if self.browser is None:
            if not allow_cpu:
                self.pw.stop()
                die('no GPU WebGL2 found (tried: ' + '; '.join(f'{a} -> {b}' for a, b in tried) + '). Update the GPU driver, or pass --allow-cpu for a slow software preview.')
            self.flags = flag_sets()[0] + ['--enable-unsafe-swiftshader']
            self.browser = self.pw.chromium.launch(headless=True, args=self.flags)
            p = self.browser.new_page()
            self.gpu = p.evaluate(PROBE_JS)
            p.close()
            log('WARNING: software WebGL (' + self.gpu + '): slow, previews only')
        if not quiet:
            log('GPU:', self.gpu)

    def relaunch(self):
        try:
            self.browser.close()
        except Exception:
            pass
        self.browser = self.pw.chromium.launch(headless=True, args=self.flags)

    def open(self, url, timeout=None):
        timeout = timeout or READY_TIMEOUT
        pg = self.browser.new_page(viewport={'width': 480, 'height': 600})
        logs, fatal = [], []
        pg.on('console', lambda m: logs.append(m.type + ': ' + m.text))

        def on_error(e):
            msg = str(getattr(e, 'message', '') or e)
            at = [l.strip() for l in str(getattr(e, 'stack', '') or '').splitlines() if l.strip().startswith('at ')][:2]
            at = [re.sub(r'https?://127\.0\.0\.1:\d+/', '', l) for l in at]
            logs.append('PAGEERROR ' + msg)
            fatal.append('PAGEERROR ' + msg + ''.join('\n    ' + l for l in at))
        pg.on('pageerror', on_error)

        def on_response(r):   # a missing module or film.json is fatal; a missing image or font only goes into the log
            if r.status >= 400:
                path = urllib.parse.urlparse(r.url).path
                logs.append(f'HTTP {r.status} {path}')
                if path.endswith(('.js', '.mjs', '.json', '.html')):
                    fatal.append(f'HTTP {r.status}: {path} (a missing file: check the import map and import paths)')
        pg.on('response', on_response)
        t0 = time.time()
        pg.goto(url)
        while True:
            try:
                pg.wait_for_function('window.READY === true', timeout=1500, polling=200)
                break
            except Exception as ex:
                if 'Timeout' not in type(ex).__name__ and 'imeout' not in str(ex):
                    fatal.append('page crashed or closed: ' + str(ex).splitlines()[0][:200])
                if fatal:   # an error before READY: stop at once, never wait out the timeout
                    rest = [l for l in logs if not l.startswith('PAGEERROR')][-8:]
                    raise FilmError('the film page failed before READY:\n  ' + '\n  '.join(fatal[:6]) +
                                    ('\nlast console lines:\n  ' + '\n  '.join(rest) if rest else '') +
                                    '\nFix the error in film.html (line numbers are in the message), then run the command again.')
                if time.time() - t0 > timeout:
                    try:
                        stage = pg.evaluate('window.__GLINT_STAGE || null')
                    except Exception:
                        stage = None
                    raise FilmError(
                        f'the film page did not get READY in {timeout:.0f} s and threw no error.\n' +
                        (f'last engine stage: {stage}\n' if stage else '') +
                        'Likely causes: `await F.start()` is missing or never reached; an await that never resolves '
                        '(a font, texture or model load, a Promise without resolve); an endless loop in the build code; '
                        'a very heavy build (precompute tables, huge geometry): pass --timeout 900 if it is only slow.\n'
                        'last console lines:\n  ' + '\n  '.join(logs[-15:] or ['(none)']))
        info = pg.evaluate('window.INFO')
        info['boot_s'] = round(time.time() - t0, 2)
        if is_software(info.get('renderer')) and not self.allow_cpu:
            die('the page runs on software WebGL: ' + info.get('renderer', '?'))
        errs = [l for l in logs if (l.startswith('PAGEERROR') or l.startswith('error') or 'glint:' in l) and not any(k in l for k in SHADER_KEYS[:5])]
        if errs:
            log('page messages:\n  ' + '\n  '.join(errs[:8]))
        return pg, info, logs

    def close(self):
        try:
            self.browser.close()
        finally:
            self.pw.stop()


SHADER_KEYS = ('Shader Error', 'THREE.WebGLProgram', 'THREE.WebGLShader', 'ERROR: 0:', 'VALIDATE_STATUS', 'PAGEERROR')


def late_errors(logs, since=0):
    """shader compile errors and page errors logged after `since` (a material that first appears mid-film compiles then)"""
    return [l for l in logs[since:] if any(k in l for k in SHADER_KEYS) and not l.startswith(('warning', 'log', 'info', 'debug'))]   # compiler warnings are not errors


def report_late(logs, since=0, fatal=False):
    errs = late_errors(logs, since)
    if not errs:
        return False
    first = errs[0]

    def short(l):   # a shader log is hundreds of lines: keep the ERROR lines and the marked source line
        if 'Shader' not in l and 'WebGL' not in l:
            return l[:400]
        keep = [x.strip() for x in l.splitlines() if 'ERROR' in x or x.lstrip().startswith('>') or 'Shader Error' in x]
        return '\n    '.join(keep[:6]) or l[:400]
    msg = ('a shader failed to compile or the page threw while rendering (that object renders black or not at all):\n  ' +
           '\n  '.join(short(l) for l in errs[:3]) +
           '\nFix: the GLSL line numbers in the message point into the generated shader; look for the line marked ERROR and the main / '
           'functions you passed to M.procedural (a missing semicolon, an undeclared name, a float written as an int).')
    if fatal:
        die(msg)
    log('ERROR: ' + msg)
    return 'Shader' in first or 'WebGL' in first


SRV = None   # the running Server (frames come back over HTTP: much faster than base64 through the browser bridge)
READY_TIMEOUT = 300


def page_path(html, res):
    """film.html?res=..[&--query]; --query passes debug flags to the page (read them with new URLSearchParams(location.search))"""
    q = getattr(ARGS, 'query', None)
    return f'{html}?res={res}' + ('&' + q.lstrip('?&') if q else '')


def grab(pg, info):
    import numpy as np
    W, H = info['W'], info['H']
    if SRV is not None and pg.evaluate('typeof window.grabTo') == 'function':
        key = '/__frame/' + str(id(pg))
        st = pg.evaluate('u => window.grabTo(u)', SRV.url(key.lstrip('/')))
        with SRV.lock:
            data = SRV.frames.pop(key, None)
        if st == 204 and data is not None and len(data) == W * H * 3:
            return np.ascontiguousarray(np.frombuffer(data, np.uint8).reshape(H, W, 3)[::-1])
    return np.frombuffer(base64.b64decode(pg.evaluate('window.grab()')), np.uint8).reshape(H, W, 3)


def crop_zoom(im, crop, zoom=1.0):
    """--crop x,y,w,h in output pixels (or fractions of the frame when all four are <= 1), then --zoom (Lanczos)"""
    from PIL import Image
    if crop:
        try:
            x, y, w, h = [float(v) for v in crop.split(',')]
        except ValueError:
            die(f'--crop wants x,y,w,h (pixels, or fractions 0..1), got {crop!r}')
        if max(x, y, w, h) <= 1:
            x, y, w, h = x * im.width, y * im.height, w * im.width, h * im.height
        box = (int(max(0, x)), int(max(0, y)), int(min(im.width, x + w)), int(min(im.height, y + h)))
        if box[2] - box[0] < 2 or box[3] - box[1] < 2:
            die(f'--crop {crop} lies outside the {im.width}x{im.height} frame')
        im = im.crop(box)
    if zoom and zoom != 1:
        im = im.resize((max(1, round(im.width * zoom)), max(1, round(im.height * zoom))), Image.LANCZOS)
    return im


def to_out_size(img, cfg):
    from PIL import Image
    im = Image.fromarray(img)
    size = (cfg['width'], cfg['height'])
    return im if im.size == size else im.resize(size, Image.LANCZOS)


class Session:
    """server + browser + page for one command"""

    def __init__(self, res, allow_cpu=False, html=None, quiet=False):
        self.proj, self.cfg = project(), load_cfg()
        self.html = html or 'film.html'
        if not (self.proj / self.html).exists():
            die(f'{self.html} not found in {self.proj}')
        self.res = res
        self.srv = Server(self.proj)
        self.br = Browser(allow_cpu, quiet)

    def url(self):
        return self.srv.url(page_path(self.html, self.res))

    def open(self):
        return self.br.open(self.url())

    def close(self):
        try:
            self.br.close()
        finally:
            self.srv.close()


def render(pg, t=None, f=None, n=1):
    if f is not None:
        return pg.evaluate(f'window.renderFrame({int(f)}, {int(n)})')
    return pg.evaluate(f'window.renderAt({float(t)}, {int(n)})')


def ff_pipe(args):
    return subprocess.Popen(args, stdin=subprocess.PIPE)


BT709_VF = 'scale=out_color_matrix=bt709:out_range=tv,format=yuv420p,setparams=color_primaries=bt709:color_trc=bt709:colorspace=bt709:range=tv'
BT709_TAGS = ['-color_primaries', 'bt709', '-color_trc', 'bt709', '-colorspace', 'bt709', '-color_range', 'tv']


def sheet(images, labels, cols, out, w=320, bad=()):
    from PIL import Image, ImageDraw
    if not images:
        return
    h = int(w * images[0].height / images[0].width)
    rows = (len(images) + cols - 1) // cols
    S = Image.new('RGB', (cols * (w + 4) + 4, rows * (h + 4) + 4), (18, 18, 22))
    d = ImageDraw.Draw(S)
    for i, (im, lab) in enumerate(zip(images, labels)):
        x, y = 4 + (i % cols) * (w + 4), 4 + (i // cols) * (h + 4)
        S.paste(im.resize((w, h), Image.LANCZOS), (x, y))
        d.rectangle([x, y, x + 8 * len(lab) + 10, y + 18], fill=(0, 0, 0))
        d.text((x + 5, y + 3), lab, fill=(255, 80, 80) if lab in bad else (255, 230, 90))
    S.save(out, quality=88)


# ============================================================ commands
# film kinds for `new`: default length, loop flag, music style and the music sections (seconds, from the length L)
STYLE_BPM = {'music-box-waltz': (96, 3), 'felt-piano-calm': (84, 4), 'minimal-pulse': (112, 4), 'warm-cinematic-swell': (76, 4)}
KINDS = {
    'list': dict(seconds=30, loop=False, style='minimal-pulse'),
    'launch': dict(seconds=16, loop=False, style='warm-cinematic-swell'),
    'loop': dict(seconds=8, loop=True, style='felt-piano-calm'),
    'ident': dict(seconds=6, loop=False, style='warm-cinematic-swell'),
}
HOLD = 3.2   # the END / title hold, seconds


def item_seconds(L, items):
    """seconds each list item gets in the beat table of an L-second list film (see plan)"""
    fe = L - HOLD - .7 if L < 23 else L - 6.5
    return (fe - .5) / max(1, items)


def list_seconds(items, per=2.2):
    """a list length where every item gets about `per` seconds (WOW + the END hold after them), rounded up to half a second"""
    return max(20.0, math.ceil((.5 + items * per + 6.5) * 2) / 2)


def plan(kind, L, loop=False, items=None):
    """The beat table of a new film: [(t, beat, camera, sound, music section or None)], in time order.
    23 s and longer: features, WOW at L - 6.5 (about 80 % at 30 s), one move, the >= 3 s hold.
    Shorter (spots): the hold is a big part of the film, so the WOW lives INSIDE it: one move brings
    the complete object and the title together at L - 3.2 and the WOW peaks at 82-88 % while the title reads."""
    R = []
    add = lambda t, b, c='', snd='', sec=None: R.append((round(t, 2), b, c, snd, sec))
    word = 'END list' if kind == 'list' else 'title'
    if kind == 'loop' or (loop and kind in ('launch', 'ident')):
        add(0, 'frame 0 = the seam: mid-motion, same positions AND velocities as the last frame', 'one continuous orbit / glide', 'first hit <= 0.5 s', 'hook')
        add(L * .25, 'the mechanism plays (every part moves a whole number of cycles per loop)', '', 'cues from the picture')
        add(L * .55, 'WOW = the slowest, most beautiful moment (alignment, light sweep)', 'same move, slower', 'thinner music', 'build')
        add(L * .8, 'the real move back into frame 0 (never a fade)', '', 'lead back into bar 1')
        add(L, '= 0.00 (the name or mark readable on a fixed part the whole time; no name: no text)', '', '')
        return R
    if kind == 'ident':
        add(0, 'hook: the mark already forming, mid-action', '85 mm close', 'hit <= 0.3 s', 'hook')
        add(max(.8, L * .2), 'the material event that builds the mark', 'one eased move', 'catch on the beat')
        if L > 8:
            add(L * .45, 'a second event: a slow light sweep across the forming mark', 'slow push-in', 'swell')
        add(max(1.5, L - 3.5), 'the mark lands, in the world (cast, engraved, lit)', 'move settles', 'final chord', 'end')
        add(L - HOLD, f'hold >= 3 s to {L:g} s; a slow light sweep across the mark; chord decays', 'locked, breathes', 'decay')
        return R
    spot = L < 23
    h = min(2.0, .2 * L)
    if kind == 'list':
        add(0, 'hook: the first item (or the title face) already arriving; lands + first hit by 0.25-0.5 s', '50 mm, drifting in', 'hit on a beat <= 0.5 s', 'hook')
        t0 = .5
        fe = L - HOLD - .7 if spot else L - 6.5
        n = int(items) if items else max(1, int(round((fe - t0) / 2.2)))
        per = (fe - t0) / n
        for k in range(1, n + 1):
            big = k % 5 == 0 and k < n
            add(t0 + (k - 1) * per, f'item {k} <name>: arrive 0.3 s -> land on the beat -> demo pays off by 0.5 s -> 1 s still'
                + (' + a bigger moment (pull back, a new tier)' if big else '') + f'  ({per:.1f} s)',
                '35 mm pull back' if big else ('50 mm rest' if k == 1 else 'glide, new angle'), 'music lifts' if big else 'catch on the beat',
                'build' if k == 2 or (k == 1 and n == 1) else ('lift' if big and k == 5 else None))
    else:   # launch
        add(0, 'HOOK: the most intriguing moment of the process, already in motion (not a shot from the ending)', '50-85 mm, close-ish', 'hit <= 0.3 s', 'hook')
        fe = L - HOLD - .7 if spot else L - 6.5
        turn = fe - .8 if (spot and L >= 16) or not spot else None
        if not spot:
            turn = L - 7.5
        ff = turn or fe
        n = (2 if L < 14 else 3 if L < 19 else 4) if spot else min(6, max(3, int(round((ff - h) / 3.0))))
        n = max(1, min(n, int((ff - h) / 1.0)))
        per = (ff - h) / n
        for k in range(1, n + 1):
            add(h + (k - 1) * per, f'BUILD: feature {k}' + (' / an internal feature (cutaway, exploded view, slow reveal)' if k == n and n > 1 else ' (a material event)')
                + f'  ({per:.1f} s)', '50 mm' if k == 1 else 'cut on action, new angle', 'groove' if k == 1 else 'catch on the beat', 'build' if k == 1 else None)
        if turn:
            add(turn, 'TURN: one quiet beat that breathes', 'slow push-in', 'one quiet sound')
    if spot:
        pk = max(.82 * L, L - HOLD + .4)   # the title already reads when the WOW peaks
        add(fe, 'the complete object comes together; ONE continuous move to the WOW framing (no cut)', '85 mm close -> 50 mm', 'breath, then the music lifts', 'wow')
        add(L - HOLD, f'the {word} lays in, in the world (on / in the object), readable; hold >= 3 s to {L:g} s', 'move settles, breathes', 'riser resolves')
        add(pk, f'WOW peak INSIDE the hold ({pk / L * 100:.0f} %): light sweeps the complete object, it moves once; the {word} stays readable',
            'locked, breathes', 'final chord, decays to the end', 'end')
    else:
        add(fe, f'WOW: close (2.5 s) then the whole object, alive ({fe / L * 100:.0f} % of the film)', '85 -> 35 mm', 'breath before, drums drop', 'wow')
        add(L - 4.0, f'ONE continuous eased move into the in-world {word} (no cut)', 'one arc', 'riser resolves', 'end')
        add(L - HOLD, f'{word} hold, fully readable, >= 3 s to {L:g} s', 'locked, breathes', 'final chord decays')
    return R


def brief_stub(kind, name, fmt, L, cfg, items=None):
    beats = plan(kind, L, cfg['loop'], items)
    rows = '\n'.join(f'{t:6.2f}  {int(round(t * cfg["fps"])):5d}  {b} | {c or "-"} | {s or "-"}' for t, b, c, s, _ in beats)
    m = cfg['music']
    return f"""# {name}: brief

Kind: {kind.upper()}   Length: {L:g} s   Format: {fmt} ({cfg['width']} x {cfg['height']})   Loop: {str(cfg['loop']).lower()}
Read references/story.md ({kind.upper()} section) and references/idea.md before you fill this in.

## Content
(items.json for a list: name + one line + the before -> after of each demo)

## Idea (3 pitches, scored; the pick)
- hero object + the material that transforms by itself:
- hook at frame 0:
- WOW (scale reveal):
- END (in the world):
- why clipping is impossible:

## Palette (hex)
background, surface, hero, 2-3 accents:

## Beat table (seconds; the music sections in film.json follow it)
Music: {m['style']}, {m['key']}, {m['bpm']:g} bpm, {m['meter']}, offset {m['offset']:g} s (beat 1 lands at the offset;
pick bpm and offset so the hook lands on a beat by 0.5 s: beat k is at offset + k x {60 / m['bpm']:.3f} s).
```
 t (s)  frame  beat | camera | sound
{rows}
```

## Shot list (references/camera.md)
#  t (s)   subject   lens   height / angle   move   focus (f-stop from the DOF table)

## Sound idea
"""


def cmd_new(a):
    d = Path(a.dir).resolve()
    if (d / 'film.html').exists() and not a.force:
        die(f'{d} already has a film.html (use --force to overwrite)')
    if a.format not in FORMATS:
        die(f'unknown format {a.format}: ' + ', '.join(FORMATS))
    K = KINDS[a.kind]
    if a.items is not None and a.kind != 'list':
        die('--items is for --kind list (the number of list items in the beat table)')
    if a.items is not None and a.items < 1:
        die('--items must be 1 or more')
    secs = float(a.seconds or (list_seconds(a.items) if a.items else K['seconds']))
    d.mkdir(parents=True, exist_ok=True)
    for f in ('film.html', 'README.md'):
        shutil.copy2(TEMPLATE / f, d / f)
    cfg = json.loads((TEMPLATE / 'film.json').read_text(encoding='utf-8'))
    w, h = FORMATS[a.format]
    fps = cfg.get('fps', 60)
    frames = int(round(secs * fps))
    L = frames / fps
    loop = bool(K['loop'] or a.loop)
    style = a.style or K['style']
    if style not in STYLE_BPM:
        die(f'unknown style {style}: ' + ', '.join(STYLE_BPM))
    bpm, meter = STYLE_BPM[style]
    if loop:   # whole bars fill the loop exactly
        bar = meter * 60 / bpm
        nb = max(1, round(L / bar))
        bpm = round(60 * nb * meter / L, 4)
    secs_ = []
    for t, _, _, _, nm in plan(a.kind, L, loop, a.items):
        if not nm:
            continue
        t = round(max(0.0, t), 2)
        if secs_ and t < secs_[-1]['t'] + 1.0:   # too close: keep wow / end over build / lift, never drop the hook
            if secs_[-1]['name'] in ('build', 'lift') and nm in ('wow', 'end'):
                secs_.pop()
            else:
                continue
        if not secs_ or t >= secs_[-1]['t'] + 1.0:
            secs_.append({'t': t, 'name': nm})
    render = dict(cfg.get('render') or {})
    render.update(sub=16, res='1.5x', chunks=max(1, math.ceil(frames / 450)))
    cfg.update(name=a.name or d.name, kind=a.kind, width=w, height=h, fps=fps, frames=frames, loop=loop, shutter=cfg.get('shutter', .5), render=render,
               music={'bpm': bpm, 'key': (cfg.get('music') or {}).get('key', 'D major'), 'meter': f'{meter}/4', 'style': style, 'offset': 0, 'sections': secs_})
    (d / 'film.json').write_text(json.dumps(cfg, indent=2) + '\n', encoding='utf-8')
    if not (d / 'brief.md').exists() or a.force:
        (d / 'brief.md').write_text(brief_stub(a.kind, cfg['name'], a.format, L, cfg, a.items), encoding='utf-8')
    if (d / 'engine').exists():
        shutil.rmtree(d / 'engine')
    shutil.copytree(ENGINE, d / 'engine', ignore=shutil.ignore_patterns('__pycache__', '*.pyc'))
    (d / 'out').mkdir(exist_ok=True)
    lo = {'list': 20, 'launch': 12, 'loop': 4, 'ident': 3}[a.kind]
    if L < lo:
        log(f'note: {L:g} s is shorter than a {a.kind} usually runs (from {lo} s, references/story.md); the beat table keeps every beat, only shorter')
    if a.items:
        per = item_seconds(L, a.items)
        if per < 1.6:
            log(f'note: {a.items} items in {L:g} s leaves {per:.1f} s per item (an item reads in about 2 s); '
                f'try --seconds {list_seconds(a.items):g}, or fewer items')
    log(f'new {a.kind} film in {d}: {a.format} {w}x{h}, {L:g} s @ {fps} fps, loop {str(loop).lower()}, final at {render["res"]} x {render["sub"]} subframes')
    log(f'  music: {style} {bpm:g} bpm, sections ' + ', '.join(f'{s["name"]}@{s["t"]:g}' for s in secs_) + ' (edit them to your beat table)')
    log('  brief.md has a beat table stub for this kind. film.html is the starter film: replace its scene.')
    log('next: cd there, then  glint.py still 0  ->  glint.py stills 0,2,4  ->  glint.py preview')


def cmd_doctor(a):
    ok = True

    def row(name, good, detail='', fix=''):
        nonlocal ok
        ok &= bool(good) or fix == ''
        log(f'  [{"ok" if good else "!!"}] {name:<22} {detail}' + (f'\n        fix: {fix}' if not good and fix else ''))

    log('Glint doctor')
    v = sys.version_info
    row('python >= 3.10', v >= (3, 10), platform.python_version(), 'install Python 3.10 or newer')
    for mod, need in (('numpy', True), ('PIL', True), ('playwright', True), ('imageio_ffmpeg', False), ('scipy', False)):
        try:
            m = __import__(mod)
            row(mod, True, getattr(m, '__version__', ''))
        except ImportError:
            row(mod + ('' if need else ' (optional)'), False, 'missing', PIP_FIX if need else '')
    fb = ffmpeg_bin(required=False)
    if fb:
        try:
            ver = subprocess.run([fb, '-version'], capture_output=True, text=True).stdout.split('\n')[0]
        except Exception as e:
            ver = 'cannot run: ' + str(e)
        row('ffmpeg', 'version' in ver, ver[:40] + (' (bundled; may not be on PATH: use `glint.py ffmpeg ...`)' if 'imageio' in fb.replace('\\', '/') else ''))
    else:
        row('ffmpeg', False, 'not found', PIP_FIX)
    row('engine files', (ENGINE / 'glint.js').exists() and (ENGINE / 'vendor' / 'three.module.js').exists(), str(ENGINE))
    row('sound library', (SOUND / 'score.py').exists(), str(SOUND) if (SOUND / 'score.py').exists() else 'not found (sound step unavailable)', '')
    try:
        from playwright.sync_api import sync_playwright  # noqa
        br = Browser(allow_cpu=True, quiet=True)
        row('chromium + WebGL2', True, ' '.join(f for f in br.flags if f.startswith('--use')))
        row('GPU', not is_software(br.gpu), br.gpu, 'update the GPU driver; on Linux servers install Mesa/Vulkan drivers (finals refuse software WebGL)')
        br.close()
    except SystemExit:
        row('chromium', False, 'not installed', PW_FIX)
    except Exception as e:
        row('chromium', False, str(e).splitlines()[0][:90], PW_FIX)
    pj = project() / 'film.json'
    if pj.exists():
        try:
            cfg = json.loads(pj.read_text(encoding='utf-8'))
            row('film.json', all(k in cfg for k in ('width', 'height', 'fps', 'frames')), f'{cfg.get("width")}x{cfg.get("height")} {cfg.get("frames")} frames @ {cfg.get("fps")}')
        except Exception as e:
            row('film.json', False, 'invalid JSON: ' + str(e), 'fix the JSON syntax')
        row('film.html', (project() / 'film.html').exists(), '')
    log('ALL GOOD' if ok else 'SOMETHING TO FIX (see above)')
    return 0 if ok else 1


def cmd_still(a):
    S = Session(a.res, a.allow_cpu, a.html)
    try:
        pg, info, logs = S.open()
        n0 = len(logs)
        render(pg, t=a.t, n=1)   # first use of materials at this time: shader compile, not timed
        t0 = time.time()
        render(pg, t=a.t, n=a.n)
        img = grab(pg, info)
        dt = time.time() - t0
        report_late(logs, 0)
        out = Path(a.out) if a.out else out_dir('stills') / (f'still_{a.t:06.2f}' + ('_crop' if a.crop else '') + '.png')
        out.parent.mkdir(parents=True, exist_ok=True)
        im = to_out_size(img, S.cfg)
        if a.crop or a.zoom != 1:   # crop in output pixels; a higher --res gives the crop real detail (zoom alone only enlarges)
            im = crop_zoom(im, a.crop, a.zoom)
        im.save(out)
        log(f'saved {out}  (page boot {info["boot_s"]:.1f} s; this frame {dt:.2f} s render + read-back at {a.res} x {a.n} subframes. '
            f'Several times? one `stills` call boots the page once)')
        if pg.evaluate('window.CONFLICTS.length'):
            log('CONFLICTS:', json.dumps(pg.evaluate('window.CONFLICTS')[:5]))
    finally:
        S.close()


def cmd_stills(a):
    from PIL import Image
    ts = [float(x) for x in a.times.split(',') if x.strip()]
    S = Session(a.res, a.allow_cpu, a.html)
    try:
        pg, info, logs = S.open()
        n0 = len(logs)
        ims = []
        for t in ts:
            render(pg, t=t, n=a.n)
            ims.append(crop_zoom(to_out_size(grab(pg, info), S.cfg), a.crop, a.zoom))
        report_late(logs, 0)
        out = Path(a.out) if a.out else out_dir('stills') / ('sheet_crop.jpg' if a.crop else 'sheet.jpg')
        sheet(ims, [f'{t:.2f}s' + (' crop' if a.crop else '') for t in ts], min(a.cols, len(ims)), out, a.w)
        tag = '_crop' if a.crop else ''
        for t, im in zip(ts, ims):   # full-res copies: judge the look without another boot
            im.save(out.parent / f'still_{t:06.2f}{tag}.png')
        log(f'saved {out} ({len(ims)} stills) + full-res {out.parent / f"still_<t>{tag}.png"} ({ims[0].width}x{ims[0].height})')
        c = pg.evaluate('window.CONFLICTS')
        if c:
            log(f'CONFLICTS ({len(c)}):', json.dumps(c[:5]))
    finally:
        S.close()


def cmd_preview(a):
    from PIL import Image
    S = Session(a.res, a.allow_cpu, a.html)
    cfg = S.cfg
    try:
        pg, info, logs = S.open()
        n0 = len(logs)
        W, H, NF, FPS = info['W'], info['H'], info['NF'], info['FPS']
        f0 = int(round((a.start or 0) * FPS))
        f1 = int(round(a.end * FPS)) if a.end else NF
        out = Path(a.out) if a.out else out_dir() / 'preview.mp4'
        p = ff_pipe([ffmpeg_bin(), '-y', '-loglevel', 'error', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-s', f'{W}x{H}', '-r', str(FPS), '-i', '-',
                     '-vf', BT709_VF, '-c:v', 'libx264', '-profile:v', 'high', '-crf', '18', '-preset', 'veryfast', '-pix_fmt', 'yuv420p', *BT709_TAGS, '-movflags', '+faststart', str(out)])
        thumbs, labels = [], []
        t0 = time.time()
        for f in range(f0, f1):
            render(pg, f=f, n=a.sub)
            img = grab(pg, info)
            p.stdin.write(img.tobytes())
            if (f - f0) % FPS == 0:
                thumbs.append(Image.fromarray(img))
                labels.append(f'{f / FPS:.1f}s' if f0 % FPS else f'{f / FPS:.0f}s')
            if (f - f0) % (FPS * 2) == 0:
                log(f'  frame {f}/{f1}  {time.time() - t0:.0f} s')
        p.stdin.close()
        p.wait()
        el = time.time() - t0
        sh = out.with_name(out.stem + '_sheet.jpg')
        sheet(thumbs, labels, 6, sh, 300)
        # which film frames this video holds: `sheet` and `seam` read it to put the right time on every frame
        out.with_suffix('.json').write_text(json.dumps({'video': out.name, 'from_frame': f0, 'to_frame': f1, 'fps': FPS, 'res': a.res, 'sub': a.sub}, indent=1), encoding='utf-8')
        report_late(logs, 0)
        c = pg.evaluate('window.CONFLICTS')
        log(f'saved {out} ({f1 - f0} frames, {el / max(1, f1 - f0):.3f} s/frame) + {sh}')
        if c:
            log(f'CONFLICTS ({len(c)}):', json.dumps(c[:8]))
    finally:
        S.close()


def video_span(path):
    """(first film frame, end frame) a video holds: a partial preview writes them next to it (preview.json); else (0, None)"""
    side = Path(path).with_suffix('.json')
    if side.exists():
        try:
            j = json.loads(side.read_text(encoding='utf-8'))
            if j.get('video') == Path(path).name:
                return int(j.get('from_frame', 0)), j.get('to_frame')
        except Exception:
            pass
    return 0, None


def video_frames(path, idxs, w=320):
    """decode the given FILM frame numbers from a video (bundled ffmpeg) -> {film frame: PIL image w px wide}.
    A partial preview (--from / --to) holds only part of the film: its frames are mapped by the offset in preview.json."""
    from PIL import Image
    import numpy as np
    f0, f1 = video_span(path)
    if f0 or f1 is not None:
        inside = [i for i in idxs if i >= f0 and (f1 is None or i < f1)]
        if len(inside) < len(set(idxs)):
            log(f'note: {Path(path).name} holds film frames {f0}-{(f1 or 0) - 1} only: {len(set(idxs)) - len(inside)} asked frames are outside it (narrow --from/--to or pass --render)')
        got = video_frames_raw(path, [i - f0 for i in inside], w)
        return {i + f0: im for i, im in got.items()}
    return video_frames_raw(path, idxs, w)


def video_frames_raw(path, idxs, w=320):
    from PIL import Image
    import numpy as np
    if not idxs:
        return {}
    sys.path.insert(0, str(Path(__file__).resolve().parent))
    import checks
    ff = ffmpeg_bin()
    W, H = checks.probe(ff, path).get('size', (1440, 1800))
    h = int(round(w * H / W / 2) * 2)
    want = sorted(set(int(i) for i in idxs))
    sel = '+'.join(f'eq(n,{i})' for i in want)
    p = subprocess.run([ff, '-v', 'error', '-i', str(path), '-map', '0:v:0', '-vf', f"select='{sel}',scale={w}:{h}:flags=area",
                        '-fps_mode', 'passthrough', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'], capture_output=True)
    if p.returncode != 0:
        die('ffmpeg could not read ' + str(path) + ': ' + p.stderr.decode(errors='replace')[-300:])
    fr = np.frombuffer(p.stdout, np.uint8)
    n = len(fr) // (w * h * 3)
    fr = fr[:n * w * h * 3].reshape(n, h, w, 3)
    return {i: Image.fromarray(fr[k]) for k, i in enumerate(want[:n])}


def pick_video(a, kinds=('film.mp4', 'film_silent.mp4', 'preview.mp4')):
    """the video to read frames from: --video, else the newest of out/<kinds> that is newer than film.html; None = render"""
    if getattr(a, 'render', False):
        return None
    if getattr(a, 'video', None):
        return Path(a.video)
    o = project() / 'out'
    vids = [o / k for k in kinds if (o / k).exists()]
    if not vids:
        return None
    v = max(vids, key=lambda p: p.stat().st_mtime)
    html = project() / getattr(a, 'html', 'film.html')
    if html.exists() and v.stat().st_mtime < html.stat().st_mtime:
        log(f'{v.name} is older than {html.name}: rendering from the page instead (pass --video {v} to use it anyway)')
        return None
    return v


def rendered_frames(a, idxs, res, n, w=320):
    """render the given frame numbers from the page -> {index: PIL image w px wide}"""
    from PIL import Image
    S = Session(res, a.allow_cpu, a.html)
    out = {}
    try:
        pg, info, _ = S.open()
        for i in sorted(set(idxs)):
            render(pg, f=i, n=n)
            im = Image.fromarray(grab(pg, info))
            out[i] = im.resize((w, int(round(w * im.height / im.width))), Image.LANCZOS)
        c = pg.evaluate('window.CONFLICTS')
        if c:
            log(f'CONFLICTS ({len(c)}):', json.dumps(c[:5]))
    finally:
        S.close()
    return out


def cmd_sheet(a):
    cfg = load_cfg()
    FPS, NF = cfg['fps'], cfg['frames']
    t0 = a.start or 0.0
    t1 = a.end if a.end is not None else NF / FPS
    step = 1.0 / a.fps
    idxs, t = [], t0
    while t <= t1 + 1e-6:
        f = min(NF - 1, int(round(t * FPS)))
        if not idxs or f != idxs[-1]:
            idxs.append(f)
        t += step
    if len(idxs) > 200:
        die(f'{len(idxs)} frames is too many for one sheet: narrow --from/--to or lower --fps')
    v = pick_video(a)
    ims = video_frames(v, idxs, a.w) if v else rendered_frames(a, idxs, a.res, a.n, a.w)
    cols = a.cols or (6 if cfg['width'] >= cfg['height'] else 8)
    out = Path(a.out) if a.out else out_dir('sheets') / f'sheet_{t0:05.2f}-{t1:05.2f}_{a.fps:g}fps.jpg'
    out.parent.mkdir(parents=True, exist_ok=True)
    keys = [i for i in idxs if i in ims]
    sheet([ims[i] for i in keys], [f'{i / FPS:.2f}s f{i}' for i in keys], min(cols, len(keys)), out, a.w)
    log(f'saved {out} ({len(keys)} frames, {a.fps:g}/s from {t0:.2f} to {t1:.2f} s, source: {v.name if v else f"page at {a.res} x {a.n}"})')


def cmd_seam(a):
    import numpy as np
    cfg = load_cfg()
    NF, FPS, k = cfg['frames'], cfg['fps'], a.k
    if not cfg.get('loop'):
        log('note: film.json has loop: false (the seam matters only for loops)')
    idxs = list(range(NF - k, NF)) + list(range(0, k))
    v = pick_video(a, ('film.mp4', 'film_silent.mp4'))
    res = a.res or cfg['render'].get('res', '1.5x')
    n = a.n or int(cfg['render'].get('sub', 16))
    ims = video_frames(v, idxs, a.w) if v else rendered_frames(a, idxs, res, n, a.w)
    seq = [np.asarray(ims[i], np.float32) for i in idxs]
    luma = [float((s @ np.array([.2126, .7152, .0722], np.float32)).mean()) for s in seq]
    steps = [float(np.abs(seq[j] - seq[j - 1]).mean()) for j in range(1, len(seq))]
    seam = steps[k - 1]
    nb = float(np.median(steps[:k - 1] + steps[k:]))
    dl = abs(np.mean(luma[:k]) - np.mean(luma[k:]))
    ok = seam <= max(2.5 * nb, nb + 3) and dl <= 1.5
    out = Path(a.out) if a.out else out_dir('sheets') / 'seam.jpg'
    out.parent.mkdir(parents=True, exist_ok=True)
    sheet([ims[i] for i in idxs], [f'f{i}' for i in idxs], k, out, a.w, bad=(f'f{NF - 1}', 'f0'))
    log(f'saved {out}: top row = last {k} frames, bottom row = first {k} (source: {v.name if v else f"page at {res} x {n}"})')
    log(f'  mean brightness last {k}: {np.mean(luma[:k]):.2f}, first {k}: {np.mean(luma[k:]):.2f} (0-255; aim within 0.5)')
    log(f'  step last -> first {seam:.2f}, neighbours median {nb:.2f}')
    log('SEAM OK' if ok else 'SEAM JUMP: compare the two rows (missing objects at t = 0, a pose or velocity that does not match)')
    return 0 if ok else 1


def cmd_ffmpeg(a):
    return subprocess.run([ffmpeg_bin(), *a.rest]).returncode


RENDERERS = ('headless', 'blender', 'unreal', 'houdini', 'resolve', 'davinci', 'cinema 4d', 'c4d', 'obs64', 'afterfx', 'premiere', 'ffmpeg', 'comfy', 'stable')


def gpu_load():
    """(busy %, [other render processes]) from nvidia-smi before we boot; (None, []) when it is not there"""
    smi = shutil.which('nvidia-smi')
    if not smi:
        return None, []
    try:
        u = []
        for _ in range(3):
            r = subprocess.run([smi, '--query-gpu=utilization.gpu', '--format=csv,noheader,nounits'], capture_output=True, text=True, timeout=10)
            u.append(max(int(x) for x in r.stdout.split()))
            time.sleep(.4)
        r = subprocess.run([smi, '--query-compute-apps=pid,process_name', '--format=csv,noheader'], capture_output=True, text=True, timeout=10)
        procs = sorted({Path(l.split(',', 1)[1].strip()).name for l in r.stdout.splitlines() if ',' in l and any(k in l.lower() for k in RENDERERS)})
        return round(sum(u) / len(u)), procs
    except Exception:
        return None, []


def cmd_time(a):
    busy, procs = gpu_load()
    if busy is None:
        log('  GPU load unknown (no nvidia-smi): the estimate is for the GPU as it is right now')
    elif busy >= 20 or procs:
        log(f'  the GPU is already {busy} % busy before this test' + (f' ({", ".join(procs)} running)' if procs else '')
            + ': both estimates are printed below, "now" (shared, as measured) and "alone" (scaled to a GPU of your own)')
    else:
        log(f'  GPU {busy} % busy before the test: a GPU of your own, "now" and "alone" match')
    cfg = load_cfg()
    res = a.res or cfg['render'].get('res', '1.5x')
    sub = int(a.sub or cfg['render'].get('sub', 16))
    S = Session(res, a.allow_cpu, a.html)
    try:
        pg, info, _ = S.open()
        NF = info['NF']
        fr = [int(x) for x in a.frames.split(',')] if a.frames else [int(NF * k) for k in (.1, .35, .6, .85)]
        # warm-up: render a spread of frames once so every material that appears late is compiled before timing
        tw = time.time()
        for f in sorted({0, NF // 4, NF // 2, (3 * NF) // 4, NF - 1, *fr}):
            render(pg, f=f, n=1)
        render(pg, f=fr[0], n=min(sub, 4))
        log(f'  warm-up (shader compile for all materials) {time.time() - tw:.1f} s, page boot {info["boot_s"]:.1f} s')
        tot = []
        for f in fr:
            t0 = time.time()
            render(pg, f=f, n=sub)
            grab(pg, info)
            tot.append(time.time() - t0)
            log(f'  frame {f} ({f / info["FPS"]:.2f} s): {tot[-1]:.3f} s')
        per = sum(tot) / len(tot)
        chunks = len(chunk_plan(cfg, argparse.Namespace(nchunks=None)))
        r = {'res': res, 'sub': sub, 'W': info['W'], 'H': info['H'], 's_per_frame': round(per, 3), 'slowest': round(max(tot), 3),
             'frames': NF, 'final_minutes': round((per * NF + chunks * (info['boot_s'] + 3 * per / 4)) / 60, 1)}
        # other work had `busy` % of the GPU: we got about the rest. Scaled, never below 35 % of the measured time
        k = max(.35, 1 - (busy or 0) / 100 * .85) if (busy or 0) >= 10 else 1.0
        busy2, _ = gpu_load()   # after: if the other work stopped meanwhile, the measure was partly alone
        r.update(gpu_busy_before=busy, gpu_busy_after=busy2, s_per_frame_alone=round(per * k, 3), final_minutes_alone=round(r['final_minutes'] * k, 1))
        log(json.dumps(r))
        src = 'film.json render' if not (a.res or a.sub) else 'as passed'
        log(f'final at {res} x {sub} subframes ({src}), {NF} frames in {chunks} chunks:')
        log(f'  now   (GPU shared as measured, {busy if busy is not None else "?"} % busy before): about {r["final_minutes"]} min')
        log(f'  alone (nothing else on the GPU): about {r["final_minutes_alone"]} min' + ('' if k < 1 else ' (the same: the GPU was free)'))
    finally:
        S.close()


PICTURE_KEYS = ('width', 'height', 'fps', 'frames', 'seconds', 'shutter', 'loop', 'render')


MUSIC_READ = re.compile(r'\.music\b|\bbeat\s*\(')


def reads_music(proj):
    """True when the film's own pages/scripts (not the engine) read the music block: then bpm/offset are picture keys"""
    for p in proj.rglob('*'):
        rel = p.relative_to(proj)
        if p.is_file() and rel.parts[0] not in ('out', 'engine') and p.suffix.lower() in ('.html', '.js', '.mjs'):
            if MUSIC_READ.search(p.read_text(encoding='utf-8', errors='ignore')):
                return True
    return False


def film_hash(proj):
    """hash of everything that changes pixels: page, engine, data and assets, and only the picture keys of film.json.
    Outside the hash: out/, cues.json (sound-only cue edits), film.json name/kind/music. If the film's own code reads
    music bpm/offset/meter/sections (beat-synced picture), those four join the hash."""
    h = hashlib.sha1()
    for p in sorted(proj.rglob('*')):
        rel = p.relative_to(proj)
        if not p.is_file() or 'out' in rel.parts[:1] or rel.as_posix() == CUES or p.suffix.lower() not in ('.html', '.js', '.mjs', '.json', '.glsl', '.png', '.jpg', '.jpeg', '.webp', '.glb', '.gltf', '.bin', '.hdr', '.woff2', '.woff', '.ttf', '.otf'):
            continue
        h.update(str(rel.as_posix()).encode())
        if rel.as_posix() == 'film.json':
            cfg = json.loads(p.read_text(encoding='utf-8'))
            keep = {k: cfg.get(k) for k in PICTURE_KEYS}
            if reads_music(proj):
                m = cfg.get('music') or {}
                keep['music'] = {k: m.get(k) for k in ('bpm', 'offset', 'meter', 'sections')}
            h.update(json.dumps(keep, sort_keys=True).encode())
        else:
            h.update(p.read_bytes())
    return h.hexdigest()[:16]


def chunk_plan(cfg, a):
    NF = cfg['frames']
    n = max(1, int(a.nchunks or cfg['render'].get('chunks') or math.ceil(NF / 600)))
    C = math.ceil(NF / n)
    return [(s, min(s + C, NF)) for s in range(0, NF, C)]


def chunks_dir(a):
    d = Path(a.chunks).resolve() if a.chunks else project() / 'out' / 'chunks'
    d.mkdir(parents=True, exist_ok=True)
    return d


def cmd_final(a):
    proj, cfg = project(), load_cfg()
    res = a.res or cfg['render'].get('res', '1x')
    sub = int(a.sub or cfg['render'].get('sub', 16))
    CD = chunks_dir(a)
    plan = chunk_plan(cfg, a)
    man = {'film': film_hash(proj), 'res': res, 'sub': sub, 'frames': cfg['frames'], 'width': cfg['width'], 'height': cfg['height'], 'fps': cfg['fps'], 'chunks': plan}
    mp = CD / 'glint_chunks.json'
    if mp.exists():
        old = json.loads(mp.read_text(encoding='utf-8'))
        same = {k: old.get(k) for k in man} == json.loads(json.dumps(man))
        if not same:
            if not a.fresh:
                why = ' (the film reads music, so a bpm / offset / meter / sections change counts)' if reads_music(proj) else ''
                die(f'{CD} holds chunks of a different version of the film or settings{why}. Re-run with --fresh to delete them and start again.')
            for f in CD.glob('c_*'):
                f.unlink()
    elif a.fresh:
        for f in CD.glob('c_*'):
            f.unlink()
    mp.write_text(json.dumps(man, indent=1), encoding='utf-8')
    todo = [(i, s, e) for i, (s, e) in enumerate(plan) if not (CD / f'c_{s:05d}.mkv').exists()]
    log(f'final: {cfg["frames"]} frames in {len(plan)} chunks ({len(plan) - len(todo)} done), res {res}, {sub} subframes -> {CD}')
    if reads_music(proj):
        log('  the film reads music (bpm/offset/meter/sections): they are picture keys, changing them voids the chunks')
    if not todo:
        log('ALL_CHUNKS_DONE')
        return 0
    srv = Server(proj)
    br = Browser(allow_cpu=False)
    W1, H1, FPS = cfg['width'], cfg['height'], cfg['fps']
    try:
        T0 = time.time()
        done_frames = 0
        todo_frames = sum(e - s for _, s, e in todo)
        rate = None   # s/frame of finished frames this run (frame loop only)
        t_loop, n_loop = 0.0, 0
        for i, s, e in todo:
            dst, part = CD / f'c_{s:05d}.mkv', CD / f'c_{s:05d}.part.mkv'
            for attempt in range(1, a.retries + 1):
                t0 = time.time()
                try:
                    br.relaunch()
                    pg, info, logs = br.open(srv.url(f'{a.html}?res={res}'))
                    W, H = info['W'], info['H']
                    vf = [] if (W, H) == (W1, H1) else ['-vf', f'scale={W1}:{H1}:flags=lanczos']
                    p = ff_pipe([ffmpeg_bin(), '-hide_banner', '-loglevel', 'error', '-y', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-s', f'{W}x{H}', '-r', str(FPS), '-i', '-',
                                 *vf, '-c:v', 'ffv1', '-level', '3', '-pix_fmt', 'rgb24', '-r', str(FPS), str(part)])
                    for f in (cfg['frames'] - 1, cfg['frames'] // 2, e - 1):
                        render(pg, f=f, n=1)   # compile materials that appear later in the chunk
                    for _ in range(3):
                        render(pg, f=s, n=4)   # warm-up: shaders, shadow maps, transmission targets
                    report_late(logs, 0, fatal=True)   # a shader that does not compile would render the whole chunk wrong
                    n0 = len(logs)
                    pg.evaluate('() => { window.CONFLICTS.length = 0; if (window.FILM && window.FILM._seen) window.FILM._seen.clear(); }')
                    tl, k = time.time(), 0
                    for f in range(s, e):
                        render(pg, f=f, n=sub)
                        p.stdin.write(grab(pg, info).tobytes())
                        k += 1
                        if k % 20 == 0:
                            el = time.time() - tl
                            rate = (t_loop + el) / (n_loop + k)
                            left = todo_frames - done_frames - k
                            fin = time.strftime('%H:%M', time.localtime(time.time() + left * rate))
                            log(f'  frame {f + 1}/{cfg["frames"]}  chunk {i + 1}/{len(plan)}  {el / k:.2f} s/frame  left {left} frames ~{left * rate / 60:.1f} min (about {fin})')
                    t_loop += time.time() - tl
                    n_loop += e - s
                    report_late(logs, n0, fatal=True)
                    p.stdin.close()
                    if p.wait() != 0:
                        raise RuntimeError('ffmpeg failed')
                    (CD / f'c_{s:05d}.conflicts.json').write_text(json.dumps(pg.evaluate('window.CONFLICTS')), encoding='utf-8')
                    pg.close()
                    part.replace(dst)
                    done_frames += e - s
                    eta = (time.time() - T0) / done_frames * sum(z - y for _, y, z in todo if not (CD / f'c_{y:05d}.mkv').exists())
                    log(f'chunk {i + 1}/{len(plan)} frames {s}-{e} done in {time.time() - t0:.0f} s ({(time.time() - t0) / (e - s):.2f} s/frame), left ~{eta / 60:.1f} min')
                    break
                except SystemExit:
                    raise
                except Exception as ex:
                    log(f'chunk {s}: try {attempt} failed: {str(ex).splitlines()[0][:200]}')
                    try:
                        p.kill()
                    except Exception:
                        pass
                    if part.exists():
                        part.unlink()
            else:
                die(f'chunk {s}-{e} failed {a.retries} times')
    finally:
        br.close()
        srv.close()
    conf = []
    for f in sorted(CD.glob('c_*.conflicts.json')):
        conf += json.loads(f.read_text(encoding='utf-8'))
    (out_dir() / 'conflicts.json').write_text(json.dumps(conf, indent=1), encoding='utf-8')
    log(f'ALL_CHUNKS_DONE  conflicts: {len(conf)}')
    return 0


def cmd_encode(a):
    cfg = load_cfg()
    CD = chunks_dir(a)
    plan = chunk_plan(cfg, a)
    mp = CD / 'glint_chunks.json'
    if mp.exists():
        plan = [tuple(x) for x in json.loads(mp.read_text(encoding='utf-8'))['chunks']]
    missing = [s for s, _ in plan if not (CD / f'c_{s:05d}.mkv').exists()]
    if missing:
        die(f'{len(missing)} of {len(plan)} chunks missing in {CD} (run final first): starts {missing[:6]}')
    lst = CD / 'concat.txt'
    lst.write_text(''.join("file '" + (CD / f'c_{s:05d}.mkv').as_posix().replace("'", "'\\''") + "'\n" for s, _ in plan), encoding='utf-8')
    out = Path(a.out) if a.out else out_dir() / 'film_silent.mp4'
    fps = str(cfg['fps'])
    cmd = [ffmpeg_bin(), '-hide_banner', '-loglevel', 'error', '-y', '-f', 'concat', '-safe', '0', '-i', str(lst), '-an', '-vf', BT709_VF,
           '-c:v', 'libx264', '-profile:v', 'high', '-preset', 'slow', '-crf', '14', '-pix_fmt', 'yuv420p', '-r', fps, '-fps_mode', 'cfr', *BT709_TAGS, '-movflags', '+faststart', str(out)]
    t0 = time.time()
    if subprocess.run(cmd).returncode != 0:
        die('encode failed')
    log(f'encoded {out} in {time.time() - t0:.0f} s ({out.stat().st_size / 1e6:.1f} MB)')


CUES = 'cues.json'   # sound-only edits; outside the picture hash (see apply_cues)


def apply_cues(ev, proj=None):
    """Apply <project>/cues.json to the page's events. Sound-only: the page never reads it, the picture hash skips it,
    so it can change after the final. Keys (all optional):
      "gain":  {"kind": x, "kind@2.40": x}   multiply the gain of every cue of a kind, or the one nearest that time (+- .06 s)
      "shift": {"kind": s, "kind@2.40": s}   move cues by s seconds
      "drop":  ["kind", "kind@2.40"]         remove cues
      "add":   [{"t": 5.2, "kind": "chime", "gain": .6}]   extra cues (same fields as F.cue)"""
    f = (proj or project()) / CUES
    if not f.exists():
        return ev, ''
    try:
        C = json.loads(f.read_text(encoding='utf-8'))
    except json.JSONDecodeError as e:
        die(f'{CUES} is not valid JSON: {e}')
    ev = [dict(e) for e in ev]
    used = set()

    def hits(key):
        k, _, at = key.partition('@')
        if not at:
            return [e for e in ev if e.get('kind') == k]
        try:
            at = float(at)
        except ValueError:
            die(f'{CUES}: bad key {key!r} (use kind or kind@seconds)')
        c = [e for e in ev if e.get('kind') == k and abs(float(e['t']) - at) <= .06]
        return sorted(c, key=lambda e: abs(float(e['t']) - at))[:1]

    def each(key):
        h = hits(key)
        if h:
            used.add(key)
        else:
            log(f'warning: {CUES} {key!r} matches no cue')
        return h

    for key, x in (C.get('gain') or {}).items():
        for e in each(key):
            e['gain'] = float(e.get('gain', 1.0)) * float(x)
    for key, x in (C.get('shift') or {}).items():
        for e in each(key):
            e['t'] = round(float(e['t']) + float(x), 4)
    drop = set()
    for key in C.get('drop') or []:
        drop.update(id(e) for e in each(key))
    ev = [e for e in ev if id(e) not in drop]
    for e in C.get('add') or []:
        if 't' not in e or 'kind' not in e:
            die(f'{CUES}: every "add" cue needs t and kind: {e}')
        ev.append(dict(e))
    ev.sort(key=lambda e: float(e['t']))
    n = sum(len(C.get(k) or {}) for k in ('gain', 'shift', 'drop', 'add'))
    return ev, f'{CUES}: {n} edits applied'


def write_events(page_ev):
    d = out_dir('audio')
    (d / 'events_page.json').write_text(json.dumps(page_ev, indent=1), encoding='utf-8')
    ev, note = apply_cues(page_ev)
    (d / 'events.json').write_text(json.dumps(ev, indent=1), encoding='utf-8')
    return ev, note


def cmd_events(a):
    S = Session('half', True, a.html, quiet=True)
    try:
        pg, info, _ = S.open()
        ev, note = write_events(pg.evaluate('window.EVENTS || []'))
        kinds = {}
        for e in ev:
            kinds[e['kind']] = kinds.get(e['kind'], 0) + 1
        log(f'saved out/audio/events.json: {len(ev)} events over {info["LEN"]:.2f} s  ' + ', '.join(f'{k} x{v}' for k, v in sorted(kinds.items())))
        if note:
            log('  ' + note)
    finally:
        S.close()


def cmd_sound(a):
    sc = SOUND / 'score.py'
    if not sc.exists():
        die(f'sound library not found at {sc}')
    page = project() / 'out' / 'audio' / 'events_page.json'
    if not page.exists():
        log('no out/audio/events_page.json yet: running events first')
        cmd_events(a)
    else:   # re-apply cues.json without a browser boot (sound-only edits)
        pev = json.loads(page.read_text(encoding='utf-8'))
        ev, note = write_events(pev)
        log(f'events: {len(pev)} cues from the page' + (f'; {note} -> {len(ev)} cues' if note else ''))
    r = subprocess.run([sys.executable, str(sc), str(project()), *a.rest])
    if r.returncode != 0:
        return r.returncode
    log('sound check (sound/check.py):')
    return subprocess.run([sys.executable, str(SOUND / 'check.py'), str(project())]).returncode


def cmd_mux(a):
    cfg = load_cfg()
    v = Path(a.video) if a.video else project() / 'out' / 'film_silent.mp4'
    au = Path(a.audio) if a.audio else project() / 'out' / 'audio' / 'mix.wav'
    out = Path(a.out) if a.out else out_dir() / 'film.mp4'
    for p, what in ((v, 'video (run encode)'), (au, 'audio (run sound)')):
        if not p.exists():
            die(f'missing {what}: {p}')
    L = cfg['frames'] / cfg['fps']
    cmd = [ffmpeg_bin(), '-hide_banner', '-loglevel', 'error', '-y', '-i', str(v), '-i', str(au), '-map', '0:v:0', '-map', '1:a:0', '-c:v', 'copy',
           '-bsf:v', 'h264_metadata=colour_primaries=1:transfer_characteristics=1:matrix_coefficients=1:video_full_range_flag=0', *BT709_TAGS,
           '-af', 'apad', '-c:a', 'aac', '-b:a', '192k', '-ar', '48000', '-ac', '2', '-t', f'{L:.6f}', '-movflags', '+faststart', str(out)]
    if subprocess.run(cmd).returncode != 0:
        die('mux failed')
    log(f'muxed {out}')


def cmd_check(a):
    sys.path.insert(0, str(Path(__file__).resolve().parent))
    import checks
    p = Path(a.file) if a.file else None
    if p is None:
        o = project() / 'out'
        p = o / 'film.mp4' if (o / 'film.mp4').exists() and not a.no_audio else o / 'film_silent.mp4'
    return checks.run(p, project(), no_audio=a.no_audio)


# ============================================================ main
def main(argv=None):
    global ARGS
    argv = sys.argv[1:] if argv is None else list(argv)
    if argv and argv[0] == 'ffmpeg':   # pass everything through untouched (argparse would eat -version, -i, ...)
        return subprocess.run([ffmpeg_bin(), *argv[1:]]).returncode
    ap = argparse.ArgumentParser(prog='glint.py', description='Glint: crafted motion films in code (three.js on the GPU)')
    ap.add_argument('--project', help='film folder (default: the current folder)')
    sp = ap.add_subparsers(dest='cmd', required=True)

    def common(p, res='1x', sub=None, query=True):
        p.add_argument('--res', default=res, help='half | 1x | 1.5x | 2x')
        p.add_argument('--html', default='film.html')
        p.add_argument('--allow-cpu', action='store_true', help='allow software WebGL (slow, never for finals)')
        p.add_argument('--timeout', type=float, default=300, help='seconds to wait for window.READY (errors abort at once)')
        if query:
            p.add_argument('--query', help='extra URL parameters for the page, e.g. "debug=1&hide=water" (read with URLSearchParams)')
        if sub is not None:
            p.add_argument('--sub', type=int, default=sub, help='subframes per frame (AA + motion blur + DOF + soft shadows)')

    p = sp.add_parser('new', help='make a film project from the template')
    p.add_argument('dir')
    p.add_argument('--kind', default='list', choices=list(KINDS), help='list | launch | loop | ident: sets loop, length, music sections, brief.md beat table')
    p.add_argument('--format', default='4:5', help=', '.join(FORMATS))
    p.add_argument('--seconds', type=float, help='default per kind: list 30, launch 16, loop 8, ident 6 (a list with --items: about 2.2 s per item + 7 s)')
    p.add_argument('--items', type=int, help='list only: the number of items; the beat table gets exactly this many item rows')
    p.add_argument('--loop', action='store_true', help='make any kind a seamless loop')
    p.add_argument('--style', help='music style: ' + ', '.join(STYLE_BPM))
    p.add_argument('--name')
    p.add_argument('--force', action='store_true')
    sp.add_parser('doctor', help='check python deps, chromium, ffmpeg, GPU')
    p = sp.add_parser('still', help='one frame at time T as a PNG (out/stills)')
    p.add_argument('t', type=float)
    p.add_argument('--n', type=int, default=16)
    p.add_argument('--out')
    p.add_argument('--crop', help='x,y,w,h in output pixels (or fractions 0..1): judge a detail; with --res 2x the crop has real detail')
    p.add_argument('--zoom', type=float, default=1.0, help='enlarge the crop (Lanczos), e.g. 2')
    common(p)
    p = sp.add_parser('stills', help='several times on one labelled sheet (one page boot for all)')
    p.add_argument('times')
    p.add_argument('--n', type=int, default=4)
    p.add_argument('--cols', type=int, default=4)
    p.add_argument('--w', type=int, default=400)
    p.add_argument('--out')
    p.add_argument('--crop', help='x,y,w,h in output pixels (or fractions 0..1), the same crop of every time')
    p.add_argument('--zoom', type=float, default=1.0, help='enlarge the crop (Lanczos)')
    common(p, 'half')
    p = sp.add_parser('preview', help='fast mp4 + contact sheet (1 still per second)')
    p.add_argument('--from', dest='start', type=float)
    p.add_argument('--to', dest='end', type=float)
    p.add_argument('--out')
    common(p, 'half', 1)
    p = sp.add_parser('sheet', help='motion / WOW sheet: frames from --from to --to at --fps per second (from the newest video, else rendered)')
    p.add_argument('--from', dest='start', type=float)
    p.add_argument('--to', dest='end', type=float)
    p.add_argument('--fps', type=float, default=2, help='frames per second of film time (motion sheet 2, WOW sheet 10)')
    p.add_argument('--video', help='read frames from this video (default: the newest of out/film.mp4, film_silent.mp4, preview.mp4)')
    p.add_argument('--render', action='store_true', help='render the frames from the page instead of reading a video')
    p.add_argument('--n', type=int, default=4, help='subframes when rendering')
    p.add_argument('--cols', type=int)
    p.add_argument('--w', type=int, default=240)
    p.add_argument('--out')
    common(p, 'half')
    p = sp.add_parser('seam', help='loop seam sheet: last 8 + first 8 frames, brightness and step at the seam')
    p.add_argument('--k', type=int, default=8)
    p.add_argument('--video', help='default: out/film.mp4 or film_silent.mp4 when newer than film.html, else rendered at final settings')
    p.add_argument('--render', action='store_true')
    p.add_argument('--n', type=int)
    p.add_argument('--w', type=int, default=240)
    p.add_argument('--out')
    common(p, None)
    p = sp.add_parser('time', help='seconds per frame at film.json render settings (after warming every material)')
    p.add_argument('--frames')
    common(p, None, 0)
    p = sp.add_parser('final', help='resumable lossless chunks (FFV1), a fresh page per chunk')
    p.add_argument('--chunks', help='chunk folder (default out/chunks)')
    p.add_argument('--nchunks', type=int)
    p.add_argument('--res')
    p.add_argument('--sub', type=int)
    p.add_argument('--html', default='film.html')
    p.add_argument('--timeout', type=float, default=300)
    p.add_argument('--fresh', action='store_true', help='delete old chunks and start again')
    p.add_argument('--retries', type=int, default=3)
    p = sp.add_parser('encode', help='chunks -> out/film_silent.mp4 (x264 High CRF 14, yuv420p, CFR, bt709, faststart)')
    p.add_argument('--chunks')
    p.add_argument('--nchunks', type=int)
    p.add_argument('--out')
    p = sp.add_parser('events', help='window.EVENTS -> out/audio/events.json')
    p.add_argument('--html', default='film.html')
    p = sp.add_parser('sound', help='score + master the sound (sound/score.py) -> out/audio/mix.wav')
    p.add_argument('--html', default='film.html')
    p.add_argument('rest', nargs=argparse.REMAINDER)
    p = sp.add_parser('mux', help='out/film_silent.mp4 + out/audio/mix.wav -> out/film.mp4')
    p.add_argument('--video')
    p.add_argument('--audio')
    p.add_argument('--out')
    p = sp.add_parser('check', help='the export gate (exit 1 on fail)')
    p.add_argument('file', nargs='?')
    p.add_argument('--no-audio', action='store_true')
    p = sp.add_parser('ffmpeg', help='run the bundled ffmpeg (imageio-ffmpeg) with these arguments; it is often not on PATH')
    p.add_argument('rest', nargs=argparse.REMAINDER)
    ARGS, extra = ap.parse_known_args(argv)
    if extra:
        if ARGS.cmd != 'sound':
            ap.error('unrecognized arguments: ' + ' '.join(extra))
        ARGS.rest = list(ARGS.rest or []) + extra
    global READY_TIMEOUT
    READY_TIMEOUT = getattr(ARGS, 'timeout', None) or 300
    fn = globals()['cmd_' + ARGS.cmd]
    try:
        return fn(ARGS) or 0
    except FilmError as e:
        die(str(e))


if __name__ == '__main__':
    sys.exit(main())
