/* iBer Eyewear B2B prototype - views, routing and local persistence.
 * Routes (hash): #/start[?c=<collection>[&l=<line>]], #/neu, #/p/<id>, #/fav, #/nach, #/sale, #/cart, #/konto, #/danke/<orderId> */
(function () {
  'use strict';

  var D = window.IberData;
  var S = window.IberStore;
  var F = window.IberFrames;

  // ---------- persistence ----------
  var KEYS = { cart: 'iber.cart', fav: 'iber.fav', session: 'iber.session', orders: 'iber.orders' };

  function load(key, fallback) {
    try {
      var raw = localStorage.getItem(key);
      return raw ? JSON.parse(raw) : fallback;
    } catch (e) {
      return fallback;
    }
  }

  function save(key, value) {
    try { localStorage.setItem(key, JSON.stringify(value)); } catch (e) { /* private mode: keep in memory only */ }
  }

  var state = {
    cart: load(KEYS.cart, []),
    favs: load(KEYS.fav, []),
    session: load(KEYS.session, null),
    orders: load(KEYS.orders, D.SEED_ORDERS),
    query: ''
  };

  function setCart(cart) { state.cart = cart; save(KEYS.cart, cart); updateBadges(); }
  function setFavs(favs) { state.favs = favs; save(KEYS.fav, favs); }
  function setSession(session) { state.session = session; save(KEYS.session, session); }
  function setOrders(orders) { state.orders = orders; save(KEYS.orders, orders); }

  // ---------- helpers ----------
  var $view = document.getElementById('view');
  var $title = document.getElementById('topbar-title');
  var $back = document.getElementById('topbar-back');
  var $toast = document.getElementById('toast');

  function esc(s) {
    return String(s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  function collectionOf(id) {
    for (var i = 0; i < D.COLLECTIONS.length; i++) if (D.COLLECTIONS[i].id === id) return D.COLLECTIONS[i];
    return null;
  }

  // line (sub-collection) of a collection, e.g. Moloka / Satura; null when the collection has no such line
  function lineOf(collection, id) {
    var lines = (collection && collection.lines) || [];
    for (var i = 0; i < lines.length; i++) if (lines[i].id === id) return lines[i];
    return null;
  }

  function isMetal(product) { return /Edelstahl|Titan/.test(product.material); }

  // tile backgrounds: soft warm tones, kept light (JASNO-1: FILIP 13:39, each tone halfway to white, same hue);
  // KONTRAST-1 (FILIP 2026-12-04 17:37): the darker tones 30% closer to white, the lighter ones 20%, never white
  var TONES = ['#f9f8f5', '#f7f6f3', '#fbfaf9', '#f5f3f0', '#f8f7f5'];
  // tile picture shapes; which one a tile gets = its place in the grid (S.tileShapes, STRONA-2), not its product
  var RATIOS = ['4 / 5', '1 / 1', '3 / 4', '5 / 4', '4 / 5', '1 / 1'];

  // style attribute that scales a photo shot with more margin to the frame size of the others (FOTO-2);
  // box = picture box aspect and fit as in app.css (.photo 4:3 cover, .gallery 1:1 contain, .swatch__pic 1:1 contain)
  // A cover box that would cut the frame off shows the whole photo instead (contain, MOLOKA-9; S.photoCutsFrame).
  function scaleAttr(product, box, cover) {
    var z = S.photoScale(product, box, cover);
    var style = (S.photoCutsFrame(product, box, cover) ? 'object-fit: contain; ' : '') + (Math.abs(z - 1) < 0.01 ? '' : 'scale: ' + z);
    return style ? ' style="' + style.trim() + '"' : '';
  }

  // small copy of a photo for tiles, the Neu strip, swatches and cart lines (MINI-1); the full photo when it has none
  function thumbSrc(photo) { return photo.thumb || photo.src; }

  // Tile/list picture: the colour's first real photo when it has one (its thumbnail; full = the full photo, product page),
  // otherwise the SVG drawing.
  function picture(product, colorKey, full) {
    var color = S.findColor(product, colorKey) || S.firstAvailableColor(product);
    if (color.photos && color.photos.length) {
      var photo = color.photos[0];
      return '<img class="frame photo" src="' + esc(full ? photo.src : thumbSrc(photo)) + '" alt="' + esc(photo.alt) + '"' + scaleAttr(product, 4 / 3, true) +
        ' loading="lazy" decoding="async">';
    }
    return F.frameSvg(product.shape, color.hex, { metal: isMetal(product), sun: product.sun });
  }

  // NEU / CLIP-ON badges over a picture (S.productBadges); nothing when the product has none
  function badges(product) {
    var list = S.productBadges(product);
    return list.length ? '<span class="tags">' + list.map(function (b) {
      return '<span class="tag' + (b.cls ? ' ' + b.cls : '') + '">' + esc(b.label) + '</span>';
    }).join('') + '</span>' : '';
  }

  // Product page: swipeable gallery with dots when the colour has photos, otherwise the drawing.
  function gallery(product, color) {
    var photos = color.photos || [];
    if (photos.length < 2) return picture(product, color.key, true);
    var scale = scaleAttr(product, 1, false);
    // each photo in its own clipping box: a scaled photo must not widen the scroll area
    return '<div class="gallery" id="gallery">' + photos.map(function (photo) {
      return '<div class="gallery__shot"><img src="' + esc(photo.src) + '" alt="' + esc(photo.alt) + '"' + scale + ' decoding="async"></div>';
    }).join('') + '</div>' +
      '<div class="gallery__dots">' + photos.map(function (photo, i) {
        return '<button data-shot="' + i + '" aria-label="Bild ' + (i + 1) + ' von ' + photos.length + '"></button>';
      }).join('') + '</div>' +
      // SWIPE-1 (FILIP 14:52): counter with the "Brillen-Kamera" in the CLIP-ON look; a click shows the next photo
      '<button class="counter" data-next aria-label="Nächstes Bild">' + cameraSvg() +
      '<span class="counter__text">' + S.photoCounter(0, photos.length) + '</span></button>';
  }

  // "Brillen-Kamera" (SWIPE-1, K2): a camera whose two lenses are spectacle glasses
  function cameraSvg() {
    return '<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">' +
      '<rect x="1.5" y="7" width="21" height="13" rx="2.5"/><path d="M16 7V5.2h3.5V7"/><rect x="4" y="9" width="2.4" height="1.2" rx=".4"/>' +
      '<circle cx="7.9" cy="14.6" r="3"/><circle cx="16.1" cy="14.6" r="3"/><path d="M10.9 14q1.1-1.3 2.2 0"/></svg>';
  }

  function heartSvg(filled) {
    return '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 20.5s-7.5-4.6-9.3-9.2C1.4 8 3.5 4.5 7 4.5c2 0 3.4 1.1 5 2.9 1.6-1.8 3-2.9 5-2.9 3.5 0 5.6 3.5 4.3 6.8-1.8 4.6-9.3 9.2-9.3 9.2z" ' +
      (filled ? 'fill="currentColor"' : 'fill="none"') + ' stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/></svg>';
  }

  function priceHtml(product) {
    if (S.canSeePrices(state.session)) {
      return '<span class="price">' + S.formatEUR(product.price) + '</span>';
    }
    return '<span class="price price--locked">Preis nach Anmeldung</span>';
  }

  var STOCK = {
    in: { label: 'Auf Lager', cls: 'ok' },
    low: { label: 'Nur noch wenige verfügbar', cls: 'low' },
    out: { label: 'Derzeit nicht verfügbar', cls: 'out' }
  };

  // ms: how long it stays (a longer text needs longer than the default)
  function toast(text, ms) {
    $toast.textContent = text;
    $toast.classList.add('show');
    clearTimeout(toast.timer);
    toast.timer = setTimeout(function () { $toast.classList.remove('show'); }, ms || 1800);
  }

  function updateBadges() {
    var n = S.cartCount(state.cart);
    var badge = document.getElementById('cart-badge');
    badge.textContent = n > 99 ? '99+' : String(n);
    badge.hidden = n === 0;
  }

  // every screen shows the full original logo on top (FILIP 2026-11-28); page names live in the view headings
  function setTop(backHref) {
    $title.innerHTML = '<img class="topbar__logo" src="img/iber-logo.svg" alt="iBer Eyewear &amp; Lenses Berlin">';
    $back.hidden = !backHref;
    $back.setAttribute('data-href', backHref || '');
  }

  function setTab(name) {
    var tabs = document.querySelectorAll('.tabbar a');
    for (var i = 0; i < tabs.length; i++) {
      tabs[i].classList.toggle('active', tabs[i].getAttribute('data-tab') === name);
    }
  }

  // ---------- tiles ----------
  // withColors (FARBEN-1): only the home feed shows the colour count next to the name; ratio = picture shape (RATIOS)
  function tile(product, index, withColors, ratio) {
    var fav = state.favs.indexOf(product.id) >= 0;
    var colors = withColors ? S.colorCountLabel(product) : '';
    var clip = S.clipSlidePhoto(product);
    return (
      '<article class="tile">' +
      '<a class="tile__img' + (clip ? ' tile__img--clip' : '') + '" href="#/p/' + product.id + '" style="aspect-ratio:' + ratio +
      ';background:' + TONES[index % TONES.length] + '">' + picture(product) + (clip ? clipPhoto(product, clip) : '') +
      badges(product) + '</a>' +
      '<button class="fav' + (fav ? ' on' : '') + '" data-fav="' + product.id + '" aria-label="Merken">' + heartSvg(fav) + '</button>' +
      '<a class="tile__meta" href="#/p/' + product.id + '">' +
      '<span class="tile__name">' + esc(product.name) +
      (colors ? ' <span class="tile__colors">- ' + esc(colors) + '</span>' : '') + '</span>' +
      '<span class="tile__sub">' + esc(collectionOf(product.collection).name) + ' · ' + priceHtml(product) + '</span>' +
      '</a></article>'
    );
  }

  // CLIP-2 (FILIP 2026-12-04 21:26/21:27): the clip photo a clip-on tile slides to, waiting beside the tile (app.css); same scale as
  // the first photo. Not lazy: off to the side it is clipped away, so a lazy image would only start loading when it slides in.
  // The link's first photo already names the model, so this one is decoration for a screen reader
  function clipPhoto(product, photo) {
    return '<img class="frame photo photo--clip" src="' + esc(thumbSrc(photo)) + '" alt="" aria-hidden="true"' +
      scaleAttr(product, 4 / 3, true) + ' decoding="async">';
  }

  // CLIP-2 on a phone (no hover, FILIP 21:27 "samo co 3 s"): every clip-on tile on screen shows its clip photo, then the frame
  // alone, by turns every 3 s - ONE timer for all of them, so they move together. It runs only while such a tile is on screen and
  // the page is visible; every render of a view starts again from scratch (old observer and timer gone). Reduced motion: none.
  var clipSlides = { io: null, timer: null, visible: [], on: false };
  function clipTick() {
    clipSlides.on = !clipSlides.on;
    clipSlides.visible.forEach(function (el) { el.classList.toggle('is-clip', clipSlides.on); });
  }
  function clipTimer() {
    var run = clipSlides.visible.length > 0 && !document.hidden;
    if (run && !clipSlides.timer) clipSlides.timer = setInterval(clipTick, 3000);
    if (!run && clipSlides.timer) { clearInterval(clipSlides.timer); clipSlides.timer = null; }
  }
  function startClipSlides() {
    if (clipSlides.io) clipSlides.io.disconnect();
    clipSlides.io = null;
    clipSlides.visible = [];
    clipSlides.on = false;
    clipTimer();
    if (!window.matchMedia || !window.IntersectionObserver) return;
    if (!matchMedia('(hover: none)').matches || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    var tiles = $view.querySelectorAll('.tile__img--clip');
    if (!tiles.length) return;
    clipSlides.io = new IntersectionObserver(function (entries) {
      entries.forEach(function (entry) {
        var at = clipSlides.visible.indexOf(entry.target);
        if (entry.isIntersecting && at < 0) clipSlides.visible.push(entry.target);
        if (!entry.isIntersecting && at >= 0) clipSlides.visible.splice(at, 1);
      });
      clipTimer();
    });
    [].forEach.call(tiles, function (el) { clipSlides.io.observe(el); });
  }
  document.addEventListener('visibilitychange', clipTimer);
  // on a computer the tile slides while the pointer is on it (app.css .hover-clip), unless the system asks for reduced motion
  var hoverClip = window.matchMedia && matchMedia('(hover: hover) and (prefers-reduced-motion: no-preference)');
  function setHoverClip() { document.documentElement.classList.toggle('hover-clip', Boolean(hoverClip && hoverClip.matches)); }
  setHoverClip();
  if (hoverClip && hoverClip.addEventListener) hoverClip.addEventListener('change', setHoverClip);

  // Mood card for a collection (dark, or light with dark text), mixed into the "Alle" feed: a drawn frame from
  // the collection, or the first product's photo when its models are real ones without a drawing.
  // A collection with moodPhotos (Moloka NOTO-1, Success and Bergman NOTO-2, Trunique NOTO-3, NCE NCE-1) shows a campaign photo as the whole card's background instead,
  // white text over a dark fade at the bottom; k = which card of this collection in the feed (next photo each time).
  function moodTile(collection, k) {
    var photo = S.moodPhoto(collection, k);
    if (photo) {
      return (
        '<a class="tile mood mood--photo" href="#/start?c=' + collection.id + '">' +
        '<img class="mood__photo" src="' + esc(photo) + '" alt="" loading="lazy" decoding="async">' +
        '<span class="mood__name">' + esc(collection.name) + '</span>' +
        '<span class="mood__line">' + esc(S.moodLine(collection, photo)) + '</span>' +
        '<span class="mood__cta">Kollektion ansehen →</span></a>'
      );
    }
    var own = D.PRODUCTS.filter(function (p) { return p.collection === collection.id; });
    var drawn = own.filter(function (p) { return p.shape; })[0];
    return (
      '<a class="tile mood' + (collection.light ? ' mood--light' : '') + '" href="#/start?c=' + collection.id + '" style="background:' + collection.tone + '">' +
      '<span class="mood__frame">' + (drawn
        ? F.frameSvg(drawn.shape, collection.light ? '#0b0b0b' : '#f3efe8', { metal: isMetal(drawn) })
        : picture(own[0])) + '</span>' +
      '<span class="mood__name">' + esc(collection.name) + '</span>' +
      '<span class="mood__line">' + esc(collection.tagline) + '</span>' +
      '<span class="mood__cta">Kollektion ansehen →</span></a>'
    );
  }

  // mood = { total, page } in "Alle" (brand cards of that page of the whole feed, STRONA-1), otherwise falsy = no cards
  function masonry(products, mood, withColors) {
    if (!products.length) {
      return '<p class="empty">Keine Fassungen gefunden.</p>';
    }
    var n = masonryCols();
    // the plan is made once (D21c / D27c: each call makes the pages before this one again)
    var plan = mood ? moodPlanFor(mood, n) : [];
    var moods = plan.map(function (m) { return moodTile(m.collection, m.k); });
    // products as { p, i } between the card strings, then each product tile with the shape of its cell
    var items = mixMoods(products.map(function (p, i) { return { p: p, i: i }; }), plan, moods);
    var shapes = S.tileShapes(items.map(isCardItem), n, RATIOS.length);
    var cells = items.map(function (x, cell) {
      return isCardItem(x) ? x : tile(x.p, x.i, withColors, RATIOS[shapes[cell]]);
    });
    return '<div class="masonry' + (moods.length ? ' masonry--mood' : '') + '" data-cols="' + n + '"' +
      (moods.length ? ' data-mood="' + mood.total + ',' + mood.page + '"' : '') + '>' + S.toColumns(cells, n).map(function (col) {
      return '<div class="masonry__col">' + col.join('') + '</div>';
    }).join('') + '</div>';
  }

  function isCardItem(x) { return typeof x === 'string'; }

  // column count of the feed = --cols in app.css (2 on a phone, 3 / 4 / 5 on wider screens, same breakpoints as before)
  function masonryCols() {
    var n = parseInt(getComputedStyle(document.documentElement).getPropertyValue('--cols'), 10);
    return n > 0 ? n : 2;
  }

  // Brand cards of "Alle" at random places (LOSOWO-1): one seed per page load, so a reload shuffles them and going
  // back to "Alle", to a page seen before or a resize keeps the same cards (the plan is made again for the new column count).
  var moodSeed = Math.floor(Math.random() * 4294967296);
  function moodPlanFor(mood, n) {
    return S.moodPagePlan(mood.total, mood.page, D.COLLECTIONS, n, moodSeed, D.FEED);
  }

  // products in order with the mood cards (moods[b] = card b of plan, from moodPlanFor) before their products
  function mixMoods(products, plan, moods) {
    if (!moods.length) return products;
    var at = {};
    plan.forEach(function (m, b) { at[m.before] = moods[b]; });
    var cells = [];
    products.forEach(function (p, i) {
      if (at[i]) cells.push(at[i]);
      cells.push(p);
    });
    return cells;
  }

  // a resize across a breakpoint lays the same tile elements out in the new column count (no re-render: search
  // field, scroll position and loaded photos stay); in "Alle" the brand cards move to the plan for that count, and every
  // product tile takes the shape of its new cell (STRONA-2)
  function isMoodEl(el) { return el.classList.contains('mood'); }
  function relayoutMasonry() {
    var n = masonryCols();
    [].forEach.call(document.querySelectorAll('.masonry'), function (m) {
      if (Number(m.getAttribute('data-cols')) === n) return;
      var cells = S.fromColumns([].map.call(m.children, function (col) { return [].slice.call(col.children); }));
      if (m.classList.contains('masonry--mood')) {
        var products = cells.filter(function (el) { return !isMoodEl(el); });
        var at = m.getAttribute('data-mood').split(',');
        cells = mixMoods(products, moodPlanFor({ total: Number(at[0]), page: Number(at[1]) }, n), cells.filter(isMoodEl));
      }
      var shapes = S.tileShapes(cells.map(isMoodEl), n, RATIOS.length);
      cells.forEach(function (el, cell) {
        if (shapes[cell] >= 0) el.querySelector('.tile__img').style.aspectRatio = RATIOS[shapes[cell]];
      });
      m.textContent = '';
      S.toColumns(cells, n).forEach(function (list) {
        var col = document.createElement('div');
        col.className = 'masonry__col';
        list.forEach(function (el) { col.appendChild(el); });
        m.appendChild(col);
      });
      m.setAttribute('data-cols', String(n));
    });
  }

  // Collection title in the hero: the brand logo when the collection has one, otherwise the name as text.
  function heroTitle(collection) {
    var logo = collection.logo;
    if (!logo) return esc(collection.name);
    return '<img class="hero__logo" src="' + esc(logo.src) + '" width="' + logo.width + '" height="' + logo.height +
      '" alt="' + esc(collection.name) + '">';
  }

  // ---------- views ----------
  function viewStart(params) {
    var c = params.c ? collectionOf(params.c) : null;
    var line = lineOf(c, params.l);
    setTop(null);
    setTab('start');
    var chips = '<a class="chip' + (!c ? ' on' : '') + '" href="#/start">Alle</a>' +
      D.COLLECTIONS.map(function (col) {
        return '<a class="chip' + (c && c.id === col.id ? ' on' : '') + '" href="#/start?c=' + col.id + '">' + esc(col.name) + '</a>';
      }).join('');

    // search + brand chips in one .finder box: stacked on a phone, one row on a computer (SZUKAJ-1)
    $view.innerHTML =
      '<div class="finder"><div class="searchbar"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="6.5" fill="none" stroke="currentColor" stroke-width="1.6"/><path d="M16 16l4.5 4.5" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg>' +
      '<input id="search" type="search" placeholder="Fassungen suchen …" value="' + esc(state.query) + '" autocomplete="off"></div>' +
      '<nav class="chips">' + chips + '</nav></div>' +
      (c
        ? '<section class="hero' + (c.logo ? ' hero--logo' : '') + (c.light ? ' hero--light' : '') + '" style="background:' + c.tone + '"><h1>' + heroTitle(c) + '</h1><p>' + esc(c.tagline) + '</p></section>' +
          lineChips(c, line)
        : '') +
      '<div id="neu-strip"></div>' +
      '<div id="feed"></div>';

    // STRONA-1: pages with the number in the address (p, Wstecz goes back a page); brand cards only in "Alle" without a
    // search, on the pages 1 .. D.FEED.moodPages. STRONA-2: D.FEED.perPage tiles a page, the brand cards included (S.feedPages)
    var base = '#/start' + (c ? '?c=' + c.id + (line ? '&l=' + line.id : '') : '');
    function feedList() {
      return S.filterProducts(D.PRODUCTS, c ? c.id : null, state.query, false, line ? line.id : null);
    }
    function withCards() { return !c && !state.query.trim(); }
    function feedPages(list) { return S.feedPages(list.length, withCards() ? D.COLLECTIONS : [], D.FEED); }
    var page = S.pageOf(params.p, feedPages(feedList()).length);
    function renderFeed() {
      var list = feedList();
      var showStrip = withCards();
      var all = feedPages(list);
      var pages = all.length;
      var shown = list.slice(all[page - 1].start, all[page - 1].start + all[page - 1].count);
      var mood = showStrip && { total: list.length, page: page };
      document.getElementById('neu-strip').innerHTML = showStrip ? neuStrip() : '';
      document.getElementById('feed').innerHTML =
        (c ? '<h2 class="section-title">' + (line ? esc(c.name) + ' · ' + esc(line.name) : 'Alle Modelle ' + esc(c.name)) +
          ' <span>(' + list.length + ')</span></h2>' : '') +
        masonry(shown, mood, true) + pager(page, pages, base);
      startClipSlides();
    }

    document.getElementById('search').addEventListener('input', function (e) {
      state.query = e.target.value;
      // another search = page 1 (address without p, no re-render of the view: the field keeps its focus)
      if (page !== 1) { page = 1; history.replaceState(history.state, '', base); }
      renderFeed();
    });
    renderFeed();
  }

  // "Zurück 1 2 3 … Weiter" under the grid, centred (FILIP 21:19); nothing with one page. base = the feed's address
  // without p, page 1 = base itself.
  function pageHref(base, p) {
    return p > 1 ? base + (base.indexOf('?') >= 0 ? '&' : '?') + 'p=' + p : base;
  }
  function pager(page, pages, base) {
    if (pages < 2) return '';
    function step(p, text, cls) {
      return p >= 1 && p <= pages
        ? '<a class="pager__step ' + cls + '" href="' + pageHref(base, p) + '" data-pager>' + text + '</a>'
        : '<span class="pager__step ' + cls + ' off" aria-disabled="true">' + text + '</span>';
    }
    return '<nav class="pager" aria-label="Seiten">' + step(page - 1, 'Zurück', 'pager__prev') +
      S.pageLinks(page, pages).map(function (p) {
        if (p === null) return '<span class="pager__gap">…</span>';
        if (p === page) return '<span class="pager__num on" aria-current="page">' + p + '</span>';
        return '<a class="pager__num" href="' + pageHref(base, p) + '" data-pager>' + p + '</a>';
      }).join('') + step(page + 1, 'Weiter', 'pager__next') + '</nav>';
  }

  // Second chip row under a brand's hero: the brand's lines (sub-collections), each one with its own feed.
  function lineChips(collection, line) {
    if (!collection.lines || !collection.lines.length) return '';
    var base = '#/start?c=' + collection.id;
    return '<nav class="chips chips--lines" aria-label="Linien ' + esc(collection.name) + '">' +
      '<a class="chip' + (!line ? ' on' : '') + '" href="' + base + '">Alle ' + esc(collection.name) + '</a>' +
      collection.lines.map(function (l) {
        return '<a class="chip' + (line && line.id === l.id ? ' on' : '') + '" href="' + base + '&l=' + l.id + '">' + esc(l.name) + '</a>';
      }).join('') + '</nav>';
  }

  function neuStrip() {
    var items = D.PRODUCTS.filter(function (p) { return p.isNew; }).slice(0, 8);
    return (
      '<section class="strip"><div class="strip__head"><h2 class="section-title">Neu bei iBer</h2><a href="#/neu">Alle Neuheiten</a></div>' +
      '<div class="strip__row">' +
      items.map(function (p, i) {
        return '<a class="strip__item" href="#/p/' + p.id + '" title="' + esc(p.name) + '"><span class="strip__img" style="background:' + TONES[(i + 2) % TONES.length] + '">' +
          picture(p) + '</span><span class="tile__name">' + esc(p.name) + '</span></a>';
      }).join('') +
      '</div></section>'
    );
  }

  function viewNeu() {
    setTop(null);
    setTab('neu');
    var list = S.filterProducts(D.PRODUCTS, null, '', true);
    $view.innerHTML =
      '<header class="page-head"><h1>Neu eingetroffen</h1><p>Die neuesten Fassungen aus allen Kollektionen – ' + list.length + ' Modelle.</p></header>' +
      masonry(list, false);
  }

  function viewProduct(id) {
    var product = S.findProduct(D.PRODUCTS, id);
    if (!product) { location.hash = '#/start'; return; }
    var collection = collectionOf(product.collection);
    var line = lineOf(collection, product.line);
    setTop('#/start?c=' + collection.id + (line ? '&l=' + line.id : ''));
    setTab('');
    var selected = S.firstAvailableColor(product).key;
    var shotIndex = 0; // gallery photo shown; kept when only the quantity changes
    var qty = 1;
    var priced = S.canSeePrices(state.session);
    var last = priced ? S.lastOrderOf(state.orders, product.id) : null;

    function render() {
      var color = S.findColor(product, selected);
      var stock = STOCK[color.stock];
      var fav = state.favs.indexOf(product.id) >= 0;
      $view.innerHTML =
        '<div class="pdp">' +
        '<div class="pdp__img' + (color.photos ? ' pdp__img--photos' : '') + '">' + gallery(product, color) +
        '<button class="fav fav--lg' + (fav ? ' on' : '') + '" data-fav="' + product.id + '" aria-label="Merken">' + heartSvg(fav) + '</button>' +
        badges(product) + '</div>' +
        '<div class="pdp__body">' +
        '<p class="eyebrow">' + esc(collection.name) + (line ? ' · ' + esc(line.name) : '') +
          (product.gender ? ' · ' + esc(product.gender) : '') + (S.sunLabel(product) ? ' · ' + S.sunLabel(product) : '') + '</p>' +
        '<h1>' + esc(product.name) + '</h1>' +
        '<div class="pdp__price">' + priceHtml(product) + (priced ? '<small>Großhandelspreis, netto zzgl. MwSt.</small>' : '') + '</div>' +
        '<h3>Farbe: <span>' + esc(color.name) + '</span></h3>' +
        '<div class="swatches' + (product.colors[0].photos ? ' swatches--photo' : '') + '">' + product.colors.map(function (c) {
          // a real colour shows its front photo in a square box (KOLORY-1, as woodyseyewear.com: FILIP 15:05),
          // there is no colour value from the manufacturer; a demo colour shows its hex dot
          if (c.photos) {
            return '<button class="swatch swatch--photo' + (c.key === selected ? ' on' : '') + (c.stock === 'out' ? ' swatch--out' : '') + '" data-color="' + c.key + '" aria-label="' + esc(c.name) + '">' +
              '<span class="swatch__pic"><img src="' + esc(thumbSrc(c.photos[0])) + '" alt=""' + scaleAttr(product, 1, false) +
              ' loading="lazy" decoding="async"></span><span>' + esc(c.name) + '</span></button>';
          }
          return '<button class="swatch' + (c.key === selected ? ' on' : '') + '" data-color="' + c.key + '" style="--c:' + c.hex + '" aria-label="' + esc(c.name) + '"></button>';
        }).join('') + '</div>' +
        '<p class="stock stock--' + stock.cls + '"><i></i>' + stock.label + '</p>' +
        '<dl class="specs">' +
        (product.size
          ? '<div><dt>Glasbreite</dt><dd>' + product.size.lens + ' mm</dd></div>' +
            '<div><dt>Steg</dt><dd>' + product.size.bridge + ' mm</dd></div>' +
            '<div><dt>Bügel</dt><dd>' + product.size.temple + ' mm</dd></div>'
          : '') +
        '<div><dt>Material</dt><dd>' + esc(product.material) + '</dd></div>' +
        S.extraSpecs(product).map(function (row) { return '<div><dt>' + esc(row.label) + '</dt><dd>' + esc(row.value) + '</dd></div>'; }).join('') +
        '</dl>' +
        (last ? '<p class="note">Zuletzt bestellt am ' + S.formatDate(last.date) + ' · ' + last.qty + ' Stk.</p>' : '') +
        '</div></div>' +
        '<div class="buybar">' +
        (priced
          ? '<div class="stepper"><button data-step="-1" aria-label="Weniger">−</button><span>' + qty + '</span><button data-step="1" aria-label="Mehr">+</button></div>' +
            '<button class="btn btn--primary" id="add"' + (color.stock === 'out' ? ' disabled' : '') + '>' +
            (color.stock === 'out' ? 'Nicht verfügbar' : 'In den Warenkorb') + '</button>'
          : '<a class="btn btn--primary btn--wide" href="#/konto">Anmelden für Preise &amp; Bestellung</a>') +
        '</div>';
      bindGallery();
    }

    // keeps the dots and the counter in step with swiping and restores the shown photo after a re-render;
    // the counter flashes only when the photo changes (FILIP 14:52), not on a re-render
    function bindGallery() {
      var g = document.getElementById('gallery');
      if (!g) return;
      var dots = $view.querySelectorAll('[data-shot]');
      var counter = $view.querySelector('.counter');
      function mark() {
        for (var i = 0; i < dots.length; i++) dots[i].classList.toggle('on', i === shotIndex);
        counter.querySelector('.counter__text').textContent = S.photoCounter(shotIndex, dots.length);
      }
      g.scrollLeft = shotIndex * g.clientWidth;
      mark();
      g.addEventListener('scroll', function () {
        var i = Math.round(g.scrollLeft / Math.max(1, g.clientWidth));
        if (i !== shotIndex) {
          shotIndex = i;
          mark();
          counter.classList.remove('flash');
          void counter.offsetWidth; // restart the animation on every change
          counter.classList.add('flash');
        }
      }, { passive: true });
    }

    $view.onclick = function (e) {
      var dot = e.target.closest('[data-shot]');
      var next = e.target.closest('[data-next]');
      if (dot || next) {
        var g = document.getElementById('gallery');
        var count = $view.querySelectorAll('[data-shot]').length;
        var to = dot ? Number(dot.getAttribute('data-shot')) : (shotIndex + 1) % count;
        g.scrollTo({ left: to * g.clientWidth, behavior: 'smooth' });
        return;
      }
      var sw = e.target.closest('[data-color]');
      if (sw) { selected = sw.getAttribute('data-color'); shotIndex = 0; render(); return; }
      var st = e.target.closest('[data-step]');
      if (st) { qty = Math.max(1, qty + Number(st.getAttribute('data-step'))); render(); return; }
      if (e.target.closest('#add')) {
        setCart(S.cartAdd(state.cart, { productId: product.id, color: selected, qty: qty }));
        toast(qty + ' × ' + product.name + ' im Warenkorb');
        qty = 1;
        render();
      }
    };
    render();
  }

  function viewFav() {
    setTop(null);
    setTab('fav');
    var list = state.favs.map(function (id) { return S.findProduct(D.PRODUCTS, id); }).filter(Boolean);
    if (!list.length) {
      $view.innerHTML = '<div class="empty-state">' + heartSvg(false) +
        '<h2>Noch keine Favoriten</h2><p>Tippen Sie auf das Herz, um Fassungen für Ihre nächste Bestellung zu merken.</p>' +
        '<a class="btn btn--primary" href="#/start">Fassungen entdecken</a></div>';
      return;
    }
    var priced = S.canSeePrices(state.session);
    $view.innerHTML =
      '<header class="page-head"><h1>Meine Favoriten</h1><p>' + list.length + ' gemerkte Fassungen für die nächste Bestellung.</p>' +
      (priced ? '<button class="btn btn--ghost" id="fav-all">Alle in den Warenkorb</button>' : '') + '</header>' +
      masonry(list, false);
    $view.onclick = function (e) {
      if (!e.target.closest('#fav-all')) return;
      var cart = state.cart;
      list.forEach(function (p) {
        var color = p.colors.filter(function (c) { return c.stock !== 'out'; })[0];
        if (color) cart = S.cartAdd(cart, { productId: p.id, color: color.key, qty: 1 });
      });
      setCart(cart);
      toast('Favoriten im Warenkorb');
    };
  }

  function needLogin(text) {
    $view.innerHTML = '<div class="empty-state"><svg viewBox="0 0 24 24" aria-hidden="true"><rect x="5" y="10.5" width="14" height="10" rx="2" fill="none" stroke="currentColor" stroke-width="1.6"/><path d="M8 10.5V8a4 4 0 018 0v2.5" fill="none" stroke="currentColor" stroke-width="1.6"/></svg>' +
      '<h2>Nur für Fachkunden</h2><p>' + text + '</p><a class="btn btn--primary" href="#/konto">Anmelden</a></div>';
  }

  function lineRow(item, actionHtml) {
    var p = S.findProduct(D.PRODUCTS, item.productId);
    if (!p) return '';
    var color = S.findColor(p, item.color) || p.colors[0];
    return (
      '<li class="line"><a class="line__img" href="#/p/' + p.id + '">' + picture(p, color.key) + '</a>' +
      '<div class="line__body"><a href="#/p/' + p.id + '" class="line__name">' + esc(p.name) + '</a>' +
      '<span class="line__sub">' + (color.hex ? '<i class="dot" style="background:' + color.hex + '"></i>' : '') + esc(color.name) + ' · ' + esc(collectionOf(p.collection).name) + '</span>' +
      actionHtml(p, color) + '</div></li>'
    );
  }

  function viewReorder() {
    setTop(null);
    setTab('nach');
    if (!S.canSeePrices(state.session)) {
      needLogin('Melden Sie sich an, um verkaufte Modelle mit einem Tipp nachzubestellen.');
      return;
    }
    var candidates = S.reorderCandidates(state.orders);
    var orders = S.ordersNewestFirst(state.orders);
    $view.innerHTML =
      '<header class="page-head"><h1>Nachbestellen</h1><p>Verkaufte Modelle schnell wieder auf Lager bringen.</p></header>' +
      '<ul class="lines">' + candidates.map(function (c) {
        return lineRow(c, function (p, color) {
          var out = color.stock === 'out';
          return '<span class="line__sub">Zuletzt ' + S.formatDate(c.lastDate) + ' · ' + c.lastQty + ' Stk.' +
            (c.timesOrdered > 1 ? ' · ' + c.timesOrdered + '× bestellt' : '') + '</span>' +
            '<div class="line__row">' + priceHtml(p) +
            '<button class="btn btn--small" data-re="' + p.id + '|' + color.key + '|' + c.lastQty + '"' + (out ? ' disabled' : '') + '>' +
            (out ? 'Nicht verfügbar' : '+ ' + c.lastQty + ' Stk.') + '</button></div>';
        });
      }).join('') + '</ul>' +
      '<h2 class="section-title pad">Letzte Bestellungen</h2>' +
      '<ul class="orders">' + orders.map(function (o) {
        var count = o.items.reduce(function (s, i) { return s + i.qty; }, 0);
        return '<li class="order"><div><strong>' + esc(o.id) + '</strong><span>' + S.formatDate(o.date) + ' · ' + count + ' Fassungen · ' +
          S.formatEUR(S.cartTotal(o.items, D.PRODUCTS)) + '</span></div>' +
          '<button class="btn btn--ghost btn--small" data-order="' + esc(o.id) + '">Wiederholen</button></li>';
      }).join('') + '</ul>';

    $view.onclick = function (e) {
      var re = e.target.closest('[data-re]');
      if (re) {
        var parts = re.getAttribute('data-re').split('|');
        setCart(S.cartAdd(state.cart, { productId: parts[0], color: parts[1], qty: Number(parts[2]) }));
        toast('Zum Warenkorb hinzugefügt');
        return;
      }
      var ob = e.target.closest('[data-order]');
      if (ob) {
        var order = state.orders.filter(function (o) { return o.id === ob.getAttribute('data-order'); })[0];
        var cart = state.cart;
        var skipped = 0;
        order.items.forEach(function (i) {
          var p = S.findProduct(D.PRODUCTS, i.productId);
          var color = p && S.findColor(p, i.color);
          if (!color || color.stock === 'out') { skipped++; return; }
          cart = S.cartAdd(cart, i);
        });
        setCart(cart);
        toast(skipped ? 'Bestellung übernommen, ' + skipped + ' Position(en) nicht verfügbar' : 'Bestellung in den Warenkorb übernommen');
      }
    };
  }

  // SALE-1 (FILIP 2026-11-29 20:50): the only red tab; discounted offers come later, until then an empty page
  function viewSale() {
    setTop(null);
    setTab('sale');
    $view.innerHTML = '<div class="empty-state empty-state--sale"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3.8 12.6V4.8a1 1 0 011-1h7.8l7.6 7.6a1 1 0 010 1.4l-7.8 7.8a1 1 0 01-1.4 0z" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/><circle cx="8.3" cy="8.3" r="1.5" fill="currentColor"/></svg>' +
      '<h2>Sale %</h2><p>Hier finden Sie bald rabattierte Angebote.</p>' +
      '<a class="btn btn--primary" href="#/start">Fassungen entdecken</a></div>';
  }

  function viewCart() {
    setTop(null);
    setTab('cart');
    if (!S.canSeePrices(state.session)) {
      needLogin('Bestellungen und Großhandelspreise sind nur für angemeldete Geschäftskunden sichtbar.');
      return;
    }
    if (!state.cart.length) {
      $view.innerHTML = '<div class="empty-state"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 8h12l-1 12H7L6 8z" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/><path d="M9 8V6.5a3 3 0 016 0V8" fill="none" stroke="currentColor" stroke-width="1.6"/></svg>' +
        '<h2>Ihr Warenkorb ist leer</h2><p>Stöbern Sie durch die Kollektionen oder bestellen Sie verkaufte Modelle nach.</p>' +
        '<a class="btn btn--primary" href="#/start">Fassungen entdecken</a> <a class="btn btn--ghost" href="#/nach">Nachbestellen</a></div>';
      return;
    }
    // D4: only orderable lines (colour not "out" now) are summed and sent; the others stay in the cart, marked
    var orderable = S.orderableLines(state.cart, D.PRODUCTS);
    var unavailable = S.cartCount(state.cart) - S.cartCount(orderable);
    var total = S.cartTotal(orderable, D.PRODUCTS);
    $view.innerHTML =
      '<header class="page-head"><h1>Warenkorb</h1><p>' + S.cartCount(state.cart) + ' Fassungen</p></header>' +
      '<ul class="lines">' + state.cart.map(function (item) {
        return lineRow(item, function (p, color) {
          var key = p.id + '|' + item.color;
          var out = color.stock === 'out';
          return '<div class="line__row"><div class="stepper stepper--small">' +
            '<button data-q="' + key + '|' + (item.qty - 1) + '" aria-label="Weniger">−</button><span>' + item.qty + '</span>' +
            '<button data-q="' + key + '|' + (item.qty + 1) + '" aria-label="Mehr"' + (out ? ' disabled' : '') + '>+</button></div>' +
            (out
              ? '<span class="stock stock--out"><i></i>' + STOCK.out.label + '</span>'
              : '<span class="price">' + S.formatEUR(S.cartTotal([item], D.PRODUCTS)) + '</span>') + '</div>';
        });
      }).join('') + '</ul>' +
      '<section class="summary">' +
      '<label class="field"><span>Kommission / Bemerkung</span><input id="note" type="text" placeholder="z. B. Schaufenster Dezember"></label>' +
      '<div class="summary__row"><span>Summe netto</span><strong>' + S.formatEUR(total) + '</strong></div>' +
      '<p class="muted">zzgl. MwSt. · Lieferung an ' + esc(state.session.company) + '</p>' +
      (unavailable ? '<p class="muted">' + unavailable + ' nicht verfügbare Fassung(en) werden nicht bestellt und bleiben im Warenkorb.</p>' : '') +
      '<button class="btn btn--primary btn--wide" id="checkout"' + (orderable.length ? '' : ' disabled') + '>Bestellung absenden</button></section>';

    $view.onclick = function (e) {
      var q = e.target.closest('[data-q]');
      if (q) {
        var parts = q.getAttribute('data-q').split('|');
        setCart(S.cartSetQty(state.cart, parts[0], parts[1], Number(parts[2])));
        viewCart();
        return;
      }
      if (e.target.closest('#checkout')) {
        // D4: stock is checked again at the moment of sending, not taken from the rendered page
        var items = S.orderableLines(state.cart, D.PRODUCTS);
        if (!items.length) { viewCart(); return; }
        var today = new Date();
        var iso = today.getFullYear() + '-' + String(today.getMonth() + 1).padStart(2, '0') + '-' + String(today.getDate()).padStart(2, '0');
        var order = { id: 'IB-' + String(Date.now()).slice(-6), date: iso, items: items, note: document.getElementById('note').value };
        setOrders(state.orders.concat([order]));
        setCart(state.cart.filter(function (line) { return items.indexOf(line) < 0; }));
        location.hash = '#/danke/' + order.id;
      }
    };
  }

  function viewThanks(orderId) {
    setTop(null);
    setTab('');
    $view.innerHTML = '<div class="empty-state"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9" fill="none" stroke="currentColor" stroke-width="1.6"/><path d="M8 12.5l2.8 2.8L16.5 9.5" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>' +
      '<h2>Vielen Dank!</h2><p>Ihre Bestellung <strong>' + esc(orderId) + '</strong> ist bei uns eingegangen.<br>(Prototyp – es wurde nichts versendet.)</p>' +
      '<a class="btn btn--primary" href="#/start">Weiter stöbern</a></div>';
  }

  function viewAccount() {
    setTop(null);
    setTab('');
    if (S.canSeePrices(state.session)) {
      $view.innerHTML = '<div class="account"><p class="eyebrow">Angemeldet als</p><h1>' + esc(state.session.company) + '</h1>' +
        '<p class="muted">Kundennummer ' + esc(state.session.customerNo) + ' · ' + esc(state.session.city) + '</p>' +
        '<a class="btn btn--ghost btn--wide" href="#/nach">Bestellhistorie &amp; Nachbestellen</a>' +
        '<button class="btn btn--ghost btn--wide" id="logout">Abmelden</button></div>';
      document.getElementById('logout').onclick = function () {
        setSession(null);
        toast('Abgemeldet');
        location.hash = '#/start';
      };
      return;
    }
    $view.innerHTML = '<form class="account" id="login">' +
      '<h1>Anmelden</h1>' +
      '<p class="muted">Großhandelspreise und Bestellungen sind nur für registrierte Optiker sichtbar.</p>' +
      '<label class="field"><span>Kundennummer</span><input name="no" inputmode="numeric" value="' + D.DEMO_CUSTOMER.customerNo + '" required></label>' +
      '<label class="field"><span>Passwort</span><input name="pw" type="password" value="demo" required></label>' +
      '<button class="btn btn--primary btn--wide" type="submit">Anmelden</button>' +
      '<p class="muted small">Prototyp: Demo-Anmeldung, es wird nichts geprüft oder übertragen.</p></form>';
    document.getElementById('login').onsubmit = function (e) {
      e.preventDefault();
      var no = e.target.elements.no.value.trim();
      setSession({ customerNo: no || D.DEMO_CUSTOMER.customerNo, company: D.DEMO_CUSTOMER.company, city: D.DEMO_CUSTOMER.city });
      toast('Willkommen zurück');
      S.canGoBack(depth) ? history.back() : (location.hash = '#/start');
    };
  }

  // ---------- global events ----------
  document.addEventListener('click', function (e) {
    var fav = e.target.closest('[data-fav]');
    if (fav) {
      e.preventDefault();
      e.stopPropagation();
      var id = fav.getAttribute('data-fav');
      setFavs(S.toggleFav(state.favs, id));
      var on = state.favs.indexOf(id) >= 0;
      fav.classList.toggle('on', on);
      fav.innerHTML = heartSvg(on);
      toast(on ? 'In Favoriten gemerkt' : 'Aus Favoriten entfernt');
    }
  }, true);

  // D1: back only to an entry of this app (store.js routeDepth), else the fallback route of the screen (data-href)
  $back.addEventListener('click', function () {
    var href = $back.getAttribute('data-href');
    if (S.canGoBack(depth)) history.back();
    else location.hash = href;
  });

  // ---------- router ----------
  function route() {
    depth = S.routeDepth(history.state, depth);
    if (!history.state || history.state.depth !== depth) history.replaceState({ depth: depth }, '');
    $view.onclick = null;
    var hash = location.hash.replace(/^#/, '') || '/start';
    var qs = hash.split('?');
    var parts = qs[0].split('/').filter(Boolean);
    var params = {};
    (qs[1] || '').split('&').forEach(function (kv) {
      if (!kv) return;
      var pair = kv.split('=');
      params[decodeURIComponent(pair[0])] = decodeURIComponent(pair[1] || '');
    });
    switch (parts[0]) {
      case 'neu': viewNeu(); break;
      case 'p': viewProduct(parts[1]); break;
      case 'fav': viewFav(); break;
      case 'nach': viewReorder(); break;
      case 'sale': viewSale(); break;
      case 'cart': viewCart(); break;
      case 'konto': viewAccount(); break;
      case 'danke': viewThanks(parts[1] || ''); break;
      default: viewStart(params);
    }
    startClipSlides();
    // a page link under the grid goes to the top of the grid (STRONA-1), every other change to the top of the page
    var feed = toFeed && document.getElementById('feed');
    toFeed = false;
    if (feed) feed.scrollIntoView();
    else window.scrollTo(0, 0);
  }

  // D38a: app entries behind the current history entry (-1 = nothing routed yet), set by route() and popstate; the
  // browser's back / forward between two entries with the same hash fires popstate but no hashchange
  var depth = -1;
  window.addEventListener('popstate', function () { depth = S.restoredDepth(history.state, depth); });
  var toFeed = false;
  document.addEventListener('click', function (e) {
    // a page number opened in a new tab / window (D27b) changes nothing here: the next route would scroll to the grid
    if (e.target.closest('[data-pager]') && S.sameTabClick(e)) toFeed = true;
  }, true);

  // D19c: a cart / favourites saved by an older version can hold models no longer in the catalogue - drop them once
  // here (the badge then counts what the cart shows) and say so after the splash, instead of losing them silently
  var keptCart = S.knownLines(state.cart, D.PRODUCTS);
  var keptFavs = S.knownFavs(state.favs, D.PRODUCTS);
  var dropped = (state.cart.length - keptCart.length) + (state.favs.length - keptFavs.length);
  if (keptCart.length !== state.cart.length) setCart(keptCart);
  if (keptFavs.length !== state.favs.length) setFavs(keptFavs);
  if (dropped) setTimeout(function () { toast(S.droppedNotice(dropped), 5000); }, 1700);

  window.addEventListener('hashchange', route);
  window.addEventListener('resize', relayoutMasonry);
  updateBadges();
  route();

  // ---------- splash ----------
  var splash = document.getElementById('splash');
  function hideSplash() { splash.classList.add('gone'); setTimeout(function () { splash.remove(); }, 600); }
  splash.addEventListener('click', hideSplash);
  setTimeout(hideSplash, 1600);

  // ---------- PWA: offline shell (service workers need http(s), so not when opened as a file) ----------
  if ('serviceWorker' in navigator && /^https?:$/.test(location.protocol)) {
    window.addEventListener('load', function () {
      navigator.serviceWorker.register('sw.js').catch(function () { /* app works without offline cache */ });
    });
  }
})();
