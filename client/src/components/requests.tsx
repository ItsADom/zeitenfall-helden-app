import { createContext, useContext } from 'react';
import { apiGet } from '../api';
import { useGeteilt } from '../live/useGeteilt';

// Offene Gruppen-Anfragen selbst angelegter Charaktere. EINE Quelle für das
// Navigations-Abzeichen (Anzahl) und die „Offene Anfragen"-Liste in der
// Verwaltung — so aktualisiert sich das Abzeichen mit, wenn dort freigegeben oder
// abgelehnt wird. Nur für Spielleitung/Verwaltung befüllt (sonst antwortet der
// Server mit 403); für alle anderen bleibt die Liste leer.
export interface GroupRequest {
  characterId: number;
  name: string;
  ownerUserId: number;
  ownerName: string;
  requestedGroupId: number;
  requestedGroupName: string;
  requestedAt: number | null;
}

interface RequestsCtxValue {
  requests: GroupRequest[];
  refresh: () => void;
}
const RequestsCtx = createContext<RequestsCtxValue | null>(null);

const KEINE: GroupRequest[] = [];

export function RequestsProvider({ enabled, children }: { enabled: boolean; children: React.ReactNode }) {
  const { daten, nachladen } = useGeteilt<{ requests: GroupRequest[] }>({
    schluessel: enabled ? 'anfragen' : null,
    themen: enabled ? ['anfragen'] : [],
    laden: () => apiGet('/api/admin/requests'),
  });
  const requests = daten?.requests ?? KEINE;

  return <RequestsCtx.Provider value={{ requests, refresh: nachladen }}>{children}</RequestsCtx.Provider>;
}

export function usePendingRequests(): RequestsCtxValue {
  return useContext(RequestsCtx) ?? { requests: [], refresh: () => {} };
}

// Kleines Zahl-Abzeichen für den „Kataloge & Nutzer"-Eintrag in der Kopfleiste.
export function PendingBadge() {
  const { requests } = usePendingRequests();
  if (requests.length === 0) return null;
  return (
    <span className="nav-badge" title={`${requests.length} offene Charakter-Anfrage(n)`}>
      {requests.length}
    </span>
  );
}
