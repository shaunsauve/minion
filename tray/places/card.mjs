// The two-places card (docs/specs/minion-names.md § Both homes exist). Minion does not merge and does not pick a winner silently: it says the
// data is in two places and offers the two things an operator can do. The card is rendered here, not in the window, so its wording and its
// buttons can be read without launching the app (spec A411).
//
// The second button moves each old source to the Trash (tray/places/migrate.mjs keepNew) and continues on the new folder. Nothing is deleted.

export const CONFLICT_TITLE = "Minion found data in two places";

// The card's own words: the message and the two buttons, in order. `fold` turns a path under the home into ~-form.
export function conflictCard({ folders = [], newData = "", fold = (p) => p } = {}) {
  const shown = fold(newData);
  return {
    title: CONFLICT_TITLE,
    message: `${CONFLICT_TITLE} and has not moved either.`,
    folders: folders.map(fold),
    newData: shown,
    buttons: [
      { id: "show", label: "Show both in Finder", folders: folders.map(fold) },
      { id: "use", label: `Use ${shown}` },
    ],
  };
}
