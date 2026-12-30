import { normalizeAr } from '../../lib/normalize';
import type { ClassificationResult, ClassifiedTaskRow, TaxonomyRecord } from './classify';

export interface StoredTaskCorrection {
  key: string;
  taskName: string;
  record: TaxonomyRecord;
  updatedAt: number;
  changedFields?: string[];
}

export const CORRECTION_FIELD_KEYS = [
  'activityClassification',
  'activityType',
  'activityDetails',
  'type',
  'typeName',
] as const;

export type CorrectionFieldKey = typeof CORRECTION_FIELD_KEYS[number];

const OWNER = 'mo7amedrabei14-cell';
const REPOSITORY = 'Work-Helper';
const CORRECTIONS_PATH = 'data/task-classifier-corrections.json';
const API = 'https://api.github.com';
const WORKFLOW_FILE = 'save-task-classifier-corrections.yml';
const MAX_DISPATCH_CHARS = 40_000;

export function taskCorrectionKey(taskName: string): string {
  return normalizeAr(taskName)
    .replace(/\s+(?:مفتوحه|مغلقه|معلقه|عاديه)\s+اليوم.*$/u, '')
    .replace(/\s+\d{1,2}[-/.]\d{1,2}[-/.]\d{2,4}\s*$/u, '')
    .split(' ')
    .filter((part) => part !== 'استماره' && part !== 'مهمه')
    .join(' ')
    .trim();
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function parseStoredCorrection(value: unknown): StoredTaskCorrection | null {
  if (!isRecord(value) || typeof value.key !== 'string' || !value.key.trim()) return null;
  if (typeof value.taskName !== 'string' || !isRecord(value.record)) return null;

  const recordFields = [
    'matchPhrase',
    'activityClassification',
    'activityType',
    'activityDetails',
    'type',
    'typeName',
  ] as const;
  if (!recordFields.every((field) => typeof value.record?.[field] === 'string')) return null;

  return {
    key: value.key,
    taskName: value.taskName,
    record: {
      matchPhrase: String(value.record.matchPhrase),
      activityClassification: String(value.record.activityClassification),
      activityType: String(value.record.activityType),
      activityDetails: String(value.record.activityDetails),
      type: String(value.record.type),
      typeName: String(value.record.typeName),
    },
    updatedAt: typeof value.updatedAt === 'number' ? value.updatedAt : 0,
    changedFields: Array.isArray(value.changedFields)
      ? value.changedFields.filter((field): field is string =>
          typeof field === 'string' && (CORRECTION_FIELD_KEYS as readonly string[]).includes(field),
        )
      : undefined,
  };
}

/** Read the shared correction file from the public repository; browser storage is not used. */
export async function loadTaskCorrections(): Promise<StoredTaskCorrection[]> {
  const url = `https://raw.githubusercontent.com/${OWNER}/${REPOSITORY}/main/${CORRECTIONS_PATH}?v=${Date.now()}`;
  const response = await fetch(url, { cache: 'no-store' });
  if (response.status === 404) return [];
  if (!response.ok) {
    throw new Error('تعذر قراءة ملف التصحيحات من GitHub (HTTP ' + response.status + ').');
  }

  const payload: unknown = await response.json();
  if (!isRecord(payload) || !Array.isArray(payload.corrections)) {
    throw new Error('ملف التصحيحات على GitHub غير صالح أو تنسيقه غير معروف.');
  }
  return payload.corrections
    .map(parseStoredCorrection)
    .filter((item): item is StoredTaskCorrection => item !== null);
}

const LEGACY_DB_NAME = 'work-helper-classifier-memory';
const LEGACY_STORE_NAME = 'task-corrections';

function openLegacyDatabase(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null);
  return new Promise((resolve) => {
    try {
      const request = indexedDB.open(LEGACY_DB_NAME, 1);
      request.onupgradeneeded = () => {
        const database = request.result;
        if (!database.objectStoreNames.contains(LEGACY_STORE_NAME)) {
          database.createObjectStore(LEGACY_STORE_NAME, { keyPath: 'key' });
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
}

/** One-time recovery path for corrections saved by the retired browser-only teacher. */
export async function loadLegacyTaskCorrections(): Promise<StoredTaskCorrection[]> {
  const database = await openLegacyDatabase();
  if (!database || !database.objectStoreNames.contains(LEGACY_STORE_NAME)) return [];
  try {
    return await new Promise((resolve) => {
      const transaction = database.transaction(LEGACY_STORE_NAME, 'readonly');
      const request = transaction.objectStore(LEGACY_STORE_NAME).getAll();
      request.onsuccess = () => resolve(
        (Array.isArray(request.result) ? request.result : [])
          .map(parseStoredCorrection)
          .filter((item): item is StoredTaskCorrection => item !== null),
      );
      request.onerror = () => resolve([]);
      transaction.onabort = () => resolve([]);
    });
  } catch {
    return [];
  } finally {
    database.close();
  }
}

/** Clear the retired local store only after the GitHub copy has been verified. */
export async function clearLegacyTaskCorrections(): Promise<boolean> {
  const database = await openLegacyDatabase();
  if (!database) return true;
  if (!database.objectStoreNames.contains(LEGACY_STORE_NAME)) {
    database.close();
    return true;
  }

  try {
    return await new Promise((resolve) => {
      const transaction = database.transaction(LEGACY_STORE_NAME, 'readwrite');
      transaction.objectStore(LEGACY_STORE_NAME).clear();
      transaction.oncomplete = () => {
        database.close();
        resolve(true);
      };
      transaction.onerror = () => {
        database.close();
        resolve(false);
      };
      transaction.onabort = () => {
        database.close();
        resolve(false);
      };
    });
  } catch {
    database.close();
    return false;
  }
}

/** Compare the AI output with the edited table and keep only rows with real cell changes. */
export function buildTaskCorrections(
  original: ClassificationResult,
  edited: ClassificationResult,
): { corrections: StoredTaskCorrection[]; conflicts: string[]; changedCellCount: number } {
  const byKey = new Map<string, StoredTaskCorrection>();
  const conflicts = new Set<string>();
  let changedCellCount = 0;

  for (let index = 0; index < Math.min(original.rows.length, edited.rows.length); index++) {
    const before = original.rows[index];
    const after = edited.rows[index];
    if (!before || !after) continue;

    const changedFields = CORRECTION_FIELD_KEYS.filter((field) =>
      String(before[field] ?? '') !== String(after[field] ?? ''),
    );
    if (!changedFields.length) continue;

    const key = taskCorrectionKey(after.taskName);
    if (!key) continue;

    const record: TaxonomyRecord = {
      matchPhrase: after.taskName.trim(),
      activityClassification: after.activityClassification.trim(),
      activityType: after.activityType.trim(),
      activityDetails: after.activityDetails.trim(),
      type: after.type.trim(),
      typeName: after.typeName.trim(),
    };
    const existing = byKey.get(key);
    if (existing) {
      const sameRecord = CORRECTION_FIELD_KEYS.every((field) =>
        existing.record[field] === record[field],
      );
      if (!sameRecord) {
        conflicts.add(after.taskName);
        continue;
      }
      existing.changedFields = Array.from(new Set([
        ...(existing.changedFields ?? []),
        ...changedFields,
      ]));
    } else {
      byKey.set(key, {
        key,
        taskName: after.taskName.trim(),
        record,
        updatedAt: Date.now(),
        changedFields: [...changedFields],
      });
    }
    changedCellCount += changedFields.length;
  }

  return {
    corrections: Array.from(byKey.values()).sort((left, right) => left.key.localeCompare(right.key)),
    conflicts: Array.from(conflicts),
    changedCellCount,
  };
}

function apiHeaders(token: string): HeadersInit {
  return {
    Accept: 'application/vnd.github+json',
    Authorization: 'Bearer ' + token.trim(),
    'X-GitHub-Api-Version': '2022-11-28',
    'Content-Type': 'application/json',
  };
}

async function githubRequest<T>(
  url: string,
  token: string,
  init?: RequestInit,
): Promise<T> {
  const response = await fetch(url, {
    ...init,
    headers: apiHeaders(token),
    cache: 'no-store',
  });
  const body = await response.text();
  if (!response.ok) {
    let detail = body;
    try {
      const parsed = JSON.parse(body) as { message?: string };
      detail = parsed.message || body;
    } catch {
      // Keep the plain response body for non-JSON errors.
    }
    throw new Error('GitHub رفض الطلب (HTTP ' + response.status + '): ' + detail);
  }
  return (body ? JSON.parse(body) : null) as T;
}

type WorkflowRun = {
  id: number;
  status: string;
  conclusion: string | null;
  head_branch: string;
};

type WorkflowRunsResponse = { workflow_runs?: WorkflowRun[] };

const delay = (milliseconds: number) =>
  new Promise((resolve) => window.setTimeout(resolve, milliseconds));

async function dispatchAndWait(
  corrections: StoredTaskCorrection[],
  token: string,
  batchIndex: number,
  batchCount: number,
  onProgress?: (message: string) => void,
): Promise<void> {
  const runsUrl = `${API}/repos/${OWNER}/${REPOSITORY}/actions/workflows/${WORKFLOW_FILE}/runs?event=workflow_dispatch&branch=main&per_page=10`;
  const dispatchUrl = `${API}/repos/${OWNER}/${REPOSITORY}/actions/workflows/${WORKFLOW_FILE}/dispatches`;
  const previousRuns = await githubRequest<WorkflowRunsResponse>(runsUrl, token);
  const previousRunId = Math.max(0, ...(previousRuns.workflow_runs ?? []).map((run) => run.id));

  const payload = JSON.stringify({ schemaVersion: 1, corrections });
  if (payload.length > MAX_DISPATCH_CHARS) {
    throw new Error('دفعة التصحيحات أكبر من الحد المسموح. قلّل عدد التعديلات في الدفعة الواحدة.');
  }

  await githubRequest<null>(dispatchUrl, token, {
    method: 'POST',
    body: JSON.stringify({
      ref: 'main',
      inputs: { corrections_json: payload },
    }),
  });

  onProgress?.('تم إرسال الدفعة ' + batchIndex + ' من ' + batchCount + ' إلى GitHub. جارٍ انتظار الحفظ على main…');

  for (let attempt = 0; attempt < 30; attempt++) {
    const listing = await githubRequest<WorkflowRunsResponse>(runsUrl, token);
    const run = (listing.workflow_runs ?? [])
      .filter((item) => item.id > previousRunId && item.head_branch === 'main')
      .sort((left, right) => right.id - left.id)[0];

    if (run?.status === 'completed') {
      if (run.conclusion !== 'success') {
        throw new Error('GitHub Actions بدأ الحفظ لكنه فشل. راجع سجل Workflow باسم Save task-classifier corrections.');
      }
      return;
    }

    await delay(2_000);
  }

  throw new Error('انتهت مهلة انتظار GitHub Actions. قد تكون عملية الحفظ ما زالت تعمل؛ لا تكرر التعديلات قبل مراجعة سجل Actions.');
}

/** Trigger the main-branch workflow and wait until GitHub confirms each batch was committed. */
export async function saveTaskCorrectionsToGitHub(
  corrections: StoredTaskCorrection[],
  token: string,
  onProgress?: (message: string) => void,
): Promise<void> {
  if (!token.trim()) throw new Error('أدخل GitHub Fine-grained Token أولًا.');
  if (!corrections.length) return;

  const batches: StoredTaskCorrection[][] = [];
  let batch: StoredTaskCorrection[] = [];
  for (const correction of corrections) {
    const candidate = [...batch, correction];
    if (JSON.stringify({ schemaVersion: 1, corrections: candidate }).length > MAX_DISPATCH_CHARS) {
      if (!batch.length) throw new Error('يوجد تصحيح واحد حجمه أكبر من الحد المسموح في GitHub Actions.');
      batches.push(batch);
      batch = [correction];
    } else {
      batch = candidate;
    }
  }
  if (batch.length) batches.push(batch);

  for (let index = 0; index < batches.length; index++) {
    await dispatchAndWait(
      batches[index],
      token,
      index + 1,
      batches.length,
      onProgress,
    );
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
