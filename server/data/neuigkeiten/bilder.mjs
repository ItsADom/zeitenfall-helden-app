// Retakes the pictures of the "What's new" panel (server/src/neuigkeiten.ts) from
// the running showcase group:
//   npm run build && npm run seed:showcase -w server && npm run showcase -w server
// Needs playwright-core and an installed Edge. Neither is a dependency of the
// app: copy this file to an empty folder, `npm i playwright-core sharp` there, then
//   node bilder.mjs <absolute path of this folder> [address] [name …]
// Look at every picture afterwards: a wrong crop is not an error.
import { chromium } from 'playwright-core';
import sharp from 'sharp';

const [ziel, adresse = 'http://localhost:3055', ...nur] = process.argv.slice(2);
if (!ziel) throw new Error('Usage: node bilder.mjs <target folder> [address] [name …]');
const warte = (ms) => new Promise((r) => setTimeout(r, ms));
const browser = await chromium.launch({ channel: 'msedge' });

const reiter = (name) => async (p) => {
  await p.locator('.tabs button', { hasText: name }).first().click();
  await warte(500);
};
const amulett = async (p) => {
  await reiter('Ausrüstung')(p);
  await p.getByText('Gesprungenes Silberamulett').first().click();
  await p.getByRole('button', { name: 'Boni & Notiz' }).click();
};
const leisteZu = async (p) => {
  const k = p.getByText('«', { exact: true });
  if (await k.count()) await k.first().click();
};
// Gives back what earlier rolls used up, or the stamina is gone after a few retakes.
const allesZurueck = async (p) => {
  const knopf = p.locator('.dice-dock .feed-verbrauch button', { hasText: /^(Erstatten|Zurücklegen)$/ });
  for (let i = await knopf.count(); i > 0; i--) {
    await knopf.first().click();
    await warte(250);
  }
};
// Rolls until the newest entry is a plain success that shows what it used up.
const wuerfle = (tab, name) => async (p) => {
  await reiter(tab)(p);
  for (let i = 0; i < 8; i++) {
    await p.getByTitle(name).first().click();
    await warte(3500); // the dice roll first, then the deduction appears
    const letzter = p.locator('.dice-dock .feed-entry').last();
    if (await letzter.locator('.feed-verbrauch').count() && (await letzter.innerText()).includes('Erfolg')) return;
  }
  throw new Error(`no success with a deduction: ${name}`);
};
// Leaves only the newest two rolls that used something up, whatever was rolled before.
const nurAbzuege = (p) => p.evaluate(() => {
  const alle = [...document.querySelectorAll('.dice-dock .feed-entry')];
  const gut = alle.filter((e) => e.querySelector('.feed-verbrauch') && e.innerText.includes('Erfolg')).slice(-2);
  for (const e of alle) if (!gut.includes(e)) e.style.display = 'none';
  // The date lines of those days as well, all but the last.
  for (const e of [...document.querySelectorAll('.dice-dock .feed-tag')].slice(0, -1)) e.style.display = 'none';
});
const box = (p, wahl) => p.locator(wahl).last().boundingBox();
const imDialog = (breite) => async (p) => {
  const r = await box(p, '.dialog-panel');
  return [r.x + (r.width - breite) / 2, r.y - 20, breite];
};

// Picture: account, page, viewport, what to do there, crop [x, y, width] at 16:9.
const BILDER = {
  karte: ['nele', '/karte', [1100, 640], async (p) => { await p.getByText('Birkenfurt').first().click(); await warte(900); await leisteZu(p); }, [230, 50, 850]],
  kalender: ['nele', '/kalender', [960, 700], async (p) => { await p.locator('.kal-tag-zahl').getByText('4', { exact: true }).first().click(); }, [0, 50, 960]],
  koerper: ['tom', '/charakter/2', [1200, 900], reiter('Körper'), async (p) => { const t = await box(p, '.tabs'); return [0, t.y + t.height + 6, 930]; }],
  geheim: ['ravi', '/charakter/3', [1100, 700], amulett, imDialog(800)],
  suche: ['ravi', '/karte', [1100, 700], async (p) => { await p.keyboard.press('Control+k'); await p.locator('.inv-suche-feld').fill('trank'); }, imDialog(640)],
  abzug: ['nele', '/charakter/1', [1100, 700], async (p) => { await allesZurueck(p); await reiter('Waffen')(p); await p.getByText('Eibenbogen').first().click(); await wuerfle('Waffen', /^Fernkampf .*würfeln/)(p); await wuerfle('Fähigkeiten', /Meisterschuss würfeln/)(p); await nurAbzuege(p); }, async (p) => { const r = await box(p, '.dice-dock'); return [r.x, r.y, r.width]; },
    { 'dice:collapsed': false, 'dice:w': 560, 'dice:h': 315 }],
  'sl-karte': ['spielleiter', '/karte', [1200, 760], leisteZu, [180, 60, 1000]],
  'sl-geheim': ['spielleiter', '/charakter/3', [1100, 900], amulett, imDialog(800)],
  // Not in the app yet: the draft, without its control bar.
  perks: [null, new URL(`file:///${ziel}/../../../docs/concepts/perk-picker-mockup/index.html`).href, [1250, 720], async (p, modus) => {
    if (modus === 'dark') await p.locator('#modus').click();
    await p.addStyleTag({ content: '.steuerung{display:none!important}' });
  }, [0, 0, 1250]],
  begleiter: ['nele', '/charakter/5', [1100, 850], null, async (p) => { const t = await box(p, '.tabs'); return [0, t.y + t.height + 4, 1085]; }],
};

async function nimmAuf(name, modus) {
  const [konto, seite, [width, height], tu, ausschnitt, speicher = {}] = BILDER[name];
  const c = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: 2, colorScheme: modus });
  try {
    if (konto) {
      const ok = await c.request.post(`${adresse}/api/login`, { data: { username: konto, password: 'showcase' } });
      if (!ok.ok()) throw new Error(`login ${ok.status()}`);
      await c.request.post(`${adresse}/api/me/neuigkeiten-gesehen`); // or the panel covers the page
    }
    if (name === 'abzug') await c.request.put(`${adresse}/api/me/abzug`, { data: { munition: true, energie: true } });
    await c.addInitScript((s) => { for (const [k, v] of Object.entries(s)) localStorage.setItem(k, JSON.stringify(v)); }, speicher);
    const p = await c.newPage();
    p.setDefaultTimeout(7000);
    await p.goto(konto ? adresse + seite : seite);
    await warte(2600);
    await p.addStyleTag({ content: `${name === 'abzug' ? '' : '.dice-dock-tab{visibility:hidden!important}'}*{caret-color:transparent!important}` });
    if (tu) await tu(p, modus);
    await p.evaluate(() => document.activeElement?.blur());
    await warte(900);
    const [x, y, breite] = typeof ausschnitt === 'function' ? await ausschnitt(p) : ausschnitt;
    const roh = await p.screenshot({ clip: { x: Math.max(0, x), y: Math.max(0, y), width: breite, height: Math.round((breite * 9) / 16) } });
    await sharp(roh).resize(1520).webp({ quality: 82 }).toFile(`${ziel}/${name}-${modus === 'dark' ? 'dunkel' : 'hell'}.webp`);
  } catch (e) {
    console.log('FAIL', name, modus, e.message.split('\n')[0]);
    process.exitCode = 1;
  }
  await c.close();
}

// Four at a time; the modes one after the other, since both roll dice in the same chat.
const namen = Object.keys(BILDER).filter((n) => !nur.length || nur.includes(n));
for (const modus of ['light', 'dark']) {
  for (let i = 0; i < namen.length; i += 4) await Promise.all(namen.slice(i, i + 4).map((n) => nimmAuf(n, modus)));
}
await browser.close();
