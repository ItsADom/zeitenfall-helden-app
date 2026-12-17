// Guard: no new unstyled <button> in the client.
//
// A <button> without a class renders as the browser's native grey button,
// which looks broken next to the app's own. The rule (CLAUDE.md, "Buttons"):
// every button gets `primary`, `small`, `danger` or a component class. The
// only bare buttons allowed are those whose container styles them (the step
// arrows in .num-step-btns, chip ✕ buttons, the VTT context menu, the world
// map toolbar...). Those are counted below per file; a new bare button
// anywhere fails this test. If a new one really is styled by its container,
// raise that file's count here on purpose. A class that can be empty
// (`className={an ? 'aktiv' : ''}`) counts as none: when inactive the button
// is bare, which is how the map's layer tools showed the native look.
//
// Lives in shared/test because `npm test` runs only the shared package; it
// reads the client's sources from disk and imports nothing from them.
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';

const CLIENT_SRC = join(__dirname, '..', '..', 'client', 'src');

/** Bare buttons that their container styles, per file (paths relative to client/src, forward slashes). */
const ERLAUBT: Record<string, number> = {
  'components/ConfirmDeleteButton.tsx': 1, // class comes from a prop, default 'small'
  'components/inputs.tsx': 2, // .num-step-btns ▲/▼
  'components/itemDialogs.tsx': 6, // .dlg-seg toggles (class only when active)
  'components/dice/RequestGroupProbePicker.tsx': 1, // .gm-request-results list
  'components/dice/RequestProbePicker.tsx': 1, // .gm-request-results list
  'pages/Admin.tsx': 2, // .lang-script-chip ✕, .tabs
  'pages/Character.tsx': 1, // .tabs
  'pages/Group.tsx': 2, // .tabs
  'pages/GroupOverview.tsx': 3, // .gm-poll-results list, .gm-poll-tag ✕, .gm-chip ✕
  'pages/VirtualTable.tsx': 14, // .vtt-context-menu, .seg toggles
  'pages/Weltkarte.tsx': 7, // .wk-werkzeuge map toolbar
  'weltkarte/KartenWahl.tsx': 1, // .wk-werkzeuge map toolbar
  'wiki/Editor.tsx': 2, // .wiki-seg toggles
};

function tsxDateien(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) return tsxDateien(p);
    return p.endsWith('.tsx') ? [p] : [];
  });
}

/**
 * The attribute text of every `<button ...>` opening tag. Walks the tag with
 * brace and quote tracking, because an attribute like `onClick={() => x}`
 * contains a `>` that does not end the tag.
 */
function buttonTags(quelle: string): string[] {
  const tags: string[] = [];
  const re = /<button\b/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(quelle))) {
    let tiefe = 0;
    let quote: string | null = null;
    let i = m.index + m[0].length;
    for (; i < quelle.length; i++) {
      const c = quelle[i];
      if (quote) {
        if (c === quote) quote = null;
      } else if (c === '"' || c === "'" || c === '`') quote = c;
      else if (c === '{') tiefe++;
      else if (c === '}') tiefe--;
      else if (c === '>' && tiefe === 0) break;
    }
    tags.push(quelle.slice(m.index + m[0].length, i));
  }
  return tags;
}

/**
 * True if the tag can render without a class: no className at all, or one
 * whose expression can yield nothing (`className={an ? 'wk-an' : ''}` is
 * bare whenever `an` is false, which is how the map's layer tools slipped
 * through).
 */
function ohneKlasse(attribute: string): boolean {
  const m = /\bclassName\s*=\s*(\{|"|')/.exec(attribute);
  if (!m) return true;
  const rest = attribute.slice(m.index + m[0].length - 1);
  if (m[1] !== '{') return /^(""|'')/.test(rest);
  let tiefe = 0;
  let ende = 0;
  for (; ende < rest.length; ende++) {
    if (rest[ende] === '{') tiefe++;
    else if (rest[ende] === '}' && --tiefe === 0) break;
  }
  const ausdruck = rest.slice(1, ende).trim();
  // A template literal is bare only if it has no fixed text of its own.
  if (ausdruck.startsWith('`')) return ohnePlatzhalter(ausdruck.slice(1, -1)).trim() === '';
  const leer = `(?:''|""|undefined|null)`;
  const wort = `(?:'[^']*'|"[^"]*")`;
  return (
    new RegExp(`^[^?]+\\?\\s*${wort}\\s*:\\s*${leer}$`).test(ausdruck) ||
    new RegExp(`^[^?]+\\?\\s*${leer}\\s*:\\s*${wort}$`).test(ausdruck) ||
    new RegExp(`^[^&]+&&\\s*${wort}$`).test(ausdruck)
  );
}

/** A template literal's text with every ${...} removed. */
function ohnePlatzhalter(vorlage: string): string {
  let out = '';
  for (let i = 0; i < vorlage.length; i++) {
    if (vorlage[i] === '$' && vorlage[i + 1] === '{') {
      let tiefe = 0;
      for (i++; i < vorlage.length; i++) {
        if (vorlage[i] === '{') tiefe++;
        else if (vorlage[i] === '}' && --tiefe === 0) break;
      }
    } else out += vorlage[i];
  }
  return out;
}

describe('client buttons', () => {
  it('finds attributes past an arrow function', () => {
    expect(buttonTags('<button onClick={() => x} className="small">a</button>')).toEqual([' onClick={() => x} className="small"']);
    expect(buttonTags('<button\n  type="button"\n  onClick={() => f(a > b)}\n>x</button>')[0]).not.toContain('className');
  });

  it('treats a class that can be empty as no class', () => {
    expect(ohneKlasse(' type="button"')).toBe(true);
    expect(ohneKlasse(' className=""')).toBe(true);
    expect(ohneKlasse(" className={an ? 'wk-an' : ''}")).toBe(true);
    expect(ohneKlasse(' className={an ? "x" : undefined}')).toBe(true);
    expect(ohneKlasse(" className={an ? 'small wk-an' : 'small'}")).toBe(false);
    expect(ohneKlasse(' className="small"')).toBe(false);
    expect(ohneKlasse(' className={an && "x"}')).toBe(true);
    expect(ohneKlasse(' className={`${a ? "x" : ""}`}')).toBe(true);
    expect(ohneKlasse(' className={`small ${a ? "x" : ""}`}')).toBe(false);
    expect(ohneKlasse(' className={klassen}')).toBe(false);
  });

  it('has no new button without a class', () => {
    const gefunden: Record<string, number> = {};
    for (const datei of tsxDateien(CLIENT_SRC)) {
      const quelle = readFileSync(datei, 'utf-8');
      const nackt = buttonTags(quelle).filter(ohneKlasse).length;
      if (nackt > 0) gefunden[relative(CLIENT_SRC, datei).replace(/\\/g, '/')] = nackt;
    }
    const zuViel = Object.entries(gefunden)
      .filter(([datei, n]) => n > (ERLAUBT[datei] ?? 0))
      .map(([datei, n]) => `${datei}: ${n} ohne Klasse (erlaubt ${ERLAUBT[datei] ?? 0})`);
    expect(zuViel, 'Knöpfe brauchen eine Klasse: primary, small, danger oder eine eigene (siehe CLAUDE.md, „Buttons")').toEqual([]);
  });
});
