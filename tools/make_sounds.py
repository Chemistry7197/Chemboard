"""Erzeugt die komplette Chemboard-Startbibliothek rein synthetisch (keine fremden Samples)."""
import json, os, subprocess, sys
import numpy as np
from scipy.signal import butter, sosfilt, fftconvolve

SR = 48000
OUT = sys.argv[1]
rng = np.random.default_rng(7)
PI2 = 2 * np.pi
S = []


def T(d): return np.arange(int(SR * d)) / SR
def noise(d): return rng.uniform(-1, 1, int(SR * d))
def osc(f, d=None, kind="sin", ph=0.0):
    n = len(f) if np.ndim(f) else int(SR * d)
    f = f if np.ndim(f) else np.full(n, float(f))
    p = np.cumsum(f) / SR + ph
    if kind == "sin": return np.sin(PI2 * p)
    if kind == "saw":
        x = np.zeros(n); top = min(40, max(1, int(16000 / max(f.max(), 1))))
        for k in range(1, top + 1): x += np.sin(PI2 * k * p) / k
        return x * 0.6
    if kind == "sq": return np.tanh(6 * np.sin(PI2 * p))
    if kind == "tri": return 2 * np.abs(2 * (p % 1) - 1) - 1
def sweep(a, b, d, curve="exp"):
    x = np.linspace(0, 1, int(SR * d))
    return a * (b / a) ** x if curve == "exp" else a + (b - a) * x
def env(x, a=.005, r=.05):
    n = len(x); e = np.ones(n); A = max(1, min(n, int(a * SR))); R = max(1, min(n, int(r * SR)))
    e[:A] *= np.linspace(0, 1, A); e[-R:] *= np.linspace(1, 0, R); return x * e
def dec(x, t): return x * np.exp(-np.arange(len(x)) / SR / t)
def bp(x, lo, hi, o=2): return sosfilt(butter(o, [lo, min(hi, 23000)], "band", fs=SR, output="sos"), x)
def lp(x, f, o=2): return sosfilt(butter(o, f, "low", fs=SR, output="sos"), x)
def hp(x, f, o=2): return sosfilt(butter(o, f, "high", fs=SR, output="sos"), x)
def mix(*parts):
    """parts: (Start in s, Signal, Gain)"""
    parts = [(max(0, q[0]), *q[1:]) for q in parts]; n = max(int(s * SR) + len(x) for s, x, *_ in parts); y = np.zeros(n)
    for s, x, *g in parts:
        i = int(s * SR); y[i:i + len(x)] += x * (g[0] if g else 1)
    return y
def verb(x, t=1.2, wet=.35, dark=6000):
    ir = dec(noise(t * 1.4), t / 4); ir = lp(ir, dark); ir /= np.sqrt((ir ** 2).sum())
    w = fftconvolve(x, ir); y = np.zeros(len(w)); y[:len(x)] = x
    return y + wet * w
def drive(x, g): return np.tanh(x * g)
def hz(n):
    names = dict(C=0, D=2, E=4, F=5, G=7, A=9, B=11)
    s = names[n[0]] + (1 if "#" in n else -1 if "b" in n else 0)
    return 440 * 2 ** ((s + 12 * (int(n[-1]) + 1) - 69) / 12)
def seq(notes, step, fn, gap=1.0):
    parts, t = [], 0
    for n in notes:
        l = 1
        if isinstance(n, tuple): n, l = n
        if n: parts.append((t, fn(hz(n) if isinstance(n, str) else n, step * l * gap)))
        t += step * l
    return mix(*parts)

# Instrumente
def brass(f, d, vib=5):
    t = T(d); fr = f * (1 + .006 * np.sin(PI2 * vib * t) * np.clip(t * 4, 0, 1)) * (1 - .03 * np.exp(-t * 40))
    x = sum(np.sin(PI2 * k * np.cumsum(fr) / SR) / k ** .8 * np.exp(-k * .12) * (1 - np.exp(-t * (60 / k))) for k in range(1, 16))
    return env(x, .02, .06)
def bell(f, d, t=.6, inh=(1, 2, 2.76, 3.0, 4.2, 5.4)):
    return env(sum(dec(osc(f * k, d), t / (1 + i * .7)) / (1 + i) for i, k in enumerate(inh) if f * k < 20000), .001, .05)
def pluck(f, d):
    n = int(SR * d); p = max(2, int(SR / f)); b = lp(noise(p / SR + .001)[:p], 9000); y = np.zeros(n)
    y[:p] = b[:n]
    for i in range(p, n, p):  # blockweise Karplus-Strong
        prev = y[i - p:i]; m = min(p, n - i); y[i:i + m] = (.996 * .5 * (prev + np.roll(prev, 1)))[:m]
    return env(y, .001, .04)
def piano(f, d): return env(sum(dec(osc(f * k * (1 + .0004 * k * k), d), .9 / k ** .7) / k ** 1.3 for k in range(1, 9)), .002, .08)
def chip(f, d): return env(osc(f, d, "sq") * .5, .002, .01)
def kick(d=.35, a=170, b=45): return dec(osc(b + (a - b) * np.exp(-T(d) * 35)), .12) + dec(noise(d), .003) * .3
def snare(d=.25): return dec(hp(noise(d), 1200), .06) + dec(osc(190, d), .05) * .7
def hat(d=.08): return dec(hp(noise(d), 7000), .02)
def clap1():
    return mix(*[(o, dec(bp(noise(.12), 900, 3200), .012 if o < .03 else .035)) for o in (0, .011, .022, .031)])
VOW = dict(a=(800, 1200, 2600), o=(450, 800, 2600), u=(320, 700, 2300), e=(450, 1900, 2600), i=(300, 2250, 3000), oe=(400, 1500, 2300))
def voice(f, d, vow="a", rough=0, breath=.03, vow2=None):
    f = f if np.ndim(f) else np.full(int(SR * d), float(f)); n = len(f)
    j = lp(rng.normal(0, 1, n), 12); j /= np.abs(j).max() + 1e-9
    src = osc(f * (1 + (.012 + rough) * j), kind="saw") + breath * rng.normal(0, 1, n)
    def form(v): return sum(bp(src, F * .93, F * 1.07, 1) * g for F, g in zip(VOW[v], (1, .7, .3)))
    x = form(vow)
    if vow2:
        m = np.clip(np.linspace(-.6, 1.6, n), 0, 1); x = x * (1 - m) + form(vow2) * m
    return x
def crowd(d, vow="a", n=30, fhi=1.0, contour=None):
    y = np.zeros(int(SR * d))
    for _ in range(n):
        f0 = rng.choice([rng.uniform(100, 170), rng.uniform(190, 320)]) * fhi
        L = d * rng.uniform(.6, .92); s = rng.uniform(0, d - L); x = np.linspace(0, 1, int(SR * L))
        c = contour(x) if contour else 1 + .08 * np.sin(PI2 * x * rng.uniform(.5, 2))
        v = env(voice(f0 * c * np.ones(len(x)), L, vow, .02, .15), .15, .35); i = int(s * SR); y[i:i + len(v)] += v[:len(y) - i] * rng.uniform(.4, 1)
    return y
def applause(d, dens=90, people=None):
    y = np.zeros(int(SR * (d + .3))); c = [bp(noise(.06), f, f * 2.4, 1) * np.exp(-T(.06) / .008) for f in rng.uniform(600, 1900, 24)]
    for s in rng.uniform(0, d, int(d * dens)):
        g = c[rng.integers(24)]; i = int(s * SR); y[i:i + len(g)] += g * rng.uniform(.3, 1)
    return y
def explosion(d=2.5, low=70):
    t = T(d); n = noise(d)
    x = lp(n, 1800) * np.exp(-t * 3.2) + lp(n, 220) * 3 * np.exp(-t * 1.8) + osc(low * np.exp(-t * 1.5) + 25) * np.exp(-t * 2.5)
    return env(drive(x * 2 + dec(n, .02) * 2, 1.4), .001, .3)
def bubble(f, d=.09): return env(dec(osc(sweep(f, f * 2.3, d)), .03), .004, .02)

def add(cat, name, x, sym=None): S.append((cat, name, sym, x))

# ---------- Reaktion ----------
add("Reaktion", "Applaus", env(verb(applause(4, 160), 1, .3), .3, 1))
add("Reaktion", "Applaus kurz", env(verb(applause(1.6, 110), .8, .3), .1, .6))
add("Reaktion", "Einer klatscht", verb(mix(*[(i * .55 + rng.uniform(-.03, .03), clap1()) for i in range(5)]), 1.4, .3))
add("Reaktion", "Jubel", verb(mix((0, crowd(3, "a", 45, 1.5)), (0, applause(3, 110), 1.2)), 1, .3))
add("Reaktion", "Buh-Rufe", verb(crowd(2.8, "u", 40, .95, lambda x: 1.08 - .25 * x), 1, .3))
add("Reaktion", "Ooooh", verb(crowd(2.2, "o", 40, 1.1, lambda x: .85 + .5 * np.sin(np.pi * x)), 1, .35))
add("Reaktion", "Aaaw", verb(crowd(2.2, "a", 36, 1.3, lambda x: 1.25 - .4 * x), 1, .35))
add("Reaktion", "Richtig", mix((0, bell(1318, .5, .25)), (.12, bell(1760, .9, .4))))
add("Reaktion", "Falsch", env(drive(osc(155, .8, "saw") + osc(163, .8, "saw"), 2), .005, .05))
add("Reaktion", "Buzzer", env(drive(osc(98, 1.1, "sq") + osc(147, 1.1, "sq") * .7, 2), .003, .03))
add("Reaktion", "Trauriges Horn", verb(mix((0, brass(hz("D4"), .4)), (.42, brass(hz("C#4"), .4)), (.84, brass(hz("C4"), .4)), (1.26, brass(hz("B3") * (1 - .05 * np.linspace(0, 1, int(SR * 1.4)) + .025 * np.sin(PI2 * 5.5 * T(1.4))), 1.4))), .8, .2))
add("Reaktion", "Grillen", mix(*[(k * .62, env(osc(4500, .3) * (.5 + .5 * osc(38, .3, "sq")), .02, .05)) for k in range(5)]))
add("Reaktion", "Schallplatte stoppt", env(bp(noise(.7) * .5 + osc(np.interp(T(.7), [0, .15, .3, .5, .7], [600, 2600, 500, 1700, 120]), kind="saw"), 300, 5000), .005, .08))
add("Reaktion", "Pfiff", verb(mix((0, env(osc(sweep(1000, 2700, .38)), .03, .05)), (.5, env(osc(np.concatenate([sweep(1100, 2500, .2), sweep(2500, 900, .45)])), .03, .08))), .7, .2))
add("Reaktion", "Räuspern", mix((0, env(voice(sweep(120, 95, .22), .22, "oe", .25, .6), .02, .05)), (.3, env(voice(sweep(130, 85, .35), .35, "a", .3, .6), .02, .1))))

# ---------- Comedy ----------
add("Comedy", "Ba dum tss", mix((0, dec(osc(160 + 60 * np.exp(-T(.3) * 30)), .09) + snare(.3) * .3), (.17, dec(osc(110 + 50 * np.exp(-T(.3) * 30)), .1) + snare(.3) * .3), (.5, kick()), (.5, dec(hp(noise(1.6), 5000), .4), .8)))
add("Comedy", "Furz lang", env(drive(voice(np.interp(T(1.3), [0, .3, .8, 1.3], [95, 70, 88, 48]) * (1 + .15 * lp(noise(1.3), 25) * 8), 1.3, "o", .3, .3), 5), .01, .15))
add("Comedy", "Furz kurz", env(drive(voice(sweep(150, 80, .3), .3, "oe", .4, .4), 5), .005, .06))
add("Comedy", "Furz mit Hall", env(verb(env(drive(voice(sweep(110, 60, .7), .7, "o", .35, .3), 5), .01, .1), 3, .9), .001, .4))
add("Comedy", "Rülpser", env(drive(voice(sweep(85, 60, .9) * (1 + .1 * osc(23, .9)), .9, "a", .3, .3, "o"), 3), .03, .15))
add("Comedy", "Boing", env(osc(180 + 120 * np.exp(-T(1) * 2) * np.sin(PI2 * 14 * T(1)) + 60 * T(1), kind="tri") * np.exp(-T(1) * 3.5), .002, .1))
add("Comedy", "Quietsche-Ente", mix((0, env(voice(np.concatenate([sweep(700, 1150, .07), sweep(1150, 800, .12)]), .2, "i", .03, .2), .01, .04)), (.24, env(voice(np.concatenate([sweep(750, 1250, .06), sweep(1250, 700, .14)]), .2, "i", .03, .2), .01, .04))))
add("Comedy", "Clownshupe", mix(*[(s, env(drive(bp(osc(sweep(330, 290, .22), kind="saw"), 300, 2200), 3), .01, .05)) for s in (0, .3)]))
add("Comedy", "Ausrutscher", mix((0, env(osc(sweep(500, 2200, .45)), .02, .03), .7), (.5, kick(.3, 220, 60)), (.5, dec(lp(noise(.4), 900), .06), 2)))
add("Comedy", "Schleichen", seq(["C3", None, "E3", None, "G3", None, "Bb3", None, "A3", None, "F#3", None, "G3"], .16, lambda f, d: pluck(f, .4)))
add("Comedy", "Plopp", dec(osc(sweep(320, 1100, .09)), .035))
add("Comedy", "Slide-Flöte hoch", env(osc(sweep(450, 1900, .8) * (1 + .01 * osc(7, .8))) + .04 * bp(noise(.8), 1000, 5000), .03, .05))
add("Comedy", "Slide-Flöte runter", env(osc(sweep(1900, 380, .9) * (1 + .01 * osc(7, .9))) + .04 * bp(noise(.9), 1000, 5000), .03, .08))
add("Comedy", "Backpfeife", verb(dec(bp(noise(.25), 700, 6000), .025) * 2 + dec(osc(210, .25), .02), .5, .15))
add("Comedy", "Chipmunk-Gelächter", mix(*[(i * .13, env(voice(sweep(620 - i * 18, 480 - i * 15, .09), .09, "e", .05, .2), .01, .03)) for i in range(11)]))
add("Comedy", "Wirbel mit Becken", mix(*[(i * .045 + rng.uniform(0, .006), snare(.12), .3 + .5 * i / 40) for i in range(40)], (1.9, dec(hp(noise(1.6), 4500), .4)), (1.9, kick())))

# ---------- Alarm ----------
def horn(d): return env(drive(sum(osc(f * (1 - .04 * np.exp(-T(d) * 25)), kind="saw") for f in (466, 470, 588, 699)), 1.6), .008, .06)
add("Alarm", "Airhorn", verb(mix((0, horn(.16)), (.2, horn(.16)), (.4, horn(.16)), (.6, horn(1.1))), .6, .15))
add("Alarm", "Airhorn kurz", verb(horn(.6), .5, .15))
add("Alarm", "Martinshorn", env(sum(mix(*[(i * .5, env(brass(f * (440 if i % 2 == 0 else 587), .5, 0), .01, .02)) for i in range(6)]) for f in (1, 1.005)), .01, .05))
add("Alarm", "US-Sirene", env(bp(osc(900 + 500 * np.sin(PI2 * .5 * T(4) - 1.57), kind="saw"), 500, 4500), .05, .3))
add("Alarm", "Sirene schnell", env(bp(osc(1000 + 450 * osc(3.2, 2.5, "saw"), kind="saw"), 500, 4500), .02, .1))
add("Alarm", "Luftalarm", verb(env(drive(osc(np.interp(T(6), [0, 2, 4, 6], [120, 460, 460, 150]), kind="saw") + .7 * osc(np.interp(T(6), [0, 2, 4, 6], [144, 552, 552, 180]), kind="saw"), 1.2), .2, .6), 2, .4))
add("Alarm", "Wecker", mix(*[(k * .5 + i * .1, chip(2050, .06)) for k in range(4) for i in range(4)]))
add("Alarm", "Klingelwecker", env(mix(*[(i * .033, bell(2100 if i % 2 else 2350, .15, .08)) for i in range(55)]), .01, .1))
add("Alarm", "Roter Alarm", mix(*[(i * .8, env(osc(sweep(420, 880, .6), kind="saw"), .02, .05)) for i in range(4)]))
add("Alarm", "Countdown", mix(*[(i, chip(880, .12)) for i in range(3)], (3, chip(1760, .6))))
add("Alarm", "Lkw rückwärts", mix(*[(i * .9, env(osc(1150, .45) + .2 * osc(3450, .45), .005, .02)) for i in range(4)]))
add("Alarm", "Schulklingel", env(mix(*[(i * .04, bell(1480, .2, .12)) for i in range(50)]), .01, .15))
add("Alarm", "Nebelhorn", verb(env(drive(osc(87, 2.4, "saw") + osc(110.5, 2.4, "saw") * .7, 1.5), .15, .4), 2.5, .5, 2500))
add("Alarm", "Zugpfeife", verb(mix(*[(s, env(sum(osc(f, d) + .3 * osc(2 * f, d) for f in (311, 370, 415, 494)) + bp(noise(d), 800, 4000) * .5, .06, .15)) for s, d in ((0, .7), (.9, 1.4))]), 1.5, .3))

# ---------- Game ----------
add("Game", "Münze", mix((0, chip(988, .08)), (.08, dec(chip(1319, .5), .2))))
add("Game", "Level geschafft", seq(["G4", "C5", "E5", "G5", ("E5", 1), ("G5", 4)], .12, chip))
add("Game", "Game over", seq([("C5", 2), ("G4", 2), ("E4", 2), ("A4", 1), ("B4", 1), ("A4", 1), ("G#4", 3), ("E4", 4)], .13, chip))
add("Game", "Sprung", env(osc(sweep(280, 900, .22), kind="sq") * .5, .003, .05))
add("Game", "Power-up", seq([hz("C4") * 2 ** (i / 12 * 2 + (i % 3) / 4) for i in range(15)], .05, chip))
add("Game", "Treffer", dec(np.repeat(noise(.3)[::12], 12)[:int(SR * .3)] + osc(sweep(400, 60, .3), kind="sq"), .07))
add("Game", "Pixel-Explosion", dec(np.repeat(noise(1)[::20], 20)[:SR], .25))
add("Game", "Laser", dec(osc(sweep(2600, 180, .35), kind="sq"), .13))
add("Game", "Laser-Salve", mix(*[(i * .11, dec(osc(sweep(2200, 250, .12), kind="saw"), .05)) for i in range(7)]))
add("Game", "Leben verloren", seq([hz("A4") / 2 ** (i / 7) for i in range(9)], .07, chip))
add("Game", "Heilung", verb(mix(*[(i * .07, bell(hz(n), .8, .3)) for i, n in enumerate(["C5", "E5", "G5", "B5", "E6", "G6"])]), 1.2, .4))
add("Game", "Erfolg freigeschaltet", verb(mix((0, piano(hz("D5"), .5)), (.13, piano(hz("A5"), .5)), (.26, piano(hz("D6"), 1.2)), (.26, bell(hz("F#6"), 1.2, .4), .4)), 1, .25))
add("Game", "Doppelkill", mix((0, kick(.4, 300, 55)), (.18, kick(.6, 300, 45)), (.18, brass(hz("D4"), .9), .3), (.18, brass(hz("A4"), .9), .3)))
add("Game", "Schatztruhe", verb(seq([("G4", 1), ("A4", 1), ("B4", 1), ("D5", 1), ("G5", 5)], .16, lambda f, d: brass(f, d) + bell(f * 2, d, .3) * .5), 1, .3))
add("Game", "Nachladen", mix((0, dec(bp(noise(.08), 1500, 7000), .01)), (.28, dec(bp(noise(.1), 900, 5000), .014), 1.3), (.28, bell(2600, .15, .03), .15), (.55, dec(bp(noise(.08), 2000, 9000), .008)), (.63, dec(bp(noise(.12), 1000, 5000), .018), 1.5)))
add("Game", "Menü-Klick", dec(osc(1400, .06), .012) + dec(osc(2800, .06), .006) * .4)

# ---------- Sci-Fi ----------
add("Sci-Fi", "Teleport", verb(env(osc(sweep(200, 3500, 1.1) * (1 + .15 * osc(28, 1.1))) + bp(noise(1.1), 2000, 9000) * np.linspace(0, .5, int(SR * 1.1)), .05, .05), 1.2, .5))
add("Sci-Fi", "Ufo", env(osc(620 + 260 * osc(6, 3)) * (.7 + .3 * osc(1.3, 3)), .3, .5))
add("Sci-Fi", "Kraftfeld", env(drive(osc(60, 2, "saw") * (.6 + .4 * osc(8, 2)) + osc(120.7, 2, "saw") * .5, 1.5) + bp(noise(2), 3000, 5000) * .1, .1, .4))
add("Sci-Fi", "Roboter plappert", mix(*[(i * .085, env(osc(rng.choice([420, 560, 740, 990, 1320, 1760]), .075, "sq") * osc(90, .075), .004, .01)) for i in range(16)]))
add("Sci-Fi", "Computer rechnet", mix(*[(i * .06, env(osc(rng.uniform(700, 2800), .045), .003, .008)) for i in range(28)]))
add("Sci-Fi", "Warp-Sprung", mix((0, env(osc(sweep(50, 1400, 1.6), kind="saw") * np.linspace(.1, 1, int(SR * 1.6)), .1, .01), .6), (1.6, explosion(2, 60))))
add("Sci-Fi", "Triebwerk", env(lp(noise(3), 500) * 3 + osc(55, 3, "saw") * .3, .6, .9))
add("Sci-Fi", "Zugriff verweigert", mix((0, env(osc(220, .18, "sq"), .003, .02)), (.23, env(osc(165, .4, "sq"), .003, .03))))
add("Sci-Fi", "Schiebetür", mix((0, env(bp(noise(.45), 1500, 8000) * np.linspace(1, .3, int(SR * .45)), .02, .15)), (.02, env(osc(sweep(300, 900, .4)), .03, .1), .3), (.42, dec(lp(noise(.15), 700), .03), 2)))
add("Sci-Fi", "Energie leer", env(osc(sweep(900, 35, 1.8), kind="saw") * np.linspace(1, .5, int(SR * 1.8)), .01, .3))

# ---------- Labor ----------
add("Labor", "Blubbern", mix(*[(rng.uniform(0, 2.6), bubble(rng.uniform(250, 900)), rng.uniform(.4, 1)) for _ in range(45)]))
add("Labor", "Reagenzglas", mix((0, bell(3100, 1, .3)), (.16, bell(3500, 1, .3), .6)))
add("Labor", "Glas zerbricht", mix((0, dec(hp(noise(.4), 2500), .05)), *[(rng.exponential(.18), bell(rng.uniform(2500, 7500), .4, .06), rng.uniform(.1, .45)) for _ in range(38)]))
add("Labor", "Zischen", env(hp(noise(1.6), 3500) * np.exp(-T(1.6) * 1.6), .02, .3))
add("Labor", "Explosion", verb(explosion(), 2, .3))
add("Labor", "Verpuffung", env(lp(noise(.8), 900) * 3 * np.exp(-((T(.8) - .12) / .13) ** 2) + dec(osc(70, .8), .15), .02, .2))
add("Labor", "Stromschlag", env(drive(hp(noise(1) * (rng.random(SR // 200).repeat(200)[:SR] > .45), 1200) + osc(100, 1, "saw") * .6, 2), .002, .1))
add("Labor", "Geigerzähler", mix(*[(s, dec(bp(noise(.02), 1500, 7000), .002)) for s in np.sort(3 * rng.random(70) ** .5)]))
add("Labor", "Zentrifuge", env(osc(np.interp(T(3), [0, 1.5, 3], [60, 780, 70]), kind="tri") + bp(noise(3), 500, 1500) * .25, .1, .3))
add("Labor", "Tropfen", verb(mix(*[(s, dec(osc(sweep(900, 1900, .06)), .018)) for s in (0, .7, 1.25)]), 1.8, .5))
add("Labor", "Streichholz", mix((0, env(hp(noise(.18), 2000), .01, .03), .6), (.18, env(bp(noise(1.1), 800, 7000) * np.exp(-T(1.1) * 3), .02, .3))))

# ---------- Natur ----------
add("Natur", "Donner", env(lp(noise(4.5), 180) * 5 * np.exp(-T(4.5) * .9) * (1 + .8 * lp(noise(4.5), 5) * 30) + dec(lp(noise(4.5), 2500), .12) * 2, .005, 1))
add("Natur", "Regen", env(hp(noise(4), 1200) * .35 + mix((0, np.zeros(4 * SR)), *[(rng.uniform(0, 3.9), dec(bp(noise(.02), 2000, 9000), .003)) for _ in range(400)]), .5, .8))
add("Natur", "Wind", env(sum(bp(noise(4), f, f * 1.6, 2) * (.6 + .4 * np.sin(PI2 * r * T(4) + r * 9)) for f, r in ((300, .3), (550, .45), (900, .23))), .8, 1))
add("Natur", "Hund", mix(*[(s, env(drive(voice(np.concatenate([sweep(280, 520, .05), sweep(520, 230, .12)]), .17, "a", .15, .4), 3), .005, .04)) for s in (0, .33)]))
add("Natur", "Katze", env(voice(np.interp(T(.9), [0, .25, .9], [520, 780, 430]), .9, "i", .01, .1, "a"), .08, .2))
add("Natur", "Kuh", env(voice(np.interp(T(1.7), [0, .3, 1.2, 1.7], [120, 165, 155, 105]), 1.7, "u", .04, .15, "a"), .15, .3))
add("Natur", "Schaf", env(voice(330 + 25 * osc(8, 1.1), 1.1, "e", .04, .15) * (.6 + .4 * osc(8, 1.1)), .05, .2))
add("Natur", "Hahn", mix((0, env(voice(sweep(520, 700, .16), .16, "u", .05), .02, .04)), (.2, env(voice(sweep(700, 760, .14), .14, "i", .05), .02, .04)), (.38, env(voice(sweep(760, 1050, .25), .25, "i", .05), .02, .04)), (.66, env(voice(sweep(1050, 560, .8), .8, "u", .06), .02, .25))))
add("Natur", "Frosch", mix(*[(s, env(voice(130 * np.ones(int(SR * .28)), .28, "o", .05, .1) * (osc(33, .28, "sq") > 0), .02, .05)) for s in (0, .45)]))
add("Natur", "Vogel", mix(*[(i * .17, env(osc(sweep(3000 + 300 * (i % 3), 4600, .1) + 350 * osc(45, .1)), .01, .03)) for i in range(9)]))
add("Natur", "Biene", env(bp(osc(215 + 18 * lp(noise(2.4), 6) * 25, kind="saw"), 200, 3500), .4, .6))
add("Natur", "Eule", verb(mix((0, env(osc(390, .3), .05, .1)), (.55, env(osc(400, .18), .04, .06)), (.8, env(osc(sweep(410, 360, .7)), .06, .3))), 1.6, .35))

# ---------- Horror ----------
add("Horror", "Schockmoment", verb(mix((0, sum(env(osc(f * (1 + .01 * osc(9, 1.6)), kind="saw"), .002, .5) for f in (311, 330, 466, 494, 988, 1047))), (0, kick(.6, 200, 40), 4)), 1.5, .4))
add("Horror", "Herzschlag", mix(*[(k * .9 + o, dec(osc(48 + 40 * np.exp(-T(.3) * 30)), .08), g) for k in range(4) for o, g in ((0, 1), (.24, .7))]))
add("Horror", "Knarrende Tür", env(bp(np.interp(np.cumsum(np.interp(T(2), [0, .7, 1.3, 2], [35, 95, 60, 130])) / SR % 1, [0, .06, .12, 1], [0, 1, 0, 0]) * noise(2) + .6 * (np.cumsum(np.interp(T(2), [0, .7, 1.3, 2], [35, 95, 60, 130])) / SR % 1 < .05), 500, 3200), .1, .2))
add("Horror", "Geist", verb(env(osc(np.interp(T(2.8), [0, 1.2, 2.8], [320, 760, 280]) * (1 + .03 * osc(5.5, 2.8))), .5, .8), 2.5, .8))
add("Horror", "Monster", verb(env(drive(voice(np.interp(T(1.8), [0, .4, 1.8], [55, 75, 42]), 1.8, "a", .4, .8, "o"), 6), .08, .4), 1.5, .3, 3000))
add("Horror", "Dunkler Drone", env(sum(osc(f, 4.5, "saw") for f in (41, 41.4, 61.8, 87.3)) * (.7 + .3 * osc(.4, 4.5)), 1, 1.5))
add("Horror", "Messer", verb(env(sum(osc(f * np.linspace(1, 1.05, int(SR * .7))) for f in (3100, 4170, 5230, 6890)) * np.exp(-T(.7) * 5) + hp(noise(.7), 5000) * np.exp(-T(.7) * 9), .03, .2), .8, .25))
add("Horror", "Spieluhr", verb(seq(["E6", "C6", "A5", "C6", "E6", "A6", ("G#6", 3)], .27, lambda f, d: bell(f, 1.2, .35)), 1.5, .4))
add("Horror", "Glockenschlag", verb(mix(*[(k * 1.9, bell(130, 3, 1.4, (1, 2, 2.4, 3, 4.1, 5.3, 6.6))) for k in range(2)]), 2, .3))
add("Horror", "Böses Lachen", verb(mix(*[(i * .24, env(voice(sweep(150 - i * 7, 95 - i * 4, .18), .18, "a", .08, .3), .02, .05)) for i in range(8)]), 2, .5))

# ---------- Musik ----------
add("Musik", "Trommelwirbel", env(mix(*[(i * .045 + rng.uniform(0, .006), snare(.12), .3 + .6 * i / 60) for i in range(60)]), .1, .05))
add("Musik", "Tusch", verb(mix(*[(s, sum(brass(hz(n), d) for n in ("Bb3", "D4", "F4", "Bb4"))) for s, d in ((0, .13), (.18, .13), (.36, 1.2))], (.36, dec(hp(noise(1.5), 4500), .35), 2)), 1, .25))
add("Musik", "Fanfare", verb(seq([("C4", 1), ("C4", 1), ("C4", 1), ("G4", 3), ("E4", 2), ("G4", 1), ("C5", 5)], .14, lambda f, d: brass(f, d) + brass(f * 1.5, d) * .4), 1.2, .3))
add("Musik", "Becken", dec(hp(noise(2.2), 4000), .5) + dec(osc(380, 2.2), .1) * .2)
add("Musik", "Gong", env(sum(dec(osc(f * (1 + .004 * osc(3, 4))), 1.5 - i * .15) / (1 + i * .3) for i, f in enumerate((82, 121, 173, 236, 311, 402, 530))), .03, .6))
add("Musik", "Harfe", verb(mix(*[(i * .055, pluck(hz(n), 1.2)) for i, n in enumerate(["C4", "D4", "E4", "G4", "A4", "C5", "D5", "E5", "G5", "A5", "C6"])]), 1.5, .3))
add("Musik", "Dramatischer Dreiklang", verb(mix(*[(s, sum(brass(hz(n), d) for n in c) + piano(hz(c[0]) / 2, d) * 3) for s, d, c in ((0, .5, ("C3", "Eb3", "C4")), (.6, .5, ("B2", "D3", "B3")), (1.2, 1.9, ("Ab2", "C3", "F#3", "C4")))]), 1.6, .4))
def beat():
    return mix(*[(i * .34, kick()) for i in (0, 2.5, 4, 6.5)], *[(i * .34, snare(), .8) for i in (2, 6)], *[(i * .17, hat(), .4) for i in range(16)], *[(i * .34, env(osc(hz(n), .3) + .3 * osc(hz(n), .3, "saw"), .01, .05), .6) for i, n in ((0, "C2"), (2.5, "C2"), (4, "Eb2"), (6.5, "F2"))])
add("Musik", "Lo-Fi-Beat", lp(mix((0, beat()), (0, sum(piano(hz(n), 1.3) for n in ("C4", "Eb4", "G4", "Bb4")), .35), (1.36, sum(piano(hz(n), 1.3) for n in ("Ab3", "C4", "Eb4", "G4")), .35)), 5000))
add("Musik", "Techno-Loop", mix(*[(i * .46, kick(.35, 220, 48)) for i in range(4)], *[(i * .46 + .23, hat(.1), .7) for i in range(4)], *[(i * .115, env(lp(osc(hz("F1") * (2 if i % 4 == 3 else 1), .1, "saw"), 700), .003, .02), .6) for i in range(16) if i % 4]))
add("Musik", "Bass-Drop", mix((0, env(osc(sweep(200, 1500, 1.2), kind="saw") * np.linspace(.1, .6, int(SR * 1.2)), .05, .01), .6), (1.35, env(drive(osc(sweep(110, 32, 2)) * 2 + osc(55, 2, "saw") * (.5 + .5 * osc(6, 2)) * .8, 2), .003, .4))))
add("Musik", "Gitarre", mix(*[(i * .03, pluck(hz(n), 2.4)) for i, n in enumerate(["E2", "B2", "E3", "G#3", "B3", "E4"])]))
add("Musik", "Orgel", verb(env(sum(osc(hz(n) * k, 2) / (1 + j) for n in ("D3", "F3", "A3", "D4") for j, k in enumerate((1, 2, 3, 4, 8))), .02, .2), 2.5, .5))

# ---------- Alltag ----------
add("Alltag", "Türklingel", mix((0, bell(660, 1.2, .5, (1, 2, 3))), (.5, bell(523, 1.6, .6, (1, 2, 3)))))
add("Alltag", "Anklopfen", verb(mix(*[(s, dec(osc(180, .12), .02) + dec(bp(noise(.12), 300, 1800), .012)) for s in (0, .17, .34)]), .5, .25))
add("Alltag", "Telefon", mix(*[(k * 1.1 + i * .05, bell(1250 if i % 2 else 1580, .12, .06)) for k in range(2) for i in range(14)]))
add("Alltag", "Kasse", mix((0, dec(bp(noise(.1), 1500, 7000), .012)), (.09, dec(bp(noise(.15), 800, 5000), .02)), (.18, bell(2350, 1.3, .5)), (.2, bell(3130, 1.2, .4), .6)))
add("Alltag", "Tastatur", mix(*[(s, dec(bp(noise(.04), rng.uniform(1200, 2500), 7000), .005), rng.uniform(.5, 1)) for s in np.cumsum(rng.uniform(.05, .17, 18))]))
add("Alltag", "Kameraauslöser", mix((0, dec(bp(noise(.05), 2000, 9000), .006)), (.09, dec(bp(noise(.07), 1200, 7000), .01))))
add("Alltag", "Reißverschluss", env(bp(noise(.6), 2000, 8000) * (osc(sweep(60, 160, .6), kind="saw") > 0), .02, .05))
add("Alltag", "Autohupe", mix(*[(s, env(drive(osc(415, d, "saw") + osc(523, d, "saw"), 1.5), .01, .03)) for s, d in ((0, .2), (.3, .7))]))
add("Alltag", "Motor startet", mix((0, env(lp(osc(22, .8, "sq") * noise(.8), 1500) * 2 + osc(110, .8, "saw") * .2, .02, .05)), (.75, env(drive(lp(osc(np.interp(T(2), [0, .3, .7, 2], [40, 130, 65, 55]), kind="saw") + .3 * noise(2), 900), 2), .02, .5))))
add("Alltag", "Staubsauger", env(bp(noise(2.5), 300, 5000) * .7 + osc(np.interp(T(2.5), [0, .5, 2.5], [80, 240, 245]), kind="saw") * .4, .2, .4))
add("Alltag", "Sektkorken", mix((0, dec(osc(sweep(380, 900, .08)), .025), 1.4), (.06, env(hp(noise(1.2), 4000) * np.exp(-T(1.2) * 3), .02, .3), .5)))
add("Alltag", "Mikrowelle fertig", mix(*[(i * .7, env(osc(2000, .4), .005, .02)) for i in range(3)]))
add("Alltag", "Benachrichtigung", mix((0, bell(1175, .4, .15, (1, 2))), (.1, bell(1568, .7, .22, (1, 2)))))
add("Alltag", "Zensur-Piep", env(osc(1000, 1), .003, .005))


# ---------- Nachschub 2.0 ----------
def tick(f=2600, d=.05): return dec(bp(noise(d), f * .7, f * 1.6), .004) + dec(osc(f, d), .006) * .4
add("Reaktion", "Tada", verb(mix((0, sum(brass(hz(n), .14) for n in ("G3", "C4", "E4"))), (.17, sum(brass(hz(n), 1.3) for n in ("C4", "E4", "G4", "C5"))), (.17, dec(hp(noise(1.2), 5000), .3), 1.5)), 1, .25))
add("Reaktion", "Engelschor", verb(env(sum(voice(hz(n) * (1 + .004 * osc(5 + i * .3, 3)), 3, "a", .01, .1) for i, n in enumerate(("C4", "E4", "G4", "C5", "E5"))), .7, 1), 3, .8))
add("Reaktion", "Zeit läuft", mix(*[(i * .5, tick(2600 if i % 2 else 2000), 1) for i in range(8)], (4, bell(1500, 1.2, .4), .8)))
add("Reaktion", "Quizfrage", verb(mix(*[(i * .5, piano(hz(n), .6) + pluck(hz(n) / 2, .6)) for i, n in enumerate(("D3", "F3", "A3", "Bb3", "A3", "F3", "D3", "C#3"))]), 1, .2))
add("Reaktion", "Raunen", verb(crowd(2.6, "oe", 45, .8, lambda x: 1 + .12 * np.sin(PI2 * 1.5 * x)), 1.2, .4))
add("Comedy", "Kazoo", env(drive(osc(np.concatenate([np.full(int(SR * d), hz(n)) for n, d in (("G4", .2), ("G4", .2), ("A4", .2), ("G4", .2), ("C5", .4), ("B4", .7))]) * (1 + .012 * osc(6, 1.9)), kind="saw"), 3) * (.7 + .3 * osc(117, 1.9)), .01, .08))
add("Comedy", "Maultrommel", mix(*[(i * .24, env(bp(osc(95, .3, "saw"), 300, 600) + bp(osc(95, .3, "saw") * np.linspace(1, 0, int(SR * .3)), 1200 + 500 * (i % 3), 2600), .002, .1)) for i in range(7)]))
add("Comedy", "Fahrradklingel", mix(*[(o + i * .045, bell(2700, .5, .16), .8) for o in (0, .38) for i in range(4)]))
add("Comedy", "Autounfall", verb(mix((0, env(osc(sweep(1500, 1050, .8), kind="saw") * .3 + bp(noise(.8), 1200, 3000), .02, .02), .5), (.8, explosion(1.2, 55), .9), (.8, dec(bp(noise(1), 1500, 8000), .12), 1.4), *[(.9 + rng.exponential(.2), bell(rng.uniform(1200, 5000), .5, .08), .3) for _ in range(18)]), 1, .2))
add("Comedy", "Gummihuhn", env(voice(np.interp(T(1.5), [0, .1, .5, 1.1, 1.5], [380, 980, 900, 620, 300]) * (1 + .03 * osc(11, 1.5)), 1.5, "a", .08, .25, "i"), .02, .2))
add("Alarm", "Eieruhr", mix(*[(i * .125, tick(3000)) for i in range(8)], (1.05, env(mix(*[(i * .03, bell(3100, .2, .1)) for i in range(38)]), .005, .1))))
add("Alarm", "Feueralarm", mix(*[(i * .6, env(osc(np.interp(T(.5), [0, .5], [980, 760]), kind="sq"), .005, .02)) for i in range(5)]))
add("Game", "Boss erscheint", verb(mix(*[(i * .48, sum(brass(hz(n), .42) for n in c) + kick(.42, 150, 40) * 3) for i, c in enumerate((("C2", "C3", "G3"), ("C2", "C3", "Ab3"), ("C2", "C3", "G3"), ("B1", "B2", "F#3")))], (1.92, env(sum(osc(f, 1.6, "saw") for f in (49, 73.5, 98)), .01, .6), .8)), 1.5, .35))
add("Game", "Respawn", verb(env(osc(sweep(180, 1400, .7), kind="tri") + osc(sweep(270, 2100, .7)) * .5, .05, .1), 1, .5))
add("Game", "Schild voll", verb(mix((0, env(osc(sweep(300, 900, .6), kind="saw") * np.linspace(.2, 1, int(SR * .6)), .05, .02), .5), (.6, bell(1760, 1, .35)), (.6, bell(2217, 1, .35), .7)), 1, .3))
add("Game", "Kopftreffer", mix((0, dec(osc(1900, .5) + osc(2870, .5) * .6 + osc(4100, .5) * .3, .09)), (0, dec(hp(noise(.1), 3000), .01), 1.2)))
add("Game", "Serie", seq([hz("C5") * 2 ** (i / 12) for i in (0, 4, 7, 12, 16, 19, 24)], .075, lambda f, d: chip(f, d) + bell(f, .3, .1)[:int(SR * d)] * .5))
add("Labor", "Dampf ablassen", env(hp(noise(2.2), 2500) * np.interp(T(2.2), [0, .05, 1.4, 2.2], [0, 1, .8, 0]) + bp(noise(2.2), 600, 1400) * .4, .01, .2))
add("Labor", "Metallschlag", verb(bell(310, 1.8, .5, (1, 1.58, 2.24, 2.92, 3.7, 5.1)) + dec(bp(noise(1.8), 1000, 6000), .012) * 2, 1.5, .3))
add("Natur", "Meer", env(mix(*[(i * 1.9, lp(noise(3), 2600) * np.sin(np.pi * np.linspace(0, 1, 3 * SR)) ** 2 * 1.2) for i in range(2)]) + mix((0, lp(noise(4.9), 400))), .4, .8))
add("Natur", "Kuckuck", verb(mix(*[(k * 1.1, mix((0, env(osc(hz("E5"), .22) + .15 * osc(hz("E6"), .22), .02, .06)), (.32, env(osc(hz("C5"), .34) + .15 * osc(hz("C6"), .34), .02, .12)))) for k in range(2)]), 1.5, .35))
add("Natur", "Specht", verb(mix(*[(i * .055, dec(osc(760, .05), .008) + dec(bp(noise(.05), 900, 3000), .005), 1 - i * .03) for i in range(18)]), 1, .35))
add("Natur", "Elefant", verb(env(drive(voice(np.interp(T(1.5), [0, .25, .9, 1.5], [260, 520, 470, 300]) * (1 + .05 * osc(26, 1.5)), 1.5, "e", .12, .4), 5), .04, .25), 1, .25))
add("Natur", "Schwein", mix(*[(s, env(drive(voice(sweep(140, 95, .24), .24, "oe", .35, .9) * (osc(38, .24, "sq") > -.4), 4), .01, .05)) for s in (0, .33, .62)]))
add("Natur", "Huhn", mix(*[(s, env(voice(sweep(f, f * .8, d), d, "a", .05, .1), .01, .03)) for s, f, d in ((0, 520, .09), (.17, 540, .09), (.34, 530, .09), (.52, 720, .32))]))
add("Horror", "Schritte", verb(mix(*[(i * .62, dec(osc(75 + 40 * np.exp(-T(.2) * 40)), .04) + dec(bp(noise(.2), 200, 1500), .02) * .8) for i in range(6)]), 2, .5))
add("Horror", "Spannung steigt", env(sum(osc(sweep(f, f * 1.9, 4) * (1 + .01 * osc(7 + i, 4)), kind="saw") for i, f in enumerate((110, 116.5, 165, 220))) * np.linspace(.1, 1, 4 * SR), .5, .03))
add("Horror", "Flüsternde Stimmen", verb(mix((0, np.zeros(3 * SR)), *[(rng.uniform(0, 2.4), env(sum(bp(noise(.3), F, F * 1.2) for F in VOW[rng.choice(list(VOW))]), .05, .1), rng.uniform(.4, 1)) for _ in range(26)]), 2.5, .6))
add("Musik", "Trap-Beat", mix((0, np.zeros(int(2.9 * SR))), *[(i * .36, env(drive(osc(48 + 60 * np.exp(-T(.6) * 25)) * np.exp(-T(.6) * 3), 2), .002, .1)) for i in (0, 3, 5)], *[(i * .36, clap1(), 1.4) for i in (2, 6)], *[(i * .09, hat(), .5) for i in range(32) if i % 2 == 0 or i % 16 > 11]))
add("Musik", "8-Bit-Melodie", mix((0, seq(["C5", "E5", "G5", "E5", "A5", "G5", "E5", "C5", "D5", "F5", "A5", "F5", ("G5", 4)], .13, chip)), (0, seq([("C3", 4), ("A2", 4), ("F2", 4), ("G2", 4)], .13, lambda f, d: env(osc(f, d, "tri"), .003, .03)), .9)))
add("Musik", "Jazz-Ende", verb(mix((0, sum(piano(hz(n), .3) for n in ("G3", "B3", "F4"))), (.3, sum(piano(hz(n), .3) for n in ("Ab3", "C4", "Gb4"))), (.6, sum(piano(hz(n), 1.8) for n in ("C3", "E4", "Bb4", "D5"))), (.6, dec(hp(noise(1.6), 5500), .35), .8)), 1, .25))
add("Musik", "Countdown-Drop", mix(*[(i * .4, env(osc(880, .1, "sq"), .003, .02), .5) for i in range(4)], (1.6, env(drive(osc(sweep(150, 38, 1.6)) * 2 + osc(76, 1.6, "saw") * (.5 + .5 * osc(5, 1.6)), 2), .002, .3)), (1.6, dec(hp(noise(1), 3000), .2))))
add("Alltag", "Uhr tickt", mix(*[(i * .5, tick(2300 if i % 2 else 1800)) for i in range(8)]))
add("Alltag", "Klospülung", env(lp(noise(4), 1800) * np.interp(T(4), [0, .2, 1.8, 3.2, 4], [0, 1, .9, .35, 0]) + mix((0, np.zeros(4 * SR)), *[(rng.uniform(1.8, 3.7), bubble(rng.uniform(180, 420), .14), .6) for _ in range(22)]), .02, .3))
add("Alltag", "Dose öffnen", mix((0, dec(bp(noise(.06), 1800, 8000), .008), 1.5), (.05, env(hp(noise(.7), 3500) * np.exp(-T(.7) * 6), .005, .2)), (.42, dec(bp(noise(.08), 900, 4000), .012))))
add("Alltag", "Schreibmaschine", mix(*[(t, dec(bp(noise(.05), 1400, 6500), .006) + dec(osc(420, .05), .008) * .4, rng.uniform(.6, 1)) for t in np.cumsum(rng.uniform(.08, .16, 14))], (1.95, bell(2650, .8, .3), .8)))
add("Alltag", "Drucker", mix(*[(i * .34, env(bp(osc(np.interp(T(.28), [0, .28], [210, 320]), kind="sq") + noise(.28) * .6, 400, 3500), .01, .04)) for i in range(7)]))
add("Alltag", "Handy vibriert", mix(*[(i * .75, env(drive(osc(155, .5, "saw") * (.7 + .3 * osc(31, .5)), 2), .01, .03)) for i in range(3)]))


from scipy.signal import lfilter


def lufs(x):
    """Lauteste 400 ms, K-bewertet nach ITU-R BS.1770 (48 kHz)"""
    y = lfilter([1.53512485958697, -2.69169618940638, 1.19839281085285], [1, -1.69065929318241, .73248077421585], x)
    y = lfilter([1, -2, 1], [1, -1.99004745483398, .99007225036621], y)
    w = 19200; c = np.cumsum(np.r_[0, np.r_[y, np.zeros(max(0, w - len(y)))] ** 2]); return -.691 + 10 * np.log10((c[w:] - c[:-w]).max() / w + 1e-12)


def finish(x):
    x = hp(np.nan_to_num(x), 25); x = x / (np.abs(x).max() + 1e-9)
    loud = np.flatnonzero(np.abs(x) > .012); x = x[max(0, loud[0] - 96):min(len(x), loud[-1] + 2400)]   # sofort da, kein Leerlauf
    for _ in range(4):                                                   # Lautheit angleichen, Spitzen weich begrenzen
        x = x * min(10 ** ((-14 - lufs(x)) / 20), 4); x = np.where(np.abs(x) > .7, np.sign(x) * (.7 + .2 * np.tanh((np.abs(x) - .7) / .2)), x)
    n = min(len(x) // 4, int(.012 * SR)); x[-n:] *= np.linspace(1, 0, n) ** 1.5                           # kein Knacken am Ende
    return x


os.makedirs(OUT, exist_ok=True)
man = []
for i, (cat, name, _, x) in enumerate(S, 1):
    x = finish(x); fid = f"s{i:03d}"
    subprocess.run(["ffmpeg", "-y", "-loglevel", "error", "-f", "f32le", "-ar", str(SR), "-ac", "1", "-i", "-", "-c:a", "libopus", "-b:a", "96k", f"{OUT}/{fid}.ogg"], input=x.astype("<f4").tobytes(), check=True)
    man.append(dict(id=fid, name=name, cat=cat, dur=round(len(x) / SR, 2), lufs=round(float(lufs(x)), 1)))
order = {c: i for i, c in enumerate(dict.fromkeys(m["cat"] for m in man))}
man.sort(key=lambda m: order[m["cat"]])
json.dump([{k: v for k, v in m.items() if k != "lufs"} for m in man], open(f"{OUT}/index.json", "w"), ensure_ascii=False, indent=0)
L = [m["lufs"] for m in man]
print(len(man), "Sounds, Lautheit", min(L), "bis", max(L), "| doppelt:", len(man) - len({m["name"] for m in man}))
