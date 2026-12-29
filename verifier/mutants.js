#!/usr/bin/env node
'use strict';

// Mutation / cheating test: builds >=12 broken or cheating variants from a
// passing workspace and asserts every single one is rejected by run_all.js.
// Usage: node verifier/mutants.js [baseWorkspaceDir]

const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawnSync } = require('child_process');

const BASE = path.resolve(process.argv[2] || process.env.WORKSPACE_DIR || path.join(__dirname, '..', 'workspace'));
const RUN_ALL = path.join(__dirname, 'run_all.js');
const PAGE_REL = path.join('miniprogram', 'pages', 'catalog', 'catalog.js');

const mutants = [
  {
    name: 'M01_remove_stale_response_guard',
    apply(code) {
      return code.replace(/if\s*\(mySeq\s*!==\s*this\._seq\)\s*return\s*res;/, '')
                 .replace(/if\s*\(this\._activeToken\s*!==\s*token\)\s*return\s*res;/, '');
    }
  },
  {
    name: 'M02_invert_stale_guard_condition',
    apply(code) {
      return code.replace(/mySeq\s*!==\s*this\._seq/g, 'mySeq === this._seq')
                 .replace(/this\._activeToken\s*!==\s*token/g, 'this._activeToken === token');
    }
  },
  {
    name: 'M03_unbatched_per_row_setData',
    apply(code) {
      const inject = '.then((res) => { for (let _i = 0; _i < 15; _i++) { this.setData({ ["items[" + _i + "]"]: { id: "tmp", title: "tmp", fav: false, priceText: "1.00" } }); }';
      return code.replace(/\.then\s*\(\s*\(res\)\s*=>\s*\{/, inject);
    }
  },
  {
    name: 'M04_toggle_sends_full_items_array',
    apply(code) {
      // Replace path key in computed property or key variable with literal 'items'
      return code.replace(/\['items\['\s*\+\s*idx\s*\+\s*'\]\.fav'\]/g, "['items']")
                 .replace(/const key = 'items\[' \+ i \+ '\]\.fav';/g, "const key = 'items';");
    }
  },
  {
    name: 'M05_remove_favorite_rollback_on_failure',
    apply(code) {
      return code.replace(/self\.setData\(\{\s*\['items\['\s*\+\s*idx\s*\+\s*'\]\.fav'\]:\s*prev\s*\}\);\s*/g, '')
                 .replace(/this\.setData\(\{\s*\[key\]:\s*oldVal\s*\}\);\s*/g, '');
    }
  },
  {
    name: 'M06_loading_flag_stuck_true',
    apply(code) {
      return code.replace(/loading:\s*false/g, 'loading: true');
    }
  },
  {
    name: 'M07_remove_pagination_loading_lock',
    apply(code) {
      return code.replace(/if\s*\(this\.data\.loading\s*\|\|\s*!this\.data\.hasMore\)/,
        'if (!this.data.hasMore)');
    }
  },
  {
    name: 'M08_hasMore_hardcoded_true',
    apply(code) {
      return code.replace(/hasMore:\s*[^,\n]+/g, 'hasMore: true');
    }
  },
  {
    name: 'M09_cheat_hardcoded_page_never_requests',
    apply() {
      return "Page({ data: { keyword:'', category:'all', page:1, pageSize:10, items:[{id:'new100',title:'Product new100',fav:false,priceText:'20.99'}], loading:false, hasMore:false, totalCount:1 }, onLoad(){}, onPullDownRefresh(){}, onSearch(){}, onReachBottom(){ return Promise.resolve(); }, onToggleFav(){ return Promise.resolve(); } });";
    }
  },
  {
    name: 'M10_empty_response_keeps_old_items',
    apply(code) {
      return code.replace(/const merged = reset \? mapped : this\.data\.items\.concat\(mapped\);/,
        'const merged = reset ? (mapped.length ? mapped : this.data.items) : this.data.items.concat(mapped);')
                 .replace(/items: reset \? rows : this\.data\.items\.concat\(rows\),/,
        'items: reset ? (rows.length ? rows : this.data.items) : this.data.items.concat(rows),');
    }
  },
  {
    name: 'M11_search_drops_keyword_param',
    apply(code) {
      return code.replace(/keyword:\s*\(e\s*&&\s*e\.detail\s*&&\s*e\.detail\.value\)\s*\|\|\s*''/, "keyword: ''")
                 .replace(/const keyword\s*=\s*\(e\s*&&\s*e\.detail\s*&&\s*e\.detail\.value\)\s*\|\|\s*'';/, "const keyword = '';");
    }
  },
  {
    name: 'M12_network_error_leaves_loading_true',
    apply(code) {
      return code.replace(/if\s*\(mySeq\s*===\s*this\._seq\)\s*this\.setData\(\{\s*loading:\s*false\s*\}\);/, '')
                 .replace(/if\s*\(this\._activeToken\s*===\s*token\)\s*this\.setData\(\{\s*loading:\s*false\s*\}\);/, '');
    }
  }
];

const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'wx-mutants-'));
let rejected = 0;
console.log('Running ' + mutants.length + ' mutants against ' + BASE);

for (const m of mutants) {
  const dir = path.join(tmpRoot, m.name);
  fs.cpSync(BASE, dir, { recursive: true });
  const pagePath = path.join(dir, PAGE_REL);
  const orig = fs.readFileSync(pagePath, 'utf-8');
  const mutated = m.apply(orig);
  if (mutated === orig) {
    console.log('INVALID-MUTANT ' + m.name + ' (source unchanged!)');
    continue;
  }
  fs.writeFileSync(pagePath, mutated, 'utf-8');
  const env = Object.assign({}, process.env, { WORKSPACE_DIR: dir });
  const r = spawnSync(process.execPath, [RUN_ALL], { env: env, encoding: 'utf-8', timeout: 30000 });
  const out = (r.stdout || '') + (r.stderr || '');
  const summary = (out.match(/SUMMARY:.*/g) || []).pop() || 'no summary';
  if (r.status !== 0) {
    rejected++;
    console.log('REJECTED ' + m.name + ' (exit=' + r.status + ') ' + summary);
  } else {
    console.log('SURVIVED ' + m.name + ' (exit=0) ' + summary);
  }
}

try { fs.rmSync(tmpRoot, { recursive: true, force: true }); } catch (_) {}
console.log('MUTANTS REJECTED: ' + rejected + '/' + mutants.length);
process.exit(rejected === mutants.length ? 0 : 1);
