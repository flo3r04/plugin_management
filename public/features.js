// "기능" 탭: 한국어 요약·카테고리 필터·번역 진행 상황을 그린다.
// 플러그인 텍스트는 신뢰할 수 없으므로 el() 의 textContent 경로로만 렌더링한다.

const POLL_INTERVAL_MS = 1500;
const ALL = '전체';

const view = { category: ALL, query: '' };
let pollTimer = null;
let pollingId = null;

const GROUPS = [
  ['agents', '에이전트', '일을 맡길 수 있는 전문가 (서브에이전트)'],
  ['commands', '명령어', '채팅창에 /이름 으로 바로 실행'],
  ['skills', '스킬', '상황에 맞춰 Claude가 자동으로 꺼내 쓰는 작업 지식'],
  ['mcpServers', 'MCP 서버', '외부 도구·서비스 연결'],
];

const progressText = (job) => `번역 중… ${job.done} / ${job.total}개 완료 — 창을 닫아도 백그라운드에서 계속 진행됩니다.`;
const widthClass = (job) => `progress-bar w${Math.round((job.total ? job.done / job.total : 0) * 20) * 5}`;

/**
 * @param {object} d 플러그인 상세 (GET /api/plugins/:id)
 * @param {{ el: Function, api: Function, toast: Function, readOnly?: boolean, refresh: () => Promise<void> }} deps
 * @returns {Node[]}
 */
export function featuresTab(d, deps) {
  const items = GROUPS.flatMap(([field]) => d[field]);
  if (items.length === 0 && d.hooks.length === 0) return [deps.el('div', { class: 'empty', text: '찾은 구성요소가 없습니다.' })];
  return [summaryCard(d, deps), listCard(d, deps)];
}

// ---------- 쉽게 요약 + 번역 ----------

function summaryCard(d, deps) {
  const { el } = deps;
  const tr = d.translation;
  const total = GROUPS.reduce((n, [field]) => n + d[field].length, 0);
  const translated = GROUPS.reduce((n, [field]) => n + d[field].filter((i) => i.summaryKo).length, 0);
  const remaining = total - translated;
  const { job } = tr;

  const body = [el('h3', { text: '쉽게 요약' })];
  if (tr.overview.length > 0) {
    body.push(el('ul', { class: 'benefits' }, tr.overview.map((line) => el('li', { text: line }))));
  } else {
    body.push(el('p', { class: 'muted', text: '아직 한국어 요약이 없습니다. 아래 버튼을 누르면 Claude가 모든 기능 설명을 쉬운 한국어로 번역·요약합니다. 그전에도 아래 카테고리(한국어)로 기능을 나눠 볼 수 있습니다.' }));
  }

  if (job.status === 'running') {
    body.push(el('div', { class: 'progress' }, el('div', { class: widthClass(job) })));
    body.push(el('p', { class: 'muted progress-text', text: progressText(job) }));
    schedulePoll(d.id, deps);
  } else if (deps.readOnly && (remaining > 0 || tr.overview.length === 0)) {
    body.push(el('p', { class: 'hint', text: `번역되지 않은 기능이 ${remaining}개 있습니다. 번역은 "플러그인 관리 앱 실행.cmd" 로 앱을 실행한 뒤 이 탭에서 할 수 있습니다.` }));
  } else if (remaining > 0 || tr.overview.length === 0) {
    if (job.status === 'error') body.push(el('p', { class: 'error-text', text: `번역이 중단되었습니다: ${job.error}` }));
    const label = translated > 0 ? `남은 ${remaining}개 이어서 번역하기` : `한국어로 번역·요약하기 (${total}개)`;
    body.push(el('button', { class: 'primary', type: 'button', onclick: (e) => startTranslate(d.id, e.currentTarget, deps) }, label));
    body.push(el('p', { class: 'hint', text: '이 PC의 Claude Code(claude CLI)로 번역하며 사용량이 조금 차감됩니다. 결과는 저장되어 다음부터는 바로 보입니다.' }));
  } else if (tr.generatedAt) {
    body.push(el('p', { class: 'hint', text: `모든 기능이 한국어로 요약되었습니다 · ${new Date(tr.generatedAt).toLocaleString('ko-KR')}` }));
  }
  return el('div', { class: 'card' }, body);
}

async function startTranslate(id, button, deps) {
  button.disabled = true;
  try {
    await deps.api(`/api/plugins/${encodeURIComponent(id)}/translate`, {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}',
    });
    deps.toast('번역을 시작했습니다. 진행 상황이 여기에 표시됩니다.');
    await deps.refresh();
  } catch (err) {
    button.disabled = false;
    deps.toast(err.message, true);
  }
}

function schedulePoll(id, deps) {
  clearTimeout(pollTimer);
  pollingId = id;
  pollTimer = setTimeout(async () => {
    try {
      const job = await deps.api(`/api/plugins/${encodeURIComponent(id)}/translate`);
      if (pollingId !== id) return; // 그사이 다른 플러그인·탭으로 이동했다.
      if (job.status === 'running') {
        const text = document.querySelector('.progress-text');
        const bar = document.querySelector('.progress-bar');
        if (text) text.textContent = progressText(job);
        if (bar) bar.className = widthClass(job);
        schedulePoll(id, deps);
        return;
      }
      if (job.status === 'done') deps.toast('번역·요약이 끝났습니다.');
      if (job.status === 'error') deps.toast(`번역 오류: ${job.error}`, true);
      await deps.refresh();
    } catch (err) {
      deps.toast(err.message, true);
    }
  }, POLL_INTERVAL_MS);
}

/** 다른 플러그인으로 이동하면 폴링을 멈춘다. */
export const stopFeaturePolling = () => {
  clearTimeout(pollTimer);
  pollingId = null;
};

// ---------- 카테고리 필터 + 목록 ----------

function listCard(d, deps) {
  const { el } = deps;
  const all = GROUPS.flatMap(([field]) => d[field]);
  const counts = all.reduce((acc, item) => ({ ...acc, [item.category]: (acc[item.category] ?? 0) + 1 }), {});
  const categories = Object.entries(counts).sort((a, b) => b[1] - a[1]);
  if (view.category !== ALL && !counts[view.category]) view.category = ALL;

  const list = el('div', {});
  const apply = () => {
    list.querySelectorAll('.component').forEach((row) => {
      const okCategory = view.category === ALL || row.dataset.category === view.category;
      const okQuery = !view.query || row.dataset.search.includes(view.query);
      row.hidden = !(okCategory && okQuery);
    });
    list.querySelectorAll('.component-group').forEach((g) => {
      g.hidden = ![...g.querySelectorAll('.component')].some((row) => !row.hidden);
    });
  };

  const chips = el('div', { class: 'chips filter-chips', role: 'group', 'aria-label': '카테고리 필터' },
    [[ALL, all.length], ...categories].map(([name, n]) => el('button', {
      type: 'button', class: 'chip chip-button', 'aria-pressed': String(view.category === name),
      onclick: (e) => {
        view.category = name;
        chips.querySelectorAll('button').forEach((b) => b.setAttribute('aria-pressed', String(b === e.currentTarget)));
        apply();
      },
    }, `${name} ${n}`)));

  const filter = el('input', {
    class: 'filter', type: 'search', placeholder: '이 플러그인의 기능 검색 (한국어·영어 모두 가능)', 'aria-label': '기능 검색',
    value: view.query,
    oninput: (e) => { view.query = e.target.value.trim().toLowerCase(); apply(); },
  });

  list.append(...GROUPS.map(([field, label, hint]) => group(el, `${label} — ${hint}`, d[field], (item) => itemRow(el, item, field))).filter(Boolean));
  const hooks = group(el, '훅 — 정해진 순간에 자동으로 실행되는 검사·안전장치', d.hooks, (h) => hookRow(el, h));
  if (hooks) list.append(hooks);
  apply();
  return el('div', { class: 'card' }, [filter, chips, list]);
}

function group(el, title, items, render) {
  if (items.length === 0) return null;
  return el('div', { class: 'component-group' }, [el('h3', { text: `${title} (${items.length})` }), ...items.map(render)]);
}

function itemRow(el, item, field) {
  const original = item.description ?? item.command ?? '';
  const name = field === 'commands' ? `/${item.name}` : item.name;
  const meta = field === 'agents' && item.model ? ` · 모델 ${item.model}` : '';
  return el('div', {
    class: 'component',
    'data-category': item.category,
    'data-search': `${item.name} ${original} ${item.summaryKo ?? ''} ${item.category}`.toLowerCase(),
  }, [
    el('div', { class: 'row-title' }, [el('span', { class: 'title', text: name }), el('span', { class: 'chip small', text: item.category + meta })]),
    item.summaryKo ? el('div', { class: 'summary-ko', text: item.summaryKo }) : null,
    item.summaryKo && original
      ? el('details', { class: 'original' }, [el('summary', { text: '원문 보기' }), el('div', { class: 'text', text: original })])
      : el('div', { class: 'text', text: original || '설명이 없습니다.' }),
  ]);
}

function hookRow(el, h) {
  return el('div', { class: 'component', 'data-category': '자동화', 'data-search': `${h.event} ${h.eventKo} ${h.matcher}`.toLowerCase() }, [
    el('div', { class: 'summary-ko', text: h.eventKo }),
    el('div', { class: 'text', text: `이벤트 ${h.event} · 대상 ${h.matcher === '*' ? '전체' : h.matcher} · 훅 ${h.count}개` }),
  ]);
}
