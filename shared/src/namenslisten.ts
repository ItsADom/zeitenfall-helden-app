// Rows of the dialogs "Kategorien verwalten" and "Häuser verwalten". `uid` is
// the stored row's id as text, or a fresh one for a row added in the dialog;
// it is what tells a rename from "removed one, added another".
export interface NamensZeile {
  uid: string;
  name: string;
}

export interface HausZeile extends NamensZeile {
  raeume: NamensZeile[];
}
