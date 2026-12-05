/* Bilfen 3D Yarış Ligi — menü, HUD ve ekran akışı */
(function () {
  "use strict";
  var BY = window.BY;
  function $(id) { return document.getElementById(id); }
  if (!window.THREE || !BY.Game) { $("err").hidden = false; return; }

  var THEMES = BY.THEMES, Audio = BY.Audio;
  var store = {
    get: function (k, d) { try { var v = localStorage.getItem("bilfenYaris:" + k); return v ? JSON.parse(v) : d; } catch (e) { return d; } },
    set: function (k, v) { try { localStorage.setItem("bilfenYaris:" + k, JSON.stringify(v)); } catch (e) {} }
  };
  Audio.muted = store.get("muted", false);

  var FLIGHT = THEMES.length, NCARDS = THEMES.length + 1, sim = null, flightMode = false;
  var screen = "menu", sel = store.get("lastTheme", 0), current = sel, attractTimer = null, game;
  var hasTouch = ("ontouchstart" in window) || (window.matchMedia && matchMedia("(pointer: coarse)").matches);
  if (hasTouch) document.body.classList.add("has-touch");

  /* ---------- logo görüntüsünü yükle, sonra motoru başlat ---------- */
  var img = new Image();
  img.onload = img.onerror = function () { BY.logoImg = img.naturalWidth ? img : null; (document.fonts && document.fonts.ready ? document.fonts.ready : Promise.resolve()).then(boot); };
  img.src = window.BILFEN_LOGO || "img/logo.png";

  function boot() {
    game = BY.game = new BY.Game($("c"), hooks);
    buildCards();
    showMenu();
    updateMuteBtn();
  }

  /* ---------- menü ---------- */
  function buildCards() {
    var wrap = $("cards"); wrap.innerHTML = "";
    THEMES.forEach(function (t, i) {
      var b = document.createElement("button");
      b.className = "rcard"; b.setAttribute("role", "option");
      b.style.setProperty("--a", t.grad[0]); b.style.setProperty("--b", t.grad[1]);
      var best = store.get("best:" + t.id, null);
      b.innerHTML = '<span class="num">' + (i + 1) + '</span><span class="emo">' + t.emoji + "</span><h3>" + t.title + "</h3><p><b>" + t.kind + "</b> · " + t.desc + "</p>" +
        '<span class="best">' + (best ? (["🥇", "🥈", "🥉"][best.place - 1] || "🏁") + " En iyi: " + best.place + ". · " + best.time.toFixed(1) + " sn · " + best.score + " puan" : "Henüz yarışılmadı") + "</span>";
      b.addEventListener("mouseenter", function () { if (!hasTouch) select(i); });
      b.addEventListener("click", function () { Audio.unlock(); select(i); startRace(i); });
      wrap.appendChild(b);
    });
    var fb = document.createElement("button");
    fb.className = "rcard wide"; fb.setAttribute("role", "option");
    fb.style.setProperty("--a", "#4aa7e0"); fb.style.setProperty("--b", "#0b2d5b");
    fb.innerHTML = '<span class="num">7</span><span class="tag">YENİ · SİMÜLATÖR</span><span class="emo">✈️</span><h3>Şehir Uçuşu</h3><p><b>Uçuş Simülatörü</b> · Havalimanından kalk, gökdelenlerin arasında serbestçe uç ve piste geri in. Klavyeyle ya da micro:bit\'i eğerek kumanda et!</p>' +
      '<span class="best">🛫 Kalkış · 🏙️ Serbest uçuş · 🛬 İniş · 🔌 micro:bit destekli</span>';
    fb.addEventListener("mouseenter", function () { if (!hasTouch) select(FLIGHT); });
    fb.addEventListener("click", function () { Audio.unlock(); select(FLIGHT); startRace(FLIGHT); });
    wrap.appendChild(fb);
    select(sel, true);
  }
  function select(i, quiet) {
    sel = (i + NCARDS) % NCARDS;
    var cards = $("cards").children;
    for (var k = 0; k < cards.length; k++) cards[k].classList.toggle("sel", k === sel);
    if (!quiet) Audio.sfx("select");
    if (screen === "menu") {
      clearTimeout(attractTimer);
      attractTimer = setTimeout(function () { if (screen === "menu" && current !== sel && sel !== FLIGHT) { current = sel; game.load(THEMES[sel].id, "attract"); } }, quiet ? 0 : 350);
    }
  }
  function showMenu() {
    exitFlight();
    screen = "menu";
    ["hud", "pause", "result", "countdown", "touch", "crash"].forEach(function (id) { $(id).hidden = true; });
    $("menu").hidden = false;
    buildCards();
    current = sel === FLIGHT ? 0 : sel; game.load(THEMES[current].id, "attract");
    Audio.engineSet(0, false, false);
  }

  /* ---------- uçuş simülatörü ---------- */
  function startFlight() {
    clearTimeout(attractTimer);
    store.set("lastTheme", FLIGHT);
    screen = "loading";
    ["menu", "result", "pause", "crash", "hud", "touch"].forEach(function (id) { $(id).hidden = true; });
    $("loading").hidden = false;
    setTimeout(function () {
      exitFlight();
      game.dispose(); current = -1;
      sim = new BY.Flight();
      sim.onCrash = function (why, st) {
        setTimeout(function () {
          if (!sim || !sim.crashed) return;
          $("cWhy").textContent = why;
          $("cTime").textContent = Math.round(st.t) + " sn"; $("cAlt").textContent = Math.round(st.alt) + " m"; $("cLand").textContent = st.landings;
          screen = "crash"; openModal("crash");
        }, 1500);
      };
      game.sim = sim; flightMode = true;
      Audio.engineStart("moto");
      $("loading").hidden = true; $("fhud").hidden = false;
      screen = "flight";
    }, 60);
  }
  function exitFlight() {
    if (!sim) return;
    game.sim = null; sim.dispose(); sim = null; flightMode = false;
    $("fhud").hidden = true; $("crash").hidden = true;
    Audio.engineStop();
  }
  $("fMb").addEventListener("click", function () { if (sim) sim.connectMicrobit(); });

  /* ---------- yarış ---------- */
  function startRace(i) {
    if (i === FLIGHT) { startFlight(); return; }
    clearTimeout(attractTimer);
    sel = current = i; store.set("lastTheme", i);
    screen = "loading";
    $("menu").hidden = true; $("result").hidden = true; $("pause").hidden = true;
    $("loading").hidden = false;
    setTimeout(function () {
      game.load(THEMES[i].id, "race");
      $("loading").hidden = true;
      $("hud").hidden = false; $("touch").hidden = !hasTouch;
      $("hTheme").textContent = THEMES[i].emoji + " " + THEMES[i].title + " · " + THEMES[i].kind;
      buildDots(); buildMap();
      lastHud = {};
      screen = "intro";
      setTimeout(function () { if (screen === "intro") { screen = "race"; game.startCountdown(); } }, 1600);
    }, 60);
  }
  /* ---------- mini harita ---------- */
  var map = null;
  function buildMap() {
    var T = game.track, cv = $("mm"), W = cv.width, H = cv.height, pad = 26;
    var pts = [], xmin = 1e9, xmax = -1e9;
    for (var s = 0; s <= T.L; s += 8) { var x = T.cx(s); pts.push([x, s]); xmin = Math.min(xmin, x); xmax = Math.max(xmax, x); }
    var mid = (xmin + xmax) / 2, half = Math.max((xmax - xmin) / 2, 18);
    function px(x) { return W / 2 + ((x - mid) / half) * (W / 2 - pad); }
    function py(s) { return H - pad - (s / T.L) * (H - pad * 2); }
    var bg = document.createElement("canvas"); bg.width = W; bg.height = H;
    var g = bg.getContext("2d"), th = game.theme;
    var gr = g.createLinearGradient(0, 0, 0, H); gr.addColorStop(0, th.grad[0]); gr.addColorStop(1, th.grad[1]);
    g.globalAlpha = 0.35; g.fillStyle = gr; BY.U.rrect(g, 0, 0, W, H, 22); g.fill(); g.globalAlpha = 1;
    function path() { g.beginPath(); pts.forEach(function (p, i) { i ? g.lineTo(px(p[0]), py(p[1])) : g.moveTo(px(p[0]), py(p[1])); }); }
    g.lineCap = g.lineJoin = "round";
    path(); g.strokeStyle = "rgba(0,0,0,.45)"; g.lineWidth = 22; g.stroke();
    path(); g.strokeStyle = "#ffffff"; g.lineWidth = 15; g.stroke();
    path(); g.strokeStyle = "#5d6b80"; g.lineWidth = 10; g.stroke();
    path(); g.setLineDash([8, 10]); g.strokeStyle = "rgba(255,255,255,.7)"; g.lineWidth = 2; g.stroke(); g.setLineDash([]);
    // başlangıç çizgisi
    var sx = px(T.cx(0)), sy = py(0);
    g.fillStyle = "#ffc93c"; g.fillRect(sx - 14, sy - 3, 28, 6);
    g.font = "900 15px Nunito, Arial"; g.textAlign = "center"; g.fillStyle = "#fff"; g.fillText("BAŞLA", sx, sy + 20);
    // bitiş: damalı şerit + bayrak
    var fx = px(T.cx(T.L)), fy = py(T.L);
    for (var i = 0; i < 6; i++) for (var j = 0; j < 2; j++) { g.fillStyle = (i + j) % 2 ? "#111" : "#fff"; g.fillRect(fx - 15 + i * 5, fy - 5 + j * 5, 5, 5); }
    g.font = "22px Arial"; g.fillText("🏁", fx + 22, fy + 2);
    g.font = "900 15px Nunito, Arial"; g.fillStyle = "#fff"; g.fillText("BİTİŞ", fx, fy - 12);
    map = { bg: bg, px: px, py: py, T: T };
  }
  function drawMap() {
    if (!map) return;
    var cv = $("mm"), g = cv.getContext("2d"), T = map.T, t = performance.now() / 1000;
    g.clearRect(0, 0, cv.width, cv.height); g.drawImage(map.bg, 0, 0);
    var me = null;
    game.racers.forEach(function (r) {
      if (r.me) { me = r; return; }
      var s = Math.min(r.s, T.L), x = map.px(T.cx(s) + r.u * 0.6), y = map.py(Math.max(0, s));
      g.beginPath(); g.arc(x, y, 7, 0, 7); g.fillStyle = "#" + new THREE.Color(r.color).getHexString(); g.fill();
      g.lineWidth = 2.5; g.strokeStyle = "#fff"; g.stroke();
    });
    var s = Math.min(me.s, T.L), x = map.px(T.cx(s) + me.u * 0.6), y = map.py(Math.max(0, s));
    g.beginPath(); g.arc(x, y, 14 + Math.sin(t * 6) * 3, 0, 7); g.fillStyle = "rgba(255,201,60,.35)"; g.fill();
    g.beginPath(); g.arc(x, y, 10, 0, 7); g.fillStyle = "#ffc93c"; g.fill(); g.lineWidth = 3.5; g.strokeStyle = "#0b2d5b"; g.stroke();
    g.font = "900 13px Nunito, Arial"; g.textAlign = "left"; g.lineWidth = 4; g.strokeStyle = "#0b2d5b";
    var lx = x > cv.width - 50 ? x - 50 : x + 14; g.strokeText("SEN", lx, y + 5); g.fillStyle = "#ffc93c"; g.fillText("SEN", lx, y + 5);
    var left = Math.max(0, Math.round(T.L - me.s));
    if (left !== map.left) { $("mmLeft").textContent = left; map.left = left; }
  }
  function buildDots() {
    var d = $("hDots"); d.innerHTML = "";
    game.racers.forEach(function (r) {
      var e = document.createElement("span"); e.className = "h-dot" + (r.me ? " me" : "");
      e.style.background = "#" + new THREE.Color(r.color).getHexString();
      if (r.me) e.textContent = "SEN";
      d.appendChild(e);
    });
  }

  var lastHud = {};
  var hooks = {
    hud: function (h) {
      if (h.place !== lastHud.place) { $("hPlace").textContent = h.place; $("hPlaceOf").textContent = "/" + h.total; }
      var t = h.t.toFixed(1); if (t !== lastHud.t) $("hTime").textContent = t;
      if (h.speed !== lastHud.speed) $("hSpeed").textContent = h.speed;
      $("spArc").style.strokeDashoffset = (157.1 * (1 - h.ratio)).toFixed(1);
      if (h.boost !== lastHud.boost) { $("boostTag").hidden = !h.boost; document.querySelector(".speedo").classList.toggle("boost", h.boost); }
      var me = h.prog.filter(function (p) { return p.me; })[0];
      $("hFill").style.width = (me.k * 100).toFixed(1) + "%";
      var dots = $("hDots").children;
      for (var i = 0; i < dots.length && i < h.prog.length; i++) dots[i].style.left = (h.prog[i].k * 100).toFixed(2) + "%";
      lastHud = { place: h.place, t: t, speed: h.speed, boost: h.boost };
      drawMap();
    },
    star: function (n) { $("hStars").textContent = n; bump($("hStars").parentNode); },
    placeUp: function (p) { var e = $("hPlace").parentNode; e.classList.remove("up"); void e.offsetWidth; e.classList.add("up"); popup("Geçtin! " + p + ". sıradasın", "gold"); },
    popup: function (t, c) { popup(t, c); },
    flash: function (c) { var f = $("flash"); f.className = "flash on" + (c === "blue" ? " blue" : ""); setTimeout(function () { f.className = "flash" + (c === "blue" ? " blue" : ""); }, 60); },
    count: function (n) {
      var c = $("countdown"); c.hidden = false;
      c.innerHTML = n > 0 ? "<b>" + n + "</b>" : '<b class="go">BAŞLA!</b>';
      if (n === 0) setTimeout(function () { c.hidden = true; }, 950);
    },
    finish: function (res) { showResult(res); }
  };
  function bump(el) { el.classList.remove("bump"); void el.offsetWidth; el.classList.add("bump"); }
  function popup(text, cls) {
    var box = $("popups"); if (box.children.length > 2) box.firstChild.remove();
    var p = document.createElement("div"); p.className = "popup " + (cls || ""); p.textContent = text;
    p.style.top = (30 + box.children.length * 8) + "%";
    box.appendChild(p); setTimeout(function () { p.remove(); }, 1150);
  }

  /* ---------- sonuç ---------- */
  var resTheme = 0;
  function showResult(res) {
    screen = "result"; resTheme = sel;
    var place = res.place, t = res.theme;
    var score = res.stars * 10 + [500, 350, 250, 150, 100, 50][place - 1] + Math.max(0, Math.round((t.length / t.vmax * 1.25 - res.time) * 5));
    $("rMedal").textContent = ["🥇", "🥈", "🥉", "🏁", "🏁", "🏁"][place - 1];
    $("rTitle").textContent = ["Birinci oldun! 🎉", "Harika! İkinci oldun!", "Tebrikler, üçüncüsün!", "Dördüncü oldun!", "Beşinci oldun!", "Altıncı oldun!"][place - 1];
    $("rTheme").textContent = t.emoji + " " + t.title + " · " + t.kind + (place > 3 ? " — Bir daha dene, podyum çok yakın!" : "");
    $("rPlace").textContent = place + ".";
    $("rTime").textContent = res.time.toFixed(1) + " sn";
    $("rStars").textContent = "⭐ " + res.stars;
    $("rScore").textContent = score;
    var best = store.get("best:" + t.id, null), be = $("rBest");
    if (!best || score > best.score) {
      store.set("best:" + t.id, { place: place, time: res.time, score: score });
      be.textContent = best ? "🎉 Yeni rekor! Eski rekor: " + best.score + " puan" : "🎉 İlk rekorun kaydedildi!"; be.className = "best new";
    } else { be.textContent = "Rekorun: " + best.score + " puan (" + best.place + ". · " + best.time.toFixed(1) + " sn)"; be.className = "best"; }
    $("hud").hidden = true; $("touch").hidden = true;
    openModal("result");
  }

  /* ---------- modallar (ok tuşlarıyla gezilebilir) ---------- */
  var modalSel = 0;
  function modalBtns() { var m = $(screen === "pause" ? "pause" : screen === "crash" ? "crash" : "result"); return m.querySelectorAll("[data-act]"); }
  function openModal(id) { $(id).hidden = false; modalSel = 0; paintModal(); }
  function paintModal() { var b = modalBtns(); for (var i = 0; i < b.length; i++) b[i].classList.toggle("sel", i === modalSel); }
  function doAct(act) {
    Audio.unlock();
    if (flightMode && sim) {
      $("pause").hidden = true; $("crash").hidden = true;
      if (act === "menu") { showMenu(); return; }
      if (act === "restart") { sim.reset(); sim.plane.root.visible = true; Audio.engineStart("moto"); }
      if (act === "fair") { sim.continueAir(); Audio.engineStart("moto"); }
      sim.paused = false; screen = "flight"; return;
    }
    if (act === "resume") { $("pause").hidden = true; screen = "race"; game.setPaused(false); }
    else if (act === "restart") { game.setPaused(false); startRace(sel); }
    else if (act === "next") { game.setPaused(false); select(sel + 1, true); startRace(sel); }
    else if (act === "menu") { game.setPaused(false); showMenu(); }
  }
  document.querySelectorAll("[data-act]").forEach(function (b) { b.addEventListener("click", function () { doAct(b.dataset.act); }); });
  function pause() {
    if (screen === "flight" && sim && !sim.crashed) { screen = "pause"; sim.paused = true; Audio.engineSet(0, false, false); openModal("pause"); return; }
    if (screen !== "race" || game.state === "finished") return;
    screen = "pause"; game.setPaused(true); openModal("pause");
  }
  $("pauseBtn").addEventListener("click", pause);

  /* ---------- klavye ---------- */
  function setKey(dir, on) { if (game) game.keys[dir] = on; var b = $(dir === "left" ? "tLeft" : "tRight"); b.classList.toggle("on", on); }
  window.addEventListener("keydown", function (e) {
    Audio.unlock();
    var k = e.key;
    if (k === "ArrowLeft" || k === "ArrowRight" || k === "ArrowUp" || k === "ArrowDown" || k === " ") e.preventDefault();
    if (screen === "menu") {
      if (k === "ArrowLeft" || k === "ArrowUp") select(sel - 1);
      else if (k === "ArrowRight" || k === "ArrowDown") select(sel + 1);
      else if (k === "Enter" || k === " ") startRace(sel);
      else if (k >= "1" && k <= "7") { select(+k - 1); startRace(+k - 1); }
      return;
    }
    if (screen === "race" || screen === "intro") {
      if (k === "ArrowLeft") setKey("left", true);
      else if (k === "ArrowRight") setKey("right", true);
      else if (k === "Escape" || k === "p" || k === "P") pause();
      return;
    }
    if (screen === "flight" && sim) {
      var fk = flightKey(k); if (fk) { sim.keys[fk] = true; e.preventDefault(); }
      if (k === "c" || k === "C" || k === "v" || k === "V") { sim.camMode = 1 - sim.camMode; sim.camPos = null; }
      else if (k === "i" || k === "I") { sim.mb.invert = !sim.mb.invert; sim.msg("micro:bit burun yönü " + (sim.mb.invert ? "ters çevrildi" : "normale döndü"), 2); }
      else if (k === "Escape" || k === "p" || k === "P") pause();
      return;
    }
    if (screen === "pause" || screen === "result" || screen === "crash") {
      var b = modalBtns();
      if (k === "ArrowLeft" || k === "ArrowUp") { modalSel = (modalSel - 1 + b.length) % b.length; paintModal(); Audio.sfx("select"); }
      else if (k === "ArrowRight" || k === "ArrowDown") { modalSel = (modalSel + 1) % b.length; paintModal(); Audio.sfx("select"); }
      else if (k === "Enter" || k === " ") doAct(b[modalSel].dataset.act);
      else if (k === "Escape") doAct(screen === "pause" ? "resume" : screen === "crash" ? "restart" : "menu");
    }
  });
  function flightKey(k) {
    return { ArrowLeft: "left", ArrowRight: "right", ArrowUp: "up", ArrowDown: "down", w: "thrUp", W: "thrUp", s: "thrDown", S: "thrDown" }[k];
  }
  window.addEventListener("keyup", function (e) {
    if (sim) { var fk = flightKey(e.key); if (fk) sim.keys[fk] = false; }
    if (e.key === "ArrowLeft") setKey("left", false);
    else if (e.key === "ArrowRight") setKey("right", false);
  });
  window.addEventListener("blur", function () {
    if (game) { setKey("left", false); setKey("right", false); }
    if (sim) for (var kk in sim.keys) sim.keys[kk] = false;
    if (screen === "race" || screen === "flight") pause();
  });
  document.addEventListener("visibilitychange", function () { if (document.hidden && (screen === "race" || screen === "flight")) pause(); });

  /* ---------- dokunmatik ---------- */
  [["tLeft", "left"], ["tRight", "right"]].forEach(function (p) {
    var b = $(p[0]);
    b.addEventListener("pointerdown", function (e) { e.preventDefault(); Audio.unlock(); setKey(p[1], true); try { b.setPointerCapture(e.pointerId); } catch (x) {} });
    ["pointerup", "pointercancel", "lostpointercapture"].forEach(function (ev) { b.addEventListener(ev, function () { setKey(p[1], false); }); });
  });

  /* ---------- ses ---------- */
  function updateMuteBtn() { $("menuMute").textContent = Audio.muted ? "🔇 Ses kapalı" : "🔊 Ses açık"; }
  $("menuMute").addEventListener("click", function () { Audio.unlock(); Audio.setMuted(!Audio.muted); store.set("muted", Audio.muted); updateMuteBtn(); });
  window.addEventListener("pointerdown", function () { Audio.unlock(); }, { once: true });
})();
