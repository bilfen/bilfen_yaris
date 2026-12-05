/* Bilfen 3D — Şehir Uçuşu (serbest uçuş simülatörü) */
(function () {
  "use strict";
  var THREE = window.THREE, BY = window.BY, U = BY.U, Audio = BY.Audio;
  var clamp = U.clamp, lerp = U.lerp, damp = U.damp, lam = U.lam, mesh = U.mesh, cnv = U.cnv, ctex = U.ctex;
  function $(id) { return document.getElementById(id); }

  var CELL = 72, ROAD = 16, BLOCK = CELL - ROAD, N = 7;          // şehir: 14 x 14 ada
  var CITY = N * CELL;                                            // şehir yarıçapı (504 m)
  var RWY = { x: 0, z0: 640, z1: 1160, w: 36 };                    // havalimanı pisti
  var GEAR_Y = 1.7, VR = 42, STALL = 29;                          // tekerlek yüksekliği, kalkış ve stall hızı (m/s)

  /* ---------- örnekli mesh yardımcısı ---------- */
  var _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _e = new THREE.Euler(), _p = new THREE.Vector3(), _s = new THREE.Vector3();
  function inst(parent, geo, mat, items, dynamic) {
    var im = new THREE.InstancedMesh(geo, mat, Math.max(1, items.length));
    items.forEach(function (it, i) {
      _m.compose(_p.set(it.p[0], it.p[1], it.p[2]), _q.setFromEuler(_e.set(0, it.ry || 0, 0)), _s.set(it.s[0], it.s[1], it.s[2]));
      im.setMatrixAt(i, _m); im.setColorAt(i, new THREE.Color(it.c == null ? 0xffffff : it.c));
    });
    if (!items.length) im.count = 0;
    im.instanceMatrix.needsUpdate = true; if (im.instanceColor) im.instanceColor.needsUpdate = true;
    if (dynamic) im.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    im.frustumCulled = false; parent.add(im);
    return im;
  }
  function pick(r, a) { return a[(r() * a.length) | 0]; }

  function bannerTex(text, sub) {
    var c = cnv(1024, 256), g = c.getContext("2d");
    g.fillStyle = "#fff"; g.fillRect(0, 0, 1024, 256);
    g.fillStyle = "#ffc93c"; g.fillRect(0, 228, 1024, 28);
    if (BY.logoImg) g.drawImage(BY.logoImg, text ? 30 : 112, text ? 64 : 34, text ? 400 : 800, text ? 103 : 205);
    if (text) {
      g.fillStyle = "#0b2d5b"; g.textAlign = "center"; g.textBaseline = "middle";
      g.font = "800 78px 'Baloo 2', Arial, sans-serif"; g.fillText(text, 730, sub ? 96 : 122);
      if (sub) { g.font = "800 42px Nunito, Arial, sans-serif"; g.fillStyle = "#0e5c93"; g.fillText(sub, 730, 172); }
    }
    return ctex(c);
  }

  /* ======================================================== */
  var Flight = (BY.Flight = function () {
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(65, 1, 0.5, 3400);
    this.keys = { left: false, right: false, up: false, down: false, thrUp: false, thrDown: false };
    this.mb = { roll: 0, pitch: 0, t: 0, on: false, invert: false };
    this.camMode = 0; this.time = 0; this.paused = false;
    this.rng = U.rngFrom(61206);
    this.build();
    this.reset();
    var self = this;
    this._rs = function () { self.resize(); };
    window.addEventListener("resize", this._rs);
    this.resize();
  });
  var F = Flight.prototype;

  F.resize = function () {
    var a = (this.camera.aspect = window.innerWidth / window.innerHeight);
    this.fovBase = a < 1 ? 65 + (1 - a) * 25 : 65;
    this.camera.updateProjectionMatrix();
  };

  /* ---------- dünya ---------- */
  F.build = function () {
    var S = this.scene, r = this.rng;
    var sc = cnv(4, 512), sg = sc.getContext("2d"), gr = sg.createLinearGradient(0, 0, 0, 512);
    gr.addColorStop(0, "#5e9fe0"); gr.addColorStop(0.5, "#a9cdee"); gr.addColorStop(0.75, "#e4eef6"); gr.addColorStop(1, "#e4eef6");
    sg.fillStyle = gr; sg.fillRect(0, 0, 4, 512);
    S.background = ctex(sc);
    S.fog = new THREE.Fog(0xdfe9f2, 300, 1900);
    S.add(new THREE.HemisphereLight(0xffffff, 0x8a9488, 0.95));
    var sun = new THREE.DirectionalLight(0xffffff, 0.55); sun.position.set(-300, 600, 250); S.add(sun);

    // zemin: çim + şehir asfaltı
    var gc = cnv(256, 256), gg = gc.getContext("2d"); gg.fillStyle = "#79b956"; gg.fillRect(0, 0, 256, 256);
    U.speck(gg, 256, 256, 1600, ["#6eae4b", "#85c463", "#669f45"], 1, 3, 0.8);
    var gt = ctex(gc, 300, 300);
    var ground = mesh(new THREE.PlaneGeometry(9000, 9000), lam(0xffffff, { map: gt }), 0, -0.05, 0); ground.rotation.x = -Math.PI / 2; S.add(ground);
    var asp = mesh(new THREE.PlaneGeometry(CITY * 2 + ROAD, CITY * 2 + ROAD), lam(0x6c7077), 0, 0.01, 0); asp.rotation.x = -Math.PI / 2; S.add(asp);

    // pencere dokusu
    var wc = cnv(64, 64), wg = wc.getContext("2d");
    wg.fillStyle = "#ffffff"; wg.fillRect(0, 0, 64, 64);
    wg.fillStyle = "#86b4e3"; wg.fillRect(12, 12, 40, 36); wg.fillStyle = "#b7d5f2"; wg.fillRect(12, 12, 40, 10);
    var winBase = ctex(wc);
    var roofMat = lam(0xb9bfc7);

    // adalar
    var plates = [], parks = [], trunks = [], leaves = [], ponds = [], units = [];
    var variants = {}, FOOT = [14, 18, 22], HTS = [14, 22, 32, 46, 64, 88, 120];
    var facade = [0xffffff, 0xf6d6b8, 0xd4e4f7, 0xf7cdc6, 0xece6d6, 0xffbf96, 0xe0e7ee];
    this.blds = []; this.grid = {};
    for (var i = -N; i < N; i++) for (var j = -N; j < N; j++) {
      var bx = i * CELL + CELL / 2, bz = j * CELL + CELL / 2;
      var park = (i === -1 && j === -1) || (i === 3 && j === -4) || (i === -5 && j === 2) || r() < 0.08;
      if (park) {
        parks.push({ p: [bx, 0.25, bz], s: [BLOCK, 0.5, BLOCK], c: 0x6cc04a });
        if (r() < 0.5) ponds.push({ p: [bx + (r() - 0.5) * 16, 0.55, bz + (r() - 0.5) * 16], s: [14, 0.1, 10], c: 0x4aa7e0 });
        for (var t = 0; t < 12; t++) {
          var tx = bx + (r() - 0.5) * (BLOCK - 8), tz = bz + (r() - 0.5) * (BLOCK - 8), ts = 0.8 + r() * 0.7;
          trunks.push({ p: [tx, 2, tz], s: [0.9, 3.5, 0.9], c: 0x7a4b2a });
          leaves.push({ p: [tx, 4.8 * ts + 1, tz], s: [4.5 * ts, 4.5 * ts, 4.5 * ts], c: pick(r, [0x3f9d3a, 0x56b04a, 0x2f8a3a, 0x67c24f]) });
        }
        continue;
      }
      plates.push({ p: [bx, 0.2, bz], s: [BLOCK, 0.4, BLOCK], c: 0xd8d8d4 });
      var dist = Math.hypot(bx, bz), hmax = Math.max(16, 130 - dist * 0.2);
      for (var a = 0; a < 2; a++) for (var b = 0; b < 2; b++) {
        if (r() < 0.1) continue;
        var f = pick(r, FOOT), hs = HTS.filter(function (h) { return h <= hmax; }), h = hs[Math.floor(Math.pow(r(), 1.4) * hs.length)];
        var lx = bx + (a - 0.5) * (BLOCK / 2) + (r() - 0.5) * (24 - f) * 0.5, lz = bz + (b - 0.5) * (BLOCK / 2) + (r() - 0.5) * (24 - f) * 0.5;
        var key = f + "_" + h;
        (variants[key] || (variants[key] = { f: f, h: h, items: [] })).items.push({ p: [lx, h / 2 + 0.4, lz], s: [1, 1, 1], c: pick(r, facade) });
        if (r() < 0.6) units.push({ p: [lx + (r() - 0.5) * f * 0.4, h + 1.4, lz + (r() - 0.5) * f * 0.4], s: [3, 2, 3], c: 0x9aa2ab });
        var bd = { x0: lx - f / 2, x1: lx + f / 2, z0: lz - f / 2, z1: lz + f / 2, h: h + 0.4, cx: lx, cz: lz };
        this.blds.push(bd);
        var gk = i + "," + j; (this.grid[gk] || (this.grid[gk] = [])).push(bd);
      }
    }
    var unit = new THREE.BoxGeometry(1, 1, 1);
    inst(S, unit, lam(0xffffff), plates); inst(S, unit, lam(0xffffff), parks); inst(S, unit, lam(0xffffff), ponds);
    inst(S, unit, lam(0xffffff), trunks); inst(S, unit, lam(0xffffff, { flatShading: true }), leaves); inst(S, unit, lam(0xffffff), units);
    Object.keys(variants).forEach(function (k) {
      var v = variants[k], tx = winBase.clone(); tx.needsUpdate = true;
      tx.wrapS = tx.wrapT = THREE.RepeatWrapping; tx.repeat.set(Math.round(v.f / 4.5), Math.round(v.h / 4));
      var side = lam(0xffffff, { map: tx });
      inst(S, new THREE.BoxGeometry(v.f, v.h, v.f), [side, side, roofMat, roofMat, side, side], v.items);
    });

    // yol çizgileri
    var dashes = [];
    for (var k = -N; k <= N; k++) for (var d = -CITY; d < CITY; d += 9) {
      var near = Math.abs(((d % CELL) + CELL) % CELL - 0) < ROAD / 2 + 1 || Math.abs(((d % CELL) + CELL) % CELL - CELL) < ROAD / 2 + 1;
      if (near) continue;
      dashes.push({ p: [k * CELL, 0.04, d], s: [0.5, 0.05, 4], c: 0xf2c230 });
      dashes.push({ p: [d, 0.04, k * CELL], s: [4, 0.05, 0.5], c: 0xf2c230 });
    }
    inst(S, unit, lam(0xffffff), dashes);

    // havalimanı
    var rl = RWY.z1 - RWY.z0, rz = (RWY.z0 + RWY.z1) / 2;
    S.add(mesh(new THREE.BoxGeometry(RWY.w, 0.1, rl), lam(0x4d5157), RWY.x, 0.05, rz));
    S.add(mesh(new THREE.BoxGeometry(ROAD, 0.1, RWY.z0 - CITY), lam(0x6c7077), 0, 0.04, (RWY.z0 + CITY) / 2));
    var rm = [];
    for (var z = RWY.z0 + 40; z < RWY.z1 - 40; z += 24) rm.push({ p: [RWY.x, 0.12, z], s: [0.8, 0.05, 12], c: 0xffffff });
    [RWY.z0 + 10, RWY.z1 - 10].forEach(function (zz) { for (var q = -6; q <= 6; q++) if (q) rm.push({ p: [RWY.x + q * 2.3, 0.12, zz], s: [1.2, 0.05, 14], c: 0xffffff }); });
    var lights = [];
    for (z = RWY.z0; z <= RWY.z1; z += 20) [-1, 1].forEach(function (sd) { lights.push({ p: [RWY.x + sd * (RWY.w / 2 + 1), 0.4, z], s: [0.6, 0.6, 0.6], c: z < RWY.z0 + 30 ? 0x44ff66 : 0xffe27a }); });
    inst(S, unit, lam(0xffffff), rm); inst(S, unit, U.glow(0xffffff), lights);
    var term = new THREE.Group();
    term.add(mesh(new THREE.BoxGeometry(26, 12, 70), lam(0xe9eef3), 0, 6, 0));
    term.add(mesh(new THREE.BoxGeometry(26.4, 4, 70.4), lam(0x7fb2e0), 0, 8, 0));
    term.add(mesh(new THREE.BoxGeometry(0.5, 10.6, 40.6), lam(0x0b2d5b), -6, 17.4, 0));
    var tb = mesh(new THREE.PlaneGeometry(40, 10), new THREE.MeshBasicMaterial({ map: bannerTex("HAVALİMANI", "6. SINIF IPT") }), -6.3, 17.4, 0); tb.rotation.y = -Math.PI / 2; term.add(tb);
    term.add(mesh(new THREE.BoxGeometry(0.6, 6, 0.6), lam(0x0b2d5b), -6, 9.5, -15)); term.add(mesh(new THREE.BoxGeometry(0.6, 6, 0.6), lam(0x0b2d5b), -6, 9.5, 15));
    term.position.set(RWY.x + 75, 0, rz); S.add(term);
    var tw = new THREE.Group();
    tw.add(mesh(new THREE.CylinderGeometry(2.5, 3.2, 28, 12), lam(0xe9eef3), 0, 14, 0));
    tw.add(mesh(new THREE.CylinderGeometry(5, 4, 5, 12), lam(0x4aa7e0, { emissive: 0x0a3050 }), 0, 30, 0));
    tw.add(mesh(new THREE.CylinderGeometry(5.6, 5.6, 1, 12), lam(0x0b2d5b), 0, 33, 0));
    tw.position.set(RWY.x + 60, 0, RWY.z0 + 40); S.add(tw);
    this.blds.push({ x0: term.position.x - 13, x1: term.position.x + 13, z0: rz - 35, z1: rz + 35, h: 23, cx: term.position.x, cz: rz, ap: true });
    this.blds.push({ x0: tw.position.x - 6, x1: tw.position.x + 6, z0: tw.position.z - 6, z1: tw.position.z + 6, h: 34, cx: tw.position.x, cz: tw.position.z, ap: true });

    // en yüksek binanın üstüne Bilfen panosu
    var tall = this.blds.filter(function (b) { return !b.ap; }).sort(function (a, b) { return (b.h - Math.hypot(b.cx, b.cz) * 0.05) - (a.h - Math.hypot(a.cx, a.cz) * 0.05); });
    [[tall[0], bannerTex("", "")], [tall[1], bannerTex("6. SINIF IPT", "BİLFEN UÇUŞ OKULU")]].forEach(function (t) {
      var b = t[0]; if (!b) return;
      var g = new THREE.Group();
      g.add(mesh(new THREE.BoxGeometry(0.6, 8, 0.6), lam(0x0b2d5b), -9, 4, 0)); g.add(mesh(new THREE.BoxGeometry(0.6, 8, 0.6), lam(0x0b2d5b), 9, 4, 0));
      g.add(mesh(new THREE.BoxGeometry(24.6, 6.6, 0.4), lam(0x0b2d5b), 0, 9, 0));
      var fr = mesh(new THREE.PlaneGeometry(24, 6), new THREE.MeshBasicMaterial({ map: t[1] }), 0, 9, 0.25); g.add(fr);
      var bk = mesh(new THREE.PlaneGeometry(24, 6), new THREE.MeshBasicMaterial({ map: t[1] }), 0, 9, -0.25); bk.rotation.y = Math.PI; g.add(bk);
      g.position.set(b.cx, b.h, b.cz); S.add(g);
      b.h += 12.5;
    });

    // bulutlar
    var puffs = [];
    for (var c = 0; c < 70; c++) {
      var cx = (r() - 0.5) * 3600, cz = (r() - 0.5) * 3600, cy = 230 + r() * 120;
      for (var pf = 0; pf < 5; pf++) { var ps = 14 + r() * 18; puffs.push({ p: [cx + (r() - 0.5) * 50, cy + (r() - 0.5) * 8, cz + (r() - 0.5) * 30], s: [ps * 1.4, ps * 0.8, ps], c: 0xffffff }); }
    }
    inst(S, new THREE.IcosahedronGeometry(1, 1), new THREE.MeshLambertMaterial({ color: 0xffffff, flatShading: true, transparent: true, opacity: 0.92 }), puffs);

    // trafik
    this.cars = [];
    for (var n = 0; n < 90; n++) {
      var ax = r() < 0.5 ? "x" : "z", ln = ((r() * (2 * N + 1)) | 0) - N, dir = r() < 0.5 ? 1 : -1;
      this.cars.push({ ax: ax, ln: ln * CELL + dir * 3.6, d: (r() - 0.5) * 2 * CITY, dir: dir, v: 7 + r() * 7, c: pick(r, [0xe53935, 0x1f6fd1, 0xffc400, 0xffffff, 0x2fbf4a, 0x222831, 0xff7a1a]) });
    }
    this.carBody = inst(S, new THREE.BoxGeometry(2.2, 1.2, 4.4), lam(0xffffff), this.cars.map(function (c) { return { p: [0, 0, 0], s: [1, 1, 1], c: c.c }; }), true);
    this.carTop = inst(S, new THREE.BoxGeometry(1.9, 0.9, 2.2), lam(0x24303f), this.cars.map(function () { return { p: [0, 0, 0], s: [1, 1, 1] }; }), true);

    // uçak
    this.plane = this.buildPlane(); S.add(this.plane.root);

    // patlama parçacıkları
    var NP = 160, pg = new THREE.BufferGeometry();
    this.fx = { pos: new Float32Array(NP * 3), col: new Float32Array(NP * 3), vel: new Float32Array(NP * 3), life: new Float32Array(NP), n: NP };
    pg.setAttribute("position", new THREE.BufferAttribute(this.fx.pos, 3)); pg.setAttribute("color", new THREE.BufferAttribute(this.fx.col, 3));
    var dot = cnv(64, 64), dg = dot.getContext("2d"), rg = dg.createRadialGradient(32, 32, 2, 32, 32, 30);
    rg.addColorStop(0, "rgba(255,255,255,1)"); rg.addColorStop(1, "rgba(255,255,255,0)"); dg.fillStyle = rg; dg.fillRect(0, 0, 64, 64);
    this.fx.pts = new THREE.Points(pg, new THREE.PointsMaterial({ size: 5, map: ctex(dot), vertexColors: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
    this.fx.pts.frustumCulled = false; S.add(this.fx.pts);

    this.buildMapBg();
  };

  F.buildPlane = function () {
    var root = new THREE.Group(), b = new THREE.Group(); root.add(b);
    var W = 0xf7f9fc, RED = 0xe53935;
    function box(w, h, d, c, x, y, z, m) { var o = mesh(new THREE.BoxGeometry(w, h, d), m || lam(c), x, y, z); b.add(o); return o; }
    box(1.5, 1.5, 7, W, 0, 0, 0);
    box(1.52, 0.3, 7.02, RED, 0, 0.15, 0);
    var nose = mesh(new THREE.CylinderGeometry(0.55, 0.78, 1.3, 12), lam(W), 0, 0, -4.1); nose.rotation.x = Math.PI / 2; b.add(nose);
    var sp = mesh(new THREE.ConeGeometry(0.4, 0.8, 12), lam(RED), 0, 0, -5.1); sp.rotation.x = -Math.PI / 2; b.add(sp);
    var prop = new THREE.Group(); prop.position.set(0, 0, -5.0); b.add(prop);
    prop.add(mesh(new THREE.BoxGeometry(0.2, 3.4, 0.08), lam(0x2a2f36)));
    var disc = mesh(new THREE.CircleGeometry(1.7, 24), new THREE.MeshBasicMaterial({ color: 0x9aa4b0, transparent: true, opacity: 0.18, side: THREE.DoubleSide })); prop.add(disc);
    box(1.15, 0.75, 1.9, 0, 0, 0.95, -1.3, lam(0x5aa0d8, { emissive: 0x123a5a }));
    box(12, 0.2, 2.0, W, 0, -0.15, -0.6);
    box(0.8, 0.22, 2.02, RED, -5.7, -0.15, -0.6); box(0.8, 0.22, 2.02, RED, 5.7, -0.15, -0.6);
    box(4.4, 0.14, 1.2, W, 0, 0.25, 3.2);
    var fin = box(0.16, 2.1, 1.5, W, 0, 1.3, 3.2);
    box(0.18, 0.5, 1.52, RED, 0, 2.3, 3.2);
    var lt = bannerTex("", ""); lt.repeat.set(1, 1);
    var logoM = new THREE.MeshBasicMaterial({ map: lt, transparent: true });
    [-1, 1].forEach(function (sd) { var lp = mesh(new THREE.PlaneGeometry(1.4, 0.36), logoM, sd * 0.1, 1.15, 3.2); lp.rotation.y = sd * Math.PI / 2; b.add(lp); });
    // iniş takımı
    var gear = new THREE.Group(); b.add(gear);
    [[-1.4, -0.4], [1.4, -0.4], [0, -3.4]].forEach(function (p) {
      gear.add(mesh(new THREE.BoxGeometry(0.15, 1.0, 0.15), lam(0x555b63), p[0], -1.1, p[1]));
      var w = mesh(new THREE.CylinderGeometry(0.35, 0.35, 0.25, 12), lam(0x222222), p[0], -1.45, p[1]); w.rotation.z = Math.PI / 2; gear.add(w);
    });
    return { root: root, prop: prop, gear: gear, fin: fin };
  };

  /* ---------- durum ---------- */
  F.reset = function () {
    this.pos = new THREE.Vector3(RWY.x, GEAR_Y, RWY.z1 - 30);
    this.yaw = 0; this.pitch = 0; this.roll = 0; this.v = 0; this.thr = 0.75;
    this.air = false; this.crashed = false; this.landed = false;
    this.flightT = 0; this.maxAlt = 0; this.dist = 0; this.vs = 0; this.landings = 0;
    this.camPos = null; this.camMode = 0;
    this.msg("Gaz açık! Hız 150 km/s'yi geçince <kbd>↑</kbd> ile kalkış yap", 6);
  };
  F.continueAir = function () {
    this.crashed = false; this.air = true;
    this.pos.y = Math.max(this.pos.y, 0) + 160; this.pitch = 0.05; this.roll = 0; this.v = 55; this.thr = 0.75;
    this.plane.root.visible = true; this.camPos = null;
    this.msg("Havada devam! Dikkatli uç ✈️", 3);
  };
  F.msg = function (html, sec) { this.msgT = sec || 3; var m = $("fMsg"); if (m) { m.innerHTML = html; m.classList.add("on"); } };

  F.forward = function (out) { return (out || new THREE.Vector3()).set(0, 0, -1).applyEuler(_e.set(this.pitch, this.yaw, this.roll, "YXZ")); };

  F.blocked = function (x, y, z) {
    var i = Math.floor(x / CELL), j = Math.floor(z / CELL), m = 2.5;
    var cand = (this.grid[i + "," + j] || []).concat(this.blds.filter(function (b) { return b.ap; }));
    for (var k = 0; k < cand.length; k++) {
      var b = cand[k];
      if (x > b.x0 - m && x < b.x1 + m && z > b.z0 - m && z < b.z1 + m && y < b.h + 0.8) return true;
    }
    return false;
  };

  F.crash = function (why) {
    if (this.crashed) return;
    this.crashed = true; this.plane.root.visible = false;
    Audio.sfx("hit"); Audio.engineSet(0, false, false);
    var fx = this.fx;
    for (var i = 0; i < fx.n; i++) {
      fx.pos.set([this.pos.x, Math.max(1, this.pos.y), this.pos.z], i * 3);
      var a = Math.random() * 6.28, e = Math.random() * 1.4, sp = 6 + Math.random() * 22;
      fx.vel.set([Math.cos(a) * Math.cos(e) * sp, Math.sin(e) * sp + 4, Math.sin(a) * Math.cos(e) * sp], i * 3);
      var c = i % 3 ? [1, 0.45 + Math.random() * 0.4, 0.1] : [0.6, 0.6, 0.6];
      fx.col.set(c, i * 3); fx.life[i] = 1 + Math.random() * 1.2;
    }
    this.shake = 1.2;
    if (this.onCrash) this.onCrash(why, { t: this.flightT, alt: this.maxAlt, dist: this.dist, landings: this.landings });
  };

  /* ---------- güncelle ---------- */
  F.update = function (dt) {
    this.time += dt;
    var k = this.keys, mbOn = this.mb.on && performance.now() - this.mb.t < 600;
    var inR = (k.left ? 1 : 0) - (k.right ? 1 : 0), inP = (k.up ? 1 : 0) - (k.down ? 1 : 0);
    if (mbOn && !inR && !inP) {
      var dz = function (v) { return Math.abs(v) < 0.12 ? 0 : clamp(v, -1, 1); };
      inR = dz(-this.mb.roll / 40); inP = dz((this.mb.invert ? 1 : -1) * this.mb.pitch / 35);
    }
    this.thr = clamp(this.thr + ((k.thrUp ? 1 : 0) - (k.thrDown ? 1 : 0)) * 0.45 * dt, 0, 1);
    if (this.msgT > 0) { this.msgT -= dt; if (this.msgT <= 0) { var m = $("fMsg"); if (m) m.classList.remove("on"); } }

    var fwd = this.forward();
    if (!this.crashed) {
      if (!this.air) {
        this.v = Math.max(0, this.v + (this.thr * 7.5 - 0.03 * this.v - (this.thr < 0.15 ? 5 : 0)) * dt);
        this.yaw += inR * 0.45 * dt * Math.min(1, this.v / 8);
        this.roll = damp(this.roll, 0, 6, dt);
        this.pitch = damp(this.pitch, inP > 0 && this.v > VR ? 0.2 : 0, 3, dt);
        if (inP > 0 && this.v < VR && this.v > 5 && !(this.msgT > 0)) this.msg("Biraz daha hızlan… (" + Math.round(VR * 3.6) + " km/s)", 1.2);
        if (this.pitch > 0.12 && this.v > VR) { this.air = true; this.msg("Kalkış başarılı! ✈️ İyi uçuşlar", 3); Audio.sfx("go"); }
        this.pos.x += -Math.sin(this.yaw) * this.v * dt; this.pos.z += -Math.cos(this.yaw) * this.v * dt; this.pos.y = GEAR_Y;
        if (this.landed && this.v < 3) { this.landed = false; this.msg("Uçak durdu. Tekrar kalkmak için gazı aç: <kbd>W</kbd>", 4); }
      } else {
        this.roll = damp(this.roll, inR * 0.85, inR ? 2.2 : 1.1, dt);
        this.pitch += inP * 0.7 * dt;
        if (!inP) this.pitch = damp(this.pitch, 0, 0.35, dt);
        this.pitch = clamp(this.pitch, -0.8, 0.8);
        if (this.v < STALL) { this.pitch = damp(this.pitch, -0.55, 1.4, dt); if (!(this.msgT > 0)) this.msg("⚠️ Hız çok düştü! Burnu indir, gazı aç (<kbd>W</kbd>)", 1.5); }
        this.yaw += Math.sin(this.roll) * 0.7 * dt * clamp(this.v / 50, 0.6, 1.3);
        var target = 28 + this.thr * 52;
        this.v = clamp(this.v + ((target - this.v) * 0.3 - Math.sin(this.pitch) * 9.8 * 0.75) * dt, 16, 115);
        fwd = this.forward();
        this.pos.addScaledVector(fwd, this.v * dt);
        this.vs = fwd.y * this.v;
        if (this.pos.y > 950) { this.pos.y = 950; this.pitch = Math.min(this.pitch, 0); }
        // yere temas
        if (this.pos.y <= GEAR_Y) {
          if (Math.abs(this.roll) < 0.32 && this.vs > -7 && this.pitch > -0.2) {
            this.air = false; this.landed = true; this.pos.y = GEAR_Y; this.pitch = 0; this.roll = 0; this.landings++;
            var onRwy = Math.abs(this.pos.x - RWY.x) < RWY.w / 2 && this.pos.z > RWY.z0 && this.pos.z < RWY.z1;
            this.msg(onRwy ? "Piste mükemmel iniş! 👏 Durmak için gazı kıs: <kbd>S</kbd>" : "Yumuşak iniş! 👏 Durmak için gazı kıs: <kbd>S</kbd>", 4);
            Audio.sfx("finish");
          } else this.crash(this.vs < -7 ? "Yere çok sert indin!" : "Yere çarptın!");
        }
      }
      if (!this.crashed && this.blocked(this.pos.x, this.pos.y - 1, this.pos.z)) this.crash("Binaya çarptın!");
      if (!this.crashed) {
        this.flightT += this.air ? dt : 0; this.maxAlt = Math.max(this.maxAlt, this.pos.y - GEAR_Y); this.dist += this.v * dt;
        if (Math.hypot(this.pos.x, this.pos.z) > 2700 && !(this.msgT > 0)) this.msg("Şehirden çok uzaklaştın, geri dön! 🧭", 2);
      }
    }
    // uçak modeli
    var P = this.plane;
    P.root.position.copy(this.pos); P.root.rotation.set(this.pitch, this.yaw, this.roll, "YXZ");
    P.prop.rotation.z += dt * (8 + this.thr * 50);
    P.gear.visible = this.pos.y < 60;
    // trafik
    for (var i = 0; i < this.cars.length; i++) {
      var c = this.cars[i]; c.d += c.dir * c.v * dt;
      if (c.d > CITY) c.d -= 2 * CITY; if (c.d < -CITY) c.d += 2 * CITY;
      var x = c.ax === "x" ? c.d : c.ln, z = c.ax === "x" ? c.ln : c.d, ry = c.ax === "x" ? Math.PI / 2 : 0;
      _q.setFromEuler(_e.set(0, ry, 0)); _s.set(1, 1, 1);
      _m.compose(_p.set(x, 0.7, z), _q, _s); this.carBody.setMatrixAt(i, _m);
      _m.compose(_p.set(x, 1.7, z), _q, _s); this.carTop.setMatrixAt(i, _m);
    }
    this.carBody.instanceMatrix.needsUpdate = this.carTop.instanceMatrix.needsUpdate = true;
    // parçacıklar
    var fx = this.fx;
    for (i = 0; i < fx.n; i++) {
      if (fx.life[i] <= 0) { fx.pos[i * 3 + 1] = -999; continue; }
      fx.life[i] -= dt; fx.vel[i * 3 + 1] -= 9 * dt;
      for (var a = 0; a < 3; a++) { fx.pos[i * 3 + a] += fx.vel[i * 3 + a] * dt; fx.col[i * 3 + a] *= 1 - dt * 0.9; }
    }
    fx.pts.geometry.attributes.position.needsUpdate = fx.pts.geometry.attributes.color.needsUpdate = true;

    this.updateCamera(dt, fwd);
    Audio.engineSet(this.crashed ? 0 : 0.25 + this.thr * 0.6 + this.v / 300, false, !this.crashed && !this.paused);
    this.drawHud();
  };

  F.updateCamera = function (dt, fwd) {
    var cam = this.camera, P = this.plane;
    if (this.crashed) {
      var a = this.time * 0.3;
      cam.position.set(this.pos.x + Math.sin(a) * 60, Math.max(this.pos.y, 0) + 30, this.pos.z + Math.cos(a) * 60);
      cam.up.set(0, 1, 0); cam.lookAt(this.pos.x, Math.max(0, this.pos.y), this.pos.z);
    } else if (this.camMode === 1) { // kokpit
      P.root.visible = false;
      cam.position.copy(new THREE.Vector3(0, 1.1, -1.6).applyEuler(_e.set(this.pitch, this.yaw, this.roll, "YXZ")).add(this.pos));
      cam.quaternion.setFromEuler(_e.set(this.pitch, this.yaw, this.roll, "YXZ"));
    } else {
      P.root.visible = true;
      var off = new THREE.Vector3(0, 4.2, 15).applyEuler(_e.set(this.pitch * 0.5, this.yaw, 0, "YXZ"));
      var want = off.add(this.pos);
      if (!this.camPos) this.camPos = want.clone();
      this.camPos.x = damp(this.camPos.x, want.x, 6, dt); this.camPos.y = damp(this.camPos.y, want.y, 6, dt); this.camPos.z = damp(this.camPos.z, want.z, 6, dt);
      if (this.camPos.y < 1.2) this.camPos.y = 1.2;
      cam.position.copy(this.camPos);
      cam.up.set(Math.sin(this.roll) * -0.25 * Math.cos(this.yaw), 1, Math.sin(this.roll) * 0.25 * Math.sin(this.yaw)).normalize();
      cam.lookAt(this.pos.x + fwd.x * 20, this.pos.y + fwd.y * 20 + 1.5, this.pos.z + fwd.z * 20);
    }
    if (this.shake > 0) { cam.position.x += (Math.random() - 0.5) * this.shake * 3; cam.position.y += (Math.random() - 0.5) * this.shake * 3; this.shake -= dt; }
    var fov = this.fovBase + clamp(this.v / 80, 0, 1.2) * 8;
    if (Math.abs(cam.fov - fov) > 0.05) { cam.fov = fov; cam.updateProjectionMatrix(); }
  };

  /* ---------- göstergeler ---------- */
  F.buildMapBg = function () {
    var cv = cnv(320, 320), g = cv.getContext("2d"), R = 1250, self = this;
    this.mapR = R;
    function m(v) { return 160 + (v / R) * 150; }
    g.fillStyle = "#79b956"; g.beginPath(); g.arc(160, 160, 158, 0, 7); g.fill();
    g.fillStyle = "#6c7077"; g.fillRect(m(-CITY - 8), m(-CITY - 8), m(CITY + 8) - m(-CITY - 8), m(CITY + 8) - m(-CITY - 8));
    this.blds.forEach(function (b) {
      if (b.ap) return;
      var k = clamp(b.h / 120, 0, 1);
      g.fillStyle = "rgb(" + Math.round(230 - k * 90) + "," + Math.round(235 - k * 80) + "," + Math.round(240 - k * 40) + ")";
      g.fillRect(m(b.x0), m(b.z0), Math.max(1.5, m(b.x1) - m(b.x0)), Math.max(1.5, m(b.z1) - m(b.z0)));
    });
    g.fillStyle = "#3d4147"; g.fillRect(m(RWY.x - RWY.w / 2) - 2, m(RWY.z0), m(RWY.w / 2) - m(-RWY.w / 2) + 4, m(RWY.z1) - m(RWY.z0));
    g.fillStyle = "#fff"; g.font = "900 14px Nunito, Arial"; g.textAlign = "center"; g.fillText("PİST", m(RWY.x) + 28, m((RWY.z0 + RWY.z1) / 2));
    g.fillText("K", 160, 18);
    this.mapBg = cv; this.mapM = m;
  };

  F.drawHud = function () {
    var deg = function (r) { return ((-r * 180 / Math.PI) % 360 + 360) % 360; };
    var hdg = deg(this.yaw), spd = Math.round(this.v * 3.6), alt = Math.max(0, Math.round(this.pos.y - GEAR_Y));
    $("fSpd").textContent = spd; $("fAlt").textContent = alt; $("fVs").textContent = (this.air ? this.vs : 0).toFixed(1);
    $("fThr").style.height = Math.round(this.thr * 100) + "%"; $("fThrT").textContent = Math.round(this.thr * 100) + "%";
    $("fSpdBox").classList.toggle("warn", this.air && this.v < STALL + 4);
    $("fAltBox").classList.toggle("warn", this.air && alt < 40 && this.vs < -3);
    $("fStatus").textContent = this.crashed ? "💥 KAZA" : !this.air ? (this.landed ? "🛬 İNİŞ YAPILDI" : "🛫 PİSTTE") : "✈️ UÇUŞTA";
    $("fMb").classList.toggle("on", this.mb.on);
    // yapay ufuk
    var h = $("fHorizon").getContext("2d"), W = 300, c = W / 2;
    h.clearRect(0, 0, W, W); h.save(); h.beginPath(); h.arc(c, c, c - 6, 0, 7); h.clip();
    h.translate(c, c); h.rotate(-this.roll); h.translate(0, this.pitch * 180);
    h.fillStyle = "#3d8fe0"; h.fillRect(-W, -W * 2, W * 2, W * 2);
    h.fillStyle = "#a3683a"; h.fillRect(-W, 0, W * 2, W * 2);
    h.strokeStyle = "#fff"; h.lineWidth = 3; h.beginPath(); h.moveTo(-W, 0); h.lineTo(W, 0); h.stroke();
    h.lineWidth = 2; h.font = "800 15px Nunito, Arial"; h.fillStyle = "#fff"; h.textAlign = "left";
    for (var p = -30; p <= 30; p += 10) { if (!p) continue; var y = -p * Math.PI / 180 * 180, w2 = p % 20 ? 22 : 40; h.beginPath(); h.moveTo(-w2, y); h.lineTo(w2, y); h.stroke(); h.fillText(Math.abs(p), w2 + 6, y + 5); }
    h.restore();
    h.strokeStyle = "#ffc93c"; h.lineWidth = 6; h.lineCap = "round";
    h.beginPath(); h.moveTo(c - 70, c); h.lineTo(c - 25, c); h.lineTo(c - 12, c + 14); h.moveTo(c + 70, c); h.lineTo(c + 25, c); h.lineTo(c + 12, c + 14); h.stroke();
    h.fillStyle = "#ffc93c"; h.beginPath(); h.arc(c, c, 5, 0, 7); h.fill();
    h.lineWidth = 8; h.strokeStyle = "#0b2d5b"; h.beginPath(); h.arc(c, c, c - 6, 0, 7); h.stroke();
    // pusula şeridi
    var g = $("fCompass").getContext("2d"), CW = 520, CH = 70;
    g.clearRect(0, 0, CW, CH);
    g.font = "900 20px Nunito, Arial"; g.textAlign = "center"; g.fillStyle = "#fff"; g.strokeStyle = "#fff";
    for (var dd = -60; dd <= 60; dd += 5) {
      var a = Math.round(hdg / 5) * 5 + dd, x = CW / 2 + (a - hdg) * 4, an = ((a % 360) + 360) % 360;
      g.lineWidth = 2; g.beginPath(); g.moveTo(x, 0); g.lineTo(x, an % 15 ? 10 : 20); g.stroke();
      if (an % 45 === 0) { var lab = { 0: "K", 45: "KD", 90: "D", 135: "GD", 180: "G", 225: "GB", 270: "B", 315: "KB" }[an]; g.fillStyle = an % 90 ? "#cfe3ff" : "#ffc93c"; g.fillText(lab, x, 44); g.fillStyle = "#fff"; }
      else if (an % 15 === 0) { g.font = "800 14px Nunito, Arial"; g.fillText(an, x, 40); g.font = "900 20px Nunito, Arial"; }
    }
    g.fillStyle = "#ffc93c"; g.beginPath(); g.moveTo(CW / 2 - 9, CH); g.lineTo(CW / 2 + 9, CH); g.lineTo(CW / 2, CH - 14); g.fill();
    $("fHdg").textContent = String(Math.round(hdg) % 360).padStart(3, "0") + "°";
    // harita
    var mp = $("fMap").getContext("2d"), m = this.mapM;
    mp.clearRect(0, 0, 320, 320); mp.drawImage(this.mapBg, 0, 0);
    var px = clamp(m(this.pos.x), 10, 310), pz = clamp(m(this.pos.z), 10, 310);
    mp.save(); mp.translate(px, pz); mp.rotate(-this.yaw);
    mp.fillStyle = "#ffc93c"; mp.strokeStyle = "#0b2d5b"; mp.lineWidth = 3;
    mp.beginPath(); mp.moveTo(0, -14); mp.lineTo(10, 10); mp.lineTo(0, 5); mp.lineTo(-10, 10); mp.closePath(); mp.fill(); mp.stroke();
    mp.restore();
    mp.lineWidth = 6; mp.strokeStyle = "#0b2d5b"; mp.beginPath(); mp.arc(160, 160, 157, 0, 7); mp.stroke();
  };

  F.dispose = function () {
    window.removeEventListener("resize", this._rs);
    this.scene.traverse(function (o) {
      if (o.geometry && !o.geometry.userData.keep) o.geometry.dispose();
      [].concat(o.material || []).forEach(function (mt) { if (mt.userData && mt.userData.keep) return; if (mt.map) mt.map.dispose(); mt.dispose(); });
    });
    if (this.scene.background) this.scene.background.dispose();
  };

  /* ---------- micro:bit (Web Serial) ---------- */
  F.connectMicrobit = function () {
    var self = this;
    if (!("serial" in navigator)) { this.msg("micro:bit bağlantısı için Chrome veya Edge tarayıcısı gerekiyor.", 4); return; }
    navigator.serial.requestPort({ filters: [{ usbVendorId: 0x0d28 }] }).then(function (port) {
      return port.open({ baudRate: 115200 }).then(function () {
        self.mb.on = true; self.msg("micro:bit bağlandı! Kartı eğerek uç 🎮", 3);
        var dec = new TextDecoderStream(); port.readable.pipeTo(dec.writable).catch(function () {});
        var reader = dec.readable.getReader(), buf = "";
        (function read() {
          reader.read().then(function (r) {
            if (r.done) { self.mb.on = false; return; }
            buf += r.value; var lines = buf.split(/\r?\n/); buf = lines.pop();
            lines.forEach(function (l) { var p = l.split(","); if (p.length >= 2 && !isNaN(+p[0]) && !isNaN(+p[1])) { self.mb.roll = +p[0]; self.mb.pitch = +p[1]; self.mb.t = performance.now(); } });
            read();
          }).catch(function () { self.mb.on = false; self.msg("micro:bit bağlantısı koptu.", 3); });
        })();
      });
    }).catch(function (e) { if (e && e.name !== "NotFoundError") self.msg("micro:bit bağlanamadı: " + e.message, 4); });
  };
})();
