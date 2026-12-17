// Markiert eine Zelle als bonusiert: nur eine Farbe + ein Tooltip, das die
// Quellen nennt (getragene Gegenstände, Vorteile & Nachteile). Nimmt `children` statt eines eigenen
// `value`/`format`, damit es sich um eine bereits fertige Anzeige legen lässt —
// eine Stelle für Heldenbrief, Talente und SidebarPools.
export function BonusWert({ quellen, children }: { quellen: string[] | undefined; children: React.ReactNode }) {
  if (!quellen || quellen.length === 0) return <>{children}</>;
  return (
    <span className="bonus-mark" title={`Boni durch:\n${quellen.join('\n')}`}>
      {children}
    </span>
  );
}
