import { useCallback, useEffect, useRef, useState } from 'react';
import { apiDelete, apiGet } from '../api';
import { skaliereBild } from '../wiki/bildUpload';
import { ConfirmDeleteButton } from './ConfirmDeleteButton';
import { Dialog } from './Dialog';
import { useReadOnly } from './displayMode';
import { ImageLightbox } from './ImageLightbox';

// Haus-Galerie: mehrere Bilder pro Haus (Grundrisse, Referenzfotos). Gleiche
// flache Rechte wie die Häuser selbst: jedes Gruppenmitglied lädt hoch, sieht
// und löscht. Hochladen wie im Wiki (skaliereBild, 1600 px, JPEG) — nur die
// Adresse ist eine andere.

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
  houseId,
  houseName,
}: {
  open: boolean;
  onClose: () => void;
  groupId: number;
  houseId: number;
  houseName: string;
}) {
  const ro = useReadOnly();
  const [bilder, setBilder] = useState<HausBild[]>([]);
  const [geladen, setGeladen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [fehler, setFehler] = useState('');
  const [gross, setGross] = useState<number | null>(null);
  const dateiRef = useRef<HTMLInputElement>(null);
  const basis = `/api/groups/${groupId}/houses/${houseId}/images`;

  const laden = useCallback(() => {
    return apiGet<{ bilder: HausBild[] }>(basis)
      .then((d) => setBilder(d.bilder))
      .catch(() => setBilder([]))
      .finally(() => setGeladen(true));
  }, [basis]);

  // Antwort gehört zu (groupId, houseId): beim Wechsel oder Schließen wird eine
  // späte Antwort des alten Hauses verworfen.
  useEffect(() => {
    if (!open) return;
    let aktuell = true;
    setGeladen(false);
    setBilder([]);
    setFehler('');
    setGross(null);
    apiGet<{ bilder: HausBild[] }>(basis)
      .then((d) => aktuell && setBilder(d.bilder))
      .catch(() => aktuell && setBilder([]))
      .finally(() => aktuell && setGeladen(true));
    return () => {
      aktuell = false;
    };
  }, [open, basis]);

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

  const lightboxBilder = bilder.map((b) => ({ src: `${basis}/${encodeURIComponent(b.slug)}`, label: b.titel }));

  return (
    <>
      <Dialog
        open={open}
        onClose={onClose}
        title={`Bilder: ${houseName}`}
        wide
        footer={
          <>
            {!ro && (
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
        {fehler && <p className="error">{fehler}</p>}
        {geladen && bilder.length === 0 ? (
          <p className="muted">Noch keine Bilder bei diesem Haus. Grundrisse und Referenzfotos lassen sich hier ablegen.</p>
        ) : (
          <ul className="house-gallery">
            {bilder.map((b, i) => (
              <li key={b.slug} className="house-gallery-tile">
                <div className="house-gallery-head">
                  <span className="house-gallery-name" title={b.titel}>
                    {b.titel}
                  </span>
                  {!ro && <ConfirmDeleteButton title="Bild löschen" onConfirm={() => void entfernen(b)} />}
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
        />
      )}
    </>
  );
}
