'use strict';

// Zero-dependency WeChat Mini Program runtime simulator.
// Implements App(), Page(), this.setData(patch) with path expressions such as
// 'items[0].fav', view snapshots, network interception and async race control.

const fs = require('fs');
const path = require('path');
const vm = require('vm');

function parsePath(key) {
  // 'items[0].fav' -> ['items', 0, 'fav']
  const parts = [];
  const re = /([^.\[\]]+)|\[(\d+)\]/g;
  let m;
  while ((m = re.exec(String(key))) !== null) {
    if (m[1] !== undefined) parts.push(m[1]);
    else parts.push(Number(m[2]));
  }
  return parts;
}

function setByPath(obj, key, value) {
  const parts = parsePath(key);
  if (parts.length === 0) return;
  let cur = obj;
  for (let i = 0; i < parts.length - 1; i++) {
    const p = parts[i];
    if (cur[p] === undefined || cur[p] === null) {
      cur[p] = typeof parts[i + 1] === 'number' ? [] : {};
    }
    cur = cur[p];
  }
  cur[parts[parts.length - 1]] = value;
}

function deepClone(v) {
  return JSON.parse(JSON.stringify(v));
}

function resolveModule(fromFile, reqPath, rootDir) {
  if (reqPath.startsWith('.') || reqPath.startsWith('/')) {
    const base = path.resolve(path.dirname(fromFile), reqPath);
    for (const cand of [base, base + '.js', path.join(base, 'index.js')]) {
      if (fs.existsSync(cand) && fs.statSync(cand).isFile()) return cand;
    }
  }
  throw new Error('Unsupported require path: ' + reqPath + ' from ' + fromFile);
}

class WxSimulator {
  constructor(workspaceDir) {
    this.workspaceDir = path.resolve(workspaceDir);
    this.requests = [];
    this.appOptions = null;
    this.pageOptions = null;
    this.instances = [];
  }

  createContext(extraGlobals) {
    const self = this;
    const sandbox = {
      console: console,
      setTimeout: setTimeout,
      clearTimeout: clearTimeout,
      Promise: Promise,
      JSON: JSON,
      Map: Map,
      Set: Set,
      Date: Date,
      Math: Math,
      Number: Number,
      String: String,
      Array: Array,
      Object: Object,
      Boolean: Boolean,
      RegExp: RegExp,
      Error: Error,
      wx: {
        request(opts) {
          const rec = {
            url: opts.url,
            method: opts.method || 'GET',
            data: opts.data || {},
            success: opts.success,
            fail: opts.fail,
            responded: false
          };
          self.requests.push(rec);
          return { abort() { rec.aborted = true; } };
        }
      },
      App(opts) {
        self.appOptions = opts;
        const inst = Object.assign({ globalData: opts.globalData || {} }, opts);
        self.appInstance = inst;
        return inst;
      },
      Page(opts) {
        self.pageOptions = opts;
        return opts;
      },
      getApp() {
        return self.appInstance || { globalData: {} };
      }
    };
    Object.assign(sandbox, extraGlobals || {});
    const context = vm.createContext(sandbox);

    function loadModule(filePath) {
      const code = fs.readFileSync(filePath, 'utf-8');
      const module = { exports: {} };
      const localRequire = (reqPath) => {
        const resolved = resolveModule(filePath, reqPath, self.workspaceDir);
        return loadModule(resolved);
      };
      const wrapper = vm.runInContext(
        '(function(require, module, exports) {\n' + code + '\n})',
        context,
        { filename: filePath }
      );
      wrapper(localRequire, module, module.exports);
      return module.exports;
    }
    this.loadModule = loadModule;
    return { sandbox, context, loadModule };
  }

  launchPage(route, query) {
    this.requests = [];
    const { loadModule } = this.createContext();
    this.loadModule = loadModule;
    const appFile = path.join(this.workspaceDir, 'miniprogram', 'app.js');
    if (fs.existsSync(appFile)) this.loadModule(appFile);
    const pageFile = path.join(this.workspaceDir, 'miniprogram', route);
    const def = this.loadModule(pageFile);
    const opts = def && typeof def === 'object' && def.data ? def : this.pageOptions;
    if (!opts) throw new Error('Page({...}) was not registered for ' + route);

    const sim = this;
    const page = Object.assign({}, opts);
    page.data = deepClone(opts.data || {});
    page.__setDataLog = [];
    page.__snapshots = [];
    page.__viewPayloadBytes = 0;
    page.setData = function (patch, cb) {
      const keys = Object.keys(patch || {});
      let bytes = 0;
      for (const k of keys) {
        setByPath(this.data, k, patch[k]);
        bytes += JSON.stringify({ [k]: patch[k] }).length;
      }
      this.__setDataLog.push({ keys: keys, bytes: bytes, patch: deepClone(patch) });
      this.__viewPayloadBytes += bytes;
      this.__snapshots.push(deepClone(this.data));
      if (typeof cb === 'function') cb();
    };

    // Expose event helper: invoke Page method or tap-like handler by name.
    page.__call = function (methodName, detail) {
      if (typeof page[methodName] !== 'function') throw new Error('Missing method ' + methodName);
      return page[methodName].call(page, { detail: detail || {}, currentTarget: { dataset: detail || {} } });
    };
    this.instances.push(page);
    if (typeof page.onLoad === 'function') page.onLoad(query || {});
    return page;
  }
}

// Find the nth network request matching predicate and resolve/reject it.
function respondRequest(reqRec, body, statusCode) {
  if (!reqRec) throw new Error('Cannot respond to missing request');
  if (reqRec.responded) throw new Error('Request already responded');
  reqRec.responded = true;
  reqRec.success({ statusCode: statusCode || 200, data: body });
}

function failRequest(reqRec, err) {
  if (!reqRec) throw new Error('Cannot fail missing request');
  reqRec.responded = true;
  if (reqRec.fail) reqRec.fail(err || new Error('network error'));
}

function tick(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms || 5));
}

module.exports = { WxSimulator, respondRequest, failRequest, tick, setByPath };
