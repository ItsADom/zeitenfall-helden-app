// Request helpers shared by the world map routers (router.ts, ebenen.ts):
// viewer resolution, the 404/403/400 answers and input parsing. Moved out of
// router.ts unchanged when the layer API got its own file.
import type { Request, Response } from 'express';
import { karteSichtbar } from 'shared';
import type { KartenBetrachter } from 'shared';
import type { SessionUser } from '../auth.js';
import { ladeKarte, ladeKartenBaum } from './daten.js';
import type { KarteZeile } from './daten.js';
import { betrachterFuer, gruppeAusAnfrage } from './zugriff.js';

export const GRENZEN = { name: 120, label: 120, titel: 200, text: 20000 } as const;

export const nutzer = (req: Request) => req.user as SessionUser;
export const istGmGesamt = (b: KartenBetrachter) => b.istGm && b.gruppeId === null;

export function nichtGefunden(res: Response, was = 'Nicht gefunden'): void {
  res.status(404).json({ error: was });
}
export function verboten(res: Response): void {
  res.status(403).json({ error: 'Keine Berechtigung' });
}
export function ungueltig(res: Response, error: string): void {
  res.status(400).json({ error });
}

/** Viewer for this request; answers 404 itself and returns null when there is none. */
export function betrachter(req: Request, res: Response): KartenBetrachter | null {
  const b = betrachterFuer(nutzer(req), gruppeAusAnfrage(req.query.gruppe));
  if (!b) nichtGefunden(res);
  return b;
}

export function idParam(v: unknown): number | null {
  return typeof v === 'string' && /^\d{1,10}$/.test(v) ? Number(v) : null;
}

/** Trimmed text within a limit; undefined = field absent; null = invalid. */
export function textFeld(v: unknown, max: number, pflicht: boolean): string | undefined | null {
  if (v === undefined) return pflicht ? null : undefined;
  if (typeof v !== 'string') return null;
  const t = v.trim();
  if (t.length > max || (pflicht && !t)) return null;
  return t;
}

export function koordinate(v: unknown, max: number): number | null {
  if (typeof v !== 'number' || !Number.isFinite(v)) return null;
  if (v < 0 || (max > 0 && v > max)) return null;
  return v;
}

/**
 * The map, if this viewer may see it (phase 2: the chain of places above a
 * sub-map decides, see karteSichtbar). Every route that touches a map or
 * something on it goes through here; undefined = answer 404.
 */
export function sichtbareKarte(id: number | null | undefined, b: KartenBetrachter): KarteZeile | undefined {
  if (id === null || id === undefined) return undefined;
  const karte = ladeKarte(id);
  return karte && karteSichtbar(id, ladeKartenBaum(), b) ? karte : undefined;
}
