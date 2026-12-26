import { normalizeAr } from '../../lib/normalize';
import { reasonAboutTaskBatch, type LocalAiTask, type LocalAiCandidate } from './ollama';
import type {
  ClassifiedTaskRow,
  ClassificationResult,
  TaxonomyRecord,
} from './classify';

const MODEL_ID = 'Xenova/multilingual-e5-base';
const TRANSFORMERS_MODULE_URL = 'https://cdn.jsdelivr.net/npm/@huggingface/transformers@3.8.1';

type EmbeddingTensor = { tolist: () => unknown };
type FeatureExtractor = (
  texts: string[],
  options: Record<string, unknown>,
) => Promise<EmbeddingTensor>;

export interface SemanticModelProgress {
  phase: 'starting' | 'downloading' | 'ready' | 'error';
  progress: number | null;
  file?: string;
  loaded?: number;
  total?: number;
  message?: string;
}

const progressListeners = new Set<(progress: SemanticModelProgress) => void>();
let lastProgress: SemanticModelProgress = { phase: 'starting', progress: null };

function publishProgress(progress: SemanticModelProgress): void {
  lastProgress = progress;
  for (const listener of progressListeners) listener(progress);
}

export function subscribeSemanticModelProgress(
  listener: (progress: SemanticModelProgress) => void,
): () => void {
  progressListeners.add(listener);
  listener(lastProgress);
  return () => progressListeners.delete(listener);
}

interface TransformersRuntime {
  env?: {
    useBrowserCache?: boolean;
    allowRemoteModels?: boolean;
  };
  pipeline: (
    task: string,
    model: string,
    options: Record<string, unknown>,
  ) => Promise<FeatureExtractor>;
}

const STOP_WORDS = new Set([
  'في', 'من', 'الى', 'على', 'عن', 'مع', 'ثم', 'تم', 'يتم', 'قد', 'لقد',
  'هذا', 'هذه', 'ذلك', 'تلك', 'التي', 'الذي', 'الذين', 'هو', 'هي', 'هم',
  'كان', 'كانت', 'يكون', 'تكون', 'حيث', 'خلال', 'بعد', 'قبل', 'ضمن',
  'بشأن', 'بهدف', 'بخصوص', 'بشكل', 'بما', 'عند', 'اثناء', 'نحو', 'حتى',
  'بين', 'او', 'كل', 'بعض', 'استماره', 'مهمه', 'المهمه', 'استمارات',
  'مشروع', 'تابع', 'تابعه', 'فريق', 'مقر', 'اليوم', 'مفتوحه', 'مغلقه',
]);

let extractorPromise: Promise<FeatureExtractor> | null = null;
const INDEX_DB_NAME = 'work-helper-semantic-cache';
const INDEX_DB_VERSION = 1;
const INDEX_STORE_NAME = 'reference-index';

interface StoredReferenceIndex {
  id: string;
  modelId: string;
  rowCount: number;
  dimensions: number;
  vectors: Float32Array;
  savedAt: number;
}

let indexDatabasePromise: Promise<IDBDatabase | null> | null = null;

function openIndexDatabase(): Promise<IDBDatabase | null> {
  if (indexDatabasePromise) return indexDatabasePromise;
  if (typeof indexedDB === 'undefined') return Promise.resolve(null);

  indexDatabasePromise = new Promise((resolve) => {
    try {
      const request = indexedDB.open(INDEX_DB_NAME, INDEX_DB_VERSION);
      request.onupgradeneeded = () => {
        const database = request.result;
        if (!database.objectStoreNames.contains(INDEX_STORE_NAME)) {
          database.createObjectStore(INDEX_STORE_NAME, { keyPath: 'id' });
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

  return indexDatabasePromise;
}

function referenceIndexId(records: TaxonomyRecord[]): string {
  // Include every lookup and output field, plus model identity. Any workbook
  // change automatically invalidates the old local vectors.
  const serialized = JSON.stringify(records.map((record) => [
    record.matchPhrase,
    record.activityClassification,
    record.activityType,
    record.activityDetails,
    record.type,
    record.typeName,
  ]));

  let hashA = 0x811c9dc5;
  let hashB = 0x9e3779b9;
  for (let index = 0; index < serialized.length; index++) {
    const code = serialized.charCodeAt(index);
    hashA = Math.imul(hashA ^ code, 0x01000193);
    hashB = Math.imul(hashB ^ (code + (hashB << 6) + (hashB >>> 2)), 0x85ebca6b);
  }

  return MODEL_ID + ':reference-v1:' + records.length + ':' +
    (hashA >>> 0).toString(16) + (hashB >>> 0).toString(16);
}

async function loadStoredReferenceIndex(
  id: string,
  expectedRows: number,
): Promise<number[][] | null> {
  const database = await openIndexDatabase();
  if (!database) return null;

  try {
    const stored = await new Promise<StoredReferenceIndex | undefined>((resolve) => {
      const transaction = database.transaction(INDEX_STORE_NAME, 'readonly');
      const request = transaction.objectStore(INDEX_STORE_NAME).get(id);
      request.onsuccess = () => resolve(request.result as StoredReferenceIndex | undefined);
      request.onerror = () => resolve(undefined);
      transaction.onabort = () => resolve(undefined);
    });

    if (
      !stored ||
      stored.id !== id ||
      stored.modelId !== MODEL_ID ||
      stored.rowCount !== expectedRows ||
      !(stored.vectors instanceof Float32Array) ||
      !Number.isInteger(stored.dimensions) ||
      stored.dimensions <= 0 ||
      stored.vectors.length !== stored.rowCount * stored.dimensions
    ) {
      return null;
    }

    const vectors: number[][] = [];
    for (let row = 0; row < stored.rowCount; row++) {
      const start = row * stored.dimensions;
      vectors.push(Array.from(stored.vectors.subarray(start, start + stored.dimensions)));
    }
    return vectors;
  } catch {
    // Private mode, quota, or browser storage restrictions must never block classification.
    return null;
  }
}

async function saveReferenceIndex(
  id: string,
  vectors: number[][],
): Promise<void> {
  const database = await openIndexDatabase();
  if (!database || !vectors.length || !vectors[0]?.length) return;

  try {
    const dimensions = vectors[0].length;
    if (vectors.some((vector) => vector.length !== dimensions)) return;

    const packed = new Float32Array(vectors.length * dimensions);
    vectors.forEach((vector, index) => packed.set(vector, index * dimensions));

    await new Promise<void>((resolve) => {
      const transaction = database.transaction(INDEX_STORE_NAME, 'readwrite');
      transaction.objectStore(INDEX_STORE_NAME).put({
        id,
        modelId: MODEL_ID,
        rowCount: vectors.length,
        dimensions,
        vectors: packed,
        savedAt: Date.now(),
      } satisfies StoredReferenceIndex);
      transaction.oncomplete = () => resolve();
      transaction.onerror = () => resolve();
      transaction.onabort = () => resolve();
    });
  } catch {
    // Classification remains usable if persistent storage is unavailable.
  }
}

export interface ClassificationWorkProgress {
  stage: 'matching' | 'reference-cache' | 'reference-index' | 'embedding' | 'reasoning';
  done: number;
  total: number;
}

function comparisonText(value: string): string {
  return normalizeAr(value)
    .replace(/\s+(?:مفتوحه|مغلقه|معلقه|عاديه)\s+اليوم\b.*$/u, '')
    .replace(/\s+\d{1,2}[-/.]\d{1,2}[-/.]\d{2,4}\s*$/u, '')
    .replace(/\b(?:استماره|مهمه)\b/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function tokens(value: string): Set<string> {
  return new Set(
    comparisonText(value)
      .split(' ')
      .filter((token) => token.length > 1 && !STOP_WORDS.has(token)),
  );
}

function trigrams(value: string): Set<string> {
  const compact = comparisonText(value).replace(/\s+/g, '');
  const result = new Set<string>();
  if (compact.length < 3) {
    if (compact) result.add(compact);
    return result;
  }
  for (let i = 0; i <= compact.length - 3; i++) result.add(compact.slice(i, i + 3));
  return result;
}

function dice(left: Set<string>, right: Set<string>): number {
  if (!left.size || !right.size) return 0;
  let overlap = 0;
  for (const item of left) if (right.has(item)) overlap++;
  return (2 * overlap) / (left.size + right.size);
}

function dot(left: number[], right: number[]): number {
  if (!left.length || left.length !== right.length) return 0;
  let total = 0;
  for (let i = 0; i < left.length; i++) total += left[i] * right[i];
  return Math.max(-1, Math.min(1, total));
}

function weight(token: string, idf: Map<string, number>): number {
  return idf.get(token) ?? 1;
}

function totalWeight(values: Set<string>, idf: Map<string, number>): number {
  let total = 0;
  for (const value of values) total += weight(value, idf);
  return total || 1;
}

function overlapWeight(left: Set<string>, right: Set<string>, idf: Map<string, number>): number {
  let total = 0;
  for (const value of left) if (right.has(value)) total += weight(value, idf);
  return total;
}

function lexicalScore(
  query: Set<string>,
  phrase: Set<string>,
  context: Set<string>,
  idf: Map<string, number>,
): number {
  const queryWeight = totalWeight(query, idf);
  if (!phrase.size) return overlapWeight(context, query, idf) / queryWeight;

  const phraseWeight = totalWeight(phrase, idf);
  const overlap = overlapWeight(phrase, query, idf);
  const phraseCoverage = overlap / phraseWeight;
  const queryCoverage = overlap / queryWeight;
  const f1 = phraseCoverage + queryCoverage > 0
    ? (2 * phraseCoverage * queryCoverage) / (phraseCoverage + queryCoverage)
    : 0;
  const contextCoverage = overlapWeight(context, query, idf) / queryWeight;
  return Math.min(1, f1 * 0.82 + contextCoverage * 0.18);
}

function passageFor(record: TaxonomyRecord): string {
  const phrase = comparisonText(record.matchPhrase);
  const fields = [
    ['تصنيف النشاط', record.activityClassification],
    ['نوع النشاط', record.activityType],
    ['تفاصيل النشاط', record.activityDetails],
    ['النوع', record.type],
    ['اسم النوع', record.typeName],
  ]
    .filter(([, value]) => Boolean(value))
    .map(([label, value]) => label + ': ' + value)
    .join('. ');

  // E5 is a retrieval model: its documented query:/passage: prefixes matter.
  return 'passage: عبارة البحث: ' + phrase + '. ' + phrase + '. ' + fields;
}

function resultFor(
  record: TaxonomyRecord | null,
  score: number,
  status: ClassifiedTaskRow['status'],
): Omit<ClassifiedTaskRow, 'taskName'> {
  return {
    matchPhrase: record?.matchPhrase ?? '',
    activityClassification: record?.activityClassification ?? '',
    activityType: record?.activityType ?? '',
    activityDetails: record?.activityDetails ?? '',
    type: record?.type ?? '',
    typeName: record?.typeName ?? '',
    eventType: '',
    score: Number(Math.max(0, Math.min(1, score)).toFixed(4)),
    status,
    matchedType: record?.typeName ?? '',
  };
}

async function loadExtractor(): Promise<FeatureExtractor> {
  if (!extractorPromise) {
    publishProgress({ phase: 'starting', progress: null, message: 'تهيئة نموذج الفهم الدلالي' });
    const fileProgress = new Map<string, { loaded: number; total: number }>();
    extractorPromise = (async () => {
      // Load Transformers.js inside a dedicated worker so initialization does not freeze the page.
      // @ts-ignore - this pinned browser ESM module is intentionally loaded at runtime.
      const runtime = await import(/* @vite-ignore */ TRANSFORMERS_MODULE_URL) as TransformersRuntime;
      if (runtime.env) {
        runtime.env.useBrowserCache = true;
        runtime.env.allowRemoteModels = true;
      }
      return runtime.pipeline('feature-extraction', MODEL_ID, {
        device: 'wasm',
        dtype: 'q8',
        progress_callback: (info: {
          status?: string;
          file?: string;
          loaded?: number;
          total?: number;
          progress?: number;
        }) => {
          const file = info.file || 'ملفات النموذج';
          if (info.status === 'progress' && typeof info.loaded === 'number' && typeof info.total === 'number') {
            fileProgress.set(file, { loaded: info.loaded, total: info.total });
            const loaded = Array.from(fileProgress.values()).reduce((sum, value) => sum + value.loaded, 0);
            const total = Array.from(fileProgress.values()).reduce((sum, value) => sum + value.total, 0);
            publishProgress({
              phase: 'downloading',
              progress: total > 0 ? Math.max(0, Math.min(100, (loaded / total) * 100)) : (info.progress ?? null),
              file,
              loaded,
              total,
              message: 'تحميل ملفات نموذج الفهم الدلالي',
            });
          } else if (info.status === 'download' || info.status === 'initiate') {
            publishProgress({
              phase: 'downloading',
              progress: null,
              file,
              message: 'جارٍ تحميل ملفات نموذج الفهم الدلالي',
            });
          }
        },
      });
    })().then((extractor) => {
      publishProgress({ phase: 'ready', progress: 100, message: 'نموذج الفهم الدلالي جاهز' });
      return extractor;
    }).catch((error) => {
      extractorPromise = null;
      publishProgress({
        phase: 'error',
        progress: null,
        message: 'تعذر تنزيل أو تهيئة النموذج. تحقق من الإنترنت ثم أعد المحاولة.',
      });
      throw new Error('SEMANTIC_MODEL_LOAD_FAILED: ' + String(error));
    });
  }

  return extractorPromise;
}

/** Preloads the model without requiring the user to start classification. */
export async function prepareSemanticModel(): Promise<void> {
  await loadExtractor();
}

async function encodeTexts(
  texts: string[],
  onProgress?: (done: number, total: number) => void,
): Promise<number[][]> {
  if (!texts.length) return [];
  const extractor = await loadExtractor();
  const vectors: number[][] = [];

  // Small batches limit peak memory on ordinary laptops.
  for (let start = 0; start < texts.length; start += 8) {
    const batch = texts.slice(start, start + 8);
    const output = await extractor(batch, {
      pooling: 'mean',
      normalize: true,
      truncation: true,
      max_length: 112,
    });
    const values = output.tolist();
    if (!Array.isArray(values)) throw new Error('Invalid embedding response');
    for (const value of values) {
      if (!Array.isArray(value)) throw new Error('Invalid embedding vector');
      vectors.push(value.map((number) => Number(number)));
    }
    onProgress?.(vectors.length, texts.length);
  }

  return vectors;
}

/**
 * Deterministic ranking layer separated from the model runtime for unit tests.
 * Vectors must be L2-normalized and aligned with taxonomy/task input order.
 */
export function classifyTasksWithEmbeddings(
  taskNames: string[],
  taxonomy: TaxonomyRecord[],
  referenceVectors: number[][],
  taskVectors: number[][],
): ClassificationResult {
  if (referenceVectors.length !== taxonomy.length || taskVectors.length !== taskNames.length) {
    throw new Error('Embedding count does not match the input rows');
  }

  const indexed = taxonomy.map((record) => ({
    record,
    phrase: comparisonText(record.matchPhrase),
    phraseTokens: tokens(record.matchPhrase),
    contextTokens: tokens([
      record.activityClassification,
      record.activityType,
      record.activityDetails,
      record.type,
      record.typeName,
    ].join(' ')),
    classKey: [
      record.activityClassification,
      record.activityType,
      record.activityDetails,
      record.type,
      record.typeName,
    ].map(normalizeAr).join('\u001f'),
  }));

  const documentFrequency = new Map<string, number>();
  for (const entry of indexed) {
    const values = new Set([...entry.phraseTokens, ...entry.contextTokens]);
    for (const token of values) documentFrequency.set(token, (documentFrequency.get(token) ?? 0) + 1);
  }

  const idf = new Map<string, number>();
  for (const [token, frequency] of documentFrequency) {
    idf.set(token, Math.log(1 + (indexed.length + 0.5) / (frequency + 0.5)));
  }

  const uniqueResults = new Map<string, Omit<ClassifiedTaskRow, 'taskName'>>();
  const vectorByTask = new Map<string, number[]>();
  taskNames.forEach((name, index) => {
    const key = comparisonText(name);
    if (key && !vectorByTask.has(key)) vectorByTask.set(key, taskVectors[index]);
  });

  for (const [queryText, queryVector] of vectorByTask) {
    const queryTokens = tokens(queryText);
    const queryGrams = trigrams(queryText);

    if (!queryText || !taxonomy.length || !queryVector?.length) {
      uniqueResults.set(queryText, resultFor(null, 0, 'unmatched'));
      continue;
    }

    const ranked = indexed.map((entry, index) => {
      const semantic = Math.max(0, dot(queryVector, referenceVectors[index] ?? []));
      const lexical = lexicalScore(queryTokens, entry.phraseTokens, entry.contextTokens, idf);
      const character = dice(queryGrams, trigrams(entry.phrase));
      const direct = Boolean(entry.phrase && queryText.includes(entry.phrase));
      const specificity = Math.min(0.10, entry.phraseTokens.size * 0.015);
      // Semantic evidence is primary. Lexical and character overlap are supporting
      // signals only; they must not veto a valid Arabic paraphrase.
      const score = Math.min(
        1,
        semantic * 0.88 +
        lexical * 0.09 +
        character * 0.03 +
        (direct ? 0.20 + specificity : 0),
      );

      return {
        entry,
        score,
        semantic,
        direct,
        phraseWordCount: entry.phraseTokens.size,
        phraseLength: entry.phrase.length,
      };
    }).sort((a, b) =>
      b.score - a.score ||
      b.phraseLength - a.phraseLength
    );

    // First honour the workbook's V:AA lookup rule. Prefer the longest phrase
    // contained in the title; don't let a fuzzy semantic candidate override it.
    const directCandidates = ranked.filter((candidate) => candidate.direct);
    if (directCandidates.length) {
      const longestPhrase = Math.max(...directCandidates.map((candidate) => candidate.phraseLength));
      const mostSpecific = directCandidates.filter((candidate) => candidate.phraseLength === longestPhrase);

      // Collapse repeat examples only when their five output fields agree.
      const directByClass = new Map<string, typeof mostSpecific[number]>();
      for (const candidate of mostSpecific) {
        const existing = directByClass.get(candidate.entry.classKey);
        if (!existing || candidate.score > existing.score) {
          directByClass.set(candidate.entry.classKey, candidate);
        }
      }

      const directClasses = Array.from(directByClass.values()).sort((a, b) => b.score - a.score);
      if (directClasses.length === 1) {
        uniqueResults.set(queryText, resultFor(directClasses[0].entry.record, 1, 'matched'));
        continue;
      }

      // If equally specific direct phrases lead to different classes, use
      // semantic evidence only to resolve among those direct matches.
      const tieRanked = directClasses;
      const bestDirect = tieRanked[0];
      const secondDirect = tieRanked[1];
      const directMargin = bestDirect.score - (secondDirect?.score ?? 0);
      if (bestDirect.semantic >= 0.75 && directMargin >= 0.055) {
        uniqueResults.set(queryText, resultFor(bestDirect.entry.record, bestDirect.score, 'matched'));
        continue;
      }
      uniqueResults.set(queryText, resultFor(bestDirect.entry.record, bestDirect.score, 'review'));
      continue;
    }

    // No V-phrase hit: compare the task semantically against every taxonomy row.
    const bestByClass = new Map<string, typeof ranked[number]>();
    for (const candidate of ranked) {
      const existing = bestByClass.get(candidate.entry.classKey);
      if (!existing || candidate.score > existing.score) {
        bestByClass.set(candidate.entry.classKey, candidate);
      }
    }

    const classes = Array.from(bestByClass.values()).sort((a, b) => b.score - a.score);
    const best = classes[0];
    if (!best) {
      uniqueResults.set(queryText, resultFor(null, 0, 'unmatched'));
      continue;
    }

    const second = classes[1];
    const margin = best.score - (second?.score ?? 0);

    // Precision-first: uncertain suggestions are not exported as confirmed labels.
    const status: ClassifiedTaskRow['status'] =
      best.semantic >= 0.78 && best.score >= 0.68 && margin >= 0.045
        ? 'matched'
        : best.semantic >= 0.60 && best.score >= 0.52
          ? 'review'
          : 'unmatched';

    uniqueResults.set(
      queryText,
      resultFor(best.entry.record, best.score, status),
    );
  }

  const rows: ClassifiedTaskRow[] = taskNames.map((taskName) => ({
    taskName,
    ...(uniqueResults.get(comparisonText(taskName)) ?? resultFor(null, 0, 'unmatched')),
  }));

  return {
    rows,
    matched: rows.filter((row) => row.status === 'matched').length,
    needsReview: rows.filter((row) => row.status === 'review').length,
    unmatched: rows.filter((row) => row.status === 'unmatched').length,
  };
}

/** Runs hybrid matching locally: exact reference phrases first, then semantic top-candidates. */
export async function classifyTasksSemantically(
  taskNames: string[],
  taxonomy: TaxonomyRecord[],
  onProgress?: (progress: ClassificationWorkProgress) => void,
): Promise<ClassificationResult> {
  const uniqueQueries = Array.from(new Set(taskNames.map(comparisonText).filter(Boolean)));
  const resolved = new Map<string, Omit<ClassifiedTaskRow, 'taskName'>>();
  const unresolved: string[] = [];
  const localAiWarnings: string[] = [];

  const indexed = taxonomy.map((record) => ({
    record,
    phrase: comparisonText(record.matchPhrase),
    phraseTokens: tokens(record.matchPhrase),
    contextTokens: tokens([
      record.activityClassification,
      record.activityType,
      record.activityDetails,
      record.type,
      record.typeName,
    ].join(' ')),
    classKey: [
      record.activityClassification,
      record.activityType,
      record.activityDetails,
      record.type,
      record.typeName,
    ].map(normalizeAr).join('\u001f'),
  }));

  // Build a lightweight inverse-frequency model for hybrid retrieval. Rare,
  // meaningful Arabic terms matter more than generic words shared by many rows.
  const retrievalDocumentFrequency = new Map<string, number>();
  for (const entry of indexed) {
    for (const token of new Set([...entry.phraseTokens, ...entry.contextTokens])) {
      retrievalDocumentFrequency.set(token, (retrievalDocumentFrequency.get(token) ?? 0) + 1);
    }
  }
  const retrievalIdf = new Map<string, number>();
  for (const [token, frequency] of retrievalDocumentFrequency) {
    retrievalIdf.set(token, Math.log(1 + (indexed.length + 0.5) / (frequency + 0.5)));
  }

  // Pass one preserves the user's original V:AA SEARCH rule.
  uniqueQueries.forEach((query, queryIndex) => {
    const matches = indexed.filter((entry) => entry.phrase && query.includes(entry.phrase));
    if (!matches.length) {
      unresolved.push(query);
      return;
    }

    const longest = Math.max(...matches.map((entry) => entry.phrase.length));
    const mostSpecific = matches.filter((entry) => entry.phrase.length === longest);
    const distinct = new Map<string, typeof mostSpecific[number]>();
    for (const entry of mostSpecific) {
      if (!distinct.has(entry.classKey)) distinct.set(entry.classKey, entry);
    }
    const choices = Array.from(distinct.values());

    if (choices.length === 1) {
      resolved.set(query, resultFor(choices[0].record, 1, 'matched'));
    } else {
      // Conflicting exact phrase matches must be judged by the local reasoning model.
      unresolved.push(query);
    }

    onProgress?.({ stage: 'matching', done: queryIndex + 1, total: uniqueQueries.length });
  });

  if (unresolved.length) {
    // IMPORTANT: do not build the semantic shortlist from shared words.
    // That old gate discarded valid Arabic paraphrases before the model saw them.
    // Index every distinct reference passage once, then rank every unresolved task
    // against the complete reference set using vector similarity.
    const referenceEntries = new Map<string, TaxonomyRecord>();
    for (const entry of indexed) {
      const passage = passageFor(entry.record);
      const key = 'reference:' + entry.classKey + '\u001f' + entry.phrase + '\u001f' + passage;
      if (!referenceEntries.has(key)) referenceEntries.set(key, entry.record);
    }

    const uniqueReferences = Array.from(referenceEntries.entries());
    const referenceRecords = uniqueReferences.map(([, record]) => record);
    const referenceTexts = referenceRecords.map(passageFor);

    const indexId = referenceIndexId(referenceRecords);
    let referenceVectors = await loadStoredReferenceIndex(indexId, referenceRecords.length);

    if (referenceVectors) {
      // Daily runs reuse the persisted local index instead of recalculating 5,513 vectors.
      onProgress?.({
        stage: 'reference-cache',
        done: referenceRecords.length,
        total: referenceRecords.length,
      });
    } else {
      referenceVectors = await encodeTexts(
        referenceTexts,
        (done, total) => onProgress?.({ stage: 'reference-index', done, total }),
      );
      // Saving is best-effort: a browser storage restriction must not fail the run.
      await saveReferenceIndex(indexId, referenceVectors);
    }

    // Bound peak memory for large pasted lists. We encode and classify a small
    // batch of queries at a time while retaining the full reference index.
    const queryBatchSize = 24;
    for (let start = 0; start < unresolved.length; start += queryBatchSize) {
      const batch = unresolved.slice(start, start + queryBatchSize);
      const queryVectors = await encodeTexts(
        batch.map((query) => 'query: ' + query),
        (done) => onProgress?.({
          stage: 'embedding',
          done: start + done,
          total: unresolved.length,
        }),
      );

      const batchResult = classifyTasksWithEmbeddings(
        batch,
        referenceRecords,
        referenceVectors,
        queryVectors,
      );

      const batchRows = new Map(batchResult.rows.map((row) => [comparisonText(row.taskName), row]));
      const localAiWork: Array<{
        task: LocalAiTask;
        candidates: Array<{ record: TaxonomyRecord; similarity: number; id: string }>;
        fallback: ClassifiedTaskRow;
      }> = [];

      // Clear semantic matches stay automatic. The stronger local reasoning
      // model is reserved for uncertain rows where judgment can improve recall.
      for (let queryIndex = 0; queryIndex < batch.length; queryIndex++) {
        const query = batch[queryIndex];
        const fallback = batchRows.get(comparisonText(query));
        if (!fallback) continue;

        const queryText = query;
        const queryTokens = tokens(queryText);
        const queryGrams = trigrams(queryText);
        const ranked = referenceRecords.map((record, referenceIndex) => {
          const similarity = Math.max(0, dot(queryVectors[queryIndex] ?? [], referenceVectors[referenceIndex] ?? []));
          const phrase = comparisonText(record.matchPhrase);
          const phraseTokens = tokens(record.matchPhrase);
          const contextTokens = tokens([
            record.activityClassification,
            record.activityType,
            record.activityDetails,
            record.type,
            record.typeName,
          ].join(' '));
          const lexical = lexicalScore(queryTokens, phraseTokens, contextTokens, retrievalIdf);
          const character = dice(queryGrams, trigrams(phrase));
          const direct = Boolean(phrase && queryText.includes(phrase));
          const retrievalScore = Math.min(
            1,
            similarity * 0.72 + lexical * 0.20 + character * 0.08 + (direct ? 0.12 : 0),
          );
          return {
            record,
            similarity,
            retrievalScore,
            classKey: [
              record.activityClassification,
              record.activityType,
              record.activityDetails,
              record.type,
              record.typeName,
            ].map(normalizeAr).join('\u001f'),
            diversityKey: [
              record.activityClassification,
              record.activityType || record.typeName,
            ].map(normalizeAr).join('\u001f'),
          };
        }).sort((left, right) =>
          right.retrievalScore - left.retrievalScore ||
          right.similarity - left.similarity
        );

        // Collapse identical output classes, then build a wider shortlist. First
        // take the strongest representative from distinct operational families;
        // only then fill remaining slots with the next best classes. This keeps
        // one crowded category from hiding a valid alternative.
        const byClass = new Map<string, typeof ranked[number]>();
        for (const candidate of ranked) {
          if (!byClass.has(candidate.classKey)) byClass.set(candidate.classKey, candidate);
        }
        const classRanked = Array.from(byClass.values()).sort((left, right) =>
          right.retrievalScore - left.retrievalScore ||
          right.similarity - left.similarity
        );
        const chosen = new Set<string>();
        const candidates: typeof classRanked = [];
        const groupCounts = new Map<string, number>();
        for (const candidate of classRanked) {
          const count = groupCounts.get(candidate.diversityKey) ?? 0;
          if (count === 0) {
            candidates.push(candidate);
            chosen.add(candidate.classKey);
            groupCounts.set(candidate.diversityKey, 1);
            if (candidates.length === 8) break;
          }
        }
        if (candidates.length < 10) {
          for (const candidate of classRanked) {
            if (chosen.has(candidate.classKey)) continue;
            candidates.push(candidate);
            chosen.add(candidate.classKey);
            if (candidates.length === 10) break;
          }
        }
        const numberedCandidates = candidates.map((candidate, index) => ({
          ...candidate,
          id: 'C' + (index + 1),
        }));

        const modelCandidates: LocalAiCandidate[] = numberedCandidates.map((candidate) => ({
          id: candidate.id,
          matchPhrase: candidate.record.matchPhrase,
          activityClassification: candidate.record.activityClassification,
          activityType: candidate.record.activityType,
          activityDetails: candidate.record.activityDetails,
          type: candidate.record.type,
          typeName: candidate.record.typeName,
          similarity: candidate.similarity,
          retrievalScore: candidate.retrievalScore,
        }));

        localAiWork.push({
          task: {
            id: 'T' + (start + queryIndex + 1),
            text: query,
            candidates: modelCandidates,
          },
          candidates: numberedCandidates,
          fallback,
        });
      }

      const reasoningBatchSize = 4;
      for (let reasoningStart = 0; reasoningStart < localAiWork.length; reasoningStart += reasoningBatchSize) {
        const reasoningBatch = localAiWork.slice(reasoningStart, reasoningStart + reasoningBatchSize);
        onProgress?.({
          stage: 'reasoning',
          done: reasoningStart,
          total: localAiWork.length,
        });
        try {
          const decisions = await reasonAboutTaskBatch(reasoningBatch.map((item) => item.task));
          const decisionsByTask = new Map(decisions.map((decision) => [decision.task_id, decision]));

          for (const item of reasoningBatch) {
            const decision = decisionsByTask.get(item.task.id);
            const selected = decision?.candidate_id
              ? item.candidates.find((candidate) => candidate.id === decision.candidate_id)
              : undefined;

            let classification: Omit<ClassifiedTaskRow, 'taskName'>;
            if (selected && decision?.confidence !== 'none') {
              const status: ClassifiedTaskRow['status'] =
                decision?.confidence === 'high' && selected.similarity >= 0.78
                  ? 'matched'
                  : 'review';
              classification = resultFor(selected.record, selected.similarity, status);
            } else {
              // Even when Qwen rejects all candidates, show the nearest taxonomy
              // option as a low-confidence suggestion. The yellow row makes clear
              // that it is not a confirmed classification.
              const nearest = item.candidates[0];
              classification = nearest
                ? resultFor(nearest.record, nearest.similarity, 'review')
                : resultFor(null, 0, 'unmatched');
            }

            resolved.set(comparisonText(item.task.text), classification);
          }
        } catch (error) {
          // Keep the semantic suggestions, but never promote them to confirmed.
          for (const item of reasoningBatch) {
            const nearest = item.candidates[0];
            const classification = nearest
              ? resultFor(nearest.record, nearest.similarity, 'review')
              : resultFor(null, 0, 'unmatched');
            resolved.set(comparisonText(item.task.text), classification);
          }
          localAiWarnings.push(
            error instanceof Error ? error.message : 'تعذر إكمال المراجعة بالذكاء المحلي.',
          );
          // Avoid repeating a failed long request for every remaining batch.
          for (const remaining of localAiWork.slice(reasoningStart + reasoningBatchSize)) {
            const nearest = remaining.candidates[0];
            resolved.set(
              comparisonText(remaining.task.text),
              nearest
                ? resultFor(nearest.record, nearest.similarity, 'review')
                : resultFor(null, 0, 'unmatched'),
            );
          }
          break;
        }

        onProgress?.({
          stage: 'reasoning',
          done: Math.min(reasoningStart + reasoningBatch.length, localAiWork.length),
          total: localAiWork.length,
        });
      }

      onProgress?.({
        stage: 'matching',
        done: Math.min(start + batch.length, unresolved.length),
        total: unresolved.length,
      });
    }
  }

  const rows: ClassifiedTaskRow[] = taskNames.map((taskName) => ({
    taskName,
    ...(resolved.get(comparisonText(taskName)) ?? resultFor(null, 0, 'unmatched')),
  }));

  return {
    rows,
    matched: rows.filter((row) => row.status === 'matched').length,
    needsReview: rows.filter((row) => row.status === 'review').length,
    unmatched: rows.filter((row) => row.status === 'unmatched').length,
    ...(localAiWarnings.length ? { warnings: Array.from(new Set(localAiWarnings)) } : {}),
  };
}
