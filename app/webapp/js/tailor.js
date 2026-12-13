/* Smart Cloth Pattern Cutter - tailor pattern drafting.
   Drafts the real cutting shapes a Pakistani tailor uses (all inches, seam / hem allowances included):
     Kurta (men):    front (neck curve, placket slit, shoulder slope, armhole, side slits), back, 2 sleeves
                     (cap curve, taper to wrist, cuff opening), 2 cuffs, 2 collar bands (ban), 2 placket strips
                     (bain patti), 2 side-pocket bags
     Qameez (women): shaped front (deep round neck, bust dart, waist and hip shaping, side slits), back,
                     2 sleeves (cap curve to sleeve opening, hem), front and back neck facings
     Shalwar:        2 leg panels (nefa casing at the top, taper to paincha), 2 kalis, 2 paincha (bottom bands)
   Piece coordinates: x runs along the garment length (= along the cloth length, straight grain), y across.
   Every piece also has "marks" (grain line, fold lines, slits, darts, notches) for drawing and the PDF.
   These are standard drafting proportions - a tailor should still check them before real cutting. */
(function (root) {
  'use strict';
  var C = root.SCPC;
  function r4(v) { return Math.round(v * 10000) / 10000; }

  /* extra measurements tailors take (blank = estimated from chest) */
  var EXTRA = {
    armhole: { min: 12, max: 30, help: 'Round the arm hole: over the shoulder tip and under the arm.', est: function (m, g) { return q(m.chest * (g === 'kurta' ? 0.45 : 0.43) + 0.5); } },
    bicep: { min: 8, max: 24, help: 'Round the fullest part of the upper arm.', est: function (m, g) { return q(m.chest * (g === 'kurta' ? 0.32 : 0.3) + 1.75); } },
    wrist: { min: 5, max: 20, help: 'Kurta: round the wrist (for the cuff). Qameez: the sleeve opening you want (mohri).', est: function (m, g) { return q(g === 'kurta' ? m.chest * 0.2 + 1.25 : m.chest * 0.22 + 2.5); } }
  };
  function q(v) { return Math.round(v * 4) / 4; }
  var EXTRA_FOR = { kurta: ['armhole', 'bicep', 'wrist'], qameez: ['armhole', 'bicep', 'wrist'], shalwar: [] };

  /* ---------- curve helpers (u = across from centre, v = down from the neck point) ---------- */
  function cubic(p0, p1, p2, p3, n) {
    var out = [];
    for (var i = 1; i <= n; i++) {
      var t = i / n, a = (1 - t) * (1 - t) * (1 - t), b = 3 * (1 - t) * (1 - t) * t, c = 3 * (1 - t) * t * t, d = t * t * t;
      out.push([a * p0[0] + b * p1[0] + c * p2[0] + d * p3[0], a * p0[1] + b * p1[1] + c * p2[1] + d * p3[1]]);
    }
    return out;
  }
  function catmull(pts, n) { // smooth curve through points (excludes the first point)
    var out = [];
    for (var i = 0; i < pts.length - 1; i++) {
      var p0 = pts[Math.max(0, i - 1)], p1 = pts[i], p2 = pts[i + 1], p3 = pts[Math.min(pts.length - 1, i + 2)];
      for (var k = 1; k <= n; k++) {
        var t = k / n, t2 = t * t, t3 = t2 * t;
        out.push([0, 1].map(function (j) { return 0.5 * (2 * p1[j] + (-p0[j] + p2[j]) * t + (2 * p0[j] - 5 * p1[j] + 4 * p2[j] - p3[j]) * t2 + (-p0[j] + 3 * p1[j] - 3 * p2[j] + p3[j]) * t3); }));
      }
    }
    return out;
  }
  function arc(cx, cy, rx, ry, a0, a1, n) { var out = []; for (var i = 0; i <= n; i++) { var a = a0 + (a1 - a0) * i / n; out.push([cx + rx * Math.cos(a), cy + ry * Math.sin(a)]); } return out; }

  // right half (u >= 0) from centre-top to centre-bottom -> full symmetric outline
  function mirrorFull(right) {
    var left = right.slice(1, right.length - 1).map(function (p) { return [-p[0], p[1]]; }).reverse();
    return right.concat(left);
  }
  // (u, v) draft -> piece coordinates (x = v along the length, y = across), shifted to start at 0
  function toPiece(outline, marks) {
    var pts = outline.map(function (p) { return [p[1], p[0]]; });
    var b = C.bbox(pts);
    var f = function (p) { return [r4(p[1] - b.x), r4(p[0] - b.y)]; };
    return {
      polygon: outline.map(f),
      marks: (marks || []).map(function (m) { return { kind: m.kind, pts: m.pts.map(f) }; })
    };
  }
  function grainMark(len, u, v0) { return { kind: 'grain', pts: [[u, v0], [u, v0 + len]] }; }

  /* ---------- body panels (front / back) ---------- */
  function bodyPanel(o) {
    // o: hw (half chest incl. seam), tip (shoulder tip u), sd (shoulder drop), nw, nd (neck half width / depth, cut line),
    //    ad (armhole depth from the neck point), hollow (armhole scoop), side: list of [u, v] below the underarm, Lc (cut length)
    var right = [[0, o.nd]];
    right = right.concat(cubic([0, o.nd], [o.nw * 0.55, o.nd], [o.nw, o.nd * 0.5], [o.nw, 0], 10));
    right.push([o.tip, o.sd]);
    right = right.concat(cubic([o.tip, o.sd], [o.tip - o.hollow, o.sd + (o.ad - o.sd) * 0.5], [o.tip + (o.hw - o.tip) * 0.15, o.ad], [o.hw, o.ad], 12));
    right = right.concat(o.side);
    right.push([0, o.Lc]);
    return mirrorFull(right);
  }

  function draftKurtaOrQameez(g, m, a) {
    var s = a.seam, hm = a.hem, E = a.ease, men = g === 'kurta';
    var chestPanel = m.chest / 2 + E + (men ? 0 : 0.5);          // full front width at the chest (stitch)
    var hw = chestPanel / 2 + s;
    var tip = m.shoulder / 2 + s, sd = men ? 1.75 : 1.5;
    var nwStitch = m.neck / 6 + (men ? 0.25 : 0.75);
    var ndFront = men ? m.neck / 6 + 0.5 : m.neck / 6 + 3;
    var ndBack = men ? 0.75 : 1.5;
    var nw = Math.max(1, nwStitch - s);
    var ad = m.armhole / 2 + s + (men ? 0.75 : 0.5);
    var Lc = m.length + hm + s;
    var hipU = Math.max(hw, m.hip / 4 + E / 2 + s + 0.5);
    var side, slitStart, marks = [];
    if (men) {
      slitStart = Math.max(ad + 4, Lc - Math.min(11, m.length * 0.27));
      var hemU = hipU + 0.5;
      side = [[hw, ad + 0.5], [hipU, slitStart], [hemU, Lc]];
    } else {
      var vw = Math.min(ad + 7, Lc - 6), vh = Math.min(vw + 7.5, Lc - 3);
      var wU = Math.min(hw, Math.max(m.waist / 4 + E / 2 + 0.5 + s, hw - 2.5));
      var hU = Math.max(wU, m.hip / 4 + E / 2 + 0.5 + s);
      slitStart = Math.min(Lc - 2, vh + 0.5);
      side = catmull([[hw, ad], [hw - 0.1, ad + 1.5], [wU, vw], [hU, vh]], 4).concat([[hU, slitStart], [hU + 0.75, Lc]]);
    }
    var sideHem = side[side.length - 1][0];
    var common = function (nd, hollow) { return bodyPanel({ hw: hw, tip: tip, sd: sd, nw: nw, nd: Math.max(0.4, nd - s), ad: ad, hollow: hollow, side: side, Lc: Lc }); };
    var slitMarks = [{ kind: 'slit', pts: [[sideHem - 0.6, slitStart], [sideHem + 0.2, slitStart]] }, { kind: 'slit', pts: [[-sideHem + 0.6, slitStart], [-sideHem - 0.2, slitStart]] }];
    var frontMarks = [grainMark(Lc * 0.4, 0, Lc * 0.42)].concat(slitMarks);
    var plL = 9;
    if (men) frontMarks.push({ kind: 'slit', pts: [[0, ndFront - s], [0, ndFront - s + plL]] });
    else frontMarks.push({ kind: 'dart', pts: [[hw - 0.05, ad + 1], [hw - 3.75, ad + 1.9], [hw - 0.05, ad + 2.4]] });
    frontMarks.push({ kind: 'notch', pts: [[hw - 0.4, ad], [hw + 0.1, ad]] });

    var pieces = [];
    var front = toPiece(common(ndFront, men ? 0.55 : 0.6), frontMarks);
    var back = toPiece(common(ndBack, 0.3), [grainMark(Lc * 0.4, 0, Lc * 0.42)].concat(slitMarks));
    pieces.push(P('front', 'Front panel', 1, front));
    pieces.push(P('back', 'Back panel', 1, back));

    // sleeve
    var capH = m.armhole / 3 - (men ? 0.25 : 0);
    var BW = m.bicep + (men ? 2 : 1.5) + 2 * s;
    var cuffH = 2.5;
    var WB = Math.min(BW - 1, m.wrist + (men ? 2.5 : 1) + 2 * s);
    var SL = men ? m.sleeve - cuffH + 2 * s : m.sleeve + 1 + s;
    SL = Math.max(SL, capH + 2);
    var c = BW / 2;
    var sl = [[0, capH]];  // stored as [u (across), v (along)] like the body
    sl = sl.concat(cubic([0, capH], [BW * 0.18, capH * 0.85], [c - BW * 0.2, 0], [c, 0], 10));
    sl = sl.concat(cubic([c, 0], [c + BW * 0.2, 0], [BW - BW * 0.18, capH * 0.85], [BW, capH], 10));
    sl.push([c + WB / 2, SL]); sl.push([c - WB / 2, SL]);
    var sleeveMarks = [grainMark(SL * 0.45, c, capH + 1), { kind: 'notch', pts: [[c, 0], [c, 0.5]] }];
    if (men) sleeveMarks.push({ kind: 'slit', pts: [[c + WB * 0.25, SL], [c + WB * 0.25, SL - 4]] });
    else sleeveMarks.push({ kind: 'fold', pts: [[c - WB / 2 + 0.05, SL - 1], [c + WB / 2 - 0.05, SL - 1]] });
    var sleeve = toPiece(sl, sleeveMarks);
    pieces.push(P('sleeve', 'Sleeve', 2, sleeve));

    if (men) {
      var cuffL = m.wrist + 1.5 + 2 * s, cuffCut = 2 * cuffH + 2 * s;
      pieces.push(P('cuff', 'Cuff', 2, rectPiece(cuffL, cuffCut, [{ kind: 'fold', pts: [[0, cuffCut / 2], [cuffL, cuffCut / 2]] }])));
      // collar band: rounded front ends
      var bandL = m.neck + 1 + 2 * s, bandH = 1.5 + 2 * s, r = 0.75, band = [];
      band.push([0, bandH]); band.push([bandL, bandH]);
      band = band.concat(arc(bandL - r, r, r, r, 0, -Math.PI / 2, 6));
      band = band.concat(arc(r, r, r, r, -Math.PI / 2, -Math.PI, 6));
      pieces.push(P('collar', 'Collar band', 2, { polygon: band.map(function (p) { return [r4(p[0]), r4(p[1])]; }), marks: [{ kind: 'notch', pts: [[bandL / 2, bandH], [bandL / 2, bandH - 0.4]] }] }));
      var plW = 2 * 1.25 + 2 * s, plLen = plL + 1.5;
      pieces.push(P('placket', 'Placket strip', 2, rectPiece(plLen, plW, [{ kind: 'fold', pts: [[0, plW / 2], [plLen, plW / 2]] }])));
      var pk = [[0, 0], [0, 7.5], [6.25, 7.5]].concat(arc(6.25, 3.75, 3.75, 3.75, Math.PI / 2, -Math.PI / 2, 12).slice(1));
      pieces.push(P('pocket', 'Side pocket bag', 2, { polygon: pk.map(function (p) { return [r4(p[0]), r4(p[1])]; }), marks: [] }));
    } else {
      // neck facings follow the neckline, 2.5 in wide
      ['front', 'back'].forEach(function (which) {
        var nd = Math.max(0.4, (which === 'front' ? ndFront : ndBack) - s), w = 2.5;
        var inner = [[-nw, 0]].concat(cubic([-nw, 0], [-nw, nd * 0.5], [-nw * 0.55, nd], [0, nd], 8), cubic([0, nd], [nw * 0.55, nd], [nw, nd * 0.5], [nw, 0], 8));
        var ow = nw + w, od = nd + w;
        var outer = [[ow, 0]].concat(cubic([ow, 0], [ow, od * 0.5], [ow * 0.55, od], [0, od], 8), cubic([0, od], [-ow * 0.55, od], [-ow, od * 0.5], [-ow, 0], 8));
        pieces.push(P('facing_' + which, (which === 'front' ? 'Front' : 'Back') + ' neck facing', 1, toPiece(inner.concat(outer), [])));
      });
    }
    return pieces;
  }

  function draftShalwar(m, a) {
    var s = a.seam, pH = 2.5, nefa = 2.5;
    var H = m.shalwar_length - pH + nefa + s;
    var TW = m.hip / 2 + 8 + 2 * s;
    var BWd = Math.min(TW, m.bottom_width * 2 + 6 + 2 * s);
    var leg = { polygon: [[0, 0], [H, 0], [H, r4(BWd)], [0, r4(TW)]].map(function (p) { return [r4(p[0]), r4(p[1])]; }),
      marks: [{ kind: 'fold', pts: [[nefa, 0], [nefa, TW - (TW - BWd) * nefa / H]] }, { kind: 'grain', pts: [[H * 0.3, BWd * 0.4], [H * 0.7, BWd * 0.4]] }] };
    var B = m.hip / 3 + 2 * s, KH = m.shalwar_length * 0.55, tipW = 1.5;
    var kali = { polygon: [[0, 0], [KH, B / 2 - tipW / 2], [KH, B / 2 + tipW / 2], [0, B]].map(function (p) { return [r4(p[0]), r4(p[1])]; }),
      marks: [{ kind: 'grain', pts: [[KH * 0.2, B / 2], [KH * 0.7, B / 2]] }] };
    var pL = m.bottom_width * 2 + 2 * s, pC = 2 * pH + 2 * s;
    return [P('leg', 'Leg panel', 2, leg), P('kali', 'Kali (crotch piece)', 2, kali), P('paincha', 'Paincha (bottom band)', 2, rectPiece(pL, pC, [{ kind: 'fold', pts: [[0, pC / 2], [pL, pC / 2]] }]))];
  }

  function rectPiece(L, W, marks) { return { polygon: [[0, 0], [r4(L), 0], [r4(L), r4(W)], [0, r4(W)]], marks: marks || [] }; }
  function P(key, name, qty, geo) { return { key: key, name: name, qty: qty, polygon: geo.polygon, marks: geo.marks }; }

  /* public: full measurement list for a garment (template list + tailor extras) */
  function fields(templates, g) {
    var tpl = templates.templates.filter(function (t) { return t.key === g; })[0];
    return tpl.measurements.concat(EXTRA_FOR[g] || []);
  }
  function estimate(g, m, f) { return EXTRA[f] && m.chest ? EXTRA[f].est(m, g) : null; }
  function withEstimates(g, meas) {
    var m = {}; Object.keys(meas).forEach(function (k) { m[k] = Number(meas[k]); });
    (EXTRA_FOR[g] || []).forEach(function (f) { if (meas[f] === undefined || meas[f] === '' || isNaN(Number(meas[f]))) m[f] = estimate(g, m, f); });
    return m;
  }
  function validateExtras(g, meas) {
    var errs = {};
    (EXTRA_FOR[g] || []).forEach(function (f) {
      var v = meas[f]; if (v === undefined || v === '') return;
      v = Number(v); if (isNaN(v)) errs[f] = 'Must be a number'; else if (v < EXTRA[f].min || v > EXTRA[f].max) errs[f] = 'Must be between ' + EXTRA[f].min + ' and ' + EXTRA[f].max + ' in';
    });
    var m = withEstimates(g, meas);
    if (!errs.wrist && m.wrist && m.bicep && m.wrist > m.bicep) errs.wrist = 'Wrist cannot be bigger than the bicep';
    if (!errs.armhole && m.armhole && m.chest && m.armhole > m.chest * 0.65) errs.armhole = 'Arm hole looks too big for this chest';
    return errs;
  }

  function draft(templates, g, meas, allow) {
    var a = {}; Object.keys(templates.defaults).forEach(function (k) { a[k] = Number(allow && allow[k] !== '' && allow[k] != null ? allow[k] : templates.defaults[k]); });
    var m = withEstimates(g, meas);
    fields(templates, g).forEach(function (f) { if (m[f] == null || isNaN(m[f])) throw new Error('Missing measurement: ' + f); });
    var list = g === 'shalwar' ? draftShalwar(m, a) : draftKurtaOrQameez(g, m, a);
    var out = [];
    list.forEach(function (pc) {
      for (var c = 1; c <= pc.qty; c++) {
        var poly = pc.polygon, marks = pc.marks;
        if (c % 2 === 0 && (pc.key === 'sleeve' || pc.key === 'leg' || pc.key === 'pocket')) { // left / right pair: mirror copy
          var b = C.bbox(poly);
          poly = poly.map(function (p) { return [p[0], r4(b.h - p[1])]; }).reverse();
          marks = marks.map(function (mk) { return { kind: mk.kind, pts: mk.pts.map(function (p) { return [p[0], r4(b.h - p[1])]; }) }; });
        }
        var bb = C.bbox(poly);
        out.push({ id: pc.key + '_' + c, key: pc.key, name: pc.name, copy: c, polygon: poly, marks: marks,
          width: r4(bb.w), height: r4(bb.h), area: r4(C.polyArea(poly)), rotations: [0, 180, 90] });
      }
    });
    return { pieces: out, measurements: m, allowances: a };
  }

  root.SCPCTailor = { draft: draft, fields: fields, estimate: estimate, withEstimates: withEstimates, validateExtras: validateExtras, EXTRA: EXTRA };
})(typeof window !== 'undefined' ? window : globalThis);
