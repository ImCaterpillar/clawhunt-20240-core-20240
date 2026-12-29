'use strict';

// End-to-end offline check inside container (no git required):
// applies unified patch hunks via a small pure-JS applier into temp copies of
// workspace/, runs run_all.js on initial, reference and alternative, then mutants.

const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawnSync } = require('child_process');

const ROOT = path.resolve(__dirname, '..');

function applyUnifiedPatch(origText, diffText) {
  const origLines = origText.replace(/\r\n/g, '\n').split('\n');
  if (origLines[origLines.length - 1] === '') origLines.pop();
  const diffLines = diffText.replace(/\r\n/g, '\n').split('\n');
  const out = [];
  let oi = 0;
  let i = 0;
  while (i < diffLines.length) {
    const line = diffLines[i];
    if (line.startsWith('@@')) {
      const m = line.match(/@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/);
      const startOld = parseInt(m[1], 10) - 1;
      while (oi < startOld) { out.push(origLines[oi++]); }
      i++;
      while (i < diffLines.length && !diffLines[i].startsWith('@@') && !diffLines[i].startsWith('diff ')) {
        const dl = diffLines[i];
        if (dl.startsWith('+')) out.push(dl.slice(1));
        else if (dl.startsWith('-')) oi++;
        else if (dl.startsWith(' ')) { out.push(origLines[oi++]); }
        i++;
      }
    } else {
      i++;
    }
  }
  while (oi < origLines.length) out.push(origLines[oi++]);
  return out.join('\n') + '\n';
}

function runCmd(label, envExtra) {
  const r = spawnSync(process.execPath, [path.join(ROOT, 'verifier', 'run_all.js')], {
    env: Object.assign({}, process.env, envExtra || {}),
    encoding: 'utf-8'
  });
  process.stdout.write('[' + label + ' exit=' + r.status + ']\n' + r.stdout);
  return r.status;
}

let ok = true;
// 1. initial must FAIL (exit != 0)
if (runCmd('initial (expected FAIL)', { WORKSPACE_DIR: path.join(ROOT, 'workspace') }) === 0) ok = false;

for (const p of ['reference.patch', 'alternative.patch']) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'verify-'));
  fs.cpSync(path.join(ROOT, 'workspace'), path.join(tmp, 'workspace'), { recursive: true });
  const relFile = path.join('workspace', 'miniprogram', 'pages', 'catalog', 'catalog.js');
  const fpath = path.join(tmp, relFile);
  const patched = applyUnifiedPatch(fs.readFileSync(fpath, 'utf-8'), fs.readFileSync(path.join(ROOT, 'solution', p), 'utf-8'));
  fs.writeFileSync(fpath, patched, 'utf-8');
  const code = runCmd(p + ' (expected PASS)', { WORKSPACE_DIR: path.join(tmp, 'workspace') });
  if (code !== 0) ok = false;
  const mr = spawnSync(process.execPath, [path.join(ROOT, 'verifier', 'mutants.js'), path.join(tmp, 'workspace')], { encoding: 'utf-8' });
  process.stdout.write('[mutants on ' + p + ' exit=' + mr.status + ']\n' + mr.stdout);
  if (mr.status !== 0) ok = false;
}

process.exit(ok ? 0 : 1);
