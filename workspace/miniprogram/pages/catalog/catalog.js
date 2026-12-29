'use strict';

const api = require('../../services/productApi.js');
const fmt = require('../../utils/format.js');

Page({
  data: {
    keyword: '',
    category: 'all',
    page: 1,
    pageSize: 10,
    items: [],
    loading: false,
    hasMore: true,
    totalCount: 0
  },

  onLoad(query) {
    const keyword = (query && query.keyword) || '';
    const category = (query && query.category) || 'all';
    this.setData({ keyword: keyword, category: category, page: 1 });
    this.loadList(true);
  },

  onPullDownRefresh() {
    this.setData({ page: 1 });
    return this.loadList(true);
  },

  onSearch(e) {
    const keyword = (e && e.detail && e.detail.value) || '';
    this.setData({ keyword: keyword, page: 1 });
    return this.loadList(true);
  },

  onTabChange(e) {
    const category = (e && e.detail && e.detail.category) || 'all';
    this.setData({ category: category, page: 1 });
    return this.loadList(true);
  },

  onReachBottom() {
    if (this.data.loading || !this.data.hasMore) return Promise.resolve();
    this.setData({ page: this.data.page + 1 });
    return this.loadList(false);
  },

  onToggleFav(e) {
    const id = e && e.detail && e.detail.id;
    const idx = this.data.items.findIndex((x) => x.id === id);
    if (idx === -1) return Promise.resolve();
    const nextFav = !this.data.items[idx].fav;
    // BUG: pushes entire list on every toggle
    const copy = this.data.items.slice();
    copy[idx] = Object.assign({}, copy[idx], { fav: nextFav });
    this.setData({ items: copy });
    return api.toggleFavoriteRemote(id, nextFav);
  },

  loadList(reset) {
    const self = this;
    this.setData({ loading: true });
    const req = {
      keyword: this.data.keyword,
      category: this.data.category,
      page: reset ? 1 : this.data.page,
      pageSize: this.data.pageSize
    };
    return api.fetchProducts(req).then((res) => {
      // BUG 1: no staleness/race guard — late responses overwrite newer state
      // BUG 2: one setData per row during initial/render loop, plus repeated whole-list updates
      if (reset) {
        this.setData({ items: [] });
        for (let i = 0; i < res.items.length; i++) {
          const row = res.items[i];
          self.setData({
            ['items[' + i + ']']: {
              id: row.id,
              title: row.title,
              fav: !!row.fav,
              priceText: fmt.formatPrice(row.priceCents)
            }
          });
        }
      } else {
        const merged = this.data.items.concat(res.items.map((row) => ({
          id: row.id,
          title: row.title,
          fav: !!row.fav,
          priceText: fmt.formatPrice(row.priceCents)
        })));
        this.setData({ items: merged });
      }
      this.setData({
        loading: false,
        hasMore: this.data.items.length < res.total,
        totalCount: res.total
      });
      return res;
    });
  }
});
