import { loadTranslation, saveTranslation } from './translation-store.js';
import {
  buildItemsPrompt, buildOverviewPrompt, parseModelJson, normalizeItemResults, normalizeOverview,
} from './translator.js';

const DEFAULT_BATCH_SIZE = 40;
const DEFAULT_CONCURRENCY = 3;
const OVERVIEW_SAMPLE_SIZE = 30;
const IDLE = Object.freeze({ status: 'idle', done: 0, total: 0, error: null });

const chunk = (list, size) => Array.from({ length: Math.ceil(list.length / size) }, (_, i) => list.slice(i * size, (i + 1) * size));

/**
 * 플러그인별 번역 작업을 백그라운드로 실행하고 진행 상태를 관리한다.
 * 묶음 하나가 끝날 때마다 저장하므로 실패해도 다시 시작하면 남은 항목만 번역한다.
 * @param {{ dataDir: string, runner: (prompt: string) => Promise<string>, batchSize?: number, concurrency?: number, onFinish?: (id: string) => void }} options
 */
export function createTranslationManager({
  dataDir, runner, batchSize = DEFAULT_BATCH_SIZE, concurrency = DEFAULT_CONCURRENCY, onFinish = () => {},
}) {
  /** @type {Map<string, {status: string, done: number, total: number, error: string | null, promise: Promise<void>}>} */
  const jobs = new Map();

  const publicStatus = (job) => (job ? { status: job.status, done: job.done, total: job.total, error: job.error } : { ...IDLE });

  /**
   * 저장 직전에 파일을 다시 읽어 합친다. 이전 작업의 늦은 쓰기와 겹쳐도 번역이 사라지지 않는다.
   * @param {string} id @param {string} version @param {{ overview?: string[], items?: object }} patch
   */
  const persist = (id, version, patch) => {
    const latest = loadTranslation(dataDir, id, version);
    saveTranslation(dataDir, id, version, {
      overview: patch.overview?.length ? patch.overview : latest?.overview ?? [],
      items: { ...(latest?.items ?? {}), ...(patch.items ?? {}) },
    });
  };

  /** 개요는 있으면 좋은 정보이므로 실패해도 기능 번역은 계속한다. */
  const translateOverview = async (job, id, version, payload) => {
    try {
      const sample = payload.items.slice(0, OVERVIEW_SAMPLE_SIZE).map((i) => `${i.kind}:${i.name}`);
      const text = await runner(buildOverviewPrompt({ name: payload.name, description: payload.description, counts: payload.counts, sample }));
      if (!job.aborted) persist(id, version, { overview: normalizeOverview(parseModelJson(text)) });
    } catch {
      // 개요 실패는 무시한다(다음 실행 때 다시 시도).
    }
  };

  const run = async (job, id, version, payload) => {
    const existing = loadTranslation(dataDir, id, version);
    const known = existing?.items ?? {};
    const pending = payload.items.filter((item) => !known[item.key]);
    job.done = payload.items.length - pending.length;

    if (!existing?.overview?.length) await translateOverview(job, id, version, payload);

    const queue = chunk(pending, batchSize);
    const worker = async () => {
      while (queue.length > 0 && !job.aborted) {
        const batch = queue.shift();
        const text = await runner(buildItemsPrompt(batch));
        if (job.aborted) return; // 다른 묶음이 실패해 중단된 작업은 더 쓰지 않는다.
        const results = normalizeItemResults(parseModelJson(text), batch.map((i) => i.key));
        job.done += Object.keys(results).length;
        persist(id, version, { items: results });
      }
    };
    try {
      await Promise.all(Array.from({ length: Math.min(concurrency, Math.max(queue.length, 1)) }, worker));
    } catch (err) {
      job.aborted = true;
      throw err;
    }
  };

  return {
    /** @param {string} id */
    getStatus: (id) => publicStatus(jobs.get(id)),

    /**
     * @param {string} id
     * @param {string} version
     * @param {{ name: string, description: string, counts: object, items: {key:string, kind:string, name:string, description:string}[] }} payload
     */
    start(id, version, payload) {
      const current = jobs.get(id);
      if (current?.status === 'running') return publicStatus(current);
      const job = { status: 'running', done: 0, total: payload.items.length, error: null, aborted: false, promise: null };
      jobs.set(id, job);
      job.promise = run(job, id, version, payload)
        .then(() => { job.status = 'done'; })
        .catch((err) => {
          job.status = 'error';
          job.error = err instanceof Error ? err.message : String(err);
        })
        .then(() => onFinish(id))
        .catch(() => {}); // onFinish 의 오류가 작업 상태를 바꾸지 않게 한다.
      return publicStatus(job);
    },

    /** 테스트·종료 처리용: 작업이 끝날 때까지 기다린다. @param {string} id */
    wait: async (id) => { await jobs.get(id)?.promise; },
  };
}
