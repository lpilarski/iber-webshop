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
    function shown(aspect, asCover) {
      var r = aspect / boxAspect;
      return asCover ? Math.max(1, r) : Math.min(1, r);
    }
    // the standard photo keeps the box's fit; a photo whose frame the box would cut off (MOLOKA-9: 2.5:1 photos in a
    // 4:3 cover box) is shown with contain (app.js scaleAttr), so the whole frame is visible at the standard size
    var own = cover && !photoCutsFrame(product, boxAspect, cover);
    return Math.round((1000 * (STD_FRAME * shown(1, cover))) / (fit.frame * shown(fit.aspect, own))) / 1000;
  }

  // true when object-fit cover in a box of aspect boxAspect would crop the photo narrower than its frame (the frame
  // is wider than the box): scaling cannot bring the cut part back, so the box shows the photo with contain instead
  // (MOLOKA-9 MS/MG 2.5:1, frame 96 %; Z01-Z06 3:2, frame ~93 %, lost the temple tips before).
  function photoCutsFrame(product, boxAspect, cover) {
    var fit = product && product.photoFit;
    return !!(fit && cover && fit.frame * Math.max(1, fit.aspect / boxAspect) > 1);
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

  // ---------- pages of the home feed (STRONA-1, FILIP 21:13-21:19) ----------
  // number of pages for `total` products, perPage on a page; an empty list is still one (empty) page
  function pageCount(total, perPage) {
    return Math.max(1, Math.ceil(total / perPage));
  }

  // page number from the address (#/start?...&p=2): not a number or below 1 = page 1, past the end = the last page
  function pageOf(value, pages) {
    var p = parseInt(value, 10);
    if (!(p >= 1)) return 1;
    return Math.min(p, Math.max(1, pages));
  }

  // the products of one page (page 1 = the first perPage)
  function pageSlice(list, page, perPage) {
    return list.slice((page - 1) * perPage, page * perPage);
  }

  // Page numbers under the grid: every page up to 7, otherwise the first, the last and the current one with its
  // neighbours (5 in a row near either end); null = a gap shown as "…". A gap of one page shows that page instead.
  function pageLinks(page, pages) {
    var all = [];
    var p;
    if (pages <= 7) {
      for (p = 1; p <= pages; p++) all.push(p);
      return all;
    }
    var from = Math.max(1, Math.min(page - 1, pages - 4));
    var to = Math.min(pages, Math.max(page + 1, 5));
    var want = [1, pages];
    for (p = from; p <= to; p++) want.push(p);
    want = want.filter(function (x, i) { return want.indexOf(x) === i; }).sort(function (a, b) { return a - b; });
    want.forEach(function (x, i) {
      var before = want[i - 1];
      if (i && x - before === 2) all.push(x - 1);
      else if (i && x - before > 2) all.push(null);
      all.push(x);
    });
    return all;
  }

  // own generator for every page from the one seed of the page load, so a page seen before looks the same again
  function pageRandom(seed, page) {
    return seededRandom((seed ^ Math.imul(page, 0x9e3779b9)) >>> 0);
  }

  // Brand cards of one page (STRONA-1): moodPerPage cards of every collection (data: Moloka 2, the others 1 = 6, FILIP
  // 21:18), at most moodMax over the whole feed (NCE 2); used = cards of each collection on the pages before. Random
  // order, no collection twice in a row (shuffled again until so, at most 30 times); at most one card per 2 products of the page.
  function pageCards(collections, used, rand, count) {
    var list = [];
    collections.forEach(function (c, i) {
      var max = c.moodMax >= 0 ? c.moodMax : Infinity;
      var take = Math.max(0, Math.min(c.moodPerPage || 0, max - used[i]));
      for (var t = 0; t < take; t++) list.push(i);
    });
    function twice() {
      for (var a = 1; a < list.length; a++) if (list[a] === list[a - 1]) return true;
      return false;
    }
    for (var tries = 0; tries < 30 && (!tries || twice()); tries++) {
      for (var s = list.length - 1; s > 0; s--) {
        var j = Math.floor(rand() * (s + 1));
        var x = list[s]; list[s] = list[j]; list[j] = x;
      }
    }
    return list.slice(0, Math.floor(count / 2));
  }

  // Places m cards in a page of count products in n columns: card b before a product of its block (block = count / m,
  // from product 1), the candidates of every block in a random order. The next card is at least 2 products further and
  // never in the same column or the same row as the card before it (cell = product index + cards before it, column =
  // cell % n, as toColumns) - the LOSOWO-1 rule. A search goes back to an earlier card when a later block has no place
  // left, so the rule holds whenever some layout allows it; only a page too short for it keeps just the gap of 2
  // (or nothing). Returns the product index of every card.
  function placeCards(count, m, n, rand) {
    var size = count / m;
    var blocks = [];
    for (var b = 0; b < m; b++) {
      var list = [];
      for (var i = Math.floor(b * size) + 1; i <= Math.floor((b + 1) * size) && i < count; i++) list.push(i);
      for (var s = list.length - 1; s > 0; s--) {
        var j = Math.floor(rand() * (s + 1));
        var x = list[s]; list[s] = list[j]; list[j] = x;
      }
      blocks.push(list);
    }
    function apart(i, b, prev, rows) {
      if (i - prev < 2) return false;
      if (!rows || n < 2) return true;
      var cell = i + b;
      var before = prev + b - 1;
      return cell % n !== before % n && Math.floor(cell / n) !== Math.floor(before / n);
    }
    function search(b, prev, rows) {
      if (b === m) return [];
      for (var c = 0; c < blocks[b].length; c++) {
        var i = blocks[b][c];
        if (b && !apart(i, b, prev, rows)) continue;
        var rest = search(b + 1, i, rows);
        if (rest) return [i].concat(rest);
      }
      return null;
    }
    return search(0, 0, true) || search(0, 0, false) || blocks.map(function (list) { return list[0]; });
  }

  // Brand cards of page `page` of "Alle" with `total` products in n columns. feed = { perPage, moodPages } (data.js):
  // only pages 1 .. moodPages have cards (FILIP 21:19 "od 3 same oprawy"), placed by placeCards (LOSOWO-1 on every
  // page). The collections come first from the page's generator, so card b is the same card for every n (resize).
  // k = the k-th card of its collection over the whole feed (its k-th photo), so page 2 goes on with the next photos.
  // Returns [{ before, collection, k }] in page order.
  function moodPagePlan(total, page, collections, n, seed, feed) {
    n = Math.max(1, Math.floor(n) || 1);
    var pages = pageCount(total, feed.perPage);
    if (!collections.length || page < 1 || page > Math.min(pages, feed.moodPages)) return [];
    var used = collections.map(function () { return 0; });
    for (var q = 1; q <= page; q++) {
      var count = Math.min(feed.perPage, total - (q - 1) * feed.perPage);
      var rand = pageRandom(seed, q);
      var cards = pageCards(collections, used, rand, count);
      if (q < page) {
        cards.forEach(function (i) { used[i]++; });
        continue;
      }
      var at = placeCards(count, cards.length, n, rand);
      return cards.map(function (o, b) {
        return { before: at[b], collection: collections[o], k: used[o]++ };
      });
    }
    return [];
  }

  // FARBEN-1 (FILIP 19:12 mockup): "3 Farben" next to the name on the home feed tile; one colour = "1 Farbe" (P19, FILIP 19:14)
  function colorCountLabel(product) {
    var n = (product && product.colors) ? product.colors.length : 0;
    return n > 1 ? n + ' Farben' : n === 1 ? '1 Farbe' : '';
  }

  var api = {
    colorCountLabel: colorCountLabel,
    seededRandom: seededRandom,
    pageCount: pageCount,
    pageOf: pageOf,
    pageSlice: pageSlice,
    pageLinks: pageLinks,
    moodPagePlan: moodPagePlan,
    moodPhoto: moodPhoto,
    toColumns: toColumns,
    fromColumns: fromColumns,
    photoScale: photoScale,
    photoCutsFrame: photoCutsFrame,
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
