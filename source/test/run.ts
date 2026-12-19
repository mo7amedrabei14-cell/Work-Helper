import assert from 'node:assert/strict';
import fs from 'node:fs';
import { buildWorkbook, findSheetByName } from '../src/lib/excel';
import { detect } from '../src/tools/mission-sheet/rules';
import { OUTPUT_COLUMNS, toMatrix, transform } from '../src/tools/mission-sheet/transform';
import { SAMPLE_ROWS } from '../src/tools/mission-sheet/sample';

async function main() {
  const detection = detect(SAMPLE_ROWS);
  assert.ok(detection.mapping, 'sample headers should be detected');
  const mapping = detection.mapping!;

  const result = transform(SAMPLE_ROWS, mapping);
  assert.equal(result.tasks, 6, 'all sample missions should be counted');
  assert.equal(result.services, 12, 'each sample mission has two services');
  assert.equal(result.total, 177, 'beneficiary totals should be preserved');
  assert.equal(result.rows.length, 12, 'each service should become a separate row');

  const matrix = toMatrix(result);
  assert.equal(OUTPUT_COLUMNS.length, 6, 'output must preserve the six-column target layout');
  assert.equal(matrix[1].length, 6);
  assert.equal(matrix[1][1], '', 'the second output column must remain intentionally blank');

  // Choose Beneficiary even when other tabs appear before it.
  const chosen = findSheetByName(
    [
      { name: 'Summary', rows: [['not the target tab']] },
      { name: ' beneficiary ', rows: SAMPLE_ROWS },
      { name: 'Other', rows: [] },
    ],
    'Beneficiary'
  );
  assert.equal(chosen?.name, ' beneficiary ', 'Beneficiary tab matching should ignore case and spaces');

  // A mission with no populated services must still appear once with blank
  // service and beneficiary-count cells.
  const withEmptyMission = [
    ...SAMPLE_ROWS,
    ['13925-1175', '13/10/2023', 'مهمة بدون مستفيدين', null, null, null, null],
  ];
  const emptyResult = transform(withEmptyMission, mapping);
  assert.equal(emptyResult.rows.length, 13, 'mission without beneficiaries must not be dropped');
  assert.equal(emptyResult.tasks, 7);
  assert.equal(emptyResult.services, 12, 'blank service rows are not counted as services');
  assert.equal(emptyResult.total, 177, 'blank beneficiary cells must not change totals');
  assert.equal(emptyResult.rows[12].service, '');
  assert.equal(emptyResult.rows[12].count, '');

  // A service with a zero count becomes a blank mission row if no other
  // positive service exists for that mission.
  const zeroRows: unknown[][] = [
    ['كود المهمة', 'تاريخ المهمة', 'اسم المهمة', 'تصنيف المستفيدين', 'عدد المستفيدين'],
    ['ZERO-1', '01/01/2026', 'مهمة بدون مستفيدين', 'دعم نفسي', 0],
  ];
  const zeroDetection = detect(zeroRows);
  assert.ok(zeroDetection.mapping);
  const zeroResult = transform(zeroRows, zeroDetection.mapping!);
  assert.equal(zeroResult.rows.length, 1);
  assert.equal(zeroResult.rows[0].service, '');
  assert.equal(zeroResult.rows[0].count, '');
  assert.equal(zeroResult.skipped, 1);

  // Even if the Beneficiary tab has only the mission columns, keep its rows.
  const noServiceColumns: unknown[][] = [
    ['كود المهمة', 'تاريخ المهمة', 'اسم المهمة'],
    ['NO-SERVICE-1', '02/01/2026', 'مهمة بدون أعمدة خدمات'],
  ];
  const noServiceDetection = detect(noServiceColumns);
  assert.ok(noServiceDetection.mapping, 'mission-only headers should be accepted');
  const noServiceResult = transform(noServiceColumns, noServiceDetection.mapping!);
  assert.equal(noServiceResult.rows.length, 1);
  assert.equal(noServiceResult.rows[0].service, '');
  assert.equal(noServiceResult.rows[0].count, '');

  console.log('All transformation checks passed.');
  console.log('tasks:', result.tasks, 'services:', result.services, 'total:', result.total);

  const wb = await buildWorkbook({
    sheetName: 'المعالجة',
    columns: OUTPUT_COLUMNS,
    matrix: toMatrix(emptyResult),
  });
  const buffer = await wb.xlsx.writeBuffer();
  fs.writeFileSync('/tmp/out.xlsx', Buffer.from(buffer as ArrayBuffer));
  console.log('wrote /tmp/out.xlsx');
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
