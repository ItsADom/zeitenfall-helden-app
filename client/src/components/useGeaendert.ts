import { useLayoutEffect, useState } from 'react';

/**
 * Has a dialog's draft changed since it was opened? For <Dialog geaendert>.
 * `ausgang` are the dependencies of the dialog's own seeding effect: whenever
 * that refills the fields, the comparison starts afresh. That effect has to be
 * a useLayoutEffect too: its updates and `setRunde` below then land in the same
 * render, so the snapshot is taken from the refilled fields, not the old ones.
 * `entwurf` must be plain JSON data (a File or Set needs converting).
 */
export function useGeaendert(offen: boolean, entwurf: unknown, ausgang: readonly unknown[] = []): boolean {
  const jetzt = JSON.stringify(entwurf);
  const [runde, setRunde] = useState(0);
  const [start, setStart] = useState(jetzt);
  useLayoutEffect(() => {
    if (offen) setRunde((r) => r + 1);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [offen, ...ausgang]);
  useLayoutEffect(() => {
    setStart(jetzt);
    // Only a new round takes a snapshot, not every edit.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [runde]);
  return offen && jetzt !== start;
}
