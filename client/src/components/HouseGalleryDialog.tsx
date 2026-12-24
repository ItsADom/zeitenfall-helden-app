import { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { useLive } from '../live/useGeteilt';
import { apiDelete, apiGet, apiPost, apiPut } from '../api';
import { skaliereBild } from '../wiki/bildUpload';
import { ConfirmDeleteButton } from './ConfirmDeleteButton';
import { Dialog } from './Dialog';
import { ImageLightbox } from './ImageLightbox';

// Haus-Galerie: mehrere Bilder pro Haus (Grundrisse, Referenzfotos). Gleiche
// flache Rechte wie die Häuser selbst: jedes Gruppenmitglied lädt hoch, sieht
// und löscht. Hochladen wie im Wiki (skaliereBild, 1600 px, JPEG) — nur die
// Adresse ist eine andere. Hängt bewusst NICHT am Anzeigemodus: der Dialog ist
// schon die bewusste Handlung, ein zusätzliches Aufschließen bringt nichts.
// Geöffnet über „Galerie" neben „Häuser verwalten" (Group.tsx); welches Haus,
// wählt der Dialog selbst, Vorgabe ist das im Gruppeninventar betrachtete.

interface HausBild {
  slug: string;
  titel: string;
  breite: number;
  hoehe: number;
  uploaderName: string;
}

async function ladeHochHaus(groupId: number, houseId: number, blob: Blob, titel: string): Promise<void> {
  const res = await fetch(`/api/groups/${groupId}/houses/${houseId}/images?${new URLSearchParams({ titel })}`, {
    method: 'POST',
    headers: { 'Content-Type': 'image/jpeg' },
    body: blob,
    credentials: 'same-origin',
  });
  if (!res.ok) {
    const koerper = (await res.json().catch(() => ({}))) as { error?: string };
    throw new Error(koerper.error ?? 'Hochladen fehlgeschlagen');
  }
}

export function HouseGalleryDialog({
  open,
  onClose,
  groupId,
  houseIds,
  initialHouse,
  isGm = false,
}: {
  open: boolean;
  onClose: () => void;
  groupId: number;
  /** Haus-Name -> group_houses.id; nur Häuser mit id haben eine Galerie. */
  houseIds: Record<string, number>;
  initialHouse?: string | null;
  isGm?: boolean;
}) {
  const hausNamen = Object.keys(houseIds).sort((a, b) => a.localeCompare(b, 'de'));
  const [hausWahl, setHausWahl] = useState(initialHouse ?? '');
  const houseName = hausWahl in houseIds ? hausWahl : (hausNamen[0] ?? '');
  const houseId = houseIds[houseName];
  const [bilder, setBilder] = useState<HausBild[]>([]);
  const [geladen, setGeladen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [fehler, setFehler] = useState('');
  const [gross, setGross] = useState<number | null>(null);
  // Welches Bild gerade umbenannt wird (Slug) und der Entwurf des neuen Namens.
  const [benenne, setBenenne] = useState<{ slug: string; text: string } | null>(null);
  // Auf den Tisch legen: Zustand je Bild-Slug, damit ein Wechsel im Lightbox den Hinweis nicht mitnimmt.
  const [tischBusy, setTischBusy] = useState(false);
  const [tischHinweis, setTischHinweis] = useState<{ slug: string; text: string; fehler: boolean; link?: boolean } | null>(null);
  const [tischVerborgen, setTischVerborgen] = useState(false);
  const dateiRef = useRef<HTMLInputElement>(null);
  const basis = `/api/groups/${groupId}/houses/${houseId ?? 0}/images`;

  const laden = useCallback(() => {
    return apiGet<{ bilder: HausBild[] }>(basis)
      .then((d) => setBilder(d.bilder))
      .catch(() => setBilder([]))
      .finally(() => setGeladen(true));
  }, [basis]);

  // Antwort gehört zu (groupId, houseId): beim Wechsel oder Schließen wird eine
  // späte Antwort des alten Hauses verworfen.
  useEffect(() => {
    if (!open || houseId === undefined) return;
    let aktuell = true;
    setGeladen(false);
    setBilder([]);
    setFehler('');
    setGross(null);
    setBenenne(null);
    apiGet<{ bilder: HausBild[] }>(basis)
      .then((d) => aktuell && setBilder(d.bilder))
      .catch(() => aktuell && setBilder([]))
      .finally(() => aktuell && setGeladen(true));
    return () => {
      aktuell = false;
    };
  }, [open, basis, houseId]);

  useLive(open && houseId !== undefined ? [`gruppe:${groupId}`] : [], () => void laden());

  const hochladen = async (dateien: File[]) => {
    setFehler('');
    setBusy(true);
    try {
      for (const datei of dateien) {
        const skaliert = await skaliereBild(datei);
        const titel = datei.name.replace(/\.[^.]+$/, '').slice(0, 120) || 'Bild';
        await ladeHochHaus(groupId, houseId, skaliert.blob, titel);
      }
    } catch (e) {
      setFehler(e instanceof Error ? e.message : 'Hochladen fehlgeschlagen');
    } finally {
      await laden();
      setBusy(false);
      if (dateiRef.current) dateiRef.current.value = '';
    }
  };

  const entfernen = async (b: HausBild) => {
    setFehler('');
    try {
      await apiDelete(`${basis}/${encodeURIComponent(b.slug)}`);
      await laden();
    } catch {
      setFehler('Das Bild konnte nicht entfernt werden.');
    }
  };

  const umbenennen = async () => {
    if (!benenne) return;
    const titel = benenne.text.trim();
    const alt = bilder.find((b) => b.slug === benenne.slug);
    setBenenne(null);
    if (!alt || !titel || titel === alt.titel) return;
    setFehler('');
    try {
      await apiPut(`${basis}/${encodeURIComponent(benenne.slug)}`, { titel });
      await laden();
    } catch {
      setFehler('Das Bild konnte nicht umbenannt werden.');
    }
  };

  const aufDenTisch = async (b: HausBild) => {
    setTischBusy(true);
    setTischHinweis(null);
    try {
      await apiPost(`${basis}/${encodeURIComponent(b.slug)}/to-table`, { hidden: isGm && tischVerborgen });
      setTischHinweis({ slug: b.slug, text: isGm && tischVerborgen ? 'Verborgen auf den Tisch gelegt' : 'Auf den Tisch gelegt', fehler: false, link: true });
    } catch (e) {
      setTischHinweis({ slug: b.slug, text: e instanceof Error ? e.message : 'Fehlgeschlagen', fehler: true });
    } finally {
      setTischBusy(false);
    }
  };

  const lightboxBilder = bilder.map((b) => ({ src: `${basis}/${encodeURIComponent(b.slug)}`, label: b.titel }));

  return (
    <>
      <Dialog
        open={open}
        onClose={onClose}
        title={houseName ? `Galerie: ${houseName}` : 'Galerie'}
        wide
        footer={
          <>
            {houseId !== undefined && (
              <button type="button" className="small" disabled={busy} onClick={() => dateiRef.current?.click()}>
                {busy ? 'Lade hoch…' : '+ Bild hochladen'}
              </button>
            )}
            <button type="button" className="primary" onClick={onClose}>
              Schließen
            </button>
            <input
              ref={dateiRef}
              type="file"
              accept="image/*"
              multiple
              style={{ display: 'none' }}
              onChange={(e) => {
                const f = [...(e.target.files ?? [])];
                if (f.length) void hochladen(f);
              }}
            />
          </>
        }
      >
        {hausNamen.length > 1 && (
          <select className="house-gallery-haus" value={houseName} onChange={(e) => setHausWahl(e.target.value)} title="Haus wählen">
            {hausNamen.map((h) => (
              <option key={h} value={h}>
                {h}
              </option>
            ))}
          </select>
        )}
        {fehler && <p className="error">{fehler}</p>}
        {houseId === undefined ? (
          <p className="muted">Noch kein Haus angelegt. Häuser lassen sich über „Häuser verwalten“ anlegen.</p>
        ) : geladen && bilder.length === 0 ? (
          <p className="muted">Noch keine Bilder bei diesem Haus. Grundrisse und Referenzfotos lassen sich hier ablegen.</p>
        ) : (
          <ul className="house-gallery">
            {bilder.map((b, i) => (
              <li key={b.slug} className="house-gallery-tile">
                <div className="house-gallery-head">
                  {benenne?.slug === b.slug ? (
                    <input
                      className="house-gallery-rename"
                      autoFocus
                      value={benenne.text}
                      maxLength={120}
                      onChange={(e) => setBenenne({ slug: b.slug, text: e.target.value })}
                      onBlur={() => void umbenennen()}
                      onKeyDown={(e) => {
                        // Escape/Enter betreffen nur das Feld, nicht den Dialog darunter.
                        if (e.key === 'Enter') e.currentTarget.blur();
                        else if (e.key === 'Escape') {
                          e.stopPropagation();
                          setBenenne(null);
                        }
                      }}
                    />
                  ) : (
                    <span className="house-gallery-name" title={b.titel}>
                      {b.titel}
                    </span>
                  )}
                  {benenne?.slug !== b.slug && (
                    <button
                      type="button"
                      className="small house-gallery-edit"
                      title="Umbenennen"
                      onClick={() => setBenenne({ slug: b.slug, text: b.titel })}
                    >
                      ✎
                    </button>
                  )}
                  <ConfirmDeleteButton title="Bild löschen" onConfirm={() => void entfernen(b)} />
                </div>
                <button type="button" className="house-gallery-thumb" onClick={() => setGross(i)} title="Vergrößern">
                  <img src={`${basis}/${encodeURIComponent(b.slug)}`} alt={b.titel} loading="lazy" />
                </button>
              </li>
            ))}
          </ul>
        )}
      </Dialog>
      {open && gross !== null && lightboxBilder.length > 0 && (
        <ImageLightbox
          bilder={lightboxBilder}
          index={Math.min(gross, lightboxBilder.length - 1)}
          onIndex={setGross}
          onClose={() => setGross(null)}
          aktionen={(i) => {
            const b = bilder[i];
            if (!b) return null;
            const hinweis = tischHinweis?.slug === b.slug ? tischHinweis : null;
            return (
              <>
                {hinweis && (
                  <span className={`img-lightbox-hinweis${hinweis.fehler ? ' img-lightbox-hinweis--fehler' : ''}`}>
                    {hinweis.text}
                    {hinweis.link && (
                      <>
                        {' '}
                        <Link to={`/gruppe/${groupId}/tisch`}>Zum Tisch</Link>
                      </>
                    )}
                  </span>
                )}
                {isGm && (
                  <label className="img-lightbox-verborgen" title="Nur die Spielleitung sieht das Bild, bis es aufgedeckt wird">
                    <input type="checkbox" checked={tischVerborgen} onChange={(e) => setTischVerborgen(e.target.checked)} />
                    verborgen
                  </label>
                )}
                <button type="button" className="small" disabled={tischBusy} onClick={() => void aufDenTisch(b)}>
                  Auf den Tisch legen
                </button>
              </>
            );
          }}
        />
      )}
    </>
  );
}
