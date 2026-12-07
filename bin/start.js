#!/usr/bin/env node
import { spawn } from 'node:child_process';
import { createAppServer } from '../src/server.js';
import { resolveConfigDir, HOST, DEFAULT_PORT } from '../src/config.js';

const MAX_PORT = 65535;
const requestedPort = Number.parseInt(process.env.PORT ?? '', 10);
const port = requestedPort >= 1 && requestedPort <= MAX_PORT ? requestedPort : DEFAULT_PORT;
if (process.env.PORT && port !== requestedPort) {
  process.stderr.write(`PORT 값(${process.env.PORT})이 올바르지 않아 기본 포트 ${DEFAULT_PORT} 를 사용합니다.\n`);
}
const configDir = resolveConfigDir();
const url = `http://${HOST}:${port}`;

const openBrowser = (target) => {
  const [cmd, args] = process.platform === 'win32'
    ? ['cmd', ['/c', 'start', '', target]]
    : [process.platform === 'darwin' ? 'open' : 'xdg-open', [target]];
  spawn(cmd, args, { stdio: 'ignore', detached: true }).on('error', () => {}).unref();
};

const server = createAppServer({ configDir });
server.on('error', (err) => {
  process.stderr.write(err.code === 'EADDRINUSE'
    ? `포트 ${port} 가 이미 사용 중입니다. PORT 환경변수로 다른 포트를 지정하세요.\n`
    : `서버를 시작하지 못했습니다: ${err.message}\n`);
  process.exit(1);
});
server.listen(port, HOST, () => {
  process.stdout.write(`플러그인 관리 앱 실행 중: ${url}\nClaude 설정 폴더: ${configDir}\n종료하려면 Ctrl+C\n`);
  if (process.argv.includes('--open')) openBrowser(url);
});
