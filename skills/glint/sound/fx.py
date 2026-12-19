"""Glint effects: parameterised, made from noise, modes and sweeps (no samples).

Every function returns a stereo float array (n, 2) with a peak of about 1 (vel scales the tone, the
level is set later by score.py). Each one has an ANCHOR: the moment of the sound that lands on the
event time t (see score.py and README.md):
  attack - the first transient (impacts, clicks, clinks)
  peak   - the loudest moment (whooshes, swishes: the object passes the camera there)
  end    - the sound swells INTO t and stops there (riser, reverse swell)
  start  - the sound begins at t (beds: crackle, creak, room tone)
"""
import numpy as np

from core import (SR, hz, parse_note, tv, nsamp, sstep, nrm, lp, hp, bp, modal, burst, osc, pan2, rng,
                  band_noise, clamp, sweep_bp, stereo)
from instruments import felt_piano, celesta, glass_ting


def _moving_pan(y, p0, p1, u):
    p = p0 + (p1 - p0) * sstep(0, 1, u)
    a = (np.clip(p, -1, 1) + 1) * np.pi / 4
    return np.stack([y * np.cos(a), y * np.sin(a)], 1) * np.sqrt(2)


def _fin(y, t, att=0.0005, rel=0.02):
    d = len(t) / SR
    return y * np.minimum(1, t / att)[..., None] * clamp((d - t) / rel)[..., None] if y.ndim > 1 else \
        y * np.minimum(1, t / att) * clamp((d - t) / rel)


# ---------------------------------------------------------------- moving air
def whoosh(dur=0.7, vel=0.8, note=None, seed=0, speed=1.0, peak=0.62, pan_from=-0.35, pan_to=0.35):
    """Air moved by an object passing. speed (0.3 slow drift .. 2.5 whip) raises the pitch and brightness;
    the band rises to the pass at `peak` (fraction of dur) and falls after it (a doppler arc)."""
    dur = dur or 0.7
    q = rng('whoosh', seed, round(speed, 2))
    n = nsamp(dur)
    u = np.linspace(0, 1, n)
    t = tv(n)
    v = np.where(u < peak, sstep(0, peak, u) ** 1.6, 1 - sstep(peak, 1, u) ** 0.8)
    s = speed ** 0.7
    fc = (260 + 1500 * v) * s
    y = 0.8 * sweep_bp(q.standard_normal(n), fc, 1.1 + 0.8 * v)
    y += 0.45 * sweep_bp(q.standard_normal(n), fc * 2.3, 1.6) * v
    y += 0.18 * speed * band_noise(q, n, 2500, 7500) * v ** 2
    y += 0.35 * lp(q.standard_normal(n), 160 * s) * v * (speed > 1.2)
    y = nrm(y) * v ** 1.15 * np.minimum(1, t / 0.02)
    y = lp(y, min(12000, 4500 + 2500 * speed * vel))
    return nrm(_moving_pan(y, pan_from, pan_to, u))


def swish(dur=0.35, vel=0.8, note=None, seed=0, material='paper', pan_from=-0.2, pan_to=0.2):
    """A sheet moving through the air. material='paper': a band sweep + a flutter + a crinkle at the lift;
    'cloth': lower, smoother, a slow ripple of fabric."""
    dur = dur or 0.35
    q = rng('swish', seed, material)
    n = nsamp(dur)
    u = np.linspace(0, 1, n)
    t = tv(n)
    pk = 0.6
    v = sstep(0, pk, u) ** 1.5 * (1 - 0.85 * sstep(pk, 1, u))
    if material == 'cloth':
        fc = 350 + 900 * v
        y = sweep_bp(q.standard_normal(n), fc, 0.9)
        rip = 0.75 + 0.25 * np.sin(2 * np.pi * np.cumsum(7 + 4 * v) / SR)
        y = nrm(y) * rip + 0.25 * band_noise(q, n, 1800, 4500) * v
        y = lp(y, 4200)
    else:
        rate = 30 * (1 - 0.45 * u)
        flap = (0.5 + 0.5 * np.sin(2 * np.pi * np.cumsum(rate) / SR)) ** 2
        y = sweep_bp(q.standard_normal(n), 700 + 2600 * v * vel, 2.0)
        y = nrm(y) + 0.45 * band_noise(q, n, 900, 7000) * flap * u ** 0.8
        c = min(n, int(0.1 * SR))
        imp = (q.random(c) < 900 / SR) * q.standard_normal(c) * q.random(c) ** 2
        cr = bp(np.convolve(imp, np.exp(-np.arange(120) / 18), 'same'), 1800, 9000)
        y[:c] += 0.35 * nrm(cr) * np.sin(np.pi * np.linspace(0, 1, c)) ** 0.5
        y = lp(y, 9000)
    y = nrm(y) * v * np.minimum(1, t / 0.01)
    return nrm(_moving_pan(y, pan_from, pan_to, u))


def riser(dur=1.6, vel=0.8, note=None, seed=0):
    """A soft riser that ends exactly on its anchor: a tone sweeping up (to `note` if given) + rising air."""
    dur = dur or 1.6
    q = rng('riser', seed)
    n = nsamp(dur)
    u = np.linspace(0, 1, n)
    f1 = hz(parse_note(note)) if note is not None else 880.0
    f0 = f1 / 4
    f = f0 * (f1 / f0) ** (u ** 1.3)
    ph = 2 * np.pi * np.cumsum(f) / SR
    tone = lp(np.sin(ph) + 0.3 * np.sin(2 * ph) + 0.12 * np.sin(3 * ph), 6000)
    air = sweep_bp(q.standard_normal(n), 500 * (12000 / 500) ** (u ** 1.2), 2.0)
    y = (0.6 * nrm(tone) + 0.6 * vel * nrm(air)) * u ** 1.8 * (1 - sstep(0.985, 1, u))
    return pan2(nrm(lp(y, 9000)), 0.0)


def reverse_swell(dur=1.2, vel=0.8, note=None, seed=0, notes=None):
    """A reversed piano + glass chord that swells into its anchor (the chord that arrives there)."""
    dur = dur or 1.2
    ms = [parse_note(x) for x in (notes or [note if note is not None else 74])]
    n = nsamp(dur)
    y = np.zeros((n, 2))
    for j, m in enumerate(ms):
        r = felt_piano(m + 12, 0.55, dur + 0.05, j)[::-1][-n:]
        g = glass_ting(m + 24, 0.5, dur + 0.05, j)[::-1][-n:]
        p = -0.6 + 1.2 * j / max(1, len(ms) - 1)
        y[-len(r):] += stereo(r.mean(1), p) + 0.4 * stereo(g.mean(1), -p)
    u = np.linspace(0, 1, n)
    y *= (u ** 2.0 * (1 - sstep(0.985, 1, u)))[:, None]
    return nrm(y)


# ---------------------------------------------------------------- contacts
def impact(dur=None, vel=0.8, note=None, seed=0, hard=False):
    """Something lands. Soft: a felt-wrapped thump with weight and a breath of air. hard=True: a crack,
    a knock of the material (pitched by `note` if given), a short dusty tail and a sub drop."""
    dur = dur or (0.9 if hard else 0.5)
    q = rng('impact', seed, hard)
    n = nsamp(dur)
    t = tv(n)
    f0 = 58 + 20 * (1 - vel)
    y = osc(f0 + 95 * np.exp(-t / 0.012)) * np.exp(-t / (0.06 + 0.05 * vel))
    y += 0.7 * lp(q.standard_normal(n), 700) * np.exp(-t / 0.02)
    y += 0.12 * band_noise(q, n, 1500, 6000) * np.exp(-t / 0.05) * np.minimum(1, t / 0.004)
    fk = hz(parse_note(note)) if note is not None else (420 if hard else 900) * q.uniform(0.9, 1.1)
    # the body of the thing that lands, so phone speakers (no bass) still hear the contact
    y += (0.35 + 0.2 * vel) * modal([(fk, 1, 0.014), (fk * 1.83, 0.55, 0.009), (fk * 2.9, 0.3, 0.005)], dur)
    y += 0.25 * band_noise(q, n, 900, 4000) * np.exp(-t / 0.008)
    if hard:
        y += 1.3 * burst(q, dur, 1500, 8000, 0.0016)
        y += 0.9 * modal([(fk, 1, 0.03), (fk * 2.31, 0.5, 0.015), (fk * 3.9, 0.25, 0.008)], dur)
        y += 0.5 * band_noise(q, n, 900, 4500) * np.exp(-t / 0.07)
        y += 0.6 * osc(42 + 40 * np.exp(-t / 0.03)) * np.exp(-t / 0.22) * np.minimum(1, t / 0.003)
    y = np.tanh(1.4 * nrm(y)) / np.tanh(1.4)
    return pan2(nrm(_fin(lp(y, 9000 if hard else 5000), t, 0.0004, 0.05)), 0.0)


def clink(dur=None, vel=0.8, note=None, seed=0):
    """Two glass objects touch: two quick contacts, bright glass modes, a short ring (in tune if `note` is given)."""
    dur = dur or 0.6
    q = rng('clink', seed)
    n = nsamp(dur)
    t = tv(n)
    f = hz(parse_note(note)) if note is not None else q.uniform(2200, 3600)
    y = np.zeros(n)
    for o, g, k in ((0.0, 1.0, 1.0), (q.uniform(0.012, 0.024), 0.55, q.uniform(1.04, 1.12))):
        i = int(o * SR)
        s = modal([(f * k, 1, 0.12), (f * k * 1.0021, 0.5, 0.11), (f * k * 2.31, 0.35, 0.03), (f * k * 3.87, 0.15, 0.012)], dur - o)
        s += 0.35 * burst(q, dur - o, 3000, 11000, 0.0006)
        y[i:i + len(s)] += g * s[:n - i]
    return pan2(nrm(_fin(lp(y, 12000), t, 0.0002, 0.05)), 0.0)


def click(dur=None, vel=0.8, note=None, seed=0, tone=2400.0):
    """A small mechanical / UI click: a crisp tick and a tiny low thump (pitched by `note` if given)."""
    dur = dur or 0.06
    q = rng('click', seed)
    n = nsamp(dur)
    t = tv(n)
    f = hz(parse_note(note)) if note is not None else tone * q.uniform(0.95, 1.05)
    y = modal([(f, 1, 0.003), (f * 1.62, 0.6, 0.002), (f * 2.7, 0.3, 0.0012)], dur)
    y += 0.5 * np.sin(2 * np.pi * 180 * t) * np.exp(-t / 0.008) + 0.15 * burst(q, dur, 2000, 9000, 0.0008)
    return pan2(nrm(_fin(y, t, 0.0002, 0.01)), 0.0)


# ---------------------------------------------------------------- textures (beds)
def crackle(dur=1.2, vel=0.8, note=None, seed=0, kind='ice'):
    """kind='ice': sparse sharp cracks with a short ring and a low groan of the sheet;
    kind='frost': a dense fine crackle that grows (ice crystals spreading)."""
    dur = dur or 1.2
    q = rng('crackle', seed, kind)
    n = nsamp(dur)
    u = np.linspace(0, 1, n)
    t = tv(n)
    y = np.zeros(n + 2400)
    if kind == 'frost':
        dens = 160 + 340 * vel
        p = (0.25 + u ** 1.2)
        imp = (q.random(n) < dens / SR * p / p.mean()) * q.standard_normal(n) * q.random(n) ** 2
        y[:n] = bp(np.convolve(imp, np.exp(-np.arange(40) / 6), 'same'), 3000, 12000)
        y[:n] += 0.12 * band_noise(q, n, 5000, 11000) * u
        env = sstep(0, 0.15, u) * (1 - sstep(0.85, 1, u))
    else:
        k = max(3, int((5 + 9 * vel) * dur))
        for i in np.sort(q.choice(n, k, replace=False)):
            L = int(q.uniform(0.008, 0.03) * SR)
            tt = tv(L)
            fr = q.uniform(1800, 6500)
            s = band_noise(q, L, 1200, 11000) * np.exp(-tt / 0.0015) + 0.6 * np.sin(2 * np.pi * fr * tt) * np.exp(-tt / q.uniform(0.003, 0.012))
            y[i:i + L] += s * q.uniform(0.4, 1.0)
        groan = lp(q.standard_normal(n), 220) * (0.5 + 0.5 * np.sin(2 * np.pi * 1.3 * t + q.uniform(0, 6)))
        y[:n] += 0.25 * nrm(groan)
        env = sstep(0, 0.03, u) * (1 - sstep(0.9, 1, u))
    y = nrm(y[:n]) * env
    out = np.stack([y, np.roll(y, int(0.0007 * SR))], 1)
    return nrm(out)


def creak(dur=0.8, vel=0.8, note=None, seed=0, pitch=1.0):
    """Wood under strain: a stick-slip pulse train (rate wanders 18-60 Hz) exciting the modes of a wooden board."""
    dur = dur or 0.8
    q = rng('creak', seed)
    n = nsamp(dur)
    u = np.linspace(0, 1, n)
    k = max(4, int(dur * 6))
    wander = np.interp(np.linspace(0, k - 1, n), np.arange(k), q.uniform(-1, 1, k))
    rate = (26 + 20 * wander + 10 * np.sin(np.pi * u)) * (0.8 + 0.4 * vel)
    ph = np.cumsum(rate) / SR
    idx = np.flatnonzero(np.diff(np.floor(ph), prepend=0) > 0)
    imp = np.zeros(n)
    imp[idx] = q.uniform(0.5, 1.0, len(idx))
    L = int(0.03 * SR)
    ir = modal([(340 * pitch, 1, 0.012), (790 * pitch, 0.7, 0.008), (1480 * pitch, 0.45, 0.005), (2600 * pitch, 0.25, 0.003)], L / SR)
    y = np.convolve(imp, ir)[:n] + 0.08 * band_noise(q, n, 800, 3000)
    env = np.sin(np.pi * u) ** 0.7 * (0.75 + 0.25 * np.sin(2 * np.pi * 3 * u + q.uniform(0, 6)))
    return pan2(nrm(lp(y, 5000) * env), 0.0)


def room_tone(dur=10.0, vel=0.5, note=None, seed=0):
    """A quiet room: soft low rumble, pink-ish air, a faint high hiss. Use it under a quiet scene."""
    dur = dur or 10.0
    q = rng('room', seed)
    n = nsamp(dur)
    t = tv(n)
    out = []
    for c in range(2):
        w = q.standard_normal(n)
        pink = lp(w, 400) * 1.0 + lp(w, 2500) * 0.35 + hp(lp(w, 9000), 5000) * 0.06
        rumble = lp(q.standard_normal(n), 120) * 0.6
        out.append(pink + rumble)
    y = np.stack(out, 1)
    y = hp(y, 45)
    y *= (np.minimum(1, t / 0.3) * clamp((dur - t) / 0.3))[:, None]
    return y / (np.sqrt(np.mean(y ** 2)) * 4 + 1e-12)


# kind -> (function, anchor, kwargs). Pitched instrument kinds live in score.py.
FX = {
    'whoosh': (whoosh, 'peak', {}),
    'swish': (swish, 'peak', {'material': 'paper'}),
    'cloth': (swish, 'peak', {'material': 'cloth'}),
    'impact': (impact, 'attack', {'hard': False}),
    'hit': (impact, 'attack', {'hard': True}),
    'clink': (clink, 'attack', {}),
    'click': (click, 'attack', {}),
    'crackle': (crackle, 'start', {'kind': 'ice'}),
    'frost': (crackle, 'start', {'kind': 'frost'}),
    'creak': (creak, 'start', {}),
    'riser': (riser, 'end', {}),
    'swell': (reverse_swell, 'end', {}),
    'room': (room_tone, 'start', {}),
}
