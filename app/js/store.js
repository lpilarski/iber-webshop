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

  // Small seeded random generator (mulberry32): the same seed gives the same numbers in [0, 1), so one page load
  // keeps one feed layout (back to "Alle", resize) and a reload gets a new one (LOSOWO-1).
  function seededRandom(seed) {
    var a = seed >>> 0;
    return function () {
      a = (a + 0x6d2b79f5) >>> 0;
      var t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  // Mood cards of the "Alle" feed with `count` products laid out in n columns (FILIP 17:11: random on every reload,
  // never in one line). As many cards as before (one per block of 4 products, from product 1); card b goes before a
  // random product of its block 4b+1 .. 4b+4. The next card is at least 2 products further and never in the same
  // column or the same row as the card before it (cell = product index + cards before it, column = cell % n, as
  // toColumns). Collections in a random order, then in turn, so k (the k-th card of a collection) shows its k-th
  // photo. The order of the collections comes first from rand, so card b is the same card for every n (resize).
  // A collection with moodMax (NCE-1, FILIP 20:14 "only twice") gets at most that many cards: once it has them, its
  // turn goes to the next collection, so the feed keeps one card per block; when every collection is full, no more cards.
  // Returns [{ before, collection, k }] in feed order; rand() in [0, 1) (Math.random or seededRandom).
  function moodPlan(count, collections, n, rand) {
    if (!collections.length || count < 2) return [];
    n = Math.max(1, Math.floor(n) || 1);
    var order = collections.slice();
    for (var s = order.length - 1; s > 0; s--) {
      var j = Math.floor(rand() * (s + 1));
      var t = order[s]; order[s] = order[j]; order[j] = t;
    }
    var blocks = Math.floor((count - 2) / 4) + 1;
    var plan = [];
    var prev = null; // { before, cell } of the card before
    var shown = order.map(function () { return 0; }); // cards per collection so far (index in order)
    var turn = 0; // next collection in turn (index in order)
    for (var b = 0; b < blocks; b++) {
      var o = -1;
      for (var tries = 0; tries < order.length && o < 0; tries++, turn++) {
        var at = turn % order.length;
        var max = order[at].moodMax;
        if (!(max >= 0) || shown[at] < max) o = at;
      }
      if (o < 0) break;
      var all = [];
      for (var i = 4 * b + 1; i <= 4 * b + 4 && i < count; i++) all.push(i);
      var spaced = all.filter(function (i) { return !prev || i - prev.before >= 2; });
      var apart = spaced.filter(function (i) {
        if (!prev) return true;
        var cell = i + b;
        return n < 2 || (cell % n !== prev.cell % n && Math.floor(cell / n) !== Math.floor(prev.cell / n));
      });
      // a short block at the end of the feed may leave no candidate: then the nearest rule that still fits
      var pick = apart.length ? apart : spaced.length ? spaced : all;
      var before = pick[Math.floor(rand() * pick.length)];
      plan.push({ before: before, collection: order[o], k: shown[o]++ });
      prev = { before: before, cell: before + b };
    }
    return plan;
  }

  // FARBEN-1 (FILIP 19:12 mockup): "3 Farben" next to the name on the home feed tile; one colour = "1 Farbe" (P19, FILIP 19:14)
  function colorCountLabel(product) {
    var n = (product && product.colors) ? product.colors.length : 0;
    return n > 1 ? n + ' Farben' : n === 1 ? '1 Farbe' : '';
  }

  var api = {
    colorCountLabel: colorCountLabel,
    seededRandom: seededRandom,
    moodPlan: moodPlan,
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
