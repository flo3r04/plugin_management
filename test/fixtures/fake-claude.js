// 테스트용 가짜 claude CLI: stdin 을 읽어 claude -p --output-format json 과 같은 모양으로 답한다.
let input = '';
process.stdin.setEncoding('utf8');
process.stdin.on('data', (chunk) => { input += chunk; });
process.stdin.on('end', () => {
  if (input.includes('CRASH')) {
    process.stderr.write('fake crash');
    process.exit(2);
  }
  if (input.includes('HANG')) {
    setTimeout(() => {}, 60_000);
    return;
  }
  if (input.includes('FAIL')) {
    process.stdout.write(JSON.stringify({ is_error: true, result: 'boom' }));
    return;
  }
  process.stdout.write(JSON.stringify({ is_error: false, result: JSON.stringify({ length: input.length }) }));
});
