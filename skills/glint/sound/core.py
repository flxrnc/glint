"""Shared DSP helpers for the Glint sound library (numpy + scipy only, 48 kHz stereo).

Everything is deterministic: random numbers come from `rng(*keys)`, seeded by a CRC of the keys.
"""
import math
import struct
import wave
import zlib

import numpy as np
from scipy.signal import butter, sosfilt, lfilter, fftconvolve

SR = 48000
_PC = {'c': 0, 'd': 2, 'e': 4, 'f': 5, 'g': 7, 'a': 9, 'b': 11}


# ---------------------------------------------------------------- basics
def seed_of(*keys):
    return zlib.crc32(repr(keys).encode('utf-8')) & 0xFFFFFFFF


def rng(*keys):
    """A numpy Generator seeded from any hashable description (stable across runs and machines)."""
    return np.random.default_rng(seed_of(*keys))


def hz(m):
    return 440.0 * 2.0 ** ((m - 69) / 12.0)


def parse_note(x):
    """MIDI number from 74, 74.0, 'D5', 'F#4', 'Bb3'. None stays None. Octave 4 holds middle C (C4 = 60)."""
    if x is None:
        return None
    if isinstance(x, (int, float, np.integer, np.floating)):
        return int(round(float(x)))
    s = str(x).strip()
    if s.lstrip('-').isdigit():
        return int(s)
    pc = _PC[s[0].lower()]
    i = 1
    while i < len(s) and s[i] in '#b':
        pc += 1 if s[i] == '#' else -1
        i += 1
    octave = int(s[i:]) if i < len(s) else 5
    return 12 * (octave + 1) + pc


def tv(n):
    return np.arange(int(n)) / SR


def nsamp(sec):
    return max(1, int(round(sec * SR)))


def clamp(x, a=0.0, b=1.0):
    return np.minimum(b, np.maximum(a, x))


def sstep(a, b, x):
    t = clamp((np.asarray(x, float) - a) / (b - a))
    return t * t * (3 - 2 * t)


def movavg(x, k, mode='same'):
    """Moving average of a 1-D array (cumsum, O(n)). mode 'same' centres the window, 'valid' keeps full windows only."""
    x = np.asarray(x, float)
    k = max(1, int(k))
    c = np.concatenate([[0.0], np.cumsum(x)])
    if mode == 'valid':
        return (c[k:] - c[:-k]) / k if len(x) >= k else np.array([x.mean()])
    i = np.arange(len(x))
    a = np.clip(i - k // 2, 0, len(x))
    b = np.clip(i - k // 2 + k, 0, len(x))
    return (c[b] - c[a]) / k


def nrm(y):
    return y / (np.abs(y).max() + 1e-12)


def db2lin(d):
    return 10.0 ** (d / 20.0)


def lin2db(v):
    return 20.0 * np.log10(np.abs(v) + 1e-12)


# ---------------------------------------------------------------- filters
def filt(x, kind, f, order=2):
    if np.ndim(f):
        f = [max(10.0, f[0]), min(f[1], 0.47 * SR)]
    else:
        f = min(max(10.0, f), 0.47 * SR)
    return sosfilt(butter(order, f, btype=kind, fs=SR, output='sos'), x, axis=0)


def lp(x, f, order=2):
    return filt(x, 'lowpass', f, order)


def hp(x, f, order=2):
    return filt(x, 'highpass', f, order)


def bp(x, lo, hi, order=2):
    return filt(x, 'bandpass', [lo, hi], order)


def circ(fn, x, pad=1.0):
    """Run a causal filter over a loop with wrapped context on both sides (no seam)."""
    k = min(len(x), int(pad * SR))
    return fn(np.concatenate([x[-k:], x, x[:k]]))[k:-k]


def band_noise(q, n, lo, hi, order=2):
    return nrm(bp(q.standard_normal(int(n)), lo, hi, order))


def sweep_bp(x, fc, Q, block=32):
    """Band-pass with a moving centre (fc and Q: scalars or arrays as long as x). RBJ biquad, coefficients per block."""
    n = len(x)
    fc = np.broadcast_to(np.asarray(fc, float), (n,))
    Q = np.broadcast_to(np.asarray(Q, float), (n,))
    y = np.empty(n)
    zi = np.zeros(2)
    for i in range(0, n, block):
        f = min(max(float(fc[i]), 20.0), 0.45 * SR)
        w = 2 * math.pi * f / SR
        al = math.sin(w) / (2 * max(0.3, float(Q[i])))
        a0 = 1 + al
        b = [al / a0, 0.0, -al / a0]
        a = [1.0, -2 * math.cos(w) / a0, (1 - al) / a0]
        y[i:i + block], zi = lfilter(b, a, x[i:i + block], zi=zi)
    return y


# ---------------------------------------------------------------- building blocks
def modal(modes, dur, phase_seed=None):
    """Sum of decaying sines: modes = [(freq_hz, amp, decay_s), ...]. Partials above 20 kHz are dropped."""
    t = tv(nsamp(dur))
    y = np.zeros_like(t)
    q = rng('modal', phase_seed) if phase_seed is not None else None
    for f, a, d in modes:
        if f <= 0 or f > 20000:
            continue
        ph = q.uniform(0, 2 * np.pi) if q is not None else 0.0
        y += a * np.sin(2 * np.pi * f * t + ph) * np.exp(-t / max(1e-4, d))
    return y


def burst(q, dur, lo, hi, dec, order=2):
    n = nsamp(dur)
    return bp(q.standard_normal(n), lo, min(hi, 0.47 * SR), order) * np.exp(-tv(n) / dec)


def osc(freq):
    """Phase-continuous sine from a frequency array (Hz per sample)."""
    return np.sin(2 * np.pi * np.cumsum(freq) / SR)


def ar(n, att, rel):
    """Linear attack / release envelope, seconds."""
    t = tv(n)
    d = n / SR
    return np.minimum(1, t / max(1e-4, att)) * clamp((d - t) / max(1e-4, rel))


def pan2(x, p=0.0):
    """Mono -> stereo, constant power; the centre keeps unity in each channel."""
    a = (np.clip(p, -1, 1) + 1) * np.pi / 4
    return np.stack([x * np.cos(a), x * np.sin(a)], 1) * math.sqrt(2)


def lean(y, p):
    """Lean a stereo signal to one side (p -1..1) without collapsing it."""
    if not p:
        return y
    return np.stack([y[:, 0] * np.clip(1 - p, 0, 1), y[:, 1] * np.clip(1 + p, 0, 1)], 1)


def stereo(y, p=0.0):
    y = np.asarray(y, float)
    return pan2(y, p) if y.ndim == 1 else lean(y, p)


def edge_fade(y, a=0.0005, b=0.004):
    y = np.array(y, float)
    n = len(y)
    na, nb = min(n, int(a * SR)), min(n, int(b * SR))
    shape = (slice(None),) + (None,) * (y.ndim - 1)
    if na:
        y[:na] *= np.linspace(0, 1, na)[shape]
    if nb:
        y[-nb:] *= np.linspace(1, 0, nb)[shape]
    return y


def attack_offset(sig, win=0.05):
    """Seconds from the start of a sound to its attack: where the 1 ms smoothed front first reaches half of
    its peak in the first `win` s. For sharp sounds this is within a millisecond of the peak; for a low thump
    it is the felt contact, not the later crest of the sine."""
    a = np.abs(sig) if sig.ndim == 1 else np.abs(sig).max(1)
    k = min(len(a), int(win * SR) + 48)
    s = movavg(a[:k], 48)[:max(1, min(k, int(win * SR)))]
    return int(np.argmax(s >= 0.5 * s.max())) / SR


def body_peak_offset(sig, smooth=0.010):
    """Seconds from the start to the loudest moment (10 ms smoothed): for whooshes and swishes."""
    a = np.abs(sig) if sig.ndim == 1 else np.abs(sig).max(1)
    w = max(1, int(smooth * SR))
    s = movavg(a * a, w)
    return int(np.argmax(s)) / SR


def shelf_loud(y, w=0.06):
    """Loudness of the loudest `w` seconds (a rough K-weight: low cut + presence shelf). Linear RMS."""
    y = stereo(y)
    z = hp(y, 90) + 0.55 * hp(y, 1500)
    k = max(1, int(w * SR))
    p = movavg((z ** 2).sum(1), k, 'valid')
    return float(np.sqrt(max(p.max(), 0.0))) + 1e-12


# ---------------------------------------------------------------- buses, reverb
class Bus:
    """A stereo track of fixed length. loop=True wraps everything that runs past the end to the start."""

    def __init__(self, n, loop=False):
        self.n = int(n)
        self.loop = loop
        self.x = np.zeros((self.n, 2))

    def add(self, sig, start, gain=1.0, pan=0.0):
        y = stereo(sig, pan) * gain
        y = edge_fade(y, 0.0, 0.003)
        i0 = int(round(start * SR))
        if self.loop:
            i0 %= self.n
            while len(y):
                k = min(len(y), self.n - i0)
                self.x[i0:i0 + k] += y[:k]
                y = y[k:]
                i0 = 0
            return
        if i0 < 0:
            y = edge_fade(y[-i0:], 0.002, 0.0)
            i0 = 0
        k = min(len(y), self.n - i0)
        if k > 0:
            self.x[i0:i0 + k] += y[:k]


def reverb_ir(rt60=2.2, seed=1, tone=6000, pre=0.012, early=14, width=1.0):
    """A stereo room impulse response: early reflections + a damped noise tail (energy-normalised)."""
    q = rng('ir', seed, rt60, tone)
    n = nsamp(rt60 * 1.05 + pre)
    t = tv(n)
    out = []
    for c in range(2):
        a = lp(q.standard_normal(n), tone) * np.exp(-6.91 * t / (rt60 * 0.55))
        b = lp(q.standard_normal(n), tone * 0.35) * np.exp(-6.91 * t / rt60)
        r = (0.55 * a + 0.75 * b) * np.minimum(1, t / 0.025) * 0.35
        for _ in range(early):
            o = int(q.uniform(0.004, 0.065) * SR)
            r[o] += q.choice([-1, 1]) * 0.9 * math.exp(-o / SR / 0.04)
        r = np.concatenate([np.zeros(int(pre * SR)), r])[:n]
        out.append(r)
    ir = np.stack(out, 1)
    if width < 1:
        m = ir.mean(1, keepdims=True)
        ir = m + width * (ir - m)
    ir = hp(ir, 150)
    return ir / np.sqrt((ir ** 2).sum(0, keepdims=True) + 1e-12)


def convolve(x, ir, loop=False):
    """Stereo convolution, output as long as x. loop=True: circular (the tail of the end rings over the start)."""
    n = len(x)
    out = np.zeros_like(x)
    for c in range(2):
        h = ir[:, c] if ir.ndim > 1 else ir
        if loop:
            m = int(math.ceil(len(h) / n)) * n
            hf = np.pad(h, (0, m - len(h))).reshape(-1, n).sum(0)
            out[:, c] = np.fft.irfft(np.fft.rfft(x[:, c]) * np.fft.rfft(hf), n)
        else:
            out[:, c] = fftconvolve(x[:, c], h)[:n]
    return out


# ---------------------------------------------------------------- loudness (ITU-R BS.1770-4)
_KPRE = ([1.53512485958697, -2.69169618940638, 1.19839281085285], [1.0, -1.69065929318241, 0.73248077421585])
_KRLB = ([1.0, -2.0, 1.0], [1.0, -1.99004745483398, 0.99007225036621])


def k_weight(x):
    y = lfilter(*_KPRE, x, axis=0)
    return lfilter(*_KRLB, y, axis=0)


def block_loudness(x, block=0.4, step=0.1, loop=False):
    """(times, loudness LUFS per block) with BS.1770 K-weighting. times = block start."""
    x = stereo(x)
    if loop:
        x = np.concatenate([x, x[:int(block * SR)]])
    z = k_weight(x) ** 2
    L, S = int(block * SR), int(step * SR)
    if len(z) < L:
        z = np.pad(z, ((0, L - len(z)), (0, 0)))
    cs = np.concatenate([np.zeros((1, 2)), np.cumsum(z, 0)])
    starts = np.arange(0, len(z) - L + 1, S)
    ms = ((cs[starts + L] - cs[starts]) / L).sum(1)
    return starts / SR, -0.691 + 10 * np.log10(ms + 1e-15), ms


def integrated_lufs(x, loop=False):
    _, l, ms = block_loudness(x, loop=loop)
    g = l > -70
    if not g.any():
        return -120.0
    rel = -0.691 + 10 * np.log10(ms[g].mean()) - 10
    g2 = g & (l > rel)
    return float(-0.691 + 10 * np.log10(ms[g2].mean() + 1e-15))


def true_peak_db(x, loop=False):
    """dBTP with 4x oversampling (polyphase FIR)."""
    from scipy.signal import resample_poly
    x = stereo(x)
    pad = 64
    if loop:
        xx = np.concatenate([x[-pad:], x, x[:pad]])
    else:
        xx = np.concatenate([np.zeros((pad, 2)), x, np.zeros((pad, 2))])
    up = resample_poly(xx, 4, 1, axis=0)
    return float(lin2db(np.abs(up).max()))


# ---------------------------------------------------------------- files
def write_wav(path, x, bits=24):
    x = stereo(x)
    v = np.clip(x, -1, 1)
    w = wave.open(str(path), 'wb')
    w.setnchannels(2)
    w.setframerate(SR)
    if bits == 16:
        w.setsampwidth(2)
        w.writeframes(np.round(v * 32767).astype('<i2').tobytes())
    else:
        w.setsampwidth(3)
        iv = np.round(v * 8388607).astype(np.int32).reshape(-1)
        b = iv.astype('<i4').view(np.uint8).reshape(-1, 4)[:, :3]
        w.writeframes(np.ascontiguousarray(b).tobytes())
    w.close()


def read_wav(path):
    """-> (float array (n, channels), sample rate). 16, 24 and 32-bit PCM."""
    w = wave.open(str(path), 'rb')
    ch, sw, sr, n = w.getnchannels(), w.getsampwidth(), w.getframerate(), w.getnframes()
    raw = w.readframes(n)
    w.close()
    if sw == 2:
        v = np.frombuffer(raw, '<i2').astype(float) / 32768.0
    elif sw == 3:
        b = np.frombuffer(raw, np.uint8).reshape(-1, 3).astype(np.int32)
        iv = b[:, 0] | (b[:, 1] << 8) | (b[:, 2] << 16)
        v = np.where(iv >= 1 << 23, iv - (1 << 24), iv) / 8388608.0
    elif sw == 4:
        v = np.frombuffer(raw, '<i4').astype(float) / 2147483648.0
    else:
        raise ValueError(f'unsupported sample width {sw}')
    return v.reshape(-1, ch), sr


def write_png(path, img):
    """Write an (h, w, 3) uint8 image as PNG with the standard library only."""
    img = np.ascontiguousarray(img, np.uint8)
    h, w = img.shape[:2]
    raw = b''.join(b'\x00' + img[y].tobytes() for y in range(h))

    def chunk(tag, data):
        c = struct.pack('>I', len(data)) + tag + data
        return c + struct.pack('>I', zlib.crc32(tag + data) & 0xFFFFFFFF)

    png = b'\x89PNG\r\n\x1a\n' + chunk(b'IHDR', struct.pack('>IIBBBBB', w, h, 8, 2, 0, 0, 0))
    png += chunk(b'IDAT', zlib.compress(raw, 6)) + chunk(b'IEND', b'')
    with open(path, 'wb') as f:
        f.write(png)
