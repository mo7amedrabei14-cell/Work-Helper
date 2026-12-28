import assert from 'node:assert/strict';
import fs from 'node:fs';
import { buildWorkbook, findSheetByName } from '../src/lib/excel';
import { detect } from '../src/tools/mission-sheet/rules';
import { OUTPUT_COLUMNS, toMatrix, transform } from '../src/tools/mission-sheet/transform';
import { SAMPLE_ROWS } from '../src/tools/mission-sheet/sample';
import {
  detectEarthquakeHeaders,
  parseDelimitedText,
  transformEarthquakes,
  OUTPUT_COLUMNS as EARTHQUAKE_COLUMNS,
  toMatrix as earthquakeToMatrix,
  EARTHQUAKE_NUMBER_FORMATS,
  classifyMagnitude,
  classifySixColumn,
} from '../src/tools/global-earthquakes/transform';
import { LOCATION_MAPPING_COUNT, resolveLocation } from '../src/tools/global-earthquakes/country-map';
import {
  detectEgyptEarthquakeHeaders,
  transformEgyptEarthquakes,
  classifyEgyptMagnitude,
  OUTPUT_COLUMNS as EGYPT_EARTHQUAKE_COLUMNS,
  toMatrix as egyptEarthquakeToMatrix,
  EGYPT_EARTHQUAKE_NUMBER_FORMATS,
} from '../src/tools/egypt-earthquakes/transform';

async function main() {
  const detection = detect(SAMPLE_ROWS);
  assert.ok(detection.mapping, 'sample headers should be detected');
  const mapping = detection.mapping!;

  const result = transform(SAMPLE_ROWS, mapping);
  assert.equal(result.tasks, 6, 'all sample missions should be counted');
  assert.equal(result.services, 12, 'each sample mission has two services');
  assert.equal(result.total, 177, 'beneficiary totals should be preserved');
  assert.equal(result.rows.length, 12, 'each ordinary service should become a separate row');
  assert.equal(result.indirectTotal, 0, 'ordinary sample services must not be counted as indirect beneficiaries');

  const matrix = toMatrix(result);
  assert.equal(OUTPUT_COLUMNS.length, 8, 'output must include the indirect-beneficiary column and its separator');
  assert.equal(matrix[1].length, 8);
  assert.equal(matrix[1][1], '', 'the second output column must remain intentionally blank');
  assert.equal(matrix[1][6], '', 'the separator before indirect beneficiaries must remain blank');
  assert.equal(matrix[0][7], 'مستفيد غير مباشر');

  // The special beneficiary category moves to its own final (leftmost in
  // right-to-left Excel) column and is excluded from ordinary service totals.
  const indirectExampleRows: unknown[][] = [
    ['كود المهمة', 'تاريخ المهمة', 'اسم المهمة', 'تصنيف المستفيدين', 'عدد المستفيدين', 'تصنيف المستفيدين', 'عدد المستفيدين'],
    ['2026 - M11268-1', '12/27/2026', 'استمارة مهمة تأمين مول - سيتي ستار', 'تقديم اسعافات اولية', 1, 'مستفيد غير مباشر', 4200],
  ];
  const indirectDetection = detect(indirectExampleRows);
  assert.ok(indirectDetection.mapping, 'indirect beneficiary source headers should be detected');
  const indirectResult = transform(indirectExampleRows, indirectDetection.mapping!);
  assert.equal(indirectResult.rows.length, 1);
  assert.equal(indirectResult.services, 1, 'indirect beneficiaries must not count as a service');
  assert.equal(indirectResult.total, 1, 'ordinary service total must exclude indirect beneficiaries');
  assert.equal(indirectResult.indirectTotal, 4200);
  assert.deepEqual(toMatrix(indirectResult)[1], [
    '2026 - M11268-1',
    '',
    'تقديم اسعافات اولية',
    1,
    'استمارة مهمة تأمين مول - سيتي ستار',
    '12/27/2026',
    '',
    4200,
  ], 'the output row must match the requested layout exactly');

  // When a mission has multiple ordinary services, write its indirect count
  // once only so a spreadsheet sum does not count the same people twice.
  const multiServiceIndirectRows: unknown[][] = [
    ['كود المهمة', 'تاريخ المهمة', 'اسم المهمة', 'تصنيف المستفيدين', 'عدد المستفيدين', 'تصنيف المستفيدين', 'عدد المستفيدين', 'تصنيف المستفيدين', 'عدد المستفيدين'],
    ['MULTI-1', '13/27/2026', 'مهمة متعددة الخدمات', 'إسعاف أولي', 1, 'توزيع غذاء', 2, 'مستفيد غير مباشر', 4200],
  ];
  const multiServiceDetection = detect(multiServiceIndirectRows);
  assert.ok(multiServiceDetection.mapping);
  const multiServiceResult = transform(multiServiceIndirectRows, multiServiceDetection.mapping!);
  assert.equal(multiServiceResult.rows.length, 2);
  assert.deepEqual(
    multiServiceResult.rows.map((row) => row.indirectBeneficiaries),
    [4200, ''],
    'indirect count must appear on one row per source mission only',
  );
  assert.equal(multiServiceResult.total, 3);
  assert.equal(multiServiceResult.indirectTotal, 4200);

  // An indirect-only mission is retained without being turned into a normal service.
  const indirectOnlyRows: unknown[][] = [
    ['كود المهمة', 'تاريخ المهمة', 'اسم المهمة', 'تصنيف المستفيدين', 'عدد المستفيدين'],
    ['INDIRECT-ONLY', '14/01/2026', 'مهمة مستفيدين غير مباشرين فقط', 'مستفيد غير مباشر', 25],
  ];
  const indirectOnlyDetection = detect(indirectOnlyRows);
  assert.ok(indirectOnlyDetection.mapping);
  const indirectOnlyResult = transform(indirectOnlyRows, indirectOnlyDetection.mapping!);
  assert.equal(indirectOnlyResult.rows.length, 1);
  assert.equal(indirectOnlyResult.rows[0].service, '');
  assert.equal(indirectOnlyResult.rows[0].count, '');
  assert.equal(indirectOnlyResult.rows[0].indirectBeneficiaries, 25);
  assert.equal(indirectOnlyResult.total, 0);
  assert.equal(indirectOnlyResult.indirectTotal, 25);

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

  // Global earthquake format: semicolon-delimited source, including a tab
  // embedded in Region name, and Magnitude Type before the actual Magnitude.
  const earthquakeText = [
    'Date;Time (UTC);Latitude;Longitude;Region name;Depth;Magnitude Type;Magnitude;EqId;',
    '2026-12-14;23:16:15;-18.134;-177.895;FIJI REGION;582;mb;4.5;2104492;',
    '2026-12-14;21:54:23;51.626;176.547;"RAT ISLANDS\t ALEUTIAN ISLANDS";6;mb;4.6;2104441;',
    '2026-12-14;21:18:20;46.850;143.300;SAKHALIN RUSSIA;10;mb;4.3;2104499;',
    '2026-12-14;21:03:25;-28.571;74.178;MID-INDIAN RIDGE;10;mb;4.8;2104356;',
    '2026-12-14;20:42:23;44.276;152.490;EAST OF KURIL ISLANDS;10;mb;4.5;2104352;',
    '2026-12-14;19:37:06;37.410;71.980;TAJIKISTAN;150;mb;4.3;2104313;',
    '2026-12-14;19:00:00;0;0;UNKNOWN VOLCANO;10;mb;5;2104000;',
    'not-a-date;18:00:00;10;20;FIJI REGION;5;mb;4.2;2103999;',
  ].join('\n');

  const parsedEarthquakes = parseDelimitedText(earthquakeText);
  const earthquakeDetection = detectEarthquakeHeaders(parsedEarthquakes);
  assert.ok(earthquakeDetection.mapping, 'earthquake source headers should be detected');
  const earthquakeResult = transformEarthquakes(parsedEarthquakes, earthquakeDetection.mapping!);

  assert.equal(earthquakeResult.rows.length, 7, 'seven valid earthquake events should be transformed');
  assert.equal(earthquakeResult.issues.length, 1, 'invalid source rows should be reported');
  assert.equal(earthquakeResult.rows[0].date, '2026/12/14');
  assert.equal(earthquakeResult.rows[0].month, 'ديسمبر');
  assert.equal(earthquakeResult.rows[0].country, 'فيجي');
  assert.equal(earthquakeResult.rows[0].magnitude, 4.5);
  assert.equal(earthquakeResult.rows[0].depth, '582 KM');
  assert.equal(earthquakeResult.rows[0].lon, -177.895, 'source longitude must become output lon');
  assert.equal(earthquakeResult.rows[0].lat, -18.134, 'source latitude must become output lat');
  assert.equal(earthquakeResult.rows[0].status, '4 ≥ 5');
  assert.equal(earthquakeResult.rows[1].country, 'جزيرة', 'tab-separated words in region names should be normalised');
  assert.equal(earthquakeResult.rows[2].country, 'روسيا');
  assert.equal(earthquakeResult.rows[3].country, 'المحيط الهندي');
  assert.equal(earthquakeResult.rows[5].country, 'طاجيكستان');
  assert.equal(earthquakeResult.rows[6].country, 'غير محدد', 'unknown regions must never be assigned a guessed country');
  assert.equal(earthquakeResult.rows[6].status, 'Up To 5 Mg');
  assert.equal(earthquakeResult.rows[0].extra, '');

  // Global earthquake rows should be ordered by calendar date, oldest first.
  const unsortedGlobalRows: unknown[][] = [
    parsedEarthquakes[0],
    ['2026-12-16', '01:00:00', '-18.134', '-177.895', 'FIJI REGION', '582', 'mb', '4.5', 'LATE'],
    ['2026-12-13', '08:00:00', '-18.134', '-177.895', 'FIJI REGION', '582', 'mb', '4.5', 'EARLY'],
    ['2026-12-14', '07:00:00', '-18.134', '-177.895', 'FIJI REGION', '582', 'mb', '4.5', 'MIDDLE'],
  ];
  const unsortedGlobalDetection = detectEarthquakeHeaders(unsortedGlobalRows);
  assert.ok(unsortedGlobalDetection.mapping);
  const sortedGlobalResult = transformEarthquakes(unsortedGlobalRows, unsortedGlobalDetection.mapping!);
  assert.deepEqual(
    sortedGlobalResult.rows.map((row) => row.date),
    ['2026/12/13', '2026/12/14', '2026/12/16'],
    'global earthquakes should be sorted from oldest date to newest'
  );

  // Match the user's Excel formulas exactly, including strict > 5.9.
  assert.equal(classifyMagnitude(3.9), '4 ≥ 5');
  assert.equal(classifyMagnitude(4.99), '4 ≥ 5');
  assert.equal(classifyMagnitude(5), 'Up To 5 Mg');
  assert.equal(classifyMagnitude(5.1), 'Up To 5 Mg');
  assert.equal(classifyMagnitude(null), '');
  assert.equal(classifySixColumn(5.9), '');
  assert.equal(classifySixColumn(5.91), 'Up To 6 Mg');
  assert.equal(classifySixColumn(6), 'Up To 6 Mg');
  assert.equal(classifySixColumn(null), '');

  // A blank Magnitude cell keeps the earthquake row but leaves D, H and K blank.
  const blankMagnitudeRows: unknown[][] = [
    parsedEarthquakes[0],
    ['2026-12-14', '18:30:00', '10', '20', 'FIJI REGION', '12', 'mb', '', 'BLANK-MAG'],
  ];
  const blankMagnitudeDetection = detectEarthquakeHeaders(blankMagnitudeRows);
  assert.ok(blankMagnitudeDetection.mapping);
  const blankMagnitudeResult = transformEarthquakes(blankMagnitudeRows, blankMagnitudeDetection.mapping!);
  assert.equal(blankMagnitudeResult.rows.length, 1);
  assert.equal(blankMagnitudeResult.rows[0].magnitude, '');
  assert.equal(blankMagnitudeResult.rows[0].status, '');
  assert.equal(blankMagnitudeResult.rows[0].extra, '');
  const blankMagnitudeMatrix = earthquakeToMatrix(blankMagnitudeResult);
  assert.equal(blankMagnitudeMatrix[1][3], '');
  assert.equal(blankMagnitudeMatrix[1][7], '');
  assert.equal(blankMagnitudeMatrix[1][10], '');

  // Check the threshold on actual transformed rows, not only helper functions.
  const magnitudeBoundaryRows: unknown[][] = [
    parsedEarthquakes[0],
    ['2026-12-14', '18:30:00', '10', '20', 'FIJI REGION', '12', 'mb', 3.9, 'M-39'],
    ['2026-12-14', '18:31:00', '10', '20', 'FIJI REGION', '12', 'mb', 5.0, 'M-50'],
    ['2026-12-14', '18:32:00', '10', '20', 'FIJI REGION', '12', 'mb', 5.9, 'M-59'],
    ['2026-12-14', '18:33:00', '10', '20', 'FIJI REGION', '12', 'mb', 5.91, 'M-591'],
  ];
  const boundaryDetection = detectEarthquakeHeaders(magnitudeBoundaryRows);
  assert.ok(boundaryDetection.mapping);
  const boundaryResult = transformEarthquakes(magnitudeBoundaryRows, boundaryDetection.mapping!);
  assert.deepEqual(boundaryResult.rows.map((row) => row.status), [
    '4 ≥ 5', 'Up To 5 Mg', 'Up To 5 Mg', 'Up To 5 Mg',
  ]);
  assert.deepEqual(boundaryResult.rows.map((row) => row.extra), [
    '', '', '', 'Up To 6 Mg',
  ]);
  assert.equal(earthquakeResult.unmappedRegions[0].region, 'UNKNOWN VOLCANO');
  assert.equal(earthquakeResult.issues[0].rowNumber, 9);

  const earthquakeMatrix = earthquakeToMatrix(earthquakeResult);
  assert.equal(EARTHQUAKE_COLUMNS.length, 11, 'earthquake output must keep all 11 requested columns');
  assert.equal(earthquakeMatrix[1].length, 11);
  assert.equal(earthquakeMatrix[0][10], '6', 'the last requested column header must remain 6');
  assert.equal(earthquakeMatrix[1][10], '', 'the last requested column must remain blank');

  const earthquakeWorkbook = await buildWorkbook({
    sheetName: 'الزلازل العالمية',
    columns: EARTHQUAKE_COLUMNS,
    matrix: earthquakeMatrix,
    numberFormats: EARTHQUAKE_NUMBER_FORMATS,
  });
  const earthquakeSheet = earthquakeWorkbook.getWorksheet('الزلازل العالمية');
  assert.equal(earthquakeSheet?.columnCount, 11, 'exported workbook must preserve all 11 columns');
  assert.equal(earthquakeSheet?.getCell('D2').numFmt, '0.##');
  assert.equal(earthquakeSheet?.getCell('I2').numFmt, '0.000');
  assert.equal(earthquakeSheet?.getCell('J2').numFmt, '0.000');


  // The location resolver must prefer complete, longer region names over a
  // shorter country/area token contained inside them.
  assert.ok(LOCATION_MAPPING_COUNT > 200, 'the supplied location dictionary should be broadly populated');
  assert.equal(resolveLocation('CÔTE D\'IVOIRE REGION'), 'ساحل العاج');
  assert.equal(resolveLocation('CONGO, THE DEMOCRATIC REPUBLIC OF THE'), 'الكونغو - كينشاسا');
  assert.equal(resolveLocation('UNITED STATES MINOR OUTLYING ISLANDS'), 'جزر الولايات المتحدة النائية');
  assert.equal(resolveLocation('SOUTH SANDWICH ISLANDS REGION'), 'المحيط الاطلسي');
  assert.equal(resolveLocation('P.N.G'), 'بابوا غينيا الجديدة');
  assert.equal(resolveLocation('FRENCH POLYNESIA'), 'فرنسا');
  assert.equal(resolveLocation('YELLOW SEA'), 'المحيط الهادي');
  assert.equal(resolveLocation('EASTERN XIZANG'), 'الصين');

  // Excel date serials may contain a fractional time. The date column must
  // keep the calendar day, not round into the following day.
  const serialDate = (Date.UTC(2026, 11, 14) - Date.UTC(1899, 11, 30)) / 86400000 + 0.75;
  const serialRows: unknown[][] = [
    parsedEarthquakes[0],
    [serialDate, 0.5, 12.25, 45.5, 'FIJI REGION', 12, 'mb', 4.8, 'SERIAL-1'],
  ];
  const serialDetection = detectEarthquakeHeaders(serialRows);
  assert.ok(serialDetection.mapping);
  const serialResult = transformEarthquakes(serialRows, serialDetection.mapping!);
  assert.equal(serialResult.rows[0].date, '2026/12/14');
  assert.equal(serialResult.rows[0].time, '12:00:00');

  
  // Egypt/Athena export: map datetime, depth, magnitude, major place and coordinates.
  const egyptAthenaRows: unknown[][] = [
    [
      '# eqsum_2016_12', 'athena id', 'external id', 'datetime', 'time error',
      'time rms', 'latitude', 'longitude', 'ellipse major', 'ellipse minor',
      'magnitude', 'magnitude type', 'depth (km)', 'depth error', 'num. stations',
      'num. phases', 'azimuth gap', 'analysis type', 'place', 'major place',
      'athena database id',
    ],
    [
      'eqsum_2016_12', '20261215-14', '', '2026-12-15T15:26:44Z', '', '0.3',
      '35.1835', '23.626666666666665', '', '', '4', 'Ml', '14.3', '2.21',
      '63', '36', '173', 'm', '6.0 km from Ayia Kyriaki, Crete, Greece',
      '138.0 km W of Crete,Greece', '1868',
    ],
    [
      'eqsum_2016_12', '20261215-13', '', '2026-12-15T13:55:56Z', '', '0.09',
      '27.2255', '34.56033333333333', '', '', '1.3', 'Ml', '14.66', '1.75',
      '15', '6', '280', 'm', 'Red Sea; 69.0 km from Sahl Hasheesh, Egypt',
      '72.0 km E of Hurghada', '1867',
    ],
    [
      'eqsum_2016_12', '20261215-12', '', '2026-12-15T13:53:05Z', '', '0.08',
      '27.374333333333333', '34.518166666666666', '', '', '1.17', 'Ml', '19.84',
      '1.16', '15', '7', '178', 'm', 'Red Sea; 56.0 km from Um el Sid, Egypt',
      '58.0 km S of Sharm El-Sheikh', '1866',
    ],
    [
      'eqsum_2016_12', '20261216-01', '', '2026-12-16T02:03:04Z', '', '',
      '27.4', '34.5', '', '', '', 'Ml', '9.2', '', '12', '8', '150', 'm',
      'Red Sea; 69.0 km from Sahl Hasheesh, Egypt', '', '1865',
    ],
  ];
  const egyptDetection = detectEgyptEarthquakeHeaders(egyptAthenaRows);
  assert.ok(egyptDetection.mapping, 'Athena headers should be detected');
  const egyptResult = transformEgyptEarthquakes(egyptAthenaRows, egyptDetection.mapping!);
  const unsortedEgyptRows: unknown[][] = [
    egyptAthenaRows[0],
    egyptAthenaRows[4],
    egyptAthenaRows[3],
    egyptAthenaRows[1],
    egyptAthenaRows[2],
  ];
  const unsortedEgyptDetection = detectEgyptEarthquakeHeaders(unsortedEgyptRows);
  assert.ok(unsortedEgyptDetection.mapping);
  const sortedEgyptResult = transformEgyptEarthquakes(unsortedEgyptRows, unsortedEgyptDetection.mapping!);
  assert.deepEqual(
    sortedEgyptResult.rows.map((row) => row.date),
    ['2026/12/15', '2026/12/15', '2026/12/15', '2026/12/16'],
    'Egypt earthquakes should be sorted from oldest date to newest'
  );
  assert.equal(
    sortedEgyptResult.rows[0].location,
    '58.0 km S of Sharm El-Sheikh',
    'rows on the same date should preserve their source order'
  );
  assert.equal(egyptResult.rows.length, 4);
  assert.equal(egyptResult.issues.length, 0);
  assert.equal(egyptResult.rows[0].date, '2026/12/15');
  assert.equal(egyptResult.rows[0].time, '15:26:44', 'Athena Z timestamps should be output in UTC');
  assert.equal(egyptResult.rows[0].dis, '14.3 KM');
  assert.equal(egyptResult.rows[0].mag, 4);
  assert.equal(egyptResult.rows[0].location, '138.0 km W of Crete,Greece');
  assert.equal(egyptResult.rows[0].typeOfMag, '4:5');
  assert.equal(egyptResult.rows[0].lon, 23.626666666666665);
  assert.equal(egyptResult.rows[0].lat, 35.1835);
  assert.equal(egyptResult.rows[1].location, '72.0 km E of Hurghada', 'major place is the primary location');
  assert.equal(egyptResult.rows[1].typeOfMag, '1:2');
  assert.equal(egyptResult.rows[2].typeOfMag, '1:2');
  assert.equal(egyptResult.rows[3].location, 'Red Sea; 69.0 km from Sahl Hasheesh, Egypt', 'place is the fallback when major place is blank');
  assert.equal(egyptResult.rows[3].mag, '');
  assert.equal(egyptResult.rows[3].typeOfMag, '', 'a blank magnitude keeps its type blank');

  // Web Scraper export: five columns, with the full Athena event summary in RawData.
  const egyptWebScraperRows: unknown[][] = [
    ['web_scraper_order', 'web_scraper_start_url', 'Date-Time', 'Location', 'RawData'],
    [
      '1797800425-1',
      'https://ensn.nriag.sci.eg/en/origins/2063/event',
      '',
      '',
      'Events Summary Focal Mechanism Event 20261219-31  2026-12-19 23:31:53.409 UTC 18.84 km1.51 Ml29.0123°N, 32.5540°E15.0 km from Zaafarana, Red Sea, Egypt88.0 km NW of Ras GharebTime Error:Analysis Type:Manual Time RMS:0.070 s Num. Stations:67',
    ],
    [
      '1797800427-2',
      'https://ensn.nriag.sci.eg/en/origins/2062/event',
      '',
      '',
      'Events Summary Event 20261220-1  2026-12-20 01:47:49.090 UTC 18.92 km1.90 Ml28.8510°N, 34.6913°E14.0 km from Nuweibaa, South Sinai, Egypt115.0 km N of Sharm El-SheikhTime Error:Analysis Type:Manual',
    ],
    [
      '1797800429-3',
      'https://ensn.nriag.sci.eg/en/origins/2061/event',
      '',
      '',
      'Events Summary Event 20261219-30  2026-12-19 20:43:15.230 UTC 15.11 km3.48 Ml36.2318°N, 29.1947°EMediterranean Sea; 11.0 km from Ada, Muğla, Türkiye379.0 km E of Crete,GreeceTime Error:Analysis Type:Manual',
    ],
  ];
  const webScraperDetection = detectEgyptEarthquakeHeaders(egyptWebScraperRows);
  assert.ok(webScraperDetection.mapping, 'Web Scraper RawData headers should be detected automatically');
  assert.equal(webScraperDetection.mapping?.sourceType, 'web-scraper');
  const webScraperResult = transformEgyptEarthquakes(egyptWebScraperRows, webScraperDetection.mapping!);
  assert.equal(webScraperResult.rows.length, 3, 'all three valid Web Scraper events should be transformed');
  assert.equal(webScraperResult.issues.length, 0);
  // The existing sorter orders by calendar date and preserves source order within each day.
  assert.equal(webScraperResult.rows[0].date, '2026/12/19');
  assert.equal(webScraperResult.rows[0].time, '23:31:53');
  assert.equal(webScraperResult.rows[0].dis, '18.84 KM');
  assert.equal(webScraperResult.rows[0].mag, 1.51);
  assert.equal(webScraperResult.rows[0].location, '88.0 km NW of Ras Ghareb');
  assert.equal(webScraperResult.rows[0].typeOfMag, '1:2');
  assert.equal(webScraperResult.rows[0].lon, 32.554);
  assert.equal(webScraperResult.rows[0].lat, 29.0123);
  assert.equal(webScraperResult.rows[1].date, '2026/12/19');
  assert.equal(webScraperResult.rows[1].time, '20:43:15');
  assert.equal(webScraperResult.rows[1].dis, '15.11 KM');
  assert.equal(webScraperResult.rows[1].mag, 3.48);
  assert.equal(webScraperResult.rows[1].location, '379.0 km E of Crete,Greece');
  assert.equal(webScraperResult.rows[1].typeOfMag, '3:4');
  assert.equal(webScraperResult.rows[1].lon, 29.1947);
  assert.equal(webScraperResult.rows[1].lat, 36.2318);
  assert.equal(webScraperResult.rows[2].location, '115.0 km N of Sharm El-Sheikh');
  assert.equal(webScraperResult.rows[2].date, '2026/12/20');
  assert.equal(webScraperResult.rows[2].time, '01:47:49');

  // A southern/western coordinate must keep its negative sign.
  const southernWestEvent = parseDelimitedText(
    'web_scraper_order\tweb_scraper_start_url\tDate-Time\tLocation\tRawData\n' +
    '1\thttps://example.test/event\t\t\t"2026-12-20 02:00:00 UTC 7 km2.2 Ml12.5°S, 45.25°W5 km from Test City, Egypt9 km SW of Test PointTime Error:"',
    '\t'
  );
  const southernWestDetection = detectEgyptEarthquakeHeaders(southernWestEvent);
  assert.ok(southernWestDetection.mapping);
  const southernWestResult = transformEgyptEarthquakes(southernWestEvent, southernWestDetection.mapping!);
  assert.equal(southernWestResult.rows[0].lat, -12.5);
  assert.equal(southernWestResult.rows[0].lon, -45.25);

  // A Web Scraper TSV can contain quoted multi-line RawData and doubled quotes.
  const multilineScraperText =
    'web_scraper_order\tweb_scraper_start_url\tDate-Time\tLocation\tRawData\n' +
    '1\thttps://example.test/event\t\t\t"Events\n<link href=""styles.css"">\n2026-12-20 02:00:00 UTC 7 km2.2 Ml12.5°S, 45.25°W5 km from Test City, Egypt9 km SW of Test PointTime Error:"';
  const multilineScraperRows = parseDelimitedText(multilineScraperText, '\t');
  assert.equal(multilineScraperRows.length, 2, 'quoted multi-line RawData must stay in one record');
  assert.equal(multilineScraperRows[1].length, 5, 'TSV columns must stay aligned around multiline RawData');
  assert.ok(String(multilineScraperRows[1][4]).includes('\n<link href="styles.css">'));


  assert.deepEqual(
    [null, 0.99, 1, 2, 3, 4, 5, 6, 7, 8].map(classifyEgyptMagnitude),
    ['', '<1', '1:2', '2:3', '3:4', '4:5', '5:6', '6:7', '≥7', '≥7'],
    'Egypt magnitude bands should follow every strict threshold in the supplied formula'
  );

  const egyptMatrix = egyptEarthquakeToMatrix(egyptResult);
  assert.deepEqual(egyptMatrix[0], ['date', 'time', 'dis', 'mag', 'location', 'Type of Mag', 'lon', 'lat']);
  assert.equal(egyptMatrix[1].length, 8);
  const egyptWorkbook = await buildWorkbook({
    sheetName: 'زلازل مصر',
    columns: EGYPT_EARTHQUAKE_COLUMNS,
    matrix: egyptMatrix,
    numberFormats: EGYPT_EARTHQUAKE_NUMBER_FORMATS,
  });
  const egyptSheet = egyptWorkbook.getWorksheet('زلازل مصر');
  assert.equal(egyptSheet?.columnCount, 8, 'Egypt export should contain exactly eight columns');
  assert.equal(egyptSheet?.getCell('D2').numFmt, '0.##');
  assert.equal(egyptSheet?.getCell('G2').numFmt, '0.####');
  assert.equal(egyptSheet?.getCell('H2').numFmt, '0.####');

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
