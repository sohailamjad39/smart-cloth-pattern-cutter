/* Smart Cloth Pattern Cutter - app UI. Same file runs on the PC website and inside the Android app. */
(function () {
  'use strict';
  var D = window.SCPC_DATA, C = window.SCPC, V = window.SCPCVision, TL = window.SCPCTailor, T = D.templates;
  var $ = function (id) { return document.getElementById(id); };
  var isAndroid = !!window.AndroidBridge;
  var COLORS = ['#262262', '#7f151a', '#bf8b2e', '#00a650', '#3f3f3f', '#5a4fb0', '#9c4a1a', '#1f7a8c'];

  var S = {
    img: null, corners: null, autoCorners: null, detect: null, sample: null,
    unit: 'in', clothL: null, clothW: null, fabric: 'cotton', gap: 0,
    template: 'kurta', meas: {}, allow: Object.assign({}, T.defaults),
    pieces: null, layout: null, place: null, selected: -1, step: 1, maxStep: 1, savedId: null
  };

  /* ---------------- helpers ---------------- */
  function toast(msg, ms) { var t = $('toast'); t.textContent = msg; t.hidden = false; clearTimeout(toast._t); toast._t = setTimeout(function () { t.hidden = true; }, ms || 2600); }
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function fmt(v, d) { return v == null || isNaN(v) ? '-' : Number(v).toFixed(d === undefined ? 1 : d).replace(/\.0+$/, '').replace(/(\.\d*[1-9])0+$/, '$1'); }
  function confirmBox(text, yesLabel) {
    return new Promise(function (res) {
      $('modalText').textContent = text; $('modalYes').textContent = yesLabel || 'Delete'; $('modal').hidden = false;
      var done = function (v) { $('modal').hidden = true; $('modalYes').onclick = $('modalNo').onclick = null; res(v); };
      $('modalYes').onclick = function () { done(true); }; $('modalNo').onclick = function () { done(false); };
    });
  }
  function b64FromString(s) { // latin-1 string -> base64
    var out = '', chunk = 0x8000; for (var i = 0; i < s.length; i += chunk) out += String.fromCharCode.apply(null, s.slice(i, i + chunk).split('').map(function (c) { return c.charCodeAt(0) & 255; }));
    return btoa(out);
  }
  function saveFile(name, mime, base64) {
    if (isAndroid) {
      try { var r = window.AndroidBridge.saveFile(name, mime, base64); toast(r || ('Saved ' + name)); } catch (e) { toast('Could not save: ' + e.message); }
      return;
    }
    var bin = atob(base64), arr = new Uint8Array(bin.length); for (var i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
    var url = URL.createObjectURL(new Blob([arr], { type: mime })), a = document.createElement('a');
    a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 4000); toast('Downloaded ' + name);
  }
  function safeName(s) { return String(s || 'job').replace(/[^A-Za-z0-9_-]+/g, '_').slice(0, 40) || 'job'; }

  /* ---------------- navigation ---------------- */
  function showView(v) {
    document.querySelectorAll('.view').forEach(function (e) { e.classList.toggle('active', e.id === 'view-' + v); });
    document.querySelectorAll('#nav button').forEach(function (b) { b.classList.toggle('active', b.dataset.view === v); });
    if (v === 'saved') renderSaved();
    if (v === 'dataset') loadDataset();
    window.scrollTo(0, 0);
  }
  $('nav').addEventListener('click', function (e) { var b = e.target.closest('button'); if (b) showView(b.dataset.view); });

  function goStep(n) {
    if (n > S.maxStep) return;
    S.step = n;
    for (var i = 1; i <= 6; i++) $('step' + i).hidden = i !== n;
    document.querySelectorAll('#stepper li').forEach(function (li) {
      var k = +li.dataset.step; li.classList.toggle('active', k === n); li.classList.toggle('done', k < n && k <= S.maxStep); li.classList.toggle('locked', k > S.maxStep);
    });
    if (n === 2) { drawPhoto(); drawFlat(); }
    if (n === 3) fillSizeForm();
    if (n === 4) renderGarment();
    if (n === 5) { if (!S.layout) runNesting(); else drawLayout(); }
    if (n === 6) renderExport();
    window.scrollTo(0, 0);
  }
  function unlock(n) { S.maxStep = Math.max(S.maxStep, n); }
  $('stepper').addEventListener('click', function (e) { var li = e.target.closest('li'); if (li) goStep(+li.dataset.step); });
  document.addEventListener('click', function (e) {
    var g = e.target.closest('[data-go]'); if (!g) return; var n = +g.dataset.go;
    if (n === 3 && S.step === 2) {
      if (!S.corners || !C.isConvexQuad(S.corners)) { toast('Please fix the 4 corners first.'); return; }
      unlock(3);
    }
    goStep(n);
  });

  /* ---------------- step 1: photo ---------------- */
  var OK_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/jpg', 'image/bmp', 'image/gif'];
  function handleFile(f) {
    $('fileError').hidden = true;
    if (!f) return;
    var ext = (f.name.split('.').pop() || '').toLowerCase();
    if ((f.type && OK_TYPES.indexOf(f.type) < 0) || ['heic', 'heif', 'tif', 'tiff', 'raw', 'dng'].indexOf(ext) >= 0) {
      $('fileError').textContent = '"' + f.name + '" is not supported. Please use a JPG, PNG or WEBP photo (on iPhone: Settings > Camera > Formats > Most Compatible).';
      $('fileError').hidden = false; return;
    }
    if (f.size > 40 * 1024 * 1024) { $('fileError').textContent = 'This file is bigger than 40 MB. Please use a smaller photo.'; $('fileError').hidden = false; return; }
    var url = URL.createObjectURL(f);
    loadImage(url, null, function () { URL.revokeObjectURL(url); });
  }
  function loadImage(src, sample, after) {
    var im = new Image();
    im.onload = function () {
      var s = Math.min(1, 1600 / Math.max(im.naturalWidth, im.naturalHeight));
      var cv = document.createElement('canvas'); cv.width = Math.round(im.naturalWidth * s); cv.height = Math.round(im.naturalHeight * s);
      cv.getContext('2d').drawImage(im, 0, 0, cv.width, cv.height);
      if (after) after();
      startJobFromCanvas(cv, sample);
    };
    im.onerror = function () { $('fileError').textContent = 'This photo could not be opened. Please try another JPG or PNG.'; $('fileError').hidden = false; if (after) after(); };
    im.src = src;
  }
  function startJobFromCanvas(cv, sample) {
    S.img = cv; S.sample = sample || null; S.layout = null; S.place = null; S.savedId = null;
    S.maxStep = 1;
    detectNow();
    if (sample) { S.clothL = sample.typedLength; S.clothW = sample.typedWidth; S.fabric = sample.fabric; }
    else { S.clothL = null; S.clothW = null; }
    unlock(2); goStep(2);
  }
  function detectNow() {
    var ctx = S.img.getContext('2d'), d = ctx.getImageData(0, 0, S.img.width, S.img.height);
    var t0 = performance.now();
    S.detect = V.detectCloth(d);
    S.detect.ms = Math.round(performance.now() - t0);
    S.corners = S.detect.corners.map(function (p) { return [clamp(p[0], 0, S.img.width), clamp(p[1], 0, S.img.height)]; });
    S.autoCorners = S.corners.map(function (p) { return p.slice(); });
    var pill = $('confPill'), c = S.detect.confidence;
    pill.textContent = 'Auto-found · confidence ' + Math.round(c * 100) + '% · ' + S.detect.ms + ' ms';
    pill.className = 'pill ' + (c >= 0.7 ? 'good' : c >= 0.4 ? 'mid' : 'bad');
    if (c < 0.4) toast('Low confidence: please check the 4 corners and drag them if needed.', 4000);
  }
  function clamp(v, a, b) { return Math.max(a, Math.min(b, v)); }
  $('fileInput').addEventListener('change', function (e) { handleFile(e.target.files[0]); e.target.value = ''; });
  $('fileCamera').addEventListener('change', function (e) { handleFile(e.target.files[0]); e.target.value = ''; });
  var drop = $('drop');
  ['dragenter', 'dragover'].forEach(function (ev) { drop.addEventListener(ev, function (e) { e.preventDefault(); drop.classList.add('over'); }); });
  ['dragleave', 'drop'].forEach(function (ev) { drop.addEventListener(ev, function (e) { e.preventDefault(); drop.classList.remove('over'); }); });
  drop.addEventListener('drop', function (e) { if (e.dataTransfer.files.length) handleFile(e.dataTransfer.files[0]); });

  (window.SCPC_SAMPLES || []).forEach(function (s) {
    var b = document.createElement('button');
    b.innerHTML = '<img alt="" src="' + s.src + '"><div>' + esc(s.colour + ' ' + s.fabric) + ' on ' + esc(s.background.replace('_', ' ')) + '<br>' + esc(s.difficulty) + ' · real ' + s.length + ' × ' + s.width + ' in</div>';
    b.onclick = function () { loadImage(s.src, s); };
    $('samples').appendChild(b);
  });

  /* ---------------- step 2: boundary ---------------- */
  var photoView = { s: 1 };
  function drawPhoto() {
    if (!S.img) return;
    var cv = $('cvPhoto'), wrapW = cv.parentElement.clientWidth || 800;
    var s = Math.min(1, wrapW / S.img.width, 640 / S.img.height); if (s <= 0) s = 0.5;
    var dpr = window.devicePixelRatio || 1;
    cv.width = Math.round(S.img.width * s * dpr); cv.height = Math.round(S.img.height * s * dpr);
    cv.style.width = Math.round(S.img.width * s) + 'px';
    photoView.s = s * dpr;
    var g = cv.getContext('2d'); g.drawImage(S.img, 0, 0, cv.width, cv.height);
    var q = S.corners.map(function (p) { return [p[0] * photoView.s, p[1] * photoView.s]; });
    var convex = C.isConvexQuad(S.corners);
    g.fillStyle = convex ? 'rgba(191,139,46,.18)' : 'rgba(198,40,40,.25)';
    g.strokeStyle = convex ? '#ffd27a' : '#ff6b6b'; g.lineWidth = 2.5 * dpr;
    g.beginPath(); q.forEach(function (p, i) { if (i) g.lineTo(p[0], p[1]); else g.moveTo(p[0], p[1]); }); g.closePath(); g.fill(); g.stroke();
    q.forEach(function (p, i) {
      g.beginPath(); g.arc(p[0], p[1], 9 * dpr, 0, Math.PI * 2); g.fillStyle = '#bf8b2e'; g.fill(); g.lineWidth = 2.5 * dpr; g.strokeStyle = '#fff'; g.stroke();
      g.fillStyle = '#fff'; g.font = 'bold ' + (11 * dpr) + 'px sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(String(i + 1), p[0], p[1] + 0.5);
    });
  }
  function drawFlat() {
    var cv = $('cvFlat');
    if (!S.img || !C.isConvexQuad(S.corners)) { cv.width = 10; cv.height = 10; return; }
    var a = C.quadAspect(S.corners), L, W;
    if (S.clothL && S.clothW) { L = Math.max(S.clothL, S.clothW); W = Math.min(S.clothL, S.clothW); } else { L = a.ratio; W = 1; }
    var long = 460, horiz = a.longIsHoriz;
    var ow = horiz ? long : Math.round(long * W / L), oh = horiz ? Math.round(long * W / L) : long;
    ow = Math.max(20, ow); oh = Math.max(20, oh);
    var dst = [[0, 0], [ow, 0], [ow, oh], [0, oh]];
    var Hinv = C.homography(dst, S.corners);
    cv.width = ow; cv.height = oh;
    var g = cv.getContext('2d'), out = g.createImageData(ow, oh), src = S.img.getContext('2d').getImageData(0, 0, S.img.width, S.img.height).data, iw = S.img.width, ih = S.img.height;
    for (var y = 0; y < oh; y++) for (var x = 0; x < ow; x++) {
      var p = C.applyH(Hinv, [x + 0.5, y + 0.5]), sx = p[0] | 0, sy = p[1] | 0, o = (y * ow + x) * 4;
      if (sx >= 0 && sy >= 0 && sx < iw && sy < ih) { var i = (sy * iw + sx) * 4; out.data[o] = src[i]; out.data[o + 1] = src[i + 1]; out.data[o + 2] = src[i + 2]; out.data[o + 3] = 255; }
      else { out.data[o] = 230; out.data[o + 1] = 230; out.data[o + 2] = 236; out.data[o + 3] = 255; }
    }
    g.putImageData(out, 0, 0);
    if (S.clothL && S.clothW) {
      g.fillStyle = 'rgba(38,34,98,.8)'; g.fillRect(0, oh - 24, ow, 24); g.fillStyle = '#fff'; g.font = '13px sans-serif'; g.textBaseline = 'middle';
      g.fillText(fmt(C.fromIn(L, S.unit)) + ' × ' + fmt(C.fromIn(W, S.unit)) + ' ' + S.unit + '  ·  ' + fmt(ow / L, 2) + ' px per inch', 8, oh - 12);
    }
  }
  (function cornerDrag() {
    var cv = $('cvPhoto'), drag = -1;
    function pos(e) { var r = cv.getBoundingClientRect(); return [(e.clientX - r.left) * (cv.width / r.width) / photoView.s, (e.clientY - r.top) * (cv.height / r.height) / photoView.s]; }
    cv.addEventListener('pointerdown', function (e) {
      if (!S.corners) return; var p = pos(e), best = -1, bd = Infinity;
      S.corners.forEach(function (c, i) { var d = Math.hypot(c[0] - p[0], c[1] - p[1]); if (d < bd) { bd = d; best = i; } });
      var r = cv.getBoundingClientRect(), hit = 34 * (cv.width / r.width) / photoView.s;
      if (bd < hit) { drag = best; cv.setPointerCapture(e.pointerId); e.preventDefault(); }
    });
    cv.addEventListener('pointermove', function (e) {
      if (drag < 0) return; var p = pos(e); S.corners[drag] = [clamp(p[0], 0, S.img.width), clamp(p[1], 0, S.img.height)]; drawPhoto();
    });
    var end = function () { if (drag >= 0) { drag = -1; if (C.isConvexQuad(S.corners)) { S.corners = C.orderCorners(S.corners); invalidateLayout(); drawPhoto(); drawFlat(); } else toast('The 4 corners must make a box shape - move the red outline back.'); } };
    cv.addEventListener('pointerup', end); cv.addEventListener('pointercancel', end);
  })();
  $('btnRedetect').onclick = function () { detectNow(); invalidateLayout(); drawPhoto(); drawFlat(); };
  $('btnResetCorners').onclick = function () { var w = S.img.width, h = S.img.height; S.corners = [[w * .15, h * .15], [w * .85, h * .15], [w * .85, h * .85], [w * .15, h * .85]]; invalidateLayout(); drawPhoto(); drawFlat(); };
  window.addEventListener('resize', function () { if (S.step === 2) drawPhoto(); if (S.step === 5) drawLayout(); });

  /* ---------------- step 3: size ---------------- */
  D.fabrics.forEach(function (f) { var o = document.createElement('option'); o.value = f.fabric; o.textContent = f.fabric + ' (' + f.used_for + ')'; $('fabric').appendChild(o); });
  function fillSizeForm() {
    $('clothL').value = S.clothL ? C.fromIn(S.clothL, S.unit) : '';
    $('clothW').value = S.clothW ? C.fromIn(S.clothW, S.unit) : '';
    $('gap').value = C.fromIn(S.gap, S.unit);
    $('fabric').value = S.fabric;
    document.querySelectorAll('#step3 .unit').forEach(function (u) { u.textContent = S.unit; });
    document.querySelectorAll('#unitToggle button').forEach(function (b) { b.classList.toggle('on', b.dataset.unit === S.unit); });
    fabricNote(); checkAspect();
  }
  function fabricNote() { var f = D.fabrics.filter(function (x) { return x.fabric === S.fabric; })[0]; $('fabricNote').textContent = f ? 'Usual widths: ' + f.common_widths_in + ' in · detection: ' + f.detect_difficulty + ' · ' + f.notes : ''; }
  function readSize() {
    var L = parseFloat($('clothL').value), W = parseFloat($('clothW').value);
    S.clothL = isNaN(L) ? null : C.r2(C.toIn(L, S.unit)); S.clothW = isNaN(W) ? null : C.r2(C.toIn(W, S.unit));
    var g = parseFloat($('gap').value); S.gap = isNaN(g) ? 0 : clamp(C.toIn(g, S.unit), 0, 2);
  }
  function checkAspect() {
    var box = $('aspectBox');
    if (!S.clothL || !S.clothW || !S.corners) { box.hidden = true; return null; }
    var r = C.checkTypedSize(S.corners, S.clothL, S.clothW);
    box.hidden = false;
    if (r.ok) { box.className = 'notice ok'; box.innerHTML = '✓ Size matches the photo shape (photo ' + r.photoRatio + ' : 1, typed ' + r.typedRatio + ' : 1).'; }
    else {
      box.className = 'notice warn';
      box.innerHTML = '<b>Shape does not match.</b> The photo looks like ' + r.photoRatio + ' : 1 but the typed size is ' + r.typedRatio + ' : 1 (' + r.diffPct + '% off). Please measure again.' +
        '<div class="row wrap"><button class="btn sm" id="useSug">Use ' + fmt(C.fromIn(r.suggestion.length, S.unit)) + ' × ' + fmt(C.fromIn(r.suggestion.width, S.unit)) + ' ' + S.unit + '</button><button class="btn sm" id="keepTyped">My size is right</button></div>';
      $('useSug').onclick = function () { S.clothL = r.suggestion.length; S.clothW = r.suggestion.width; invalidateLayout(); fillSizeForm(); };
      $('keepTyped').onclick = function () { S.aspectOverride = true; box.className = 'notice ok'; box.innerHTML = 'OK - keeping your size. The photo may be taken at a steep angle.'; };
    }
    return r;
  }
  ['clothL', 'clothW', 'gap'].forEach(function (id) { $(id).addEventListener('input', function () { readSize(); S.aspectOverride = false; invalidateLayout(); checkAspect(); }); });
  $('fabric').onchange = function () { S.fabric = this.value; fabricNote(); };
  $('unitToggle').addEventListener('click', function (e) {
    var b = e.target.closest('button'); if (!b) return; readSize(); S.unit = b.dataset.unit; fillSizeForm(); if (S.step === 4) renderGarment();
  });
  $('btnSizeNext').onclick = function () {
    readSize();
    if (!S.clothL || !S.clothW || S.clothL <= 0 || S.clothW <= 0) { toast('Please type the cloth length and width.'); return; }
    if (S.clothL < 10 || S.clothW < 10 || S.clothL > 200 || S.clothW > 200) { toast('Cloth size must be between 10 and 200 inches each side.'); return; }
    var r = checkAspect();
    if (r && !r.ok && !S.aspectOverride) { toast('Please fix the size or press "My size is right".'); return; }
    if (S.clothW > S.clothL) { var t = S.clothL; S.clothL = S.clothW; S.clothW = t; }
    unlock(4); goStep(4);
  };

  /* ---------------- step 4: garment ---------------- */
  var CUST_COL = function (m) { return m === 'length' ? 'garment_length_in' : m + '_in'; };
  T.templates.forEach(function (t) {
    var b = document.createElement('button'); b.dataset.key = t.key;
    var demo = t.key === 'shalwar' ? { waist: 34, hip: 42, shalwar_length: 40, bottom_width: 9 } : { chest: 40, waist: 36, hip: 42, shoulder: 17, sleeve: 23, length: 40, neck: 15 };
    var names = {}; TL.draft(T, t.key, demo, T.defaults).pieces.forEach(function (p) { names[p.name] = (names[p.name] || 0) + 1; });
    b.innerHTML = '<b>' + esc(t.name) + '</b><span>' + Object.keys(names).map(function (n) { return names[n] + ' ' + n.toLowerCase(); }).join(', ') + '</span>';
    b.onclick = function () { readMeas(); S.template = t.key; invalidateLayout(); renderGarment(); };
    $('tpls').appendChild(b);
  });
  D.customers.forEach(function (c) { var o = document.createElement('option'); o.value = c.customer_id; o.textContent = c.customer_id + ' · ' + (c.gender === 'M' ? 'man' : 'woman') + ' · ' + c.template; $('pickCustomer').appendChild(o); });
  D.sizeChart.forEach(function (c, i) { var o = document.createElement('option'); o.value = i; o.textContent = (c.gender === 'M' ? 'Men ' : 'Women ') + c.size; $('pickSize').appendChild(o); });
  function applyRow(row) {
    var tpl = T.templates.filter(function (t) { return t.key === S.template; })[0];
    tpl.measurements.forEach(function (m) { var v = row[CUST_COL(m)]; if (v !== undefined && v !== '') S.meas[m] = Number(v); });
    ['armhole', 'bicep', 'wrist'].forEach(function (k) { delete S.meas[k]; }); // not in the table: estimated until typed
    invalidateLayout(); renderGarment();
  }
  $('pickCustomer').onchange = function () {
    var c = D.customers.filter(function (x) { return x.customer_id === this.value; }, this)[0]; if (!c) return;
    S.template = c.template; applyRow(c); $('jobCustomer').value = c.customer_id; $('pickSize').value = '';
  };
  $('pickSize').onchange = function () { var c = D.sizeChart[this.value]; if (!c) return; S.template = c.default_template; applyRow(c); $('pickCustomer').value = ''; };

  function renderGarment() {
    document.querySelectorAll('#tpls button').forEach(function (b) { b.classList.toggle('on', b.dataset.key === S.template); });
    var f = $('measForm'); f.innerHTML = '';
    TL.fields(T, S.template).forEach(function (m) {
      var extra = TL.EXTRA[m] && !T.measurement_ranges[m], r = extra ? TL.EXTRA[m] : T.measurement_ranges[m], v = S.meas[m];
      var est = extra ? TL.estimate(S.template, S.meas, m) : null;
      var lab = document.createElement('label'); lab.className = 'field';
      lab.innerHTML = '<span>' + esc(m.replace('_', ' ')) + ' <span class="unit">(' + S.unit + ')</span></span>' +
        '<input type="number" step="0.25" inputmode="decimal" data-m="' + m + '" value="' + (v != null && v !== '' ? C.fromIn(v, S.unit) : '') + '"' + (extra ? ' placeholder="' + (est ? 'auto ≈ ' + fmt(C.fromIn(est, S.unit)) : 'auto from chest') + '"' : '') + '>' +
        '<small>' + (extra ? '(optional) ' : '') + esc(r.help) + ' Range ' + fmt(C.fromIn(r.min, S.unit)) + '-' + fmt(C.fromIn(r.max, S.unit)) + ' ' + S.unit + '.</small><span class="err"></span>';
      f.appendChild(lab);
    });
    var a = $('allowForm'); a.innerHTML = '';
    Object.keys(T.allowance_ranges).forEach(function (k) {
      var r = T.allowance_ranges[k];
      var lab = document.createElement('label'); lab.className = 'field';
      lab.innerHTML = '<span>' + k + ' <span class="muted">(in)</span></span><input type="number" step="0.25" inputmode="decimal" data-a="' + k + '" value="' + S.allow[k] + '"><small>Range ' + r[0] + '-' + r[1] + ' in</small><span class="err"></span>';
      a.appendChild(lab);
    });
    f.querySelectorAll('input').forEach(function (i) { i.addEventListener('input', function () { readMeas(); invalidateLayout(); showErrors(false); refreshEstimates(); }); });
    a.querySelectorAll('input').forEach(function (i) { i.addEventListener('input', function () { readMeas(); invalidateLayout(); showErrors(false); }); });
  }
  function refreshEstimates() {
    document.querySelectorAll('#measForm input').forEach(function (i) {
      var m = i.dataset.m; if (!TL.EXTRA[m] || T.measurement_ranges[m]) return;
      var e = TL.estimate(S.template, S.meas, m); i.placeholder = e ? 'auto ≈ ' + fmt(C.fromIn(e, S.unit)) : 'auto from chest';
    });
  }
  function readMeas() {
    document.querySelectorAll('#measForm input').forEach(function (i) { var v = parseFloat(i.value); if (isNaN(v)) delete S.meas[i.dataset.m]; else S.meas[i.dataset.m] = C.r2(C.toIn(v, S.unit)); });
    document.querySelectorAll('#allowForm input').forEach(function (i) { var v = parseFloat(i.value); S.allow[i.dataset.a] = isNaN(v) ? '' : v; });
  }
  function showErrors(all) {
    var e1 = Object.assign(C.validateMeasurements(T, S.template, S.meas), TL.validateExtras(S.template, S.meas)), e2 = C.validateAllowances(T, S.allow), n = 0;
    document.querySelectorAll('#measForm input').forEach(function (i) {
      var m = i.dataset.m, err = e1[m]; if (!all && i.value === '' && err === 'Required') err = null;
      i.classList.toggle('bad', !!err); i.parentElement.querySelector('.err').textContent = err ? err : '';
    });
    document.querySelectorAll('#allowForm input').forEach(function (i) { var err = e2[i.dataset.a]; i.classList.toggle('bad', !!err); i.parentElement.querySelector('.err').textContent = err || ''; });
    n = Object.keys(e1).length + Object.keys(e2).length; return n;
  }
  $('btnMakeLayout').onclick = function () {
    readMeas();
    if (!S.clothL || !S.clothW) { toast('Please type the cloth size first.'); goStep(3); return; }
    if (showErrors(true)) { toast('Please fix the red fields.'); var b = document.querySelector('#view-job input.bad'); if (b) b.focus(); return; }
    S.layout = null; unlock(5); goStep(5);
  };

  /* ---------------- step 5: layout ---------------- */
  var VIEW = { mode: 'photo' };
  var lay = { s: 10, pad: 14, mode: 'plan', ps: 1, H: null, Hinv: null };
  function invalidateLayout() { S.layout = null; S.place = null; if (S.maxStep > 4) S.maxStep = 4; }
  function pieceById(id) { for (var i = 0; i < (S.pieces || []).length; i++) if (S.pieces[i].id === id) return S.pieces[i]; return null; }
  function geom(p) { // polygon + marks of a placed piece, cached until it moves or turns
    var k = p.rot + ':' + p.x + ':' + p.y;
    if (!p._g || p._g.k !== k) { p._g = C.placePiece(pieceById(p.id), p.rot, p.x, p.y); p._g.k = k; }
    return p._g;
  }
  function draftPieces() { S.draft = TL.draft(T, S.template, S.meas, S.allow); S.pieces = S.draft.pieces; }
  function placeFrom(list) { return list.map(function (p) { return { id: p.id, key: p.key, name: p.name, rot: p.rot, x: p.x, y: p.y, area: pieceById(p.id).area }; }); }
  function runNesting() {
    try {
      draftPieces();
      S.layout = C.nest(S.pieces, S.clothL, S.clothW, { gap: S.gap, tries: 80 });
      S.place = placeFrom(S.layout.placements);
      S.selected = -1;
    } catch (e) { S.layout = null; $('layoutMsg').innerHTML = '<div class="notice bad">' + esc(e.message) + '</div>'; return; }
    drawLayout();
  }
  // cloth inches -> photo pixels. The long side of the cloth is the photo's long side of the outline.
  function clothToImage() {
    var L = S.clothL, W = S.clothW, a = C.quadAspect(S.corners);
    var flat = a.longIsHoriz ? [[0, 0], [L, 0], [L, W], [0, W]] : [[0, W], [0, 0], [L, 0], [L, W]];
    return { H: C.homography(flat, S.corners), Hinv: C.homography(S.corners, flat) };
  }
  function pieceState() {
    var polys = S.place.map(function (p) { return geom(p).polygon; });
    var bad = polys.map(function () { return false; }), ov = 0, out = 0;
    for (var i = 0; i < polys.length; i++) {
      if (!C.insideRect(polys[i], S.clothL, S.clothW, 1e-3)) { bad[i] = true; out++; }
      for (var j = i + 1; j < polys.length; j++) if (C.polyOverlap(polys[i], polys[j], 1e-3)) { bad[i] = bad[j] = true; ov++; }
    }
    return { bad: bad, overlaps: ov, outside: out };
  }
  function drawLayout() {
    if (!S.layout) return;
    var cv = $('cvLayout'), wrapW = Math.max(280, cv.parentElement.clientWidth || 700), dpr = window.devicePixelRatio || 1, cw, ch;
    var canPhoto = !!(S.img && S.corners && C.isConvexQuad(S.corners));
    if (!canPhoto) VIEW.mode = 'plan';
    $('viewToggle').hidden = !canPhoto;
    document.querySelectorAll('#viewToggle button').forEach(function (b) { b.classList.toggle('on', b.dataset.mode === VIEW.mode); });
    if (VIEW.mode === 'photo') {
      var hh = clothToImage(); lay.mode = 'photo'; lay.H = hh.H; lay.Hinv = hh.Hinv;
      lay.ps = Math.min(wrapW / S.img.width, 640 / S.img.height); cw = S.img.width * lay.ps; ch = S.img.height * lay.ps;
    } else {
      lay.mode = 'plan'; lay.s = Math.min((wrapW - 2 * lay.pad) / S.clothL, 520 / S.clothW); cw = S.clothL * lay.s + 2 * lay.pad; ch = S.clothW * lay.s + 2 * lay.pad;
    }
    cv.width = Math.round(cw * dpr); cv.height = Math.round(ch * dpr); cv.style.width = Math.round(cw) + 'px';
    var g = cv.getContext('2d'); g.setTransform(dpr, 0, 0, dpr, 0, 0);
    if (lay.mode === 'photo') renderPhotoTo(g, lay.ps, lay.H, true); else renderLayoutTo(g, lay.s, lay.pad, true);

    var st = pieceState(), L = S.clothL, W = S.clothW, u = S.unit;
    var used = S.place.reduce(function (s, p) { return s + p.area; }, 0), clothA = L * W;
    var usedLen = S.place.reduce(function (m, p) { var b = C.bbox(geom(p).polygon); return Math.max(m, b.x + b.w); }, 0);
    var valid = st.overlaps === 0 && st.outside === 0 && !S.layout.unplaced.length;
    $('stats').innerHTML = [
      ['Cloth used', fmt(used / clothA * 100, 1) + '%', valid ? 'good' : ''],
      ['Best possible', fmt(S.layout.bestPossiblePct, 1) + '%', ''],
      ['Used length', fmt(C.fromIn(usedLen, u)) + ' ' + u + ' of ' + fmt(C.fromIn(L, u)), ''],
      ['Left over', fmt(C.fromIn(Math.max(0, L - usedLen), u)) + ' × ' + fmt(C.fromIn(W, u)) + ' ' + u, ''],
      ['Overlaps', String(st.overlaps), st.overlaps ? 'bad' : 'good'],
      ['Pieces placed', S.place.length + ' / ' + (S.place.length + S.layout.unplaced.length), S.layout.unplaced.length ? 'bad' : 'good'],
      ['Orders tried', String(S.layout.ordersTried), ''],
      ['Time', S.layout.ms + ' ms', '']
    ].map(function (x) { return '<div class="stat ' + x[2] + '"><b>' + x[1] + '</b><span>' + x[0] + '</span></div>'; }).join('');
    var sq = u === 'cm' ? 6.4516 : 1, msg;
    if (S.layout.tooSmallByArea) msg = '<div class="notice bad"><b>Cloth too small.</b> The pieces need ' + fmt(S.layout.piecesArea * sq, 0) + ' sq ' + u + ' but the cloth has only ' + fmt(clothA * sq, 0) + ' sq ' + u + '. No layout can exist - use a bigger cloth.</div>';
    else if (S.layout.unplaced.length) msg = '<div class="notice bad"><b>Some pieces do not fit:</b> ' + esc(S.layout.unplaced.join(', ')) + '. Try a longer cloth, smaller allowances or a smaller gap.</div>';
    else if (!valid) msg = '<div class="notice warn">' + (st.overlaps ? st.overlaps + ' overlap(s). ' : '') + (st.outside ? st.outside + ' piece(s) outside the cloth. ' : '') + 'Move the red pieces before exporting.</div>';
    else msg = '<div class="notice ok">✓ Valid layout: no overlaps, all pieces on the cloth.</div>';
    $('layoutMsg').innerHTML = msg;
    $('piecesTbl').innerHTML = '<tr><th>Piece</th><th>Size (' + u + ')</th><th>Area</th><th>Turn</th></tr>' + S.place.map(function (p, i) {
      var b = C.bbox(geom(p).polygon);
      return '<tr data-i="' + i + '" class="' + (i === S.selected ? 'sel' : '') + '"><td><i style="display:inline-block;width:10px;height:10px;border-radius:3px;background:' + COLORS[i % COLORS.length] + '"></i> ' + esc(p.name) + ' #' + p.id.split('_').pop() + '</td><td>' + fmt(C.fromIn(b.w, u)) + ' × ' + fmt(C.fromIn(b.h, u)) + '</td><td>' + fmt(p.area * sq, 0) + '</td><td>' + p.rot + '°</td></tr>';
    }).join('') + S.layout.unplaced.map(function (id) { return '<tr><td colspan="4" style="color:#c62828">' + esc(id) + ' - not placed</td></tr>'; }).join('');
    $('btnRot90').disabled = $('btnRot180').disabled = S.selected < 0;
    if (valid) unlock(6); else if (S.maxStep > 5) S.maxStep = 5;
    document.querySelectorAll('#stepper li').forEach(function (li) { li.classList.toggle('locked', +li.dataset.step > S.maxStep); });
  }
  function pathPts(g, pts, close) { g.beginPath(); pts.forEach(function (p, k) { if (k) g.lineTo(p[0], p[1]); else g.moveTo(p[0], p[1]); }); if (close) g.closePath(); }
  function drawMarks(g, marks, map, col, lw) {
    marks.forEach(function (mk) {
      var pts = mk.pts.map(map);
      g.setLineDash(mk.kind === 'grain' ? [] : [5, 4]); g.lineWidth = lw; g.strokeStyle = col; pathPts(g, pts, false); g.stroke();
      if (mk.kind === 'grain' && pts.length === 2) { // arrow heads both ends
        [[pts[0], pts[1]], [pts[1], pts[0]]].forEach(function (e) {
          var a = Math.atan2(e[0][1] - e[1][1], e[0][0] - e[1][0]), h = 6;
          g.beginPath(); g.moveTo(e[0][0], e[0][1]); g.lineTo(e[0][0] - h * Math.cos(a - 0.45), e[0][1] - h * Math.sin(a - 0.45));
          g.moveTo(e[0][0], e[0][1]); g.lineTo(e[0][0] - h * Math.cos(a + 0.45), e[0][1] - h * Math.sin(a + 0.45)); g.stroke();
        });
      }
    });
    g.setLineDash([]);
  }
  function label(g, p, x, y, fs, maxW, two) {
    g.font = '600 ' + fs + 'px sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.lineWidth = 3; g.strokeStyle = 'rgba(255,255,255,.9)'; g.fillStyle = '#1b1b25';
    var t = p.name.replace(/ \(.*\)/, ''); g.strokeText(t, x, y - (two ? fs * 0.55 : 0), maxW); g.fillText(t, x, y - (two ? fs * 0.55 : 0), maxW);
    if (two) { var b = C.bbox(geom(p).polygon); g.font = fs * 0.85 + 'px sans-serif'; var t2 = fmt(b.w) + '×' + fmt(b.h) + ' in'; g.strokeText(t2, x, y + fs * 0.6, maxW); g.fillText(t2, x, y + fs * 0.6, maxW); }
  }
  function renderLayoutTo(g, s, pad) {
    var L = S.clothL, W = S.clothW, st = pieceState();
    g.fillStyle = '#eef0f6'; g.fillRect(0, 0, L * s + 2 * pad, W * s + 2 * pad);
    g.fillStyle = '#fbf9f3'; g.fillRect(pad, pad, L * s, W * s);
    g.strokeStyle = 'rgba(38,34,98,.08)'; g.lineWidth = 1;
    for (var x = 6; x < L; x += 6) { g.beginPath(); g.moveTo(pad + x * s, pad); g.lineTo(pad + x * s, pad + W * s); g.stroke(); }
    for (var y = 6; y < W; y += 6) { g.beginPath(); g.moveTo(pad, pad + y * s); g.lineTo(pad + L * s, pad + y * s); g.stroke(); }
    g.strokeStyle = '#262262'; g.lineWidth = 2; g.strokeRect(pad, pad, L * s, W * s);
    var map = function (pt) { return [pad + pt[0] * s, pad + pt[1] * s]; };
    S.place.forEach(function (p, i) {
      var col = COLORS[i % COLORS.length], gm = geom(p);
      pathPts(g, gm.polygon.map(map), true);
      g.fillStyle = st.bad[i] ? 'rgba(198,40,40,.35)' : hexA(col, i === S.selected ? 0.42 : 0.24); g.fill();
      g.lineWidth = i === S.selected ? 3 : 1.6; g.strokeStyle = st.bad[i] ? '#c62828' : col; g.stroke();
      drawMarks(g, gm.marks, map, hexA(col, 0.9), 1);
      var b = C.bbox(gm.polygon), fs = Math.max(9, Math.min(14, s * 1.6));
      if (b.w * s > 34 && b.h * s > 14) label(g, p, pad + (b.x + b.w / 2) * s, pad + (b.y + b.h / 2) * s, fs, b.w * s - 4, b.h * s > 30);
    });
    g.textAlign = 'left'; g.textBaseline = 'alphabetic';
  }
  // the layout drawn on the cloth photo, in the photo's own perspective
  function renderPhotoTo(g, ps, H) {
    var iw = S.img.width * ps, ih = S.img.height * ps, st = pieceState();
    g.drawImage(S.img, 0, 0, iw, ih);
    var map = function (pt) { var q = C.applyH(H, pt); return [q[0] * ps, q[1] * ps]; };
    var dense = function (poly) { // split long edges so straight cloth lines stay right under perspective
      var out = []; for (var i = 0; i < poly.length; i++) { var a = poly[i], b = poly[(i + 1) % poly.length], n = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 3)); for (var k = 0; k < n; k++) out.push([a[0] + (b[0] - a[0]) * k / n, a[1] + (b[1] - a[1]) * k / n]); } return out;
    };
    var cq = S.corners.map(function (c) { return [c[0] * ps, c[1] * ps]; });
    g.save(); g.beginPath(); g.rect(0, 0, iw, ih); cq.forEach(function (p, k) { if (k) g.lineTo(p[0], p[1]); else g.moveTo(p[0], p[1]); }); g.closePath();
    g.fillStyle = 'rgba(12,12,30,.5)'; g.fill('evenodd'); g.restore();
    g.lineWidth = 2; g.strokeStyle = '#ffd27a'; pathPts(g, cq, true); g.stroke();
    var lw = Math.max(1.2, Math.min(2.5, iw / 500));
    S.place.forEach(function (p, i) {
      var col = COLORS[i % COLORS.length], gm = geom(p), pts = dense(gm.polygon).map(map);
      pathPts(g, pts, true);
      g.fillStyle = st.bad[i] ? 'rgba(220,40,40,.45)' : hexA(col, i === S.selected ? 0.55 : 0.38); g.fill();
      g.lineWidth = lw + 2.5; g.strokeStyle = 'rgba(255,255,255,.95)'; g.stroke();
      g.lineWidth = i === S.selected ? lw + 1.2 : lw; g.strokeStyle = st.bad[i] ? '#ff3b3b' : col; g.stroke();
      drawMarks(g, gm.marks, map, 'rgba(255,255,255,.95)', Math.max(1, lw * 0.7));
      var b = C.bbox(gm.polygon), c = map([b.x + b.w / 2, b.y + b.h / 2]);
      var e1 = map([b.x, b.y + b.h / 2]), e2 = map([b.x + b.w, b.y + b.h / 2]), e3 = map([b.x + b.w / 2, b.y]), e4 = map([b.x + b.w / 2, b.y + b.h]);
      var span = Math.max(Math.hypot(e2[0] - e1[0], e2[1] - e1[1]), Math.hypot(e4[0] - e3[0], e4[1] - e3[1])), small = Math.min(Math.hypot(e2[0] - e1[0], e2[1] - e1[1]), Math.hypot(e4[0] - e3[0], e4[1] - e3[1]));
      var fs = Math.max(9, Math.min(15, iw / 70));
      if (span > 34 && small > 12) label(g, p, c[0], c[1], fs, span - 4, small > 30);
    });
    g.textAlign = 'left'; g.textBaseline = 'alphabetic';
  }
  function hexA(h, a) { var n = parseInt(h.slice(1), 16); return 'rgba(' + (n >> 16) + ',' + (n >> 8 & 255) + ',' + (n & 255) + ',' + a + ')'; }
  (function layoutDrag() {
    var cv = $('cvLayout'), drag = null;
    function pos(e) {
      var r = cv.getBoundingClientRect(), dpr = window.devicePixelRatio || 1;
      var px = (e.clientX - r.left) * (cv.width / r.width) / dpr, py = (e.clientY - r.top) * (cv.height / r.height) / dpr;
      if (lay.mode === 'photo') return C.applyH(lay.Hinv, [px / lay.ps, py / lay.ps]);
      return [(px - lay.pad) / lay.s, (py - lay.pad) / lay.s];
    }
    cv.addEventListener('pointerdown', function (e) {
      if (!S.place) return; var p = pos(e), hit = -1;
      for (var i = S.place.length - 1; i >= 0; i--) if (C.pointInPoly(p, geom(S.place[i]).polygon)) { hit = i; break; }
      if (hit < 0) for (var j = S.place.length - 1; j >= 0; j--) { var b = C.bbox(geom(S.place[j]).polygon); if (p[0] >= b.x && p[0] <= b.x + b.w && p[1] >= b.y && p[1] <= b.y + b.h) { hit = j; break; } }
      S.selected = hit;
      if (hit >= 0) { drag = { i: hit, start: p, x: S.place[hit].x, y: S.place[hit].y }; cv.setPointerCapture(e.pointerId); e.preventDefault(); }
      drawLayout();
    });
    cv.addEventListener('pointermove', function (e) {
      if (!drag) return; var p = pos(e);
      S.place[drag.i].x = C.r2(drag.x + Math.round((p[0] - drag.start[0]) * 4) / 4);
      S.place[drag.i].y = C.r2(drag.y + Math.round((p[1] - drag.start[1]) * 4) / 4);
      drawLayout();
    });
    var end = function () { drag = null; };
    cv.addEventListener('pointerup', end); cv.addEventListener('pointercancel', end);
  })();
  function rotateSelected(deg) { var p = S.place[S.selected]; if (!p) return; p.rot = (p.rot + deg) % 360; drawLayout(); }
  $('btnRot90').onclick = function () { rotateSelected(90); };
  $('btnRot180').onclick = function () { rotateSelected(180); };
  $('btnRenest').onclick = function () { runNesting(); toast('Layout made again'); };
  $('viewToggle').addEventListener('click', function (e) { var b = e.target.closest('button'); if (b) { VIEW.mode = b.dataset.mode; drawLayout(); } });
  $('piecesTbl').addEventListener('click', function (e) { var tr = e.target.closest('tr[data-i]'); if (tr) { S.selected = +tr.dataset.i; drawLayout(); } });
  $('btnToExport').onclick = function () {
    var st = pieceState();
    if (S.layout.unplaced.length || st.overlaps || st.outside) { toast('The layout is not valid yet.'); return; }
    unlock(6); goStep(6);
  };

  /* ---------------- step 6: export & save ---------------- */
  function tplName() { return T.templates.filter(function (x) { return x.key === S.template; })[0].name; }
  function currentLayout() {
    var used = S.place.reduce(function (s, p) { return s + p.area; }, 0);
    return {
      cloth: { length: S.clothL, width: S.clothW, area: C.r2(S.clothL * S.clothW) },
      placements: S.place.map(function (p) { var g = geom(p); return { id: p.id, key: p.key, name: p.name, rot: p.rot, x: p.x, y: p.y, area: p.area, polygon: g.polygon.map(function (q) { return [C.r2(q[0]), C.r2(q[1])]; }), marks: g.marks }; }),
      utilizationPct: C.r2(used / (S.clothL * S.clothW) * 100), bestPossiblePct: S.layout.bestPossiblePct, unplaced: S.layout.unplaced
    };
  }
  function header(g, w, text) { g.fillStyle = '#262262'; g.fillRect(0, 0, w, 34); g.fillStyle = '#fff'; g.font = '600 15px sans-serif'; g.textBaseline = 'middle'; g.textAlign = 'left'; g.fillText(text, 12, 17); }
  function layoutPng(maxW) {
    var s = Math.min(12, (maxW || 1800) / S.clothL), pad = 20, cv = document.createElement('canvas');
    cv.width = Math.round(S.clothL * s + 2 * pad); cv.height = Math.round(S.clothW * s + 2 * pad + 34);
    var g = cv.getContext('2d'); g.save(); g.translate(0, 34); var keep = S.selected; S.selected = -1; renderLayoutTo(g, s, pad); S.selected = keep; g.restore();
    header(g, cv.width, tplName() + ' · cloth ' + S.clothL + ' × ' + S.clothW + ' in · used ' + currentLayout().utilizationPct + '%');
    return cv;
  }
  function photoPng(maxSide) {
    var ps = Math.min(1, (maxSide || 1600) / Math.max(S.img.width, S.img.height)), cv = document.createElement('canvas');
    cv.width = Math.round(S.img.width * ps); cv.height = Math.round(S.img.height * ps) + 34;
    var g = cv.getContext('2d'); g.save(); g.translate(0, 34); var keep = S.selected; S.selected = -1; renderPhotoTo(g, ps, clothToImage().H); S.selected = keep; g.restore();
    header(g, cv.width, tplName() + ' on your cloth · ' + S.clothL + ' × ' + S.clothW + ' in');
    return cv;
  }
  function renderExport() {
    $('exportPreview').src = layoutPng(1200).toDataURL('image/png');
    var hasPhoto = !!(S.img && S.corners);
    $('exportPhotoPreview').hidden = $('btnPhotoPng').hidden = !hasPhoto;
    if (hasPhoto) $('exportPhotoPreview').src = photoPng(1200).toDataURL('image/jpeg', 0.85);
    if (!$('jobName').value) $('jobName').value = tplName() + ' · ' + new Date().toLocaleDateString();
  }
  function jobTitle() { return $('jobName').value || 'cutting job'; }
  $('btnPng').onclick = function () { saveFile(safeName(jobTitle()) + '_layout.png', 'image/png', layoutPng(2400).toDataURL('image/png').split(',')[1]); };
  $('btnPhotoPng').onclick = function () { saveFile(safeName(jobTitle()) + '_on_photo.jpg', 'image/jpeg', photoPng(2400).toDataURL('image/jpeg', 0.92).split(',')[1]); };
  $('btnPdf').onclick = function () {
    try { var pdf = C.pdfLayout(currentLayout(), { title: jobTitle() }); saveFile(safeName(jobTitle()) + '_real_scale.pdf', 'application/pdf', b64FromString(pdf)); }
    catch (e) { toast(e.message, 4000); }
  };
  $('btnJson').onclick = function () {
    var j = jobRecord(false); saveFile(safeName(jobTitle()) + '.json', 'application/json', btoa(unescape(encodeURIComponent(JSON.stringify(j, null, 1)))));
  };
  function thumb(cv, max, q) { var s = Math.min(1, max / Math.max(cv.width, cv.height)), t = document.createElement('canvas'); t.width = Math.round(cv.width * s); t.height = Math.round(cv.height * s); t.getContext('2d').drawImage(cv, 0, 0, t.width, t.height); return { url: t.toDataURL('image/jpeg', q || 0.7), s: s }; }
  function jobRecord(withImages) {
    var rec = {
      id: S.savedId || ('J' + Date.now().toString(36)), name: jobTitle(), customer: $('jobCustomer').value, date: new Date().toISOString(),
      template: S.template, measurements_in: Object.assign({}, S.draft ? S.draft.measurements : S.meas), measurements_typed_in: Object.assign({}, S.meas), allowances_in: Object.assign({}, S.allow),
      cloth: { length_in: S.clothL, width_in: S.clothW, fabric: S.fabric, gap_in: S.gap }, layout: currentLayout()
    };
    if (withImages) {
      var ph = thumb(S.img, 640, 0.62); rec.photo = ph.url; rec.corners = S.corners.map(function (c) { return [C.r2(c[0] * ph.s), C.r2(c[1] * ph.s)]; });
      rec.layoutThumb = thumb(layoutPng(800), 480, 0.75).url;
      rec.overlayThumb = thumb(photoPng(800), 420, 0.72).url;
    } else rec.corners_px = S.corners.map(function (c) { return [C.r2(c[0]), C.r2(c[1])]; });
    return rec;
  }
  function loadJobs() { try { return JSON.parse(localStorage.getItem('scpc_jobs') || '[]'); } catch (e) { return []; } }
  function storeJobs(list) { localStorage.setItem('scpc_jobs', JSON.stringify(list)); }
  $('btnSave').onclick = function () {
    var rec = jobRecord(true), list = loadJobs().filter(function (j) { return j.id !== rec.id; });
    list.unshift(rec);
    try { storeJobs(list); S.savedId = rec.id; toast('Job saved'); }
    catch (e) { toast('Storage is full - delete some saved jobs first.', 4000); }
  };
  $('btnNewJob').onclick = function () { resetJob(); };
  function resetJob() {
    S.img = null; S.corners = null; S.layout = null; S.place = null; S.maxStep = 1; S.savedId = null; S.sample = null;
    $('jobName').value = ''; $('jobCustomer').value = ''; $('pickCustomer').value = ''; $('pickSize').value = '';
    showView('job'); goStep(1);
  }

  /* ---------------- saved jobs ---------------- */
  function renderSaved() {
    var list = loadJobs(), el = $('jobsList');
    $('savedCount').textContent = list.length + ' saved';
    if (!list.length) { el.innerHTML = '<div class="empty">No saved jobs yet. Make a layout and press "Save job".</div>'; return; }
    el.innerHTML = list.map(function (j) {
      var t = T.templates.filter(function (x) { return x.key === j.template; })[0];
      return '<div class="job" data-id="' + esc(j.id) + '"><div class="thumbs"><img alt="" src="' + (j.overlayThumb || j.photo) + '"><img alt="" src="' + j.layoutThumb + '"></div><div class="body"><b>' + esc(j.name) + '</b>' +
        '<p>' + esc(t ? t.name : j.template) + (j.customer ? ' · ' + esc(j.customer) : '') + '</p><p>Cloth ' + j.cloth.length_in + ' × ' + j.cloth.width_in + ' in · used ' + j.layout.utilizationPct + '%</p><p>' + new Date(j.date).toLocaleString() + '</p>' +
        '<div class="row"><button class="btn sm" data-open>Open</button><button class="btn sm" data-del>Delete</button></div></div></div>';
    }).join('');
  }
  $('jobsList').addEventListener('click', function (e) {
    var card = e.target.closest('.job'); if (!card) return; var id = card.dataset.id, list = loadJobs(), j = list.filter(function (x) { return x.id === id; })[0]; if (!j) return;
    if (e.target.closest('[data-del]')) {
      confirmBox('Delete "' + j.name + '"? Its photo and layout will be removed. This cannot be undone.').then(function (yes) {
        if (!yes) return; storeJobs(loadJobs().filter(function (x) { return x.id !== id; }));
        card.style.transition = 'opacity .25s, transform .25s'; card.style.opacity = 0; card.style.transform = 'scale(.95)';
        setTimeout(renderSaved, 260); toast('Job deleted');
      });
    } else if (e.target.closest('[data-open]')) openJob(j);
  });
  function openJob(j) {
    var im = new Image();
    im.onload = function () {
      var cv = document.createElement('canvas'); cv.width = im.naturalWidth; cv.height = im.naturalHeight; cv.getContext('2d').drawImage(im, 0, 0);
      S.img = cv; S.corners = j.corners; S.autoCorners = j.corners; S.detect = { confidence: 1 };
      S.clothL = j.cloth.length_in; S.clothW = j.cloth.width_in; S.fabric = j.cloth.fabric; S.gap = j.cloth.gap_in || 0;
      S.template = j.template; S.meas = Object.assign({}, j.measurements_typed_in || j.measurements_in); S.allow = Object.assign({}, j.allowances_in);
      try { draftPieces(); } catch (e) { toast('Could not open this job: ' + e.message, 4000); return; }
      S.layout = C.nest(S.pieces, S.clothL, S.clothW, { gap: S.gap, tries: 8 });
      var saved = (j.layout.placements || []).filter(function (p) { return pieceById(p.id) && p.x != null && p.y != null; });
      if (saved.length === S.pieces.length) { S.place = placeFrom(saved); S.layout.unplaced = []; }
      else S.place = placeFrom(S.layout.placements); // older saved format: placed again
      S.selected = -1; S.savedId = j.id; $('jobName').value = j.name; $('jobCustomer').value = j.customer || '';
      $('confPill').textContent = 'Saved job'; $('confPill').className = 'pill good';
      VIEW.mode = 'photo'; S.maxStep = 6; showView('job'); goStep(5);
    };
    im.src = j.photo;
  }

  /* ---------------- customers ---------------- */
  function table(el, rows, cols, extra) {
    el.innerHTML = '<tr>' + cols.map(function (c) { return '<th>' + esc(c.replace(/_in$/, '').replace(/_/g, ' ')) + '</th>'; }).join('') + (extra ? '<th></th>' : '') + '</tr>' +
      rows.map(function (r, i) { return '<tr>' + cols.map(function (c) { return '<td>' + esc(r[c]) + '</td>'; }).join('') + (extra ? '<td>' + extra(r, i) + '</td>' : '') + '</tr>'; }).join('');
  }
  function renderCustomers() {
    var q = ($('custSearch').value || '').toLowerCase();
    var rows = D.customers.filter(function (c) { return !q || JSON.stringify(c).toLowerCase().indexOf(q) >= 0 || (q === 'man' && c.gender === 'M') || (q === 'woman' && c.gender === 'F'); });
    table($('custTbl'), rows, Object.keys(D.customers[0]), function (r) { return '<button class="btn sm" data-cust="' + esc(r.customer_id) + '">Use</button>'; });
  }
  $('custSearch').addEventListener('input', renderCustomers);
  $('custTbl').addEventListener('click', function (e) {
    var b = e.target.closest('[data-cust]'); if (!b) return; var c = D.customers.filter(function (x) { return x.customer_id === b.dataset.cust; })[0];
    S.template = c.template; S.meas = {};
    var tpl = T.templates.filter(function (t) { return t.key === S.template; })[0];
    tpl.measurements.forEach(function (m) { S.meas[m] = Number(c[CUST_COL(m)]); });
    $('jobCustomer').value = c.customer_id; $('pickCustomer').value = c.customer_id; invalidateLayout();
    showView('job'); if (S.maxStep >= 4) goStep(4); else { goStep(1); toast('Sizes of ' + c.customer_id + ' are ready. Now add a cloth photo.'); }
  });
  table($('sizeTbl'), D.sizeChart, Object.keys(D.sizeChart[0]));
  table($('fabTbl'), D.fabrics, Object.keys(D.fabrics[0]));
  renderCustomers();

  /* ---------------- dataset (PC server only) ---------------- */
  var DS = { summary: null };
  function api(path) { return fetch(path, { cache: 'no-store' }).then(function (r) { if (!r.ok) throw new Error(r.status); return r.json(); }); }
  if (!isAndroid && location.protocol.indexOf('http') === 0) {
    api('api/ds/summary').then(function (s) { DS.summary = s; if (s.available) $('navDataset').hidden = false; }).catch(function () { });
  }
  function loadDataset() {
    var s = DS.summary; if (!s) return;
    $('dsPath').textContent = s.path;
    $('dsStats').innerHTML = [['Size on disk', fmt(s.size_gb, 2) + ' GB'], ['Photos', s.photos], ['Masks', s.masks], ['Videos', s.videos], ['Video frames', s.frames], ['Customers', s.customers], ['Cutting jobs', s.jobs], ['Train / val / test', (s.splits.train || 0) + ' / ' + (s.splits.val || 0) + ' / ' + (s.splits.test || 0)]]
      .map(function (x) { return '<div class="stat"><b>' + esc(String(x[1])) + '</b><span>' + x[0] + '</span></div>'; }).join('');
    $('dsCharts').innerHTML = Object.keys(s.counts).map(function (k) {
      var obj = s.counts[k], max = Math.max.apply(null, Object.keys(obj).map(function (x) { return obj[x]; }));
      return '<div class="chart"><h4>' + esc(k) + '</h4>' + Object.keys(obj).sort(function (a, b) { return obj[b] - obj[a]; }).map(function (x) {
        return '<div class="bar"><span>' + esc(x) + '</span><i style="width:' + (obj[x] / max * 100) + '%"></i><span>' + obj[x] + '</span></div>';
      }).join('') + '</div>';
    }).join('');
    if (!$('gallery').children.length) loadGallery();
  }
  function loadImg(src) { return new Promise(function (res, rej) { var im = new Image(); im.onload = function () { res(im); }; im.onerror = rej; im.src = src; }); }
  function loadGallery() {
    var g = $('gallery'); g.innerHTML = '<span class="spinner"></span>';
    api('api/ds/list?n=12&random=1&difficulty=' + encodeURIComponent($('dsFilter').value)).then(function (items) {
      g.innerHTML = '';
      items.forEach(function (it) {
        var fig = document.createElement('figure'), cv = document.createElement('canvas'), cap = document.createElement('figcaption');
        fig.appendChild(cv); fig.appendChild(cap); g.appendChild(fig);
        loadImg('ds/images/' + it.image).then(function (im) {
          var s = 460 / im.naturalWidth; cv.width = 460; cv.height = Math.round(im.naturalHeight * s);
          var x = cv.getContext('2d'); x.drawImage(im, 0, 0, cv.width, cv.height);
          var full = document.createElement('canvas'); full.width = im.naturalWidth; full.height = im.naturalHeight; full.getContext('2d').drawImage(im, 0, 0);
          var det = V.detectCloth(full.getContext('2d').getImageData(0, 0, full.width, full.height));
          var gt = C.orderCorners(it.label.corners_px), iou = V.quadIoU(det.corners, gt, full.width, full.height, 160);
          quad(x, gt, s, '#22d36b'); quad(x, det.corners, s, '#ffcc4d');
          cap.innerHTML = esc(it.image) + ' · ' + esc(it.label.difficulty) + ' · ' + esc(it.label.background) + ' · ' + esc(it.label.fabric) + '<br>IoU <b>' + iou.toFixed(3) + '</b> · real ' + it.label.real_length_in + '×' + it.label.real_width_in + ' in · typed: ' + esc(it.label.typed_case);
        }).catch(function () { cap.textContent = 'Could not load ' + it.image; });
      });
    }).catch(function (e) { g.textContent = 'Could not load photos: ' + e.message; });
  }
  function quad(x, q, s, col) { x.strokeStyle = col; x.lineWidth = 2; x.beginPath(); q.forEach(function (p, i) { if (i) x.lineTo(p[0] * s, p[1] * s); else x.moveTo(p[0] * s, p[1] * s); }); x.closePath(); x.stroke(); }
  $('btnShuffle').onclick = loadGallery; $('dsFilter').onchange = loadGallery;
  $('btnEval').onclick = function () {
    var n = +$('evalN').value, out = $('evalOut'), btn = this; btn.disabled = true;
    out.innerHTML = '<p><span class="spinner"></span> Loading list…</p>';
    api('api/ds/list?n=' + n + '&split=' + $('evalSplit').value).then(function (items) {
      var res = [], i = 0;
      function next() {
        if (i >= items.length) return finish();
        var it = items[i++];
        loadImg('ds/images/' + it.image).then(function (im) {
          var cv = document.createElement('canvas'); cv.width = im.naturalWidth; cv.height = im.naturalHeight; var g = cv.getContext('2d'); g.drawImage(im, 0, 0);
          var t0 = performance.now(), det = V.detectCloth(g.getImageData(0, 0, cv.width, cv.height)), ms = performance.now() - t0;
          var gt = C.orderCorners(it.label.corners_px), iou = V.quadIoU(det.corners, gt, cv.width, cv.height, 200);
          var ce = det.corners.reduce(function (s, c, k) { return s + Math.hypot(c[0] - gt[k][0], c[1] - gt[k][1]); }, 0) / 4;
          var chk = C.checkTypedSize(det.corners, it.label.typed_length_in, it.label.typed_width_in);
          // size error: real size read back through the detected outline (using the true width as the one known length)
          var a = C.quadAspect(det.corners), estL = it.label.real_width_in * a.ratio, sizeErr = Math.abs(estL - it.label.real_length_in) / it.label.real_length_in * 100;
          res.push({ image: it.image, iou: iou, ce: ce, ms: ms, sizeErr: sizeErr, d: it.label.difficulty, bg: it.label.background, fab: it.label.fabric, tc: it.label.typed_case, flagged: !chk.ok });
          out.innerHTML = '<p><span class="spinner"></span> ' + i + ' / ' + items.length + ' photos…</p>';
        }).catch(function () { }).then(function () { setTimeout(next, 0); });
      }
      function finish() {
        btn.disabled = false; if (!res.length) { out.textContent = 'No photos found.'; return; }
        var ious = res.map(function (r) { return r.iou; }).sort(function (a, b) { return a - b; });
        var q = function (arr, p) { var k = (arr.length - 1) * p, lo = Math.floor(k), hi = Math.ceil(k); return arr[lo] + (arr[hi] - arr[lo]) * (k - lo); };
        var mean = function (arr) { return arr.reduce(function (a, b) { return a + b; }, 0) / arr.length; };
        var q1 = q(ious, .25), q3 = q(ious, .75), lo = q1 - 1.5 * (q3 - q1);
        var group = function (key) { var m = {}; res.forEach(function (r) { (m[r[key]] = m[r[key]] || []).push(r.iou); }); return Object.keys(m).map(function (k) { return '<tr><td>' + esc(k) + '</td><td>' + m[k].length + '</td><td>' + mean(m[k]).toFixed(3) + '</td><td>' + (m[k].filter(function (v) { return v >= 0.9; }).length / m[k].length * 100).toFixed(0) + '%</td></tr>'; }).join(''); };
        var tcs = {}; res.forEach(function (r) { (tcs[r.tc] = tcs[r.tc] || [0, 0]); tcs[r.tc][0]++; if (r.flagged) tcs[r.tc][1]++; });
        var se = res.map(function (r) { return r.sizeErr; }).sort(function (a, b) { return a - b; });
        out.innerHTML = '<div class="stats" style="grid-template-columns:repeat(auto-fill,minmax(150px,1fr))">' + [
          ['Mean IoU', mean(ious).toFixed(3), mean(ious) >= 0.9 ? 'good' : 'bad'], ['Median IoU', q(ious, .5).toFixed(3), ''], ['IoU ≥ 0.90', (ious.filter(function (v) { return v >= 0.9; }).length / ious.length * 100).toFixed(0) + '%', ''],
          ['Mean corner error', mean(res.map(function (r) { return r.ce; })).toFixed(1) + ' px', ''], ['Median shape size error', q(se, .5).toFixed(2) + '%', q(se, .5) <= 2 ? 'good' : ''], ['Time per photo', mean(res.map(function (r) { return r.ms; })).toFixed(0) + ' ms', ''],
          ['IQR outliers (IoU < ' + lo.toFixed(3) + ')', String(res.filter(function (r) { return r.iou < lo; }).length), '']
        ].map(function (x) { return '<div class="stat ' + x[2] + '"><b>' + x[1] + '</b><span>' + x[0] + '</span></div>'; }).join('') + '</div>' +
          '<div class="charts"><div class="chart"><h4>By difficulty</h4><table class="tbl"><tr><th>Group</th><th>N</th><th>IoU</th><th>≥0.90</th></tr>' + group('d') + '</table></div>' +
          '<div class="chart"><h4>By background</h4><table class="tbl"><tr><th>Group</th><th>N</th><th>IoU</th><th>≥0.90</th></tr>' + group('bg') + '</table></div>' +
          '<div class="chart"><h4>"Shape does not match" warning by typed case</h4><table class="tbl"><tr><th>Typed case</th><th>N</th><th>Warned</th></tr>' + Object.keys(tcs).map(function (k) { return '<tr><td>' + esc(k) + '</td><td>' + tcs[k][0] + '</td><td>' + (tcs[k][1] / tcs[k][0] * 100).toFixed(0) + '%</td></tr>'; }).join('') + '</table></div></div>' +
          '<p class="muted small">Worst photos: ' + res.slice().sort(function (a, b) { return a.iou - b.iou; }).slice(0, 5).map(function (r) { return esc(r.image) + ' (' + r.iou.toFixed(2) + ', ' + esc(r.bg) + ')'; }).join(', ') + '</p>';
      }
      next();
    }).catch(function (e) { btn.disabled = false; out.textContent = 'Could not run: ' + e.message; });
  };

  /* ---------------- start ---------------- */
  $('aboutPlatform').textContent = isAndroid ? 'Running as the Android app (works offline).' : 'Running as the PC web app.';
  goStep(1);
  window.SCPC_APP = { state: S, goStep: goStep }; // for testing
  // Android back button: close dialog, go back one step, or return false to leave the app
  window.SCPC_BACK = function () {
    if (!$('modal').hidden) { $('modalNo').click(); return true; }
    var active = document.querySelector('.view.active');
    if (active && active.id !== 'view-job') { showView('job'); return true; }
    if (S.step > 1) { goStep(S.step - 1); return true; }
    return false;
  };
})();
