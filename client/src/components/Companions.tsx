import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { BEGLEITER_ANLEGEN, COMPANION_TEMPLATES, MAX_COMPANIONS } from '@shared/companions';
import type { CompanionOf, CompanionRollsBy, CompanionSummary } from '@shared/companions';
import { apiDelete, apiGet, apiPost, apiPut } from '../api';
import { Dialog } from './Dialog';
import { useGeaendert } from './useGeaendert';

// Companions (Begleiter), docs/concepts/companions.md: the owner's list in the
// sheet sidebar, the „+ Begleiter" dialog, and the owner line on a companion's
// own sheet.

/** Sidebar block on an owner's sheet: one link per companion, plus „+ Begleiter". */
export function SidebarCompanions({
  ownerId,
  companions,
  canCreate: darfAnlegen,
}: {
  ownerId: number;
  companions: CompanionSummary[];
  canCreate: boolean;
}) {
  const [open, setOpen] = useState(false);
  const canCreate = BEGLEITER_ANLEGEN && darfAnlegen;
  if (companions.length === 0 && !canCreate) return null;
  return (
    <div className="side-block side-companions">
      <h4>Begleiter</h4>
      {companions.length > 0 && (
        <ul className="companion-list">
          {companions.map((c) => (
            <li key={c.id}>
              <Link to={`/charakter/${c.id}`}>{c.name}</Link>
            </li>
          ))}
        </ul>
      )}
      {canCreate && companions.length < MAX_COMPANIONS && (
        <button className="small" onClick={() => setOpen(true)}>
          + Begleiter
        </button>
      )}
      <CreateCompanionDialog open={open} ownerId={ownerId} onClose={() => setOpen(false)} />
    </div>
  );
}

function CreateCompanionDialog({ open, ownerId, onClose }: { open: boolean; ownerId: number; onClose: () => void }) {
  const navigate = useNavigate();
  const [name, setName] = useState('');
  const [template, setTemplate] = useState(COMPANION_TEMPLATES[0].key);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const geaendert = useGeaendert(open, [name, template]);

  const close = () => {
    setName('');
    setTemplate(COMPANION_TEMPLATES[0].key);
    setError(null);
    onClose();
  };

  const create = async () => {
    if (!name.trim() || busy) return;
    setBusy(true);
    setError(null);
    try {
      const r = await apiPost<{ id: number }>(`/api/characters/${ownerId}/companions`, { name: name.trim(), template });
      close();
      navigate(`/charakter/${r.id}`);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog
      open={open}
      onClose={close}
      title="Begleiter anlegen"
      geaendert={geaendert}
      footer={
        <>
          <button className="small" onClick={close}>
            Abbrechen
          </button>
          <button className="primary" disabled={!name.trim() || busy} onClick={() => void create()}>
            Anlegen
          </button>
        </>
      }
    >
      <div className="companion-form">
        <label>
          Name
          <input
            autoFocus
            maxLength={60}
            value={name}
            onChange={(e) => setName(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') void create();
            }}
          />
        </label>
        <fieldset>
          <legend>Vorlage</legend>
          {COMPANION_TEMPLATES.map((t) => (
            <label key={t.key} className="companion-template">
              <input type="radio" name="companion-template" checked={template === t.key} onChange={() => setTemplate(t.key)} />
              <span>
                <strong>{t.label}</strong>
                <span className="muted"> {t.hint}</span>
              </span>
            </label>
          ))}
        </fieldset>
        <p className="muted">
          Die Vorlage füllt nur den neuen Bogen vor. Ein Begleiter hat einen vollständigen eigenen Bogen, aber kein Geld und keine
          Schicksalspunkte. Würfe für Begleiter übernimmt in der Regel die Spielleitung.
        </p>
        {error && <p className="error">{error}</p>}
      </div>
    </Dialog>
  );
}

/** Header meta line on a companion's own sheet: whose companion it is, and for the GM a way to hand it on. */
export function CompanionOwnerLine({
  companionId,
  companion,
  isGm,
  onChanged,
}: {
  companionId: number;
  companion: CompanionOf;
  isGm: boolean;
  onChanged: () => void;
}) {
  const [choices, setChoices] = useState<{ id: number; name: string }[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const navigate = useNavigate();

  const remove = async () => {
    try {
      await apiDelete(`/api/characters/${companionId}`);
      navigate(companion.ownerId != null ? `/charakter/${companion.ownerId}` : '/charaktere');
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  };

  const setRollsBy = async (rollsBy: CompanionRollsBy) => {
    setError(null);
    try {
      await apiPut(`/api/characters/${companionId}/companion-rolls`, { rollsBy });
      onChanged();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  };

  const startChange = async () => {
    setError(null);
    try {
      setChoices(await apiGet<{ id: number; name: string }[]>('/api/admin/characters'));
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  };

  const change = async (ownerId: number) => {
    try {
      await apiPut(`/api/characters/${companionId}/companion-owner`, {
        ownerId,
      });
      setChoices(null);
      onChanged();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  };

  return (
    <>
      {companion.ownerId != null ? (
        <>
          Begleiter von <Link to={`/charakter/${companion.ownerId}`}>{companion.ownerName}</Link>
        </>
      ) : (
        'Begleiter ohne Besitzer (bei der Spielleitung)'
      )}
      {' · '}
      {isGm ? (
        <label className="companion-rolls" title="Wer für diesen Begleiter würfelt. Bei „Spielleitung“ hat der Spieler keine Würfel-Knöpfe auf dem Bogen.">
          Würfe:{' '}
          <select value={companion.rollsBy} onChange={(e) => void setRollsBy(e.target.value as CompanionRollsBy)}>
            <option value="gm">Spielleitung</option>
            <option value="player">Spieler</option>
          </select>
        </label>
      ) : (
        <span title="Legt die Spielleitung fest">Würfe: {companion.rollsBy === 'gm' ? 'Spielleitung' : 'Spieler'}</span>
      )}
      {isGm &&
        (choices ? (
          <>
            {' '}
            <select
              autoFocus
              value=""
              onChange={(e) => {
                if (e.target.value) void change(Number(e.target.value));
              }}
              onBlur={() => setChoices(null)}
            >
              <option value="">Neuer Besitzer…</option>
              {choices
                .filter((c) => c.id !== companion.ownerId)
                .map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
            </select>
          </>
        ) : (
          <>
            {' '}
            <button className="small" onClick={() => void startChange()} title="Begleiter an einen anderen Charakter übergeben">
              Besitzer ändern
            </button>
          </>
        ))}
      {isGm &&
        (confirmDelete ?
          <>
            {' '}
            <button className="small danger" onClick={() => void remove()} onBlur={() => setConfirmDelete(false)} autoFocus>
              Wirklich löschen?
            </button>
          </>
        : <>
            {' '}
            <button className="small" onClick={() => setConfirmDelete(true)} title="Begleiter samt Bogen und Gegenständen löschen">
              Löschen
            </button>
          </>)}
      {error && <span className="error"> {error}</span>}
    </>
  );
}
