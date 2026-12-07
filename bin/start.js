#!/usr/bin/env node
import { spawn } from 'node:child_process';
import { createAppServer, DEFAULT_DATA_DIR } from '../src/server.js';
import { resolveConfigDir, HOST, DEFAULT_PORT } from '../src/config.js';
import { writeSnapshotFile } from '../src/snapshot.js';

const MAX_PORT = 65535;
const requestedPort = Number.parseInt(process.env.PORT ?? '', 10);
const port = requestedPort >= 1 && requestedPort <= MAX_PORT ? requestedPort : DEFAULT_PORT;
if (process.env.PORT && port !== requestedPort) {
  process.stderr.write(`PORT 값(${process.env.PORT})이 올바르지 않아 기본 포트 ${DEFAULT_PORT} 를 사용합니다.\n`);
}
const configDir = resolveConfigDir();
const url = `http://${HOST}:${port}`;
const shouldOpen = process.argv.includes('--open');

const openBrowser = (target) => {
  const [cmd, args] = process.platform === 'win32'
    ? ['cmd', ['/c', 'start', '', target]]
    : [process.platform === 'darwin' ? 'open' : 'xdg-open', [target]];
  spawn(cmd, args, { stdio: 'ignore', detached: true }).on('error', () => {}).unref();
};

/** 폴더의 "플러그인 관리.html" 을 최신 상태로 다시 만든다(실패해도 서버는 계속). */
const refreshSnapshot = () => {
  try {
    writeSnapshotFile({ configDir, dataDir: DEFAULT_DATA_DIR });
  } catch (err) {
    process.stderr.write(`플러그인 관리.html 갱신 실패: ${err.message}\n`);
  }
};

const server = createAppServer({ configDir, onChange: refreshSnapshot });
server.on('error', (err) => {
  if (err.code === 'EADDRINUSE' && shouldOpen) {
    // 이미 앱이 켜져 있으면 브라우저만 연다.
    process.stdout.write(`앱이 이미 실행 중입니다. 브라우저에서 엽니다: ${url}\n`);
    openBrowser(url);
    process.exit(0);
  }
  process.stderr.write(err.code === 'EADDRINUSE'
    ? `포트 ${port} 가 이미 사용 중입니다. PORT 환경변수로 다른 포트를 지정하세요.\n`
    : `서버를 시작하지 못했습니다: ${err.message}\n`);
  process.exit(1);
});
server.listen(port, HOST, () => {
  refreshSnapshot();
  process.stdout.write(`플러그인 관리 앱 실행 중: ${url}\nClaude 설정 폴더: ${configDir}\n이 창을 닫으면 앱이 종료됩니다.\n`);
  if (shouldOpen) openBrowser(url);
});
