import type { Workpaper } from "../model.ts";

/**
 * An opt-in copy of the work in this browser's own storage (IndexedDB): the workpaper and the original files. Nothing leaves
 * the computer, but anyone who opens this site in the same browser profile gets it back, so it is off until the user asks.
 */
const FLAG = "taxwork.autosave";
const NAME = "taxwork";

export const canStore = () => typeof indexedDB !== "undefined" && typeof localStorage !== "undefined";
export function storeOn(): boolean {
  try { return canStore() && localStorage.getItem(FLAG) === "1"; } catch { return false; }
}

function open(): Promise<IDBDatabase> {
  return new Promise((ok, fail) => {
    const req = indexedDB.open(NAME, 1);
    req.onupgradeneeded = () => { req.result.createObjectStore("state"); req.result.createObjectStore("files"); };
    req.onsuccess = () => ok(req.result);
    req.onerror = () => fail(req.error);
  });
}
async function within<T>(mode: IDBTransactionMode, work: (t: IDBTransaction) => () => T): Promise<T> {
  const db = await open();
  try {
    return await new Promise<T>((ok, fail) => {
      const t = db.transaction(["state", "files"], mode);
      const result = work(t);
      t.oncomplete = () => ok(result());
      t.onerror = t.onabort = () => fail(t.error);
    });
  } finally { db.close(); }
}

export function turnOn() { localStorage.setItem(FLAG, "1"); }
/** Switching off removes everything that was kept. */
export function turnOff(): Promise<void> {
  localStorage.removeItem(FLAG);
  return new Promise((ok) => { const req = indexedDB.deleteDatabase(NAME); req.onsuccess = req.onerror = req.onblocked = () => ok(); });
}

/** Write the workpaper (unless saving was switched off meanwhile), add the originals that are not stored yet and drop the ones whose document is gone. */
export const keep = async (wp: Workpaper, files: Map<string, File>): Promise<void> => storeOn() ? within("readwrite", (t) => {
  t.objectStore("state").put({ wp, at: Date.now() }, "workpaper");
  const store = t.objectStore("files");
  const wanted = new Set(wp.docs.map((d) => d.hash));
  const keys = store.getAllKeys();
  keys.onsuccess = () => {
    const have = new Set(keys.result.map(String));
    for (const h of have) if (!wanted.has(h)) store.delete(h);
    for (const h of wanted) { const f = files.get(h); if (f && !have.has(h)) store.put(f, h); }
  };
  return () => undefined;
}) : undefined;

export const restore = () => within("readonly", (t): () => { wp: unknown; at: number; files: Map<string, File> } | null => {
  const state = t.objectStore("state").get("workpaper");
  const [keys, values] = [t.objectStore("files").getAllKeys(), t.objectStore("files").getAll()];
  return () => state.result ? { wp: state.result.wp, at: state.result.at, files: new Map(keys.result.map((k, i) => [String(k), values.result[i] as File])) } : null;
});
