/* Smart Cloth Pattern Cutter - cloth boundary finder (pure JS, no OpenCV needed).
   Idea: cloth is one plain colour near the middle; the table is around the border.
   Each pixel goes to the nearest colour centre (cloth centres vs border centres), then the
   biggest cloth blob near the middle is kept, its convex hull is cut down to 4 corners. */
(function (root) {
  'use strict';

  function toLab(r, g, b) {
    r /= 255; g /= 255; b /= 255;
    r = r > 0.04045 ? Math.pow((r + 0.055) / 1.055, 2.4) : r / 12.92;
    g = g > 0.04045 ? Math.pow((g + 0.055) / 1.055, 2.4) : g / 12.92;
    b = b > 0.04045 ? Math.pow((b + 0.055) / 1.055, 2.4) : b / 12.92;
    var x = (r * 0.4124 + g * 0.3576 + b * 0.1805) / 0.95047, y = r * 0.2126 + g * 0.7152 + b * 0.0722, z = (r * 0.0193 + g * 0.1192 + b * 0.9505) / 1.08883;
    var f = function (t) { return t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116; };
    var fx = f(x), fy = f(y), fz = f(z);
    return [116 * fy - 16, 500 * (fx - fy), 200 * (fy - fz)];
  }

  function kmeans(samples, k, iters) {
    if (samples.length === 0) return [];
    k = Math.min(k, samples.length);
    var cents = [];
    for (var i = 0; i < k; i++) cents.push(samples[Math.floor((i + 0.5) * samples.length / k)].slice());
    for (var it = 0; it < (iters || 8); it++) {
      var sum = cents.map(function () { return [0, 0, 0, 0]; });
      samples.forEach(function (s) {
        var bi = 0, bd = Infinity;
        for (var c = 0; c < cents.length; c++) { var d = d2(s, cents[c]); if (d < bd) { bd = d; bi = c; } }
        sum[bi][0] += s[0]; sum[bi][1] += s[1]; sum[bi][2] += s[2]; sum[bi][3]++;
      });
      cents = cents.map(function (c, i) { return sum[i][3] ? [sum[i][0] / sum[i][3], sum[i][1] / sum[i][3], sum[i][2] / sum[i][3], sum[i][3]] : c; });
    }
    return cents;
  }
  function d2(a, b) { var x = a[0] - b[0], y = a[1] - b[1], z = a[2] - b[2]; return x * x * 0.5 + y * y + z * z; } // lighting changes L most, weigh it less

  function boxBlur(src, w, h, r) {
    var out = new Float32Array(src.length), tmp = new Float32Array(src.length), ch = src.length / (w * h);
    for (var c = 0; c < ch; c++) {
      for (var y = 0; y < h; y++) { var acc = 0, n = 0; for (var x = -r; x < w; x++) { if (x + r < w) { acc += src[(y * w + x + r) * ch + c]; n++; } if (x - r - 1 >= 0) { acc -= src[(y * w + x - r - 1) * ch + c]; n--; } if (x >= 0) tmp[(y * w + x) * ch + c] = acc / n; } }
      for (var x2 = 0; x2 < w; x2++) { var a2 = 0, n2 = 0; for (var y2 = -r; y2 < h; y2++) { if (y2 + r < h) { a2 += tmp[((y2 + r) * w + x2) * ch + c]; n2++; } if (y2 - r - 1 >= 0) { a2 -= tmp[((y2 - r - 1) * w + x2) * ch + c]; n2--; } if (y2 >= 0) out[(y2 * w + x2) * ch + c] = a2 / n2; } }
    }
    return out;
  }

  function largestBlob(mask, w, h, prefer) {
    var lab = new Int32Array(w * h), id = 0, best = -1, bestScore = -1, stack = new Int32Array(w * h);
    for (var i = 0; i < w * h; i++) {
      if (!mask[i] || lab[i]) continue;
      id++; var sp = 0, n = 0, sx = 0, sy = 0; stack[sp++] = i; lab[i] = id;
      while (sp) {
        var p = stack[--sp]; n++; var px = p % w, py = (p / w) | 0; sx += px; sy += py;
        if (px > 0 && mask[p - 1] && !lab[p - 1]) { lab[p - 1] = id; stack[sp++] = p - 1; }
        if (px < w - 1 && mask[p + 1] && !lab[p + 1]) { lab[p + 1] = id; stack[sp++] = p + 1; }
        if (py > 0 && mask[p - w] && !lab[p - w]) { lab[p - w] = id; stack[sp++] = p - w; }
        if (py < h - 1 && mask[p + w] && !lab[p + w]) { lab[p + w] = id; stack[sp++] = p + w; }
      }
      var cx = sx / n / w - 0.5, cy = sy / n / h - 0.5;
      var score = n * (1 - 0.8 * Math.min(1, Math.hypot(cx, cy) / 0.5)); // big and near the middle
      if (prefer !== undefined && lab[prefer] === id) score *= 1.5;
      if (score > bestScore) { bestScore = score; best = id; }
    }
    var out = new Uint8Array(w * h);
    for (var j = 0; j < w * h; j++) out[j] = lab[j] === best ? 1 : 0;
    return out;
  }

  function fillHoles(mask, w, h) { // flood the background from the border; whatever is not reached is a hole
    var bg = new Uint8Array(w * h), stack = [];
    function push(i) { if (!mask[i] && !bg[i]) { bg[i] = 1; stack.push(i); } }
    for (var x = 0; x < w; x++) { push(x); push((h - 1) * w + x); }
    for (var y = 0; y < h; y++) { push(y * w); push(y * w + w - 1); }
    while (stack.length) { var p = stack.pop(), px = p % w, py = (p / w) | 0; if (px > 0) push(p - 1); if (px < w - 1) push(p + 1); if (py > 0) push(p - w); if (py < h - 1) push(p + w); }
    var out = new Uint8Array(w * h); for (var i = 0; i < w * h; i++) out[i] = bg[i] ? 0 : 1; return out;
  }

  function erode(mask, w, h) { var o = new Uint8Array(w * h); for (var y = 1; y < h - 1; y++) for (var x = 1; x < w - 1; x++) { var i = y * w + x; o[i] = mask[i] && mask[i - 1] && mask[i + 1] && mask[i - w] && mask[i + w] ? 1 : 0; } return o; }
  function dilate(mask, w, h) { var o = new Uint8Array(w * h); for (var y = 0; y < h; y++) for (var x = 0; x < w; x++) { var i = y * w + x; o[i] = mask[i] || (x > 0 && mask[i - 1]) || (x < w - 1 && mask[i + 1]) || (y > 0 && mask[i - w]) || (y < h - 1 && mask[i + w]) ? 1 : 0; } return o; }

  function hull(points) {
    points.sort(function (a, b) { return a[0] - b[0] || a[1] - b[1]; });
    var cross = function (o, a, b) { return (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]); };
    var lower = [], upper = [];
    points.forEach(function (p) { while (lower.length >= 2 && cross(lower[lower.length - 2], lower[lower.length - 1], p) <= 0) lower.pop(); lower.push(p); });
    for (var i = points.length - 1; i >= 0; i--) { var p = points[i]; while (upper.length >= 2 && cross(upper[upper.length - 2], upper[upper.length - 1], p) <= 0) upper.pop(); upper.push(p); }
    upper.pop(); lower.pop(); return lower.concat(upper);
  }
  function triArea(a, b, c) { return Math.abs((b[0] - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (b[1] - a[1])) / 2; }

  // Cut a convex hull down to 4 points, each time dropping the point that loses the least area.
  function hullToQuad(H) {
    var P = H.slice();
    while (P.length > 4) {
      var bi = 0, bl = Infinity;
      for (var i = 0; i < P.length; i++) { var l = triArea(P[(i - 1 + P.length) % P.length], P[i], P[(i + 1) % P.length]); if (l < bl) { bl = l; bi = i; } }
      P.splice(bi, 1);
    }
    // refine: replace each corner by the intersection of the two neighbouring edge lines fitted on hull points
    return P;
  }

  function lineFit(pts) { // total least squares line through points: returns [px,py,dx,dy]
    var n = pts.length, mx = 0, my = 0; pts.forEach(function (p) { mx += p[0] / n; my += p[1] / n; });
    var sxx = 0, syy = 0, sxy = 0; pts.forEach(function (p) { var x = p[0] - mx, y = p[1] - my; sxx += x * x; syy += y * y; sxy += x * y; });
    var th = 0.5 * Math.atan2(2 * sxy, sxx - syy); return [mx, my, Math.cos(th), Math.sin(th)];
  }
  function intersect(l1, l2) {
    var det = l1[2] * l2[3] - l1[3] * l2[2]; if (Math.abs(det) < 1e-9) return null;
    var t = ((l2[0] - l1[0]) * l2[3] - (l2[1] - l1[1]) * l2[2]) / det; return [l1[0] + t * l1[2], l1[1] + t * l1[3]];
  }

  // Use boundary pixels of the mask that lie close to each quad edge to fit 4 straight lines.
  function refineQuad(quad, boundary) {
    var lines = [];
    for (var e = 0; e < 4; e++) {
      var a = quad[e], b = quad[(e + 1) % 4], len = Math.hypot(b[0] - a[0], b[1] - a[1]);
      if (len < 4) return quad;
      var ux = (b[0] - a[0]) / len, uy = (b[1] - a[1]) / len, sel = [];
      boundary.forEach(function (p) {
        var t = (p[0] - a[0]) * ux + (p[1] - a[1]) * uy, d = Math.abs(-(p[0] - a[0]) * uy + (p[1] - a[1]) * ux);
        if (t > len * 0.12 && t < len * 0.88 && d < Math.max(2, len * 0.03)) sel.push(p);
      });
      lines.push(sel.length >= 8 ? lineFit(sel) : [a[0], a[1], ux, uy]);
    }
    var out = [];
    for (var k = 0; k < 4; k++) { var q = intersect(lines[(k + 3) % 4], lines[k]); if (!q) return quad; out.push(q); }
    // reject a refinement that moved a corner too far
    for (var m = 0; m < 4; m++) if (Math.hypot(out[m][0] - quad[m][0], out[m][1] - quad[m][1]) > 0.08 * Math.hypot(quad[2][0] - quad[0][0], quad[2][1] - quad[0][1])) return quad;
    return out;
  }

  /* img: {data (RGBA), width, height}. Returns {corners:[[x,y]x4] in image pixels, mask, mw, mh, scale, confidence}. */
  function detectCloth(img, opts) {
    opts = opts || {};
    var maxSide = opts.maxSide || 320;
    var s = Math.min(1, maxSide / Math.max(img.width, img.height));
    var w = Math.max(8, Math.round(img.width * s)), h = Math.max(8, Math.round(img.height * s));
    // area-average downscale
    var rgb = new Float32Array(w * h * 3), cnt = new Float32Array(w * h);
    for (var y = 0; y < img.height; y++) {
      var ty = Math.min(h - 1, Math.floor(y * h / img.height));
      for (var x = 0; x < img.width; x++) {
        var tx = Math.min(w - 1, Math.floor(x * w / img.width)), i = (y * img.width + x) * 4, t = ty * w + tx;
        rgb[t * 3] += img.data[i]; rgb[t * 3 + 1] += img.data[i + 1]; rgb[t * 3 + 2] += img.data[i + 2]; cnt[t]++;
      }
    }
    var lab = new Float32Array(w * h * 3);
    for (var p = 0; p < w * h; p++) { var L = toLab(rgb[p * 3] / cnt[p], rgb[p * 3 + 1] / cnt[p], rgb[p * 3 + 2] / cnt[p]); lab[p * 3] = L[0]; lab[p * 3 + 1] = L[1]; lab[p * 3 + 2] = L[2]; }
    lab = boxBlur(lab, w, h, 2); // kill weave / grain texture

    var border = [], centre = [], bw = Math.max(2, Math.round(Math.min(w, h) * 0.04));
    for (var yy = 0; yy < h; yy++) for (var xx = 0; xx < w; xx++) {
      var q = (yy * w + xx) * 3, v = [lab[q], lab[q + 1], lab[q + 2]];
      if (xx < bw || yy < bw || xx >= w - bw || yy >= h - bw) { if ((xx + yy) % 2 === 0) border.push(v); }
      else if (Math.abs(xx / w - 0.5) < 0.12 && Math.abs(yy / h - 0.5) < 0.12) centre.push(v);
    }
    var bgC = kmeans(border, 4, 8), clC = kmeans(centre, 2, 6);
    // a centre colour that is really table (cloth is small) is dropped
    clC = clC.filter(function (c) { return bgC.every(function (b) { return Math.sqrt(d2(c, b)) > 6; }) || clC.length === 1; });
    // a border colour that equals the cloth (cloth cut off at the edge) is dropped
    bgC = bgC.filter(function (b) { return clC.every(function (c) { return Math.sqrt(d2(c, b)) > 8; }) && b[3] > border.length * 0.03; });
    if (!bgC.length) bgC = [[50, 0, 0]];

    var mask = new Uint8Array(w * h), minSep = Infinity;
    for (var k = 0; k < w * h; k++) {
      var px = [lab[k * 3], lab[k * 3 + 1], lab[k * 3 + 2]], dc = Infinity, db = Infinity;
      clC.forEach(function (c) { dc = Math.min(dc, d2(px, c)); });
      bgC.forEach(function (b) { db = Math.min(db, d2(px, b)); });
      mask[k] = dc < db ? 1 : 0;
    }
    clC.forEach(function (c) { bgC.forEach(function (b) { minSep = Math.min(minSep, Math.sqrt(d2(c, b))); }); });
    mask = dilate(erode(mask, w, h), w, h); // remove specks
    mask = largestBlob(mask, w, h, Math.floor(h / 2) * w + Math.floor(w / 2));
    mask = fillHoles(mask, w, h);

    var pts = [], boundary = [];
    for (var yb = 0; yb < h; yb++) for (var xb = 0; xb < w; xb++) {
      var ib = yb * w + xb; if (!mask[ib]) continue;
      var edge = xb === 0 || yb === 0 || xb === w - 1 || yb === h - 1 || !mask[ib - 1] || !mask[ib + 1] || !mask[ib - w] || !mask[ib + w];
      if (edge) { var cp = [xb + 0.5, yb + 0.5]; boundary.push(cp); pts.push(cp); }
    }
    var area = mask.reduce(function (a, b) { return a + b; }, 0);
    var quad;
    if (pts.length < 8 || area < w * h * 0.02) {
      quad = [[w * 0.2, h * 0.2], [w * 0.8, h * 0.2], [w * 0.8, h * 0.8], [w * 0.2, h * 0.8]];
    } else {
      quad = root.SCPC.orderCorners(hullToQuad(hull(pts)));
      quad = root.SCPC.orderCorners(refineQuad(quad, boundary));
    }
    var corners = quad.map(function (c) { return [c[0] / s, c[1] / s]; });
    var hullArea = root.SCPC.polyArea(quad);
    var fill = hullArea ? Math.min(1, area / hullArea) : 0;
    var conf = Math.max(0, Math.min(1, (fill - 0.6) / 0.35)) * Math.max(0, Math.min(1, (minSep - 4) / 20));
    return { corners: corners, mask: mask, mw: w, mh: h, scale: s, confidence: Math.round(conf * 100) / 100, contrast: Math.round(minSep * 10) / 10, areaFrac: area / (w * h) };
  }

  // IoU of two quads by rasterising on a grid (for the evaluation page)
  function quadIoU(a, b, W, H, grid) {
    grid = grid || 200; var sx = W / grid, sy = H / (grid * H / W);
    var gh = Math.round(grid * H / W), inter = 0, uni = 0;
    var inside = function (q, x, y) { var s = 0; for (var i = 0; i < 4; i++) { var p = q[i], r = q[(i + 1) % 4]; var c = (r[0] - p[0]) * (y - p[1]) - (r[1] - p[1]) * (x - p[0]); if (c === 0) continue; if (!s) s = Math.sign(c); else if (Math.sign(c) !== s) return false; } return true; };
    for (var j = 0; j < gh; j++) for (var i = 0; i < grid; i++) { var x = (i + 0.5) * sx, y = (j + 0.5) * sy, A = inside(a, x, y), B = inside(b, x, y); if (A && B) inter++; if (A || B) uni++; }
    return uni ? inter / uni : 0;
  }

  root.SCPCVision = { detectCloth: detectCloth, quadIoU: quadIoU, toLab: toLab };
})(typeof window !== 'undefined' ? window : globalThis);
