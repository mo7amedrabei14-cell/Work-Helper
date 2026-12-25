import { normalizeAr } from '../../lib/normalize';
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
const referenceVectorCache = new WeakMap<TaxonomyRecord[], Promise<number[][]>>();
const semanticVectorCache = new Map<string, number[]>();

export interface ClassificationWorkProgress {
  stage: 'matching' | 'reference-index' | 'embedding';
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

async function encodeCached(
  keys: string[],
  texts: string[],
  onProgress?: (done: number, total: number) => void,
): Promise<number[][]> {
  const missing = new Map<string, string>();
  keys.forEach((key, index) => {
    if (!semanticVectorCache.has(key) && !missing.has(key)) {
      missing.set(key, texts[index]);
    }
  });

  const missingEntries = Array.from(missing.entries());
  if (missingEntries.length) {
    const vectors = await encodeTexts(
      missingEntries.map(([, text]) => text),
      (done) => onProgress?.(done, missingEntries.length),
    );
    missingEntries.forEach(([key], index) => semanticVectorCache.set(key, vectors[index]));
  } else {
    onProgress?.(keys.length, keys.length);
  }

  return keys.map((key) => {
    const vector = semanticVectorCache.get(key);
    if (!vector) throw new Error('Missing cached semantic vector');
    return vector;
  });
}

async function getReferenceVectors(records: TaxonomyRecord[]): Promise<number[][]> {
  let cached = referenceVectorCache.get(records);
  if (!cached) {
    cached = encodeTexts(records.map(passageFor));
    referenceVectorCache.set(records, cached);
    try {
      return await cached;
    } catch (error) {
      referenceVectorCache.delete(records);
      throw error;
    }
  }
  return cached;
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
      resolved.set(query, resultFor(choices[0].record, 0.5, 'review'));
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
    const referenceKeys = uniqueReferences.map(([key]) => key);
    const referenceRecords = uniqueReferences.map(([, record]) => record);
    const referenceTexts = referenceRecords.map(passageFor);

    const referenceVectors = await encodeCached(
      referenceKeys,
      referenceTexts,
      (done, total) => onProgress?.({ stage: 'reference-index', done, total }),
    );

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

      for (const row of batchResult.rows) {
        const { taskName, ...classification } = row;
        resolved.set(comparisonText(taskName), classification);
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
  };
}
