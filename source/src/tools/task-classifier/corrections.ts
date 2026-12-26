import { normalizeAr } from '../../lib/normalize';
import type { ClassificationResult, ClassifiedTaskRow, TaxonomyRecord } from './classify';

export interface StoredTaskCorrection {
  key: string;
  taskName: string;
  record: TaxonomyRecord;
  updatedAt: number;
}

const DB_NAME = 'work-helper-classifier-memory';
const DB_VERSION = 1;
const STORE_NAME = 'task-corrections';

let databasePromise: Promise<IDBDatabase | null> | null = null;

export function taskCorrectionKey(taskName: string): string {
  return normalizeAr(taskName)
    .replace(/\s+(?:مفتوحه|مغلقه|معلقه|عاديه)\s+اليوم\b.*$/u, '')
    .replace(/\s+\d{1,2}[-/.]\d{1,2}[-/.]\d{2,4}\s*$/u, '')
    .split(' ')
    .filter((part) => part !== 'استماره' && part !== 'مهمه')
    .join(' ')
    .trim();
}

function openDatabase(): Promise<IDBDatabase | null> {
  if (databasePromise) return databasePromise;
  if (typeof indexedDB === 'undefined') return Promise.resolve(null);

  databasePromise = new Promise((resolve) => {
    try {
      const request = indexedDB.open(DB_NAME, DB_VERSION);
      request.onupgradeneeded = () => {
        const database = request.result;
        if (!database.objectStoreNames.contains(STORE_NAME)) {
          database.createObjectStore(STORE_NAME, { keyPath: 'key' });
        }
      };
      request.onsuccess = () => {
        const database = request.result;
        database.onversionchange = () => database.close();
        resolve(database);
      };
      request.onerror = () => resolve(null);
      request.onblocked = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
  return databasePromise;
}

/** Load user-confirmed corrections stored only in this browser profile. */
export async function loadTaskCorrections(): Promise<StoredTaskCorrection[]> {
  const database = await openDatabase();
  if (!database) return [];

  try {
    return await new Promise((resolve) => {
      const transaction = database.transaction(STORE_NAME, 'readonly');
      const request = transaction.objectStore(STORE_NAME).getAll();
      request.onsuccess = () => resolve(Array.isArray(request.result)
        ? request.result as StoredTaskCorrection[]
        : []);
      request.onerror = () => resolve([]);
      transaction.onabort = () => resolve([]);
    });
  } catch {
    return [];
  }
}

/** Save an explicit human-selected taxonomy result for this task wording. */
export async function saveTaskCorrection(
  taskName: string,
  record: TaxonomyRecord,
): Promise<boolean> {
  const database = await openDatabase();
  const key = taskCorrectionKey(taskName);
  if (!database || !key) return false;

  try {
    return await new Promise((resolve) => {
      const transaction = database.transaction(STORE_NAME, 'readwrite');
      transaction.objectStore(STORE_NAME).put({
        key,
        taskName: taskName.trim(),
        record,
        updatedAt: Date.now(),
      } satisfies StoredTaskCorrection);
      transaction.oncomplete = () => resolve(true);
      transaction.onerror = () => resolve(false);
      transaction.onabort = () => resolve(false);
    });
  } catch {
    return false;
  }
}

export async function clearTaskCorrections(): Promise<boolean> {
  const database = await openDatabase();
  if (!database) return false;

  try {
    return await new Promise((resolve) => {
      const transaction = database.transaction(STORE_NAME, 'readwrite');
      transaction.objectStore(STORE_NAME).clear();
      transaction.oncomplete = () => resolve(true);
      transaction.onerror = () => resolve(false);
      transaction.onabort = () => resolve(false);
    });
  } catch {
    return false;
  }
}

/** Human-confirmed exact task corrections always override automated guesses. */
export function applyTaskCorrections(
  result: ClassificationResult,
  corrections: StoredTaskCorrection[],
): ClassificationResult {
  if (!corrections.length || !result.rows.length) return result;
  const byKey = new Map(corrections.map((correction) => [correction.key, correction.record]));

  const rows: ClassifiedTaskRow[] = result.rows.map((row) => {
    const record = byKey.get(taskCorrectionKey(row.taskName));
    if (!record) return row;
    return {
      ...row,
      matchPhrase: record.matchPhrase,
      activityClassification: record.activityClassification,
      activityType: record.activityType,
      activityDetails: record.activityDetails,
      type: record.type,
      typeName: record.typeName,
      eventType: '',
      score: 1,
      status: 'matched',
      matchedType: record.typeName,
    };
  });

  return {
    ...result,
    rows,
    matched: rows.filter((row) => row.status === 'matched').length,
    needsReview: rows.filter((row) => row.status === 'review').length,
    unmatched: rows.filter((row) => row.status === 'unmatched').length,
  };
}
