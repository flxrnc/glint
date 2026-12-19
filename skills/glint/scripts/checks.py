#!/usr/bin/env python3
"""Glint export gate.  python checks.py out/film.mp4 [--project DIR] [--no-audio]   (or: glint.py check)

Fails (exit 1) on: wrong frame count / size / fps, variable frame rate, missing bt709 tags, black / blank / flash frames,
a loop seam that jumps, loudness off -14 LUFS +-1, true peak above -1 dBTP, missing audio, clearance CONFLICTS.
Warns on: frame-step outliers (sudden jumps; fine for intended cuts, listed with frame numbers).
Writes out/check.json and out/check_sheet.jpg (1 still per second + flagged frames).
"""
import json
import re
import subprocess
import sys
from pathlib import Path


def ffmpeg_bin():
    try:
        import imageio_ffmpeg
        return imageio_ffmpeg.get_ffmpeg_exe()
    except Exception:
        import shutil
        p = shutil.which('ffmpeg')
        if not p:
            raise SystemExit('ffmpeg not found (pip install imageio-ffmpeg)')
        return p


def probe(ff, f):
    err = subprocess.run([ff, '-hide_banner', '-i', str(f)], capture_output=True, text=True, errors='replace').stderr
    r = {'raw': err}
    m = re.search(r'Duration: (\d+):(\d+):([\d.]+)', err)
    if m:
        r['duration'] = int(m[1]) * 3600 + int(m[2]) * 60 + float(m[3])
    vs = [l for l in err.splitlines() if 'Stream #' in l and 'Video:' in l]
    if vs:
        v = vs[0]
        r['video_line'] = v.strip()
        m = re.search(r', (\d{2,5})x(\d{2,5})', v)
        if m:
            r['size'] = (int(m[1]), int(m[2]))
        m = re.search(r'([\d.]+) fps', v)
        if m:
            r['fps'] = float(m[1])
        m = re.search(r'Video: (\w+)', v)
        r['codec'] = m[1] if m else '?'
        m = re.search(r'(yuv\w+|rgb\w+|gbr\w+)(\(([^)]*)\))?', v)
        r['pix_fmt'] = m[1] if m else '?'
        r['color'] = m[3] if m and m[3] else ''
    a = [l for l in err.splitlines() if 'Stream #' in l and 'Audio:' in l]
    r['audio_line'] = a[0].strip() if a else ''
    return r


def packets(ff, f):
    out = subprocess.run([ff, '-v', 'error', '-i', str(f), '-map', '0:v:0', '-c', 'copy', '-f', 'framemd5', '-'], capture_output=True, text=True, errors='replace').stdout
    tb, pts = None, []
    for l in out.splitlines():
        if l.startswith('#tb'):
            m = re.search(r'(\d+)/(\d+)', l)
            tb = int(m[1]) / int(m[2])
        elif l and not l.startswith('#'):
            p = [x.strip() for x in l.split(',')]
            pts.append(int(p[2]))
    return tb, sorted(pts)


def loudness(ff, f):
    err = subprocess.run([ff, '-hide_banner', '-nostats', '-i', str(f), '-map', '0:a:0', '-af', 'ebur128=peak=true', '-f', 'null', '-'], capture_output=True, text=True, errors='replace').stderr
    s = err[err.rfind('Summary:'):]
    I = re.search(r'I:\s+(-?[\d.]+|-inf) LUFS', s)
    P = re.search(r'True peak:\s+Peak:\s+(-?[\d.]+|-inf) dBFS', s, re.S)
    fl = lambda m: (float('-inf') if m[1] == '-inf' else float(m[1])) if m else None
    return fl(I), fl(P)


def frame_stats(ff, f, fps, w=96):
    """per-frame mean luma, std, mean abs step to the previous frame; thumbnails each second"""
    import numpy as np
    from PIL import Image
    r = probe(ff, f)
    W, H = r.get('size', (1440, 1800))
    h = int(round(w * H / W / 2) * 2)
    p = subprocess.Popen([ff, '-v', 'error', '-i', str(f), '-map', '0:v:0', '-vf', f'scale={w}:{h}:flags=area', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'], stdout=subprocess.PIPE)
    n, sz = 0, w * h * 3
    mean, std, step, prev, first, last = [], [], [], None, None, None
    while True:
        b = p.stdout.read(sz)
        if len(b) < sz:
            break
        a = np.frombuffer(b, np.uint8).reshape(h, w, 3).astype(np.float32)
        L = a @ np.array([.2126, .7152, .0722], np.float32)
        mean.append(float(L.mean()))
        std.append(float(L.std()))
        step.append(float(np.abs(a - prev).mean()) if prev is not None else 0.)
        if first is None:
            first = a
        prev = last = a
        n += 1
    p.wait()
    seam = float(np.abs(last - first).mean()) if n > 1 else 0.
    return mean, std, step, seam


def make_sheet(ff, f, out, fps, flagged, cols=6, w=240):
    import numpy as np
    from PIL import Image, ImageDraw
    r = probe(ff, f)
    W, H = r.get('size', (1440, 1800))
    h = int(round(w * H / W / 2) * 2)
    p = subprocess.run([ff, '-v', 'error', '-i', str(f), '-map', '0:v:0', '-vf', f'scale={w}:{h}:flags=area', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'], capture_output=True)
    fr = np.frombuffer(p.stdout, np.uint8)
    N = len(fr) // (w * h * 3)
    fr = fr[:N * w * h * 3].reshape(N, h, w, 3)
    pick = [(i, f'{i / fps:.0f}s', False) for i in range(0, N, int(fps))] + [(i, f'f{i}', True) for i in flagged[:12] if i < N]
    rows = (len(pick) + cols - 1) // cols
    S = Image.new('RGB', (cols * (w + 4) + 4, rows * (h + 4) + 4), (18, 18, 22))
    d = ImageDraw.Draw(S)
    for k, (i, lab, bad) in enumerate(pick):
        x, y = 4 + (k % cols) * (w + 4), 4 + (k // cols) * (h + 4)
        S.paste(Image.fromarray(fr[i]), (x, y))
        d.rectangle([x, y, x + 8 * len(lab) + 10, y + 16], fill=(0, 0, 0))
        d.text((x + 5, y + 2), lab, fill=(255, 80, 80) if bad else (255, 230, 90))
    S.save(out, quality=86)


def run(video, proj=None, no_audio=False):
    import numpy as np
    video = Path(video)
    proj = Path(proj or Path.cwd())
    out = proj / 'out'
    out.mkdir(parents=True, exist_ok=True)
    R = []

    def res(name, ok, detail, warn=False):
        R.append({'check': name, 'status': 'pass' if ok else ('warn' if warn else 'fail'), 'detail': detail})

    if not video.exists():
        print('ERROR: no video at', video)
        return 1
    cfg = {}
    if (proj / 'film.json').exists():
        cfg = json.loads((proj / 'film.json').read_text(encoding='utf-8'))
    ff = ffmpeg_bin()
    P = probe(ff, video)
    fps = cfg.get('fps', P.get('fps', 60))
    NF = cfg.get('frames')
    tb, pts = packets(ff, video)
    n = len(pts)
    res('frames', NF is None or n == NF, f'{n} frames' + (f' (film.json {NF})' if NF else ''))
    d = P.get('duration', 0)
    res('duration', NF is None or abs(d - NF / fps) <= 1.5 / fps, f'{d:.3f} s' + (f' (expected {NF / fps:.3f})' if NF else ''))
    if tb and n > 2:
        dts = np.diff(np.array(pts))
        cfr = bool(np.all(dts == dts[0]))
        rate = 1 / (dts[0] * tb) if dts[0] else 0
        res('fps CFR', cfr and abs(rate - fps) < .01, f'{rate:.3f} fps, ' + ('constant' if cfr else f'VARIABLE steps {sorted(set(dts.tolist()))[:6]}'))
    else:
        res('fps CFR', False, 'cannot read packets')
    size = P.get('size')
    want = (cfg['width'], cfg['height']) if 'width' in cfg else size
    res('size', size == want, f'{size} (expected {want})')
    res('codec', P.get('codec') == 'h264' and P.get('pix_fmt') == 'yuv420p', f'{P.get("codec")} {P.get("pix_fmt")}')
    col = P.get('color', '')
    res('bt709 tags', 'bt709' in col and 'unknown' not in col and 'reserved' not in col, col or 'no colour tags')

    mean, std, step, seam = frame_stats(ff, video, fps)
    N = len(mean)
    black = [i for i in range(N) if mean[i] < 2.0]
    blank = [i for i in range(N) if std[i] < .8 and mean[i] >= 2.0]
    flash = [i for i in range(1, N - 1) if abs(mean[i] - mean[i - 1]) > 18 and abs(mean[i] - mean[i + 1]) > 18 and abs(mean[i - 1] - mean[i + 1]) < 6 and (mean[i] - mean[i - 1]) * (mean[i] - mean[i + 1]) > 0]
    res('no black frames', not black, f'{len(black)} black' + (f': {black[:10]}' if black else ''))
    res('no blank frames', not blank, f'{len(blank)} flat' + (f': {blank[:10]}' if blank else ''))
    res('no flash frames', not flash, f'{len(flash)} single-frame flashes' + (f': {flash[:10]}' if flash else ''))
    st = np.array(step[1:]) if N > 1 else np.zeros(1)
    outl = []
    for i in range(1, N):
        lo, hi = max(1, i - 15), min(N, i + 16)
        nb = np.median(np.array(step[lo:hi])) if hi > lo else 0
        if step[i] > max(4 * nb, nb + 10):
            outl.append(i)
    res('frame steps', not outl, f'median step {np.median(st):.2f}; {len(outl)} jumps' + (f' at frames {outl[:16]} (fine if they are intended cuts)' if outl else ''), warn=True)
    if cfg.get('loop'):
        nb = np.array(step[-8:] + step[1:9])
        lim = max(2.5 * float(np.median(nb)), float(np.median(nb)) + 3)
        res('loop seam', seam <= lim, f'last->first step {seam:.2f} (neighbours median {np.median(nb):.2f}, limit {lim:.2f})')
    if not no_audio:
        if not P.get('audio_line'):
            res('audio present', False, 'no audio stream (mux first, or --no-audio)')
        else:
            I, TP = loudness(ff, video)
            res('audio present', True, P['audio_line'][P['audio_line'].find('Audio:'):][:70])
            res('loudness -14 LUFS', I is not None and -15 <= I <= -13, f'{I} LUFS')
            res('true peak <= -1 dBTP', TP is not None and TP <= -1.0, f'{TP} dBTP')
    cp = out / 'conflicts.json'
    if cp.exists():
        c = json.loads(cp.read_text(encoding='utf-8'))
        names = sorted({x.get('name', '?') for x in c})
        res('CONFLICTS empty', not c, f'{len(c)} clearance violations' + (f' ({", ".join(names[:6])}; first at {c[0].get("t")} s)' if c else ''))
    else:
        res('CONFLICTS empty', False, 'out/conflicts.json missing (written by final)', warn=True)
    flagged = sorted(set(black + blank + flash + outl))
    try:
        make_sheet(ff, video, out / 'check_sheet.jpg', fps, flagged)
    except Exception as e:
        res('sheet', False, str(e), warn=True)
    fails = [r for r in R if r['status'] == 'fail']
    summary = {'video': str(video), 'passed': not fails, 'checks': R, 'flagged_frames': flagged[:200], 'mean_luma_first_last': [round(mean[0], 2), round(mean[-1], 2)] if mean else []}
    (out / 'check.json').write_text(json.dumps(summary, indent=1), encoding='utf-8')
    for r in R:
        print(f'  [{r["status"]:>4}] {r["check"]:<22} {r["detail"]}')
    print('CHECK PASSED' if not fails else f'CHECK FAILED ({len(fails)})', '->', out / 'check.json', '+', out / 'check_sheet.jpg')
    return 0 if not fails else 1


if __name__ == '__main__':
    a = sys.argv[1:]
    proj = a[a.index('--project') + 1] if '--project' in a else None
    files = [x for i, x in enumerate(a) if not x.startswith('--') and (i == 0 or a[i - 1] != '--project')]
    sys.exit(run(files[0] if files else 'out/film.mp4', proj, no_audio='--no-audio' in a))
