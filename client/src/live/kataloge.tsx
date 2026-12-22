// The catalogs (talents, languages, currencies, …): the largest answer of the
// API and one that hardly ever changes. Loaded once, by the first page that
// needs them, and kept until logout; the `kataloge` topic keeps them current.
import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { apiGet } from '../api';
import type { Catalogs } from '../components/charSheet';
import { useGeteilt } from './useGeteilt';

const Ctx = createContext<{ kataloge: Catalogs | null; anfordern: () => void }>({ kataloge: null, anfordern: () => {} });

export function KatalogeProvider({ children }: { children: ReactNode }) {
  const [gebraucht, setGebraucht] = useState(false);
  const { daten, fehler, nachladen } = useGeteilt<Catalogs>({
    schluessel: gebraucht ? 'kataloge' : null,
    themen: gebraucht ? ['kataloge'] : [],
    laden: () => apiGet<Catalogs>('/api/catalogs'),
  });
  const wert = useMemo(
    () => ({
      kataloge: daten,
      anfordern: () => {
        setGebraucht(true);
        if (fehler) void nachladen(); // the next page tries again
      },
    }),
    [daten, fehler, nachladen],
  );
  return <Ctx.Provider value={wert}>{children}</Ctx.Provider>;
}

/** The catalogs; null while loading. */
export function useKataloge(): Catalogs | null {
  const { kataloge, anfordern } = useContext(Ctx);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(anfordern, []); // once per page, not again on every error
  return kataloge;
}
