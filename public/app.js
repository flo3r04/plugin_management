// 플러그인 관리 앱 프런트엔드. 플러그인 텍스트는 신뢰할 수 없으므로 textContent 로만 렌더링한다.
import { featuresTab, stopFeaturePolling } from './features.js';
import { readSnapshot, createStaticApi, STATIC_MODE_MESSAGE } from './static-api.js';
import { folderListItems, showFolder, cancelFolderView } from './projects.js';

/** "플러그인 관리.html" 로 열었으면 파일 안의 스냅샷을 쓰고, 아니면 로컬 서버 API 를 쓴다. */
const SNAPSHOT = readSnapshot();
const READ_ONLY = SNAPSHOT !== null;

const state = { plugins: [], selectedId: null, detail: null, tab: 'overview', folders: [], selectedFolder: null };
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

const staticApi = READ_ONLY ? createStaticApi(SNAPSHOT) : null;

async function api(path, options = {}) {
  if (staticApi) return staticApi(path, options);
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
    'data-id': p.id,
    'aria-current': String(p.id === state.selectedId),
    onclick: () => selectPlugin(p.id),
  }, [
    el('div', { class: 'row' }, [
      el('span', { class: 'name', text: p.name }),
      p.missing ? el('span', { class: 'badge warn', text: '파일 없음' })
        : el('span', { class: `badge ${p.enabled ? 'on' : 'off'}`, text: p.enabled ? '켜짐' : '꺼짐' }),
    ]),
    el('div', { class: 'meta', text: `v${p.version || '?'} · ${p.marketplace} · ${scopeLabel(p.scope)}` }),
    el('div', { class: 'meta', text: p.role }),
  ]))));
  if (data.plugins.length === 0) list.replaceChildren(el('li', { class: 'muted', text: '설치된 플러그인이 없습니다.' }));

  $('marketplace-list').replaceChildren(...data.marketplaces.map((m) => el('li', {}, [
    el('strong', { text: m.name }), el('div', { class: 'muted', text: m.source }),
  ])));
}

// ---------- 상세 ----------

/** 설치 범위를 한국어로 */
const SCOPE_LABELS = { user: '사용자 전체', project: '프로젝트', local: '로컬', synced: 'claude.ai 계정 동기화', standalone: '~/.claude/skills' };
const scopeLabel = (scope) => SCOPE_LABELS[scope] ?? scope;

function toggleSwitch(detail) {
  const input = el('input', {
    type: 'checkbox',
    role: 'switch',
    'aria-label': `${detail.name} 켜기/끄기`,
    checked: detail.enabled,
    disabled: READ_ONLY || detail.scope !== 'user',
    onchange: (e) => setEnabled(detail.id, e.target.checked, e.target),
  });
  const reason = READ_ONLY ? STATIC_MODE_MESSAGE : detail.scope === 'standalone' ? '개별 설치 스킬은 스위치 없이 항상 사용됩니다'
    : detail.scope === 'synced' ? '계정 동기화 플러그인은 /plugin 메뉴나 Claude 앱 설정에서 바꾸세요'
    : detail.scope !== 'user' ? '이 범위는 터미널에서 변경하세요' : '';
  return el('label', { class: 'switch', title: reason }, [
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
    ['ID', d.id], ['버전', d.version], ['범위', scopeLabel(d.scope)], ['제작자', d.author], ['라이선스', d.license],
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

const componentRow = (name, text, prefix = '') => el('div', { class: 'component', 'data-search': `${name} ${text}`.toLowerCase() }, [
  el('div', { class: 'title', text: prefix + name }),
  text ? el('div', { class: 'text', text }) : null,
]);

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
  ['features', '기능 (한국어 요약)', (d) => featuresTab(d, { el, api, toast, readOnly: READ_ONLY, refresh: () => selectPlugin(d.id) })],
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
    onclick: () => { stopFeaturePolling(); state.tab = key; renderDetail(); },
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

/** 화면을 바꿀 때 대기 중인 검색 결과가 새 화면을 덮지 않게 한다. */
function cancelPendingSearch() {
  clearTimeout(searchTimer);
  searchSeq += 1;
}

async function selectPlugin(id) {
  stopFeaturePolling();
  cancelPendingSearch();
  cancelFolderView();
  state.selectedId = id;
  if (state.selectedFolder !== null) {
    state.selectedFolder = null;
    renderFolders();
  }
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
  document.querySelectorAll('#plugin-list .plugin-item').forEach((btn) => {
    btn.setAttribute('aria-current', String(btn.dataset.id === state.selectedId));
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

// ---------- 폴더별 켜기/끄기 ----------

function renderFolders() {
  $('folder-list').replaceChildren(...folderListItems(state.folders, { el, selectedPath: state.selectedFolder, onSelect: selectFolder }));
}

async function loadFolders() {
  try {
    const data = await api('/api/projects');
    state.folders = data.folders;
    renderFolders();
    data.warnings.forEach((w) => toast(w, true));
  } catch (err) {
    $('folder-list').replaceChildren(el('li', { class: 'muted', text: `폴더 목록을 불러오지 못했습니다: ${err.message}` }));
  }
}

async function selectFolder(path) {
  stopFeaturePolling();
  cancelPendingSearch();
  state.selectedId = null;
  state.detail = null;
  state.selectedFolder = path;
  $('global-search').value = '';
  renderSidebarSelection();
  renderFolders();
  await showFolder(path, {
    el,
    api,
    toast,
    readOnly: READ_ONLY,
    readOnlyMessage: STATIC_MODE_MESSAGE,
    render: (nodes) => $('content').replaceChildren(...nodes),
    onSaved: loadFolders,
  });
}

let searchTimer;
let searchSeq = 0;
function onGlobalSearch(e) {
  clearTimeout(searchTimer);
  const q = e.target.value.trim();
  const seq = ++searchSeq;
  searchTimer = setTimeout(async () => {
    if (!q) {
      if (state.selectedFolder !== null) return selectFolder(state.selectedFolder);
      return state.detail ? renderDetail() : undefined;
    }
    cancelFolderView();
    try {
      const results = await api(`/api/search?q=${encodeURIComponent(q)}`);
      if (seq !== searchSeq) return; // 더 최근 검색이 있으면 이전 결과는 버린다.
      $('content').replaceChildren(el('div', { class: 'card' }, [
        el('h3', { text: `"${q}" 검색 결과 ${results.length}건` }),
        results.length === 0 ? el('p', { class: 'muted', text: '일치하는 기능이 없습니다.' }) : null,
        ...results.map((r) => el('div', { class: 'component' }, [
          el('div', { class: 'row-title' }, [
            el('span', { class: 'title', text: `[${KIND_LABEL[r.kind] ?? r.kind}] ${r.kind === 'command' ? '/' : ''}${r.name}` }),
            el('span', { class: 'chip small', text: r.category }),
          ]),
          r.summaryKo ? el('div', { class: 'summary-ko', text: r.summaryKo }) : null,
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
  loadFolders();
  try {
    const data = await loadList();
    if (data.plugins.length > 0) await selectPlugin(data.plugins[0].id);
  } catch (err) {
    $('summary').textContent = '플러그인 정보를 불러오지 못했습니다.';
    toast(err.message, true);
  }
}

init();
