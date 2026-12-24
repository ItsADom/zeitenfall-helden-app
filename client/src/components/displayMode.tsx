// Anzeigemodus: entscheidet, ob ein Wert als Eingabefeld oder als fester Text
// erscheint — und ob überhaupt etwas verändert werden darf.
//
// Der Kniff ist, dass NICHT jede Tabelle und jeder Tab das selbst wissen muss.
// Alles Bearbeitbare der Anwendung läuft durch zwei Bausteine (NumInput und
// TextInput); lesen die beiden den Modus selbst, legt ein einziger Provider das
// ganze Blatt um.
//
// Vier Modi, aber nur zwei Verhaltensweisen:
//
//   edit      Eingabefelder — der Normalzustand beim Bearbeiten.
//   readonly  fester Text. Der VOREINGESTELLTE Zustand eines Charakterblatts:
//             Bearbeiten wird bewusst eingeschaltet, damit niemand im Vorbeigehen
//             die Werte eines anderen verstellt. Only some tabs have that switch
//             (`geschuetzt` in Character.tsx); the others are always `readonly`
//             and change through dialogs (useDialogeOffen).
//   print     fester Text. Getrennt von `readonly`, weil der Druck zusätzlich
//             eingeklappte Tabellen aufklappt (siehe tableLayout) und die
//             Ausnahme-Inseln unten NICHT gelten dürfen.
//   inspect   fester Text, wie `readonly` — aber OHNE die AlwaysEditable-
//             Ausnahme (Seitenleisten-Pools). Für die Verwaltung, die einen
//             Bogen einsehen, aber unter keinen Umständen verändern darf, auch
//             nicht die „laufenden Werte", die Besitzer/Spielleitung mitten im
//             Spiel anfassen dürfen — siehe access: 'inspect' in routes.ts.
//             Also „Ansehen als": it shows someone else's view, but would save
//             with the GM's own rights.
//
// Warum fester Text und nicht bloß `disabled`: ein gesperrtes Eingabefeld ist
// blass und schwer zu lesen, und im Druck kommt es gar nicht erst an — die
// mitwachsenden Textfelder messen ihre Höhe beim Einhängen, und in der
// Druckansicht sind sie da noch unsichtbar, also null hoch. Fester Text hat
// beide Probleme nicht.
import { createContext, useContext } from 'react';

export type DisplayMode = 'edit' | 'readonly' | 'print' | 'inspect';

// Ohne Provider bearbeitbar: die Gruppenseite und die Verwaltung bringen keinen
// mit und sollen weiterarbeiten wie bisher.
const DisplayModeCtx = createContext<DisplayMode>('edit');

export function DisplayModeProvider({ mode, children }: { mode: DisplayMode; children: React.ReactNode }) {
  return <DisplayModeCtx.Provider value={mode}>{children}</DisplayModeCtx.Provider>;
}

export const useDisplayMode = (): DisplayMode => useContext(DisplayModeCtx);

/**
 * Darf hier gerade etwas verändert werden? Steuert beides: Werte erscheinen als
 * fester Text, und die Struktur-Knöpfe (+ Zeile, Spalten, Löschen …) fallen weg.
 * Die kommen NICHT durch die beiden Eingabe-Bausteine und müssen einzeln fragen.
 */
export const useReadOnly = (): boolean => useContext(DisplayModeCtx) !== 'edit';

/**
 * May entry dialogs and their „+ …" buttons be used here? Also outside edit
 * mode: a dialog with „Speichern" changes nothing in passing. Never in print or
 * the Verwaltung's view.
 */
export const useDialogeOffen = (): boolean => {
  const mode = useContext(DisplayModeCtx);
  return mode === 'edit' || mode === 'readonly';
};

/**
 * Ausnahme-Insel: bleibt bearbeitbar, auch wenn das Blatt auf Nur-Lesen steht.
 * Für das Seitenpanel (CharacterSidebar) — dort stehen die Werte, die sich im
 * Spiel ständig bewegen (Energien, Psyche, Geld), und die will man im Zweifel
 * mitten im Kampf ändern können, ohne vorher irgendwo Bearbeiten einzuschalten.
 *
 * Im Druck gilt die Ausnahme bewusst nicht — auf Papier gehören keine
 * Eingabefelder.
 */
export function AlwaysEditable({ children }: { children: React.ReactNode }) {
  const mode = useDisplayMode();
  if (mode === 'print' || mode === 'inspect') return <>{children}</>;
  return <DisplayModeCtx.Provider value="edit">{children}</DisplayModeCtx.Provider>;
}
