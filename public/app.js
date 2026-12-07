// 플러그인 관리 앱 프런트엔드. 플러그인 텍스트는 신뢰할 수 없으므로 textContent 로만 렌더링한다.

const state = { plugins: [], selectedId: null, detail: null, tab: 'overview' };
const $ = (id) => document.getElementById(id);

/** 안전한 DOM 생성 헬퍼: 문자열 자식은 텍스트 노드가 된다. */
function el(tag, props = {}, children = []) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(props)) {
    if (value === undefined || value === null || value === false) continue;
    if (key === 'class') node.className = value;
    else if (key === 'text') node.textContent = value;
    else if (key.startsWith('on')) node.addEventListener(key.slice(2), value);
    else node.setAttribute(key, value === true ? '' : value);
  }
  for (const child of [].concat(children)) {
    if (child === null || child === undefined || child === false) continue;
    node.append(child instanceof Node ? child : document.createTextNode(String(child)));
  }
  return node;
}

async function api(path, options = {}) {
  const res = await fetch(path, options);
  const body = await res.json().catch(() => ({ success: false, error: '응답을 해석할 수 없습니다.' }));
  if (!res.ok || !body.success) throw new Error(body.error || `요청 실패 (${res.status})`);
  return body.data;
}

let toastTimer;
function toast(message, isError = false) {
  const box = $('toast');
  box.textContent = message;
  box.className = isError ? 'toast error' : 'toast';
  box.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { box.hidden = true; }, 3500);
}

const formatDate = (iso) => (iso ? new Date(iso).toLocaleString('ko-KR') : '-');
const KIND_LABEL = { agent: '에이전트', skill: '스킬', command: '명령어', mcp: 'MCP' };

// ---------- 사이드바 ----------

function renderSidebar(data) {
  const enabledCount = data.plugins.filter((p) => p.enabled).length;
  $('summary').textContent = `설치 ${data.plugins.length}개 · 켜짐 ${enabledCount}개 · 꺼짐 ${data.plugins.length - enabledCount}개`;

  const warnings = $('warnings');
  warnings.replaceChildren(...data.warnings.map((w) => el('p', { text: w })));
  warnings.hidden = data.warnings.length === 0;

  const list = $('plugin-list');
  list.replaceChildren(...data.plugins.map((p) => el('li', {}, el('button', {
    class: 'plugin-item',
    'aria-current': String(p.id === state.selectedId),
    onclick: () => selectPlugin(p.id),
  }, [
    el('div', { class: 'row' }, [
      el('span', { class: 'name', text: p.name }),
      p.missing ? el('span', { class: 'badge warn', text: '파일 없음' })
        : el('span', { class: `badge ${p.enabled ? 'on' : 'off'}`, text: p.enabled ? '켜짐' : '꺼짐' }),
    ]),
    el('div', { class: 'meta', text: `v${p.version || '?'} · ${p.marketplace} · ${p.scope}` }),
    el('div', { class: 'meta', text: p.role }),
  ]))));
  if (data.plugins.length === 0) list.replaceChildren(el('li', { class: 'muted', text: '설치된 플러그인이 없습니다.' }));

  $('marketplace-list').replaceChildren(...data.marketplaces.map((m) => el('li', {}, [
    el('strong', { text: m.name }), el('div', { class: 'muted', text: m.source }),
  ])));
}

// ---------- 상세 ----------

function toggleSwitch(detail) {
  const input = el('input', {
    type: 'checkbox',
    role: 'switch',
    'aria-label': `${detail.name} 켜기/끄기`,
    checked: detail.enabled,
    disabled: detail.scope !== 'user',
    onchange: (e) => setEnabled(detail.id, e.target.checked, e.target),
  });
  return el('label', { class: 'switch', title: detail.scope !== 'user' ? '이 범위는 터미널에서 변경하세요' : '' }, [
    input, el('span', { class: 'track' }), el('span', { text: detail.enabled ? '켜짐' : '꺼짐' }),
  ]);
}

function stats(detail) {
  const items = [
    ['에이전트', detail.counts.agents], ['스킬', detail.counts.skills], ['명령어', detail.counts.commands],
    ['훅', detail.counts.hooks], ['MCP 서버', detail.counts.mcpServers],
  ];
  return el('div', { class: 'stats' }, items.map(([label, n]) => el('div', { class: 'stat' }, [el('strong', { text: String(n) }), el('span', { text: label })])));
}

function overviewTab(d) {
  const info = [
    ['ID', d.id], ['버전', d.version], ['범위', d.scope], ['제작자', d.author], ['라이선스', d.license],
    ['홈페이지', d.homepage], ['저장소', d.repository], ['설치일', formatDate(d.installedAt)],
    ['업데이트', formatDate(d.lastUpdated)], ['설치 경로', d.installPath],
  ].filter(([, v]) => v);
  return [
    el('div', { class: 'card' }, [
      el('h3', { text: '이 플러그인의 장점' }),
      el('ul', { class: 'benefits' }, d.benefits.map((b) => el('li', { text: b }))),
    ]),
    el('div', { class: 'card' }, [
      el('h3', { text: '기본 정보' }),
      el('dl', { class: 'info-grid' }, info.flatMap(([k, v]) => [el('dt', { text: k }), el('dd', { text: v })])),
      d.keywords.length ? el('div', { class: 'chips spaced' }, d.keywords.map((k) => el('span', { class: 'chip', text: k }))) : null,
    ]),
  ];
}

function componentList(title, items, render) {
  if (items.length === 0) return null;
  return el('div', { class: 'component-group' }, [
    el('h3', { text: `${title} (${items.length})` }),
    el('div', {}, items.map(render)),
  ]);
}

const componentRow = (name, text, prefix = '') => el('div', { class: 'component', 'data-search': `${name} ${text}`.toLowerCase() }, [
  el('div', { class: 'title', text: prefix + name }),
  text ? el('div', { class: 'text', text }) : null,
]);

function featuresTab(d) {
  const groups = el('div', {}, [
    componentList('에이전트 — 일을 맡길 수 있는 전문가', d.agents, (a) => componentRow(a.name, [a.description, a.model && `모델: ${a.model}`].filter(Boolean).join(' · '))),
    componentList('명령어 — /이름 으로 실행', d.commands, (c) => componentRow(c.name, c.description, '/')),
    componentList('스킬 — 상황에 맞춰 자동으로 쓰이는 지식', d.skills, (s) => componentRow(s.name, s.description)),
    componentList('훅 — 자동 실행되는 검사/안전장치', d.hooks, (h) => componentRow(`${h.event} · ${h.matcher}`, `훅 ${h.count}개`)),
    componentList('MCP 서버 — 외부 도구 연결', d.mcpServers, (m) => componentRow(m.name, m.command)),
  ]);
  if (!groups.childElementCount) return [el('div', { class: 'empty', text: '찾은 구성요소가 없습니다.' })];
  const filter = el('input', {
    class: 'filter', type: 'search', placeholder: '이 플러그인의 기능 필터…', 'aria-label': '기능 필터',
    oninput: (e) => {
      const q = e.target.value.trim().toLowerCase();
      groups.querySelectorAll('.component').forEach((row) => { row.hidden = q !== '' && !row.dataset.search.includes(q); });
    },
  });
  return [el('div', { class: 'card' }, [filter, groups])];
}

function toggleTab(d) {
  return [el('div', { class: 'card' }, [
    el('h3', { text: '켜고 끄는 방법' }),
    el('ol', { class: 'steps' }, d.howToToggle.map((step) => el('li', { text: step }))),
  ])];
}

function optionsTab(d) {
  if (d.configOptions.length === 0) return [el('div', { class: 'empty', text: '사용자 옵션이 없는 플러그인입니다.' })];
  return [el('div', { class: 'card' }, [
    el('h3', { text: '사용자 옵션' }),
    el('p', { class: 'muted', text: '보안을 위해 옵션 값은 표시하지 않고 설정 여부만 보여 줍니다. 값 변경은 Claude Code의 /plugin 메뉴에서 하세요.' }),
    ...d.configOptions.map((o) => componentRow(o.key, `${o.title} — ${o.description} (${o.type || '타입 미지정'}) · ${o.configured ? '사용자 설정됨' : '기본값 사용'}`)),
  ])];
}

const TABS = [
  ['overview', '개요·장점', overviewTab],
  ['features', '기능', featuresTab],
  ['toggle', '켜고 끄기', toggleTab],
  ['options', '옵션', optionsTab],
];

function renderDetail() {
  const d = state.detail;
  if (!d) return;
  const header = el('div', { class: 'card' }, [
    el('div', { class: 'detail-head' }, [
      el('div', {}, [
        el('h2', { text: d.name }),
        el('p', { class: 'desc', text: d.description || '설명이 없습니다.' }),
      ]),
      toggleSwitch(d),
    ]),
    d.missing ? el('p', { class: 'badge warn', text: '설치 폴더를 찾을 수 없습니다. 재설치가 필요할 수 있습니다.' }) : null,
    stats(d),
  ]);
  const tabs = el('div', { class: 'tabs', role: 'tablist' }, TABS.map(([key, label]) => el('button', {
    class: 'tab', role: 'tab', 'aria-selected': String(state.tab === key),
    onclick: () => { state.tab = key; renderDetail(); },
  }, label)));
  const [, , render] = TABS.find(([key]) => key === state.tab) ?? TABS[0];
  $('content').replaceChildren(header, tabs, ...render(d));
}

// ---------- 동작 ----------

async function loadList() {
  const data = await api('/api/plugins');
  state.plugins = data.plugins;
  renderSidebar(data);
  return data;
}

async function selectPlugin(id) {
  state.selectedId = id;
  $('global-search').value = '';
  try {
    const detail = await api(`/api/plugins/${encodeURIComponent(id)}`);
    if (state.selectedId !== id) return; // 더 늦게 도착한 이전 선택의 응답은 버린다.
    state.detail = detail;
    renderDetail();
    renderSidebarSelection();
  } catch (err) {
    toast(err.message, true);
  }
}

function renderSidebarSelection() {
  document.querySelectorAll('.plugin-item').forEach((btn, i) => {
    btn.setAttribute('aria-current', String(state.plugins[i]?.id === state.selectedId));
  });
}

async function setEnabled(id, enabled, input) {
  input.disabled = true;
  try {
    await api(`/api/plugins/${encodeURIComponent(id)}/toggle`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ enabled }),
    });
  } catch (err) {
    input.checked = !enabled;
    input.disabled = false;
    toast(err.message, true);
    return;
  }
  toast(`${id} 을(를) ${enabled ? '켰습니다' : '껐습니다'}. Claude Code 를 다시 시작하면 반영됩니다.`);
  try {
    await loadList();
    await selectPlugin(id);
  } catch {
    toast('저장은 완료됐지만 화면 새로고침에 실패했습니다. 페이지를 새로고침하세요.', true);
  }
}

let searchTimer;
let searchSeq = 0;
function onGlobalSearch(e) {
  clearTimeout(searchTimer);
  const q = e.target.value.trim();
  const seq = ++searchSeq;
  searchTimer = setTimeout(async () => {
    if (!q) return state.detail ? renderDetail() : undefined;
    try {
      const results = await api(`/api/search?q=${encodeURIComponent(q)}`);
      if (seq !== searchSeq) return; // 더 최근 검색이 있으면 이전 결과는 버린다.
      $('content').replaceChildren(el('div', { class: 'card' }, [
        el('h3', { text: `"${q}" 검색 결과 ${results.length}건` }),
        results.length === 0 ? el('p', { class: 'muted', text: '일치하는 기능이 없습니다.' }) : null,
        ...results.map((r) => el('div', { class: 'component' }, [
          el('div', { class: 'title', text: `[${KIND_LABEL[r.kind] ?? r.kind}] ${r.kind === 'command' ? '/' : ''}${r.name}` }),
          el('div', { class: 'text', text: `${r.pluginId} — ${r.description}` }),
        ])),
      ]));
    } catch (err) {
      toast(err.message, true);
    }
  }, 200);
}

async function init() {
  $('global-search').addEventListener('input', onGlobalSearch);
  try {
    const data = await loadList();
    if (data.plugins.length > 0) await selectPlugin(data.plugins[0].id);
  } catch (err) {
    $('summary').textContent = '플러그인 정보를 불러오지 못했습니다.';
    toast(err.message, true);
  }
}

init();
