"""Glint instruments: every one is `fn(note, vel=0.8, dur=None, seed=0) -> stereo float array (n, 2)`.

note: MIDI number or a name ('D5'); unpitched instruments use it to tune their body or ignore it.
vel: 0..1 (also changes the tone: harder = brighter). dur: seconds of sound to render (the natural decay
is cut there with a short fade); None = the instrument's own length. Peak level is about vel.
No samples: additive, modal and filtered-noise synthesis. Results are cached (do not modify them).
"""
import functools

import numpy as np

from core import (SR, hz, parse_note, tv, nsamp, sstep, nrm, lp, hp, bp, modal, burst, osc, pan2, rng,
                  band_noise, clamp, ar)

_CACHE = {}


def _cached(fn):
    @functools.wraps(fn)
    def wrap(note=None, vel=0.8, dur=None, seed=0, **kw):
        m = parse_note(note)
        v = round(round(float(vel) * 20) / 20, 2)
        d = None if dur is None else round(max(0.05, round(float(dur) * 20) / 20), 2)
        key = (fn.__name__, m, v, d, int(seed) % 4, tuple(sorted(kw.items())))
        y = _CACHE.get(key)
        if y is None:
            y = fn(m, v, d, int(seed) % 4, **kw)
            y = np.asarray(y, float)
            if y.ndim == 1:
                y = pan2(y, 0.0)
            y.flags.writeable = False
            _CACHE[key] = y
        return y
    return wrap


def _end(y, t, dur, att=0.0008, rel=0.06):
    return y * np.minimum(1, t / att) * clamp((dur - t) / rel)


def _pitch_pan(m, k=0.012, lim=0.45):
    return float(np.clip((m - 64) * k, -lim, lim))


# ---------------------------------------------------------------- keys
def _piano_core(m, vel, dur, seed):
    """A warm grand string: stretched partials, a hammer-position comb, two detuned strings, two-stage decay."""
    q = rng('piano', m, seed)
    f = hz(m)
    n = nsamp(dur)
    t = tv(n)
    y = np.zeros(n)
    B = 0.00010 * (f / 262) ** 1.1
    T = min(7.0, 4.0 * (262 / f) ** 0.75)
    for k in range(1, 46):
        fk = k * f * np.sqrt(1 + B * k * k)
        if fk > 9000:
            break
        a = (0.12 + abs(np.sin(np.pi * k / 8.2))) / k ** (1.55 - 0.55 * vel)
        d1 = T * 0.28 / (1 + 0.45 * (k - 1) ** 1.15)
        d2 = T / (1 + 0.22 * (k - 1))
        e = 0.72 * np.exp(-t / d1) + 0.28 * np.exp(-t / d2)
        c = (0.35 + 0.5 * q.random()) / 1200 * np.log(2)
        y += a * e * 0.5 * (np.sin(2 * np.pi * fk * (1 + c) * t + q.uniform(0, 6.3)) + np.sin(2 * np.pi * fk * (1 - c) * t + q.uniform(0, 6.3)))
    y = nrm(y)
    y += 0.06 * vel * nrm(burst(q, dur, 150, 2500, 0.005)) + 0.10 * np.sin(2 * np.pi * 95 * t) * np.exp(-t / 0.035) * (f < 700)
    return y, t, q, f


@_cached
def felt_piano(m, vel=0.7, dur=None, seed=0):
    """A close-miked felt upright: the grand darkened by the felt, a soft felt thup, the key bottoming out."""
    m = 62 if m is None else m
    dur = dur or 2.4
    y, t, q, f = _piano_core(m, vel, dur, seed)
    n = len(t)
    y = nrm(lp(y, min(4000, 600 + 1500 * vel + 0.6 * f), 3))
    th = (0.16 * vel * nrm(lp(q.standard_normal(n), 380)) * np.exp(-t / 0.010)
          + 0.10 * vel * np.sin(2 * np.pi * 72 * t) * np.exp(-t / 0.028)
          + 0.025 * band_noise(q, n, 900, 2600) * np.exp(-t / 0.004))
    y = nrm(_end(y + th, t, dur, 0.0025, 0.10)) * (0.4 + 0.6 * vel)
    return pan2(y, _pitch_pan(m))


@_cached
def celesta(m, vel=0.7, dur=None, seed=0):
    """Hammered steel bars over wooden resonators: a bell with a warm sine body."""
    m = 84 if m is None else m
    dur = dur or 2.2
    f = hz(m)
    t = tv(nsamp(dur))
    q = rng('celesta', m, seed)
    d = 0.9 * (660 / f) ** 0.35
    br = 0.6 + 0.5 * vel
    y = modal([(f, 1, d), (f * 1.0025, 0.45, d * 0.9), (f * 2.756, 0.32 * br, d * 0.28), (f * 5.40, 0.12 * br, d * 0.1),
               (f * 8.93, 0.05 * br, d * 0.05)], dur)
    y += 0.05 * burst(q, dur, 3000, 12000, 0.0012) + 0.2 * burst(q, dur, 1500, 9000, 0.004)
    y *= 1 + 1.2 * np.exp(-t / 0.006)
    y += 0.35 * np.sin(2 * np.pi * f * t) * np.exp(-t / (1.4 * (660 / f) ** 0.3))
    y += 0.10 * np.sin(2 * np.pi * f * 2.0 * t) * np.exp(-t / 0.35) + 0.12 * np.sin(2 * np.pi * 180 * t) * np.exp(-t / 0.02)
    y = lp(y, 9000)
    return pan2(nrm(_end(y, t, dur, 0.0012, 0.08)) * (0.35 + 0.65 * vel), _pitch_pan(m, 0.01))


@_cached
def music_box(m, vel=0.7, dur=None, seed=0):
    """A steel comb tine plucked by a pin: cantilever partials (1 : 6.27 : 17.5), a pin tick, a small wooden box."""
    m = 86 if m is None else m
    dur = dur or 2.0
    f = hz(m)
    n = nsamp(dur)
    t = tv(n)
    q = rng('mbox', m, seed)
    d = min(2.6, 1.5 * (880 / f) ** 0.55)
    det = 1 + q.uniform(-2, 2) / 1200
    y = modal([(f * det, 1, d), (f * det * 1.0009, 0.35, d * 0.8), (f * 6.267, 0.22 * (0.5 + vel), d * 0.10),
               (f * 17.55, 0.05 * vel, d * 0.025), (f * 2.0, 0.06, d * 0.3)], dur, phase_seed=('mbox', m))
    y += 0.10 * vel * burst(q, dur, 3500, 11000, 0.0007)
    box = modal([(235, 1, 0.025), (410, 0.6, 0.018), (720, 0.3, 0.010)], dur)
    y = nrm(y) + 0.10 * box * vel
    y = lp(y, 11000)
    return pan2(nrm(_end(y, t, dur, 0.0004, 0.08)) * (0.35 + 0.65 * vel), _pitch_pan(m, 0.01))


@_cached
def glass_ting(m, vel=0.8, dur=None, seed=0):
    """A small pitched glass: a near-pure mode with a slow beat, two quiet glass overtones, a hair of contact."""
    m = 88 if m is None else m
    dur = dur or 2.2
    q = rng('ting', m, seed)
    f = hz(m)
    t = tv(nsamp(dur))
    dc = 1.25 * (880 / f) ** 0.3
    br = 0.5 + 0.6 * vel
    y = modal([(f, 1, dc), (f * 1.0013, 0.6, dc * 0.95), (f * 2.0, 0.08, dc * 0.3), (f * 2.32, 0.16 * br, dc * 0.16),
               (f * 4.25, 0.045 * br, dc * 0.05)], dur)
    y += 0.045 * band_noise(q, len(t), 3000, 9000) * np.exp(-t / 0.0006)
    y += 0.12 * np.sin(2 * np.pi * hz(m - 24) * t) * np.exp(-t / 0.12)
    y = lp(y, 9500)
    return pan2(nrm(_end(y, t, dur, 0.0006, 0.1)) * (0.35 + 0.65 * vel), _pitch_pan(m, 0.008))


@_cached
def soft_mallet(m, vel=0.7, dur=None, seed=0):
    """A felt-mallet marimba: round bar modes, a soft attack; vel hardens the felt (more of the 4th partial)."""
    m = 72 if m is None else m
    dur = dur or 1.0
    f = hz(m)
    t = tv(nsamp(dur))
    q = rng('mallet', m, seed)
    y = modal([(f, 1, 0.38 * (440 / f) ** 0.3), (f * 3.93, 0.05 + 0.12 * vel, 0.05), (f * 9.2, 0.01 + 0.02 * vel, 0.015)], dur)
    y += 0.10 * np.sin(2 * np.pi * f * 0.5 * t) * np.exp(-t / 0.05) + 0.35 * np.sin(2 * np.pi * f * t) * np.exp(-t / 0.22)
    y += 0.03 * vel * burst(q, dur, 1500, 6000, 0.002)
    y = lp(y, 2500 + 2500 * vel)
    return pan2(nrm(_end(y, t, dur, 0.003, 0.05)) * (0.4 + 0.6 * vel), _pitch_pan(m))


@_cached
def bell(m, vel=0.7, dur=None, seed=0):
    """A small bright bell (tubular-bar partials 1 : 2.756 : 5.40 : 8.93), darkened so it never stings."""
    m = 84 if m is None else m
    dur = dur or 1.8
    f = hz(m)
    t = tv(nsamp(dur))
    q = rng('bell', m, seed)
    d = 0.9 * (660 / f) ** 0.35
    br = 0.4 + 0.6 * vel
    y = modal([(f, 1, d), (f * 1.0025, 0.45, d * 0.9), (f * 2.756, 0.32 * br, d * 0.28), (f * 5.40, 0.12 * br, d * 0.1),
               (f * 8.93, 0.05 * br, d * 0.05)], dur)
    y += 0.05 * burst(q, dur, 3000, 12000, 0.0012) + 0.2 * burst(q, dur, 1500, 9000, 0.004)
    y *= 1 + 1.5 * np.exp(-t / 0.006)
    y = lp(y, 6000)
    return pan2(nrm(_end(y, t, dur, 0.0012, 0.05)) * (0.35 + 0.65 * vel), _pitch_pan(m, 0.008))


# ---------------------------------------------------------------- strings, pads, bass
@_cached
def pluck(m, vel=0.7, dur=None, seed=0):
    """A plucked string (nylon / pizzicato): harmonics shaped by the pluck point, upper ones die first, a wooden body knock."""
    m = 57 if m is None else m
    dur = dur or 0.9
    f = hz(m)
    n = nsamp(dur)
    t = tv(n)
    q = rng('pluck', m, seed)
    beta = 0.18 + 0.06 * q.random()
    y = np.zeros(n)
    for k in range(1, 30):
        fk = k * f * (1 + 0.0003 * k * k)
        if fk > 9000:
            break
        a = abs(np.sin(np.pi * k * beta)) / k ** (1.25 - 0.35 * vel)
        y += a * np.sin(2 * np.pi * fk * t + q.uniform(0, 6.3)) * np.exp(-t * (2.2 * (f / 220) ** 0.35 + 5.0 * (k - 1) / (0.6 + vel)))
    body = modal([(185, 0.25, 0.03), (420, 0.18, 0.02)], dur)
    y = nrm(y) + body * vel + 0.04 * vel * burst(q, dur, 2000, 7000, 0.0015)
    y = lp(y, 2500 + 4000 * vel)
    return pan2(nrm(_end(y, t, dur, 0.0012, 0.05)) * (0.4 + 0.6 * vel), _pitch_pan(m, 0.008))


def _padtone(m, dur, cut, q, vib=0.003):
    n = nsamp(dur)
    t = tv(n)
    f = hz(m)
    y = np.zeros(n)
    w = 1 + vib * np.sin(2 * np.pi * q.uniform(4.4, 5.2) * t + q.uniform(0, 6)) * sstep(0.2, 0.8, t)
    for d in (-0.07, 0.0, 0.06):
        ph = 2 * np.pi * np.cumsum(f * 2 ** (d / 12) * w) / SR + q.uniform(0, 6)
        for k in range(1, 10):
            if k * f > cut * 1.8:
                break
            y += np.sin(k * ph + q.uniform(0, 6)) / k ** 1.7
    return lp(y, cut) / 3.0


@_cached
def warm_pad(m, vel=0.6, dur=None, seed=0, cut=2200, att=0.5, rel=0.8):
    """One warm pad voice: three detuned partial stacks, slow chorus, rendered twice for width. Use pad_chord for chords."""
    m = 62 if m is None else m
    dur = dur or 3.0
    q = rng('pad', m, seed, cut)
    L = _padtone(m, dur, cut, q)
    R = _padtone(m, dur, cut, q)
    y = np.stack([L, R], 1) * ar(len(L), att, rel)[:, None]
    return y / (np.abs(y).max() + 1e-12) * (0.4 + 0.6 * vel)


def pad_chord(notes, vel=0.6, dur=3.0, seed=0, cut=2200, att=0.5, rel=0.8, spread=0.7):
    """A chord of warm_pad voices spread across the stereo field (low left, high right)."""
    notes = sorted(parse_note(x) for x in notes)
    n = nsamp(dur)
    y = np.zeros((n, 2))
    for j, m in enumerate(notes):
        v = warm_pad(m, vel, dur, seed + j, cut=cut, att=att, rel=rel)
        v = np.pad(v[:n], ((0, max(0, n - len(v))), (0, 0)))
        p = spread * (-1 + 2 * j / max(1, len(notes) - 1))
        y += np.stack([v[:n, 0] * np.clip(1 - p, 0, 1), v[:n, 1] * np.clip(1 + p, 0, 1)], 1)
    return y / max(1, len(notes)) ** 0.5


@_cached
def sub_bass(m, vel=0.8, dur=None, seed=0):
    """A warm round sub: a sine plus a touch of the octave and twelfth so phone speakers hear the note."""
    m = 38 if m is None else m
    dur = dur or 1.0
    f = hz(m)
    n = nsamp(dur + 0.03)
    t = tv(n)
    ph = 2 * np.pi * np.cumsum(f * (1 + 0.02 * np.exp(-t / 0.01))) / SR
    y = np.sin(ph) + (0.16 + 0.1 * vel) * np.sin(2 * ph) + 0.05 * np.sin(3 * ph)
    y *= np.minimum(1, t / 0.006) * (0.8 + 0.2 * np.exp(-t / 0.15)) * clamp((dur + 0.03 - t) / 0.06)
    return nrm(y) * (0.4 + 0.6 * vel)


# ---------------------------------------------------------------- drums and small percussion
@_cached
def sub_kick(m, vel=0.8, dur=None, seed=0):
    """A soft round kick: a felt beater, a fast pitch fall into a 50 Hz body, a brush of air on the head."""
    dur = dur or 0.42
    f0 = 52.0 if m is None else hz(m)
    n = nsamp(dur)
    t = tv(n)
    q = rng('kick', seed)
    f = f0 + 70 * np.exp(-t / 0.022) * (0.6 + 0.6 * vel) + 14 * np.exp(-t / 0.07)
    y = osc(f) * (np.exp(-t / 0.17) * 0.85 + 0.15 * np.exp(-t / 0.03))
    y = np.tanh(1.3 * y) / np.tanh(1.3)
    y += 0.22 * vel * np.sin(2 * np.pi * 150 * t) * np.exp(-t / 0.010)
    y += 0.10 * band_noise(q, n, 900, 5000) * np.exp(-t / 0.028) * np.minimum(1, t / 0.004)
    y += 0.05 * vel * band_noise(q, n, 300, 1200) * np.exp(-t / 0.006)
    return nrm(_end(y, t, dur, 0.0008, 0.06)) * (0.4 + 0.6 * vel)


@_cached
def brush(m, vel=0.7, dur=None, seed=0, snare=False):
    """A brush on a snare (snare=True: a soft stick snare with wires). Swish of bristles, a little drum body."""
    dur = dur or (0.22 if snare else 0.18)
    n = nsamp(dur)
    t = tv(n)
    q = rng('brush', seed, snare)
    f0 = 190.0 if m is None else hz(m)
    if snare:
        y = 0.9 * band_noise(q, n, 1800, 8000) * np.exp(-t / 0.075) * np.minimum(1, t / 0.0015)
        y += 0.8 * (np.sin(2 * np.pi * f0 * t) + 0.5 * np.sin(2 * np.pi * f0 * 1.72 * t)) * np.exp(-t / 0.025)
        y += 0.3 * vel * burst(q, dur, 2500, 9000, 0.002)
    else:
        y = band_noise(q, n, 1500, 9000) * np.exp(-t / 0.045) * np.minimum(1, t / 0.006)
        y += 0.25 * np.sin(2 * np.pi * f0 * t) * np.exp(-t / 0.02)
    y = lp(y, 5000 + 4000 * vel)
    return pan2(nrm(_end(y, t, dur, 0.0005, 0.03)) * (0.4 + 0.6 * vel), 0.0)


@_cached
def shaker(m, vel=0.7, dur=None, seed=0):
    """Seeds in a gourd: a rounded front, a short rattle."""
    dur = dur or 0.09
    n = nsamp(dur)
    t = tv(n)
    q = rng('shaker', seed)
    e = sstep(0, 0.009, t) * np.exp(-np.maximum(0, t - 0.009) / 0.022)
    y = band_noise(q, n, 3600, 10500) * e
    return pan2(nrm(y) * (0.4 + 0.6 * vel), 0.0)


@_cached
def tick(m, vel=0.7, dur=None, seed=0, tock=False):
    """A small wooden clockwork tick (tock=True: the lower half of tick-tock)."""
    dur = dur or 0.06
    q = rng('tick', seed, tock)
    f = (2300.0 if m is None else hz(m)) * (0.74 if tock else 1.0) * q.uniform(0.97, 1.03)
    n = nsamp(dur)
    t = tv(n)
    y = modal([(f, 1, 0.004), (f * 1.53, 0.45, 0.0025), (f * 2.41, 0.2, 0.0015), (f * 0.33, 0.5, 0.009)], dur)
    y += 0.2 * burst(q, dur, 1500, 7000, 0.0010)
    return pan2(nrm(y * np.minimum(1, t / 0.0003)) * (0.4 + 0.6 * vel), 0.0)


@_cached
def clockwork(m, vel=0.7, dur=None, seed=0):
    """An escapement: the tick, two tiny gear teeth after it, a faint spring ring."""
    dur = dur or 0.12
    n = nsamp(dur)
    t = tv(n)
    q = rng('clock', seed)
    y = np.zeros(n)
    base = 2600.0 if m is None else hz(m)
    for o, g, k in ((0.0, 1.0, 1.0), (0.011, 0.35, 1.3), (0.019, 0.22, 1.18)):
        i = int(o * SR)
        s = modal([(base * k, 1, 0.003), (base * k * 1.61, 0.5, 0.002), (base * k * 0.41, 0.4, 0.006)], dur - o)
        s += 0.25 * burst(q, dur - o, 2000, 8000, 0.0009)
        y[i:i + len(s)] += g * s[:n - i]
    y += 0.05 * np.sin(2 * np.pi * base * 0.27 * t) * np.exp(-t / 0.05)
    return pan2(nrm(y * np.minimum(1, t / 0.0003)) * (0.4 + 0.6 * vel), 0.0)


INSTRUMENTS = {
    'felt_piano': felt_piano, 'celesta': celesta, 'music_box': music_box, 'glass_ting': glass_ting,
    'soft_mallet': soft_mallet, 'bell': bell, 'pluck': pluck, 'warm_pad': warm_pad, 'sub_bass': sub_bass,
    'sub_kick': sub_kick, 'brush': brush, 'shaker': shaker, 'tick': tick, 'clockwork': clockwork,
}
