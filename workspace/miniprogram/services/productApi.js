'use strict';

// Thin transport wrapper around wx.request so the verifier can intercept real async traffic.
function fetchProducts(params) {
  return new Promise((resolve, reject) => {
    wx.request({
      url: 'https://api.example.invalid/catalog',
      method: 'GET',
      data: {
        keyword: params.keyword || '',
        category: params.category || 'all',
        page: params.page || 1,
        pageSize: params.pageSize || 10
      },
      success(res) {
        if (res && res.statusCode === 200 && res.data) {
          resolve(res.data);
        } else {
          reject(new Error('bad response'));
        }
      },
      fail(err) {
        reject(err || new Error('network error'));
      }
    });
  });
}

function toggleFavoriteRemote(id, fav) {
  return new Promise((resolve, reject) => {
    wx.request({
      url: 'https://api.example.invalid/favorite',
      method: 'POST',
      data: { id: id, fav: !!fav },
      success(res) {
        if (res && res.statusCode === 200) resolve({ ok: true });
        else reject(new Error('fav failed'));
      },
      fail(err) {
        reject(err || new Error('network error'));
      }
    });
  });
}

module.exports = { fetchProducts, toggleFavoriteRemote };
