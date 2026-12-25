import { cellText, normalizeAr } from '../../lib/normalize';
import type { SheetTable } from '../../lib/excel';

export const CLASSIFICATION_COLUMNS = [
  { header: 'تصنيف النشاط', key: 'activityClassification', width: 22 },
  { header: 'نوع النشاط', key: 'activityType', width: 22 },
  { header: 'تفاصيل النشاط', key: 'activityDetails', width: 42 },
  { header: 'النوع', key: 'type', width: 20 },
  { header: 'اسم النوع', key: 'typeName', width: 28 },
  { header: 'نوع الحدث', key: 'eventType', width: 18 },
  { header: 'اسم المهمة', key: 'taskName', width: 48 },
] as const;

export interface TaxonomyRecord {
  matchPhrase: string;
  activityClassification: string;
  activityType: string;
  activityDetails: string;
  type: string;
  typeName: string;
}

export interface ClassifiedTaskRow extends TaxonomyRecord {
  eventType: '';
  taskName: string;
  score: number;
  status: 'matched' | 'review' | 'unmatched';
  matchedType: string;
}

export interface ClassificationResult {
  rows: ClassifiedTaskRow[];
  matched: number;
  needsReview: number;
  unmatched: number;
  warnings?: string[];
}

export type TaxonomyParseResult =
  | { ok: true; sheetName: string; records: TaxonomyRecord[] }
  | { ok: false; error: string };

type TaxonomyField = Exclude<keyof TaxonomyRecord, 'matchPhrase'>;

const FIELD_ALIASES: Record<TaxonomyField, string[]> = {
  activityClassification: ['تصنيف النشاط', 'activity classification', 'activity category'],
  activityType: ['نوع النشاط', 'activity type'],
  activityDetails: ['تفاصيل النشاط', 'وصف النشاط', 'activity details', 'activity description'],
  type: ['النوع', 'classification type'],
  typeName: ['اسم النوع', 'اسم نوع النشاط', 'اسم التصنيف', 'type name', 'classification name'],
};

const MATCH_PHRASE_ALIASES = [
  'اسم المهمة', 'اسم الاستمارة', 'اسم النشاط', 'عبارة البحث', 'كلمة البحث',
  'النص المرجعي', 'المهمة المرجعية', 'task name', 'search phrase', 'keyword', 'match phrase',
];
const FIELDS = Object.keys(FIELD_ALIASES) as TaxonomyField[];

interface HeaderMap {
  fields: Record<TaxonomyField, number>;
  matchPhrase: number;
}

function findHeaderMap(headers: unknown[]): HeaderMap | null {
  const fields = {} as Record<TaxonomyField, number>;

  for (const field of FIELDS) {
    fields[field] = -1;
    const aliases = FIELD_ALIASES[field].map(normalizeAr);
    for (let i = 0; i < headers.length; i++) {
      const header = normalizeAr(headers[i]);
      if (!header) continue;
      if (aliases.some((alias) => header === alias || (alias.length > 6 && header.includes(alias)))) {
        fields[field] = i;
        break;
      }
    }
  }

  if (!FIELDS.every((field) => fields[field] >= 0)) return null;

  const phraseAliases = MATCH_PHRASE_ALIASES.map(normalizeAr);
  let matchPhrase = -1;
  for (let i = 0; i < headers.length; i++) {
    const header = normalizeAr(headers[i]);
    if (header && phraseAliases.some((alias) => header === alias)) {
      matchPhrase = i;
      break;
    }
  }

  // Formula-compatible fallback: V is the search phrase immediately before W:AA.
  if (matchPhrase < 0) {
    const columns = FIELDS.map((field) => fields[field]).sort((a, b) => a - b);
    const contiguous = columns.every((column, index) => index === 0 || column === columns[index - 1] + 1);
    if (contiguous && columns[0] > 0) matchPhrase = columns[0] - 1;
  }

  return { fields, matchPhrase };
}

/** Read all taxonomy tabs, including short rule/alias tabs. */
export function parseTaxonomySheets(sheets: SheetTable[]): TaxonomyParseResult {
  const expected = 'تصنيف النشاط، نوع النشاط، تفاصيل النشاط، النوع، اسم النوع';
  const records: TaxonomyRecord[] = [];
  const seen = new Set<string>();
  const usedSheets: string[] = [];

  for (const sheet of sheets) {
    const limit = Math.min(sheet.rows.length, 30);
    let sheetHasRecords = false;

    for (let headerRow = 0; headerRow < limit; headerRow++) {
      const mapping = findHeaderMap(sheet.rows[headerRow] ?? []);
      if (!mapping) continue;

      for (let rowIndex = headerRow + 1; rowIndex < sheet.rows.length; rowIndex++) {
        const row = sheet.rows[rowIndex] ?? [];
        const record: TaxonomyRecord = {
          matchPhrase: mapping.matchPhrase >= 0 ? cellText(row[mapping.matchPhrase]) : '',
          activityClassification: cellText(row[mapping.fields.activityClassification]),
          activityType: cellText(row[mapping.fields.activityType]),
          activityDetails: cellText(row[mapping.fields.activityDetails]),
          type: cellText(row[mapping.fields.type]),
          typeName: cellText(row[mapping.fields.typeName]),
        };

        // V:AA is a reference row even when one of its five output cells is blank.
        // Keep it as long as it contains a lookup phrase or at least one output value.
        if (!record.matchPhrase && !FIELDS.some((field) => record[field])) continue;
        const key = [
          normalizeAr(record.matchPhrase),
          ...FIELDS.map((field) => normalizeAr(record[field])),
        ].join('\u001f');
        if (seen.has(key)) continue;
        seen.add(key);
        records.push(record);
        sheetHasRecords = true;
      }
    }

    if (sheetHasRecords) usedSheets.push(sheet.name);
  }

  if (records.length) return { ok: true, sheetName: usedSheets.join('، '), records };
  return { ok: false, error: 'مش لاقي شيت مرجعي مكتمل. لازم يحتوي على الأعمدة الخمسة: ' + expected + '.' };
}

const STOP_WORDS = new Set([
  'في', 'من', 'الى', 'علي', 'عن', 'مع', 'ثم', 'تم', 'يتم', 'قد', 'لقد',
  'هذا', 'هذه', 'ذلك', 'تلك', 'التي', 'الذي', 'الذين', 'هو', 'هي', 'هم', 'هن',
  'كان', 'كانت', 'يكون', 'تكون', 'حيث', 'خلال', 'بعد', 'قبل', 'ضمن', 'لدي',
  'بشأن', 'بهدف', 'بخصوص', 'بشكل', 'بما', 'عند', 'اثناء', 'نحو', 'حتى', 'بين',
  'او', 'كل', 'بعض', 'مهمه', 'المهمه', 'استماره', 'استمارات', 'نشاط', 'انشطه',
  'عمليه', 'العمليه', 'تنفيذ', 'القيام', 'المتعلقه', 'الخاصه', 'تابع', 'تابعه',
  'مشروع', 'فريق', 'مقر', 'مستشفي', 'مستشفى',
]);

// Keep different operational intents separate. In particular, "دعم نفسي"
// must not become equivalent to material aid or food distribution.
const SYNONYM_GROUPS: { key: string; words: string[] }[] = [
  { key: 'aid', words: ['مساعده', 'مساعدات', 'معونه', 'معونات', 'اغاثه', 'اغاثي', 'اعانه', 'اغاثات'] },
  { key: 'support', words: ['دعم', 'مسانده', 'اسناد', 'مساعده معنويه'] },
  { key: 'deliver', words: ['توزيع', 'توزيعات', 'تسليم', 'تسليمات', 'صرف', 'ايصال', 'توصيل'] },
  { key: 'provide', words: ['تقديم', 'توفير', 'تلبيه', 'تلبية'] },
  { key: 'food', words: ['غذاء', 'غذائي', 'غذائيه', 'اطعمه', 'طعام', 'وجبه', 'وجبات', 'فاكهه', 'فواكه', 'ثمار', 'طبق', 'اطباق'] },
  { key: 'medical', words: ['طبي', 'طبيه', 'صحي', 'صحيه', 'صحه', 'علاج', 'علاجي', 'اسعاف', 'اسعافات', 'تمريض', 'كشف', 'فحص', 'فحوصات', 'عياده', 'قافله', 'قوافل'] },
  { key: 'psychological', words: ['نفسي', 'نفسيه', 'نفسيا', 'الصحه النفسيه'] },
  { key: 'shelter', words: ['ايواء', 'مأوي', 'مأوى', 'مركز ايواء', 'استضافه', 'اقامه', 'اسكان', 'سكن', 'مبيت'] },
  { key: 'evacuation', words: ['اخلاء', 'اجلاء', 'نقل', 'ترحيل', 'انقاذ', 'تحريك'] },
  { key: 'training', words: ['تدريب', 'تاهيل', 'تأهيل', 'دوره', 'دورات', 'ورشه', 'ورش', 'محاضره', 'تمرين', 'مناوره', 'محاكاه'] },
  { key: 'awareness', words: ['توعيه', 'تثقيف', 'توعوي', 'توعويه', 'ارشاد', 'تثقيفي'] },
  { key: 'education', words: ['تعليميه', 'تعليمي', 'تعليم', 'مهارات', 'حياتيه', 'حياتي'] },
  { key: 'volunteer', words: ['متطوع', 'متطوعين', 'تطوع', 'متطوعه', 'متطوعون'] },
  { key: 'clothing', words: ['ملابس', 'كساء', 'ملبوسات', 'بطانيه', 'بطاطين', 'اغطيه', 'غطاء'] },
  { key: 'water', words: ['مياه', 'ماء', 'مياه شرب', 'مياه صالحه', 'تنقيه', 'اصحاح'] },
  { key: 'incident', words: ['حادث', 'حوادث', 'اصطدام', 'تصادم', 'مرور', 'سير', 'طرق', 'مركبات', 'حريق', 'حرائق'] },
  { key: 'logistics', words: ['لوجستي', 'لوجستيه', 'امداد', 'امدادات', 'تجهيز', 'اعداد', 'تحضير', 'توريد', 'شاحنات', 'تحركات'] },
  { key: 'warehouse', words: ['مخزن', 'مخازن', 'جرد', 'ترتيب', 'فرز', 'تعبئه', 'مستودع', 'مستودعات'] },
  { key: 'registration', words: ['تسجيل', 'حصر', 'استقبال', 'تسجيل بيانات', 'تحديث بيانات', 'رصد'] },
  { key: 'coordination', words: ['تنسيق', 'تنظيم', 'اداره', 'اداري', 'متابعه', 'اشراف'] },
  { key: 'documentation', words: ['توثيق', 'اعلام', 'اعلامي', 'تغطية', 'تغطيه', 'تصوير', 'فيديو'] },
  { key: 'safety', words: ['سلامه', 'امن', 'امان', 'وقايه', 'حمايه', 'تامين', 'تأمين', 'حراسه', 'حراسة'] },
  { key: 'event', words: ['مباراه', 'مباراة', 'بطوله', 'بطولة', 'فعاليات', 'فعاليه', 'فعالية', 'مهرجان', 'حفل', 'سباق', 'مسابقه'] },
  { key: 'sports', words: ['كره', 'كرة', 'سله', 'السله', 'يد', 'جودو', 'رياضي', 'رياضيه', 'رياضه'] },
  { key: 'reception', words: ['استقبال', 'ترحيب', 'توديع', 'مغادره', 'وفود'] },
];

const SYNONYM_MAP = new Map<string, string>();
for (const group of SYNONYM_GROUPS) {
  for (const word of group.words) SYNONYM_MAP.set(normalizeAr(word), group.key);
}

function lightStem(token: string): string {
  let value = token;
  if (/^(وال|بال|كال|فال|ولل|فلل)/.test(value) && value.length > 6) value = value.slice(3);
  else if (value.startsWith('لل') && value.length > 5) value = value.slice(2);
  else if (value.startsWith('ال') && value.length > 4) value = value.slice(2);
  else if (/^[وفبكل]/.test(value) && value.length > 4) value = value.slice(1);

  if (value.length > 5 && (value.endsWith('ات') || value.endsWith('ون') || value.endsWith('ين'))) {
    value = value.slice(0, -2);
  } else if (value.length > 5 && (value.endsWith('ها') || value.endsWith('هم') || value.endsWith('هن'))) {
    value = value.slice(0, -2);
  } else if (value.length > 4 && value.endsWith('ه')) {
    value = value.slice(0, -1);
  }
  return value;
}

function signature(token: string): string {
  const normalized = normalizeAr(token);
  const stemmed = lightStem(normalized);
  return SYNONYM_MAP.get(normalized) ?? SYNONYM_MAP.get(stemmed) ?? stemmed;
}

/** Strip form boilerplate and changing open-task counters before comparison. */
function comparisonText(value: string): string {
  let normalized = normalizeAr(value);
  normalized = normalized.replace(/\s+(?:مفتوحه|مغلقه|عاديه)\s+اليوم\b.*$/u, '');
  normalized = normalized.replace(/\s+\d{1,2}[-/.]\d{1,2}[-/.]\d{2,4}\s*$/u, '');
  normalized = normalized
    .replace(/\bاستماره\b/g, ' ')
    .replace(/\bمهمه\b/g, ' ');
  return normalized.replace(/\s+/g, ' ').trim();
}

function tokenSet(value: string): Set<string> {
  const tokens = new Set<string>();
  for (const word of comparisonText(value).split(' ')) {
    if (word.length < 2 || STOP_WORDS.has(word)) continue;
    const key = signature(word);
    if (key.length > 1 && !STOP_WORDS.has(key)) tokens.add(key);
  }
  return tokens;
}

function charGrams(value: string): Set<string> {
  const compact = comparisonText(value).replace(/\s+/g, '');
  const grams = new Set<string>();
  if (compact.length < 3) {
    if (compact) grams.add(compact);
    return grams;
  }
  for (let i = 0; i <= compact.length - 3; i++) grams.add(compact.slice(i, i + 3));
  return grams;
}

function diceSimilarity(left: Set<string>, right: Set<string>): number {
  if (!left.size || !right.size) return 0;
  let overlap = 0;
  for (const item of left) if (right.has(item)) overlap++;
  return (2 * overlap) / (left.size + right.size);
}

interface IndexedRecord {
  record: TaxonomyRecord;
  fields: Record<TaxonomyField, Set<string>>;
  phraseTokens: Set<string>;
  allTokens: Set<string>;
  fieldTokens: Set<string>;
  phraseGrams: Set<string>;
  normalizedPhrase: string;
  phraseWordCount: number;
  classKey: string;
}

function indexRecord(record: TaxonomyRecord): IndexedRecord {
  const fields = {} as Record<TaxonomyField, Set<string>>;
  for (const field of FIELDS) fields[field] = tokenSet(record[field]);

  const phraseTokens = tokenSet(record.matchPhrase);
  const allTokens = new Set<string>(phraseTokens);
  const fieldTokens = new Set<string>();
  for (const field of FIELDS) {
    for (const token of fields[field]) {
      allTokens.add(token);
      fieldTokens.add(token);
    }
  }

  const normalizedPhrase = comparisonText(record.matchPhrase);
  const classKey = FIELDS.map((field) => normalizeAr(record[field])).join('\u001f');

  return {
    record,
    fields,
    phraseTokens,
    allTokens,
    fieldTokens,
    phraseGrams: charGrams(normalizedPhrase),
    normalizedPhrase,
    phraseWordCount: normalizedPhrase ? normalizedPhrase.split(' ').filter(Boolean).length : 0,
    classKey,
  };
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
    score: Number(score.toFixed(4)),
    status,
    matchedType: record?.typeName ?? '',
  };
}

function weightOf(token: string, idf: Map<string, number>): number {
  return idf.get(token) ?? 1;
}

function totalWeight(tokens: Set<string>, idf: Map<string, number>): number {
  let total = 0;
  for (const token of tokens) total += weightOf(token, idf);
  return total || 1;
}

function overlapWeight(left: Set<string>, right: Set<string>, idf: Map<string, number>): number {
  let total = 0;
  for (const token of left) if (right.has(token)) total += weightOf(token, idf);
  return total;
}

interface RankedCandidate {
  entry: IndexedRecord;
  score: number;
  phraseCoverage: number;
  queryCoverage: number;
  contextScore: number;
  direct: boolean;
  prefix: boolean;
  overlapCount: number;
}

function rankCandidate(
  entry: IndexedRecord,
  queryCore: string,
  queryTokens: Set<string>,
  queryGrams: Set<string>,
  idf: Map<string, number>,
): RankedCandidate {
  const phraseWeight = totalWeight(entry.phraseTokens, idf);
  const queryWeight = totalWeight(queryTokens, idf);
  const phraseOverlap = overlapWeight(entry.phraseTokens, queryTokens, idf);
  const phraseCoverage = entry.phraseTokens.size ? phraseOverlap / phraseWeight : 0;
  const queryCoverage = phraseOverlap / queryWeight;
  const f1 = phraseCoverage + queryCoverage > 0
    ? (2 * phraseCoverage * queryCoverage) / (phraseCoverage + queryCoverage)
    : 0;
  const charScore = diceSimilarity(queryGrams, entry.phraseGrams);

  const fieldWeights: Record<TaxonomyField, number> = {
    activityClassification: 0.72,
    activityType: 1.12,
    activityDetails: 1.22,
    type: 0.92,
    typeName: 1.08,
  };

  let contextScore = 0;
  for (const field of FIELDS) {
    const fieldOverlap = overlapWeight(entry.fields[field], queryTokens, idf);
    const fieldScore = fieldOverlap / queryWeight;
    contextScore = Math.max(contextScore, fieldScore * fieldWeights[field]);
  }
  contextScore = Math.min(1, contextScore);

  const direct = Boolean(entry.normalizedPhrase && queryCore.includes(entry.normalizedPhrase));
  const prefix = Boolean(entry.normalizedPhrase && queryCore.startsWith(entry.normalizedPhrase));
  const hasPhrase = entry.phraseTokens.size > 0;

  let score = hasPhrase
    ? phraseCoverage * 0.39 +
      queryCoverage * 0.19 +
      f1 * 0.13 +
      charScore * 0.10 +
      contextScore * 0.19
    : contextScore * 0.78 + charScore * 0.22;

  if (direct) score += entry.phraseWordCount >= 2 ? 0.09 : 0.025;
  if (prefix) score += entry.phraseWordCount >= 2 ? 0.06 : 0.035;

  // A one-word generic rule such as "تأمين" must not outrank a more specific
  // phrase unless the rest of the task supports that same classification.
  if (entry.phraseWordCount <= 1 && queryTokens.size >= 3 && contextScore < 0.55) {
    score -= 0.10;
  }

  return {
    entry,
    score: Math.max(0, Math.min(1, score)),
    phraseCoverage,
    queryCoverage,
    contextScore,
    direct,
    prefix,
    overlapCount: [...queryTokens].filter((token) =>
      entry.phraseTokens.has(token) || entry.fieldTokens.has(token)
    ).length,
  };
}

/**
 * Ranks all plausible reference rows using weighted phrase coverage, query
 * coverage, Arabic fuzzy similarity, action/context fields and exact phrase
 * position. Equivalent reference rows are collapsed by their five output
 * values, so duplicate examples do not create false ambiguity.
 */
export function classifyTasks(taskNames: string[], taxonomy: TaxonomyRecord[]): ClassificationResult {
  const indexed = taxonomy.map(indexRecord);
  const documentFrequency = new Map<string, number>();

  for (const entry of indexed) {
    for (const token of entry.allTokens) {
      documentFrequency.set(token, (documentFrequency.get(token) ?? 0) + 1);
    }
  }

  const idf = new Map<string, number>();
  for (const [token, frequency] of documentFrequency) {
    idf.set(token, Math.log(1 + (indexed.length + 0.5) / (frequency + 0.5)));
  }

  const inverted = new Map<string, number[]>();
  for (let i = 0; i < indexed.length; i++) {
    for (const token of indexed[i].allTokens) {
      const list = inverted.get(token) ?? [];
      list.push(i);
      inverted.set(token, list);
    }
  }

  const uniqueResults = new Map<string, Omit<ClassifiedTaskRow, 'taskName'>>();

  for (const taskName of taskNames) {
    const queryCore = comparisonText(taskName);
    const normalizedTask = normalizeAr(taskName);
    if (!normalizedTask || uniqueResults.has(normalizedTask)) continue;

    const queryTokens = tokenSet(taskName);
    if (!queryTokens.size || !indexed.length) {
      uniqueResults.set(normalizedTask, resultFor(null, 0, 'unmatched'));
      continue;
    }

    const candidateIds = new Set<number>();
    for (const token of queryTokens) {
      for (const id of inverted.get(token) ?? []) candidateIds.add(id);
    }

    if (!candidateIds.size) {
      uniqueResults.set(normalizedTask, resultFor(null, 0, 'unmatched'));
      continue;
    }

    const queryGrams = charGrams(taskName);
    const ranked = Array.from(candidateIds)
      .map((id) => rankCandidate(indexed[id], queryCore, queryTokens, queryGrams, idf))
      .filter((candidate) => candidate.overlapCount > 0)
      .sort((a, b) =>
        b.score - a.score ||
        b.phraseCoverage - a.phraseCoverage ||
        b.entry.phraseWordCount - a.entry.phraseWordCount
      );

    // Compare distinct output classifications, not repeated examples of the
    // same classification. This prevents 100 similar historical task rows
    // from overpowering one clear reference class.
    const bestByClassification = new Map<string, RankedCandidate>();
    for (const candidate of ranked) {
      const key = candidate.entry.classKey;
      const existing = bestByClassification.get(key);
      if (!existing || candidate.score > existing.score) bestByClassification.set(key, candidate);
    }

    const classRanked = Array.from(bestByClassification.values()).sort((a, b) => b.score - a.score);
    const best = classRanked[0];
    const secondScore = classRanked[1]?.score ?? 0;
    const bestScore = best?.score ?? 0;
    const margin = bestScore - secondScore;
    const hasSpecificPhrase = Boolean(best && best.entry.phraseWordCount >= 2);
    const strongDirect = Boolean(best && best.direct && best.phraseCoverage >= 0.78 && hasSpecificPhrase);
    const startsWithSpecificAction = Boolean(best && best.prefix && hasSpecificPhrase && best.phraseCoverage >= 0.78);
    const enoughEvidence = Boolean(best && (
      best.overlapCount >= 2 ||
      ((strongDirect || startsWithSpecificAction) && best.entry.phraseWordCount >= 2)
    ));

    const status: ClassifiedTaskRow['status'] =
      best && enoughEvidence && bestScore >= 0.70 && (margin >= 0.045 || strongDirect || startsWithSpecificAction)
        ? 'matched'
        : best && best.overlapCount >= 1 && bestScore >= 0.34
          ? 'review'
          : 'unmatched';

    uniqueResults.set(normalizedTask, resultFor(
      best && status !== 'unmatched' ? best.entry.record : null,
      bestScore,
      status,
    ));
  }

  const rows: ClassifiedTaskRow[] = taskNames.map((taskName) => ({
    taskName,
    ...(uniqueResults.get(normalizeAr(taskName)) ?? resultFor(null, 0, 'unmatched')),
  }));

  return {
    rows,
    matched: rows.filter((row) => row.status === 'matched').length,
    needsReview: rows.filter((row) => row.status === 'review').length,
    unmatched: rows.filter((row) => row.status === 'unmatched').length,
  };
}

export function toClassificationMatrix(result: ClassificationResult): (string | number)[][] {
  return [
    CLASSIFICATION_COLUMNS.map((column) => column.header),
    ...result.rows.map((row) => [
      row.activityClassification,
      row.activityType,
      row.activityDetails,
      row.type,
      row.typeName,
      '',
      row.taskName,
    ]),
  ];
}

/** Worksheet row numbers (including the header row) that need human review. */
export function getUncertainWorksheetRows(result: ClassificationResult): number[] {
  return result.rows.reduce<number[]>((rows, row, index) => {
    if (row.status !== 'matched') rows.push(index + 2);
    return rows;
  }, []);
}
