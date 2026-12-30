import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import taxonomyWorkbookUrl from '../../tools/task-classifier/التصنيفات.xlsx?url';
import { writeXlsx } from '../../lib/excel';
import {
  CLASSIFICATION_COLUMNS,
  getUncertainWorksheetRows,
  toClassificationMatrix,
  type ClassificationResult,
  type TaxonomyRecord,
  type TaxonomyParseResult,
} from '../../tools/task-classifier/classify';
import type { LocalAiConnectionStatus } from '../../tools/task-classifier/ollama';
import {
  applyTaskCorrections,
  buildTaskCorrections,
  clearLegacyTaskCorrections,
  loadLegacyTaskCorrections,
  loadTaskCorrections,
  saveTaskCorrectionsToGitHub,
  type CorrectionFieldKey,
  type StoredTaskCorrection,
} from '../../tools/task-classifier/corrections';

type ModelProgress = {
  phase: 'starting' | 'downloading' | 'ready' | 'error';
  progress: number | null;
  file?: string;
  loaded?: number;
  total?: number;
  message?: string;
};

type TaxonomyWorkerResponse =
  | { type: 'status'; stage: 'reading' | 'converting' | 'parsing'; sheet?: string; index?: number; total?: number }
  | { type: 'result'; result: TaxonomyParseResult };

type SemanticWorkerResponse =
  | { type: 'progress'; progress: ModelProgress }
  | { type: 'ready' }
  | { type: 'result'; result: ClassificationResult }
  | { type: 'work-progress'; progress: { stage: 'matching' | 'reference-cache' | 'reference-index' | 'embedding' | 'reasoning'; done: number; total: number } }
  | { type: 'local-ai-status'; status: LocalAiConnectionStatus }
  | { type: 'error'; message: string };

const INITIAL_MODEL_PROGRESS: ModelProgress = {
  phase: 'starting',
  progress: null,
  message: 'بنجهز نموذج الفهم الدلالي',
};

const TAXONOMY_STAGE_TIMEOUT_MS = 120_000;

const EDITABLE_FIELDS: { key: CorrectionFieldKey; label: string }[] = [
  { key: 'activityClassification', label: 'تصنيف النشاط' },
  { key: 'activityType', label: 'نوع النشاط' },
  { key: 'activityDetails', label: 'تفاصيل النشاط' },
  { key: 'type', label: 'النوع' },
  { key: 'typeName', label: 'اسم النوع' },
];
const REVIEW_PAGE_SIZE = 50;

function formatBytes(value?: number): string {
  if (!value || !Number.isFinite(value)) return '';
  return value >= 1024 * 1024
    ? (value / (1024 * 1024)).toFixed(1) + ' MB'
    : Math.round(value / 1024) + ' KB';
}

function modelStatusText(status: ModelProgress): string {
  if (status.phase === 'ready') return 'نموذج الفهم الدلالي جاهز على جهازك';
  if (status.phase === 'error') return 'تعذر تحميل نموذج الفهم الدلالي';
  if (status.phase === 'downloading') {
    const percent = status.progress == null ? '' : ' · ' + Math.round(status.progress) + '%';
    const size = status.loaded && status.total
      ? ' · ' + formatBytes(status.loaded) + ' / ' + formatBytes(status.total)
      : '';
    return 'جارٍ تنزيل نموذج الفهم الدلالي' + percent + size;
  }
  return status.message || 'بنجهز نموذج الفهم الدلالي';
}

export default function TextTaskClassifier() {
  const [taskText, setTaskText] = useState('');
  const [taxonomy, setTaxonomy] = useState<TaxonomyRecord[] | null>(null);
  const [taxonomyError, setTaxonomyError] = useState('');
  const [loadingReference, setLoadingReference] = useState(true);
  const [referenceStatus, setReferenceStatus] = useState('بنحمّل ملف التصنيفات المرجعي…');
  const [modelStatus, setModelStatus] = useState<ModelProgress>(INITIAL_MODEL_PROGRESS);
  const [localAiStatus, setLocalAiStatus] = useState<LocalAiConnectionStatus>({
    phase: 'offline',
    model: 'qwen3.5:4b',
    message: 'جارٍ التحقق من مساعد Qwen المحلي…',
  });
  const [working, setWorking] = useState(false);
  const [workProgress, setWorkProgress] = useState<{ stage: 'matching' | 'reference-cache' | 'reference-index' | 'embedding' | 'reasoning'; done: number; total: number } | null>(null);
  const [downloading, setDownloading] = useState(false);
  const [result, setResult] = useState<ClassificationResult | null>(null);
  const [originalResult, setOriginalResult] = useState<ClassificationResult | null>(null);
  const [error, setError] = useState('');
  const [corrections, setCorrections] = useState<StoredTaskCorrection[]>([]);
  const [legacyCorrections, setLegacyCorrections] = useState<StoredTaskCorrection[]>([]);
  const correctionsRef = useRef<StoredTaskCorrection[]>([]);
  const [correctionsLoading, setCorrectionsLoading] = useState(true);
  const [correctionsError, setCorrectionsError] = useState('');
  const [githubToken, setGithubToken] = useState('');
  const [savingCorrections, setSavingCorrections] = useState(false);
  const [memoryNotice, setMemoryNotice] = useState('');
  const [reviewPage, setReviewPage] = useState(0);
  const [reviewOpen, setReviewOpen] = useState(false);
  const [reviewFullscreen, setReviewFullscreen] = useState(false);
  const [reviewConfirmed, setReviewConfirmed] = useState(false);
  const [excelDownloaded, setExcelDownloaded] = useState(false);
  const semanticWorkerRef = useRef<Worker | null>(null);

  const taskNames = useMemo(
    () => taskText.split(/\r?\n/).map((line) => line.trim()).filter(Boolean),
    [taskText],
  );

  // Confirmed corrections are read from the shared JSON file on GitHub main.
  // No correction record is stored in IndexedDB, localStorage, or sessionStorage.
  useEffect(() => {
    let active = true;
    void loadTaskCorrections()
      .then(async (loaded) => {
        const legacy = await loadLegacyTaskCorrections();
        if (!active) return;
        correctionsRef.current = loaded;
        setCorrections(loaded);
        const remoteKeys = new Set(loaded.map((item) => item.key));
        setLegacyCorrections(legacy.filter((item) => !remoteKeys.has(item.key)));
        setCorrectionsError('');
      })
      .catch((loadError) => {
        if (!active) return;
        setCorrectionsError(loadError instanceof Error ? loadError.message : 'تعذر تحميل ذاكرة التصحيحات من GitHub.');
      })
      .finally(() => {
        if (active) setCorrectionsLoading(false);
      });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    if (!reviewOpen) return;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !savingCorrections) setReviewOpen(false);
    };
    window.addEventListener('keydown', handleKeyDown);

    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [reviewOpen, savingCorrections]);

  // The model initializes and downloads as soon as this page opens, in a worker.
  // It no longer waits for the first classification click and does not block React.
  useEffect(() => {
    const worker = new Worker(
      new URL('../../tools/task-classifier/semantic.worker.ts', import.meta.url),
      { type: 'module' },
    );
    semanticWorkerRef.current = worker;

    worker.onmessage = (event: MessageEvent<SemanticWorkerResponse>) => {
      const message = event.data;
      if (message.type === 'progress') {
        setModelStatus(message.progress);
        return;
      }
      if (message.type === 'local-ai-status') {
        setLocalAiStatus(message.status);
        return;
      }
      if (message.type === 'ready') {
        setModelStatus({ phase: 'ready', progress: 100, message: 'النموذج جاهز' });
        return;
      }
      if (message.type === 'work-progress') {
        setWorkProgress(message.progress);
        return;
      }
      if (message.type === 'result') {
        const applied = applyTaskCorrections(message.result, correctionsRef.current);
        setResult(applied);
        setOriginalResult(applied);
        setReviewPage(0);
        setReviewOpen(true);
        setReviewFullscreen(false);
        setReviewConfirmed(false);
        setExcelDownloaded(false);
        setMemoryNotice('');
        setWorking(false);
        setWorkProgress(null);
        return;
      }
      if (message.type === 'error') {
        const modelFailed = message.message.includes('SEMANTIC_MODEL_LOAD_FAILED');
        if (modelFailed) {
          setModelStatus({
            phase: 'error',
            progress: null,
            message: 'تعذر تنزيل أو تهيئة النموذج. راجع اتصال الإنترنت ثم أعد المحاولة.',
          });
        } else {
          setError('حصلت مشكلة أثناء التصنيف الدلالي. حاول تاني.');
        }
        setWorking(false);
        setWorkProgress(null);
      }
    };

    worker.onerror = () => {
      setModelStatus({
        phase: 'error',
        progress: null,
        message: 'تعذر تشغيل محرك التصنيف في الخلفية. حدّث الصفحة وحاول تاني.',
      });
      setWorking(false);
      setWorkProgress(null);
    };

    worker.postMessage({ type: 'prepare' });

    return () => {
      worker.terminate();
      semanticWorkerRef.current = null;
    };
  }, []);

  // Read and parse the reference workbook in a worker with visible stages
  // and a timeout, so a stalled request never leaves an endless loading label.
  useEffect(() => {
    let cancelled = false;
    let finished = false;
    const controller = new AbortController();
    const worker = new Worker(
      new URL('../../tools/task-classifier/taxonomy.worker.ts', import.meta.url),
      { type: 'module' },
    );

    let timeout: number | null = null;
    let lastReferenceStage = 'جارٍ تحميل ملف التصنيفات المرجعي…';

    const clearStageTimeout = () => {
      if (timeout !== null) {
        window.clearTimeout(timeout);
        timeout = null;
      }
    };

    const armStageTimeout = () => {
      clearStageTimeout();
      timeout = window.setTimeout(() => {
        fail(
          'توقفت قراءة ملف التصنيفات عن إرسال تحديثات لمدة دقيقتين. آخر مرحلة: ' +
          lastReferenceStage +
          '. جرّب تحديث الصفحة؛ لو تكررت المشكلة سنفحص حجم الملف وقراءة أوراقه بدل إعادة تنزيل الموديل.',
        );
      }, TAXONOMY_STAGE_TIMEOUT_MS);
    };

    const fail = (message: string) => {
      if (cancelled || finished) return;
      finished = true;
      clearStageTimeout();
      controller.abort();
      setTaxonomyError(message);
      setLoadingReference(false);
      worker.terminate();
    };

    armStageTimeout();

    worker.onmessage = (event: MessageEvent<TaxonomyWorkerResponse>) => {
      if (cancelled || finished) return;
      const message = event.data;

      if (message.type === 'status') {
        const nextStatus = message.stage === 'reading'
          ? 'تم تحميل الملف · جارٍ فتح ملف Excel…'
          : message.stage === 'parsing'
            ? 'تم فتح أوراق Excel · جارٍ استخراج وتنظيم التصنيفات…'
            : 'جارٍ قراءة ورقة ' + (message.sheet || '') + ' · ' + (message.index || 0) + ' / ' + (message.total || 0);
        lastReferenceStage = nextStatus;
        setReferenceStatus(nextStatus);
        armStageTimeout();
        return;
      }

      finished = true;
      clearStageTimeout();
      if (message.result.ok) {
        setTaxonomy(message.result.records);
        setTaxonomyError('');
        setReferenceStatus('ملف التصنيفات جاهز');
      } else {
        setTaxonomyError(message.result.error);
      }
      setLoadingReference(false);
      worker.terminate();
    };

    worker.onerror = () => {
      fail('تعذر تشغيل قارئ ملف التصنيفات في الخلفية. حدّث الصفحة وحاول تاني.');
    };

    const loadReference = async () => {
      try {
        lastReferenceStage = 'بنحمّل ملف التصنيفات المرجعي…';
        setReferenceStatus(lastReferenceStage);
        const response = await fetch(taxonomyWorkbookUrl, { signal: controller.signal });
        if (!response.ok) throw new Error('HTTP ' + response.status);
        const bytes = await response.arrayBuffer();
        if (bytes.byteLength < 100) throw new Error('الملف المستلم فارغ أو غير صالح');
        if (!cancelled && !finished) {
          lastReferenceStage = 'تم تحميل ' + formatBytes(bytes.byteLength) + ' · جارٍ تحليل الملف…';
          setReferenceStatus(lastReferenceStage);
          armStageTimeout();
          worker.postMessage({ type: 'parse', bytes }, [bytes]);
        }
      } catch (error) {
        if (!cancelled && !finished) {
          fail('تعذر تحميل ملف التصنيفات المرجعي: ' + (error instanceof Error ? error.message : String(error)));
        }
      }
    };

    void loadReference();
    return () => {
      cancelled = true;
      clearStageTimeout();
      controller.abort();
      worker.terminate();
    };
  }, []);

  const retryModel = () => {
    if (!semanticWorkerRef.current) return;
    setModelStatus(INITIAL_MODEL_PROGRESS);
    setError('');
    semanticWorkerRef.current.postMessage({ type: 'prepare' });
  };

  const classify = () => {
    setError('');
    setResult(null);
    setOriginalResult(null);
    setReviewOpen(false);
    setReviewConfirmed(false);
    setExcelDownloaded(false);
    setMemoryNotice('');

    if (correctionsLoading || correctionsError) {
      setError(correctionsError || 'جارٍ تحميل ذاكرة التصحيحات من GitHub. حاول بعد اكتمال التحميل.');
      return;
    }
    if (!taskNames.length) {
      setError('الصق أسماء المهام، كل مهمة في سطر منفصل.');
      return;
    }
    if (!taxonomy?.length) {
      setError(taxonomyError || 'ملف التصنيفات لسه مش جاهز.');
      return;
    }
    if (modelStatus.phase !== 'ready') {
      setError('استنى لحد ما نموذج الفهم الدلالي يجهز.');
      return;
    }
    if (localAiStatus.phase !== 'ready') {
      setError('مساعد التصنيف المحلي Qwen3.5 4B غير متصل. نفّذ إعداد الربط المحلي مرة واحدة ثم أعد فتح الصفحة.');
      return;
    }
    if (!semanticWorkerRef.current) {
      setError('محرك التصنيف مش شغال. حدّث الصفحة وحاول تاني.');
      return;
    }

    setWorking(true);
    setWorkProgress({ stage: 'matching', done: 0, total: taskNames.length });
    semanticWorkerRef.current.postMessage({
      type: 'classify',
      taskNames,
      taxonomy,
    });
  };

  const importLegacyCorrections = async () => {
    if (!legacyCorrections.length) return;
    if (!githubToken.trim()) {
      setMemoryNotice('أدخل GitHub Token المحدود أولًا لترحيل التصحيحات القديمة.');
      return;
    }
    setSavingCorrections(true);
    setMemoryNotice('جارٍ ترحيل التصحيحات القديمة من هذا المتصفح إلى GitHub…');
    setError('');
    try {
      await saveTaskCorrectionsToGitHub(
        legacyCorrections,
        githubToken,
        (message) => setMemoryNotice(message),
      );
      const persisted = await loadTaskCorrections();
      const persistedKeys = new Set(persisted.map((item) => item.key));
      const missing = legacyCorrections.filter((item) => !persistedKeys.has(item.key));
      if (missing.length) {
        throw new Error('تم إرسال التصحيحات إلى GitHub، لكن قراءة الملف المحدث لم تكتمل بعد. احتفظ بالنسخة المحلية وأعد المحاولة لاحقًا.');
      }
      const next = new Map(persisted.map((item) => [item.key, item]));
      correctionsRef.current = Array.from(next.values());
      setCorrections(correctionsRef.current);
      const cleared = await clearLegacyTaskCorrections();
      if (cleared) setLegacyCorrections([]);
      setMemoryNotice(
        'تم ترحيل ' + legacyCorrections.length.toLocaleString('ar-EG') +
        ' تصحيح قديم إلى GitHub' + (cleared ? ' ومسح النسخة المحلية القديمة.' : '. لم يتم مسح النسخة المحلية؛ يمكنك إعادة المحاولة بأمان.'),
      );
    } catch (migrationError) {
      setError(migrationError instanceof Error ? migrationError.message : 'تعذر ترحيل التصحيحات القديمة.');
    } finally {
      setSavingCorrections(false);
    }
  };

  const updateReviewCell = (rowIndex: number, field: CorrectionFieldKey, value: string) => {
    setResult((current) => {
      if (!current) return current;
      const rows = current.rows.slice();
      const row = rows[rowIndex];
      if (!row) return current;

      rows[rowIndex] = {
        ...row,
        [field]: value,
        eventType: '',
        score: 1,
        status: 'matched',
        matchedType: field === 'typeName' ? value : row.matchedType,
      };
      return {
        ...current,
        rows,
        matched: rows.filter((item) => item.status === 'matched').length,
        needsReview: rows.filter((item) => item.status === 'review').length,
        unmatched: rows.filter((item) => item.status === 'unmatched').length,
      };
    });
    setMemoryNotice('');
    setReviewConfirmed(false);
    setExcelDownloaded(false);
  };

  const confirmReview = async () => {
    if (!result || !originalResult) return;
    const changes = buildTaskCorrections(originalResult, result);

    if (changes.conflicts.length) {
      setError(
        'وجدت مهام متكررة لها نفس المفتاح لكن بتصنيفات نهائية مختلفة. وحّد تصنيف الصفوف المتكررة أولًا: ' +
        changes.conflicts.slice(0, 5).join('، '),
      );
      return;
    }
    if (changes.corrections.length && !githubToken.trim()) {
      setMemoryNotice('عدّلت ' + changes.corrections.length.toLocaleString('ar-EG') +
        ' مهمة. أدخل GitHub Token المحدود أدناه لحفظ التصحيحات على main.');
      return;
    }

    setSavingCorrections(true);
    setError('');
    setMemoryNotice('');
    try {
      if (changes.corrections.length) {
        await saveTaskCorrectionsToGitHub(
          changes.corrections,
          githubToken,
          (message) => setMemoryNotice(message),
        );
        const saved = await loadTaskCorrections();
        correctionsRef.current = saved;
        setCorrections(saved);
        setMemoryNotice(
          'تم حفظ ' + changes.corrections.length.toLocaleString('ar-EG') +
          ' تصحيحًا (' + changes.changedCellCount.toLocaleString('ar-EG') +
          ' خلية معدّلة) في ملف GitHub على main.',
        );
      } else {
        setMemoryNotice('لا توجد تغييرات جديدة عن نتيجة الذكاء الاصطناعي أو التصحيحات السابقة.');
      }

      setOriginalResult(result);
      setReviewConfirmed(true);
      setExcelDownloaded(false);
      setMemoryNotice(
        changes.corrections.length
          ? 'تم اعتماد تعديلاتك وحفظها على GitHub. ملف Excel النهائي جاهز للتنزيل.'
          : 'تم اعتماد التصنيف. لا توجد تعديلات جديدة للحفظ؛ ملف Excel النهائي جاهز للتنزيل.',
      );
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : 'فشل حفظ التصحيحات على GitHub.');
    } finally {
      setSavingCorrections(false);
    }
  };

  const changeSummary = useMemo(
    () => result && originalResult
      ? buildTaskCorrections(originalResult, result)
      : { corrections: [], conflicts: [], changedCellCount: 0 },
    [originalResult, result],
  );
  const pageCount = Math.max(1, Math.ceil((result?.rows.length ?? 0) / REVIEW_PAGE_SIZE));
  const pageRows = result
    ? result.rows.slice(reviewPage * REVIEW_PAGE_SIZE, (reviewPage + 1) * REVIEW_PAGE_SIZE)
    : [];

  const download = async () => {
    if (!result) return;
    setDownloading(true);
    setError('');
    try {
      await writeXlsx({
        sheetName: 'المهام المصنفة',
        columns: CLASSIFICATION_COLUMNS,
        matrix: toClassificationMatrix(result),
        highlightRows: getUncertainWorksheetRows(result),
        fileName: 'المهام_المصنفة_نصياً.xlsx',
      });
      setExcelDownloaded(true);
    } catch {
      setError('ملف التصنيف مش اتعمل. حاول التنزيل مرة تانية.');
    } finally {
      setDownloading(false);
    }
  };

  const workPercent = workProgress && workProgress.total > 0
    ? Math.min(100, Math.round((workProgress.done / workProgress.total) * 100))
    : 0;
  const workLabel = workProgress?.stage === 'reasoning'
    ? 'مراجعة الحالات غير المؤكدة بواسطة Qwen3.5 4B محليًا'
    : workProgress?.stage === 'reference-cache'
    ? 'تحميل الفهرس الدلالي المحفوظ محليًا'
    : workProgress?.stage === 'reference-index'
      ? 'إنشاء الفهرس الدلالي لأول مرة وحفظه محليًا'
      : workProgress?.stage === 'embedding'
        ? 'تحليل أسماء المهام دلاليًا'
        : 'مقارنة المهام بجميع التصنيفات المرجعية';

  const canClassify = !working &&
    !correctionsLoading &&
    !correctionsError &&
    !loadingReference &&
    Boolean(taxonomy?.length) &&
    modelStatus.phase === 'ready' &&
    localAiStatus.phase === 'ready';

  return (
    <div className="w-text-classifier" dir="rtl">
      <div className="w-text-reference" role="status" aria-live="polite">
        <span className={'w-text-dot' + (taxonomy ? ' ready' : '')} />
        {loadingReference
          ? referenceStatus
          : taxonomy
            ? 'ملف التصنيفات جاهز · ' + taxonomy.length.toLocaleString('ar-EG') + ' مرجع'
            : taxonomyError}
      </div>
      <div className="w-text-reference" role="status" aria-live="polite">
        <span className={'w-text-dot' + (!correctionsLoading && !correctionsError ? ' ready' : correctionsError ? ' error' : '')} />
        {correctionsLoading
          ? 'جارٍ تحميل ذاكرة التصحيحات من GitHub…'
          : correctionsError
            ? correctionsError
            : 'ذاكرة GitHub جاهزة · ' + corrections.length.toLocaleString('ar-EG') + ' تصحيح محفوظ'}
      </div>

      <div className="w-text-local-ai" role="status" aria-live="polite">
        <div className="w-text-model-line">
          <span className={'w-text-dot' + (localAiStatus.phase === 'ready' ? ' ready' : ' error')} />
          <span>{localAiStatus.message}</span>
          {localAiStatus.phase !== 'ready' && (
            <a className="w-text-setup-link" href="./Work-Helper-Ollama-Setup.ps1" download>
              تنزيل إعداد الربط المحلي
            </a>
          )}
        </div>
        {localAiStatus.phase === 'missing' && (
          <code className="w-text-local-command">ollama pull qwen3.5:4b</code>
        )}
      </div>

      <div className="w-text-model-status" role="status" aria-live="polite">
        <div className="w-text-model-line">
          <span className={'w-text-dot' + (modelStatus.phase === 'ready' ? ' ready' : modelStatus.phase === 'error' ? ' error' : '')} />
          <span>{modelStatusText(modelStatus)}</span>
          {modelStatus.phase === 'error' && (
            <button type="button" className="w-text-retry" onClick={retryModel}>إعادة المحاولة</button>
          )}
        </div>
        {modelStatus.phase === 'downloading' && modelStatus.progress != null && (
          <div className="w-text-progress" aria-label="تقدم تنزيل النموذج">
            <span style={{ width: Math.max(0, Math.min(100, modelStatus.progress)) + '%' }} />
          </div>
        )}
      </div>

      {working && (
        <div className="w-text-model-status" role="status" aria-live="polite">
          <div className="w-text-model-line">
            <span>{workLabel}</span>
            <span>{workProgress?.done ?? 0} / {workProgress?.total ?? taskNames.length}</span>
          </div>
          <div className="w-text-progress" aria-label="تقدم تصنيف المهام">
            <span style={{ width: workPercent + '%' }} />
          </div>
        </div>
      )}

      <label className="w-text-label" htmlFor="task-names-input">أسماء المهام</label>
      <textarea
        id="task-names-input"
        className="w-text-input"
        value={taskText}
        onChange={(event) => {
          setTaskText(event.target.value);
          setResult(null);
          setOriginalResult(null);
          setMemoryNotice('');
          setError('');
        }}
        placeholder={'الصق أسماء المهام هنا…\nكل مهمة في سطر منفصل، وسيتم الحفاظ على الترتيب والتكرارات.'}
        spellCheck={false}
        dir="rtl"
      />

      <div className="w-text-meta">
        <span>{taskNames.length.toLocaleString('ar-EG')} مهمة</span>
        <span>كل سطر = مهمة واحدة</span>
      </div>

      <div className="w-text-actions">
        <button
          type="button"
          className="w-cta"
          onClick={classify}
          disabled={!canClassify}
        >
          {working ? 'بنصنف المهام…' : modelStatus.phase !== 'ready' ? 'بنجهز محرك التصنيف…' : 'تصنيف المهام'}
          <b><svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><path d="M5 12h14m-6-6 6 6-6 6" /></svg></b>
        </button>

      </div>

      {result && (
        <div className="w-text-summary" role="status" aria-live="polite">
          <span><b>{result.rows.length.toLocaleString('ar-EG')}</b> إجمالي المهام</span>
          <span><b>{result.matched.toLocaleString('ar-EG')}</b> تصنيف بثقة عالية</span>
          <span><b>{result.needsReview.toLocaleString('ar-EG')}</b> اقتراحات للمراجعة</span>
          <span><b>{result.unmatched.toLocaleString('ar-EG')}</b> بدون تطابق</span>
        </div>
      )}
      {result && originalResult && !reviewOpen && (
        <div className="w-text-reopen-review">
          <button type="button" className="w-cta" onClick={() => setReviewOpen(true)}>
            فتح شاشة مراجعة التصنيفات
          </button>
          {reviewConfirmed && (
            <button type="button" className="w-cta w-cta-secondary" onClick={() => void download()} disabled={downloading}>
              {downloading ? 'بيجهز الملف…' : 'تحميل ملف Excel النهائي'}
            </button>
          )}
        </div>
      )}

      {reviewOpen && result && originalResult && createPortal((
        <div className="w-embed w-text-review-portal">
          <div className="w-text-review-overlay">
          <section
            className={'w-text-review' + (reviewFullscreen ? ' fullscreen' : '')}
            role="dialog"
            aria-modal="true"
            aria-label="مراجعة نتائج تصنيف المهام"
            dir="rtl"
          >
          <div className="w-text-review-heading">
            <div>
              <strong>مراجعة التصنيفات — {result.rows.length.toLocaleString('ar-EG')} مهمة</strong>
              <span>عدّل الجدول كما تعدّل Excel. لن يتم إنشاء أو تنزيل أي ملف قبل اعتمادك النهائي.</span>
            </div>
            <div className="w-text-review-window-actions">
              <span className="w-text-memory-count">{corrections.length.toLocaleString('ar-EG')} تصحيح محفوظ على GitHub</span>
              <button
                type="button"
                className="w-text-review-window-button"
                onClick={() => setReviewFullscreen((value) => !value)}
                aria-label={reviewFullscreen ? 'العودة إلى النافذة' : 'ملء الشاشة'}
                title={reviewFullscreen ? 'العودة إلى النافذة' : 'ملء الشاشة'}
              >{reviewFullscreen ? 'تصغير النافذة' : 'ملء الشاشة'}</button>
              <button
                type="button"
                className="w-text-review-window-button close"
                onClick={() => setReviewOpen(false)}
                aria-label="إغلاق شاشة المراجعة"
                title="إغلاق"
              >إغلاق</button>
            </div>
          </div>

          <div className="w-text-github-token">
            <label htmlFor="github-corrections-token">GitHub Fine-grained Token للحفظ على main</label>
            <input
              id="github-corrections-token"
              type="password"
              autoComplete="off"
              spellCheck={false}
              value={githubToken}
              onChange={(event) => setGithubToken(event.target.value)}
              placeholder="الصق Token هنا — لا يُحفظ بعد إغلاق الصفحة"
              dir="ltr"
            />
            <p>
              أنشئ Token بصلاحية Actions: Read and write لهذا المستودع فقط. سيبقى في ذاكرة الصفحة أثناء الجلسة ولا يُكتب في الملفات أو تخزين المتصفح.
              {' '}
              <a href="https://github.com/settings/personal-access-tokens/new" target="_blank" rel="noreferrer">إنشاء Fine-grained Token</a>
            </p>
            {legacyCorrections.length > 0 && (
              <div className="w-text-legacy-import">
                <span>وجدنا {legacyCorrections.length.toLocaleString('ar-EG')} تصحيح قديم من النظام السابق على هذا المتصفح.</span>
                <button type="button" disabled={savingCorrections} onClick={() => void importLegacyCorrections()}>
                  ترحيل التصحيحات القديمة إلى GitHub
                </button>
              </div>
            )}
          </div>

          <div className="w-text-review-toolbar">
            <span>
              تغيّر <b>{changeSummary.corrections.length.toLocaleString('ar-EG')}</b> مهمة و<b>{changeSummary.changedCellCount.toLocaleString('ar-EG')}</b> خلية عن التصنيف الأصلي.
            </span>
            <span>عرض {REVIEW_PAGE_SIZE} صفًا في كل صفحة لتجنب بطء الجدول مع الملفات الكبيرة.</span>
          </div>

          <div className="w-text-review-table-wrap">
            <table className="w-text-review-table">
              <thead>
                <tr>
                  <th>اسم المهمة</th>
                  {EDITABLE_FIELDS.map((field) => <th key={field.key}>{field.label}</th>)}
                  <th>نوع الحدث</th>
                </tr>
              </thead>
              <tbody>
                {pageRows.map((row, pageIndex) => {
                  const rowIndex = reviewPage * REVIEW_PAGE_SIZE + pageIndex;
                  return (
                    <tr key={rowIndex}>
                      <td className="w-text-review-task">{row.taskName}</td>
                      {EDITABLE_FIELDS.map((field) => {
                        const changed = originalResult.rows[rowIndex]?.[field.key] !== row[field.key];
                        return (
                          <td key={field.key}>
                            <input
                              className={'w-text-review-cell' + (changed ? ' changed' : '')}
                              aria-label={field.label + ' — ' + row.taskName}
                              value={row[field.key]}
                              onChange={(event) => updateReviewCell(rowIndex, field.key, event.target.value)}
                              dir="rtl"
                            />
                          </td>
                        );
                      })}
                      <td className="w-text-review-event">{''}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          <div className="w-text-review-pagination">
            <button type="button" disabled={reviewPage <= 0} onClick={() => setReviewPage((page) => Math.max(0, page - 1))}>الصفحة السابقة</button>
            <span>صفحة {Math.min(reviewPage + 1, pageCount).toLocaleString('ar-EG')} من {pageCount.toLocaleString('ar-EG')}</span>
            <button type="button" disabled={reviewPage + 1 >= pageCount} onClick={() => setReviewPage((page) => Math.min(pageCount - 1, page + 1))}>الصفحة التالية</button>
          </div>

          <div className="w-text-review-actions">
            {!reviewConfirmed ? (
              <button
                type="button"
                className="w-cta"
                onClick={() => void confirmReview()}
                disabled={savingCorrections || downloading || Boolean(changeSummary.conflicts.length)}
              >
                {savingCorrections ? 'جارٍ حفظ التصحيحات على GitHub…' : 'اعتماد التعديلات وحفظها'}
              </button>
            ) : (
              <button
                type="button"
                className="w-cta"
                onClick={() => void download()}
                disabled={downloading}
              >
                {downloading ? 'بيجهز ملف Excel…' : excelDownloaded ? 'تنزيل ملف Excel النهائي مرة أخرى' : 'تم التأكيد — تحميل ملف Excel النهائي'}
              </button>
            )}
            {reviewConfirmed && (
              <button type="button" className="w-text-review-window-button" onClick={() => setReviewOpen(false)}>
                إغلاق شاشة المراجعة
              </button>
            )}
          </div>
          {memoryNotice && <p className="w-text-learning-notice" role="status">{memoryNotice}</p>}
          {error && <p className="w-text-error" role="alert">{error}</p>}
          {changeSummary.conflicts.length > 0 && (
            <p className="w-text-error" role="alert">هناك تصنيفات متعارضة لاسم المهمة نفسه. وحّد الصفوف المتكررة قبل التأكيد.</p>
          )}
          <p className="w-text-review-footnote">التصحيحات تُقرأ من GitHub وتُحفظ على فرع main عبر GitHub Actions. ملف التصحيحات عام لأن المستودع Public. لا تُرسل أسماء المهام إلى خدمة خارجية للتصنيف؛ الحفظ ينقل فقط الصفوف التي عدّلتها إلى مستودعك.</p>
          </section>
          </div>
        </div>
      ), document.body)}

      {error && !reviewOpen && <p className="w-text-error" role="alert">{error}</p>}
      {result?.warnings?.map((warning, index) => (
        <p className="w-text-error" role="status" key={index}>تنبيه من المساعد المحلي: {warning}</p>
      ))}
      <p className="w-text-note">المراجع والفهم الدلالي ومساعد Qwen يعملون محليًا على جهازك. الصفوف الصفراء اقتراحات تحتاج مراجعة بشرية؛ أسماء المهام لا تُرسل إلى خدمة سحابية.</p>
    </div>
  );
}
