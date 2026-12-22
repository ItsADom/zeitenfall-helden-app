// Live updates for the open map (topic `karte`, server/src/weltkarte/live.ts):
// refetches when the map, its places or its layers change for this view.
import { useLive as useThemen } from '../live/useGeteilt';
import type { Ansicht } from './api';

export function useLive(karteId: number | null, ansicht: Ansicht | undefined, nachladen: () => void): void {
  useThemen(karteId === null || ansicht === undefined ? [] : [ansicht === null ? `karte:${karteId}` : `karte:${karteId}:${ansicht}`], nachladen);
}
