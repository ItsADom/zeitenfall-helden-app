import { describe, expect, it, vi } from 'vitest';
import { abgleichen, blockWert, patchAbgleichen } from '../src/abgleich';
import { GeteilterStand, type Teil } from '../src/geteilterStand';

interface D {
  werte: Record<string, number>;
  liste: { uid: string; n: number }[];
}

/** A server with one document; `tor` holds back answers so that tests decide the order. */
function aufbau(start: D) {
  const server = { d: structuredClone(start), fehler: null as unknown };
  let tor: Promise<void> | null = null;
  const antworte = async <T>(wert: () => T): Promise<T> => {
    const v = structuredClone(wert()); // the state when the server handled the request
    if (tor) await tor;
    else await Promise.resolve();
    return v;
  };
  const teil = <K extends keyof D>(k: K): Teil<D, D[K]> => ({
    name: k,
    lese: (d) => d[k],
    schreibe: (d, w) => ({ ...d, [k]: w }),
    sende: async (basis, neu) => {
      if (server.fehler) throw server.fehler;
      server.d[k] = structuredClone(blockWert({ basis, neu }, () => server.d[k])) as D[K];
      return antworte(() => server.d[k]);
    },
  });
  const laden = vi.fn(() => antworte(() => server.d));
  const stand = new GeteilterStand<D>({ laden, beiAenderung: () => {}, verzug: 1e6, endgueltig: (e) => e === 'nein', zugriffWeg: (e) => e === 404 });
  const sperre = () => {
    let auf!: () => void;
    tor = new Promise((r) => (auf = r));
    return () => {
      tor = null;
      auf();
    };
  };
  return { server, stand, werte: teil('werte'), liste: teil('liste'), laden, sperre };
}
const START: D = { werte: { le: 30, asp: 20 }, liste: [{ uid: 'a', n: 1 }, { uid: 'b', n: 1 }] };

describe('GeteilterStand', () => {
  it('two clients: different values of one block both survive', async () => {
    const { server, stand, werte } = aufbau(START);
    await stand.laden();
    server.d.werte.le = 12; // someone else, after our load
    stand.setze(werte, { ...stand.daten!.werte, asp: 15 });
    await stand.sichern();
    expect(server.d.werte).toEqual({ le: 12, asp: 15 });
    expect(stand.daten!.werte).toEqual({ le: 12, asp: 15 });
  });

  it('a refresh while something is unsaved shows the news and keeps the edit', async () => {
    const { server, stand, liste } = aufbau(START);
    await stand.laden();
    stand.setze(liste, [{ uid: 'a', n: 9 }, { uid: 'b', n: 1 }]);
    server.d.liste.push({ uid: 'gm', n: 5 });
    await stand.laden();
    expect(stand.daten!.liste).toEqual([{ uid: 'a', n: 9 }, { uid: 'b', n: 1 }, { uid: 'gm', n: 5 }]);
    await stand.sichern();
    expect(server.d.liste).toEqual(stand.daten!.liste); // the new row was not read as "deleted here"
  });

  it('an edit made while the save is under way is kept and saved next', async () => {
    const { server, stand, liste, sperre } = aufbau(START);
    await stand.laden();
    stand.setze(liste, [...stand.daten!.liste, { uid: 'neu', n: 1 }]);
    const auf = sperre();
    const s = stand.sichern();
    await Promise.resolve();
    stand.setze(liste, stand.daten!.liste.map((r) => (r.uid === 'neu' ? { ...r, n: 2 } : r)));
    server.d.liste.push({ uid: 'gm', n: 5 });
    auf();
    await s;
    await stand.sichern();
    expect(server.d.liste.map((r) => [r.uid, r.n])).toEqual([['a', 1], ['b', 1], ['neu', 2], ['gm', 5]]);
  });

  it('a load overlapping a save is repeated instead of showing the older state', async () => {
    const { stand, werte, laden, sperre } = aufbau(START);
    await stand.laden();
    const auf = sperre();
    const l = stand.laden();
    stand.setze(werte, { le: 1, asp: 20 });
    const s = stand.sichern();
    auf();
    await Promise.all([l, s]);
    expect(stand.daten!.werte.le).toBe(1);
    expect(laden).toHaveBeenCalledTimes(3);
  });

  it('applies only the difference when the value was computed from an older screen', async () => {
    const { server, stand, liste } = aufbau(START);
    await stand.laden();
    const gezeigt = stand.daten!;
    server.d.liste.push({ uid: 'gm', n: 5 });
    await stand.laden();
    stand.setze(liste, gezeigt.liste.map((r) => ({ ...r, n: 7 })), gezeigt);
    expect(stand.daten!.liste.map((r) => r.uid)).toEqual(['a', 'b', 'gm']);
  });

  it('keeps a failed save open; retries only when that can help', async () => {
    vi.useFakeTimers();
    try {
      const { server, stand, werte } = aufbau(START);
      await stand.laden();
      server.fehler = 'nein';
      stand.setze(werte, { le: 1, asp: 1 });
      await stand.sichern();
      expect(stand.status.art).toBe('fehler');
      server.fehler = null;
      await vi.advanceTimersByTimeAsync(20_000);
      expect(server.d.werte.le).toBe(30);
      server.fehler = 'netz';
      await stand.sichern();
      server.fehler = null;
      await vi.advanceTimersByTimeAsync(20_000);
      expect(server.d.werte.le).toBe(1);
      expect(stand.hatOffenes()).toBe(false);
    } finally {
      vi.useRealTimers();
    }
  });

  it('a failed refresh keeps the page, lost access clears it', async () => {
    const { stand, laden } = aufbau(START);
    await stand.laden();
    laden.mockRejectedValueOnce(new Error('offline'));
    await stand.laden();
    expect(stand.daten).not.toBeNull();
    laden.mockRejectedValueOnce(404);
    await stand.laden();
    expect(stand.daten).toBeNull();
    expect(stand.fehler).toBe(404);
  });

  it('when the server answers with a different thing, open edits go to the old one and nothing is mixed', async () => {
    type D = { bogen: number; le: number };
    const boegen: Record<number, D> = { 1: { bogen: 1, le: 10 }, 2: { bogen: 2, le: 50 } };
    let aktiv = 1;
    const teil = (id: number): Teil<D, number> => ({
      name: 'le',
      lese: (d) => d.le,
      schreibe: (d, le) => ({ ...d, le }),
      sende: async (_basis, neu) => (boegen[id] = { ...boegen[id], le: neu }).le,
    });
    const stand = new GeteilterStand<D>({ laden: async () => ({ ...boegen[aktiv] }), beiAenderung: () => {}, kennung: (d) => d.bogen });
    await stand.laden();
    stand.setze(teil(1), 7);
    aktiv = 2;
    await stand.laden();
    expect(boegen).toEqual({ 1: { bogen: 1, le: 7 }, 2: { bogen: 2, le: 50 } });
    expect(stand.daten).toEqual({ bogen: 2, le: 50 });
    expect(stand.hatOffenes()).toBe(false);
  });

  it('leaving the page saves what is open', async () => {
    const { server, stand, werte } = aufbau(START);
    await stand.laden();
    stand.setze(werte, { le: 3, asp: 20 });
    stand.beenden();
    await vi.waitFor(() => expect(server.d.werte.le).toBe(3));
  });
});

describe('patchAbgleichen', () => {
  it('drops fields the dialog did not change and merges nested rows', () => {
    const auf = { name: 'Axt', notiz: '', texte: [{ uid: '1', t: '???' }] };
    const jetzt = { name: 'Runenaxt', notiz: '', texte: [{ uid: '1', t: 'Alte Runen' }] };
    const patch = { name: 'Axt', notiz: 'geschärft', texte: [{ uid: '1', t: '???' }] };
    expect({ ...jetzt, ...patchAbgleichen(auf, patch, jetzt) }).toEqual({ ...jetzt, notiz: 'geschärft' });
  });
  it('keeps references for unchanged data', () => {
    const jetzt = [{ uid: 'a' }];
    expect(abgleichen([], jetzt, [{ uid: 'a' }])).toBe(jetzt);
  });
});
