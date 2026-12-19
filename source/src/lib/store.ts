/**
 * Shared result store.
 *
 * CONTRACT (do not break it: future sections read this without importing
 * anything from the tool that wrote it)
 *
 *   database : "instinct-tools", version 1
 *   store    : "runs", keyPath "id", indexes "toolId" and "createdAt"
 *   record   : {
 *                id        string   uuid
 *                toolId    string   stable tool id from its manifest
 *                toolTitle string   display name at write time
 *                createdAt number   epoch ms
 *                source    { fileName: string; sheetName: string; sourceRows: number }
 *                columns   string[] header labels, in order
 *                rows      (string|number)[][] one array per row, same order as columns
 *                meta      Record<string, unknown> tool-specific extras
 *              }
 *
 * Every tool writes its finished output with saveRun() before it offers the
 * download. A future section reads the newest one with getLatestRun(toolId) or
 * subscribes with onRunSaved() and never touches this tool's code.
 */

const DB_NAME = 'instinct-tools';
const DB_VERSION = 1;
const STORE = 'runs';
const CHANNEL = 'instinct-tools';

export interface RunRecord {
  id: string;
  toolId: string;
  toolTitle: string;
  createdAt: number;
  source: { fileName: string; sheetName: string; sourceRows: number };
  columns: string[];
  rows: (string | number)[][];
  meta: Record<string, unknown>;
}

export type NewRun = Omit<RunRecord, 'id' | 'createdAt'> & { id?: string; createdAt?: number };

const hasIDB = () => typeof indexedDB !== 'undefined';

function openDB(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE)) {
        const store = db.createObjectStore(STORE, { keyPath: 'id' });
        store.createIndex('toolId', 'toolId');
        store.createIndex('createdAt', 'createdAt');
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

function tx<T>(mode: IDBTransactionMode, run: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  return openDB().then(
    (db) =>
      new Promise<T>((resolve, reject) => {
        const transaction = db.transaction(STORE, mode);
        const request = run(transaction.objectStore(STORE));
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
        transaction.oncomplete = () => db.close();
      })
  );
}

function broadcast(run: RunRecord) {
  try {
    if (typeof BroadcastChannel === 'undefined') return;
    const channel = new BroadcastChannel(CHANNEL);
    channel.postMessage({ type: 'run-saved', run });
    channel.close();
  } catch {
    /* cross-tab messaging is a convenience, never a requirement */
  }
}

export async function saveRun(input: NewRun): Promise<RunRecord | null> {
  if (!hasIDB()) return null;
  const record: RunRecord = {
    ...input,
    id: input.id ?? (crypto.randomUUID ? crypto.randomUUID() : String(Date.now()) + Math.random().toString(16).slice(2)),
    createdAt: input.createdAt ?? Date.now(),
  };
  try {
    await tx('readwrite', (store) => store.put(record));
    broadcast(record);
    return record;
  } catch {
    return null;
  }
}

export async function listRuns(toolId?: string, limit = 50): Promise<RunRecord[]> {
  if (!hasIDB()) return [];
  try {
    const db = await openDB();
    return await new Promise<RunRecord[]>((resolve, reject) => {
      const transaction = db.transaction(STORE, 'readonly');
      const store = transaction.objectStore(STORE);
      const source = toolId ? store.index('toolId').getAll(toolId) : store.getAll();
      source.onsuccess = () => {
        const all = (source.result as RunRecord[]) ?? [];
        resolve(all.sort((a, b) => b.createdAt - a.createdAt).slice(0, limit));
      };
      source.onerror = () => reject(source.error);
      transaction.oncomplete = () => db.close();
    });
  } catch {
    return [];
  }
}

export async function getLatestRun(toolId: string): Promise<RunRecord | null> {
  const [latest] = await listRuns(toolId, 1);
  return latest ?? null;
}

export async function deleteRun(id: string): Promise<void> {
  if (!hasIDB()) return;
  try {
    await tx('readwrite', (store) => store.delete(id));
  } catch {
    /* ignore */
  }
}

export function onRunSaved(callback: (run: RunRecord) => void): () => void {
  if (typeof BroadcastChannel === 'undefined') return () => {};
  const channel = new BroadcastChannel(CHANNEL);
  channel.onmessage = (event: MessageEvent) => {
    if (event.data?.type === 'run-saved' && event.data.run) callback(event.data.run as RunRecord);
  };
  return () => channel.close();
}
