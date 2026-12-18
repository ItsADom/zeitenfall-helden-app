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
