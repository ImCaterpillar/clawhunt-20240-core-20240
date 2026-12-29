'use strict';

// Simple bounded TTL cache (may be used or replaced by candidate solutions).
function createCache(maxSize, ttlMs) {
  const store = new Map();
  const max = maxSize || 20;
  const ttl = ttlMs || 5000;
  return {
    get(key, now) {
      const entry = store.get(key);
      if (!entry) return undefined;
      const t = now || Date.now();
      if (t - entry.at > ttl) {
        store.delete(key);
        return undefined;
      }
      // LRU touch
      store.delete(key);
      store.set(key, entry);
      return entry.value;
    },
    set(key, value, now) {
      if (store.has(key)) store.delete(key);
      store.set(key, { value: value, at: now || Date.now() });
      while (store.size > max) {
        store.delete(store.keys().next().value);
      }
    },
    clear() {
      store.clear();
    },
    size() {
      return store.size;
    }
  };
}

module.exports = { createCache };
