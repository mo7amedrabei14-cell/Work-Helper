import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as XLSX from 'xlsx';
import { classifyTasks, getUncertainWorksheetRows, parseTaxonomySheets, toClassificationMatrix } from '../src/tools/task-classifier/classify';
import { classifyTasksWithEmbeddings } from '../src/tools/task-classifier/semantic';
import { normalizeAr } from '../src/lib/normalize';
import {
  applyTaskCorrections,
  buildTaskCorrections,
  taskCorrectionKey,
  type StoredTaskCorrection,
} from '../src/tools/task-classifier/corrections';

const reference = [
  ['تصنيف النشاط', 'نوع النشاط', 'تفاصيل النشاط', 'النوع', 'اسم النوع', 'نوع الحدث'],
  ['الإغاثة', 'توزيع مساعدات', 'توزيع مواد غذائية ومساعدات للأسر المتضررة', 'خدمات إنسانية', 'توزيع مساعدات غذائية', ''],
  ['الصحة', 'قوافل طبية', 'الكشف الطبي وتقديم العلاج للمواطنين', 'خدمات صحية', 'قافلة طبية', ''],
  ['التدريب', 'تأهيل المتطوعين', 'تنفيذ دورات وورش تدريبية للمتطوعين', 'بناء قدرات', 'تدريب المتطوعين', ''],
];

const parsed = parseTaxonomySheets([{ name: 'التصنيفات', rows: reference }]);
assert.equal(parsed.ok, true, 'the five reference columns should be detected');
if (!parsed.ok) throw new Error(parsed.error);
assert.equal(parsed.records.length, 3);
assert.equal(parsed.sheetName, 'التصنيفات');

const result = classifyTasks(
  [
    'تسليم معونات غذائية للأسر المتضررة',
    'تنظيم قافلة للكشف الطبي على المواطنين',
    'إقامة دورة لتدريب المتطوعين الجدد',
    'صيانة كوبري الطريق',
    'تسليم معونات غذائية للأسر المتضررة',
  ],
  parsed.records
);

assert.equal(result.rows.length, 5, 'all source rows must be preserved');
assert.equal(result.rows[0].typeName, 'توزيع مساعدات غذائية');
assert.equal(result.rows[1].typeName, 'قافلة طبية');
assert.equal(result.rows[2].typeName, 'تدريب المتطوعين');
assert.equal(result.rows[3].status, 'unmatched', 'unrelated tasks should not receive an invented category');
assert.equal(result.rows[4].typeName, result.rows[0].typeName, 'repeated names should be classified consistently');

const matrix = toClassificationMatrix(result);
assert.deepEqual(matrix[0], [
  'تصنيف النشاط', 'نوع النشاط', 'تفاصيل النشاط', 'النوع', 'اسم النوع', 'نوع الحدث', 'اسم المهمة',
]);
assert.equal(matrix[1].length, 7);
assert.equal(matrix[1][5], '', 'نوع الحدث must always stay blank');
assert.equal(matrix[1][6], 'تسليم معونات غذائية للأسر المتضررة');
assert.equal(matrix.length, 6);
console.log('Task-classification checks passed.');

const reviewComponentSource = readFileSync('src/variants/swiss/TextTaskClassifier.tsx', 'utf8');
const reviewStylesSource = readFileSync('src/variants/swiss/classification.css', 'utf8');
assert.match(
  reviewComponentSource,
  /createPortal\(\(\s*<div className="w-embed w-text-review-portal">/,
  'the review portal must keep the .w-embed styling scope after moving under document.body',
);
assert.match(
  reviewStylesSource,
  /\.w-embed\.w-text-review-portal\s*\{\s*display:\s*contents;/,
  'the portal styling wrapper must not create a visible card or constrain the fixed overlay',
);
assert.match(reviewComponentSource, /setReviewOpen\(true\)/, 'classification must open the review workspace');
console.log('Review portal visibility regression checks passed.');



const correctionTaskName = 'استمارة مهمة توزيع معونات غذائية للأسر المتضررة "مفتوحة" اليوم ١٢٣';
const correctionBaseName = 'توزيع معونات غذائية للأسر المتضررة';
assert.equal(
  taskCorrectionKey(correctionTaskName),
  taskCorrectionKey(correctionBaseName),
  'task correction keys should ignore form boilerplate, daily state and Arabic counters',
);
const correctedRecord = {
  matchPhrase: 'توزيع معونات غذائية للأسر المتضررة',
  activityClassification: 'الإغاثة',
  activityType: 'توزيع مساعدات',
  activityDetails: 'توزيع معونات غذائية للأسر المتضررة',
  type: 'خدمات إنسانية',
  typeName: 'توزيع مساعدات غذائية',
};
const storedCorrection: StoredTaskCorrection = {
  key: taskCorrectionKey(correctionTaskName),
  taskName: correctionTaskName,
  record: correctedRecord,
  updatedAt: 1,
};
const beforeLearning = classifyTasks(
  [correctionTaskName, correctionTaskName, 'صيانة كوبري الطريق'],
  parsed.records,
);
const afterLearning = applyTaskCorrections(beforeLearning, [storedCorrection]);
assert.equal(afterLearning.rows[0].status, 'matched');
assert.equal(afterLearning.rows[1].typeName, 'توزيع مساعدات غذائية');
assert.equal(afterLearning.rows[2].status, 'unmatched');
assert.equal(afterLearning.matched, 2);
assert.equal(afterLearning.unmatched, 1);
console.log('Local correction memory checks passed.');

const originalForDiff = classifyTasks(
  ['تسليم معونات غذائية للأسر المتضررة', 'صيانة كوبري الطريق'],
  parsed.records,
);
const editedForDiff: typeof originalForDiff = {
  ...originalForDiff,
  rows: originalForDiff.rows.map((row, index) => index === 0
    ? { ...row, activityType: 'توزيع مساعدات غذائية — تصحيح بشري' }
    : row),
};
const detectedDiff = buildTaskCorrections(originalForDiff, editedForDiff);
assert.equal(detectedDiff.corrections.length, 1, 'only rows with edited cells should become learning records');
assert.equal(detectedDiff.changedCellCount, 1, 'only the edited cell should be counted');
assert.deepEqual(detectedDiff.corrections[0].changedFields, ['activityType']);
assert.equal(
  applyTaskCorrections(originalForDiff, detectedDiff.corrections).rows[0].activityType,
  'توزيع مساعدات غذائية — تصحيح بشري',
  'a committed correction should override future automated guesses',
);
assert.equal(buildTaskCorrections(originalForDiff, originalForDiff).corrections.length, 0);




// The real reference layout has a task-name / search-phrase column before W:AA.
// It must be used as the lookup key, and the five fields must come from that row.
const namedReference = parseTaxonomySheets([
  {
    name: 'Reference',
    rows: [
      ['اسم المهمة', 'تصنيف النشاط', 'نوع النشاط', 'تفاصيل النشاط', 'النوع', 'اسم النوع'],
      ['استمارة مهمة توصيل معونة فلسطين', 'مساعدات', 'توصيل', 'معونات اغاثية', 'إستجابة', 'استجابة محلية'],
      ['استمارة مهمة توصيل معونة فلسطين - شمال سيناء', 'مساعدات', 'توصيل', 'معونات اغاثية', 'إستجابة', 'استجابة غزة'],
      ['استمارة مهمة توزيع وجبات غذائية - القماش - الاسماعيلية', 'مساعدات', 'توزيع', 'مواد غذائية', 'إستجابة', 'محلية'],
    ],
  },
  {
    name: 'قواعد',
    rows: [
      ['اسم المهمة', 'تصنيف النشاط', 'نوع النشاط', 'تفاصيل النشاط', 'النوع', 'اسم النوع'],
      ['توثيق اعلامي', 'اعمال ادارية', 'ميديا', 'توثيق اعلامي', 'إستجابة', 'محلية'],
    ],
  },
]);
assert.equal(namedReference.ok, true, 'named reference phrase column should be detected');
if (!namedReference.ok) throw new Error(namedReference.error);
assert.equal(namedReference.records.length, 4, 'all reference sheets should be combined');

const phraseMatches = classifyTasks(
  [
    'استمارة مهمة توصيل معونة فلسطين - شمال سيناء "مفتوحة" اليوم ألف مائة واثنان وسبعون',
    'استمارة مهمة توثيق إعلامي ليوم تعريفي - مقر الفرع',
    'تسليم معونات غذائية للأسر المتضررة',
    'صيانة كوبري الطريق',
  ],
  namedReference.records,
);
assert.equal(phraseMatches.rows[0].typeName, 'استجابة غزة', 'the longest contained reference phrase must win');
assert.equal(phraseMatches.rows[0].status, 'matched');
assert.equal(phraseMatches.rows[1].typeName, 'محلية', 'the separate rules sheet must contribute search aliases');
assert.equal(phraseMatches.rows[1].status, 'matched');
assert.ok(phraseMatches.rows[2].typeName, 'fuzzy phrase fallback should offer a nearest reference candidate');
assert.equal(phraseMatches.rows[2].status, 'review', 'a non-exact but plausible match must be marked for review');
assert.equal(phraseMatches.rows[3].status, 'unmatched', 'unrelated tasks must remain blank');
assert.equal(phraseMatches.rows.length, 4, 'all rows must remain in original order');


// The user's formula uses V as the search phrase even when that header is not
// named; W:AA remain the five adjacent output columns.
const positionalReference = parseTaxonomySheets([{
  name: 'Reference',
  rows: [
    ['V', 'تصنيف النشاط', 'نوع النشاط', 'تفاصيل النشاط', 'النوع', 'اسم النوع'],
    ['استمارة مهمة استقبال الوفد السعودي', 'تنمية موارد', 'استقبال', 'استقبال وفود', 'إستجابة', 'محلية'],
  ],
}]);
assert.equal(positionalReference.ok, true);
if (!positionalReference.ok) throw new Error(positionalReference.error);
assert.equal(positionalReference.records[0].matchPhrase, 'استمارة مهمة استقبال الوفد السعودي');
const positionalMatch = classifyTasks(
  ['استمارة مهمة استقبال الوفد السعودي - مطار القاهرة'],
  positionalReference.records,
);
assert.equal(positionalMatch.rows[0].typeName, 'محلية', 'column V must be inferred as the phrase immediately before W:AA');
assert.equal(positionalMatch.rows[0].status, 'matched');


// Semantic ranking must consider every reference row, even when no literal
// token is shared between the user's wording and the reference phrase.
const semanticTaxonomy = [
  {
    matchPhrase: 'جلسات دعم نفسي للأطفال',
    activityClassification: 'الدعم النفسي',
    activityType: 'دعم نفسي',
    activityDetails: 'جلسات نفسية للأطفال',
    type: 'خدمات حماية',
    typeName: 'دعم نفسي للأطفال',
  },
  {
    matchPhrase: 'توزيع وجبات غذائية',
    activityClassification: 'المساعدات',
    activityType: 'توزيع غذاء',
    activityDetails: 'تقديم وجبات للأسر',
    type: 'خدمات إغاثية',
    typeName: 'مساعدات غذائية',
  },
] as const;

// Unit-test the ranking layer with deterministic vectors. The actual browser
// model is exercised by the application and is intentionally not downloaded in CI.
const semanticMatch = classifyTasksWithEmbeddings(
  ['الإسناد المعنوي للصغار'],
  semanticTaxonomy as unknown as typeof parsed.records,
  [[1, 0, 0], [0, 1, 0]],
  [[1, 0, 0]],
);
assert.equal(semanticMatch.rows[0].status, 'matched');
assert.equal(semanticMatch.rows[0].typeName, 'دعم نفسي للأطفال');

const uncertainMatch = classifyTasksWithEmbeddings(
  ['خدمة مجتمعية عامة'],
  semanticTaxonomy as unknown as typeof parsed.records,
  [[1, 0, 0], [1, 0, 0]],
  [[1, 0, 0]],
);
assert.equal(uncertainMatch.rows[0].status, 'review', 'close semantic candidates must not be silently confirmed');
const uncertainMatrix = toClassificationMatrix(uncertainMatch);
assert.equal(uncertainMatrix[1][0], 'الدعم النفسي', 'uncertain results should retain the best suggested classification');
assert.deepEqual(getUncertainWorksheetRows(uncertainMatch), [2], 'uncertain rows should be highlighted in Excel');
assert.equal(uncertainMatrix[1][6], 'خدمة مجتمعية عامة', 'the task name must always be retained');
console.log('Semantic task-classification checks passed.');


// The column-V substring rule must take precedence over a conflicting semantic
// score from another class.
const directWins = classifyTasksWithEmbeddings(
  ['تنظيم قافلة طبية للمواطنين في القرية'],
  [
    {
      matchPhrase: 'قافلة طبية',
      activityClassification: 'الصحة',
      activityType: 'قوافل طبية',
      activityDetails: 'خدمات الكشف الطبي',
      type: 'خدمات صحية',
      typeName: 'قافلة طبية',
    },
    {
      matchPhrase: 'توزيع وجبات غذائية',
      activityClassification: 'الإغاثة',
      activityType: 'توزيع غذاء',
      activityDetails: 'تقديم وجبات للأسر',
      type: 'خدمات إغاثية',
      typeName: 'مساعدات غذائية',
    },
  ],
  [[0, 1, 0], [1, 0, 0]],
  [[1, 0, 0]],
);
assert.equal(directWins.rows[0].typeName, 'قافلة طبية');
assert.equal(directWins.rows[0].status, 'matched');
assert.equal(directWins.rows[0].score, 1, 'a unique exact V phrase hit is the top-priority match');

// Two equally specific direct phrases with different taxonomy outputs are not
// silently treated as the same classification.
const directTie = classifyTasksWithEmbeddings(
  ['مهمة دعم نفسي وعلاج طبي للأطفال'],
  [
    {
      matchPhrase: 'دعم نفسي',
      activityClassification: 'الصحة النفسية',
      activityType: 'دعم نفسي',
      activityDetails: 'جلسات دعم نفسي للأطفال',
      type: 'خدمات صحية',
      typeName: 'دعم نفسي',
    },
    {
      matchPhrase: 'علاج طبي',
      activityClassification: 'الصحة الجسدية',
      activityType: 'علاج طبي',
      activityDetails: 'جلسات علاج طبي للأطفال',
      type: 'خدمات صحية',
      typeName: 'علاج طبي',
    },
  ],
  [[1, 0, 0], [0, 1, 0]],
  [[0.707, 0.707, 0]],
);
assert.equal(directTie.rows[0].status, 'review');
const directTieMatrix = toClassificationMatrix(directTie);
assert.equal(directTieMatrix[1][0], 'الصحة النفسية', 'ambiguous direct matches should preserve a review suggestion');
assert.deepEqual(getUncertainWorksheetRows(directTie), [2]);
assert.equal(directTieMatrix[1][6], 'مهمة دعم نفسي وعلاج طبي للأطفال');
console.log('Direct phrase priority checks passed.');

// A semantically related task with no shared words must still be rankable.
// This guards against the old lexical-only candidate gate and against lexical
// overlap becoming strong enough to veto a valid embedding match.
const paraphraseWithoutSharedWords = classifyTasksWithEmbeddings(
  ['رفع كفاءة المشاركين على التعامل السليم مع الحالات الحرجة'],
  [
    {
      matchPhrase: 'تدريب إسعافات أولية للمتطوعين',
      activityClassification: 'بناء القدرات',
      activityType: 'برامج متخصصة',
      activityDetails: 'تطوير المهارات المهنية',
      type: 'خدمات مجتمعية',
      typeName: 'تأهيل متخصص',
    },
    {
      matchPhrase: 'توزيع بطاطين للأسر',
      activityClassification: 'المساعدات',
      activityType: 'دعم عيني',
      activityDetails: 'تقديم احتياجات شتوية',
      type: 'خدمات إغاثية',
      typeName: 'مساعدات شتوية',
    },
  ],
  [[1, 0, 0], [0, 1, 0]],
  [[0.8, 0.6, 0]],
);
assert.equal(
  paraphraseWithoutSharedWords.rows[0].typeName,
  'تأهيل متخصص',
  'semantic evidence must be able to find a paraphrase with no lexical overlap',
);
assert.equal(
  paraphraseWithoutSharedWords.rows[0].status,
  'matched',
  'a decisive high semantic score must not be vetoed by zero word overlap',
);
console.log('Semantic paraphrase recall checks passed.');

// Audit the real embedded workbook: distinguish physical source rows from
// the unique, usable taxonomy records that the parser actually extracts.
const taxonomyPath = 'src/tools/task-classifier/التصنيفات.xlsx';
const taxonomyWorkbook = XLSX.read(readFileSync(taxonomyPath), {
  type: 'buffer',
  cellDates: false,
  cellNF: false,
  cellText: false,
});
const actualSheets = taxonomyWorkbook.SheetNames.map((name) => {
  const worksheet = taxonomyWorkbook.Sheets[name];
  const rows = worksheet
    ? XLSX.utils.sheet_to_json<unknown[]>(worksheet, {
        header: 1,
        raw: true,
        defval: null,
        blankrows: false,
      })
    : [];
  return { name, rows };
});
const physicalRows = actualSheets.map((sheet) => ({
  name: sheet.name,
  parsedRows: sheet.rows.length,
  nonEmptyRows: sheet.rows.filter((row) =>
    row.some((cell) => cell != null && String(cell).trim() !== ''),
  ).length,
  extractedReferences: (() => {
    const result = parseTaxonomySheets([sheet]);
    return result.ok ? result.records.length : 0;
  })(),
}));
const realTaxonomy = parseTaxonomySheets(actualSheets);
if (!realTaxonomy.ok) throw new Error(realTaxonomy.error);
const realSheet = actualSheets[0];
const realHeaderIndex = realSheet.rows.findIndex((row, index) =>
  index < 30 && [
    'تصنيف النشاط', 'نوع النشاط', 'تفاصيل النشاط', 'النوع', 'اسم النوع',
  ].every((header) => row.some((cell) => normalizeAr(cell).includes(normalizeAr(header)))),
);
const realHeader = realSheet.rows[realHeaderIndex] ?? [];
const outputColumns = [
  'تصنيف النشاط', 'نوع النشاط', 'تفاصيل النشاط', 'النوع', 'اسم النوع',
].map((header) => realHeader.findIndex((cell) => normalizeAr(cell) === normalizeAr(header)));
const phraseColumn = Math.min(...outputColumns) - 1;
const rawReferenceRows = realSheet.rows.slice(realHeaderIndex + 1).filter((row) => {
  const phrase = phraseColumn >= 0 ? row[phraseColumn] : null;
  const outputs = outputColumns.map((column) => row[column]);
  return Boolean(String(phrase ?? '').trim()) ||
    outputs.some((value) => String(value ?? '').trim() !== '');
});
const distinctFullRows = new Set(rawReferenceRows.map((row) => [
  phraseColumn >= 0 ? normalizeAr(row[phraseColumn]) : '',
  ...outputColumns.map((column) => normalizeAr(row[column])),
].join('\u001f')));
const distinctPhrases = new Set(rawReferenceRows
  .map((row) => phraseColumn >= 0 ? normalizeAr(row[phraseColumn]) : '')
  .filter(Boolean));
const rowsWithPhrase = rawReferenceRows.filter((row) =>
  phraseColumn >= 0 && String(row[phraseColumn] ?? '').trim() !== '',
).length;
const rowsWithoutPhrase = rawReferenceRows.length - rowsWithPhrase;
const outputRowsWithoutAllFive = rawReferenceRows.filter((row) =>
  outputColumns.some((column) => String(row[column] ?? '').trim() !== '') &&
  !outputColumns.every((column) => String(row[column] ?? '').trim() !== ''),
).length;

console.log('REAL_TAXONOMY_AUDIT ' + JSON.stringify({
  sheet: realSheet.name,
  headerRow1Based: realHeaderIndex + 1,
  phraseColumnIndex0Based: phraseColumn,
  outputColumnIndices0Based: outputColumns,
  physicalRows: realSheet.rows.length,
  rawRowsContainingPhraseOrOutput: rawReferenceRows.length,
  rowsWithPhrase: rowsWithPhrase,
  rowsWithoutPhrase: rowsWithoutPhrase,
  distinctLookupPhrases: distinctPhrases.size,
  exactUniqueRowsAfterSameNormalization: distinctFullRows.size,
  duplicateRowsCollapsedByParser: rawReferenceRows.length - distinctFullRows.size,
  outputRowsWithMissingFields: outputRowsWithoutAllFive,
  extractedUniqueReferences: realTaxonomy.records.length,
}));


