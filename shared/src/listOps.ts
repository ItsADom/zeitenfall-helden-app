// Incremental saves for uid-keyed lists (abilities, Vorteile & Nachteile).
//
// Same reasoning as ItemOp (shared/src/items.ts): a whole-list PUT lets the
// later of two concurrent saves (GM and player on one sheet) silently
// overwrite the earlier one. An op carries ONE targeted change, so a save can
// only touch entries the sending client actually changed.

export type UidListOp<T, AddKey extends string> =
  | ({ op: 'add' } & { [K in AddKey]: T })
  | { op: 'remove'; uid: string }
  | { op: 'patch'; uid: string; patch: Partial<T> }
  | { op: 'reorder'; uids: string[] };

const sameField = (a: unknown, b: unknown): boolean =>
  Array.isArray(a) || Array.isArray(b) ? JSON.stringify(a ?? []) === JSON.stringify(b ?? []) : a === b;

// Ops that turn `prev` into `next`. Both are the SAME client's own states (the
// last server-confirmed one and the current one), never someone else's, so an
// entry this client never received appears in neither and can never be
// touched by the result. `addKey` names the payload field of an add op
// ('ability', 'vorteil', ...).
export function diffNachUid<T extends { uid: string }, AddKey extends string>(
  prev: readonly T[],
  next: readonly T[],
  patchKeys: readonly (keyof T)[],
  addKey: AddKey,
): UidListOp<T, AddKey>[] {
  const ops: UidListOp<T, AddKey>[] = [];
  const prevByUid = new Map(prev.map((a) => [a.uid, a]));
  const nextByUid = new Map(next.map((a) => [a.uid, a]));
  for (const a of prev) {
    if (!nextByUid.has(a.uid)) ops.push({ op: 'remove', uid: a.uid });
  }
  for (const a of next) {
    const old = prevByUid.get(a.uid);
    if (!old) {
      ops.push({ op: 'add', [addKey]: a } as UidListOp<T, AddKey>);
      continue;
    }
    const patch: Partial<T> = {};
    let changed = false;
    for (const k of patchKeys) {
      if (!sameField(old[k], a[k])) {
        patch[k] = a[k];
        changed = true;
      }
    }
    if (changed) ops.push({ op: 'patch', uid: a.uid, patch });
  }
  // Order is compared only among uids present in BOTH states; adds and
  // removes are already covered above.
  const commonPrev = prev.filter((a) => nextByUid.has(a.uid)).map((a) => a.uid);
  const commonNext = next.filter((a) => prevByUid.has(a.uid)).map((a) => a.uid);
  if (commonPrev.join(' ') !== commonNext.join(' ')) {
    ops.push({ op: 'reorder', uids: next.map((a) => a.uid) });
  }
  return ops;
}
