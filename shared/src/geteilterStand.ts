// The client's copy of data that several people may edit at the same time:
// loading, local edits, saving and merging for ONE key (a character sheet, a
// group page ...). Every such page uses it through useGeteilt
// (client/src/live/useGeteilt.ts); it lives here, without React, so that the
// order of loads, saves and edits can be tested.
//
//   basis   last state known to be on the server
//   lokal   what is shown: basis plus edits that are not saved yet
//
// Whenever the server's state comes in (a load or the answer to a save),
// `lokal` is merged with it (abgleichen) in the same step as `basis` moves.
import { abgleichen, gleich } from './abgleich.js';

/** One separately saved part of the data. */
export interface Teil<T, P = unknown> {
  /** Unique within the data; edits of the same part are saved together. */
  name: string;
  lese: (daten: T) => P;
  schreibe: (daten: T, wert: P) => T;
  /** Saves the difference between `basis` and `neu`; resolves to what the server holds afterwards. */
  sende: (basis: P, neu: P) => Promise<P>;
}

export type SpeicherStatus = { art: 'ruhig' } | { art: 'laeuft' } | { art: 'gespeichert'; um: Date } | { art: 'fehler'; text: string };

export interface StandOptionen<T> {
  laden: () => Promise<T>;
  /** Called after every change of data, error or save status. */
  beiAenderung: () => void;
  /** Pause after the last edit before saving, in ms. */
  verzug?: number;
  /** Pause before a failed save is tried again, in ms. */
  erneutNach?: number;
  /** Errors that repeating won't fix (the server said no). */
  endgueltig?: (e: unknown) => boolean;
  /**
   * What a loaded state is of, where the server decides it: a character's
   * address stays the same when another of its forms becomes active. States of
   * different things are never merged.
   */
  kennung?: (daten: T) => unknown;
  /** Load errors that mean "no longer accessible": drop the data and show them. */
  zugriffWeg?: (e: unknown) => boolean;
}

export class GeteilterStand<T> {
  daten: T | null = null;
  fehler: unknown = null;
  status: SpeicherStatus = { art: 'ruhig' };

  private basis: T | null = null;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  private offen = new Map<string, Teil<T, any>>();
  private timer: ReturnType<typeof setTimeout> | undefined;
  private speichernd: Promise<void> | null = null;
  private ladend: Promise<void> | null = null;
  private nochmalLaden = false;
  /** Counts save starts and ends: a load overlapping one may carry the state from before it. */
  private speicherung = 0;
  private beendet = false;

  constructor(private readonly opt: StandOptionen<T>) {}

  /** Fetches the server's state and merges it in. Calls during a running load lead to one more load. */
  laden(): Promise<void> {
    if (this.ladend) {
      this.nochmalLaden = true;
      return this.ladend;
    }
    this.ladend = this.ladeSchleife().finally(() => {
      this.ladend = null;
    });
    return this.ladend;
  }

  private async ladeSchleife(): Promise<void> {
    do {
      this.nochmalLaden = false;
      if (this.speichernd) await this.speichernd;
      const vorher = this.speicherung;
      let neu: T;
      try {
        neu = await this.opt.laden();
      } catch (e) {
        if (this.beendet) return;
        // A failed refresh keeps what is shown, unless access is gone.
        if (this.daten === null || this.opt.zugriffWeg?.(e)) {
          this.daten = null;
          this.basis = null;
          this.offen.clear();
          this.fehler = e;
          this.opt.beiAenderung();
        }
        continue;
      }
      if (this.beendet) return;
      if (vorher !== this.speicherung) {
        this.nochmalLaden = true;
        continue;
      }
      const alt = this.daten;
      if (alt !== null && this.opt.kennung && this.opt.kennung(alt) !== this.opt.kennung(neu)) {
        // Open edits belong to the old one: save them there, then start afresh.
        await this.sichern();
        this.offen.clear();
        if (this.beendet) return;
        this.daten = null;
        this.nochmalLaden = true; // parts both share (items) may just have changed
      }
      this.daten = this.daten === null ? neu : abgleichen(this.basis, this.daten, neu);
      this.basis = neu;
      const hatteFehler = this.fehler !== null;
      this.fehler = null;
      if (this.daten !== alt || hatteFehler) this.opt.beiAenderung();
    } while (this.nochmalLaden && !this.beendet);
  }

  /**
   * Edits a part and saves it after the pause. `gezeigt` is the data the new
   * value was computed from (what was on screen): if something arrived since,
   * only the difference is applied.
   */
  setze<P>(teil: Teil<T, P>, wert: P, gezeigt?: T | null): void {
    if (this.daten === null) return;
    const jetzt = teil.lese(this.daten);
    const ausgang = gezeigt == null ? jetzt : teil.lese(gezeigt);
    this.daten = teil.schreibe(this.daten, ausgang === jetzt ? wert : abgleichen(ausgang, wert, jetzt));
    this.offen.set(teil.name, teil);
    this.plane(this.opt.verzug ?? 1200);
    this.opt.beiAenderung();
  }

  /** Takes over a part the server just answered with (own request, e.g. a move). */
  uebernimm<P>(teil: Pick<Teil<T, P>, 'lese' | 'schreibe'>, wert: P): void {
    if (this.daten === null || this.basis === null) return;
    this.speicherung++; // a load already under way predates this answer
    this.daten = teil.schreibe(this.daten, abgleichen(teil.lese(this.basis), teil.lese(this.daten), wert));
    this.basis = teil.schreibe(this.basis, wert);
    this.opt.beiAenderung();
  }

  hatOffenes(): boolean {
    return this.offen.size > 0 || this.speichernd !== null;
  }

  /** Saves everything still open now. */
  async sichern(): Promise<void> {
    clearTimeout(this.timer);
    while (this.speichernd) await this.speichernd;
    if (this.offen.size === 0) return;
    this.speichernd = this.speichereOffenes().finally(() => {
      this.speichernd = null;
    });
    return this.speichernd;
  }

  /** The page moves on: save what is open, then ignore everything. */
  beenden(): void {
    void this.sichern();
    this.beendet = true;
  }

  private plane(ms: number): void {
    clearTimeout(this.timer);
    this.timer = setTimeout(() => void this.sichern(), ms);
  }

  private async speichereOffenes(): Promise<void> {
    const teile = [...this.offen.values()];
    this.offen.clear();
    this.speicherung++;
    this.status = { art: 'laeuft' };
    this.opt.beiAenderung();
    let fehler: unknown = null;
    let erneut = false;
    for (const teil of teile) {
      if (this.daten === null || this.basis === null) break;
      const basis = teil.lese(this.basis);
      const gesendet = teil.lese(this.daten);
      if (gleich(basis, gesendet)) continue;
      try {
        const wert = await teil.sende(basis, gesendet);
        if (this.daten === null || this.basis === null) break;
        this.basis = teil.schreibe(this.basis, wert);
        // Edits made while the request ran are the difference to what was sent.
        this.daten = teil.schreibe(this.daten, abgleichen(gesendet, teil.lese(this.daten), wert));
      } catch (e) {
        fehler = e;
        // Stays open: the next edit tries again, a network failure retries by itself.
        if (!this.offen.has(teil.name)) this.offen.set(teil.name, teil);
        if (!this.opt.endgueltig?.(e)) erneut = true;
      }
    }
    this.speicherung++;
    this.status = fehler === null ? { art: 'gespeichert', um: new Date() } : { art: 'fehler', text: fehler instanceof Error ? fehler.message : String(fehler) };
    if (erneut && !this.beendet) this.plane(this.opt.erneutNach ?? 5000);
    this.opt.beiAenderung();
  }
}
