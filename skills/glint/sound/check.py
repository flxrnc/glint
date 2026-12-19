"""Glint sound check: measures a mix and fails loudly. Exit code 1 on any FAIL.

    python check.py <project>              checks <project>/out/audio/mix.wav against film.json + score.json
    python check.py --wav some.wav [--loop] checks any 48 kHz stereo wav on its own

Tests: format and length, integrated loudness (-14 LUFS +-1, BS.1770-4 gated), true peak (<= -1 dBTP, 4x),
a loud first second, silence gaps, clicks and discontinuities, hits against events (placement and how
much each one stands out in the mix), spectral balance, mono safety, the ending (decay to silence) or the
loop seam. Writes out/audio/check_sound.json and out/audio/spectrogram.png. It measures; taste needs ears.
"""
import argparse
import json
import os
import sys
from pathlib import Path

import numpy as np
from scipy.signal import butter, sosfiltfilt

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from core import SR, read_wav, integrated_lufs, true_peak_db, block_loudness, lin2db, write_png, movavg  # noqa: E402

RES = []


def T(name, status, txt):
    RES.append(dict(test=name, status=status, detail=txt))
    print(f'[{status}] {name}: {txt}')


def bpf(x, lo, hi, order=4):
    if hi >= SR / 2 - 100:
        return sosfiltfilt(butter(order, lo, btype='highpass', fs=SR, output='sos'), x, axis=0)
    return sosfiltfilt(butter(order, [lo, hi], btype='bandpass', fs=SR, output='sos'), x, axis=0)


def rms_db(x, a, b):
    a, b = max(0, int(a * SR)), max(int(a * SR) + 1, int(b * SR))
    seg = x[a:b]
    return float(lin2db(np.sqrt(np.mean(seg ** 2)) if len(seg) else 0.0))


def spectrogram_png(x, path, sections=(), events=(), loop=False):
    xm = x.mean(1)
    W, H = 1600, 560
    win = 4096
    hop = max(1, len(xm) // W)
    pad = np.pad(xm, (win // 2, win))
    idx = np.arange(W) * hop
    frames = np.stack([pad[i:i + win] for i in idx]) * np.hanning(win)
    S = np.abs(np.fft.rfft(frames, axis=1)) ** 2
    f = np.fft.rfftfreq(win, 1 / SR)
    fr = np.geomspace(30, 16000, H)[::-1]
    cols = np.stack([np.interp(fr, f, s) for s in S], 1)
    d = 10 * np.log10(cols + 1e-14)
    top = np.percentile(d, 99.7)
    v = np.clip((d - (top - 80)) / 80, 0, 1)
    anchors = np.array([[0, 0, 4], [40, 11, 84], [101, 21, 110], [159, 42, 99], [212, 72, 66], [245, 125, 21], [250, 193, 39], [252, 255, 164]], float)
    pos = np.linspace(0, 1, len(anchors))
    img = np.stack([np.interp(v, pos, anchors[:, c]) for c in range(3)], -1)
    img = np.concatenate([np.full((14, W, 3), 18.0), img, np.full((10, W, 3), 18.0)], 0)
    sec = len(xm) / SR
    for s in range(int(sec) + 1):
        c = min(W - 1, int(s / sec * W))
        img[-10:-4 if s % 5 else -1, c] = 150
    for t in sections:
        c = min(W - 1, int(t / sec * W))
        img[:, c] = img[:, c] * 0.5 + 110
    for t in events:
        c = int(min(W - 2, max(0, t / sec * W)))
        img[2:12, c:c + 2] = (90, 220, 255)
    # frequency guides at 100 Hz, 1 kHz, 10 kHz
    for g in (100, 1000, 10000):
        r = 14 + int(np.argmin(np.abs(fr - g)))
        img[r, ::6] = 200
    write_png(path, np.clip(img, 0, 255).astype(np.uint8))


def check(wav, film=None, score=None, loop=None, out_dir=None):
    x, sr = read_wav(wav)
    if x.shape[1] == 1:
        x = np.repeat(x, 2, 1)
    n = len(x)
    LEN = n / SR
    loop = bool(film.get('loop')) if (loop is None and film) else bool(loop)
    xm = x.mean(1)
    # ---- format
    if film:
        want = int(round(int(film['frames']) / float(film.get('fps', 60)) * SR))
        T('format', 'OK' if (sr == SR and n == want and x.shape[1] == 2) else 'FAIL',
          f'{sr} Hz, {x.shape[1]} ch, {n} samples = {LEN:.4f} s (film: {want} samples)')
    else:
        T('format', 'OK' if sr == SR else 'FAIL', f'{sr} Hz, {x.shape[1]} ch, {LEN:.3f} s')
    # ---- loudness, peak
    I = integrated_lufs(x, loop)
    TP = true_peak_db(x, loop)
    T('loudness', 'OK' if abs(I + 14) <= 1.0 else 'FAIL', f'{I:.2f} LUFS integrated (target -14 +-1)')
    T('true peak', 'OK' if TP <= -1.0 else 'FAIL', f'{TP:.2f} dBTP (limit -1.0; -2 leaves room for the AAC encode)')
    tm, lm, _ = block_loudness(x, loop=loop)
    tm = tm + 0.2
    first = lm[tm <= 1.0].max() if (tm <= 1.0).any() else -99
    T('first second', 'OK' if first >= I - 3 else 'WARN' if first >= I - 6 else 'FAIL',
      f'loudest momentary in 0-1 s {first:.1f} LUFS against {I:.1f} integrated')
    # ---- silence gaps
    end_t = LEN if loop or not score or score.get('final_chord_t') is None else score['final_chord_t'] + 1.0
    quiet = (lm < -45) & (tm >= 0.3) & (tm <= end_t)
    gaps, run = [], None
    for t, qv in zip(tm, quiet):
        if qv and run is None:
            run = t
        if not qv and run is not None:
            gaps.append((run, t))
            run = None
    if run is not None:
        gaps.append((run, tm[quiet][-1]))
    long_gaps = [(round(a, 2), round(b - a, 2)) for a, b in gaps if b - a >= 1.0]
    T('silence gaps', 'FAIL' if long_gaps else 'OK',
      f'momentary loudness under -45 LUFS for >= 1 s before the ending: {long_gaps or "none"}; lowest {lm[(tm >= .3) & (tm <= end_t)].min():.1f} LUFS')
    # ---- clicks
    wrapx = np.concatenate([x[-SR:], x, x[:SR]]) if loop else np.concatenate([np.zeros((SR, 2)), x, np.zeros((SR, 2))])
    hf = bpf(wrapx.mean(1), 10000, SR / 2)
    e1 = np.sqrt(movavg(hf ** 2, 48))
    bg = np.sqrt(movavg(hf ** 2, 4800)) + 1e-6
    cr = e1 / bg
    pk = np.where((cr[1:-1] > cr[:-2]) & (cr[1:-1] >= cr[2:]) & (cr[1:-1] > 5) & (e1[1:-1] > 10 ** (-60 / 20)))[0] + 1
    times = (pk - SR) / SR
    times = times[(times >= 0) & (times < LEN)]
    known = []
    if score:
        known = [e['t'] for e in score.get('events', [])] + score.get('music_onsets', []) + score.get('kicks', [])
        known += [e['start'] for e in score.get('events', [])] + [e['start'] + e['len'] for e in score.get('events', [])]
    spans = [(e['start'], e['start'] + e['len']) for e in (score or {}).get('events', []) if e['anchor'] in ('start', 'end') and e['kind'] != 'room']
    known = np.array(sorted(known)) if known else np.array([-9.0])

    def near(c):   # a spike next to a note or an event, or inside a textured effect (crackle, creak, riser), is the sound itself
        for cc in ((c, c - LEN, c + LEN) if loop else (c,)):
            if np.min(np.abs(known - cc)) <= 0.035 or any(a - .01 <= cc <= b + .01 for a, b in spans):
                return True
        return False
    stray = [round(float(c), 3) for c in times if not near(c)]
    step = np.abs(np.diff(wrapx, axis=0)).max(1)[SR - 1:SR - 1 + n + (1 if loop else 0)]
    big = np.where(step > 0.35)[0]
    big = [round(i / SR, 3) for i in big if not near(i / SR)]
    T('clicks', 'FAIL' if (len(stray) > 2 or big) else 'WARN' if stray else 'OK',
      f'broadband spikes > 10 kHz away from any event or note: {stray[:8] or "none"}; sample steps > 0.35: {big[:8] or "none"}; '
      f'sample peak {lin2db(np.abs(x).max()):.1f} dBFS')
    # ---- hits against events
    if score and score.get('events'):
        ev = [e for e in score['events'] if e['anchor'] in ('attack', 'peak')]
        pl = [abs(e.get('placed_ms', 0.0)) for e in ev]
        jumps = []
        bands = [bpf(wrapx, 100, 1000), bpf(wrapx, 1000, 8000)]
        for e in ev:
            t = e['t'] + 1.0   # wrapx starts 1 s early
            if e['anchor'] == 'attack':
                a, b = (t + .004, t + .040), (t - .050, t - .006)
            else:
                a, b = (t - .05, t + .05), (t - .4, t - .25)
            jumps.append(max(rms_db(z, *a) - rms_db(z, *b) for z in bands))
        jumps = np.array(jumps)
        weak = [f"{e['kind']}@{e['t']:.2f}" for e, j in zip(ev, jumps) if j < 1.0]
        T('hits placed on events', 'OK' if (not pl or max(pl) <= 1.0) else 'FAIL',
          f'{len(ev)} hits/passes, anchor lands {max(pl) if pl else 0:.3f} ms or closer to its event time t')
        T('hits stand out', 'OK' if np.mean(jumps >= 1.0) >= .8 else 'WARN',
          f'level jump at the event (best of 0.1-1 / 1-8 kHz): median {np.median(jumps):+.1f} dB, {int(np.sum(jumps >= 1.0))}/{len(ev)} >= +1 dB; buried: {weak[:6] or "none"}')
        print('     t        kind       anchor  placed ms  jump dB  note')
        for e, j in zip(ev, jumps):
            print(f"     {e['t']:7.3f}  {e['kind']:10s} {e['anchor']:7s} {e.get('placed_ms', 0):+8.3f}  {j:+7.1f}  {e.get('note') or ''}")
    # ---- spectral balance
    X = np.abs(np.fft.rfft(xm)) ** 2
    f = np.fft.rfftfreq(len(xm), 1 / SR)
    tot = X[(f >= 20)].sum() + 1e-20
    band = lambda a, b: float(10 * np.log10(X[(f >= a) & (f < b)].sum() / tot + 1e-20))
    ED = [20, 60, 120, 250, 500, 1000, 2000, 5000, 9000, 20000]
    print('     spectrum, dB of total: ' + '  '.join(f'{a}-{b}: {band(a, b):.1f}' for a, b in zip(ED, ED[1:])))
    low, mud, pres, harsh, air = band(20, 250), band(200, 500), band(2000, 5000), band(5000, 9000), band(5000, 20000)
    ok = -14 <= low <= -1.5 and mud <= -8 and harsh <= -16 and air >= -36
    T('spectral balance', 'OK' if ok else 'FAIL',
      f'below 250 Hz {low:.1f} (-14..-1.5), 200-500 Hz {mud:.1f} (<= -8, no mud), 2-5 kHz {pres:.1f}, 5-9 kHz {harsh:.1f} (<= -16, not harsh), above 5 kHz {air:.1f} (>= -36, not dull)')
    mr = (score or {}).get('master') or {}
    if mr.get('mud_trim_db'):
        print(f"     (the master already trimmed {mr['mud_trim_db']:.1f} dB of low-mid: {mr.get('mud_before_db')} -> {mr.get('mud_after_db')} dB)")
    if not ok:
        fixes = []
        if mud > -8:
            fixes.append('MUD (200-500 Hz too strong): move music.key up a third or more (F# minor -> A minor, D -> F), or use '
                         'music-box-waltz / minimal-pulse, or lower low pitched cues (sub, piano, mallet); then glint.py sound again')
        if low > -1.5:
            fixes.append('TOO MUCH BASS: fewer or quieter sub / kick / impact cues, or a higher key')
        if low < -14:
            fixes.append('THIN (no low end): add sub or kick cues on the big landings, or use warm-cinematic-swell / felt-piano-calm')
        if harsh > -16:
            fixes.append('HARSH (5-9 kHz): fewer or quieter ting / chime / shaker / crackle / frost cues, lower whoosh gain')
        if air < -36:
            fixes.append('DULL (nothing above 5 kHz): add ting or shaker cues, or a brighter style (music-box-waltz)')
        for fx_ in fixes:
            print('     fix: ' + fx_)
    mono = rms_db(xm, 0, LEN) - rms_db(x, 0, LEN)
    T('mono safe', 'OK' if mono > -3 else 'FAIL', f'mono sum {mono:+.1f} dB against stereo')
    # ---- ending or seam
    if loop:
        y = np.concatenate([x[-SR:], x[:SR]])
        k = SR
        seam = float(np.abs(x[0] - x[-1]).max())
        d = np.abs(np.diff(y, axis=0)).max(1)
        local = float(np.percentile(np.concatenate([d[k - 4800:k - 2], d[k + 1:k + 4800]]), 99.9))
        d2 = np.abs(y[2:] - 2 * y[1:-1] + y[:-2]).max(1)   # d2[j] centred on sample j + 1; the seam sits between k - 1 and k
        s2 = float(d2[k - 3:k + 1].max())
        l2 = float(np.percentile(np.concatenate([d2[k - 4800:k - 4], d2[k + 2:k + 4800]]), 99.9))
        lv = rms_db(y, (k - 4800) / SR, k / SR) - rms_db(y, k / SR, (k + 4800) / SR)
        ok = seam <= max(1.5 * local, 0.01) and s2 <= max(2.0 * l2, 0.002) and abs(lv) < 9
        T('loop seam', 'OK' if ok else 'FAIL',
          f'last -> first sample step {seam:.5f} (99.9 % of the steps within 100 ms: {local:.5f}); curvature at the seam {s2:.5f} '
          f'(99.9 % around it {l2:.5f}); last 100 ms vs first 100 ms {lv:+.1f} dB')
    else:
        tail = rms_db(x, LEN - .05, LEN)
        q = [rms_db(x, LEN - 2.0 + .5 * i, LEN - 1.5 + .5 * i) for i in range(4)]
        dec = all(q[i + 1] <= q[i] + 1.5 for i in range(3))
        ft = score.get('final_chord_t') if score else None
        T('ending', 'OK' if (tail <= -50 and dec) else 'FAIL',
          f'final chord at {ft} s; last 2 s in 0.5 s steps {" ".join(f"{v:.0f}" for v in q)} dBFS (decays: {dec}); last 50 ms {tail:.0f} dBFS (<= -50)')
    # ---- picture
    if out_dir:
        secs = [s['t'] for s in (score or {}).get('sections', [])]
        evs = [e['t'] for e in (score or {}).get('events', [])]
        spectrogram_png(x, Path(out_dir) / 'spectrogram.png', secs, evs, loop)
        print(f'     wrote {Path(out_dir) / "spectrogram.png"}')
    fails = [r['test'] for r in RES if r['status'] == 'FAIL']
    rep = dict(wav=str(wav), lufs=round(I, 2), true_peak=round(TP, 2), results=RES, passed=not fails)
    if out_dir:
        (Path(out_dir) / 'check_sound.json').write_text(json.dumps(rep, indent=1), encoding='utf-8')
    print('SOUND CHECK:', 'PASS' if not fails else f'FAIL {fails}')
    return not fails


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('project', nargs='?', default=None)
    ap.add_argument('--wav', default=None)
    ap.add_argument('--loop', action='store_true')
    a = ap.parse_args()
    if a.wav:
        ok = check(a.wav, None, None, a.loop, Path(a.wav).parent)
    else:
        proj = Path(a.project or '.')
        film = json.loads((proj / 'film.json').read_text(encoding='utf-8'))
        out = proj / 'out' / 'audio'
        sp = out / 'score.json'
        score = json.loads(sp.read_text(encoding='utf-8')) if sp.exists() else None
        ok = check(out / 'mix.wav', film, score, None, out)
    sys.exit(0 if ok else 1)


if __name__ == '__main__':
    main()
