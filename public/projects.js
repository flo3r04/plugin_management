// 폴더별 플러그인 켜기/끄기 화면. 폴더를 지정해 연 Claude Code 세션에만 적용된다.

const STATE_BUTTONS = [
  ['inherit', '기본값 따름'],
  ['on', '켜기'],
  ['off', '끄기'],
];

const onOff = (value) => (value === null ? '설정 없음' : value ? '켜짐' : '꺼짐');
const localState = (local) => (local === null ? 'inherit' : local ? 'on' : 'off');

/** 기본값 따름일 때 어디 값을 따르는지 설명 */
const inheritSource = (p) => {
  if (p.project !== null) return `팀 공유 설정(.claude/settings.json) ${onOff(p.project)}`;
  if (p.user !== null) return `사용자 전체 설정 ${onOff(p.user)}`;
  return '설정 없음 → 꺼짐';
};

let viewSeq = 0;

/**
 * 사이드바의 폴더 목록 항목들을 만든다.
 * @param {{ path: string, name: string, temporary: boolean, hasLocalSettings: boolean }[]} folders
 * @param {{ el: Function, selectedPath: string | null, onSelect: (path: string) => void }} deps
 */
export function folderListItems(folders, { el, selectedPath, onSelect }) {
  if (folders.length === 0) {
    return [el('li', { class: 'muted', text: '아직 폴더를 지정해 연 세션이 없습니다.' })];
  }
  return folders.map((f) => el('li', {}, el('button', {
    class: 'plugin-item folder-item',
    'aria-current': String(f.path === selectedPath),
    title: f.path,
    onclick: () => onSelect(f.path),
  }, [
    el('div', { class: 'row' }, [
      el('span', { class: 'name', text: f.name }),
      f.temporary ? el('span', { class: 'badge off', text: '임시' }) : null,
      f.hasLocalSettings ? el('span', { class: 'badge on', text: '개별 설정' }) : null,
    ]),
    el('div', { class: 'meta', text: f.path }),
  ])));
}

async function changeState(folder, plugin, state, group, deps) {
  const seq = viewSeq; // 저장 중에 다른 화면으로 옮기면 이 폴더 화면을 다시 그리지 않는다.
  group.querySelectorAll('button').forEach((b) => { b.disabled = true; });
  try {
    const result = await deps.api('/api/projects/plugins', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ path: folder.path, id: plugin.id, state }),
    });
    await deps.onSaved?.();
    deps.toast(`${folder.name} 폴더에서 ${plugin.name}: ${result.effective ? '켜짐' : '꺼짐'}. 이 폴더에서 Claude Code 를 새로 시작하면 반영됩니다.`);
  } catch (err) {
    deps.toast(err.message, true);
  }
  if (seq === viewSeq) await deps.refresh();
}

/** 기본값 따름 / 켜기 / 끄기 3단 선택 */
function stateControl(folder, plugin, deps) {
  const { el } = deps;
  const current = localState(plugin.local);
  const group = el('div', { class: 'segmented', role: 'group', 'aria-label': `${plugin.name} 이 폴더에서 켜기/끄기` });
  group.append(...STATE_BUTTONS.map(([state, label]) => el('button', {
    type: 'button',
    class: 'segment',
    'aria-pressed': String(state === current),
    disabled: deps.readOnly,
    title: deps.readOnly ? deps.readOnlyMessage : undefined,
    onclick: () => (state === current ? undefined : changeState(folder, plugin, state, group, deps)),
  }, label)));
  return group;
}

function pluginRow(folder, p, deps) {
  const { el } = deps;
  return el('div', { class: 'component folder-plugin' }, [
    el('div', { class: 'row-title' }, [
      el('span', { class: 'title', text: p.name }),
      p.installed ? null : el('span', { class: 'badge warn', text: '미설치' }),
      el('span', { class: `badge ${p.effective ? 'on' : 'off'}`, text: `이 폴더에서 ${p.effective ? '켜짐' : '꺼짐'}` }),
    ]),
    el('div', { class: 'text', text: `${p.id} · 기본값: ${inheritSource(p)}` }),
    stateControl(folder, p, deps),
  ]);
}

function folderHeader(folder, el) {
  const onCount = folder.plugins.filter((p) => p.effective).length;
  return el('div', { class: 'card' }, [
    el('h2', { text: folder.name }),
    el('p', { class: 'muted', text: folder.path }),
    folder.temporary ? el('p', { class: 'badge warn', text: 'Claude 앱이 만든 임시 작업 폴더입니다. 나중에 사라질 수 있습니다.' }) : null,
    el('p', { class: 'desc', text: `이 폴더에서 켜지는 플러그인 ${onCount}개 / 전체 ${folder.plugins.length}개` }),
    el('ul', { class: 'steps' }, [
      el('li', { text: '여기서 바꾼 값은 이 폴더를 지정해 연 Claude Code 세션에만 적용됩니다.' }),
      el('li', { text: '폴더 없이 연 세션은 그대로 사용자 전체 설정(플러그인 화면의 켜짐/꺼짐 스위치)을 따릅니다.' }),
      el('li', { text: '저장 위치: 이 폴더의 .claude/settings.local.json (이 PC 전용, 바꾸기 전 자동 백업)' }),
      el('li', { text: '우선순위: 이 폴더 개별 설정 > 팀 공유 설정(.claude/settings.json) > 사용자 전체 설정' }),
      el('li', { text: '변경 사항은 이 폴더에서 Claude Code 를 새로 시작하면 반영됩니다.' }),
    ]),
  ]);
}

/**
 * 폴더 하나의 플러그인 설정 화면을 그린다.
 * @param {string} path
 * @param {{ el: Function, api: Function, toast: Function, readOnly: boolean, readOnlyMessage: string, render: (nodes: Node[]) => void, onSaved?: () => Promise<void> }} deps
 */
export async function showFolder(path, deps) {
  const { el } = deps;
  const seq = ++viewSeq;
  let folder;
  try {
    folder = await deps.api(`/api/projects/plugins?path=${encodeURIComponent(path)}`);
  } catch (err) {
    if (seq !== viewSeq) return;
    // 이전 화면이 남아 있으면 사이드바 선택과 내용이 어긋나므로 오류 화면으로 바꾼다.
    deps.render([el('div', { class: 'card' }, [
      el('h3', { text: '폴더 설정을 불러오지 못했습니다' }),
      el('p', { class: 'error-text', text: err.message }),
    ])]);
    return;
  }
  if (seq !== viewSeq) return; // 그사이 다른 화면을 골랐으면 이 응답은 버린다.
  const rowDeps = { ...deps, refresh: () => showFolder(path, deps) };
  deps.render([
    folderHeader(folder, el),
    folder.warnings.length ? el('div', { class: 'warnings' }, folder.warnings.map((w) => el('p', { text: w }))) : null,
    el('div', { class: 'card' }, [
      el('h3', { text: '플러그인별 설정' }),
      deps.readOnly ? el('p', { class: 'hint', text: deps.readOnlyMessage }) : null,
      ...folder.plugins.map((p) => pluginRow(folder, p, rowDeps)),
    ]),
  ].filter(Boolean));
}

/** 다른 화면으로 넘어가면 늦게 도착한 폴더 응답이 화면을 덮지 않게 한다. */
export function cancelFolderView() {
  viewSeq += 1;
}
