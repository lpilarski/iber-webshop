/* Pure state logic of the prototype (no DOM, no storage) - tested in test/store.test.cjs.
 * Cart item: { productId, color, qty }. Order: { id, date, items: [cart items] }. */
(function (root) {
  'use strict';

  var EUR = new Intl.NumberFormat('de-DE', { style: 'currency', currency: 'EUR' });

  function formatEUR(n) {
    return EUR.format(n);
  }

  function formatDate(iso) {
    var parts = iso.split('-');
    return parts[2] + '.' + parts[1] + '.' + parts[0];
  }

  // Wholesale prices and ordering are for signed-in business customers only.
  function canSeePrices(session) {
    return !!(session && session.customerNo);
  }

  function findProduct(products, id) {
    for (var i = 0; i < products.length; i++) if (products[i].id === id) return products[i];
    return null;
  }

  function findColor(product, key) {
    for (var i = 0; i < product.colors.length; i++) if (product.colors[i].key === key) return product.colors[i];
    return null;
  }

  // Returns a new cart; the same model in the same colour is merged into one line.
  function cartAdd(cart, item) {
    var qty = Math.max(1, Math.floor(item.qty || 1));
    var merged = false;
    var next = cart.map(function (line) {
      if (line.productId === item.productId && line.color === item.color) {
        merged = true;
        return { productId: line.productId, color: line.color, qty: line.qty + qty };
      }
      return line;
    });
    if (!merged) next.push({ productId: item.productId, color: item.color, qty: qty });
    return next;
  }

  // qty <= 0 removes the line.
  function cartSetQty(cart, productId, color, qty) {
    return cart
      .map(function (line) {
        if (line.productId === productId && line.color === color) {
          return { productId: line.productId, color: line.color, qty: Math.floor(qty) };
        }
        return line;
      })
      .filter(function (line) { return line.qty > 0; });
  }

  function cartCount(cart) {
    return cart.reduce(function (sum, line) { return sum + line.qty; }, 0);
  }

  // Lines whose product is no longer in the catalogue count 0.
  function cartTotal(cart, products) {
    var cents = cart.reduce(function (sum, line) {
      var product = findProduct(products, line.productId);
      return product ? sum + Math.round(product.price * 100) * line.qty : sum;
    }, 0);
    return cents / 100;
  }

  function toggleFav(favs, productId) {
    return favs.indexOf(productId) >= 0
      ? favs.filter(function (id) { return id !== productId; })
      : favs.concat([productId]);
  }

  // Every product+colour ever ordered, newest order first: what "Nachbestellen" offers.
  function reorderCandidates(orders) {
    var sorted = orders.slice().sort(function (a, b) { return a.date < b.date ? 1 : a.date > b.date ? -1 : 0; });
    var seen = {};
    var out = [];
    sorted.forEach(function (order) {
      order.items.forEach(function (item) {
        var key = item.productId + '|' + item.color;
        if (seen[key]) {
          seen[key].timesOrdered += 1;
          return;
        }
        seen[key] = {
          productId: item.productId,
          color: item.color,
          lastQty: item.qty,
          lastDate: order.date,
          timesOrdered: 1
        };
        out.push(seen[key]);
      });
    });
    return out;
  }

  function lastOrderOf(orders, productId) {
    var hit = null;
    orders.forEach(function (order) {
      order.items.forEach(function (item) {
        if (item.productId === productId && (!hit || order.date > hit.date)) {
          hit = { date: order.date, qty: item.qty, color: item.color };
        }
      });
    });
    return hit;
  }

  // lineId: one line (sub-collection) of the collection, e.g. Moloka / Satura; omitted = the whole collection
  function filterProducts(products, collectionId, query, onlyNew, lineId) {
    var q = (query || '').trim().toLowerCase();
    return products.filter(function (product) {
      if (collectionId && product.collection !== collectionId) return false;
      if (lineId && product.line !== lineId) return false;
      if (onlyNew && !product.isNew) return false;
      if (!q) return true;
      var haystack = (product.name + ' ' + product.collection + ' ' + product.material + ' ' +
        product.colors.map(function (c) { return c.name; }).join(' ')).toLowerCase();
      return haystack.indexOf(q) >= 0;
    });
  }

  // Standard product photo: square, frame across 89 % of the width (median of the Moloka front photos, FOTO-2).
  var STD_FRAME = 0.89;

  // Scale for a product's photos in a picture box of aspect boxAspect (width / height) drawn with object-fit cover
  // (cover true) or contain, so the frame looks as big as on a standard photo in the same box. 1 = no scaling.
  // product.photoFit = { frame: frame width / photo width, aspect: photo width / height } (tools/import-moloka.cjs).
  function photoScale(product, boxAspect, cover) {
    var fit = product && product.photoFit;
    if (!fit) return 1;
    // shown photo width / box width
    function shown(aspect) {
      var r = aspect / boxAspect;
      return cover ? Math.max(1, r) : Math.min(1, r);
    }
    return Math.round((1000 * (STD_FRAME * shown(1))) / (fit.frame * shown(fit.aspect))) / 1000;
  }

  // Masonry feed in n explicit columns: item i goes to column i % n, so reading the rows left to right keeps the list
  // order (newest first: 1, 2 in the top row on a phone). CSS columns filled column by column (1 next to 16) before.
  function toColumns(items, n) {
    n = Math.max(1, Math.floor(n) || 1);
    var cols = [];
    for (var k = 0; k < n; k++) cols.push([]);
    items.forEach(function (item, i) { cols[i % n].push(item); });
    return cols;
  }

  // the list back from its columns (inverse of toColumns), to lay the same tiles out again for another column count
  function fromColumns(cols) {
    var items = [];
    var rows = cols.reduce(function (m, c) { return Math.max(m, c.length); }, 0);
    for (var r = 0; r < rows; r++) {
      for (var k = 0; k < cols.length; k++) if (r < cols[k].length) items.push(cols[k][r]);
    }
    return items;
  }

  // Background photo of the k-th mood card of a collection in the feed (0 = first): the collection's moodPhotos in
  // turn, so every card shows another photo (NOTO-1); null = no photos, the card shows a frame.
  function moodPhoto(collection, k) {
    var list = (collection && collection.moodPhotos) || [];
    if (!list.length) return null;
    k = Math.max(0, Math.floor(k) || 0);
    return list[k % list.length];
  }

  // Mood card before product i of the "Alle" feed (every 4th from i = 1, collections in turn), or null:
  // { collection, k } with k = how many cards of that collection came before (0 = its first card).
  function moodSlot(i, collections) {
    if (i % 4 !== 1 || !collections.length) return null;
    var slot = Math.floor(i / 4);
    return { collection: collections[slot % collections.length], k: Math.floor(slot / collections.length) };
  }

  var api = {
    moodSlot: moodSlot,
    moodPhoto: moodPhoto,
    toColumns: toColumns,
    fromColumns: fromColumns,
    photoScale: photoScale,
    formatEUR: formatEUR,
    formatDate: formatDate,
    canSeePrices: canSeePrices,
    findProduct: findProduct,
    findColor: findColor,
    cartAdd: cartAdd,
    cartSetQty: cartSetQty,
    cartCount: cartCount,
    cartTotal: cartTotal,
    toggleFav: toggleFav,
    reorderCandidates: reorderCandidates,
    lastOrderOf: lastOrderOf,
    filterProducts: filterProducts
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.IberStore = api;
})(this);
