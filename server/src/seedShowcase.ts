// Showcase seed: one invented group with everything filled in (heroes, a
// companion, a house with pictures, a map, a calendar, wiki pages), for
// screenshots and for trying features on content instead of empty tables.
//
//   npm run seed:showcase -w server   builds server/data/showcase.db from scratch
//   npm run showcase -w server        starts the app on it (port 3055)
//
// It always works on its OWN two files (showcase.db, showcase-assets.db) and
// never on helden.db: the paths are fixed here, not taken from the
// environment. Everything goes through the app's HTTP API, so each value is
// checked exactly as if someone had typed it.
//
// Names and texts are invented. The pictures in data/showcase were generated
// for this group with Z-Image Turbo.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import {
  GOETTERMONATE, makeItem, makeKoerperEintrag, makeUid, makeVorteil, tagNummer, waffenStatsFuerArt,
} from 'shared';
import type { AttrCode, Item, ItemBonus, KoerperEintrag, KoerperForm, Vorteil, WaffenArt, WaffenStatFeld } from 'shared';
import { FLUSS, geglaettet, zeichneKarte } from './showcaseKarte.js';

if (process.env.NODE_ENV === 'production') {
  console.error('✗ Showcase-Seed abgebrochen: NODE_ENV=production.');
  process.exit(1);
}

const daten = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'data');
const bilder = path.join(daten, 'showcase');
const DB = path.join(daten, 'showcase.db');
const ASSETS = path.join(daten, 'showcase-assets.db');
const PORT = '3056'; // not the port of `npm run showcase`, so a running one is noticed below
const BASIS = `http://127.0.0.1:${PORT}/api`;
const PASSWORT = 'showcase';

for (const datei of [DB, ASSETS]) {
  for (const endung of ['', '-wal', '-shm']) {
    try {
      fs.rmSync(datei + endung, { force: true });
    } catch {
      console.error('✗ Die Showcase-Datenbank ist noch geöffnet. Erst „npm run showcase" beenden, dann erneut starten.');
      process.exit(1);
    }
  }
}
// Before the first import of db.js, which opens its file on load.
Object.assign(process.env, {
  HELDEN_DB: DB,
  HELDEN_ASSETS_DB: ASSETS,
  BACKUP_DIR: fs.mkdtempSync(path.join(os.tmpdir(), 'showcase-')),
  PORT,
  HOST: '127.0.0.1',
  GM_PASSWORD: PASSWORT,
  ADMIN_USER: '',
  ADMIN_PASSWORD: '',
  DISCORD_CHANGELOG_WEBHOOK: '',
  HELDEN_DEPLOY_DIR: '',
  SEED_WIKI_DEMO: '',
});
await import('./index.js');
const { db } = await import('./db.js');

// ---------------------------------------------------------------------------
// HTTP helpers

type Json = any; // eslint-disable-line @typescript-eslint/no-explicit-any

class Konto {
  private cookie = '';
  constructor(readonly benutzer: string) {}
  async login(): Promise<this> {
    await this.ruf('POST', '/login', { username: this.benutzer, password: PASSWORT });
    return this;
  }
  async ruf(methode: string, pfad: string, body?: unknown, mime = 'application/json'): Promise<Json> {
    const res = await fetch(BASIS + pfad, {
      method: methode,
      headers: { 'Content-Type': mime, Cookie: this.cookie },
      body: body === undefined ? undefined : Buffer.isBuffer(body) ? new Uint8Array(body) : JSON.stringify(body),
    });
    const text = await res.text();
    if (!res.ok) throw new Error(`${methode} ${pfad}: ${res.status} ${text.slice(0, 300)}`);
    const neu = res.headers.getSetCookie();
    if (neu.length) this.cookie = neu.map((c) => c.split(';')[0]).join('; ');
    return text ? JSON.parse(text) : null;
  }
  get = (p: string) => this.ruf('GET', p);
  post = (p: string, b: unknown) => this.ruf('POST', p, b);
  put = (p: string, b: unknown) => this.ruf('PUT', p, b);
  patch = (p: string, b: unknown) => this.ruf('PATCH', p, b);
  bild = (p: string, b: Buffer, methode = 'PUT', mime = 'image/jpeg') => this.ruf(methode, p, b, mime);
}

async function wartenBisBereit(): Promise<void> {
  for (let i = 0; i < 50; i++) {
    if (await fetch(`${BASIS}/health`).then((r) => r.ok, () => false)) return;
    await new Promise((f) => setTimeout(f, 100));
  }
  throw new Error('Der Server ist nicht gestartet.');
}

const idAus = (tabelle: string, name: string): number => {
  const z = db.prepare(`SELECT id FROM ${tabelle} WHERE name = ?`).get(name) as { id: number } | undefined;
  if (!z) throw new Error(`„${name}" fehlt in ${tabelle}`);
  return z.id;
};
const talent = (name: string) => idAus('talents_catalog', name);
const jpeg = (datei: string) => sharp(path.join(bilder, `${datei}.webp`)).jpeg({ quality: 88 }).toBuffer();
/** A picture that may still be missing: the feature is then simply left out. */
const gibtBild = (datei: string) => fs.existsSync(path.join(bilder, `${datei}.webp`));

async function portraet(k: Konto, charId: number, datei: string): Promise<void> {
  const quelle = path.join(bilder, `${datei}.webp`);
  const quadrat = () => sharp(quelle).extract({ left: 0, top: 40, width: 864, height: 864 });
  await k.bild(`/characters/${charId}/portrait`, await quadrat().resize(512, 512).jpeg({ quality: 88 }).toBuffer());
  await k.bild(`/characters/${charId}/portrait/full`, await quadrat().jpeg({ quality: 88 }).toBuffer());
  await k.bild(`/characters/${charId}/portrait/original`, await jpeg(datei));
}

// ---------------------------------------------------------------------------
// Content builders

const bonus = (kind: ItemBonus['kind'], code: string, wert: number, feld: ItemBonus['feld'] = '', verborgen = false): ItemBonus =>
  ({ uid: makeUid(), kind, code, feld, wert, verborgen });

function waffe(art: WaffenArt, name: string, felder: Partial<Record<WaffenStatFeld, string>>, mehr: Partial<Item> = {}): Item {
  return makeItem({
    name, kategorie: 'Waffe', waffenArt: art, haltbarkeitMax: 20, haltbarkeitAktuell: 18,
    waffenStats: waffenStatsFuerArt(art).map((s) => ({ ...s, wert: felder[s.feld] ?? s.wert })),
    ...mehr,
  });
}
const kleidung = (name: string, zone: string, mehr: Partial<Item> = {}): Item =>
  makeItem({ name, kategorie: 'Ausrüstung', location: 'getragen', zone, ...mehr });
/** A container and what is in it. */
const behaelter = (b: Partial<Item>, inhalt: Partial<Item>[]): Item[] => {
  const kiste = makeItem({ istBehaelter: true, kategorie: 'Ausrüstung', location: 'getragen', ...b });
  return [kiste, ...inhalt.map((i) => makeItem({ location: 'behaelter', containerUid: kiste.uid, ...i }))];
};

interface Zauber {
  name: string; magisch?: boolean; passiv?: boolean; signatur?: boolean; element?: string; kategorien?: string[]; stufe: number;
  komplexitaet?: number; kosten?: string; probe?: string; effekt: string; fortschritt?: number; favorit?: boolean; aus?: string;
}
interface Held {
  spieler: string; name: string; bild: string; theme: string; form: KoerperForm; rasse: string;
  bio: Record<string, string>;
  meta: { stufe: number; ap: number; apGuthaben: number; ruf: number; magierstufe?: number };
  attribute: Record<AttrCode | 'SO', number>;
  asp: number; fehlt: { le: number; aus: number; ase: number };
  talente: Record<string, number | [taw: number, at: number, pa: number, bl: number]>;
  favoriten: string[];
  sprachen: [name: string, taw: number, mutter?: boolean][];
  muenzen: Record<string, number>; bank: Record<string, number>;
  koennen: Zauber[]; vorteile: Partial<Vorteil>[]; koerper: Partial<KoerperEintrag>[]; items: () => Item[];
}

// The amulet of the story: the players have read the first text, see that
// there is a second one, and know nothing about the third.
const AMULETT = () => makeItem({
  name: 'Gesprungenes Silberamulett', kategorie: 'Artefakt', location: 'getragen', zone: 'Hals', gewicht: 0.1,
  notiz: 'Aus dem Grab unter dem Wachturm. Liegt immer etwas zu kalt auf der Haut.',
  haltbarkeitMax: 12, haltbarkeitAktuell: 7,
  bonusse: [bonus('baseValue', 'mr', 2), bonus('attr', 'MU', -1, '', true)],
  texte: [
    { uid: makeUid(), text: 'Die Gravur am Rand ist eine Zählung: sieben Striche, der letzte ist nur halb eingeritzt.', verborgen: false, andeuten: true },
    { uid: makeUid(), text: 'Der Stein glimmt, sobald jemand in Hörweite lügt.', verborgen: true, andeuten: true },
    { uid: makeUid(), text: 'Der Splitter im Stein gehört zur Glocke von Hohenwacht. Wer sie läutet, ruft auch den Träger.', verborgen: true, andeuten: false },
  ],
});

const HELDEN: Held[] = [
  {
    spieler: 'Nele', name: 'Jorunde Fennwald', bild: 'waldlaeuferin', theme: 'wald', form: 'schlank', rasse: 'Menschen',
    bio: {
      alterGeburtstag: '37 Jahre, 12. März', geschlecht: 'weiblich', groesse: '1,74 m', gewicht: '66 kg', augenfarbe: 'graugrün',
      haarfarbe: 'kupferrot', hautfarbe: 'hell, Sommersprossen', familienstand: 'ledig', kultur: 'Nordmark', profession: 'Waldläuferin',
      zweitprofession: 'Kundschafterin', gottheit: 'Firun',
      sidebarNotiz: 'Pfeile nachkaufen!\nDem Fährmann Hanno noch 3 Silbertaler geben.\nGrauohr beim nächsten Vollmond im Auge behalten.',
    },
    meta: { stufe: 6, ap: 2350, apGuthaben: 120, ruf: 4 },
    attribute: { MU: 14, KL: 11, IN: 15, CH: 10, FF: 13, GE: 15, KO: 13, KK: 12, SO: 6 },
    asp: 0, fehlt: { le: 5, aus: 4, ase: 0 },
    talente: {
      Jagdbögen: [58, 58, 0, 0], Dolche: [31, 17, 14, 0], Raufen: [18, 10, 8, 0], Schleichen: 52, 'Sich verstecken': 47, Sinnesschärfe: 61,
      Klettern: 34, Athletik: 38, Körperbeherrschung: 36, Schwimmen: 22, Selbstbeherrschung: 33, Fährtensuchen: 66, Fallenstellen: 29,
      Orientierung: 57, Wettervorhersage: 41, Wildnisleben: 63, Pflanzenkunde: 35, Tierkunde: 49, Abrichten: 44, 'Heilkunde Wunden': 27,
      Lederarbeiten: 21, Bogenbau: 24, Menschenkenntnis: 19, Kochen: 16,
    },
    favoriten: ['Jagdbögen', 'Fährtensuchen', 'Sinnesschärfe', 'Schleichen'],
    sprachen: [['Garethi', 70, true], ['Thorwalsch', 38], ['Isdira', 15]],
    muenzen: { D: 1, S: 14, H: 7, K: 22 }, bank: { D: 6 },
    koennen: [
      { name: 'Meisterschuss', signatur: true, favorit: true, kategorien: ['Fernkampf'], stufe: 3, kosten: '6 AU', probe: 'IN+FF+GE', effekt: 'Ein lang gezielter Schuss, dem auch dichter Nebel nichts ausmacht.', fortschritt: 45 },
      { name: 'Doppelpfeil', kategorien: ['Fernkampf'], stufe: 2, kosten: '8 AU', probe: 'FF+GE+KK', effekt: 'Zwei Pfeile in einem Zug auf dasselbe Ziel.', fortschritt: 70 },
      { name: 'Lautloser Schritt', kategorien: ['Wildnis'], stufe: 2, kosten: '4 AU', probe: 'GE+GE+IN', effekt: 'Laub, Kies und morsches Holz bleiben für einige Augenblicke still.', fortschritt: 20 },
      { name: 'Witterung', passiv: true, kategorien: ['Wildnis'], stufe: 2, effekt: 'Bemerkt Rauch, Blut und nasse Tiere, lange bevor sie zu sehen sind.' },
      { name: 'Wolfsruf', passiv: true, kategorien: ['Wildnis'], stufe: 1, effekt: 'Grauohr hört den Pfiff über mehrere Hügel hinweg.' },
    ],
    vorteile: [
      { art: 'profession', name: 'Waldläuferin', beschreibung: 'Zwölf Jahre Grenzwacht am Rand des Fennwalds.', boni: [bonus('talent', 'Fährtensuchen', 5, 'taw'), bonus('talent', 'Wildnisleben', 5, 'taw')] },
      { art: 'vorteil', name: 'Scharfe Augen', wert: 'II', beschreibung: 'Erkennt auf große Entfernung Einzelheiten.', boni: [bonus('talent', 'Sinnesschärfe', 4, 'taw')] },
      { art: 'vorteil', name: 'Zäher Hund', beschreibung: 'Steckt mehr ein, als man ihr ansieht.', boni: [bonus('resource', 'le', 3)] },
      { art: 'nachteil', name: 'Raumangst', wert: '7', beschreibung: 'Enge Stollen und verschlossene Keller sind ein Graus.' },
      { art: 'titel', name: 'Wegfinderin der Nebelmark', beschreibung: 'Verliehen vom Rat in Birkenfurt für die Rettung der Holzfäller.' },
    ],
    koerper: [
      { art: 'wunde', schwere: 'leicht', zustand: 'frisch', ansicht: 'vorne', teil: 'kopf', u: 0.74, v: 0.55, u2: 0.86, v2: 0.6, titel: 'Kratzer auf der Wange', herkunft: 'Dornenhecke am Schwarzmoor', notiz: 'Noch nicht gereinigt.' },
      { art: 'narbe', ansicht: 'vorne', teil: 'arm-l', u: 0.35, v: 0.45, u2: 0.6, v2: 0.62, titel: 'Bissnarbe', herkunft: 'Grauohr, als er noch keinen Namen hatte' },
      { art: 'tattoo', ansicht: 'hinten', teil: 'torso', u: 0.68, v: 0.2, titel: 'Fichtenzweig', herkunft: 'Aufnahme in die Grenzwacht' },
      { art: 'narbe', ansicht: 'hinten', teil: 'bein-r', u: 0.4, v: 0.35, u2: 0.55, v2: 0.5, titel: 'Bärenfalle', herkunft: 'Winter 1041' },
    ],
    items: () => {
      const pfeile = makeItem({ name: 'Jagdpfeile', kategorie: 'Munition', anzahl: 23, gewicht: 0.05, munitionSchaden: '+1', munitionRd: '+1' });
      const koecher = makeItem({ name: 'Köcher', kategorie: 'Ausrüstung', location: 'getragen', zone: 'Rücken', gewicht: 0.6, istBehaelter: true, containerArt: 'quick', kapazitaet: 40, kapazitaetArt: 'stueck' });
      return [
        waffe('fern', 'Eibenbogen „Flüstern"', { talentId: String(talent('Jagdbögen')), schaden: '1W6+5', entfernung: '10/25/50', atMod: '1', munitionUid: pfeile.uid, besonderes: 'Ein Geschenk der Großmutter' }, { location: 'getragen', zone: 'Hand links', gewicht: 1.1 }),
        waffe('nah', 'Hirschhornmesser', { talentId: String(talent('Dolche')), schaden: '1W6+1', reichweite: 'kurz', material: 'Stahl, Hirschhorn', at: '1' }, { location: 'getragen', zone: 'Gürtel', gewicht: 0.3 }),
        koecher,
        { ...pfeile, location: 'behaelter', containerUid: koecher.uid },
        makeItem({ name: 'Brandpfeile', kategorie: 'Munition', anzahl: 4, gewicht: 0.08, munitionSchaden: '+1W3', location: 'behaelter', containerUid: koecher.uid, notiz: 'Zieht nach links. Näher herangehen.' }),
        kleidung('Grüner Wollumhang', 'Rücken', { gewicht: 1.4, notiz: 'Mit der Blattspange aus Bronze.', bonusse: [bonus('talent', 'Sich verstecken', 3, 'taw')] }),
        kleidung('Lederharnisch', 'Brust', { rs: 3, gewicht: 4.5, haltbarkeitMax: 30, haltbarkeitAktuell: 21 }),
        kleidung('Armschienen', 'Arm links', { rs: 1, gewicht: 0.6, beidseitig: true, haltbarkeitMax: 15, haltbarkeitAktuell: 15 }),
        kleidung('Hohe Lederstiefel', 'Füße', { rs: 1, gewicht: 1.2, haltbarkeitMax: 15, haltbarkeitAktuell: 9 }),
        ...behaelter({ name: 'Rucksack', zone: 'Rücken', gewicht: 1.5, kapazitaet: 25 }, [
          { name: 'Wolldecke', kategorie: 'Reise', gewicht: 1.8 },
          { name: 'Trockenfleisch', kategorie: 'Verpflegung', anzahl: 6, gewicht: 0.2 },
          { name: 'Seil, 10 Schritt', kategorie: 'Reise', gewicht: 1.5 },
          { name: 'Feuerstein und Zunder', kategorie: 'Reise', gewicht: 0.1 },
          { name: 'Schlingen für die Jagd', kategorie: 'Werkzeug', anzahl: 5, gewicht: 0.1 },
          { name: 'Wasserschlauch', kategorie: 'Verpflegung', gewicht: 1, ladungMax: 8, ladungAktuell: 5 },
        ]),
        ...behaelter({ name: 'Gürteltasche', zone: 'Gürtel', gewicht: 0.2, containerArt: 'quick', kapazitaet: 3 }, [
          { name: 'Heiltrank', kategorie: 'Tränke', gewicht: 0.3, ladungMax: 3, ladungAktuell: 2, notiz: 'Schmeckt nach Kiefer.' },
          { name: 'Verband', kategorie: 'Heilung', anzahl: 4, gewicht: 0.05 },
          { name: 'Hundepfeife aus Knochen', kategorie: 'Werkzeug', gewicht: 0.02 },
        ]),
      ];
    },
  },
  {
    spieler: 'Tom', name: 'Borgrim Sohn des Tharn', bild: 'schmied', theme: 'bronze', form: 'stammig', rasse: 'Zwerge',
    bio: {
      alterGeburtstag: '142 Jahre, 3. Mai', geschlecht: 'männlich', groesse: '1,38 m', gewicht: '78 kg', augenfarbe: 'braun', haarfarbe: 'schwarz, ergraut (nur noch der Bart)',
      hautfarbe: 'rußig', familienstand: 'verwitwet', kultur: 'Bergzwerge', profession: 'Waffenschmied', zweitprofession: 'Brauer', gottheit: 'Ingerimm',
      sidebarNotiz: 'Klinge für den Vogt ist halb fertig.\nKohle bestellen, 3 Säcke.',
    },
    meta: { stufe: 6, ap: 2280, apGuthaben: 60, ruf: 5 },
    attribute: { MU: 14, KL: 11, IN: 11, CH: 10, FF: 14, GE: 10, KO: 16, KK: 16, SO: 7 },
    asp: 0, fehlt: { le: 0, aus: 7, ase: 0 },
    talente: {
      'Zweihand-Hämmer': [55, 30, 25, 0], 'Hämmer/Keulen': [42, 22, 20, 0], Schilde: [28, 0, 8, 20], Raufen: [30, 18, 12, 0], Athletik: 26, Selbstbeherrschung: 48, Zechen: 69,
      Einschüchtern: 32, Überreden: 18, Gesteinskunde: 58, Hüttenkunde: 61, Baukunst: 33, Schätzen: 46, Rechnen: 29, 'Sagen/Legenden': 34,
      Grobschmied: 74, Metallguss: 52, Bergbau: 41, Brauer: 47, 'Juwelier/Feinschmied': 28, Feinmechanik: 25, Handel: 22, Maurer: 19,
    },
    favoriten: ['Zweihand-Hämmer', 'Grobschmied', 'Zechen'],
    sprachen: [['Rogolan', 80, true], ['Garethi', 55], ['Angram', 30]],
    muenzen: { D: 4, S: 31, H: 5 }, bank: { D: 38, S: 12 },
    koennen: [
      { name: 'Hammerschlag', signatur: true, favorit: true, kategorien: ['Nahkampf'], stufe: 3, kosten: '8 AU', probe: 'MU+KK+KK', effekt: 'Ein Hieb mit dem ganzen Gewicht, der Schilde aus der Hand reißt.', fortschritt: 35 },
      { name: 'Fester Stand', kategorien: ['Nahkampf'], stufe: 2, kosten: '5 AU', probe: 'MU+KO+KK', effekt: 'Weicht keinen Schritt, auch nicht vor Reitern.', fortschritt: 60 },
      { name: 'Glutgewohnt', passiv: true, kategorien: ['Schmiede'], stufe: 2, effekt: 'Fasst Heißes an, wo andere die Zange suchen.' },
      { name: 'Materialgespür', passiv: true, kategorien: ['Schmiede'], stufe: 3, effekt: 'Hört am Klang, ob ein Stück Metall einen Riss hat.' },
    ],
    vorteile: [
      { art: 'profession', name: 'Waffenschmied', beschreibung: 'Meisterbrief der Schmiedehallen von Tharnheim.', boni: [bonus('talent', 'Grobschmied', 6, 'taw')] },
      { art: 'vorteil', name: 'Eisern', beschreibung: 'Harte Knochen, dicker Schädel.', boni: [bonus('resource', 'le', 4), bonus('baseValue', 'wundschwelle', 1)] },
      { art: 'vorteil', name: 'Dunkelsicht', wert: 'I', beschreibung: 'Ein wenig Glut genügt zum Sehen.' },
      { art: 'nachteil', name: 'Wasserscheu', wert: '6', beschreibung: 'Betritt kein Boot ohne lautes Murren.', boni: [bonus('talent', 'Schwimmen', -5, 'taw')] },
      { art: 'nachteil', name: 'Goldgier', wert: '5', beschreibung: 'Bei Münzen zählt er lieber zweimal.' },
    ],
    koerper: [
      { art: 'brand', ansicht: 'vorne', teil: 'arm-r', u: 0.5, v: 0.7, titel: 'Funkenflug', herkunft: 'Vierzig Jahre am Amboss' },
      { art: 'tattoo', ansicht: 'vorne', teil: 'torso', u: 0.5, v: 0.25, titel: 'Hammer und Amboss', herkunft: 'Sippenzeichen der Tharn' },
      { art: 'narbe', ansicht: 'hinten', teil: 'torso', u: 0.3, v: 0.4, u2: 0.55, v2: 0.6, titel: 'Axthieb', herkunft: 'Verteidigung von Tharnheim' },
      { art: 'wunde', schwere: 'schwer', zustand: 'versorgt', ansicht: 'vorne', teil: 'bein-l', u: 0.5, v: 0.4, titel: 'Bolzentreffer', herkunft: 'Hinterhalt an der Alten Brücke', notiz: 'Verband täglich wechseln.' },
    ],
    items: () => [
      waffe('nah', 'Kriegshammer „Morgengruß"', { talentId: String(talent('Zweihand-Hämmer')), schaden: '2W6+4', reichweite: 'mittel', material: 'Zwergenstahl, Esche', iniBonus: '-1', anforderung: 'KK 15', at: '1', besonderes: 'Selbst geschmiedet' }, { location: 'getragen', zone: 'Rücken', gewicht: 4.2, haltbarkeitMax: 40, haltbarkeitAktuell: 37 }),
      waffe('nah', 'Handbeil', { talentId: String(talent('Hämmer/Keulen')), schaden: '1W6+3', reichweite: 'kurz', material: 'Stahl' }, { location: 'getragen', zone: 'Gürtel', gewicht: 1.2 }),
      kleidung('Kettenhemd', 'Brust', { rs: 5, gewicht: 9, haltbarkeitMax: 45, haltbarkeitAktuell: 38 }),
      kleidung('Schmiedeschürze', 'Gürtel', { rs: 1, gewicht: 2.2, notiz: 'Riecht nach Rauch, wird nie gewaschen.' }),
      kleidung('Eisenhelm', 'Kopf', { rs: 4, gewicht: 1.8, haltbarkeitMax: 25, haltbarkeitAktuell: 16 }),
      kleidung('Dicke Lederhandschuhe', 'Hand links', { rs: 1, gewicht: 0.4, beidseitig: true, bonusse: [bonus('talent', 'Grobschmied', 2, 'taw')] }),
      ...behaelter({ name: 'Werkzeugtasche', zone: 'Gürtel', gewicht: 0.8, containerArt: 'quick', kapazitaet: 6 }, [
        { name: 'Schmiedehammer', kategorie: 'Werkzeug', gewicht: 1.4 },
        { name: 'Zange', kategorie: 'Werkzeug', gewicht: 0.9 },
        { name: 'Wetzstein', kategorie: 'Werkzeug', gewicht: 0.3 },
      ]),
      ...behaelter({ name: 'Tragekorb', zone: 'Rücken', gewicht: 2, kapazitaet: 40 }, [
        { name: 'Eisenbarren', kategorie: 'Rohstoffe', anzahl: 3, gewicht: 2 },
        { name: 'Fässchen Dunkelbier', kategorie: 'Verpflegung', gewicht: 5, ladungMax: 10, ladungAktuell: 4 },
        { name: 'Käselaib', kategorie: 'Verpflegung', gewicht: 1.2 },
      ]),
    ],
  },
  {
    spieler: 'Ravi', name: 'Adalmar von Weidenbruck', bild: 'magier', theme: 'koenigsblau', form: 'schlank', rasse: 'Menschen',
    bio: {
      alterGeburtstag: '71 Jahre, 29. Dezember', geschlecht: 'männlich', groesse: '1,81 m', gewicht: '69 kg', augenfarbe: 'bernsteinfarben', haarfarbe: 'weiß', hautfarbe: 'hell',
      familienstand: 'ledig', kultur: 'Mittelreich', profession: 'Gelehrter Magier', zweitprofession: 'Archivar', gottheit: 'Hesinde',
      sidebarNotiz: 'Übersetzung der Grabinschrift: Zeile 4 fehlt noch.\nBrief an die Akademie abschicken.',
    },
    meta: { stufe: 6, ap: 2710, apGuthaben: 200, ruf: 7, magierstufe: 5 },
    attribute: { MU: 13, KL: 16, IN: 14, CH: 13, FF: 12, GE: 10, KO: 10, KK: 9, SO: 10 },
    asp: 18, fehlt: { le: 2, aus: 9, ase: 11 },
    talente: {
      Stäbe: [27, 11, 16, 0], Selbstbeherrschung: 42, Sinnesschärfe: 31, Etikette: 45, Lehren: 51, Menschenkenntnis: 38, 'Schriftlicher Ausdruck': 57, Überreden: 29,
      Geschichtswissen: 68, 'Götter/Kulte': 47, Kryptographie: 39, Magiekunde: 72, Philosophie: 36, Rechnen: 44, 'Sagen/Legenden': 59, Sprachenkunde: 48, Sternkunde: 53,
      Alchemie: 46, Kartographie: 32, 'Heilkunde Gift': 28, 'Brett-/Kartenspiel': 40, Magiegespür: 35,
    },
    favoriten: ['Magiekunde', 'Geschichtswissen', 'Menschenkenntnis'],
    sprachen: [['Garethi', 85, true], ['Bosparano', 78], ['Isdira', 44], ['Tulamidya', 40], ['Zelemia', 22]],
    muenzen: { D: 3, S: 9, H: 2 }, bank: { D: 21, S: 40 },
    koennen: [
      { name: 'Sternenlanze', magisch: true, signatur: true, favorit: true, element: 'Licht', kategorien: ['Kampf'], stufe: 4, komplexitaet: 3, kosten: '6', probe: 'MU+KL+IN', effekt: 'Ein Strahl kalten Sternenlichts, der auch Geisterhaftes trifft.', fortschritt: 55 },
      { name: 'Schild aus Morgentau', magisch: true, favorit: true, element: 'Wasser', kategorien: ['Schutz'], stufe: 3, komplexitaet: 2, kosten: '5', probe: 'KL+IN+CH', effekt: 'Tausend schwebende Tropfen fangen Pfeile und Funken ab.', fortschritt: 80 },
      { name: 'Nebel rufen', magisch: true, element: 'Luft', kategorien: ['Wetter'], stufe: 3, komplexitaet: 2, kosten: '4 bis X', probe: 'KL+IN+KO', effekt: 'Dichter Nebel auf zwanzig Schritt. Bleibt länger, wenn Wasser in der Nähe ist.', fortschritt: 25 },
      { name: 'Wort der Glut', magisch: true, element: 'Feuer', kategorien: ['Alltag'], stufe: 2, komplexitaet: 1, kosten: '1', probe: 'MU+KL+CH', effekt: 'Entzündet Kerzen, Pfeifen und feuchtes Holz.', fortschritt: 10 },
      { name: 'Flammenkranz', magisch: true, element: 'Feuer', kategorien: ['Kampf', 'Schutz'], stufe: 3, komplexitaet: 3, kosten: '8', probe: 'MU+KL+KO', effekt: 'Ein Ring aus Feuer um den Zaubernden.', fortschritt: 40, aus: 'Wort der Glut' },
      { name: 'Stimme der Steine', magisch: true, element: 'Erde', kategorien: ['Erkenntnis'], stufe: 4, komplexitaet: 4, kosten: '9', probe: 'KL+KL+IN', effekt: 'Mauern geben preis, was zuletzt in ihrer Nähe gesprochen wurde.', fortschritt: 15 },
      { name: 'Heilende Hand', magisch: true, element: 'Leben', kategorien: ['Heilung'], stufe: 2, komplexitaet: 2, kosten: '3 bis X', probe: 'KL+IN+CH', effekt: 'Schließt kleine Wunden und lindert Schmerz.', fortschritt: 65 },
      { name: 'Arkaner Blick', magisch: true, passiv: true, element: 'Licht', kategorien: ['Erkenntnis'], stufe: 2, komplexitaet: 2, effekt: 'Sieht Zauberwerk als feinen Schimmer.' },
      { name: 'Gutes Gedächtnis', passiv: true, kategorien: ['Wissen'], stufe: 3, effekt: 'Ein einmal gelesenes Buch bleibt im Kopf.' },
    ],
    vorteile: [
      { art: 'profession', name: 'Gelehrter Magier', beschreibung: 'Dreißig Jahre Archiv, zehn Jahre Lehre.', boni: [bonus('talent', 'Magiekunde', 5, 'taw')] },
      { art: 'vorteil', name: 'Astrale Reserven', wert: 'III', beschreibung: 'Schöpft aus einem tiefen Brunnen.', boni: [bonus('resource', 'ase', 6)] },
      { art: 'nachteil', name: 'Neugier', wert: '8', beschreibung: 'Ungeöffnete Türen lassen ihm keine Ruhe.' },
      { art: 'nachteil', name: 'Schwache Lunge', beschreibung: 'Treppen und Rauch machen ihm zu schaffen.', boni: [bonus('resource', 'aus', -4)] },
      { art: 'titel', name: 'Magister Emeritus', beschreibung: 'Ehrentitel der Akademie zu Weidenbruck.' },
    ],
    koerper: [
      { art: 'mal', ansicht: 'vorne', teil: 'hand-r', u: 0.5, v: 0.4, titel: 'Siebenstern', herkunft: 'Missglückte Beschwörung im dritten Studienjahr', notiz: 'Leuchtet bei Neumond schwach.' },
      { art: 'mutter', ansicht: 'hinten', teil: 'hals', u: 0.6, v: 0.5, titel: 'Halbmond' },
      { art: 'narbe', ansicht: 'vorne', teil: 'arm-l', u: 0.4, v: 0.3, u2: 0.5, v2: 0.5, titel: 'Säurespritzer', herkunft: 'Alchemielabor' },
    ],
    items: () => [
      waffe('nah', 'Stab aus Mondesche', { talentId: String(talent('Stäbe')), schaden: '1W6+2', reichweite: 'mittel', material: 'Mondesche, Silber', pa: '1' }, { location: 'getragen', zone: 'Hand rechts', gewicht: 1.6, ladungMax: 12, ladungAktuell: 8, ladungPortion: 2, notiz: 'Speichert ein wenig Kraft für schlechte Tage.', bonusse: [bonus('element', 'Licht', 1, 'probe')] }),
      kleidung('Mitternachtsblaue Robe', 'Brust', { rs: 1, gewicht: 1.9, bonusse: [bonus('baseValue', 'mr', 1)] }),
      AMULETT(),
      ...behaelter({ name: 'Umhängetasche', zone: 'Gürtel', gewicht: 0.7, kapazitaet: 12 }, [
        { name: 'Zauberbuch', kategorie: 'Bücher', gewicht: 1.8, notiz: 'Eigene Handschrift, für andere kaum lesbar.' },
        { name: 'Chronik der Nebelmark', kategorie: 'Bücher', gewicht: 1.2 },
        { name: 'Schreibzeug', kategorie: 'Werkzeug', gewicht: 0.3 },
        { name: 'Pergament', kategorie: 'Werkzeug', anzahl: 12, gewicht: 0.02 },
        { name: 'Teedose', kategorie: 'Verpflegung', gewicht: 0.2, ladungMax: 20, ladungAktuell: 13 },
      ]),
      ...behaelter({ name: 'Phiolengürtel', zone: 'Gürtel', gewicht: 0.4, containerArt: 'quick', kapazitaet: 8, kapazitaetArt: 'stueck' }, [
        { name: 'Astraltrank', kategorie: 'Tränke', anzahl: 2, gewicht: 0.2 },
        { name: 'Unbekannte Phiole', kategorie: 'Tränke', gewicht: 0.2, notiz: 'Silbrig, schwappt gegen die Schwerkraft.', texte: [{ uid: makeUid(), text: 'Quecksilber und Mondwasser: macht für eine Stunde schwerelos.', verborgen: true, andeuten: true }] },
        { name: 'Leere Phiole', kategorie: 'Werkzeug', anzahl: 3, gewicht: 0.1 },
      ]),
    ],
  },
  {
    spieler: 'Lena', name: 'Silvio Tarandi', bild: 'streuner', theme: 'amethyst', form: 'schlank', rasse: 'Menschen',
    bio: {
      alterGeburtstag: '28 Jahre, 1. August', geschlecht: 'männlich', groesse: '1,77 m', gewicht: '70 kg', augenfarbe: 'dunkelbraun', haarfarbe: 'schwarz', hautfarbe: 'oliv',
      familienstand: 'kompliziert', kultur: 'Hafenstadt', profession: 'Streuner', zweitprofession: 'Schauspieler', gottheit: 'Phex',
      sidebarNotiz: 'In Möwenhafen nicht den Namen „Conte Baldur" benutzen.\nSpielschulden: 12 Silbertaler bei Rieke.',
    },
    meta: { stufe: 5, ap: 1990, apGuthaben: 45, ruf: -2 },
    attribute: { MU: 13, KL: 12, IN: 14, CH: 16, FF: 15, GE: 15, KO: 11, KK: 10, SO: 5 },
    asp: 0, fehlt: { le: 3, aus: 0, ase: 0 },
    talente: {
      Fechtwaffen: [49, 28, 21, 0], Dolche: [40, 22, 18, 0], Wurfmesser: [44, 44, 0, 0], Akrobatik: 41, Klettern: 39, Schleichen: 55, 'Sich verstecken': 50, Taschendiebstahl: 58,
      Gaukeleien: 33, Tanzen: 37, Betören: 54, Gassenwissen: 60, Schauspielerei: 57, 'Sich Verkleiden': 45, Überreden: 62, Menschenkenntnis: 43, Schätzen: 38,
      Falschspiel: 49, Schlösserknacken: 56, Handel: 27, Rechtskunde: 21, Singen: 30,
    },
    favoriten: ['Fechtwaffen', 'Überreden', 'Schlösserknacken'],
    sprachen: [['Garethi', 75, true], ['Tulamidya', 41], ['Füchsisch', 66]],
    muenzen: { S: 8, H: 15, K: 3 }, bank: {},
    koennen: [
      { name: 'Finte des Fuchses', signatur: true, favorit: true, kategorien: ['Nahkampf'], stufe: 3, kosten: '5 AU', probe: 'IN+CH+GE', effekt: 'Der Blick geht nach links, die Klinge nach rechts.', fortschritt: 50 },
      { name: 'Messerfächer', kategorien: ['Fernkampf'], stufe: 2, kosten: '7 AU', probe: 'MU+FF+GE', effekt: 'Drei Wurfmesser in einer Bewegung.', fortschritt: 30 },
      { name: 'Falsches Lächeln', kategorien: ['Gesellschaft'], stufe: 3, kosten: '2 AU', probe: 'KL+CH+CH', effekt: 'Für einen Augenblick glaubt das Gegenüber fast alles.', fortschritt: 85 },
      { name: 'Katzenfall', passiv: true, kategorien: ['Bewegung'], stufe: 2, effekt: 'Landet aus zwei Stockwerken auf den Füßen.' },
    ],
    vorteile: [
      { art: 'profession', name: 'Streuner', beschreibung: 'Aufgewachsen zwischen Fischmarkt und Theater.', boni: [bonus('talent', 'Gassenwissen', 5, 'taw')] },
      { art: 'vorteil', name: 'Gutaussehend', wert: 'I', beschreibung: 'Türen öffnen sich, bevor er klopft.', boni: [bonus('talent', 'Betören', 3, 'taw')] },
      { art: 'vorteil', name: 'Glückskind', beschreibung: 'Die Münze fällt meistens richtig.' },
      { art: 'nachteil', name: 'Gesucht', wert: 'II', beschreibung: 'Der Vogt von Möwenhafen hätte da noch Fragen.' },
      { art: 'nachteil', name: 'Eitel', wert: '6', beschreibung: 'Ein Fleck auf dem Wams verdirbt den Tag.' },
    ],
    koerper: [
      { art: 'tattoo', ansicht: 'vorne', teil: 'arm-r', u: 0.5, v: 0.3, titel: 'Springender Fuchs', herkunft: 'Eine Wette, verloren' },
      { art: 'narbe', ansicht: 'vorne', teil: 'torso', u: 0.6, v: 0.6, u2: 0.75, v2: 0.68, titel: 'Degenstich', herkunft: 'Duell um eine Ehre, die nicht seine war' },
      { art: 'wunde', schwere: 'leicht', zustand: 'versorgt', ansicht: 'vorne', teil: 'hand-l', u: 0.5, v: 0.5, titel: 'Schnitt in der Handfläche', herkunft: 'Gläserne Falle im Wachturm' },
    ],
    items: () => [
      waffe('nah', 'Florett', { talentId: String(talent('Fechtwaffen')), schaden: '1W6+3', reichweite: 'mittel', material: 'Stahl', iniBonus: '1', at: '1' }, { location: 'getragen', zone: 'Gürtel', gewicht: 1 }),
      ...[1, 2, 3].map((n) => waffe('fern', `Wurfmesser ${n}`, { talentId: String(talent('Wurfmesser')), schaden: '1W6', entfernung: '2/5/10' }, { location: 'getragen', zone: 'Brust', gewicht: 0.2, waffenGruppe: 'Wurfmesser', haltbarkeitMax: 10, haltbarkeitAktuell: 10 - n })),
      kleidung('Pflaumenfarbenes Wams', 'Brust', { rs: 1, gewicht: 1.1, bonusse: [bonus('talent', 'Betören', 2, 'taw')] }),
      kleidung('Kurzer schwarzer Mantel', 'Rücken', { gewicht: 1.2, notiz: 'Vier Innentaschen, eine davon geheim.' }),
      kleidung('Goldener Ohrring', 'Kopf', { gewicht: 0.01 }),
      ...behaelter({ name: 'Innentaschen', zone: 'Rücken', gewicht: 0, containerArt: 'quick', kapazitaet: 2 }, [
        { name: 'Dietriche', kategorie: 'Werkzeug', gewicht: 0.2, haltbarkeitMax: 10, haltbarkeitAktuell: 6 },
        { name: 'Gezinkte Karten', kategorie: 'Werkzeug', gewicht: 0.1 },
        { name: 'Rauchkugel', kategorie: 'Werkzeug', anzahl: 2, gewicht: 0.15 },
      ]),
      ...behaelter({ name: 'Seesack', zone: 'Rücken', gewicht: 0.8, kapazitaet: 20 }, [
        { name: 'Schminkkasten', kategorie: 'Werkzeug', gewicht: 0.9 },
        { name: 'Uniform der Stadtwache', kategorie: 'Verkleidung', gewicht: 2.4 },
        { name: 'Flasche Rotwein', kategorie: 'Verpflegung', gewicht: 1.2, ladungMax: 5, ladungAktuell: 5 },
        { name: 'Liebesbriefe', kategorie: 'Sonstiges', anzahl: 7, gewicht: 0.01, notiz: 'Von fünf verschiedenen Absendern.' },
      ]),
    ],
  },
];

// ---------------------------------------------------------------------------

/** Talent bonuses are written with the talent's name above and stored by id. */
const mitTalentIds = (b: ItemBonus[]): ItemBonus[] =>
  b.map((x) => (x.kind === 'talent' ? { ...x, code: String(talent(x.code)) } : x));

const beutel = (vorhanden: Json[], muenzen: Record<string, number>, bank: Record<string, number>): Json[] => {
  const ids = Object.fromEntries((db.prepare('SELECT id, code FROM currency_denominations').all() as { id: number; code: string }[]).map((d) => [d.code, d.id]));
  const coins = (m: Record<string, number>) => Object.fromEntries(Object.entries(m).map(([c, n]) => [ids[c], n]));
  return vorhanden.map((b) => ({ ...b, coins: coins(b.bank ? bank : muenzen) }));
};

async function fuelleHeld(k: Konto, sl: Konto, id: number, h: Held): Promise<void> {
  const rasse = db.prepare('SELECT * FROM races_catalog WHERE name = ?').get(h.rasse) as Record<string, number>;
  const { data } = await k.get(`/characters/${id}`);
  const sektion = (name: string, wert: unknown) => k.put(`/characters/${id}/section/${name}`, wert);
  const a = h.attribute;
  await sektion('bio', { ...data.bio, ...h.bio, rasse: h.rasse, rasseId: rasse.id });
  await sektion('meta', { ...data.meta, ...h.meta, psycheBase: rasse.psyche, psycheAkt: rasse.psyche - 12 });
  await sektion('attributes', Object.fromEntries(Object.entries(a).map(([c, akt]) => [c, { akt, mod: 0 }])));
  await sektion('baseValues', { mods: {}, gsBase: rasse.gs, resilienzBase: rasse.resilienz, mrBase: rasse.mr, akBase: rasse.ak });
  const topf = (basis: number, race: number, kauf: number, fehlt: number) =>
    ({ permanent: 0, kauf, besonderes: '', raceBase: race, aktuell: Math.max(0, Math.round(basis) + race + kauf - fehlt) });
  await sektion('resources', {
    le: topf((a.KO * 2 + a.KK) / 2, rasse.le, 8, h.fehlt.le),
    aus: topf((a.MU + a.GE + a.KO) / 2, rasse.au, 6, h.fehlt.aus),
    ase: h.asp ? topf((a.MU + a.IN + a.CH) / 2, rasse.ae, h.asp, h.fehlt.ase) : topf(0, 0, 0, 0),
  });
  await sektion('talents', Object.entries(h.talente).map(([name, w]) => {
    const [taw, at, pa, bl] = Array.isArray(w) ? w : [w, 0, 0, 0];
    return { talentId: talent(name), taw, at, pa, bl, favorit: h.favoriten.includes(name) };
  }));
  await sektion('languages', h.sprachen.map(([name, taw, mutter]) => ({ languageId: idAus('languages_catalog', name), taw, muttersprache: !!mutter })));
  await k.put(`/characters/${id}/theme`, { theme: h.theme });
  await k.put(`/characters/${id}/koerperform`, { basis: data.koerperform, neu: h.form });
  await k.put(`/characters/${id}/pouches`, beutel(data.pouches, h.muenzen, h.bank));

  const uids = new Map(h.koennen.map((z) => [z.name, makeUid()]));
  await k.post(`/characters/${id}/abilities/ops`, h.koennen.map((z) => ({
    op: 'add',
    ability: {
      id: 0, uid: uids.get(z.name), magisch: !!z.magisch, passiv: !!z.passiv, signatur: !!z.signatur, name: z.name, element: z.element ?? '',
      kategorien: z.kategorien ?? [], stufe: z.stufe, komplexitaet: z.komplexitaet ?? 0, kosten: z.kosten ?? '', probe: z.probe ?? '', effekt: z.effekt,
      fortschritt: z.fortschritt ?? 0, notiz: '', favorit: !!z.favorit, derivedFrom: z.aus ? uids.get(z.aus) : '',
    },
  })));
  await k.post(`/characters/${id}/vorteile/ops`, h.vorteile.map((v) => ({ op: 'add', vorteil: makeVorteil({ ...v, boni: mitTalentIds(v.boni ?? []) }) })));
  await k.post(`/characters/${id}/koerper/ops`, h.koerper.map((e) => ({ op: 'add', eintrag: makeKoerperEintrag(e) })));
  // As the GM: hidden texts and bonuses are theirs to write.
  await sl.post(`/characters/${id}/items/ops`, h.items().map((it) => ({ op: 'add', item: { ...it, bonusse: mitTalentIds(it.bonusse) } })));
  await portraet(k, id, h.bild);
}

async function fuelleWolf(k: Konto, heldId: number): Promise<number> {
  const { id } = await k.post(`/characters/${heldId}/companions`, { name: 'Grauohr', template: 'tier' });
  const { data } = await k.get(`/characters/${id}`);
  const sektion = (name: string, wert: unknown) => k.put(`/characters/${id}/section/${name}`, wert);
  await sektion('bio', { ...data.bio, alterGeburtstag: 'etwa 6 Jahre', geschlecht: 'männlich', groesse: '82 cm Schulterhöhe', gewicht: '47 kg', augenfarbe: 'bernstein', haarfarbe: 'grau, helle Schnauze', tierart: 'Wolf', zugkraft: '40', bindungsgrad: '78', futter: 'Fleisch, zur Not Trockenfisch', futterHaeufigkeit: 'einmal täglich', futterMenge: '1,5 kg' });
  await sektion('meta', { ...data.meta, psycheAkt: 17 });
  await sektion('attributes', Object.fromEntries(Object.entries({ MU: 14, KL: 5, IN: 15, CH: 11, FF: 4, GE: 15, KO: 14, KK: 13, SO: 0 }).map(([c, akt]) => [c, { akt, mod: 0 }])));
  const topf = (aktuell: number, kauf: number) => ({ permanent: 0, kauf, besonderes: '', raceBase: 0, aktuell });
  await sektion('resources', { le: topf(24, 6), aus: topf(30, 10), ase: topf(0, 0) });
  await k.put(`/characters/${id}/koerperform`, { basis: data.koerperform, neu: 'vierbeiner' });
  await k.post(`/characters/${id}/koerper/ops`, [
    { art: 'narbe', ansicht: 'links', teil: 'rumpf', u: 0.4, v: 0.4, u2: 0.6, v2: 0.5, titel: 'Pfeilstreifer', herkunft: 'Wilderer am Fennwald' },
    { art: 'narbe', ansicht: 'rechts', teil: 'hb-r', u: 0.5, v: 0.3, titel: 'Alte Falle', herkunft: 'Dort hat Jorunde ihn gefunden' },
  ].map((e) => ({ op: 'add', eintrag: makeKoerperEintrag(e as Partial<KoerperEintrag>) })));
  await k.post(`/characters/${id}/abilities/ops`, [
    ['Anspringen', 2, 'MU+GE+KK', 'Reißt ein Ziel zu Boden, das höchstens so groß ist wie ein Mensch.'],
    ['Spur aufnehmen', 3, 'IN+IN+GE', 'Folgt einem Geruch, der bis zu zwei Tage alt ist.'],
    ['Warnendes Knurren', 1, 'MU+IN+CH', 'Lässt Fremde einen Schritt zurücktreten.'],
  ].map(([name, stufe, probe, effekt]) => ({
    op: 'add',
    ability: { id: 0, uid: makeUid(), magisch: false, passiv: false, signatur: false, name, element: '', kategorien: ['Rudel'], stufe, komplexitaet: 0, kosten: '', probe, effekt, fortschritt: 0, notiz: '', favorit: false, derivedFrom: '' },
  })));
  await k.post(`/characters/${id}/items/ops`, [{ op: 'add', item: kleidung('Geflochtenes Halsband', 'Hals', { gewicht: 0.1, notiz: 'Mit einem Bronzeblatt, passend zu Jorundes Spange.' }) }]);
  await portraet(k, id, 'wolf');
  return id;
}

async function fuelleGruppe(sl: Konto, k: Konto, g: number): Promise<void> {
  const haus = 'Quellmühle';
  const raeume = ['Stube', 'Schmiede', 'Studierstube', 'Keller'];
  const { zeilen } = await k.put(`/groups/${g}/houses/manage`, { basis: [], neu: [{ uid: makeUid(), name: haus, raeume: raeume.map((name) => ({ uid: makeUid(), name })) }] });
  for (const [datei, titel] of [['muehle', 'Die Quellmühle am Abend'], ['muehle-stube', 'Stube'], ['muehle-schmiede', 'Borgrims Schmiede'], ['muehle-studierstube', 'Studierstube'], ['muehle-keller', 'Keller']]) {
    if (gibtBild(datei)) await k.bild(`/groups/${g}/houses/${zeilen[0].uid}/images?titel=${encodeURIComponent(titel)}`, await jpeg(datei), 'POST');
  }
  const im = (raum: string, i: Partial<Item>) => makeItem({ haus, raum, ...i });
  const truhe = im('Keller', { name: 'Eisenbeschlagene Truhe', kategorie: 'Hausrat', gewicht: 18, istBehaelter: true, kapazitaet: 60 });
  await sl.post(`/groups/${g}/items/ops`, [
    im('Stube', { name: 'Karte der Nebelmark', kategorie: 'Reise', gewicht: 0.1 }),
    im('Stube', { name: 'Kupferkessel', kategorie: 'Hausrat', gewicht: 3 }),
    im('Stube', { name: 'Getrocknete Kräuter', kategorie: 'Heilung', anzahl: 9, gewicht: 0.05 }),
    im('Stube', { name: 'Hartkäse', kategorie: 'Verpflegung', anzahl: 2, gewicht: 1 }),
    im('Schmiede', { name: 'Rundschild', kategorie: 'Ausrüstung', gewicht: 3.5, rs: 2, haltbarkeitMax: 25, haltbarkeitAktuell: 25 }),
    im('Schmiede', { name: 'Halbfertige Klinge', kategorie: 'Rohstoffe', gewicht: 1.6, notiz: 'Auftrag des Vogts von Birkenfurt.' }),
    im('Schmiede', { name: 'Säcke Holzkohle', kategorie: 'Rohstoffe', anzahl: 2, gewicht: 10 }),
    im('Studierstube', { name: 'Astrolabium', kategorie: 'Werkzeug', gewicht: 1.4 }),
    im('Studierstube', { name: 'Grabinschrift, abgepaust', kategorie: 'Bücher', gewicht: 0.05, notiz: 'Vier Zeilen, die letzte ist verwischt.', texte: [{ uid: makeUid(), text: 'Zeile vier: „Nicht die Glocke ruft. Sie antwortet."', verborgen: true, andeuten: true }] }),
    truhe,
    im('Keller', { name: 'Bleiamulette', kategorie: 'Artefakt', anzahl: 6, gewicht: 0.2, location: 'behaelter', containerUid: truhe.uid, notiz: 'Aus den Nischen der Grabkammer. Stumpf und warm.' }),
    im('Keller', { name: 'Bolzen ohne Abzeichen', kategorie: 'Munition', anzahl: 9, gewicht: 0.1, location: 'behaelter', containerUid: truhe.uid }),
    im('Keller', { name: 'Riekes Kiste', kategorie: 'Sonstiges', gewicht: 6, location: 'behaelter', containerUid: truhe.uid, notiz: 'Nicht hineinsehen!', texte: [{ uid: makeUid(), text: 'Darin liegt der Klöppel der Glocke.', verborgen: true, andeuten: false }] }),
    im('Keller', { name: 'Apfelwein', kategorie: 'Verpflegung', anzahl: 6, gewicht: 1.2 }),
    makeItem({ name: 'Zelt für vier', kategorie: 'Reise', gewicht: 7 }),
    makeItem({ name: 'Laterne', kategorie: 'Reise', gewicht: 0.9, ladungMax: 12, ladungAktuell: 7 }),
    makeItem({ name: 'Heiltrank', kategorie: 'Tränke', anzahl: 3, gewicht: 0.3 }),
  ].map((item) => ({ op: 'add', item })));
  const S = (db.prepare("SELECT id, system_id FROM currency_denominations WHERE code = 'S'").get() as { id: number; system_id: number });
  const D = (db.prepare("SELECT id FROM currency_denominations WHERE code = 'D'").get() as { id: number });
  await k.put(`/groups/${g}/pouch`, { name: 'Gruppenkasse', systemId: S.system_id, kapazitaet: 0, coins: { [D.id]: 12, [S.id]: 46 } });

  const tabellen: Record<string, Record<string, string>[]> = {
    Aufträge: [
      { titel: 'Die verschwundene Glocke', status: 'offen', auftraggeber: 'Rat von Birkenfurt', belohnung: '30 Dublonen', details: 'Seit die Glocke von Hohenwacht fehlt, kommt der Nebel bis an die Stadtmauer.' },
      { titel: 'Klinge für den Vogt', status: 'offen', auftraggeber: 'Vogt Radulf', belohnung: '8 Dublonen', details: 'Bis Ende Oktober. Borgrim kümmert sich.' },
      { titel: 'Vermisste Holzfäller', status: 'erledigt', auftraggeber: 'Marthe Sägebrecht', belohnung: '12 Silbertaler', details: 'Alle fünf gefunden, einer spricht seither nicht mehr.' },
      { titel: 'Rieke und die Schmuggler', status: 'offen', auftraggeber: 'Rieke', belohnung: 'Silvios Schulden', details: 'Eine Kiste vom Hafen zur Alten Brücke bringen. Nicht hineinsehen.' },
    ],
    'Bekannte Personen': [
      { name: 'Vogt Radulf', ort: 'Birkenfurt', beziehung: 'Auftraggeber', notizen: 'Freundlich, aber er sieht beim Wort „Glocke" weg.' },
      { name: 'Rieke', ort: 'Möwenhafen', beziehung: 'Gläubigerin', notizen: 'Führt die Schenke „Zum nassen Hund".' },
      { name: 'Hanno', ort: 'Fähre am Silberlauf', beziehung: 'Verbündeter', notizen: 'Fährmann. Weiß, wer nachts übersetzt.' },
      { name: 'Schwester Ilmtraud', ort: 'Schrein am Quellstein', beziehung: 'Heilerin', notizen: 'Hat Borgrims Bein versorgt.' },
    ],
    Sitzungen: [
      { datum: '9. Oktober', titel: 'Fünf Männer im Nebel', verlauf: 'Die Holzfäller im Fennwald gefunden. Grauohr hat die Spur gehalten.' },
      { datum: '16. Oktober', titel: 'Der Wachturm', verlauf: 'Grabkammer unter Hohenwacht geöffnet, das gesprungene Amulett mitgenommen.' },
      { datum: '21. Oktober', titel: 'Hinterhalt an der Brücke', verlauf: 'Armbrustschützen ohne Abzeichen. Borgrim verletzt, einer der Angreifer entkommen.' },
    ],
  };
  const gruppe = await k.get(`/groups/${g}`);
  const sektionen: Json[] = (gruppe.tabs as Json[]).flatMap((t) => t.sections);
  for (const [name, rows] of Object.entries(tabellen)) {
    const s = sektionen.find((x) => x.name === name);
    if (!s) throw new Error(`Gruppensektion „${name}" fehlt`);
    await k.put(`/groups/${g}/sections/${s.id}/rows`, rows);
  }
  if (gibtBild('gruppe')) {
    const quelle = path.join(bilder, 'gruppe.webp');
    await k.bild(`/groups/${g}/portrait`, await sharp(quelle).resize(512, 512, { fit: 'cover' }).jpeg({ quality: 88 }).toBuffer());
    await k.bild(`/groups/${g}/portrait/full`, await jpeg('gruppe'));
  }
}

// Places: `stufe` says who knows them (alle = common knowledge, gruppe = the
// group found them, geheim = only the GM sees them).
const ORTE = [
  { name: 'Birkenfurt', typ: 'stadt', x: 1180, y: 650, stufe: 'alle', eintraege: [['allgemein', 'Marktstadt am Silberlauf', 'Rund zweitausend Menschen, zwei Brücken, ein Rat, der selten einig ist.', 'alle'], ['person', 'Vogt Radulf', 'Zahlt pünktlich. Meidet Gespräche über Hohenwacht.', 'gruppe'], ['geruecht', 'Der Vogt und die Glocke', 'Radulf hat die Glocke selbst verkauft und deckt den Käufer.', 'geheim']] },
  { name: 'Möwenhafen', typ: 'hafen', x: 500, y: 770, stufe: 'alle', eintraege: [['handel', 'Fisch, Salz und Fragen', 'Die Hafenmeisterei zählt Kisten nur bei Tageslicht.', 'alle'], ['person', 'Rieke', 'Schenke „Zum nassen Hund". Silvio schuldet ihr Geld.', 'gruppe']] },
  { name: 'Quellmühle', typ: 'gasthaus', x: 1420, y: 610, stufe: 'gruppe', eintraege: [['allgemein', 'Das eigene Dach über dem Kopf', 'Schmiede unten, Studierstube oben, Grauohr vor dem Kamin.', 'gruppe'], ['gefahr', 'Der Gang im Keller', 'Hinter den losen Steinen führt ein Gang nach Norden.', 'geheim']] },
  { name: 'Wachturm Hohenwacht', typ: 'ruine', x: 1560, y: 330, stufe: 'gruppe', eintraege: [['geschichte', 'Die Grabkammer', 'Unter dem Turm lag das gesprungene Amulett. Sieben Nischen, eine war leer.', 'gruppe']] },
  { name: 'Schrein am Quellstein', typ: 'tempel', x: 1330, y: 900, stufe: 'gruppe', eintraege: [['person', 'Schwester Ilmtraud', 'Heilt ohne zu fragen. Bittet dafür um Brennholz.', 'gruppe']] },
  { name: 'Alte Brücke', typ: 'landschaft', x: 850, y: 770, stufe: 'gruppe', eintraege: [['gefahr', 'Hinterhalt', 'Drei Armbrustschützen, keine Abzeichen. Bolzen aus gutem Stahl.', 'gruppe']] },
  { name: 'Tharnheim', typ: 'burg', x: 2030, y: 420, stufe: 'alle', eintraege: [['allgemein', 'Schmiedehallen der Zwerge', 'Borgrims Heimat. Besuch nur nach Anmeldung und mit Bier.', 'alle']] },
  { name: 'Weidenbruck', typ: 'stadt', x: 1880, y: 1080, stufe: 'alle', eintraege: [['allgemein', 'Akademiestadt', 'Archive, Türme und sehr viel Treppensteigen.', 'alle']] },
  { name: 'Lager der Wilderer', typ: 'lager', x: 820, y: 330, stufe: 'gruppe', eintraege: [['auftrag', 'Beobachten', 'Mindestens acht Leute, ein Käfigwagen.', 'gruppe']] },
  { name: 'Versunkene Kapelle', typ: 'versteck', x: 1010, y: 1230, stufe: 'geheim', eintraege: [['geschichte', 'Hier liegt die Glocke', 'Halb im Moor, der Klöppel fehlt.', 'geheim']] },
] as const;

async function fuelleKarte(sl: Konto, g: number): Promise<Map<string, number>> {
  const { karte } = await sl.post('/weltkarte/karten', { name: 'Nebelmark' });
  await sl.bild(`/weltkarte/karten/${karte.id}/bild`, await zeichneKarte(ORTE), 'PUT', 'image/png');
  await sl.patch(`/weltkarte/karten/${karte.id}`, { kmProPx: 0.1 });
  const kennt = (stufe: string) => (stufe === 'alle' ? { fuerAlle: true } : stufe === 'gruppe' ? { aufdecken: g } : {});
  const ids = new Map<string, number>();
  for (const o of ORTE) {
    const { ort } = await sl.post(`/weltkarte/karten/${karte.id}/orte`, { x: o.x, y: o.y, name: o.name, typ: o.typ, ...kennt(o.stufe) });
    ids.set(o.name, ort.id);
    for (const [kategorie, titel, text, stufe] of o.eintraege) {
      await sl.post(`/weltkarte/orte/${ort.id}/eintraege`, { kategorie, titel, text, ...kennt(stufe) });
    }
  }
  type Form = { art: 'flaeche' | 'linie'; name: string; farbe: string; punkte: [number, number][]; stufe: 'alle' | 'bekannt' | 'umriss' | 'geheim' };
  const ebenen: Record<string, { legende: [string, string][]; formen: Form[] }> = {
    Gebiete: {
      legende: [['Wald', '#3f7a4a'], ['Gefahr', '#b03a2e'], ['Zwergenland', '#8a6a2f']],
      formen: [
        { art: 'flaeche', name: 'Fennwald', farbe: 'Wald', stufe: 'alle', punkte: [[520, 420], [610, 210], [860, 100], [1150, 100], [1400, 200], [1510, 370], [1380, 540], [1130, 620], [760, 660], [580, 560]] },
        { art: 'flaeche', name: 'Schwarzmoor', farbe: 'Gefahr', stufe: 'umriss', punkte: [[730, 1190], [860, 1080], [1090, 1060], [1270, 1140], [1290, 1260], [1120, 1370], [880, 1360], [750, 1290]] },
        { art: 'flaeche', name: 'Bergland von Tharnheim', farbe: 'Zwergenland', stufe: 'alle', punkte: [[1530, 400], [1560, 170], [1850, 80], [2200, 110], [2340, 330], [2240, 520], [1950, 550], [1740, 500]] },
        { art: 'flaeche', name: 'Nebelkern', farbe: 'Gefahr', stufe: 'geheim', punkte: [[930, 1160], [1060, 1150], [1110, 1240], [1040, 1310], [930, 1280]] },
      ],
    },
    Reisewege: {
      legende: [['Straße', '#7a4a1e'], ['Fluss', '#2f6f9f'], ['Schmugglerpfad', '#6b2f7a']],
      formen: [
        { art: 'linie', name: 'Salzstraße', farbe: 'Straße', stufe: 'alle', punkte: [[500, 770], [660, 740], [850, 770], [1000, 720], [1180, 650], [1330, 780], [1560, 1000], [1880, 1080]] },
        { art: 'linie', name: 'Silberlauf', farbe: 'Fluss', stufe: 'alle', punkte: FLUSS },
        { art: 'linie', name: 'Der stille Pfad', farbe: 'Schmugglerpfad', stufe: 'bekannt', punkte: [[500, 770], [560, 960], [690, 1040], [800, 900], [850, 770]] },
        { art: 'linie', name: 'Weg durchs Moor', farbe: 'Schmugglerpfad', stufe: 'geheim', punkte: [[690, 1040], [820, 1150], [1010, 1230]] },
      ],
    },
  };
  for (const [name, def] of Object.entries(ebenen)) {
    const { ebene } = await sl.post(`/weltkarte/karten/${karte.id}/ebenen`, { name });
    let legende: Json[] = [];
    for (const [n, farbe] of def.legende) legende = (await sl.post(`/weltkarte/ebenen/${ebene.id}/legende`, { name: n, farbe })).ebene.legende;
    for (const f of def.formen) {
      const antwort = await sl.post(`/weltkarte/ebenen/${ebene.id}/formen`, {
        art: f.art, punkte: (f.punkte === FLUSS ? geglaettet(f.punkte) : f.punkte).map(([x, y]) => ({ x, y })), name: f.name, legendeId: legende.find((l) => l.name === f.farbe).id, ...(f.stufe === 'alle' ? { fuerAlleStufe: 'bekannt' } : {}),
      });
      if (f.stufe === 'umriss' || f.stufe === 'bekannt') {
        const form = antwort.ebene.formen.find((x: Json) => x.name === f.name);
        await sl.put(`/weltkarte/formen/${form.id}/gruppen/${g}`, { stufe: f.stufe });
      }
    }
  }
  return ids;
}

async function fuelleKalender(sl: Konto, k: Record<string, Konto>, g: number, helden: number[], orte: Map<string, number>): Promise<void> {
  const tag = (t: number, monat = 9) => tagNummer({ jahr: 1047, art: 'monat', monat, tag: t });
  const p = `/kalender/${g}`;
  await sl.put(`${p}/einstellungen`, { jahrName: 'BF', untertitel: [...GOETTERMONATE], reihenfolge: helden });
  await sl.put(`${p}/heute`, { tag: tag(3) });
  await sl.put(`${p}/montag`, { tag: tag(2) });
  // Fixed rolls instead of real ones, so the calendar is the same every time.
  const wuerfe = [12, 7, 15, 9, 18, 4, 11, 1, 14, 6, 13, 20, 8, 10, 16, 3, 12, 17, 5, 9];
  for (const [i, wurf] of wuerfe.entries()) {
    await sl.put(`${p}/wetter/${tag(3 + i)}`, { wurf, ...(wurf === 1 || wurf === 20 ? { zweiter: 14 - i } : {}) });
    await sl.post(`${p}/neuer-tag`, {}); // the last day stays unrolled: „heute" is still to be rolled
  }
  const eintrag = async (von: Konto, t: number, text: string, ort?: string, privat = false, uhrzeit?: string): Promise<number> => {
    const vorher = (db.prepare('SELECT COALESCE(MAX(id), 0) AS n FROM kalender_eintraege').get() as { n: number }).n;
    await von.post(`${p}/eintraege`, { tag: tag(t), text, ...(ort ? { ortId: orte.get(ort) } : {}), ...(privat ? { privat } : {}), ...(uhrzeit ? { uhrzeit } : {}) });
    return vorher + 1;
  };
  await eintrag(k.Nele, 4, 'Aufbruch in den Fennwald. Fünf Holzfäller fehlen seit Tagen.', 'Birkenfurt', false, '06:30');
  const spur = await eintrag(k.Nele, 7, 'Spuren am Bachlauf: Karrenräder und bloße Füße.');
  await k.Ravi.post(`${p}/eintraege/${spur}/notizen`, { text: 'Bloße Füße, im Oktober? Wer schlafwandelt, friert nicht.' });
  await eintrag(k.Tom, 9, 'Holzfäller gefunden. Einer redet nicht mehr, die anderen dafür umso mehr.');
  await eintrag(k.Tom, 11, 'Zurück in der Mühle. Ruhetag, neue Nägel für die Tür geschmiedet.', 'Quellmühle');
  const turm = await eintrag(k.Ravi, 16, 'Die Grabkammer unter dem Turm geöffnet. Sieben Nischen, sechs Amulette aus Blei, eines aus Silber.', 'Wachturm Hohenwacht');
  await k.Lena.post(`${p}/eintraege/${turm}/notizen`, { text: 'Die gläserne Falle war mein Fund. Meine Hand erinnert sich.' });
  await eintrag(k.Lena, 18, 'Abend bei Rieke. Gewonnen, verloren, gewonnen, gegangen.', 'Möwenhafen');
  await eintrag(k.Tom, 21, 'Hinterhalt! Bolzen im Bein, Schütze im Fluss.', 'Alte Brücke');
  await eintrag(k.Nele, 22, 'Schwester Ilmtraud versorgt Borgrims Bein. Grauohr weicht nicht von seiner Seite.', 'Schrein am Quellstein');
  const heute = await eintrag(k.Ravi, 23, 'Früh am Schreibtisch: Zeile vier der Grabinschrift ist noch immer verwischt. Morgen Aufbruch nach Hohenwacht?', 'Quellmühle');
  await k.Tom.post(`${p}/eintraege/${heute}/notizen`, { text: 'Mit dem Bein? Nur auf dem Karren.' });
  await k.Nele.post(`${p}/eintraege/${heute}/notizen`, { text: 'Grauohr zieht nicht. Schon versucht.' });
  const reise = (von: Konto, t: number, tage: number, name: string, text: string, privat = false) =>
    von.post(`${p}/reisen`, { startTag: tag(t), tage, name, text, ...(privat ? { privat } : {}) });
  await reise(k.Nele, 4, 8, 'Rundreise ab Quellmühle', 'Durch den Fennwald, zu Fuß');
  await reise(k.Ravi, 24, 3, 'Quellmühle → Wachturm Hohenwacht', 'Mit dem Karren, wegen Borgrims Bein');
  await reise(sl, 22, 3, 'Schütze → Kapelle', 'Zu Fuß, nur nachts', true);
  await eintrag(sl, 25, 'Markttag in Birkenfurt, der Rat tagt öffentlich.', 'Birkenfurt');
  await eintrag(sl, 30, 'Abgabe der Klinge beim Vogt.', 'Birkenfurt');
  await eintrag(sl, 24, 'Der entkommene Schütze erreicht die Kapelle. Ab heute weiß der Nebel, wer das Amulett trägt.', undefined, true);
}

async function fuelleWiki(sl: Konto): Promise<void> {
  const seite = async (titel: string, tags: string[], bild: string, bildtitel: string, text: string) => {
    const { slug } = await sl.post('/wiki/seiten', { titel, tags });
    let kopf = '';
    if (gibtBild(bild)) {
      const antwort = await sl.bild(`/wiki/seiten/${slug}/bilder?titel=${encodeURIComponent(bildtitel)}`, await jpeg(bild));
      kopf = `[[bild:${antwort.slug}|${bildtitel}]]\n\n`;
    }
    await sl.put(`/wiki/seiten/${slug}`, { titel, tags, text: kopf + text });
  };
  await seite('Nebelmark', ['Region'], 'muehle', 'Die Quellmühle', 'Die **Nebelmark** liegt zwischen der Westküste und dem Bergland von Tharnheim. Der Silberlauf teilt sie in den dunklen Fennwald im Norden und das Schwarzmoor im Süden.\n\n## Orte\n\n- **Birkenfurt**: Marktstadt mit zwei Brücken\n- **Möwenhafen**: Fisch, Salz und Schmuggel\n- **Hohenwacht**: verlassener Wachturm, siehe [[Glocke von Hohenwacht]]\n\n## Der Nebel\n\nSeit dem Spätsommer steht er jeden Morgen eine Meile weiter im Land.');
  await seite('Glocke von Hohenwacht', ['Artefakt', 'Legende'], 'amulett', 'Das gesprungene Amulett', 'Die Glocke hing über dreihundert Jahre im Turm von Hohenwacht in der [[Nebelmark]]. Es heißt, ihr Klang halte den Nebel im Moor.\n\n## Überlieferung\n\nSieben Wächter trugen je einen Splitter der Glocke bei sich. Mit dem letzten von ihnen verschwand auch sie.\n\n```gm\nDie Glocke liegt in der versunkenen Kapelle im Schwarzmoor. Vogt Radulf hat sie verkauft.\n```');
  await seite('Kriegshammer Morgengruß', ['Artefakt', 'Waffe'], 'hammer', 'Morgengruß', 'Borgrims Meisterstück aus den Schmiedehallen von Tharnheim. Drei Winter hat er daran gearbeitet, den Namen hat er am ersten Morgen danach vergeben.');
}

// ---------------------------------------------------------------------------

try {
  await wartenBisBereit();
  const sl = await new Konto('spielleiter').login();
  const { id: g } = await sl.post('/admin/groups', { name: 'Die Gefährten der Quellmühle' });
  const konten: Record<string, Konto> = {};
  const helden: number[] = [];
  for (const h of HELDEN) {
    const benutzer = h.spieler.toLowerCase();
    const { id: ownerUserId } = await sl.post('/admin/users', { username: benutzer, password: PASSWORT, displayName: h.spieler });
    const { id } = await sl.post('/admin/characters', { name: h.name, ownerUserId, groupId: g });
    helden.push(id);
    konten[h.spieler] = await new Konto(benutzer).login();
    await fuelleHeld(konten[h.spieler], sl, id, h);
  }
  await fuelleWolf(konten.Nele, helden[0]);
  await fuelleGruppe(sl, konten.Tom, g);
  const orte = await fuelleKarte(sl, g);
  await fuelleKalender(sl, konten, g, helden, orte);
  await fuelleWiki(sl);
  // Both files complete on their own, without a leftover -wal.
  db.pragma('wal_checkpoint(TRUNCATE)');
  console.log(`✓ Showcase fertig: ${DB}\n  Starten mit „npm run showcase -w server", Konten: spielleiter, ${Object.keys(konten).map((s) => s.toLowerCase()).join(', ')} (Passwort „${PASSWORT}")`);
  process.exit(0);
} catch (err) {
  console.error('✗ Showcase-Seed fehlgeschlagen:', err);
  process.exit(1);
}
