// The released changelog entries, from the server: importing the texts
// (shared/src/changelog.ts) would put them, drafts included, into the public
// script. shared/test/clientChangelog.test.ts guards that.
import { useEffect, useState } from 'react';
import type { ChangelogAntwort } from '@shared/changelogFormat';
import { apiGet } from './api';

export { changelogGroups } from '@shared/changelogFormat';

/** `nurNeueste`: just the latest entry, for the start page. */
export function useChangelog(nurNeueste = false): { daten: ChangelogAntwort | null; fehler: boolean } {
  const [daten, setDaten] = useState<ChangelogAntwort | null>(null);
  const [fehler, setFehler] = useState(false);
  useEffect(() => {
    let aktuell = true;
    apiGet<ChangelogAntwort>(`/api/changelog${nurNeueste ? '?neueste=1' : ''}`)
      .then((d) => aktuell && setDaten(d))
      .catch(() => aktuell && setFehler(true));
    return () => {
      aktuell = false;
    };
  }, [nurNeueste]);
  return { daten, fehler };
}
