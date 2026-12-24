// The Discord mirror: a release too big for one message names all its topics.
import { describe, expect, it } from 'vitest';
import { CHANGELOG } from 'shared/src/changelog.js';
import { buildEmbeds } from '../src/discord.js';

const text = (e: Parameters<typeof buildEmbeds>[0]) => buildEmbeds(e).map((x) => x.description).join('\n\n');
const eintrag = (laenge: number) => ({
  date: '2026-01-01', version: '9.0', title: 'x',
  features: [{ title: 'Karte', added: ['a'.repeat(laenge)] }, { title: 'Kalender', added: ['Wetter'] }],
});

describe('Discord post', () => {
  it('shows everything when it fits', () => {
    expect(text(eintrag(50))).toContain('Wetter');
    expect(text(eintrag(50))).not.toContain('Einzelheiten');
  });
  it('lists the topics with a link when it does not, also when one paragraph alone is too long', () => {
    for (const n of [4500, 5700, 20000]) {
      expect(text(eintrag(n))).toMatch(/• Karte\n• Kalender\n\n\[Alle Einzelheiten.*#v9\.0\)$/);
    }
  });
  it('says why, and mentions the "What\'s new" panel only for a release that has one', () => {
    expect(text(eintrag(20000))).toMatch(/^Diese Version bringt so viel Neues/);
    expect(text(eintrag(20000))).not.toContain('Was ist neu');
    expect(text({ ...eintrag(20000), tour: 'x' })).toContain('„Was ist neu“');
  });
  it('never drops a topic of a real entry, and stays within the limits', () => {
    for (const e of CHANGELOG) {
      const embeds = buildEmbeds(e);
      for (const f of e.features ?? []) expect(text(e)).toContain(f.title.slice(0, 8));
      expect(JSON.stringify(embeds.map((x) => [x.title, x.description, x.footer])).length).toBeLessThan(6300);
    }
  });
});
