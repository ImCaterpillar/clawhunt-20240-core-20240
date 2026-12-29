'use strict';

// Pure formatting helper. priceCents is an integer in cents.
function formatPrice(priceCents) {
  const v = Number(priceCents);
  if (!Number.isFinite(v)) return '0.00';
  return (v / 100).toFixed(2);
}

// Pure view-model mapper: keeps id/title/fav/priceText and filters by keyword (case-insensitive).
function buildViewModel(list, keyword) {
  const kw = String(keyword || '').trim().toLowerCase();
  const out = [];
  for (const item of list || []) {
    if (kw && String(item.title || '').toLowerCase().indexOf(kw) === -1) continue;
    out.push({
      id: item.id,
      title: item.title,
      fav: !!item.fav,
      priceText: formatPrice(item.priceCents)
    });
  }
  return out;
}

module.exports = { formatPrice, buildViewModel };
