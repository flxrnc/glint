"""Generated music for Glint: key, chord grid, a motif, four style presets, sections that change the texture.

Used by score.py. The music is a pure function of film.json (+ the pitched events it must leave room for),
so the same film always gets the same score.
"""
import math

import numpy as np

from core import SR, nsamp, tv, sstep, rng, Bus, attack_offset, pan2, stereo, lp, hp, band_noise
import instruments as I

MAJOR = (0, 2, 4, 5, 7, 9, 11)
MINOR = (0, 2, 3, 5, 7, 8, 10)
_PC = {'c': 0, 'd': 2, 'e': 4, 'f': 5, 'g': 7, 'a': 9, 'b': 11}

# chord kinds: voicing in scale steps above the root (open, pianistic) and the chord tones (steps mod 7)
VOICING = {'nine': (0, 4, 6, 8, 9), 'triad': (0, 4, 7, 9, 11), 'sus': (0, 4, 7, 8, 10), 'seven': (0, 4, 6, 9, 11), 'six9': (0, 4, 5, 8, 9)}
TONES = {'nine': (0, 2, 4, 6, 1), 'triad': (0, 2, 4), 'sus': (0, 1, 3, 4), 'seven': (0, 2, 4, 6), 'six9': (0, 1, 2, 4, 5)}

STYLES = ('music-box-waltz', 'felt-piano-calm', 'minimal-pulse', 'warm-cinematic-swell')
ALIASES = {'waltz': 'music-box-waltz', 'music-box': 'music-box-waltz', 'calm': 'felt-piano-calm', 'felt-piano': 'felt-piano-calm',
           'piano': 'felt-piano-calm', 'pulse': 'minimal-pulse', 'minimal': 'minimal-pulse', 'cinematic': 'warm-cinematic-swell',
           'swell': 'warm-cinematic-swell', 'warm-cinematic': 'warm-cinematic-swell'}

# progressions per style: (degree 0-6, kind) for each role group; one chord per bar
PROG = {
    'music-box-waltz': {
        'A': [(0, 'triad'), (5, 'seven'), (1, 'seven'), (4, 'seven')],
        'B': [(3, 'triad'), (0, 'triad'), (1, 'seven'), (4, 'seven')],
        'E': [(3, 'triad'), (0, 'triad'), (1, 'seven'), (4, 'seven')],
        'Am': [(0, 'triad'), (5, 'triad'), (3, 'seven'), (4, 'seven')],
        'Bm': [(5, 'triad'), (2, 'triad'), (3, 'seven'), (4, 'seven')]},
    'felt-piano-calm': {
        'A': [(0, 'nine'), (5, 'nine'), (3, 'nine'), (4, 'six9')],
        'B': [(3, 'nine'), (0, 'nine'), (5, 'nine'), (4, 'sus')],
        'E': [(3, 'nine'), (0, 'nine'), (3, 'nine'), (4, 'sus')],
        'Am': [(0, 'nine'), (5, 'nine'), (2, 'nine'), (6, 'triad')],
        'Bm': [(5, 'nine'), (2, 'nine'), (6, 'triad'), (4, 'seven')]},
    'minimal-pulse': {
        'A': [(5, 'seven'), (3, 'nine'), (0, 'nine'), (4, 'sus')],
        'B': [(3, 'nine'), (4, 'sus'), (5, 'seven'), (0, 'nine')],
        'E': [(3, 'nine'), (0, 'nine'), (3, 'nine'), (4, 'sus')],
        'Am': [(0, 'seven'), (5, 'nine'), (2, 'nine'), (6, 'triad')],
        'Bm': [(5, 'nine'), (6, 'triad'), (0, 'seven'), (4, 'seven')]},
    'warm-cinematic-swell': {
        'A': [(0, 'nine'), (4, 'sus'), (5, 'seven'), (3, 'nine')],
        'B': [(3, 'nine'), (4, 'sus'), (5, 'seven'), (0, 'nine')],
        'E': [(3, 'nine'), (0, 'nine'), (3, 'nine'), (4, 'sus')],
        'Am': [(0, 'nine'), (5, 'nine'), (2, 'nine'), (6, 'triad')],
        'Bm': [(5, 'nine'), (2, 'nine'), (6, 'triad'), (4, 'seven')]},
}

# the motif per style: bars A, B, A, C of every 4-bar phrase. (position in beats, length in beats, scale step above the chord root, velocity)
MOTIF = {
    'music-box-waltz': {
        'A': [(0, 1, 4, 1.0), (1, .5, 2, .72), (1.5, .5, 3, .74), (2, 1, 4, .84)],
        'B': [(0, 2, 7, .95), (2, 1, 6, .74)],
        'C': [(0, 1, 4, .9), (1, 1, 2, .78)]},
    'felt-piano-calm': {
        'A': [(0, 1, 4, 1.0), (.5, .5, 2, .68), (1, .5, 5, .86), (1.5, .75, 4, .78), (2.5, .5, 1, .62), (3, 1, 2, .74)],
        'B': [(0, 1, 4, .95), (.5, .5, 2, .66), (1, .5, 5, .84), (1.5, .75, 4, .76), (2.5, .5, 6, .64), (3, 1, 4, .72)],
        'C': [(0, 1.5, 4, .9), (1.5, .5, 2, .7), (2, 1, 1, .72)]},
    'minimal-pulse': {
        'A': [(0, .75, 4, 1.0), (.75, .75, 2, .8), (1.5, 1, 4, .86), (2.5, .5, 5, .7), (3, .5, 4, .76), (3.5, .5, 2, .66)],
        'B': [(0, .75, 4, .95), (.75, .75, 6, .8), (1.5, 1.5, 7, .86), (3, 1, 6, .7)],
        'C': [(0, 1.5, 4, .9), (1.5, 1, 2, .76)]},
    'warm-cinematic-swell': {
        'A': [(0, 2, 4, 1.0), (2, 1, 2, .76), (3, 1, 3, .78)],
        'B': [(0, 1.5, 7, .95), (1.5, .5, 6, .72), (2, 2, 4, .82)],
        'C': [(0, 2, 2, .85), (2, 1, 1, .7)]},
}

ROLE_WORDS = [('hook', ('hook', 'intro', 'open', 'start', 'cold')), ('wow', ('wow', 'reveal', 'bloom', 'magic', 'break', 'spin')),
              ('end', ('end', 'outro', 'list', 'final', 'resolve', 'coda', 'land')),
              ('lift', ('lift', 'chorus', 'peak', 'climax', 'drop', 'big', 'build2', 's3')),
              ('build', ('build', 'verse', 'main', 'items', 'demo', 'middle', 's1', 's2', 'body'))]
LEVEL = {'hook': 1, 'build': 2, 'lift': 3, 'wow': 3, 'end': 1}

# bus -> (gain, hall send, room send)
BUSES = {'melody': (.50, .55, .6), 'double': (.30, .7, .4), 'keys': (.36, .45, .5), 'pulse': (.40, .6, .5), 'glass': (.30, 1.0, .4),
         'bells': (.55, .9, .4), 'pad': (.20, .6, 0), 'bass': (.17, 0, 0), 'kick': (.32, 0, .15), 'perc': (.35, .25, .5),
         'swell': (.40, .6, 0), 'cloud': (.22, 1.1, 0), 'air': (.04, 0, 0)}


# per-style trims of the bus gains, dB
TRIM = {'music-box-waltz': {'melody': -6.0, 'double': -1.0, 'keys': 2.0, 'bass': 1.0, 'perc': 2.0},
        'felt-piano-calm': {'melody': -3.0, 'bass': -2.5, 'pulse': 2.0},
        'minimal-pulse': {'melody': -3.0, 'bass': -2.5, 'kick': -1.0, 'pulse': 3.0},
        'warm-cinematic-swell': {'melody': -2.0, 'bass': -2.5, 'pad': 1.0, 'pulse': 3.0, 'cloud': -2.0}}


def bus_gain(style, bus):
    return BUSES[bus][0] * 10 ** (TRIM.get(style, {}).get(bus, 0.0) / 20)


def style_name(s):
    s = (s or 'felt-piano-calm').strip().lower().replace('_', '-').replace(' ', '-')
    if s in STYLES:
        return s
    if s in ALIASES:
        return ALIASES[s]
    for k in STYLES:
        if s in k:
            return k
    raise ValueError(f'unknown music.style "{s}"; use one of {", ".join(STYLES)}')


class Key:
    """'D major', 'D', 'Bm', 'F# minor', 'Eb'. pc(deg) gives semitones above C of a scale degree (any integer)."""

    def __init__(self, text):
        s = str(text or 'D major').strip()
        pc = _PC[s[0].lower()]
        i = 1
        while i < len(s) and s[i] in '#b':
            pc += 1 if s[i] == '#' else -1
            i += 1
        rest = s[i:].strip().lower()
        self.minor = rest.startswith('m') and not rest.startswith('maj')
        self.tonic = pc % 12
        self.scale = MINOR if self.minor else MAJOR
        self.name = s

    def pc(self, deg, chord_deg=None):
        s = self.scale[deg % 7]
        if self.minor and chord_deg is not None and chord_deg % 7 == 4 and deg % 7 == 6:
            s += 1
        return self.tonic + s + 12 * (deg // 7)

    def near(self, deg, center, chord_deg=None):
        v = self.pc(deg, chord_deg)
        return v + 12 * int(round((center - v) / 12.0))


class Music:
    """Builds the bar grid from film.json music settings, then renders the arrangement into buses."""

    def __init__(self, music, n, loop, seed=1, log=print):
        self.log = log
        self.n = n
        self.loop = loop
        self.LEN = n / SR
        self.style = style_name(music.get('style'))
        meter = music.get('meter', 3 if self.style == 'music-box-waltz' else 4)
        self.meter = int(str(meter).split('/')[0])
        self.key = Key(music.get('key', 'D major'))
        self.bpm = float(music.get('bpm', {'music-box-waltz': 96, 'felt-piano-calm': 84, 'minimal-pulse': 112, 'warm-cinematic-swell': 76}[self.style]))
        self.SP = 60.0 / self.bpm
        self.seed = seed
        self.q = rng('music', seed, self.style)
        if loop:
            nbars = max(1, int(round(self.LEN / (self.meter * self.SP))))
            sp = self.LEN / (nbars * self.meter)
            if abs(sp - self.SP) / self.SP > 0.001:
                self.log(f'  loop: bpm {self.bpm:g} -> {60 / sp:.3f} so that {nbars} bars fill the loop exactly '
                         f'(set music.bpm to {60 / sp:.3f} so picture cues on beats line up)')
            self.SP = sp
            self.bpm = 60 / sp
            self.NB = nbars * self.meter
        else:
            self.NB = int(math.floor(self.LEN / self.SP + 1e-6))
        self.tail = float(np.clip(0.16 * self.LEN, 2.2, 4.0))
        self._sections(music.get('sections') or [{'t': 0, 'name': 'hook'}])
        self._grid()
        self.buses = {k: Bus(n, loop) for k in BUSES}
        self.onsets = []
        self.melody_notes = []
        self.kicks = []
        self.breaths = []

    # ------------------------------------------------------------ grid
    def _role(self, name, i, energy=None):
        nm = str(name or '').lower()
        for role, words in ROLE_WORDS:
            if any(w == nm or nm.startswith(w) for w in words):
                return role
        if energy is not None:
            return 'hook' if energy < .34 else 'build' if energy < .67 else 'lift'
        return ('hook', 'build', 'lift')[min(i, 2)]

    def _sections(self, secs):
        secs = sorted(secs, key=lambda s: float(s.get('t', 0)))
        out = []
        for i, s in enumerate(secs):
            b = int(round(float(s.get('t', 0)) / self.SP))
            b = 0 if i == 0 else min(max(0, b), self.NB - 1)
            role = s.get('role') or self._role(s.get('name'), i, s.get('energy'))
            if out and out[-1]['b'] == b:
                out[-1] = dict(b=b, name=s.get('name', role), role=role)
            else:
                out.append(dict(b=b, name=s.get('name', role), role=role))
        self.sections = out
        if not self.loop:
            target = (self.LEN - self.tail) / self.SP
            bF = int(round(target))
            bF = min(bF, int(math.floor((self.LEN - 1.8) / self.SP)))
            ends = [s['b'] for s in out if s['role'] == 'end']
            if ends and bF < ends[0] + 1:
                bF = min(int(math.floor((self.LEN - 1.8) / self.SP)), ends[0] + self.meter)
            self.bF = max(1, bF)
            self.TF = self.bF * self.SP
        else:
            self.bF = self.NB
            self.TF = None

    def _grid(self):
        P = PROG[self.style]
        bars = []
        stops = [s['b'] for s in self.sections[1:]] + [self.NB]
        for si, (s, b1) in enumerate(zip(self.sections, stops)):
            b1 = min(b1, self.bF)
            k = s['b']
            i = 0
            group = {'hook': 'A', 'build': 'A', 'lift': 'B', 'wow': 'B', 'end': 'E'}[s['role']]
            if self.key.minor and group in ('A', 'B'):
                group += 'm'
            elif self.key.minor:
                group = 'Am'
            prog = P[group]
            while k < b1:
                nb = min(self.meter, b1 - k)
                bars.append(dict(b0=k, nb=nb, t0=k * self.SP, role=s['role'], sec=si, i=i, chord=prog[i % len(prog)],
                                 next_role=self.sections[si + 1]['role'] if si + 1 < len(self.sections) else None))
                k += nb
                i += 1
            if bars and bars[-1]['sec'] == si:
                bars[-1]['last'] = True
        # cadences: into the final chord (a film) or back to bar 1 (a loop)
        v_kind = 'seven' if self.style in ('music-box-waltz', 'minimal-pulse') else 'sus'
        if bars:
            bars[-1]['chord'] = (4, v_kind)
            bars[-1]['cad'] = True
            if not self.loop and len(bars) > 2 and bars[-2]['role'] == bars[-1]['role']:
                bars[-2]['chord'] = (3, 'nine' if self.style != 'music-box-waltz' else 'triad')
        self.bars = bars
        self.beats = [round(b * self.SP, 6) for b in range(self.NB + (0 if self.loop else 1)) if b * self.SP < self.LEN]

    def chord_at(self, t):
        if self.TF is not None and t >= self.TF - 1e-6:
            return (0, 'nine')
        b = t / self.SP
        cur = self.bars[0]['chord'] if self.bars else (0, 'nine')
        for bar in self.bars:
            if bar['b0'] <= b + 1e-6:
                cur = bar['chord']
            else:
                break
        return cur

    def chord_pcs(self, chord):
        d, kind = chord
        return sorted({self.key.pc(d + s, d) % 12 for s in TONES[kind]})

    def chord_notes(self, t, lo, hi, add9=True):
        d, kind = self.chord_at(t)
        pcs = set(self.chord_pcs((d, kind)))
        if add9 and kind in ('triad', 'seven'):
            pcs.add(self.key.pc(d + 1, d) % 12)
        return [m for m in range(int(lo), int(hi) + 1) if m % 12 in pcs]

    def voicing(self, chord, low=43):
        d, kind = chord
        r = self.key.pc(d, d)
        r = r + 12 * int(math.ceil((low - r) / 12.0))
        return [r + self.key.pc(d + s, d) - self.key.pc(d, d) for s in VOICING[kind]]

    def bass_note(self, chord):
        r = self.key.pc(chord[0], chord[0])
        return r + 12 * int(math.ceil((36 - r) / 12.0))

    def section_spans(self):
        stops = [s['b'] for s in self.sections[1:]] + [self.NB]
        return [(s['b'] * self.SP, min(b1, self.bF) * self.SP, s['name'], s['role']) for s, b1 in zip(self.sections, stops)]

    # ------------------------------------------------------------ placing notes
    def T(self, beat):
        return beat * self.SP

    def hum(self, ms=2.0):
        return self.q.uniform(-ms, ms) / 1000.0

    def hit(self, bus, sig, t, gain=1.0, pan=0.0):
        """A struck note: its attack lands exactly on t."""
        self.buses[bus].add(sig, t - attack_offset(sig), gain, pan)
        self.onsets.append(round(t % self.LEN if self.loop else t, 4))

    def hold(self, bus, sig, t, gain=1.0, pan=0.0):
        """A held sound (pad, swell): starts at t."""
        self.buses[bus].add(sig, t, gain, pan)

    # ------------------------------------------------------------ parts
    def melody(self, bar, inst, center, gain=1.0, bus='melody', double=None, long=False, upto=None, part=None):
        style = self.style
        ph = bar['i'] % 4
        part = part or ('C' if (bar.get('cad') or ph == 3) else 'B' if ph == 1 else 'A')
        notes = MOTIF[style][part]
        d, kind = bar['chord']
        voice_pcs = {m % 12 for m in self.voicing(bar['chord'])}
        tones = set(self.chord_pcs(bar['chord']))
        raw = []
        for pos, ln, st, v in notes:
            if pos >= bar['nb'] - 1e-6 or (upto is not None and pos >= upto):
                continue
            deg = d + st
            m = self.key.pc(deg, d)
            if pos == int(pos) and ln >= .5 and any((m - p) % 12 in (1, 11) for p in voice_pcs):
                for dd in (1, -1, 2, -2):
                    if self.key.pc(deg + dd, d) % 12 in tones:
                        m = self.key.pc(deg + dd, d)
                        break
            raw.append([pos, ln, m, v])
        if not raw:
            return
        mean = np.mean([r[2] for r in raw])
        sh = 12 * int(round((center - mean) / 12.0))
        for pos, ln, m, v in raw:
            m += sh
            t = self.T(bar['b0'] + pos) + (self.hum() if pos else 0.0)
            if long:
                ln *= 2
            for (tf, mf) in self.fx_notes:
                if abs(tf - t) < 0.12 and (m - mf) % 12 in (0, 1, 11):
                    v *= 0.55
                    break
            dur = round(min(4.0, max(0.8, ln * self.SP + 0.9)), 1)
            vv = round(min(1.0, v * gain), 2)
            sig = getattr(I, inst)(m, vv, dur, int(pos * 2))
            self.hit(bus, sig, t, v * gain, (-.08, .08)[int(pos * 2) % 2])
            self.melody_notes.append((round(t, 4), m))
            if double:
                inst2, octv, g2 = double
                if v >= .8 or inst2 != 'bell':
                    s2 = getattr(I, inst2)(m + octv, round(vv * .8, 2), dur, 1)
                    self.hit('double', s2, t + .004, v * gain * g2, (.3, -.3)[int(pos * 2) % 2])

    def roll(self, chord, t, vel, dur, gain=1.0, bus='keys', low=43, roll=.022, extra=()):
        ms = sorted(self.voicing(chord, low) + list(extra))
        for j, m in enumerate(ms):
            s = I.felt_piano(m, round(vel * (.85 + .15 * j / max(1, len(ms) - 1)), 2), round(dur, 1), j)
            self.hit(bus, s, t + j * roll, gain / len(ms) ** .5, .5 * (-1 + 2 * j / max(1, len(ms) - 1)))

    def waltz_lh(self, bar, gain=1.0):
        v = self.voicing(bar['chord'], 43)
        self.hit('keys', I.felt_piano(self.bass_note(bar['chord']) + 12, .45, 1.6, 0), self.T(bar['b0']), .55 * gain, -.2)
        up = [m + 12 if m < 55 else m for m in v[1:4]]
        for beat in (1, 2):
            if beat < bar['nb']:
                for j, m in enumerate(sorted(up)):
                    self.hit('keys', I.felt_piano(m, .3, 1.0, j), self.T(bar['b0'] + beat) + self.hum(1.5), .34 * gain / 1.7, (-.1, .1, .3)[j])

    def bass(self, bar, gain=1.0, pattern=None):
        r = self.bass_note(bar['chord'])
        pattern = pattern or [(0, bar['nb'])]
        for pos, ln in pattern:
            ln = min(ln, bar['nb'] - pos)
            if ln > .05:
                self.hold('bass', I.sub_bass(r, .8, round(ln * self.SP - .03, 2), 0), self.T(bar['b0'] + pos) - .002, gain)

    def pad(self, bar, gain, cut=2200, octv=0, nb=None, att=.35, rel=.6, spread=.7):
        nb = nb or bar['nb']
        ms = [m + octv for m in self.voicing(bar['chord'], 43)[1:]]
        d = round(nb * self.SP + rel, 2)
        self.hold('pad', I.pad_chord(ms, .6, d, bar['b0'], cut, att, rel, spread), self.T(bar['b0']) - .02, gain)

    def pulses(self, bar, gain=.2, inst='felt_piano', every=.5, vel=.3):
        up = sorted(self.voicing(bar['chord'], 43))[-3:]
        k = int(round(bar['nb'] / every))
        for i in range(1, k):
            m = up[(0, 2, 1, 2)[i % 4]] + 12
            v = gain * (1.0 if i % 2 == 0 else .75)
            self.hit('pulse', getattr(I, inst)(m, vel, .8, i % 3), self.T(bar['b0'] + i * every) + self.hum(), v, (-.3, .3)[i % 2])

    def arp(self, bar, gain=.3, inst='pluck', center=60, accent=(0, 3, 6)):
        """8th-note ostinato over the chord tones, accents in 3 + 3 + 2."""
        tones = sorted(self.voicing(bar['chord'], 43))
        tones = [m + 12 * int(round((center - m) / 12.0)) for m in tones]
        tones = sorted(set(tones))
        order = [0, 2, 1, 3, 2, 1, 3, 2]
        for i in range(int(bar['nb'] * 2)):
            m = tones[order[i % 8] % len(tones)]
            v = gain * (1.0 if (i % 8) in accent else .55)
            self.hit('pulse', getattr(I, inst)(m, round(.45 + .4 * (v / gain), 2), .7, i % 3), self.T(bar['b0'] + i / 2) + self.hum(1.5), v, (-.35, .35)[i % 2])

    def kick(self, t, g=1.0):
        self.hit('kick', I.sub_kick(None, .8, None, 0), t, g)
        self.kicks.append((t, g))

    def groove(self, bar, lvl, quiet=1.0):
        b0, nb, st = bar['b0'], bar['nb'], self.style
        T = self.T
        if st == 'music-box-waltz':
            if lvl >= 2:
                self.hit('perc', I.brush(None, .6, None, b0), T(b0), .55 * quiet, .1)
                for beat in (1, 2):
                    if beat < nb:
                        self.hit('perc', I.shaker(None, .6, None, beat), T(b0 + beat) + self.hum(), .30 * quiet, .35)
            if lvl >= 3:
                self.kick(T(b0), .55 * quiet)
                for beat in (1, 2):
                    if beat < nb:
                        self.hit('perc', I.tick(None, .7, None, b0 + beat, tock=beat == 2), T(b0 + beat), .22 * quiet, -.4)
        elif st == 'felt-piano-calm':
            self.kick(T(b0), (.6 if lvl == 1 else .8 if lvl == 2 else .95) * quiet)
            if nb >= 3 and lvl >= 2:
                self.kick(T(b0 + 1.5), .5 * quiet)
                self.hit('perc', I.brush(None, .7, None, b0, snare=lvl >= 3), T(b0 + 2), (.45 if lvl == 2 else .55) * quiet, .12)
            for i in range(int(nb * 2)):
                v = (.45, .25)[i % 2] * (.8 + .4 * self.q.random()) * (.7, .9, 1.05)[lvl - 1] * quiet
                self.hit('perc', I.shaker(None, .6, None, i % 4), T(b0 + i / 2) + self.hum(), v, (.35, .2)[i % 2])
            if lvl >= 3:
                for i in range(int(nb * 2)):
                    self.hit('perc', I.shaker(None, .4, .07, 7), T(b0 + i / 2 + .25) + self.hum(), .12 * quiet, .4)
        elif st == 'minimal-pulse':
            beats = range(int(nb)) if lvl >= 2 else [0] + ([2] if nb > 2 else [])
            for k in beats:
                self.kick(T(b0 + k), (.85 if k == 0 else .7) * quiet)
            for i in range(int(nb * 4)):
                if lvl == 1 and i % 2:
                    continue
                v = (.5, .2, .35, .2)[i % 4] * quiet * (.8 + .3 * self.q.random())
                self.hit('perc', I.tick(None, .6, None, i % 4, tock=i % 4 == 2), T(b0 + i / 4) + self.hum(1), v * .55, (-.45, .45)[i % 2])
            if lvl >= 2:
                for i in range(int(nb * 4)):
                    self.hit('perc', I.shaker(None, .6, None, i % 4), T(b0 + i / 4) + self.hum(), (.35, .15, .45, .15)[i % 4] * quiet, .3)
                for k in (1, 3):
                    if k < nb:
                        self.hit('perc', I.brush(None, .7, None, k, snare=lvl >= 3), T(b0 + k), .5 * quiet, .1)
            if lvl >= 3:
                for i in range(int(nb * 2)):
                    if i % 2:
                        self.hit('perc', I.clockwork(None, .6, None, i), T(b0 + i / 2), .2 * quiet, .5)
        else:  # warm-cinematic-swell
            if lvl >= 2 and (bar['i'] % 2 == 0 or lvl >= 3):
                self.kick(T(b0), .9 * quiet)
            if lvl >= 3 and nb >= 3:
                self.kick(T(b0 + 2), .6 * quiet)
                self.hit('perc', I.brush(None, .7, None, b0, snare=True), T(b0 + 2), .35 * quiet, .1)
            if lvl >= 2:
                for i in range(int(nb * 2)):
                    self.hit('perc', I.shaker(None, .5, None, i % 4), T(b0 + i / 2) + self.hum(), (.3, .15)[i % 2] * quiet, .3)

    def answer(self, bar, gain=.45, inst='glass_ting'):
        if bar['nb'] < self.meter:
            return
        ms = self.chord_notes(self.T(bar['b0']), 81, 96)
        if len(ms) < 3:
            return
        top = ms[-4:-1] if len(ms) >= 4 else ms[-3:]
        notes = [top[2], top[0], top[1]]
        for j, m in enumerate(notes):
            pos = self.meter - 1 + .25 * (j + 1)
            self.hit('glass', getattr(I, inst)(m, .8, 2.0, j), self.T(bar['b0'] + pos), gain * (1 - .15 * j), (.45, -.45, .2)[j])
        self.hit('bells', I.bell(notes[-1] - 12, .6, 1.2, 0), self.T(bar['b0'] + self.meter - .25) + .004, .16 * gain / .45, -.1)

    def pullback(self, bar, nxt):
        """The bar before a lift or the WOW: the arrangement opens, a reversed piano swell grows into the downbeat."""
        t1 = self.T(bar['b0'] + bar['nb'])
        d = min(t1 - self.T(bar['b0']), 2.2 * self.SP)
        ch = self.chord_at(t1 + .01) if nxt is None else nxt
        ms = self.voicing(ch, 43)[1:] + [self.voicing(ch, 43)[-1] + 12]
        n = nsamp(d)
        y = np.zeros((n, 2))
        for j, m in enumerate(ms):
            r = I.felt_piano(m + 12, .5, round(d + .1, 1), 70 + j)[::-1][-n:]
            y[-len(r):] += stereo(r.mean(1), -.6 + .3 * j)
        u = np.linspace(0, 1, n)
        y *= (u ** 2.0 * (1 - sstep(.985, 1, u)))[:, None]
        y /= np.abs(y).max() + 1e-12
        self.hold('swell', y, t1 - d, .55)
        r = self.bass_note(ch)
        s = I.sub_bass(r, .8, round(d + .9, 2), 0)
        ts = tv(len(s))
        env = (sstep(0, d, ts) ** 1.6 * (1 - sstep(d + .05, d + .9, ts)))[:, None]
        self.hold('swell', s * env, t1 - d, .5)

    def lift_arrival(self, bar):
        t = self.T(bar['b0'])
        ch = self.chord_notes(t, 76, 92)[:5]
        y = np.zeros((nsamp(2.4), 2))
        for j, m in enumerate(ch):
            r = I.glass_ting(m, .8, 2.3, 30 + j)
            o = int(.012 * j * SR)
            y[o:o + len(r)] += stereo(r.mean(1), -.7 + 1.4 * j / max(1, len(ch) - 1))
        y = y / (np.abs(y).max() + 1e-12) * sstep(0, .06, tv(len(y)))[:, None]
        self.hold('glass', y, t + .012, .35)

    def wow(self, t0, t1):
        """The WOW: drums drop, a wide pad, a cloud of glass chimes in key, panned like moving parts, a breath of air."""
        bars = [b for b in self.bars if t0 - 1e-6 <= self.T(b['b0']) < t1 - 1e-6]
        for b in bars:
            self.pad(b, .62, 2800, 12, att=.5, rel=.8, spread=.9)
            r = self.bass_note(b['chord'])
            self.hold('bass', I.sub_bass(r, .7, round(b['nb'] * self.SP, 2), 0), self.T(b['b0']), .55)
        q = rng('cloud', self.seed, round(t0, 3))
        t = t0 - .02
        paths = [(2.9, 0.0), (2.2, 2.1), (1.7, 4.2)]
        while True:
            dens = 7.5 * sstep(t0 - .1, t0 + .5, t) * (1 - .55 * sstep(t1 - .8, t1, t)) + .5
            t += q.exponential(1 / dens)
            if t >= t1:
                break
            ms = self.chord_notes(t, 74, 93)
            tr = int(q.integers(3))
            lo = (len(ms) * tr) // 4
            m = int(q.choice(ms[lo:lo + max(4, len(ms) // 2)]))
            P, ph = paths[tr]
            p = float(np.clip(1.3 * np.sin(2 * np.pi * (t - t0) / P + ph), -1, 1))
            self.hit('cloud', I.glass_ting(m, .7, 2.4, int(q.integers(3))), t, q.uniform(.35, .75) * (1 - .25 * tr / 2), p)
        d = t1 - t0 + .4
        n = nsamp(d)
        qa = rng('air', self.seed)
        air = np.stack([band_noise(qa, n, 3000, 9000) for _ in range(2)], 1)
        tt = t0 + tv(n)
        air *= (sstep(t0 - .1, t0 + .6, tt) * (1 - sstep(t1 - .6, t1 + .3, tt)))[:, None]
        self.hold('air', air, t0, .55)

    def final(self):
        t = self.TF
        rest = self.LEN - t
        ch = (0, 'nine')
        self.roll(ch, t - .006, .58, min(6.0, rest + .5), 1.1, 'keys', 43, .03, extra=[self.voicing(ch, 43)[0] + 12])
        top = self.key.near(2, {'music-box-waltz': 84}.get(self.style, 78))
        self.hit('melody', I.felt_piano(top, .7, round(min(5.0, rest + .3), 1), 7), t + .03, .7, .1)
        self.hit('glass', I.glass_ting(self.key.near(0, 88), .8, round(min(4.0, rest), 1), 1), t + .045, .40, .35)
        self.hit('bells', I.bell(self.key.near(4, 81), .5, round(min(3.0, rest), 1), 2), t + .06, .14, -.3)
        r = self.bass_note(ch)
        sb = I.sub_bass(r, .8, round(min(rest, 3.5), 2), 0)
        self.hold('bass', sb * np.linspace(1, 0, len(sb))[:, None] ** 1.5, t - .002, .8)
        ms = [m for m in self.voicing(ch, 43)[1:]]
        self.hold('pad', I.pad_chord(ms, .6, round(rest + .2, 2), 99, 1900, .3, rest * .8, .7), t - .02, .28)

    # ------------------------------------------------------------ the arrangement
    def render(self, fx_notes=()):
        self.fx_notes = list(fx_notes)
        st = self.style
        MEL = {'music-box-waltz': ('music_box', 84), 'felt-piano-calm': ('felt_piano', 79),
               'minimal-pulse': ('soft_mallet', 76), 'warm-cinematic-swell': ('felt_piano', 74)}[st]
        prev_role = None
        for bar in self.bars:
            role = bar['role']
            lvl = LEVEL[role]
            t0 = self.T(bar['b0'])
            first = bar['i'] == 0
            if role == 'wow':
                if first:
                    spans = [s for s in self.section_spans() if abs(s[0] - t0) < 1e-6]
                    self.wow(t0, spans[0][1] if spans else t0 + bar['nb'] * self.SP)
                self.melody(bar, 'felt_piano', MEL[1], .95, long=True, upto=2.5 if self.meter == 4 else 2)
                continue
            if first and role == 'lift' and prev_role is not None:
                self.lift_arrival(bar)
            prev_role = role
            quiet = .65 if role == 'end' else 1.0
            pull = bar.get('last') and bar.get('next_role') in ('lift', 'wow') and not bar.get('cad')
            if pull:
                self.pullback(bar, None)
                if bar['next_role'] == 'wow':
                    self.breaths.append(self.T(bar['b0'] + bar['nb']))
            # melody
            dbl = None
            if lvl >= 3:
                dbl = {'music-box-waltz': ('felt_piano', -12, .45), 'felt-piano-calm': ('bell', 12, .3),
                       'minimal-pulse': ('glass_ting', 12, .35), 'warm-cinematic-swell': ('celesta', 12, .35)}[st]
            elif lvl == 2 and st == 'music-box-waltz':
                dbl = ('felt_piano', -12, .3)
            elif lvl == 2 and st == 'warm-cinematic-swell':
                dbl = ('celesta', 12, .25)
            self.melody(bar, MEL[0], MEL[1], (.62 if role == 'end' else 1.0), double=dbl,
                        upto=(self.meter / 2 if pull else None))
            # harmony and groove
            if st == 'music-box-waltz':
                self.waltz_lh(bar, quiet)
                if lvl >= 2:
                    self.bass(bar, .7 * quiet, [(0, 1)])
                if lvl >= 3:
                    self.pad(bar, .26, 2000)
            elif st == 'felt-piano-calm':
                self.roll(bar['chord'], t0 - .004, .42 if lvl < 3 else .46, bar['nb'] * self.SP + .9, quiet)
                self.bass(bar, .9 * quiet, [(0, 1.5), (1.5, bar['nb'] - 1.5)])
                if lvl >= 2:
                    self.pad(bar, .24 if lvl == 2 else .30, 2100)
                    self.pulses(bar, .2)
            elif st == 'minimal-pulse':
                self.arp(bar, .34 * quiet, 'pluck', 60)
                self.bass(bar, 1.0 * quiet, [(0, .75), (1.5, .5), (2, .75), (3.5, .5)])
                if lvl >= 2:
                    self.pad(bar, .22, 1800)
            else:
                self.pad(bar, .34 if lvl == 1 else .42, 1900 if lvl == 1 else 2600, 0, att=.8, rel=1.0)
                self.bass(bar, .8 * quiet)
                self.roll(bar['chord'], t0 - .004, .36, bar['nb'] * self.SP + 1.2, .8 * quiet, roll=.035)
                if lvl >= 2:
                    self.arp(bar, .22, 'celesta', 79, accent=(0, 4))
            if pull:
                self.groove(dict(bar, nb=1), lvl, quiet)
            else:
                self.groove(bar, lvl, quiet)
            if (bar['i'] % 4 == 3 or bar.get('cad')) and role != 'end' and not pull:
                self.answer(bar, .45 if lvl < 3 else .5, 'celesta' if st == 'music-box-waltz' else 'glass_ting')
        if not self.loop:
            self.final()
        return self.buses
