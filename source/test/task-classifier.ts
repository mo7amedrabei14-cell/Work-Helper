import assert from 'node:assert/strict';
import { classifyTasks, parseTaxonomySheets, toClassificationMatrix } from '../src/tools/task-classifier/classify';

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
