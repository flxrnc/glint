"""Glint mastering: gentle glue compression, loudness to -14 LUFS (BS.1770-4, gated), true peak under the ceiling.

    python master.py IN.wav OUT.wav [--target -14] [--ceiling -2] [--loop]

The true-peak control only touches the few samples that need it (4x oversampled detector, 3 ms look-ahead,
smooth 80 ms release), so it never pumps; the glue compressor is slow and capped at 3 dB.
The default ceiling is -2 dBTP so the file stays under -1 dBTP after the AAC encode of the mux step.
Spectral mud: when 200-500 Hz holds more than -9 dB of the mix (the check fails above -8), a smooth zero-phase
bell around 320 Hz trims it (at most 5 dB) and the report says what to change if that is not enough.
"""
import argparse
import os
import sys

import numpy as np
from scipy.ndimage import minimum_filter1d, uniform_filter1d
from scipy.signal import resample_poly

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from core import SR, hp, circ, integrated_lufs, true_peak_db, read_wav, write_wav, db2lin, lin2db  # noqa: E402

BLK = 48  # 1 ms control blocks


def _smooth_db(target_db, att_ms, rel_ms, loop):
    """One-pole smoothing of a gain curve in dB at 1 ms steps (attack when the gain falls, release when it rises)."""
    a_att = np.exp(-1.0 / max(1e-3, att_ms))
    a_rel = np.exp(-1.0 / max(1e-3, rel_ms))
    out = np.empty_like(target_db)
    passes = 2 if loop else 1
    cur = 0.0
    for _ in range(passes):
        for i in range(len(target_db)):
            g = target_db[i]
            cur = g + (cur - g) * (a_att if g < cur else a_rel)
            out[i] = cur
    return out


def _to_samples(g_blk, n):
    centers = np.arange(len(g_blk)) * BLK + BLK / 2
    return np.interp(np.arange(n), centers, g_blk)


def glue(x, ratio=1.5, knee=6.0, max_gr=3.0, att_ms=30.0, rel_ms=300.0, loop=False):
    """Slow bus compression on the loud passages only. Returns (y, max gain reduction dB)."""
    n = len(x)
    nb = int(np.ceil(n / BLK))
    p = np.pad((x ** 2).max(1), (0, nb * BLK - n)).reshape(nb, BLK).mean(1)
    p = uniform_filter1d(p, 10, mode='wrap' if loop else 'nearest')
    lev = 10 * np.log10(p + 1e-12)
    active = lev > lev.max() - 40
    th = np.percentile(lev[active], 90) - 3.0 if active.any() else 0.0
    over = lev - th
    gr = np.where(over <= -knee / 2, 0.0,
                  np.where(over >= knee / 2, over * (1 - 1 / ratio), (1 - 1 / ratio) * (over + knee / 2) ** 2 / (2 * knee)))
    gr = np.minimum(gr, max_gr)
    g = _smooth_db(-gr, att_ms, rel_ms, loop)
    return x * db2lin(_to_samples(g, n))[:, None], float(-g.min())


def tp_limit(x, ceiling_db, loop=False, look_ms=3, rel_ms=80):
    """Keep the 4x-oversampled peak under ceiling_db with a smooth gain that is always below what each sample needs."""
    n = len(x)
    pad = 64
    xx = np.concatenate([x[-pad:], x, x[:pad]]) if loop else np.concatenate([np.zeros((pad, 2)), x, np.zeros((pad, 2))])
    up = np.abs(resample_poly(xx, 4, 1, axis=0))[4 * pad:4 * (pad + n)].max(1)
    nb = int(np.ceil(n / BLK))
    pk = np.pad(up, (0, nb * BLK * 4 - len(up))).reshape(nb, BLK * 4).max(1)
    need = np.minimum(0.0, ceiling_db - lin2db(pk))
    if need.min() >= 0:
        return x.copy(), 0.0, 0.0
    L = int(look_ms)
    mode = 'wrap' if loop else 'nearest'
    m = minimum_filter1d(need, 4 * L + 1, mode=mode)
    a = np.exp(-1.0 / rel_ms)
    r = np.empty_like(m)
    cur = 0.0
    for _ in range(2 if loop else 1):
        for i in range(len(m)):
            cur = min(m[i], cur * a)
            r[i] = cur
    g = uniform_filter1d(r, 2 * L + 1, mode=mode)
    g = np.minimum(g, need)
    y = x * db2lin(_to_samples(g, n))[:, None]
    return y, float(-g.min()), float(np.mean(g < -1.0) * 100)


def band_share(x, lo, hi):
    """dB of the whole mix (mono, above 20 Hz) that lies in [lo, hi) Hz: the same measure as check.py"""
    xm = x.mean(1) if x.ndim == 2 else x
    X = np.abs(np.fft.rfft(xm)) ** 2
    f = np.fft.rfftfreq(len(xm), 1 / SR)
    return float(10 * np.log10(X[(f >= lo) & (f < hi)].sum() / (X[f >= 20].sum() + 1e-20) + 1e-20))


MUD_LIMIT, MUD_AIM, MUD_MAX_CUT = -8.0, -9.0, 5.0


def demud(x, loop=False, aim=MUD_AIM, max_cut=MUD_MAX_CUT):
    """Gentle low-mid trim: a zero-phase bell (about 1.5 octaves wide, centred at 320 Hz) deep enough to bring the
    200-500 Hz share down to `aim` dB, never deeper than max_cut. -> (y, cut dB, share before, share after)"""
    m0 = band_share(x, 200, 500)
    if m0 <= aim:
        return x, 0.0, m0, m0
    n = len(x)
    pad = 0 if loop else SR // 2     # a loop is circular already; a film gets silence on both sides for the FFT
    xx = np.pad(x, ((pad, pad), (0, 0)))
    Xf = np.fft.rfft(xx, axis=0)
    f = np.fft.rfftfreq(len(xx), 1 / SR)
    bell = np.exp(-0.5 * (np.log2(np.maximum(f, 1.0) / 320.0) / 0.75) ** 2)[:, None]
    cut, y, m = 0.0, x, m0
    for _ in range(6):
        cut = min(max_cut, cut + 1.25 * (m - aim))
        y = np.fft.irfft(Xf * db2lin(-cut * bell), n=len(xx), axis=0)[pad:pad + n]
        m = band_share(y, 200, 500)
        if m <= aim + .05 or cut >= max_cut:
            break
    return y, cut, m0, m


def master(x, target=-14.0, ceiling=-2.0, loop=False, log=print):
    """-> (mastered stereo array, report dict)."""
    x = np.asarray(x, float)
    x = circ(lambda z: hp(z, 22), x) if loop else hp(x, 22)
    x, mud_cut, mud0, mud1 = demud(x, loop)
    if mud_cut > 0:
        log(f'  master: low-mid mud: 200-500 Hz was {mud0:.1f} dB of the mix (check limit {MUD_LIMIT:g}); '
            f'trimmed {mud_cut:.1f} dB around 320 Hz -> {mud1:.1f} dB')
        if mud1 > MUD_LIMIT:
            log('  master: still muddy after the maximum trim. Fix: move music.key up (the bass and pads move up with the '
                'tonic: e.g. F# minor -> A minor), or pick a lighter style (music-box-waltz, minimal-pulse), or lower '
                'the gain of low pitched cues (sub, piano, mallet) in film.html')
    x, glue_gr = glue(x, loop=loop)
    i0 = integrated_lufs(x, loop)
    gain = target - i0
    y, lim_gr, lim_pct = x, 0.0, 0.0
    ceil_eff = ceiling - 0.15
    for it in range(6):
        y, lim_gr, lim_pct = tp_limit(x * db2lin(gain), ceil_eff, loop)
        I = integrated_lufs(y, loop)
        tp = true_peak_db(y, loop)
        if tp > ceiling:
            ceil_eff -= 0.1 + (tp - ceiling)
            continue
        if abs(I - target) <= 0.05:
            break
        gain += target - I
    report = dict(lufs=round(I, 2), true_peak=round(tp, 2), gain_db=round(gain, 2), glue_max_gr_db=round(glue_gr, 2),
                  mud_before_db=round(mud0, 2), mud_trim_db=round(mud_cut, 2), mud_after_db=round(mud1, 2),
                  limiter_max_gr_db=round(lim_gr, 2), limiter_time_over_1db_pct=round(lim_pct, 2))
    log(f'  master: {I:.2f} LUFS, true peak {tp:.2f} dBTP (ceiling {ceiling}), gain {gain:+.1f} dB, '
        f'glue max {glue_gr:.1f} dB, peak control max {lim_gr:.1f} dB, {lim_pct:.1f} % of the time over 1 dB')
    if lim_pct > 3:
        log('  master: note: peak control works more than 3 % of the time; lower the loudest hits or the kick')
    return y, report


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('inp')
    ap.add_argument('out')
    ap.add_argument('--target', type=float, default=-14.0)
    ap.add_argument('--ceiling', type=float, default=-2.0)
    ap.add_argument('--loop', action='store_true')
    a = ap.parse_args()
    x, sr = read_wav(a.inp)
    if sr != SR:
        sys.exit(f'{a.inp}: {sr} Hz, Glint works at {SR} Hz')
    if x.shape[1] == 1:
        x = np.repeat(x, 2, 1)
    y, _ = master(x, a.target, a.ceiling, a.loop)
    write_wav(a.out, y)


if __name__ == '__main__':
    main()
