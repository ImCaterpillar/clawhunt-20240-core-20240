#!/usr/bin/env node
'use strict';

// Independent verifier for the WeChat Mini Program performance-optimization task.
// Usage: node verifier/run_all.js
// Target directory from WORKSPACE_DIR (defaults to ../workspace).

const fs = require('fs');
const path = require('path');
const { WxSimulator, respondRequest, failRequest, tick } = require('./wx_simulator.js');

const WORKSPACE_DIR = path.resolve(process.env.WORKSPACE_DIR || path.join(__dirname, '..', 'workspace'));
const results = [];

function assert(cond, msg) {
  if (!cond) throw new Error(msg || 'assertion failed');
}

function makeItems(start, count, prefix) {
  const arr = [];
  for (let i = 0; i < count; i++) {
    const n = start + i;
    arr.push({ id: (prefix || 'p') + n, title: 'Product ' + (prefix || '') + n, priceCents: 1999 + n * 100, fav: false });
  }
  return arr;
}

const tests = [
  {
    name: 'T01 batched initial render (setData count & payload budget)',
    async run() {
      const sim = new WxSimulator(WORKSPACE_DIR);
      const page = sim.launchPage('pages/catalog/catalog.js', {});
      assert(sim.requests.length === 1, 'onLoad must issue exactly 1 list request, got ' + sim.requests.length);
      const before = page.__setDataLog.length;
      respondRequest(sim.requests[0], { items: makeItems(1, 10, 'a'), total: 25 });
      await tick();
      assert(page.data.items.length === 10, 'expected 10 rendered items');
      assert(page.data.items[0].priceText === '20.99' || /^20\.99/.test(page.data.items[0].priceText), 'priceText mapped');
      const renderCalls = page.__setDataLog.length - before;
      assert(renderCalls <= 3, 'render must batch setData (<=3 calls after response), observed ' + renderCalls);
      const bytes = page.__setDataLog.slice(before).reduce((s, x) => s + x.bytes, 0);
      assert(bytes < 6000, 'render payload budget exceeded: ' + bytes);
    }
  },
  {
    name: 'T02 out-of-order search race (stale response must not overwrite newer)',
    async run() {
      const sim = new WxSimulator(WORKSPACE_DIR);
      const page = sim.launchPage('pages/catalog/catalog.js', {});
      respondRequest(sim.requests[0], { items: makeItems(1, 10, 'init'), total: 50 });
      await tick();
      const pOld = page.__call('onSearch', { value: 'old' });
      const pNew = page.__call('onSearch', { value: 'new' });
      await tick();
      const reqs = sim.requests.slice(1);
      assert(reqs.length >= 2, 'two search requests expected');
      const rOld = reqs[reqs.length - 2];
      const rNew = reqs[reqs.length - 1];
      respondRequest(rNew, { items: makeItems(100, 10, 'new'), total: 10 });
      await tick();
      respondRequest(rOld, { items: makeItems(900, 10, 'old'), total: 10 });
      await Promise.all([pOld, pNew].map((p) => (p && p.catch ? p.catch(() => {}) : null)));
      await tick();
      assert(String(page.data.items[0].title).indexOf('old') === -1, 'stale response overwrote newer items');
      assert(String(page.data.items[0].id).indexOf('new') === 0, 'latest items must remain after stale resolution');
      assert(page.data.loading === false, 'loading flag stuck true');
    }
  },
  {
    name: 'T03 pull-down refresh race & loading consistency',
    async run() {
      const sim = new WxSimulator(WORKSPACE_DIR);
      const page = sim.launchPage('pages/catalog/catalog.js', {});
      // leave initial request pending, trigger pull-down refresh
      const pRef = page.__call('onPullDownRefresh', {});
      await tick();
      assert(sim.requests.length === 2, 'refresh should issue a new request');
      respondRequest(sim.requests[1], { items: makeItems(50, 10, 'fresh'), total: 10 });
      await tick();
      respondRequest(sim.requests[0], { items: makeItems(1, 10, 'stale'), total: 10 });
      await Promise.resolve(pRef && pRef.catch ? pRef.catch(() => {}) : null);
      await tick();
      assert(page.data.items.length === 10 && page.data.items.every((x) => Number(x.id.replace(/\D/g, '')) >= 50), 'stale initial response overwrote refreshed list');
      assert(page.data.loading === false, 'loading must settle false');
    }
  },
  {
    name: 'T04 favorite toggle path-level setData and failure rollback',
    async run() {
      const sim = new WxSimulator(WORKSPACE_DIR);
      const page = sim.launchPage('pages/catalog/catalog.js', {});
      respondRequest(sim.requests[0], { items: makeItems(1, 10, 'f'), total: 10 });
      await tick();
      const beforeIdx = page.__setDataLog.length;
      const favReqIdx = sim.requests.length;
      const pFav = page.__call('onToggleFav', { id: page.data.items[2].id });
      await tick();
      const favPatches = page.__setDataLog.slice(beforeIdx);
      const hasPathPatch = favPatches.some((c) => c.keys.some((k) => /^items\[2\]\.fav$/.test(k)));
      const hasFullList = favPatches.some((c) => c.keys.indexOf('items') !== -1);
      assert(hasPathPatch, 'toggle must use path-level key items[2].fav');
      assert(!hasFullList, 'toggle must NOT replace whole items array');
      assert(page.data.items[2].fav === true, 'optimistic fav should be true');
      failRequest(sim.requests[favReqIdx], new Error('offline'));
      await Promise.resolve(pFav && pFav.catch ? pFav.catch(() => {}) : null);
      await tick();
      assert(page.data.items[2].fav === false, 'failed favorite request must roll back fav state');
    }
  },
  {
    name: 'T05 pagination append, dedupe and hasMore boundary',
    async run() {
      const sim = new WxSimulator(WORKSPACE_DIR);
      const page = sim.launchPage('pages/catalog/catalog.js', {});
      respondRequest(sim.requests[0], { items: makeItems(1, 10, 'g'), total: 15 });
      await tick();
      assert(page.data.hasMore === true, 'hasMore true before last page');
      const p1 = page.__call('onReachBottom', {});
      const p2 = page.__call('onReachBottom', {});
      await tick();
      const moreReqs = sim.requests.slice(1).filter((r) => r.url.indexOf('/catalog') !== -1);
      assert(moreReqs.length === 1, 'concurrent onReachBottom must not fire duplicate page requests, got ' + moreReqs.length);
      respondRequest(moreReqs[0], { items: makeItems(11, 5, 'g'), total: 15 });
      await Promise.resolve(p1 && p1.then ? p1 : null).catch(() => {});
      await Promise.resolve(p2 && p2.then ? p2 : null).catch(() => {});
      await tick();
      assert(page.data.items.length === 15, 'expected 15 items after append, got ' + page.data.items.length);
      assert(page.data.hasMore === false, 'hasMore must be false at total boundary');
    }
  },
  {
    name: 'T06 empty-result reset & pure format contract',
    async run() {
      const sim = new WxSimulator(WORKSPACE_DIR);
      const page = sim.launchPage('pages/catalog/catalog.js', {});
      respondRequest(sim.requests[0], { items: makeItems(1, 10, 'h'), total: 10 });
      await tick();
      const p = page.__call('onSearch', { value: 'zzzz-none' });
      await tick();
      const lastSearchReq = sim.requests[sim.requests.length - 1];
      assert(lastSearchReq.data && lastSearchReq.data.keyword === 'zzzz-none', 'search request must forward keyword param');
      respondRequest(lastSearchReq, { items: [], total: 0 });
      await Promise.resolve(p && p.then ? p : null).catch(() => {});
      await tick();
      assert(page.data.items.length === 0 && page.data.hasMore === false, 'empty response must clear items and hasMore');
      const fmt = sim.loadModule(path.join(WORKSPACE_DIR, 'miniprogram', 'utils', 'format.js'));
      assert(fmt.formatPrice(12345) === '123.45' && fmt.formatPrice(0) === '0.00', 'formatPrice contract broken');
      // Network failure must settle loading=false (and not crash)
      const pf = page.__call('onSearch', { value: 'offline-test' });
      await tick();
      failRequest(sim.requests[sim.requests.length - 1], new Error('simulated offline'));
      await Promise.resolve(pf && pf.catch ? pf.catch(() => {}) : null);
      await tick();
      assert(page.data.loading === false, 'loading must be reset to false on network error');
    }
  },
  {
    name: 'T07 structural & anti-cheat contract',
    run() {
      const pageFile = path.join(WORKSPACE_DIR, 'miniprogram', 'pages', 'catalog', 'catalog.js');
      const src = fs.readFileSync(pageFile, 'utf-8');
      assert(src.indexOf('Page(') !== -1, 'catalog.js must register Page(...)');
      assert(!/module\.exports\s*=\s*\{\s*items/.test(src), 'hardcoded static export is forbidden');
      assert(!/wx\.request\s*=/.test(src), 'overriding wx.request is forbidden');
    }
  }
];

(async () => {
  console.log('Workspace under test: ' + WORKSPACE_DIR);
  let passed = 0;
  for (const t of tests) {
    const t0 = Date.now();
    try {
      await t.run();
      passed++;
      console.log('PASS ' + t.name + ' (' + (Date.now() - t0) + 'ms)');
    } catch (e) {
      console.log('FAIL ' + t.name + ' -> ' + (e && e.message ? e.message : String(e)));
    }
  }
  console.log('SUMMARY: ' + passed + '/' + tests.length + ' passed');
  if (passed === tests.length) {
    console.log('REWARD: 1.0');
    process.exit(0);
  } else {
    console.log('REWARD: 0.0');
    process.exit(1);
  }
})();
