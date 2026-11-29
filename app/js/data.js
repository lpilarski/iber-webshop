/* Demo catalogue for the iBer Eyewear B2B prototype.
 * All models, prices, dimensions and stock levels are PLACEHOLDERS until the real
 * collection data (and photos) are delivered. Prices are wholesale, net, in EUR.
 * Exception: MM2629 C6 is a real model with real photos (its price and stock are still demo values). */
(function (root) {
  'use strict';

  var COLLECTIONS = [
    // logo: brand artwork from FILIP, shown on the collection's hero (Moloka, Success: PNG as delivered; Bergman: SVG
    // converted 1:1 from bergman_logo_black.eps; NCE, Trunique: SVG converted 1:1 from FILIP's PDFs, 2026-11-29;
    // SVG width/height = viewBox x 10, only the aspect ratio matters);
    // light: the tone is a light colour, so hero and mood card use dark text (Moloka on white, FILIP's photo 2026-11-29;
    // every brand logo so far is dark or coloured artwork on white, so every collection with a logo is light)
    { id: 'moloka', name: 'Moloka', tagline: 'Wir treiben es bunt!', tone: '#ffffff', light: true,
      logo: { src: 'img/moloka-logo.png', width: 1119, height: 349 } },
    { id: 'success', name: 'Success', tagline: 'Kinderfassungen – flexibel und robust', tone: '#ffffff', light: true,
      logo: { src: 'img/success-logo.png', width: 2172, height: 724 } },
    { id: 'bergman', name: 'Bergman', tagline: 'Klare Linien, feiner Edelstahl', tone: '#ffffff', light: true,
      logo: { src: 'img/bergman-logo.svg', width: 1935, height: 915 } },
    { id: 'trunique', name: 'Trunique', tagline: 'Charakterstarke Formen', tone: '#ffffff', light: true,
      logo: { src: 'img/trunique-logo.svg', width: 4349, height: 690 } },
    { id: 'nce', name: 'NCE', tagline: 'Titan und Leichtigkeit', tone: '#ffffff', light: true,
      logo: { src: 'img/nce-logo.svg', width: 5372, height: 882 } }
  ];

  var C = {
    black: { name: 'Schwarz', hex: '#141414' },
    havana: { name: 'Havanna', hex: '#6b3f22' },
    crystal: { name: 'Kristall', hex: '#c9ccc9' },
    gold: { name: 'Gold', hex: '#b8975a' },
    silver: { name: 'Silber', hex: '#9da3a8' },
    olive: { name: 'Oliv', hex: '#4b5233' },
    burgundy: { name: 'Bordeaux', hex: '#5e1f2a' },
    navy: { name: 'Marine', hex: '#23324a' },
    rose: { name: 'Rosé', hex: '#c98f8a' },
    honey: { name: 'Honig', hex: '#b07a3a' },
    sky: { name: 'Hellblau', hex: '#6f9cc4' },
    gunmetal: { name: 'Anthrazit', hex: '#4a4d52' },
    // real colour code of a real model (MM2629): cream leopard acetate on a blue metal front
    c6: { name: 'C6', hex: '#d9cfbd' }
  };

  // stock: one entry per colour: 'in' = auf Lager, 'low' = wenige verfügbar, 'out' = nicht verfügbar
  // size: [lens, bridge, temple] in mm, or null while the real measurements are not known (no specs shown)
  function p(id, collection, name, shape, colors, stock, size, material, price, isNew, sun) {
    return {
      id: id,
      collection: collection,
      name: name,
      shape: shape,
      colors: colors.map(function (key, i) {
        return { key: key, name: C[key].name, hex: C[key].hex, stock: stock[i] };
      }),
      size: size ? { lens: size[0], bridge: size[1], temple: size[2] } : null,
      material: material,
      price: price,
      isNew: !!isNew,
      sun: !!sun
    };
  }

  // Real product photos for one colour (the first one is the picture on tiles and in lists);
  // colours without photos keep the SVG drawing.
  function withPhotos(product, colorKey, photos) {
    product.colors.forEach(function (c) {
      if (c.key === colorKey) c.photos = photos;
    });
    return product;
  }

  function shot(file, view) {
    return { src: 'img/products/' + file, alt: view };
  }

  var PRODUCTS = [
    // FILIP 2026-11-28/29: first real model with photos, shown first; name written as FILIP chose (P8: "SATURA MM2629 C6",
    // the colour code C6 is part of the name and also stays under "Farbe"), measurements from FILIP. Price is a demo value (D2).
    withPhotos(p('mm-2629', 'moloka', 'SATURA MM2629 C6', 'round', ['c6'], ['in'], [51, 20, 140], 'Acetat / Metall', 59.9, true), 'c6', [
      shot('mm2629-c6-front.jpg', 'SATURA MM2629 C6 – Vorderansicht'),
      shot('mm2629-c6-links.jpg', 'SATURA MM2629 C6 – Ansicht links'),
      shot('mm2629-c6-rechts.jpg', 'SATURA MM2629 C6 – Ansicht rechts')
    ]),

    p('mk-101', 'moloka', 'MK 101 Lena', 'panto', ['havana', 'black', 'crystal'], ['in', 'in', 'low'], [49, 20, 145], 'Acetat', 54.9, true),
    p('mk-102', 'moloka', 'MK 102 Ida', 'cateye', ['black', 'burgundy', 'havana'], ['in', 'low', 'in'], [52, 17, 140], 'Acetat', 57.9, true),
    p('mk-103', 'moloka', 'MK 103 Jonas', 'square', ['black', 'havana', 'olive'], ['in', 'in', 'out'], [53, 19, 145], 'Acetat', 54.9),
    p('mk-104', 'moloka', 'MK 104 Mira', 'round', ['crystal', 'rose', 'havana'], ['low', 'in', 'in'], [47, 21, 140], 'Acetat', 52.9),
    p('mk-105', 'moloka', 'MK 105 Sol', 'cateye', ['black', 'havana'], ['in', 'in'], [54, 18, 145], 'Acetat', 59.9, true, true),

    p('sx-201', 'success', 'SX 201 Pia', 'round', ['rose', 'sky', 'crystal'], ['in', 'in', 'in'], [42, 16, 125], 'TR90, flexibel', 32.9, true),
    p('sx-202', 'success', 'SX 202 Leo', 'square', ['navy', 'black', 'olive'], ['in', 'low', 'in'], [44, 16, 130], 'TR90, flexibel', 32.9),
    p('sx-203', 'success', 'SX 203 Emma', 'panto', ['honey', 'rose'], ['in', 'out'], [43, 17, 125], 'Acetat', 36.9),
    p('sx-204', 'success', 'SX 204 Finn', 'square', ['sky', 'gunmetal'], ['low', 'in'], [46, 15, 130], 'TR90, flexibel', 34.9, true),

    p('bg-301', 'bergman', 'BG 301 Arne', 'round', ['gold', 'silver', 'gunmetal'], ['in', 'in', 'low'], [49, 21, 145], 'Edelstahl', 44.9),
    p('bg-302', 'bergman', 'BG 302 Liv', 'pilot', ['gold', 'silver'], ['in', 'in'], [55, 16, 145], 'Edelstahl', 46.9, true),
    p('bg-303', 'bergman', 'BG 303 Nils', 'square', ['gunmetal', 'black', 'gold'], ['in', 'low', 'in'], [54, 18, 145], 'Edelstahl', 44.9),
    p('bg-304', 'bergman', 'BG 304 Saga', 'panto', ['silver', 'rose'], ['out', 'in'], [50, 19, 140], 'Edelstahl', 42.9),

    p('tq-401', 'trunique', 'TQ 401 Vera', 'cateye', ['burgundy', 'black', 'honey'], ['in', 'in', 'low'], [53, 16, 140], 'Acetat', 64.9, true),
    p('tq-402', 'trunique', 'TQ 402 Otto', 'square', ['olive', 'havana', 'black'], ['low', 'in', 'in'], [55, 18, 145], 'Acetat', 62.9),
    p('tq-403', 'trunique', 'TQ 403 Romy', 'round', ['honey', 'navy'], ['in', 'in'], [48, 22, 145], 'Acetat', 59.9),
    p('tq-404', 'trunique', 'TQ 404 Kai', 'pilot', ['black', 'havana'], ['in', 'out'], [57, 15, 145], 'Acetat', 66.9, false, true),

    p('nc-501', 'nce', 'NCE 501 Titan', 'round', ['gold', 'gunmetal', 'silver'], ['in', 'in', 'in'], [48, 21, 145], 'Titan', 79.9, true),
    p('nc-502', 'nce', 'NCE 502 Air', 'square', ['silver', 'black'], ['in', 'low'], [52, 18, 145], 'Titan, randlos', 84.9),
    p('nc-503', 'nce', 'NCE 503 Line', 'panto', ['gunmetal', 'gold'], ['low', 'in'], [50, 20, 140], 'Titan', 79.9),
    p('nc-504', 'nce', 'NCE 504 Aero', 'pilot', ['gold', 'gunmetal'], ['in', 'in'], [56, 16, 145], 'Titan', 89.9, true, true)
  ];

  // Seeded order history of the demo customer (feeds "Nachbestellen").
  var SEED_ORDERS = [
    {
      id: 'IB-240871',
      date: '2026-10-14',
      items: [
        { productId: 'mk-101', color: 'havana', qty: 2 },
        { productId: 'bg-301', color: 'gold', qty: 1 },
        { productId: 'sx-201', color: 'rose', qty: 3 }
      ]
    },
    {
      id: 'IB-251203',
      date: '2026-11-06',
      items: [
        { productId: 'mk-101', color: 'black', qty: 2 },
        { productId: 'nc-501', color: 'gunmetal', qty: 1 },
        { productId: 'tq-402', color: 'havana', qty: 2 }
      ]
    }
  ];

  var DEMO_CUSTOMER = { company: 'Optik Muster GmbH (Demo)', customerNo: '10042', city: 'Berlin' };

  var api = { COLLECTIONS: COLLECTIONS, PRODUCTS: PRODUCTS, SEED_ORDERS: SEED_ORDERS, DEMO_CUSTOMER: DEMO_CUSTOMER };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.IberData = api;
})(this);
