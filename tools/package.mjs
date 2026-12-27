import { readFileSync, cpSync, mkdtempSync, rmSync, existsSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';
process.chdir(fileURLToPath(new URL('..', import.meta.url)));
const { version } = JSON.parse(readFileSync('extension/manifest.json'));
const archive = resolve(process.argv[2] || 'Clearleaf-' + version + '.zip');
if (existsSync(archive)) throw Error('Output file exists: ' + archive);
const stage = mkdtempSync(join(tmpdir(), 'clearleaf-build-'));
try {
  cpSync('extension', join(stage, 'Clearleaf'), {
    recursive: true,
    filter: (p) => !p.split('/').some((f) => ['_metadata', '.DS_Store'].includes(f)),
  });
  execFileSync('zip', ['-X', '-q', '-r', archive, 'Clearleaf'], { cwd: stage });
  console.log(archive);
} finally {
  rmSync(stage, { recursive: true, force: true });
}
