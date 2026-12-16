import { Dialog } from '../Dialog';

// Geheimes Easter Egg (Schwester-Ei zu Chaos-Modus/Kopfüber-Modus, App.tsx):
// „würfelgott" irgendwo in einer Chat-Nachricht öffnet dies, nur lokal bei
// der schreibenden Person (FeedColumn.tsx's send()). The image is
// server/data/easter-eggs/wuerfelgott.jpg (committed), served under /easter-eggs/
// (see server/src/index.ts).
export default function WuerfelgottDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  return (
    <Dialog
      open={open}
      onClose={onClose}
      title="Der Würfelgott erhört dich"
      footer={
        <button type="button" className="small" onClick={onClose}>
          Schließen
        </button>
      }
    >
      <img
        src="/easter-eggs/wuerfelgott.jpg"
        alt="Der Würfelgott"
        style={{ display: 'block', maxWidth: '100%', borderRadius: 'var(--radius-md)' }}
      />
    </Dialog>
  );
}
