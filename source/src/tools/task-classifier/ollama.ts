export const LOCAL_REASONING_MODEL = 'qwen3.5:4b';
const OLLAMA_BASE_URL = 'http://127.0.0.1:11434';
let selectedModel = LOCAL_REASONING_MODEL;

export type LocalAiConnectionStatus =
  | { phase: 'ready'; message: string; model: string }
  | { phase: 'offline'; message: string; model: string }
  | { phase: 'missing'; message: string; model: string };

export interface LocalAiCandidate {
  id: string;
  matchPhrase: string;
  activityClassification: string;
  activityType: string;
  activityDetails: string;
  type: string;
  typeName: string;
  similarity: number;
  retrievalScore?: number;
}

export interface LocalAiTask {
  id: string;
  text: string;
  candidates: LocalAiCandidate[];
}

export interface LocalAiDecision {
  task_id: string;
  candidate_id: string | null;
  confidence: 'high' | 'medium' | 'low' | 'none';
}

function fetchWithTimeout(
  url: string,
  init: RequestInit,
  timeoutMs: number,
): Promise<Response> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);

  return fetch(url, { ...init, signal: controller.signal })
    .finally(() => clearTimeout(timeout));
}

export async function checkLocalReasoningModel(): Promise<LocalAiConnectionStatus> {
  try {
    const response = await fetchWithTimeout(
      OLLAMA_BASE_URL + '/api/tags',
      { method: 'GET', cache: 'no-store' },
      5000,
    );

    if (!response.ok) {
      return {
        phase: 'offline',
        message: 'خدمة Ollama المحلية لا تستجيب بشكل صحيح.',
        model: LOCAL_REASONING_MODEL,
      };
    }

    const payload = await response.json() as {
      models?: Array<{ name?: string; model?: string }>;
    };
    const names = (payload.models ?? [])
      .map((item) => item.name || item.model || '')
      .filter(Boolean);
    const installed = names.find((name) =>
      name === LOCAL_REASONING_MODEL ||
      name.startsWith(LOCAL_REASONING_MODEL + '-'),
    );

    if (!installed) {
      return {
        phase: 'missing',
        message: 'Ollama متصل، لكن نموذج Qwen3.5 4B غير مثبت محليًا.',
        model: LOCAL_REASONING_MODEL,
      };
    }

    selectedModel = installed;
    return {
      phase: 'ready',
      message: 'مساعد Qwen3.5 4B متصل محليًا على جهازك ويستخدم CPU AVX2 لتجنب خطأ CUDA.',
      model: installed,
    };
  } catch {
    return {
      phase: 'offline',
      message: 'لم نتمكن من الاتصال بـ Ollama. شغّل ملف الربط المحلي مرة واحدة ثم أعد فتح الصفحة.',
      model: LOCAL_REASONING_MODEL,
    };
  }
}

const RESPONSE_SCHEMA = {
  type: 'object',
  properties: {
    results: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          task_id: { type: 'string' },
          candidate_id: { type: ['string', 'null'] },
          confidence: {
            type: 'string',
            enum: ['high', 'medium', 'low', 'none'],
          },
        },
        required: ['task_id', 'candidate_id', 'confidence'],
        additionalProperties: false,
      },
    },
  },
  required: ['results'],
  additionalProperties: false,
};

function compactCandidate(candidate: LocalAiCandidate) {
  const short = (value: string, max = 110) => value.length > max
    ? value.slice(0, max - 1) + '…'
    : value;

  return {
    id: candidate.id,
    عبارة_البحث: short(candidate.matchPhrase, 100),
    تصنيف_النشاط: short(candidate.activityClassification, 65),
    نوع_النشاط: short(candidate.activityType, 65),
    تفاصيل_النشاط: short(candidate.activityDetails, 100),
    النوع: short(candidate.type, 55),
    اسم_النوع: short(candidate.typeName, 70),
    درجة_التشابه_الدلالي: Number(candidate.similarity.toFixed(4)),
    درجة_ترتيب_المرشح: candidate.retrievalScore == null
      ? undefined
      : Number(candidate.retrievalScore.toFixed(4)),
  };
}

export async function reasonAboutTaskBatch(
  tasks: LocalAiTask[],
): Promise<LocalAiDecision[]> {
  if (!tasks.length) return [];

  const connection = { phase: 'ready' as const, model: selectedModel };

  const promptData = tasks.map((task) => ({
    task_id: task.id,
    اسم_المهمة: task.text,
    المرشحون: task.candidates.map(compactCandidate),
  }));

  const system = [
    'أنت خبير تصنيف عمليات إنسانية وإغاثية، وتعمل كمراجع قرار وليس ككاتب.',
    'لكل مهمة حلل الفعل التشغيلي الأساسي، والهدف، والخدمة المقدمة، والمستفيد، والسياق قبل اختيار التصنيف.',
    'افهم إعادة الصياغة المصرية والعربية الفصحى والاختصارات والأخطاء الإملائية البسيطة، ولا تتعامل مع اسم الاستمارة أو رقمها كأنه وصف النشاط.',
    'ميّز بدقة بين الدعم النفسي والمساعدات العينية، وبين الإسعاف والرعاية الطبية، وبين التوزيع والنقل والتخزين والتنسيق والتوثيق والتدريب.',
    'ميّز بين تنفيذ الخدمة والتنسيق لها، وبين استقبال المستفيد وتسجيله، وبين تجهيز المساعدة وتوزيعها وتسليمها ونقلها.',
    'قارن كل مرشح مع المهمة كاملة. لا تختر مرشحًا بسبب كلمة مشتركة أو لأن درجته أعلى قليلًا فقط.',
    'لا تجعل اسم المكان أو الفرع يغيّر نوع النشاط إلا إذا كان له دلالة تصنيفية واضحة.',
    'استخدم المرشحين المعروضين فقط. لا تخترع تصنيفًا أو قيمة غير موجودة في المرجع.',
    'درجة التشابه الدلالي ودرجة ترتيب المرشح إشارتان للمساعدة فقط وليستا حكمًا نهائيًا؛ تفاصيل النشاط وغرضه أهم من ترتيب الأرقام.',
    'المرشحون المعروضون منتقون من فئات تشغيلية متنوعة. افحص جميع الخيارات ولا تفترض أن أول خيار هو الصحيح.',
    'إذا تشابه مرشحان، فاختر الأكثر تحديدًا الذي يصف الفعل والغرض الفعليين، لا الوصف الأعم.',
    'إذا كانت المهمة تحتوي على أكثر من نشاط مستقل أو لا يمكن معرفة غرضها من الاسم وحده، اعتبرها ملتبسة ولا تمنح ثقة عالية.',
    'إذا كان هناك مرشح يطابق جوهر المهمة بوضوح فأعد candidate_id الخاص به.',
    'confidence=high فقط عند وجود تطابق قوي في النشاط والغرض. medium عند وجود تطابق مع نقص أو التباس. low عند كون المرشح مجرد أقرب احتمال. none عندما لا يوجد أي مرشح مناسب.',
    'عند عدم وجود تطابق مناسب أعد candidate_id=null و confidence=none. لا تجبر كل مهمة على تصنيف.',
    'أعد نتيجة واحدة فقط لكل task_id، والتزم بمخطط JSON المطلوب دون نص إضافي.',
  ].join('\n');

  const response = await fetchWithTimeout(
    OLLAMA_BASE_URL + '/api/chat',
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: connection.model,
        stream: false,
        think: false,
        keep_alive: '30m',
        format: RESPONSE_SCHEMA,
        messages: [
          { role: 'system', content: system },
          {
            role: 'user',
            content: 'صنّف المهام التالية اعتمادًا على المرشحين المرجعيين فقط:\n' +
              JSON.stringify(promptData),
          },
        ],
        options: {
          temperature: 0,
          top_p: 0.8,
          num_ctx: 8192,
          num_predict: Math.max(256, tasks.length * 30),
        },
      }),
    },
    180000,
  );

  if (!response.ok) {
    const detail = await response.text().catch(() => '');
    throw new Error('Ollama API ' + response.status + ': ' + detail.slice(0, 300));
  }

  const payload = await response.json() as {
    message?: { content?: string };
    error?: string;
  };
  if (payload.error) throw new Error(payload.error);

  const raw = payload.message?.content;
  if (!raw) throw new Error('نموذج Qwen لم يرجع نتيجة.');

  const parsed = JSON.parse(raw) as { results?: LocalAiDecision[] };
  if (!Array.isArray(parsed.results)) {
    throw new Error('نتيجة Qwen لا تحتوي على قائمة النتائج المطلوبة.');
  }

  const validTaskIds = new Set(tasks.map((task) => task.id));
  return parsed.results.filter((decision) =>
    validTaskIds.has(decision.task_id) &&
    ['high', 'medium', 'low', 'none'].includes(decision.confidence),
  );
}
