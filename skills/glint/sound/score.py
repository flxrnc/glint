"""Glint score: film.json + out/audio/events.json -> out/audio/mix.wav (+ stems, score.json).

    python score.py <project> [--no-master] [--no-stems]

<project>/film.json      frames, fps, loop, music {bpm, key, meter, style, sections [{t, name}]}, optional seed
<project>/out/audio/events.json   [{t, kind, gain?, pan?, note?, dur?, vel?, ...}] (or {"events": [...]})

The music is generated from the key and the style preset; sections change the texture; every event is
placed so that its anchor (attack, peak, end or start, see fx.py) lands exactly on t. A film ends on a
resolved chord that decays; a loop is rendered in a circular buffer so the seam is seamless.
"""
import argparse
import json
import math
import os
import sys
import time
from pathlib import Path

import numpy as np

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from core import (SR, parse_note, nsamp, tv, sstep, rng, Bus, attack_offset, body_peak_offset, shelf_loud, stereo,  # noqa: E402
                  hp, lp, bp, circ, movavg, convolve, reverb_ir, write_wav, db2lin, lin2db, k_weight)
import instruments as I  # noqa: E402
import fx as F  # noqa: E402
import music as M  # noqa: E402
from master import master  # noqa: E402

# pitched instrument kinds: kind -> (instrument, register (lo, hi) for automatic notes, level dB, extra kwargs)
PITCHED = {
    'ting': ('glass_ting', (84, 98), 2.0, {}), 'chime': ('celesta', (79, 93), 0.0, {}), 'musicbox': ('music_box', (79, 96), 0.0, {}),
    'bell': ('bell', (74, 90), -2.0, {}), 'piano': ('felt_piano', (67, 84), 0.0, {}), 'mallet': ('soft_mallet', (67, 84), -1.0, {}),
    'pluck': ('pluck', (55, 72), -2.0, {}), 'sub': ('sub_bass', (33, 45), -4.0, {}),
}
# unpitched instrument kinds (a note, if given, tunes the body)
DRUMS = {
    'kick': ('sub_kick', 0.0, {}), 'brush': ('brush', -4.0, {}), 'snare': ('brush', -2.0, {'snare': True}),
    'shaker': ('shaker', -10.0, {}), 'tick': ('tick', -8.0, {}), 'tock': ('tick', -8.0, {'tock': True}), 'clock': ('clockwork', -8.0, {}),
}
# effect levels in dB against the music (peak-type sounds: their loudest 60 ms; beds: their RMS)
FX_DB = {'whoosh': -3.0, 'swish': -4.0, 'cloth': -6.0, 'impact': 5.0, 'hit': 5.0, 'clink': 3.0, 'click': -6.0,
         'crackle': -9.0, 'frost': -12.0, 'creak': -8.0, 'riser': -6.0, 'swell': -5.0, 'room': -24.0}
FX_KW = ('speed', 'peak', 'pan_from', 'pan_to', 'material', 'hard', 'kind_', 'pitch', 'tone', 'notes')
DUCK = {'impact': 3.0, 'hit': 4.0}

KINDS = sorted(list(PITCHED) + list(DRUMS) + list(F.FX))
NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B']
FLATS = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'Gb', 'G', 'Ab', 'A', 'Bb', 'B']


def chord_name(key, chord):
    d, kind = chord
    r = key.pc(d, d)
    flat = key.tonic in ((2, 7, 0, 5, 10, 3) if key.minor else (5, 10, 3, 8, 1, 6))
    third = (key.pc(d + 2, d) - r) % 12
    sev = (key.pc(d + 6, d) - r) % 12
    mi = third == 3
    lab = {'nine': ('m9' if mi else 'maj9' if sev == 11 else '9'), 'triad': 'm' if mi else '', 'sus': 'sus',
           'seven': ('m7' if mi else 'maj7' if sev == 11 else '7'), 'six9': ('m6/9' if mi else '6/9')}[kind]
    return (FLATS if flat else NAMES)[r % 12] + lab


def load_events(path):
    if not path.exists():
        return []
    ev = json.loads(path.read_text(encoding='utf-8'))
    if isinstance(ev, dict):
        ev = ev.get('events', [])
    ev = [e for e in ev if isinstance(e, dict) and 't' in e and 'kind' in e]
    bad = []
    for i, e in enumerate(ev):   # a null or a word where a number belongs would crash deep in the mixer: name it here
        for k in NUM_FIELDS:
            if k in e and (e[k] is None or isinstance(e[k], bool) or not _num(e[k])):
                bad.append(f'  event {i} (t = {e.get("t")}, kind = {e.get("kind")}): {k} = {json.dumps(e[k])}')
    if bad:
        raise ValueError(f'{path.name}: {len(bad)} cue field(s) are not numbers:\n' + '\n'.join(bad[:12]) +
                         '\nFix the F.cue(...) call in film.html (a variable that is undefined or null, e.g. gain: g where g was never set), '
                         'or drop the field to use the default; then run `glint.py events` again.')
    return ev


NUM_FIELDS = ('t', 'gain', 'db', 'pan', 'vel', 'dur', 'seed', 'duck', 'speed', 'peak', 'pan_from', 'pan_to', 'pitch', 'tone', 'note_t')


def _num(v):
    try:
        return math.isfinite(float(v))
    except (TypeError, ValueError):
        return False


def render(proj, do_master=True, stems=True, log=print):
    t_start = time.time()
    proj = Path(proj)
    film = json.loads((proj / 'film.json').read_text(encoding='utf-8'))
    fps = float(film.get('fps', 60))
    frames = int(film['frames'])
    loop = bool(film.get('loop', False))
    n = int(round(frames / fps * SR))
    LEN = n / SR
    music_cfg = dict(film.get('music') or {})
    seed = film.get('seed', music_cfg.get('seed', film.get('name', 'glint')))
    out = proj / 'out' / 'audio'
    out.mkdir(parents=True, exist_ok=True)
    events = load_events(out / 'events.json')
    log(f'score: {proj.name}: {frames} frames @ {fps:g} fps = {LEN:.3f} s, {"loop" if loop else "film"}, {len(events)} events')

    # music.offset: beat 1 of bar 1 lands at this film time (s). The music is built on its own clock and delayed
    # (a film) or rotated (a loop) by the offset, so a landing at 0.4 s can sit exactly on a downbeat.
    moff = float(music_cfg.get('offset', 0) or 0)
    moff = moff % LEN if loop else float(np.clip(moff, 0.0, min(2.0, LEN / 4)))
    o = int(round(moff * SR))
    moff = o / SR
    nm = n if loop else n - o
    if moff and music_cfg.get('sections'):
        secs = sorted(music_cfg['sections'], key=lambda s_: float(s_.get('t', 0)))
        if loop:   # rotate; the section that plays at film time `offset` starts the music clock
            at0 = [s_ for s_ in secs if float(s_.get('t', 0)) <= moff + 1e-9] or secs[-1:]
            secs = [dict(at0[-1], t=0.0)] + [dict(s_, t=(float(s_.get('t', 0)) - moff) % LEN) for s_ in secs]
        else:
            secs = [dict(s_, t=max(0.0, float(s_.get('t', 0)) - moff)) for s_ in secs]
        music_cfg['sections'] = secs
    mt = (lambda t: (t - moff) % LEN) if loop else (lambda t: t - moff)    # film time -> music time
    ft = (lambda t: (t + moff) % LEN) if loop else (lambda t: t + moff)    # music time -> film time

    def shift(x):   # music clock (nm samples) -> film clock (n samples)
        if not o:
            return x
        if loop:
            return np.roll(x, o, axis=0)
        return np.concatenate([np.zeros((o,) + x.shape[1:]), x], 0)

    mus = M.Music(music_cfg, nm, loop, seed, log)
    short = sum(1 for b in mus.bars if b['nb'] < mus.meter)
    log(f'  music: {mus.style}, {mus.key.name}, {mus.meter}/4 at {mus.bpm:.3f} bpm, {mus.NB} beats in {len(mus.bars)} bars'
        + (f' ({short} short where a section starts off the bar line)' if short else '')
        + (f', beat 1 at {moff:.3f} s (music.offset)' if moff else '') + ', sections '
        + ', '.join(f'{s["name"]}({s["role"]})@{ft(s["b"] * mus.SP):.2f}s' for s in mus.sections)
        + ('' if loop else f', final chord at {ft(mus.TF):.2f} s'))

    # ---- events: resolve kinds, notes, levels
    warn = []
    last = {}
    placed = []
    fx_notes = []
    for i, e in enumerate(sorted(events, key=lambda e: float(e['t']))):
        k = str(e['kind']).lower().strip()
        t = float(e['t'])
        if k not in KINDS:
            warn.append(f'unknown kind "{k}" at {t:.3f} s (skipped)')
            continue
        if not (-1.0 <= t <= LEN + 1.0):
            warn.append(f'event {k} at {t:.3f} s is outside the film (skipped)')
            continue
        note = parse_note(e.get('note'))
        if k in PITCHED and note is None:
            lo, hi = PITCHED[k][1]
            cand = mus.chord_notes(mt(t), lo, hi)
            pl = last.get(k)
            if pl and t - pl[0] < 2.0:
                up = [m for m in cand if m > pl[1]]
                note = up[0] if up else cand[len(cand) // 3]
            else:
                c = (lo + hi) / 2
                note = min(cand, key=lambda m: abs(m - c))
            last[k] = (t, note)
        if k in PITCHED:
            fx_notes.append((mt(t), note))
        placed.append(dict(i=i, t=t, kind=k, note=note, e=e))

    # ---- music
    buses = mus.render(fx_notes)
    BG = {b: M.bus_gain(mus.style, b) for b in M.BUSES}
    music_dry = sum(buses[b].x * BG[b] for b in M.BUSES)
    hall = reverb_ir(2.4, 11, 5600)
    room = reverb_ir(0.55, 12, 6500, pre=0.004, early=18)
    hs = sum(buses[b].x * BG[b] * s for b, (_, s, _) in M.BUSES.items() if s)
    rs = sum(buses[b].x * BG[b] * r for b, (_, _, r) in M.BUSES.items() if r)
    hpf = (lambda z: circ(lambda x: hp(x, 220), z)) if loop else (lambda z: hp(z, 220))
    MUS = music_dry + hpf(convolve(hs, hall, loop)) * 0.34 + convolve(rs, room, loop) * 0.22
    # section shape: small level steps that follow the roles
    ROLE_DB = {'hook': 0.0, 'build': 0.5, 'lift': 1.5, 'wow': 1.0, 'end': -1.5}
    pts_t, pts_g = [], []
    for a, b, _, role in mus.section_spans():
        pts_t += [a + .02, max(a + .03, b - .02)]
        pts_g += [ROLE_DB[role]] * 2
    if not loop:
        pts_t.append(nm / SR)
        pts_g.append(ROLE_DB['end'])
    ride = db2lin(np.interp(tv(nm), pts_t, pts_g))
    for tb in mus.breaths:   # a breath before the WOW: the music sinks for half a beat
        u = tv(nm)
        dip = sstep(tb - mus.SP * .6, tb - mus.SP * .3, u) * (1 - sstep(tb - .015, tb + .01, u))
        ride *= 1 - (1 - db2lin(-6)) * dip
    MUS = MUS * ride[:, None]
    tame = lambda x: x - 0.10 * bp(x, 4500, 9500)
    MUS = circ(tame, MUS) if loop else tame(MUS)
    MUS = shift(MUS)
    for b in M.BUSES:
        buses[b].x = shift(buses[b].x)

    # ---- effects: level against the music, place on the anchor
    z = k_weight(MUS) ** 2
    blk = int(0.4 * SR)
    pw = movavg(z.sum(1), blk, 'valid')[::SR // 20]
    ref = float(np.sqrt(np.median(pw[pw > pw.max() * 1e-4]))) if (pw > 0).any() else 0.05
    FXB = Bus(n, loop)
    duck = np.ones(n)
    hits = []
    for p in placed:
        e, k, t = p['e'], p['kind'], p['t']
        vel = float(e.get('vel', 0.8))
        dur = e.get('dur')
        dur = float(dur) if dur is not None else None
        sd = int(e.get('seed', p['i']))
        if k in PITCHED:
            inst, _, base_db, kw = PITCHED[k]
            sig = getattr(I, inst)(p['note'], vel, dur, sd, **kw)
            anchor = 'attack'
        elif k in DRUMS:
            inst, base_db, kw = DRUMS[k]
            sig = getattr(I, inst)(p['note'], vel, dur, sd, **kw)
            anchor = 'attack'
        else:
            fn, anchor, kw = F.FX[k]
            kw = dict(kw)
            for key_ in FX_KW:
                if key_ in e:
                    kw[key_] = e[key_]
            if 'kind_' in kw:
                kw['kind'] = kw.pop('kind_')
            if k == 'whoosh' and 'pan' in e and 'pan_from' not in e:
                kw['pan_from'], kw['pan_to'] = float(e['pan']) - .35, float(e['pan']) + .35
            if k == 'swell' and 'notes' not in kw and p['note'] is None:
                ch = mus.chord_at(mt(t + .01))
                kw['notes'] = mus.voicing(ch, 55)[1:]
            if k == 'riser' and p['note'] is None:
                p['note'] = mus.chord_notes(mt(t + .01), 76, 88)[0]
            if k == 'room' and dur is None:
                dur = max(1.0, LEN - t)
            base_db = FX_DB[k]
            sig = fn(dur, vel, p['note'], sd, **kw)
        sig = stereo(np.array(sig, float))
        level = base_db + (float(e['db']) if 'db' in e else 0.0) + (lin2db(float(e['gain'])) if 'gain' in e else 0.0)
        if anchor in ('attack', 'peak'):
            g = ref * db2lin(level) / shelf_loud(sig)
        else:
            g = ref * db2lin(level) / (np.sqrt(np.mean(sig ** 2)) * 1.5 + 1e-12)
        if anchor == 'attack':
            off = attack_offset(sig)
        elif anchor == 'peak':
            off = body_peak_offset(sig)
        elif anchor == 'end':
            off = len(sig) / SR
        else:
            off = 0.0
        start = t - off
        FXB.add(sig, start, g, float(e.get('pan', 0.0)) if k != 'whoosh' else 0.0)
        i0 = int(round(start * SR))
        h = dict(i=p['i'], t=round(t, 4), kind=k, anchor=anchor, start=round(i0 / SR, 5), level_db=round(level, 1),
                 note=p['note'], len=round(len(sig) / SR, 3))
        if anchor in ('attack', 'peak'):
            h['placed_ms'] = round(((i0 + int(round(off * SR))) / SR - t) * 1000, 3)
        hits.append(h)
        dk = float(e.get('duck', DUCK.get(k, 0.0)) or 0.0)
        if dk:
            u = tv(n) - t
            if loop:
                u = (u + LEN / 2) % LEN - LEN / 2
            shape = sstep(-.006, 0, u) * np.where(u > 0, np.exp(-np.maximum(u, 0) / .12), 1.0)
            duck *= 1 - (1 - db2lin(-dk)) * shape
    FXD = FXB.x
    FXR = convolve(FXD * .15, hall, loop)
    FXR = (circ(lambda x: hp(x, 220), FXR) if loop else hp(FXR, 220)) + convolve(FXD * .22, room, loop)
    FXALL = FXD + FXR
    MUS = MUS * duck[:, None]
    hp28 = (lambda z: circ(lambda x: hp(x, 28), z)) if loop else (lambda z: hp(z, 28))
    MUS, FXALL = hp28(MUS), hp28(FXALL)
    mix = MUS + FXALL
    if not loop:   # the last moment of the final chord's decay: a short curved fade so the file ends in silence
        fl = min(1.2, 0.45 * (LEN - ft(mus.TF)))
        u = np.clip((tv(n) - (LEN - fl)) / fl, 0, 1)
        fade = np.cos(u * np.pi / 2) ** 2
        mix, MUS, FXALL = mix * fade[:, None], MUS * fade[:, None], FXALL * fade[:, None]
    pk = np.abs(mix).max() + 1e-12
    mix, MUS, FXALL = mix / pk * .5, MUS / pk * .5, FXALL / pk * .5

    # ---- master and write
    if do_master:
        y, rep = master(mix, -14.0, -2.0, loop, log)
        g = db2lin(rep['gain_db'])
    else:
        y, rep, g = mix, {}, 1.0
    write_wav(out / 'mix.wav', y)
    if stems:
        (out / 'stems').mkdir(exist_ok=True)
        write_wav(out / 'stems' / 'music.wav', np.clip(MUS * g, -1, 1))
        write_wav(out / 'stems' / 'fx.wav', np.clip(FXALL * g, -1, 1))
    rms = lambda x: float(lin2db(np.sqrt(np.mean(x ** 2))))
    bars = [dict(t=round(ft(b['t0']), 4), beats=b['nb'], chord=chord_name(mus.key, b['chord']), role=b['role']) for b in mus.bars]
    info = dict(project=proj.name, samples=n, seconds=LEN, loop=loop, style=mus.style, key=mus.key.name, meter=mus.meter,
                bpm=round(mus.bpm, 4), offset=round(moff, 4), beats=[round(ft(b), 6) for b in mus.beats], bars=bars,
                sections=[dict(t=round(ft(a), 4), end=round(ft(b), 4), name=nm_, role=r) for a, b, nm_, r in mus.section_spans()],
                final_chord_t=None if loop else round(ft(mus.TF), 4), breaths=[round(ft(x), 4) for x in mus.breaths],
                events=hits, music_onsets=sorted(set(round(ft(x), 4) for x in mus.onsets)), kicks=[round(ft(t), 4) for t, _ in mus.kicks],
                fx_vs_music_db=round(rms(FXALL) - rms(MUS), 2), master=rep, warnings=warn)
    (out / 'score.json').write_text(json.dumps(info, indent=1), encoding='utf-8')
    for w in warn:
        log('  WARNING: ' + w)
    kl = lambda x: float(10 * np.log10(np.mean((k_weight(x) ** 2).sum(1)) + 1e-20))
    ref_l = kl(MUS)
    log(f'  bus loudness against the music, dB: ' + ' '.join(f'{b} {kl(buses[b].x * BG[b]) - ref_l:+.0f}' for b in M.BUSES if np.any(buses[b].x)))
    log(f'  effects {info["fx_vs_music_db"]:+.1f} dB against the music; {len(hits)} events placed')
    log(f'  wrote {out / "mix.wav"} ({LEN:.3f} s of audio; scored in {time.time() - t_start:.1f} s)')
    return info


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('project', nargs='?', default='.')
    ap.add_argument('--no-master', action='store_true', help='write the raw mix (peak -6 dBFS) instead of mastering it')
    ap.add_argument('--no-stems', action='store_true')
    a = ap.parse_args()
    try:
        render(a.project, not a.no_master, not a.no_stems)
    except ValueError as e:
        if 'cue field' not in str(e):
            raise
        print('glint sound: ' + str(e), file=sys.stderr)
        sys.exit(2)


if __name__ == '__main__':
    main()
