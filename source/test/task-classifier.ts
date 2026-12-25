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
