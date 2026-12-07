#!/usr/bin/env node
// 서버 없이 더블클릭으로 여는 "플러그인 관리.html" 을 만든다.
import { resolveConfigDir } from '../src/config.js';
import { DEFAULT_DATA_DIR } from '../src/server.js';
import { writeSnapshotFile } from '../src/snapshot.js';

try {
  const outPath = writeSnapshotFile({ configDir: resolveConfigDir(), dataDir: DEFAULT_DATA_DIR });
  process.stdout.write(`만들었습니다: ${outPath}\n`);
} catch (err) {
  process.stderr.write(`HTML 파일을 만들지 못했습니다: ${err instanceof Error ? err.message : String(err)}\n`);
  process.exit(1);
}
