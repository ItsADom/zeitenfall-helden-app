// What the Wartung tab shows about the server's own backups (server/src/backup.ts).

/** Result of checking one freshly written backup file. */
export interface SicherungsPruefung {
  /** File name only (helden-2026-12-18.db), never a path. */
  datei: string;
  /** Unix milliseconds of the check. */
  zeit: number;
  /** false: integrity_check failed or the file could not be opened; kept as `<datei>.defekt`. */
  ok: boolean;
  /** First lines of integrity_check when it failed, or the error text. */
  meldung: string;
  /** Rows reported by PRAGMA foreign_key_check. A warning, not a failure (see backup.ts). */
  fkVerstoesse: number;
}

/** One backup series (helden.db daily, helden-assets.db weekly). */
export interface SicherungsReihe {
  prefix: string;
  intervalHours: number;
  keep: number;
  /** Backup files present now, newest first. */
  dateien: { datei: string; bytes: number }[];
  /** Files set aside as broken (`*.defekt`), newest first. */
  defekt: string[];
  /** The last check of this series, or null if none ran yet. */
  letztePruefung: SicherungsPruefung | null;
}

/** GET /api/admin/backups */
export interface SicherungsStatus {
  reihen: SicherungsReihe[];
}

// --- Orphan image sweep (server/src/assets/sweep.ts) ---

/**
 * How one sweep run ended:
 *  - 'aufgeraeumt': ran; orphans (if any) went into quarantine
 *  - 'paar':        skipped, helden.db and helden-assets.db do not belong together
 *  - 'gebremst':    skipped, it would have orphaned implausibly many owners at once
 *  - 'fehler':      threw; nothing was moved
 */
export type AufraeumArt = 'aufgeraeumt' | 'paar' | 'gebremst' | 'fehler';

export interface AufraeumLauf {
  /** Unix milliseconds. */
  zeit: number;
  art: AufraeumArt;
  /** Owners whose images went into quarantine (or would have, when skipped). At most 50 listed. */
  verwaist: { ownerType: string; ownerId: number }[];
  /** All orphaned owners, even beyond the 50 listed. */
  verwaistAnzahl: number;
  /** Owners that have images at all, across every owner type. */
  besitzerGesamt: number;
  /** Images moved into quarantine by this run. */
  bilderVerschoben: number;
  /** Images deleted for good by this run (past the quarantine period). */
  endgueltigGeloescht: number;
  /** Why it was skipped or failed; '' otherwise. */
  meldung: string;
}

export interface QuarantaeneEintrag {
  ownerType: string;
  ownerId: number;
  bilder: number;
  bytes: number;
  /** Unix milliseconds: when these images went into quarantine. */
  seit: number;
}

/** GET /api/admin/bilder-aufraeumen */
export interface BilderAufraeumStatus {
  /** Do the two database files belong together right now? null: image file not available. */
  paarOk: boolean | null;
  paarMeldung: string;
  letzterLauf: AufraeumLauf | null;
  bilder: number;
  quarantaeneTage: number;
  quarantaene: QuarantaeneEintrag[];
}
