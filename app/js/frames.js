/* Placeholder product imagery: an SVG drawing of the frame shape in the chosen colour.
 * Replaced by real collection photos in the target version. */
(function (root) {
  'use strict';

  // Left lens outline in a 200x84 box; the right lens is the same path mirrored.
  var LENS = {
    round: 'M30 44 a28 28 0 1 0 56 0 a28 28 0 1 0 -56 0 Z',
    square: 'M38 20 H80 Q88 20 88 28 V58 Q88 68 78 68 H40 Q30 68 30 58 V28 Q30 20 38 20 Z',
    panto: 'M32 24 Q58 16 86 24 Q90 52 74 66 Q58 72 42 66 Q28 54 32 24 Z',
    cateye: 'M24 20 Q52 18 86 26 Q90 52 74 64 Q58 72 42 64 Q30 54 24 20 Z',
    pilot: 'M30 24 Q58 18 86 24 Q90 46 72 64 Q56 74 42 64 Q28 50 30 24 Z'
  };

  function frameSvg(shape, hex, opts) {
    opts = opts || {};
    var d = LENS[shape] || LENS.round;
    var thin = opts.metal ? 3 : 5.5;
    var lensFill = opts.sun ? '#1c1c1c' : '#ffffff';
    var lensOpacity = opts.sun ? 0.82 : 0.35;
    return (
      '<svg class="frame" viewBox="0 0 200 84" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">' +
      '<g fill="' + lensFill + '" fill-opacity="' + lensOpacity + '" stroke="' + hex + '" stroke-width="' + thin + '" stroke-linejoin="round">' +
      '<path d="' + d + '"/>' +
      '<path d="' + d + '" transform="translate(200 0) scale(-1 1)"/>' +
      '</g>' +
      '<g fill="none" stroke="' + hex + '" stroke-width="' + thin + '" stroke-linecap="round">' +
      '<path d="M86 36 Q100 27 114 36"/>' +
      '<path d="M31 30 L12 26"/><path d="M169 30 L188 26"/>' +
      '</g>' +
      '</svg>'
    );
  }

  var api = { frameSvg: frameSvg, SHAPES: Object.keys(LENS) };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.IberFrames = api;
})(this);
