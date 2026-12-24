// The last route of the travel calculator, kept in this browser: one per user
// and map, because waypoints are pixels of that map's image.
import { REISEMODI } from 'shared';
import type { EtappenPlan, Wegpunkt } from './Reise';

export interface Route {
  etappen: EtappenPlan[];
  rastAlle: number;
}

const LEER: Route = { etappen: [], rastAlle: 0 };
const schluessel = (userId: number, karteId: number) => `weltkarte.route.${userId}.${karteId}`;

const istZahl = (v: unknown, min: number, max = Infinity): v is number =>
  typeof v === 'number' && Number.isFinite(v) && v >= min && v <= max;

function istWegpunkt(v: unknown): v is Wegpunkt {
  const p = v as Wegpunkt | null;
  return !!p && istZahl(p.x, -Infinity) && istZahl(p.y, -Infinity) && (p.ortId === undefined || Number.isInteger(p.ortId));
}

function istEtappe(v: unknown): v is EtappenPlan {
  const e = v as EtappenPlan | null;
  return (
    !!e &&
    Array.isArray(e.punkte) &&
    e.punkte.every(istWegpunkt) &&
    REISEMODI.some((m) => m.key === e.modus) &&
    istZahl(e.kmh, 0) &&
    istZahl(e.stundenProTag, 1, 24) &&
    istZahl(e.gelaende, 0) &&
    (e.kmHand === null || istZahl(e.kmHand, 0))
  );
}

/** The saved route, or an empty one if there is none (or it is unreadable). */
export function ladeRoute(userId: number, karteId: number | null): Route {
  if (karteId === null) return LEER;
  try {
    const r = JSON.parse(localStorage.getItem(schluessel(userId, karteId)) ?? 'null') as Route | null;
    if (!r || !Array.isArray(r.etappen) || !r.etappen.every(istEtappe) || !istZahl(r.rastAlle, 0)) return LEER;
    return { etappen: r.etappen, rastAlle: r.rastAlle };
  } catch {
    return LEER;
  }
}

export function merkeRoute(userId: number, karteId: number, r: Route): void {
  try {
    localStorage.setItem(schluessel(userId, karteId), JSON.stringify(r));
  } catch {
    // private mode: the route lives as long as the page
  }
}
