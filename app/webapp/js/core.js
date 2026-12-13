/* Smart Cloth Pattern Cutter - core engine (no DOM). Works in browsers, Android WebView and Node. */
(function (root) {
  'use strict';

  /* ---------- 1. Safe formula evaluator (templates.json) ---------- */
  var FUNCS = { min: Math.min, max: Math.max, abs: Math.abs, round: Math.round, sqrt: Math.sqrt };

  function tokenize(src) {
    var t = [], i = 0, s = String(src);
    while (i < s.length) {
      var c = s[i];
      if (/\s/.test(c)) { i++; continue; }
      if (/[0-9.]/.test(c)) { var j = i; while (j < s.length && /[0-9.]/.test(s[j])) j++; t.push({ k: 'n', v: parseFloat(s.slice(i, j)) }); i = j; continue; }
      if (/[A-Za-z_]/.test(c)) { var k = i; while (k < s.length && /[A-Za-z_0-9]/.test(s[k])) k++; t.push({ k: 'id', v: s.slice(i, k) }); i = k; continue; }
      if ('+-*/(),'.indexOf(c) >= 0) { t.push({ k: c }); i++; continue; }
      throw new Error('Bad character "' + c + '" in formula: ' + s);
    }
    return t;
  }

  function evaluate(src, scope) {
    var t = tokenize(src), p = 0;
    function peek() { return t[p] ? t[p].k : null; }
    function eat(k) { if (peek() !== k) throw new Error('Expected ' + k + ' in formula: ' + src); return t[p++]; }
    function expr() { var v = term(); while (peek() === '+' || peek() === '-') { var o = t[p++].k; var r = term(); v = o === '+' ? v + r : v - r; } return v; }
    function term() { var v = unary(); while (peek() === '*' || peek() === '/') { var o = t[p++].k; var r = unary(); v = o === '*' ? v * r : v / r; } return v; }
    function unary() { if (peek() === '-') { p++; return -unary(); } if (peek() === '+') { p++; return unary(); } return atom(); }
    function atom() {
      var tok = t[p];
      if (!tok) throw new Error('Unexpected end of formula: ' + src);
      if (tok.k === 'n') { p++; return tok.v; }
      if (tok.k === '(') { p++; var v = expr(); eat(')'); return v; }
      if (tok.k === 'id') {
        p++;
        if (peek() === '(') {
          if (!FUNCS[tok.v]) throw new Error('Unknown function ' + tok.v);
          p++; var args = [];
          if (peek() !== ')') { args.push(expr()); while (peek() === ',') { p++; args.push(expr()); } }
          eat(')');
          return FUNCS[tok.v].apply(null, args);
        }
        if (!(tok.v in scope)) throw new Error('Unknown name "' + tok.v + '" in formula: ' + src);
        return scope[tok.v];
      }
      throw new Error('Unexpected "' + tok.k + '" in formula: ' + src);
    }
    var v = expr();
    if (p !== t.length) throw new Error('Extra text in formula: ' + src);
    if (!isFinite(v)) throw new Error('Formula gave no number: ' + src);
    return v;
  }

  function r2(v) { return Math.round(v * 100) / 100; }
  function r4(v) { return Math.round(v * 10000) / 10000; }

  /* ---------- 2. Geometry ---------- */
  function polyArea(pts) {
    var a = 0;
    for (var i = 0; i < pts.length; i++) { var p = pts[i], q = pts[(i + 1) % pts.length]; a += p[0] * q[1] - q[0] * p[1]; }
    return Math.abs(a) / 2;
  }
  function bbox(pts) {
    var x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    pts.forEach(function (p) { x0 = Math.min(x0, p[0]); y0 = Math.min(y0, p[1]); x1 = Math.max(x1, p[0]); y1 = Math.max(y1, p[1]); });
    return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
  }
  function normalize(pts) { var b = bbox(pts); return pts.map(function (p) { return [p[0] - b.x, p[1] - b.y]; }); }
  function rotatePts(pts, deg) {
    var d = ((deg % 360) + 360) % 360, out;
    if (d === 0) out = pts.map(function (p) { return [p[0], p[1]]; });
    else if (d === 90) out = pts.map(function (p) { return [-p[1], p[0]]; });
    else if (d === 180) out = pts.map(function (p) { return [-p[0], -p[1]]; });
    else if (d === 270) out = pts.map(function (p) { return [p[1], -p[0]]; });
    else { var r = d * Math.PI / 180, c = Math.cos(r), s = Math.sin(r); out = pts.map(function (p) { return [p[0] * c - p[1] * s, p[0] * s + p[1] * c]; }); }
    return normalize(out);
  }
  function translate(pts, dx, dy) { return pts.map(function (p) { return [p[0] + dx, p[1] + dy]; }); }

  // Separating-axis test for convex polygons. Touching edges do not count as overlap.
  function convexOverlap(a, b, eps) {
    eps = eps === undefined ? 1e-6 : eps;
    var polys = [a, b];
    for (var k = 0; k < 2; k++) {
      var P = polys[k];
      for (var i = 0; i < P.length; i++) {
        var p = P[i], q = P[(i + 1) % P.length];
        var nx = q[1] - p[1], ny = p[0] - q[0];
        var len = Math.hypot(nx, ny); if (len < 1e-12) continue; nx /= len; ny /= len;
        var a0 = Infinity, a1 = -Infinity, b0 = Infinity, b1 = -Infinity;
        a.forEach(function (v) { var d = v[0] * nx + v[1] * ny; a0 = Math.min(a0, d); a1 = Math.max(a1, d); });
        b.forEach(function (v) { var d = v[0] * nx + v[1] * ny; b0 = Math.min(b0, d); b1 = Math.max(b1, d); });
        if (a1 <= b0 + eps || b1 <= a0 + eps) return false;
      }
    }
    return true;
  }
  // Works for any simple polygon (concave too): edges cross, or a point of one lies inside the other.
  function pointInPoly(pt, poly) {
    var inside = false;
    for (var i = 0, j = poly.length - 1; i < poly.length; j = i++) {
      var a = poly[i], b = poly[j];
      if ((a[1] > pt[1]) !== (b[1] > pt[1]) && pt[0] < (b[0] - a[0]) * (pt[1] - a[1]) / (b[1] - a[1]) + a[0]) inside = !inside;
    }
    return inside;
  }
  function distToSeg(p, a, b) { var dx = b[0] - a[0], dy = b[1] - a[1], l = dx * dx + dy * dy, t = l ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / l)) : 0; return Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy); }
  function onBoundary(p, poly, eps) { for (var i = 0; i < poly.length; i++) if (distToSeg(p, poly[i], poly[(i + 1) % poly.length]) <= eps) return true; return false; }
  function polyOverlap(A, B, eps) {
    eps = eps === undefined ? 1e-3 : eps;
    var a = bbox(A), b = bbox(B);
    if (a.x + a.w <= b.x + eps || b.x + b.w <= a.x + eps || a.y + a.h <= b.y + eps || b.y + b.h <= a.y + eps) return false;
    for (var i = 0; i < A.length; i++) {
      var p1 = A[i], p2 = A[(i + 1) % A.length];
      for (var j = 0; j < B.length; j++) {
        var q1 = B[j], q2 = B[(j + 1) % B.length];
        var d1 = cross(q1, q2, p1), d2 = cross(q1, q2, p2), d3 = cross(p1, p2, q1), d4 = cross(p1, p2, q2);
        var l1 = Math.hypot(q2[0] - q1[0], q2[1] - q1[1]) || 1, l2 = Math.hypot(p2[0] - p1[0], p2[1] - p1[1]) || 1;
        if (((d1 / l1 > eps && d2 / l1 < -eps) || (d1 / l1 < -eps && d2 / l1 > eps)) && ((d3 / l2 > eps && d4 / l2 < -eps) || (d3 / l2 < -eps && d4 / l2 > eps))) return true;
      }
    }
    var test = function (P, Q) { for (var k = 0; k < P.length; k++) { var m = [(P[k][0] + P[(k + 1) % P.length][0]) / 2, (P[k][1] + P[(k + 1) % P.length][1]) / 2]; if (!onBoundary(P[k], Q, eps) && pointInPoly(P[k], Q)) return true; if (!onBoundary(m, Q, eps) && pointInPoly(m, Q)) return true; } return false; };
    return test(A, B) || test(B, A);
  }
  function cross(o, a, b) { return (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]); }

  function rawRotate(pts, deg) {
    var d = ((deg % 360) + 360) % 360;
    return pts.map(function (p) { return d === 90 ? [-p[1], p[0]] : d === 180 ? [-p[0], -p[1]] : d === 270 ? [p[1], -p[0]] : [p[0], p[1]]; });
  }
  // A piece turned by rot and moved so its bounding box starts at (x, y). Marks follow the same move.
  function placePiece(piece, rot, x, y) {
    var rp = rawRotate(piece.polygon, rot), b = bbox(rp), dx = x - b.x, dy = y - b.y;
    var mv = function (p) { return [p[0] + dx, p[1] + dy]; };
    return { polygon: rp.map(mv), marks: (piece.marks || []).map(function (m) { return { kind: m.kind, pts: rawRotate(m.pts, rot).map(mv) }; }) };
  }

  function insideRect(pts, L, W, eps) {
    eps = eps || 1e-6;
    return pts.every(function (p) { return p[0] >= -eps && p[1] >= -eps && p[0] <= L + eps && p[1] <= W + eps; });
  }

  /* ---------- 3. Pattern pieces from templates.json ---------- */
  function buildPieces(templates, templateKey, measurements, allowances) {
    var tpl = templates.templates.filter(function (t) { return t.key === templateKey; })[0];
    if (!tpl) throw new Error('Unknown garment ' + templateKey);
    var base = {};
    Object.keys(templates.defaults).forEach(function (k) { base[k] = templates.defaults[k]; });
    Object.keys(allowances || {}).forEach(function (k) { if (allowances[k] !== '' && allowances[k] != null) base[k] = Number(allowances[k]); });
    tpl.measurements.forEach(function (m) {
      if (measurements[m] === undefined || measurements[m] === '' || isNaN(Number(measurements[m]))) throw new Error('Missing measurement: ' + m);
      base[m] = Number(measurements[m]);
    });
    var out = [];
    tpl.pieces.forEach(function (pc) {
      var scope = Object.assign({}, base);
      Object.keys(pc.vars).forEach(function (v) { scope[v] = evaluate(pc.vars[v], scope); });
      var poly = pc.polygon.map(function (xy) { return [r4(evaluate(xy[0], scope)), r4(evaluate(xy[1], scope))]; });
      for (var c = 1; c <= pc.qty; c++) {
        var pts = poly.map(function (p) { return [p[0], p[1]]; });
        if (pc.mirror && c % 2 === 0) { var b = bbox(pts); pts = pts.map(function (p) { return [p[0], r4(b.h - p[1])]; }).reverse(); pts = normalize(pts); }
        var bb = bbox(pts);
        out.push({
          id: pc.key + '_' + c, key: pc.key, name: pc.name, copy: c,
          polygon: pts, width: r4(bb.w), height: r4(bb.h), area: r4(polyArea(pts)),
          rotations: (pc.rotations_deg || [0]).slice()
        });
      }
    });
    return { template: tpl, pieces: out };
  }

  function validateMeasurements(templates, templateKey, measurements) {
    var tpl = templates.templates.filter(function (t) { return t.key === templateKey; })[0];
    var errs = {};
    tpl.measurements.forEach(function (m) {
      var rng = templates.measurement_ranges[m], v = measurements[m];
      if (v === undefined || v === '' || v === null) { errs[m] = 'Required'; return; }
      v = Number(v);
      if (isNaN(v)) errs[m] = 'Must be a number';
      else if (rng && (v < rng.min || v > rng.max)) errs[m] = 'Must be between ' + rng.min + ' and ' + rng.max + ' in';
    });
    // sensible links between fields
    if (!errs.chest && !errs.neck && measurements.neck && measurements.chest && Number(measurements.neck) > Number(measurements.chest) * 0.6)
      errs.neck = 'Neck looks too big for this chest (max ' + r2(Number(measurements.chest) * 0.6) + ' in)';
    if (!errs.waist && !errs.hip && measurements.waist && measurements.hip && Number(measurements.waist) > Number(measurements.hip) + 12)
      errs.waist = 'Waist is much bigger than hip - please re-measure';
    return errs;
  }

  function validateAllowances(templates, a) {
    var errs = {};
    Object.keys(templates.allowance_ranges).forEach(function (k) {
      var r = templates.allowance_ranges[k], v = Number(a[k]);
      if (a[k] === '' || isNaN(v)) errs[k] = 'Must be a number';
      else if (v < r[0] || v > r[1]) errs[k] = 'Must be between ' + r[0] + ' and ' + r[1] + ' in';
    });
    return errs;
  }

  /* ---------- 4. Nesting: bottom-left-fill, largest first, many orders ---------- */
  // Cloth: x along length L, y across width W. A placed piece is its rotated polygon translated to (x, y).
  function variantsOf(piece) {
    var seen = {}, list = [];
    piece.rotations.concat([270]).forEach(function (r) {
      if (r === 270 && piece.rotations.indexOf(90) < 0) return;
      var pts = rotatePts(piece.polygon, r), b = bbox(pts);
      var key = r2(b.w) + 'x' + r2(b.h) + ':' + pts.map(function (p) { return r2(p[0]) + ',' + r2(p[1]); }).join(';');
      if (seen[key]) return; seen[key] = 1;
      list.push({ rot: r, pts: pts, w: b.w, h: b.h });
    });
    return list;
  }

  function placeOrder(order, L, W, gap) {
    var placed = [], unplaced = [];
    order.forEach(function (pc) {
      var best = null;
      var cands = [[0, 0]];
      placed.forEach(function (q) { cands.push([q.bx + q.bw + gap, q.by]); cands.push([q.bx, q.by + q.bh + gap]); cands.push([q.bx + q.bw + gap, 0]); cands.push([0, q.by + q.bh + gap]); });
      pc._variants.forEach(function (v) {
        cands.forEach(function (c) {
          var x = c[0], y = c[1];
          if (x + v.w > L + 1e-9 || y + v.h > W + 1e-9) return;
          // slide down (towards y=0) and left (towards x=0) while free
          var moved = true, guard = 0;
          while (moved && guard++ < 50) {
            moved = false;
            var ny = maxBlockY(placed, x, v.w, y, gap); if (ny < y - 1e-9) { y = ny; moved = true; }
            var nx = maxBlockX(placed, y, v.h, x, gap); if (nx < x - 1e-9) { x = nx; moved = true; }
          }
          if (collidesBox(placed, x, y, v.w, v.h, gap)) return;
          var score = (x + v.w) * 1000 + y; // keep the used length short, then fill across the width
          if (!best || score < best.score - 1e-9) best = { score: score, x: x, y: y, v: v };
        });
      });
      if (best) placed.push({ piece: pc, rot: best.v.rot, x: r2(best.x), y: r2(best.y), bx: best.x, by: best.y, bw: best.v.w, bh: best.v.h, pts: translate(best.v.pts, best.x, best.y) });
      else unplaced.push(pc);
    });
    return { placed: placed, unplaced: unplaced };
  }
  function overlap1(a0, a1, b0, b1) { return a0 < b1 - 1e-9 && b0 < a1 - 1e-9; }
  function maxBlockY(placed, x, w, y, gap) { // lowest y we can slide down to
    var lim = 0;
    placed.forEach(function (q) { if (overlap1(x, x + w, q.bx - gap, q.bx + q.bw + gap) && q.by + q.bh + gap <= y + 1e-9) lim = Math.max(lim, q.by + q.bh + gap); });
    return lim;
  }
  function maxBlockX(placed, y, h, x, gap) {
    var lim = 0;
    placed.forEach(function (q) { if (overlap1(y, y + h, q.by - gap, q.by + q.bh + gap) && q.bx + q.bw + gap <= x + 1e-9) lim = Math.max(lim, q.bx + q.bw + gap); });
    return lim;
  }
  function collidesBox(placed, x, y, w, h, gap) {
    return placed.some(function (q) { return overlap1(x, x + w, q.bx - gap, q.bx + q.bw + gap) && overlap1(y, y + h, q.by - gap, q.by + q.bh + gap); });
  }

  function mulberry32(a) { return function () { a |= 0; a = a + 0x6D2B79F5 | 0; var t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }

  function nest(pieces, L, W, opts) {
    opts = opts || {};
    var gap = opts.gap === undefined ? 0 : opts.gap, tries = opts.tries || 60;
    var t0 = Date.now();
    var items = pieces.map(function (p) { var c = Object.assign({}, p); c._variants = variantsOf(p); return c; });
    var piecesArea = items.reduce(function (s, p) { return s + p.area; }, 0);
    var clothArea = L * W;
    var orders = [];
    var by = function (f) { return items.slice().sort(function (a, b) { return f(b) - f(a); }); };
    orders.push(by(function (p) { return p.area; }));
    orders.push(by(function (p) { return Math.max(p.width, p.height); }));
    orders.push(by(function (p) { return p.width * p.height; }));
    orders.push(by(function (p) { return Math.min(p.width, p.height); }));
    var rnd = mulberry32(opts.seed || 7);
    while (orders.length < tries) {
      var o = orders[0].slice();
      for (var s = 0; s < 3; s++) { var i = Math.floor(rnd() * o.length), j = Math.floor(rnd() * o.length); var t = o[i]; o[i] = o[j]; o[j] = t; }
      orders.push(o);
    }
    var best = null, triedCount = 0;
    orders.forEach(function (o) {
      triedCount++;
      var res = placeOrder(o, L, W, gap);
      var usedLen = res.placed.reduce(function (m, q) { return Math.max(m, q.bx + q.bw); }, 0);
      var score = res.unplaced.length * 1e6 + usedLen;
      if (!best || score < best.score) { best = res; best.score = score; best.usedLen = usedLen; }
    });
    var placedArea = best.placed.reduce(function (s, q) { return s + q.piece.area; }, 0);
    return {
      cloth: { length: L, width: W, area: r2(clothArea) },
      placements: best.placed.map(function (q) { var g = placePiece(q.piece, q.rot, q.bx, q.by); return { id: q.piece.id, key: q.piece.key, name: q.piece.name, rot: q.rot, x: r4(q.bx), y: r4(q.by), polygon: g.polygon.map(function (p) { return [r4(p[0]), r4(p[1])]; }), marks: g.marks, area: q.piece.area }; }),
      unplaced: best.unplaced.map(function (p) { return p.id; }),
      piecesArea: r2(piecesArea),
      utilizationPct: r2(placedArea / clothArea * 100),
      bestPossiblePct: r2(piecesArea / clothArea * 100),
      usedLength: r2(best.usedLen),
      tooSmallByArea: piecesArea > clothArea,
      ordersTried: triedCount,
      overlaps: countOverlaps(best.placed.map(function (q) { return q.pts; })),
      ms: Date.now() - t0
    };
  }

  function countOverlaps(polys) {
    var n = 0;
    for (var i = 0; i < polys.length; i++) for (var j = i + 1; j < polys.length; j++) if (polyOverlap(polys[i], polys[j], 1e-3)) n++;
    return n;
  }

  /* ---------- 5. Homography (4 points) ---------- */
  function solve(A, b) { // Gaussian elimination
    var n = b.length, M = A.map(function (r, i) { return r.concat([b[i]]); });
    for (var c = 0; c < n; c++) {
      var piv = c; for (var r = c + 1; r < n; r++) if (Math.abs(M[r][c]) > Math.abs(M[piv][c])) piv = r;
      var tmp = M[c]; M[c] = M[piv]; M[piv] = tmp;
      if (Math.abs(M[c][c]) < 1e-12) throw new Error('Corners are in a line - move them apart');
      for (var r2_ = c + 1; r2_ < n; r2_++) { var f = M[r2_][c] / M[c][c]; for (var k = c; k <= n; k++) M[r2_][k] -= f * M[c][k]; }
    }
    var x = new Array(n);
    for (var i = n - 1; i >= 0; i--) { var s = M[i][n]; for (var j = i + 1; j < n; j++) s -= M[i][j] * x[j]; x[i] = s / M[i][i]; }
    return x;
  }
  function homography(src, dst) {
    var A = [], b = [];
    for (var i = 0; i < 4; i++) {
      var x = src[i][0], y = src[i][1], u = dst[i][0], v = dst[i][1];
      A.push([x, y, 1, 0, 0, 0, -u * x, -u * y]); b.push(u);
      A.push([0, 0, 0, x, y, 1, -v * x, -v * y]); b.push(v);
    }
    var h = solve(A, b);
    return [[h[0], h[1], h[2]], [h[3], h[4], h[5]], [h[6], h[7], 1]];
  }
  function applyH(H, p) { var w = H[2][0] * p[0] + H[2][1] * p[1] + H[2][2]; return [(H[0][0] * p[0] + H[0][1] * p[1] + H[0][2]) / w, (H[1][0] * p[0] + H[1][1] * p[1] + H[1][2]) / w]; }

  // Order 4 points: top-left, top-right, bottom-right, bottom-left
  function orderCorners(pts) {
    var cx = 0, cy = 0; pts.forEach(function (p) { cx += p[0] / 4; cy += p[1] / 4; });
    var s = pts.slice().sort(function (a, b) { return Math.atan2(a[1] - cy, a[0] - cx) - Math.atan2(b[1] - cy, b[0] - cx); });
    var start = 0, bestSum = Infinity;
    s.forEach(function (p, i) { if (p[0] + p[1] < bestSum) { bestSum = p[0] + p[1]; start = i; } });
    return [0, 1, 2, 3].map(function (k) { return s[(start + k) % 4]; });
  }
  function isConvexQuad(q) {
    var sign = 0;
    for (var i = 0; i < 4; i++) {
      var a = q[i], b = q[(i + 1) % 4], c = q[(i + 2) % 4];
      var cr = (b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0]);
      if (Math.abs(cr) < 1e-9) return false;
      if (!sign) sign = Math.sign(cr); else if (Math.sign(cr) !== sign) return false;
    }
    return true;
  }
  // Rough length:width ratio of the cloth from its photo outline (mean of opposite sides).
  function quadAspect(q) {
    var d = function (a, b) { return Math.hypot(a[0] - b[0], a[1] - b[1]); };
    var top = d(q[0], q[1]), bottom = d(q[3], q[2]), left = d(q[0], q[3]), right = d(q[1], q[2]);
    var h = (top + bottom) / 2, v = (left + right) / 2;
    return { horiz: h, vert: v, ratio: Math.max(h, v) / Math.min(h, v), longIsHoriz: h >= v };
  }
  function checkTypedSize(q, typedL, typedW, tol) {
    tol = tol || 0.12;
    var a = quadAspect(q), typed = Math.max(typedL, typedW) / Math.min(typedL, typedW);
    var diff = Math.abs(typed - a.ratio) / a.ratio;
    var res = { photoRatio: r2(a.ratio), typedRatio: r2(typed), diffPct: r2(diff * 100), ok: diff <= tol, suggestion: null };
    if (!res.ok) {
      // suggest a width that matches the photo, keeping the typed length
      var L = Math.max(typedL, typedW);
      res.suggestion = { length: L, width: Math.round(L / a.ratio * 2) / 2 };
    }
    return res;
  }

  /* ---------- 6. Minimal real-scale PDF writer (vector) ---------- */
  function pdfLayout(layout, info) {
    var L = layout.cloth.length, W = layout.cloth.width, M = 1; // 1 inch margin
    var pw = (L + 2 * M) * 72, ph = (W + 2 * M + 1.2) * 72;
    if (pw > 14400 || ph > 14400) throw new Error('Cloth is longer than 198 in - PDF pages cannot be that big');
    var X = function (x) { return ((M + x) * 72).toFixed(2); };
    var Y = function (y) { return (ph - (M + 1.2 + y) * 72).toFixed(2); }; // y=0 at top of cloth
    var c = [];
    c.push('0.15 0.13 0.38 RG 2 w');
    c.push(X(0) + ' ' + Y(0) + ' m ' + X(L) + ' ' + Y(0) + ' l ' + X(L) + ' ' + Y(W) + ' l ' + X(0) + ' ' + Y(W) + ' l h S');
    var colours = ['0.15 0.13 0.38', '0.50 0.08 0.10', '0.75 0.55 0.18', '0.00 0.65 0.31', '0.25 0.25 0.25', '0.35 0.30 0.70', '0.60 0.30 0.15'];
    layout.placements.forEach(function (pl, i) {
      var col = colours[i % colours.length];
      c.push(col + ' RG 1.2 w');
      var p = pl.polygon;
      c.push(p.map(function (pt, k) { return X(pt[0]) + ' ' + Y(pt[1]) + (k ? ' l' : ' m'); }).join(' ') + ' h S');
      (pl.marks || []).forEach(function (mk) {
        c.push((mk.kind === 'grain' ? '[] 0 d 0.8 w' : '[5 3] 0 d 0.8 w'));
        c.push(mk.pts.map(function (pt, k) { return X(pt[0]) + ' ' + Y(pt[1]) + (k ? ' l' : ' m'); }).join(' ') + ' S');
        c.push('[] 0 d');
      });
      var b = bbox(p);
      c.push('BT /F1 11 Tf 0 0 0 rg ' + X(b.x + b.w / 2 - Math.min(b.w / 2 - 0.2, pl.name.length * 0.045)) + ' ' + Y(b.y + b.h / 2) + ' Td (' + pdfEsc(pl.name + (pl.rot ? ' (' + pl.rot + '\u00b0)' : '')) + ') Tj ET');
    });
    // 1 inch check square
    c.push('0 0 0 RG 1 w ' + X(0) + ' ' + (ph - 0.25 * 72 - 72).toFixed(2) + ' 72 72 re S');
    c.push('BT /F1 10 Tf ' + X(1.15) + ' ' + (ph - 0.25 * 72 - 40).toFixed(2) + ' Td (Check: this square must measure exactly 1 in x 1 in when printed at 100%) Tj ET');
    c.push('BT /F1 12 Tf ' + X(5.5) + ' ' + (ph - 0.25 * 72 - 20).toFixed(2) + ' Td (' + pdfEsc((info && info.title) || 'Cutting layout') + ' - cloth ' + L + ' x ' + W + ' in - used ' + layout.utilizationPct + '%) Tj ET');
    var stream = c.join('\n');
    var objs = [
      '<< /Type /Catalog /Pages 2 0 R >>',
      '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
      '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ' + pw.toFixed(2) + ' ' + ph.toFixed(2) + '] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>',
      '<< /Length ' + stream.length + ' >>\nstream\n' + stream + '\nendstream',
      '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>'
    ];
    var out = '%PDF-1.4\n', offs = [];
    objs.forEach(function (o, i) { offs.push(out.length); out += (i + 1) + ' 0 obj\n' + o + '\nendobj\n'; });
    var xref = out.length;
    out += 'xref\n0 ' + (objs.length + 1) + '\n0000000000 65535 f \n';
    offs.forEach(function (o) { out += ('0000000000' + o).slice(-10) + ' 00000 n \n'; });
    out += 'trailer\n<< /Size ' + (objs.length + 1) + ' /Root 1 0 R >>\nstartxref\n' + xref + '\n%%EOF\n';
    return out; // latin-1 string
  }
  function pdfEsc(s) { return String(s).replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)').replace(/[^\x20-\xff]/g, '?'); }

  /* ---------- 7. Units ---------- */
  var CM = 2.54;
  function toIn(v, unit) { return unit === 'cm' ? Number(v) / CM : Number(v); }
  function fromIn(v, unit) { return unit === 'cm' ? r2(v * CM) : r2(v); }

  root.SCPC = {
    evaluate: evaluate, buildPieces: buildPieces, validateMeasurements: validateMeasurements, validateAllowances: validateAllowances,
    nest: nest, countOverlaps: countOverlaps, convexOverlap: convexOverlap, insideRect: insideRect,
    polyArea: polyArea, bbox: bbox, polyOverlap: polyOverlap, pointInPoly: pointInPoly, placePiece: placePiece, rotatePts: rotatePts, translate: translate, normalize: normalize,
    homography: homography, applyH: applyH, orderCorners: orderCorners, isConvexQuad: isConvexQuad,
    quadAspect: quadAspect, checkTypedSize: checkTypedSize, pdfLayout: pdfLayout, toIn: toIn, fromIn: fromIn, r2: r2
  };
})(typeof window !== 'undefined' ? window : globalThis);
