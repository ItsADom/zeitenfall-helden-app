"""Build the perk presentation pages from ../perk-content.md.

    python docs/concepts/perk-page/build.py        # player page (no 34+/60 content)
    python docs/concepts/perk-page/build.py --gm   # GM page with the hidden tiers

Output goes to docs/concepts/perk-page/out/ (git-ignored); pdf.py prints both
pages to PDF. The pages are
published by hand as claude.ai artifacts; rebuild them after content changes.
Design notes ("> ..."), automation codes and deity tags are left out, and the
player page never contains 34+/60 text at all (not merely hidden).
"""
import html
import math
import re
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
GM = '--gm' in sys.argv[1:]
src = HERE.parent / 'perk-content.md'
out = HERE / 'out' / ('perk-baeume-sl.html' if GM else 'perk-baeume.html')
md = src.read_text(encoding='utf-8')
md = md[:md.index('## Automation levels')]

GODS = {'Rondra', 'Praios', 'Hesinde', 'Tsa', 'Firun', 'Ifirn', 'Travia', 'Rahja', 'Phex', 'Efferd',
        'Peraine', 'Boron', 'Ingerimm'}
TYPE = {'anzeige': 'Passiv', 'berechnet': 'Wert', 'aktiv': 'Aktiv'}

TREES = [
    ('MU', 'Mut', '#c62828', '#ff8a80',
     'Wer standhält und andere standhalten lässt. Mut beherrscht Furcht und Schmerz, führt Verbündete und tritt Gegnern offen entgegen.'),
    ('KL', 'Klugheit', '#3949ab', '#9fa8ff',
     'Wer weiß, plant und einen Weg findet. Klugheit wirkt vor allem außerhalb des Kampfes; im Kampf zählen Analyse und Planung statt härterer Schläge.'),
    ('IN', 'Intuition', '#2e7d32', '#81c784',
     'Wer zuerst bemerkt und dem Bauchgefühl traut. Intuition liest Räume, Gefahren und den eigenen Körper.'),
    ('CH', 'Charisma', '#d84315', '#ffab91',
     'Um wen sich die Leute sammeln. Charisma wirkt auf Gespräche, Gemeinschaft, Glauben und Ausstrahlung.'),
    ('FF', 'Fingerfertigkeit', '#6a3fb5', '#c3a6ff',
     'Flinke Hände, im Kampf wie in fremden Taschen. Fingerfertigkeit steht für Gaukelei, Koordination und den Stich in den Rücken.'),
    ('GE', 'Gewandtheit', '#0277bd', '#81d4fa',
     'Nie dort, wo der Schlag landet. Gewandtheit bringt Ausweichen, Beweglichkeit, Heimlichkeit und Geschwindigkeit.'),
    ('KO', 'Konstitution', '#6d4c41', '#d7b7a8',
     'Wer am Ende noch steht. Konstitution steht für Ausdauer in jedem Sinne, Lebenskraft, Gesundheit und Sturheit.'),
    ('KK', 'Körperkraft', '#455a64', '#b0bec5',
     'Rohe Kraft, die bricht, was im Weg steht. Körperkraft bringt Wucht, Hebekraft und Durchschlagskraft.'),
]
BRIDGE_TEXT = {
    'Dominanz': 'Der Wille, dem andere sich beugen. Mut liefert den Willen, Charisma die Präsenz.',
    'Magie': 'Magie, die verstanden und nicht nur gewirkt wird. Intuition gibt das Gespür, Klugheit die Struktur.',
    'Handwerk': 'Die Hand, die umsetzt, was der Kopf ausgearbeitet hat.',
    'Fernkampf': 'Intuition sieht den Schuss, Fingerfertigkeit setzt ihn.',
    'Nahkampf': 'Gewandtheit führt die Klinge, Körperkraft treibt sie. Hier liegen die Perks, die nur im Nahkampf wirken.',
}


def inline(t):
    t = html.escape(t, quote=False)
    t = re.sub(r'\*\*(.+?)\*\*', r'<b>\1</b>', t)
    t = re.sub(r'\*(.+?)\*', r'<i>\1</i>', t)
    t = re.sub(r'`(.+?)`', r'\1', t)
    return t


def parse_perks(text):
    perks = []
    cur = None
    quote = False
    for line in text.split('\n'):
        m = re.match(r'^\*\*(.+?)\*\* · (.*)$', line)
        if m:
            cur = {'name': m.group(1), 'head': m.group(2), 'body': []}
            perks.append(cur)
            quote = False
            continue
        if cur is None:
            continue
        if line.startswith('>'):
            quote = True
            continue
        if quote and line.strip():
            continue
        quote = False
        cur['body'].append(line)
    return [render_perk(p) for p in perks]


def render_perk(p):
    parts = [x.strip() for x in p['head'].split(' · ')]
    themes, typ, limits, stages = [], '', '', 1
    for x in parts:
        if x.startswith('Auto:'):
            continue
        m = re.match(r'^`(\w+)`(.*)$', x)
        if m:
            typ = TYPE.get(m.group(1), m.group(1))
            limits = m.group(2).strip(' ,')
            continue
        m = re.match(r'^(\d) Stufen?(.*)$', x)
        if m:
            stages = int(m.group(1))
            extra = m.group(2).strip(' ,')
            if extra:
                limits = (limits + ', ' if limits else '') + extra
            continue
        themes += [t.strip() for t in x.split(',') if t.strip() not in GODS]
    body, lst, kind = [], [], None

    def flush():
        nonlocal lst, kind
        if lst:
            tag = 'ol' if kind == 'ol' else 'ul'
            body.append(f'<{tag}>' + ''.join(f'<li>{i}</li>' for i in lst) + f'</{tag}>')
        lst, kind = [], None
    for line in p['body']:
        s = line.strip()
        if not s or s == '---':
            continue
        m = re.match(r'^\d\. (.*)$', s)
        if m:
            if kind != 'ol':
                flush()
            kind = 'ol'
            lst.append(inline(m.group(1)))
            continue
        m = re.match(r'^- (.*)$', s)
        if m:
            if kind != 'ul':
                flush()
            kind = 'ul'
            lst.append(inline(m.group(1)))
            continue
        flush()
        body.append(f'<p>{inline(s)}</p>')
    flush()
    tags = ''.join(f'<span class="tag">{html.escape(t)}</span>' for t in themes)
    pips = '<span class="pips" title="{0} Stufe{1}">{2}</span>'.format(
        stages, 'n' if stages > 1 else '', ''.join('<i></i>' for _ in range(stages)))
    lim = f' <span class="lim">{html.escape(limits)}</span>' if limits else ''
    search = html.escape((p['name'] + ' ' + ' '.join(themes) + ' ' + re.sub('<[^>]+>', ' ', ''.join(body))).lower())
    return (f'<article class="perk" data-s="{search}"><header><h4>{html.escape(p["name"])}</h4>{pips}</header>'
            f'<div class="meta"><span class="typ">{typ}</span>{lim}{tags}</div>{"".join(body)}</article>')


def sections(text, level):
    pat = re.compile(r'^' + '#' * level + r' (.+)$', re.M)
    ms = list(pat.finditer(text))
    return [(m.group(1), text[m.end():(ms[i + 1].start() if i + 1 < len(ms) else len(text))]) for i, m in enumerate(ms)]


top = dict(sections(md, 2))
TIERNAMES = {'20+': 'Regulär', '28+': 'Fortgeschritten', '32+': 'Meisterlich'}
if GM:
    TIERNAMES.update({'34+': 'Heldenhaft', '60': 'Halbgöttlich'})
SECRET = {'34+', '60'}
secret_n = 0

tree_html = []
counts = {}
for code, name, c1, c2, intro in TREES:
    key = next(k for k in top if k.startswith(name))
    blocks = []
    n = 0
    for title, body in sections(top[key], 3):
        tier = title.split()[0]
        if tier not in TIERNAMES:
            continue
        cards = parse_perks(body)
        if tier in SECRET:
            secret_n += len(cards)
        else:
            n += len(cards)
        cls = 'tier secret' if tier in SECRET else 'tier'
        blocks.append(f'<div class="{cls}"><h3><span class="num">{tier}</span> {TIERNAMES[tier]}</h3>'
                      f'<div class="grid">{"".join(cards)}</div></div>')
    counts[code] = n
    if not GM:
        blocks.append('<div class="hidden-tier"><b>34+ Heldenhaft</b> und <b>60 Halbgöttlich</b>: je eine Kraft, '
                      'die erst enthüllt wird, wenn ein Held die Stufe erreicht.</div>')
    tree_html.append(
        f'<section class="band tree" id="{code.lower()}" style="--c:light-dark({c1},{c2})">'
        f'<div class="wrap"><div class="th"><span class="code">{code}</span><div><h2>{name}</h2>'
        f'<p class="intro">{intro}</p></div></div>{"".join(blocks)}</div></section>')

bridge_html = []
for key, body in top.items():
    m = re.match(r'Bridge: (\w+) \((\w+) 20\+ und (\w+) 20\+\)', key)
    if not m:
        continue
    bname, a, b = m.groups()
    ca = next(t for t in TREES if t[0] == a)
    cb = next(t for t in TREES if t[0] == b)
    cards = parse_perks(body)
    bridge_html.append(
        f'<div class="bridge" style="--a:light-dark({ca[2]},{ca[3]});--b:light-dark({cb[2]},{cb[3]})">'
        f'<div class="bh"><h3>{bname}</h3><span class="req"><span class="dot a"></span>{a} 20+ '
        f'<span class="dot b"></span>{b} 20+</span></div><p class="intro">{BRIDGE_TEXT[bname]}</p>'
        f'<div class="grid">{"".join(cards)}</div></div>')

pool_html = []
pool_n = 0
for title, body in sections(top['Neutraler Pool'], 3):
    cards = parse_perks(body)
    pool_n += len(cards)
    pool_html.append(f'<div class="tier"><h3>{html.escape(title)}</h3><div class="grid">{"".join(cards)}</div></div>')

# ring graphic: bridge partners sit next to each other
ORDER = ['MU', 'CH', 'KO', 'GE', 'KK', 'FF', 'IN', 'KL']
col = {t[0]: (t[2], t[3]) for t in TREES}
R, cx, cy = 140, 230, 230
pos, ang = {}, {}
for i, code in enumerate(ORDER):
    a_ = -math.pi / 2 + i * 2 * math.pi / 8
    ang[code] = a_
    pos[code] = (cx + R * math.cos(a_), cy + R * math.sin(a_))
pairs = [('MU', 'CH', 'Dominanz'), ('GE', 'KK', 'Nahkampf'), ('FF', 'IN', 'Fernkampf'), ('IN', 'KL', 'Magie'),
         ('KL', 'FF', 'Handwerk')]
lines = []
for a, b, lbl in pairs:
    (xa, ya), (xb, yb) = pos[a], pos[b]
    ia, ib = ORDER.index(a), ORDER.index(b)
    adjacent = abs(ia - ib) in (1, 7)
    ma = math.atan2((ya + yb) / 2 - cy, (xa + xb) / 2 - cx)
    if adjacent:
        qx, qy = cx + R * 1.32 * math.cos(ma), cy + R * 1.32 * math.sin(ma)
        tx, ty = cx + (R + 62) * math.cos(ma), cy + (R + 62) * math.sin(ma) + 5
    else:
        qx, qy = (xa + xb) / 2, (ya + yb) / 2
        tx, ty = qx - 10 * math.cos(ma), qy - 10 * math.sin(ma) + 5
    lines.append(f'<path d="M{xa:.0f},{ya:.0f} Q{qx:.0f},{qy:.0f} {xb:.0f},{yb:.0f}" class="arc"/>')
    lines.append(f'<text x="{tx:.0f}" y="{ty:.0f}" class="al">{lbl}</text>')
nodes = []
for code in ORDER:
    x, y = pos[code]
    c1, c2 = col[code]
    nodes.append(f'<a href="#{code.lower()}"><circle cx="{x:.0f}" cy="{y:.0f}" r="30" style="fill:light-dark({c1},{c2})"/>'
                 f'<text x="{x:.0f}" y="{y + 6:.0f}" class="nl">{code}</text></a>')
ring = (f'<svg viewBox="0 0 460 460" class="ring" role="img" aria-label="Acht Attributbäume im Kreis, '
        f'Brücken zwischen MU und CH, KL und IN, KL und FF, IN und FF, GE und KK, in der Mitte der neutrale Pool">'
        f'<circle cx="{cx}" cy="{cy}" r="{R}" class="orbit"/>{"".join(lines)}'
        f'<a href="#neutral"><circle cx="{cx}" cy="{cy}" r="46" class="mid"/>'
        f'<text x="{cx}" y="{cy - 2}" class="ml">Neutraler</text><text x="{cx}" y="{cy + 16}" class="ml">Pool</text></a>'
        f'{"".join(nodes)}</svg>')

total = sum(counts.values())
bridge_n = len(re.findall(r'class="perk"', ''.join(bridge_html)))
nav = ''.join(f'<a href="#{t[0].lower()}">{t[1]}</a>' for t in TREES)

tiers = [('20+', 'Regulär', 10, ''), ('28+', 'Fortgeschritten', 5, ''), ('32+', 'Meisterlich', 3, ''),
         ('34+', 'Heldenhaft', 1, 'verborgen'), ('60', 'Halbgöttlich', 1, 'verborgen')]
steps = ''.join(
    f'<div class="step{" hid" if h else ""}" style="--h:{110 + i * 24}px"><span class="sv">{v}</span>'
    f'<span class="sn">{nm}</span><span class="sc">{c} Perk{"s" if c > 1 else ""}{" · " + h if h else ""}</span></div>'
    for i, (v, nm, c, h) in enumerate(tiers))

page = (HERE / 'template.html').read_text(encoding='utf-8')
for k, v in {'RING': ring, 'NAV': nav, 'TREES': ''.join(tree_html), 'BRIDGES': ''.join(bridge_html),
             'POOL': ''.join(pool_html), 'STEPS': steps, 'TOTAL': str(total), 'BRIDGEN': str(bridge_n),
             'POOLN': str(pool_n)}.items():
    page = page.replace('{{' + k + '}}', v)
if GM:
    for a, b in [
        ('<title>Zeitenfall Perk-Bäume</title>', '<title>Zeitenfall Perk-Bäume Spielleitung</title>'),
        ('Entwurf · alle Zahlen sind Platzhalter', 'Spielleitung · enthält die verborgenen Stufen · Entwurf'),
        ('<div><b>' + str(pool_n) + '</b><span>im neutralen Pool</span></div>',
         '<div><b>' + str(pool_n) + '</b><span>im neutralen Pool</span></div><div><b>' + str(secret_n) + '</b><span>verborgene Kräfte</span></div>'),
        ('Die Spielleitung enthüllt sie, wenn ein Held die Stufe erreicht.',
         'Die Spielleitung enthüllt sie, wenn ein Held die Stufe erreicht. Diese Fassung zeigt sie in jedem Baum unter den regulären Stufen, gestreift hinterlegt. Nicht an Spieler weitergeben.'),
        ('Zeitenfall · Perk-Bäume, Entwurf.', 'Zeitenfall · Perk-Bäume, Fassung für die Spielleitung, Entwurf.'),
        ('Erinnert an ein Talent- oder Skilltree-Kompendium', 'Fassung für die Spielleitung mit den verborgenen Stufen. Erinnert an ein Talent- oder Skilltree-Kompendium'),
    ]:
        assert page.count(a) == 1, a
        page = page.replace(a, b)
assert '{{' not in page
out.parent.mkdir(exist_ok=True)
out.write_text(page, encoding='utf-8', newline='\n')
print(counts, total, bridge_n, pool_n, secret_n)
