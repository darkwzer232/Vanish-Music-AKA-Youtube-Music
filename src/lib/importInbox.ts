// Playlists that arrive for the import: from the page itself, or from the Spotify window at any
// moment, whatever page is open then.
import { say } from "../i18n/say";
import { useAppStore } from "../store/useAppStore";
import type { ImportedCollection } from "../types/import";
import { importApi } from "./importBridge";
import { keep } from "./kept";

export function addCollections(cols: ImportedCollection[]) {
  if (!cols.length) return;
  keep<ImportedCollection[]>(
    "import.collections",
    (prev) => {
      const byId = new Map(prev.map((c) => [c.id, c]));
      for (const c of cols) byId.set(c.id, c);
      return [...byId.values()];
    },
    []
  );
  keep<Set<string>>("import.selectedCols", (prev) => new Set([...prev, ...cols.map((c) => c.id)]), new Set());
}

export function receiveExports(): () => void {
  return importApi.onCollections((cols) => {
    const { pushToast, setTab } = useAppStore.getState();
    setTab("import");
    if (!cols.length) {
      keep("import.error", say("Из этого файла Spotify не прочиталось ни одной песни. Попробуйте ещё раз.", "No songs could be read from this Spotify file. Try again."));
      return;
    }
    keep("import.error", null);
    addCollections(cols);
    // The page scrolls to the list: it is below the service cards.
    keep<number>("import.arrived", (n) => n + 1, 0);
    pushToast(cols.length === 1 ? `Spotify: ${cols[0].name}` : `${say("Плейлистов из Spotify", "Playlists from Spotify")}: ${cols.length}`, "accent");
  });
}
