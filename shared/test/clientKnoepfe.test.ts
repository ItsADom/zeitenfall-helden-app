// Guard: no new unstyled <button> in the client.
//
// A <button> without a class renders as the browser's native grey button,
// which looks broken next to the app's own. The rule (CLAUDE.md, "Buttons"):
// every button gets `primary`, `small`, `danger` or a component class. The
// only bare buttons allowed are those whose container styles them (the step
// arrows in .num-step-btns, chip ✕ buttons, the VTT context menu, the world
// map toolbar...). Those are counted below per file; a new bare button
// anywhere fails this test. If a new one really is styled by its container,
// raise that file's count here on purpose.
//
// Lives in shared/test because `npm test` runs only the shared package; it
// reads the client's sources from disk and imports nothing from them.
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';

const CLIENT_SRC = join(__dirname, '..', '..', 'client', 'src');

/** Bare buttons that their container styles, per file (paths relative to client/src, forward slashes). */
const ERLAUBT: Record<string, number> = {
  'components/inputs.tsx': 2, // .num-step-btns ▲/▼
  'components/dice/RequestGroupProbePicker.tsx': 1, // match list
  'components/dice/RequestProbePicker.tsx': 1, // match list
  'pages/Admin.tsx': 1, // .lang-script-chip ✕
  'pages/GroupOverview.tsx': 3, // match list, .gm-poll-tag ✕, .gm-chip ✕
  'pages/VirtualTable.tsx': 5, // .vtt-context-menu, image toolbar
  'pages/Weltkarte.tsx': 4, // map toolbar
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

describe('client buttons', () => {
  it('finds attributes past an arrow function', () => {
    expect(buttonTags('<button onClick={() => x} className="small">a</button>')).toEqual([' onClick={() => x} className="small"']);
    expect(buttonTags('<button\n  type="button"\n  onClick={() => f(a > b)}\n>x</button>')[0]).not.toContain('className');
  });

  it('has no new button without a class', () => {
    const gefunden: Record<string, number> = {};
    for (const datei of tsxDateien(CLIENT_SRC)) {
      const quelle = readFileSync(datei, 'utf-8');
      const nackt = buttonTags(quelle).filter((a) => !/\bclassName\s*=/.test(a)).length;
      if (nackt > 0) gefunden[relative(CLIENT_SRC, datei).replace(/\\/g, '/')] = nackt;
    }
    const zuViel = Object.entries(gefunden)
      .filter(([datei, n]) => n > (ERLAUBT[datei] ?? 0))
      .map(([datei, n]) => `${datei}: ${n} ohne Klasse (erlaubt ${ERLAUBT[datei] ?? 0})`);
    expect(zuViel, 'Knöpfe brauchen eine Klasse: primary, small, danger oder eine eigene (siehe CLAUDE.md, „Buttons")').toEqual([]);
  });
});
