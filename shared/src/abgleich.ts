// Three-way merge: the one rule behind every shared, editable piece of data.
//
//   basis   what this client last knew the server to hold
//   lokal   what it holds now (basis plus its own edits)
//   server  what the server holds now (basis plus everybody else's edits)
//
// The result is `server` with the client's own edits applied on top. Used in
// two places, and both are needed:
//   * on the client, when fresh data arrives while something is unsaved,
//   * on the server, when a whole block ({ basis, neu }) is saved, so a stale
//     sheet writes only what its user changed.
//
// Rule for callers: never move `basis` forward without running `lokal` through
// this function in the same step. A row someone else added would otherwise be
// in the new basis but not in the local copy, and the next save would read
// that as "the user deleted it".
//
// Conflicts (both sides changed the very same value): the local edit wins. A
// row deleted on either side stays deleted.

type Obj = Record<string, unknown>;

const istObjekt = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);

/** Deep equality for JSON data; a missing key equals `undefined`. */
export function gleich(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (Array.isArray(a) && Array.isArray(b)) return a.length === b.length && a.every((v, i) => gleich(v, b[i]));
  if (istObjekt(a) && istObjekt(b)) {
    for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) if (!gleich(a[k], b[k])) return false;
    return true;
  }
  return false;
}

// Fields that identify a row, best first. `id` only counts when every row has
// a real one: a row not saved yet carries id 0.
const SCHLUESSEL = ['uid', 'talentId', 'languageId', 'key', 'id'] as const;

function schluesselFuer(listen: readonly (readonly unknown[])[]): string | null {
  if (listen.every((l) => l.length === 0)) return null;
  return (
    SCHLUESSEL.find((k) =>
      listen.every((l) => {
        const werte = l.map((r) => (istObjekt(r) ? r[k] : undefined));
        return werte.every((w) => (typeof w === 'string' && w !== '') || (typeof w === 'number' && w > 0)) && new Set(werte).size === l.length;
      }),
    ) ?? null
  );
}

function listeNachSchluessel(k: string, basis: readonly Obj[], lokal: readonly Obj[], server: readonly Obj[]): unknown[] {
  const inBasis = new Map(basis.map((r) => [r[k], r]));
  const inLokal = new Map(lokal.map((r) => [r[k], r]));
  const inServer = new Map(server.map((r) => [r[k], r]));
  const bleibt = (id: unknown) => {
    if (inLokal.has(id) && inServer.has(id)) return true;
    return !inBasis.has(id); // on one side only: an addition stays, a deletion counts
  };
  const zeile = (id: unknown): unknown => {
    const l = inLokal.get(id);
    const s = inServer.get(id);
    return l && s ? abgleichen(inBasis.get(id) ?? {}, l, s) : (l ?? s);
  };
  // Order: the server's, unless the user reordered rows here.
  const gemeinsam = (r: Obj) => inBasis.has(r[k]) && inLokal.has(r[k]);
  const umsortiert = !gleich(basis.filter(gemeinsam).map((r) => r[k]), lokal.filter(gemeinsam).map((r) => r[k]));
  const [fuehrend, andere] = umsortiert ? [lokal, server] : [server, lokal];
  const ids = fuehrend.map((r) => r[k]).filter(bleibt);
  const drin = new Set(ids);
  // Rows only the other side has go behind the row they follow there.
  andere.forEach((r, i) => {
    if (drin.has(r[k]) || !bleibt(r[k])) return;
    let davor = i - 1;
    while (davor >= 0 && !drin.has(andere[davor][k])) davor--;
    ids.splice(davor < 0 ? 0 : ids.indexOf(andere[davor][k]) + 1, 0, r[k]);
    drin.add(r[k]);
  });
  return ids.map(zeile);
}

// Row ids of keyless lists may be reassigned on every save, so they say nothing
// about whether a row is still the same.
const ohneId = (r: unknown): unknown => {
  if (!istObjekt(r) || !('id' in r)) return r;
  const { id: _id, ...rest } = r;
  return rest;
};

/** Index pairs of a longest common subsequence. */
function gemeinsameFolge(a: readonly unknown[], b: readonly unknown[]): [number, number][] {
  const x = a.map(ohneId);
  const y = b.map(ohneId);
  const laenge = Array.from({ length: x.length + 1 }, () => new Array<number>(y.length + 1).fill(0));
  for (let i = x.length - 1; i >= 0; i--) {
    for (let j = y.length - 1; j >= 0; j--) {
      laenge[i][j] = gleich(x[i], y[j]) ? laenge[i + 1][j + 1] + 1 : Math.max(laenge[i + 1][j], laenge[i][j + 1]);
    }
  }
  const paare: [number, number][] = [];
  for (let i = 0, j = 0; i < x.length && j < y.length; ) {
    if (gleich(x[i], y[j])) paare.push([i++, j++]);
    else if (laenge[i + 1][j] >= laenge[i][j + 1]) i++;
    else j++;
  }
  return paare;
}

// Lists without a key (free tables, special energies): a classic diff3. Rows
// unchanged on both sides are anchors; the stretches between them are merged.
function listeNachFolge(basis: readonly unknown[], lokal: readonly unknown[], server: readonly unknown[]): unknown[] {
  const zuLokal = new Map(gemeinsameFolge(basis, lokal));
  const zuServer = new Map(gemeinsameFolge(basis, server));
  const out: unknown[] = [];
  let b0 = 0;
  let l0 = 0;
  let s0 = 0;
  const abschnitt = (b1: number, l1: number, s1: number) => {
    const b = basis.slice(b0, b1);
    const l = lokal.slice(l0, l1);
    const s = server.slice(s0, s1);
    const lGleich = gleich(b.map(ohneId), l.map(ohneId));
    const sGleich = gleich(b.map(ohneId), s.map(ohneId));
    if (lGleich) out.push(...s);
    else if (sGleich) out.push(...l);
    else if (b.length <= l.length && b.length <= s.length) {
      // Both sides changed these rows, neither deleted one: merge the common
      // rows field by field, then keep what either side added after them.
      b.forEach((r, i) => out.push(abgleichen(r, l[i], s[i])));
      out.push(...s.slice(b.length));
      out.push(...l.slice(b.length).filter((r) => !s.slice(b.length).some((q) => gleich(ohneId(q), ohneId(r)))));
    } else {
      // A deletion met an edit and the rows can't be told apart. Losing typed
      // text is worse than a row coming back, so keep both sides' rows.
      out.push(...s.filter((r) => !b.some((q) => gleich(ohneId(q), ohneId(r)))));
      out.push(...l.filter((r) => ![...b, ...s].some((q) => gleich(ohneId(q), ohneId(r)))));
    }
  };
  for (let i = 0; i < basis.length; i++) {
    const l = zuLokal.get(i);
    const s = zuServer.get(i);
    if (l === undefined || s === undefined) continue;
    abschnitt(i, l, s);
    out.push(server[s]);
    [b0, l0, s0] = [i + 1, l + 1, s + 1];
  }
  abschnitt(basis.length, lokal.length, server.length);
  return out;
}

function zusammenfuehren(basis: unknown, lokal: unknown, server: unknown): unknown {
  if (gleich(lokal, server) || gleich(lokal, basis)) return server;
  if (gleich(server, basis)) return lokal;
  if (Array.isArray(lokal) && Array.isArray(server)) {
    const b = Array.isArray(basis) ? basis : [];
    const k = schluesselFuer([b, lokal, server]);
    return k ? listeNachSchluessel(k, b as Obj[], lokal as Obj[], server as Obj[]) : listeNachFolge(b, lokal, server);
  }
  if (istObjekt(lokal) && istObjekt(server)) {
    const b = istObjekt(basis) ? basis : {};
    const out: Obj = {};
    for (const k of new Set([...Object.keys(server), ...Object.keys(lokal)])) {
      const v = zusammenfuehren(b[k], lokal[k], server[k]);
      if (v !== undefined) out[k] = v;
    }
    return out;
  }
  return lokal;
}

/**
 * `server` with the edits that turned `basis` into `lokal` applied on top.
 * Everything unchanged for this client keeps its reference (`lokal` itself if
 * nothing changed), so a refetch redraws and resets only what has news.
 */
export function abgleichen<T>(basis: unknown, lokal: T, server: T): T {
  return mitAltenReferenzen(lokal, zusammenfuehren(basis, lokal, server)) as T;
}

function mitAltenReferenzen(alt: unknown, neu: unknown): unknown {
  if (alt === neu) return alt;
  if (Array.isArray(alt) && Array.isArray(neu)) {
    const k = schluesselFuer([alt, neu]);
    const altNach = k ? new Map((alt as Obj[]).map((r) => [r[k], r])) : null;
    const out = neu.map((r, i) => mitAltenReferenzen(altNach ? altNach.get((r as Obj)[k!]) : alt[i], r));
    return out.length === alt.length && out.every((r, i) => r === alt[i]) ? alt : out;
  }
  if (istObjekt(alt) && istObjekt(neu)) {
    const out: Obj = {};
    for (const k of Object.keys(neu)) out[k] = mitAltenReferenzen(alt[k], neu[k]);
    return gleich(Object.keys(alt).sort(), Object.keys(out).sort()) && Object.keys(out).every((k) => out[k] === alt[k]) ? alt : out;
  }
  return neu;
}

/**
 * The patch a dialog saves, reduced to what was changed in the dialog itself:
 * fields someone else changed while it was open keep their new value.
 */
export function patchAbgleichen<T extends object>(beimOeffnen: T, patch: Partial<T>, jetzt: T): Partial<T> {
  const out: Partial<T> = {};
  for (const k of Object.keys(patch) as (keyof T)[]) out[k] = abgleichen(beimOeffnen[k], patch[k], jetzt[k]) as T[keyof T];
  return out;
}

/** Body of a whole-block save: what the client started from and what it has now. */
export interface BlockSpeicherung<T = unknown> {
  basis: T;
  neu: T;
}

/** What a block route has to store: a { basis, neu } body merged into the stored state, a plain body as is. */
export function blockWert(body: unknown, aktuell: () => unknown): unknown {
  return istBlockSpeicherung(body) ? abgleichen<unknown>(body.basis, body.neu, aktuell()) : body;
}

export function istBlockSpeicherung(body: unknown): body is BlockSpeicherung {
  return istObjekt(body) && 'basis' in body && 'neu' in body && Object.keys(body).length === 2;
}
