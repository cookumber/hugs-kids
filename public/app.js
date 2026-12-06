(function () {
  "use strict";
  var $ = function (id) { return document.getElementById(id); };
  var store = {
    get: function (k) { try { return localStorage.getItem(k); } catch (e) { return null; } },
    set: function (k, v) { try { localStorage.setItem(k, v); } catch (e) {} },
    del: function (k) { try { localStorage.removeItem(k); } catch (e) {} }
  };

  // One random id per phone/browser, used for the device limit.
  var deviceId = store.get("hugs.device");
  if (!deviceId) {
    var b = new Uint8Array(16); crypto.getRandomValues(b);
    deviceId = Array.prototype.map.call(b, function (x) { return ("0" + x.toString(16)).slice(-2); }).join("");
    store.set("hugs.device", deviceId);
  }

  function show(id) {
    ["s-login", "s-wait", "s-app"].forEach(function (s) { $(s).hidden = s !== id; });
  }

  var me = null, items = [], timer = null, payInfo = null, current = null, earlyHours = 24;

  // Links can open a item (?p=12), your reservations (?mine=1) or new arrivals (?new=1).
  // ?join=shop comes from the QR code printed for the shop counter.
  var params = new URLSearchParams(location.search);
  if (params.get("join")) store.set("hugs.src", params.get("join"));
  var deepLink = { p: params.get("p"), mine: params.get("mine"), fresh: params.get("new") };
  if (location.search) history.replaceState(null, "", "/");

  async function api(path, opts) {
    var r = await fetch(path, Object.assign({ credentials: "same-origin" }, opts || {}));
    return { status: r.status, data: await r.json().catch(function () { return {}; }) };
  }

  /* ---------- Login ---------- */
  async function startLogin() {
    var r = await api("/api/auth/start", {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ deviceId: deviceId, src: store.get("hugs.src") || undefined })
    });
    if (!r.data.token) { $("tg-link").textContent = "Something went wrong, tap to retry"; return; }
    store.set("hugs.token", r.data.token);
    $("tg-link").href = $("tg-again").href = r.data.link;
  }

  $("tg-link").addEventListener("click", function () {
    show("s-wait");
    setWait("Check Telegram", "Tap Start in the Hugs Kids bot, then share your phone number. Come back here afterwards.");
    poll();
  });
  $("restart").addEventListener("click", function () { store.del("hugs.token"); boot(); });

  function setWait(t, txt) { $("wait-title").textContent = t; $("wait-text").textContent = txt; }

  function poll() {
    clearTimeout(timer);
    var token = store.get("hugs.token");
    if (!token) return boot();
    api("/api/auth/status?token=" + encodeURIComponent(token)).then(function (r) {
      var s = r.data.state;
      if (s === "ok") { store.del("hugs.token"); return loadApp(); }
      if (s === "expired") { store.del("hugs.token"); return boot(); }
      if (s === "pending") setWait("Waiting for approval", "Thank you! We'll approve you shortly. This page updates by itself.");
      if (s === "device") setWait("New device", "You already use Hugs Kids on other devices, so we need to approve this one. This page updates by itself.");
      if (s === "rejected" || s === "paused") {
        setWait("Account not active", "Please call or visit the shop and we'll sort it out.");
        return;
      }
      timer = setTimeout(poll, 4000);
    }).catch(function () { timer = setTimeout(poll, 8000); });
  }

  /* ---------- Catalog ---------- */
  async function loadApp() {
    var r = await api("/api/catalog");
    if (r.status === 401) return boot(true);
    store.del("hugs.src");
    me = r.data.me; items = r.data.items || [];
    if (r.data.early_hours != null) earlyHours = r.data.early_hours;
    if (!payInfo) { var pi = await api("/api/pay-info"); payInfo = pi.data || {}; }
    $("tier").hidden = me.tier !== "vip";
    var start = deepLink.mine && items.some(function (i) { return i.my_reservation; }) ? "__mine" : "All";
    buildChips(start);
    render(start);
    show("s-app");
    lastLoad = Date.now();
    alertsInit();
    if (deepLink.p) {
      var it = items.filter(function (i) { return String(i.id) === String(deepLink.p); })[0];
      if (it) openViewer(it);
    }
    deepLink = {};
  }

  var SAVED = "__saved", MINE = "__mine";
  var query = "", sizeF = "";
  // Kids sizes in the order parents expect.
  var SIZE_ORDER = ["0-3m","3-6m","6-9m","6-12m","9-12m","12-18m","18-24m","1T","2T","3T","4T","4-5","5-6","6-7","7-8","8-9","9-10","10-11","11-12","12-13","13-14"];
  function sizeRank(x) { var i = SIZE_ORDER.indexOf(String(x).toLowerCase().replace("t", "T")); if (i < 0) i = SIZE_ORDER.indexOf(x); return i < 0 ? 100 + (parseFloat(x) || 0) : i; }
  function buildSizeChips() {
    var all = [];
    items.forEach(function (i) { (i.sizes || []).forEach(function (z) { if (all.indexOf(z) < 0) all.push(z); }); });
    all.sort(function (a, b) { return sizeRank(a) - sizeRank(b); });
    if (all.indexOf(sizeF) < 0) sizeF = "";
    $("sizechips").innerHTML = [["", "Any size"]].concat(all.map(function (z) { return [z, z]; })).map(function (c) {
      return '<button type="button" class="chip' + (c[0] === sizeF ? " is-on" : "") + '" data-z="' + esc(c[0]) + '">' + esc(c[1]) + "</button>";
    }).join("");
    $("sizechips").hidden = all.length < 2;
  }
  function activeChip() {
    var on = document.querySelector(".chip.is-on");
    return on ? on.getAttribute("data-c") : "All";
  }
  function buildChips(active) {
    var cats = [];
    items.forEach(function (i) { if (i.category && cats.indexOf(i.category) < 0) cats.push(i.category); });
    var list = [["All", "All"]];
    if (items.some(function (i) { return i.my_reservation; })) list.push([MINE, "My reservations"]);
    if (items.some(function (i) { return i.wished; })) list.push([SAVED, "♥ Saved"]);
    cats.forEach(function (c) { list.push([c, c]); });
    if (!list.some(function (c) { return c[0] === active; })) active = "All";
    $("chips").innerHTML = list.map(function (c) {
      return '<button type="button" class="chip' + (c[0] === active ? " is-on" : "") + '" data-c="' + esc(c[0]) + '">' + esc(c[1]) + "</button>";
    }).join("");
    $("chips").hidden = list.length < 2;
    return active;
  }

  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }

  function render(cat) {
    buildSizeChips();
    var list = cat === "All" ? items
      : cat === SAVED ? items.filter(function (i) { return i.wished; })
      : cat === MINE ? items.filter(function (i) { return i.my_reservation; })
      : items.filter(function (i) { return i.category === cat; });
    if (sizeF) list = list.filter(function (i) { return !(i.sizes || []).length || i.sizes.indexOf(sizeF) >= 0; });
    if (query) {
      var q = query.toLowerCase();
      list = list.filter(function (i) { return (i.name + " " + (i.category || "") + " " + (i.sizes || []).join(" ") + " " + (i.colors || []).join(" ")).toLowerCase().indexOf(q) >= 0; });
    }
    $("empty").textContent = query || sizeF ? "Nothing matches. Message us and we'll check the back room." : "Nothing here yet. New arrivals are on their way 🧸";
    $("empty").hidden = list.length > 0;
    $("grid").innerHTML = list.map(function (i) {
      return '<button type="button" class="card" data-id="' + i.id + '">' +
        '<canvas class="card__img" data-key="' + esc(i.photo_key) + '"></canvas>' +
        (i.min_tier === "vip" ? '<span class="badge badge--card">VIP</span>'
          : i.early_until ? '<span class="badge badge--early">Early</span>'
          : i.exclusive && !i.my_reservation ? '<span class="tag tag--ex">★ Exclusive</span>' : "") +
        (i.wished ? '<span class="heart" aria-label="Saved">♥</span>' : "") +
        (i.my_reservation ? '<span class="tag tag--mine">' + (i.my_reservation.status === "confirmed" ? "Held for you" : "Awaiting confirmation") + "</span>"
          : "") +
        ((i.photos || []).length > 1 ? '<span class="count">' + i.photos.length + " photos</span>" : "") +
        '<span class="card__name">' + esc(i.name) + "</span>" +
        (i.price ? '<span class="card__price">' + esc(i.price) + "</span>" : "") +
        ((i.sizes || []).length ? '<span class="card__sizes">' + esc(i.sizes.join(" · ")) + "</span>" : "") +
        ((i.colors || []).length > 1 ? '<span class="card__colors" aria-label="' + esc(i.colors.join(", ")) + '">' + i.colors.map(function (c) { return '<i style="' + swatchStyle(c) + '"></i>'; }).join("") + "</span>" : "") +
        '<span class="card__stock' + (i.reserved ? " is-out" : i.available <= 3 ? " is-low" : "") + '">' +
          (i.reserved ? "Sold out" : i.available === 1 ? "Last one" : i.available <= 3 ? "Only " + i.available + " left" : "In stock") + "</span>" +
        "</button>";
    }).join("");
    lazy();
  }

  $("res-gift").addEventListener("change", function () { $("res-giftbox").hidden = !this.checked; });

  $("res-size").addEventListener("change", function () { $("res-error").hidden = true; });
  $("sizechips").addEventListener("click", function (e) {
    var b = e.target.closest("[data-z]"); if (!b) return;
    sizeF = b.getAttribute("data-z");
    render(activeChip());
  });
  $("q").addEventListener("input", function () { query = this.value.trim(); render(activeChip()); });

  $("chips").addEventListener("click", function (e) {
    var b = e.target.closest("[data-c]"); if (!b) return;
    Array.prototype.forEach.call(document.querySelectorAll(".chip"), function (x) { x.classList.toggle("is-on", x === b); });
    render(b.getAttribute("data-c"));
  });

  /* Photos are drawn onto a canvas with the viewer's phone number across them,
     so any screenshot that leaks shows who it came from. */
  var cache = {};
  function getImage(key) {
    if (!cache[key]) {
      cache[key] = fetch("/api/photo/" + encodeURIComponent(key), { credentials: "same-origin" })
        .then(function (r) {
          if (r.status === 403) { boot(true); throw new Error("paused"); }
          if (!r.ok) throw new Error("photo");
          return r.blob();
        })
        .then(function (b) { return createImageBitmap(b); })
        .then(function (bmp) { return monoReady.then(function () { return bmp; }); });
    }
    return cache[key];
  }

  // Set to true to put the viewer's phone number across every photo.
  var WATERMARK = false;

  // Small Hugs bear drawn into the corner of every photo.
  var mono = new Image();
  var monoReady = new Promise(function (res) { mono.onload = mono.onerror = res; setTimeout(res, 3000); });
  mono.src = "/img/bear.svg";

  // Every photo is shown as a centred square, so the collection looks even.
  function draw(canvas, bmp, small) {
    var w = bmp.width, h = bmp.height, s = Math.min(w, h), sx = (w - s) / 2, sy = (h - s) / 2;
    var size = Math.round(Math.min(s, small ? 600 : 1200));
    canvas.width = canvas.height = size;
    var c = canvas.getContext("2d");
    c.drawImage(bmp, sx, sy, s, s, 0, 0, size, size);
    if (mono.complete && mono.naturalWidth) {
      var mw = size * 0.085, mh = mw * mono.naturalHeight / mono.naturalWidth, pad = size * 0.035;
      c.save(); c.globalAlpha = 0.78; c.shadowColor = "rgba(0,0,0,.55)"; c.shadowBlur = size * 0.01;
      c.drawImage(mono, size - mw - pad, size - mh - pad, mw, mh);
      c.restore();
    }
    if (!WATERMARK) return;
    var mark = "HUGS KIDS · " + (me && me.phone ? me.phone : "");
    c.save();
    c.translate(canvas.width / 2, canvas.height / 2);
    c.rotate(-Math.PI / 6);
    var fs = Math.max(13, canvas.width / 20);
    c.font = "800 " + fs + "px Nunito, sans-serif";
    c.textAlign = "center";
    c.lineJoin = "round";
    c.lineWidth = Math.max(2, fs / 7);
    c.strokeStyle = "rgba(0,0,0,0.28)";
    c.fillStyle = "rgba(255,255,255,0.42)";
    var step = fs * 3.6;
    var gap = c.measureText(mark).width + fs * 2.5;
    for (var y = -canvas.height; y < canvas.height; y += step) {
      var off = (Math.round(y / step) % 2) * gap / 2;
      for (var x = -canvas.width - off; x < canvas.width; x += gap) {
        c.strokeText(mark, x, y); c.fillText(mark, x, y);
      }
    }
    c.restore();
  }

  var io = "IntersectionObserver" in window ? new IntersectionObserver(function (es) {
    es.forEach(function (e) {
      if (!e.isIntersecting) return;
      io.unobserve(e.target);
      var cv = e.target;
      getImage(cv.getAttribute("data-key")).then(function (bmp) { draw(cv, bmp, true); cv.classList.add("is-in"); }).catch(function () {});
    });
  }, { rootMargin: "200px" }) : null;

  function lazy() {
    Array.prototype.forEach.call(document.querySelectorAll("canvas[data-key]"), function (cv) {
      if (io) io.observe(cv);
      else getImage(cv.getAttribute("data-key")).then(function (bmp) { draw(cv, bmp, true); }).catch(function () {});
    });
  }

  $("grid").addEventListener("click", function (e) {
    var b = e.target.closest("[data-id]"); if (!b) return;
    var it = items.filter(function (i) { return String(i.id) === b.getAttribute("data-id"); })[0];
    openViewer(it);
  });

  function fmtWhen(ts) {
    try { return new Date(ts * 1000).toLocaleString(undefined, { weekday: "long", hour: "numeric", minute: "2-digit" }); } catch (e) { return ""; }
  }

  function openViewer(it) {
    $("v-early").hidden = !it.early_until;
    if (it.early_until) $("v-early").textContent = "VIP early access. Everyone else sees this from " + fmtWhen(it.early_until) + ".";
    $("v-cat").textContent = it.category || "";
    $("v-name").textContent = it.name;
    $("v-price").textContent = it.price || "";
    $("v-note").textContent = it.note || "Come and try it on at " + shopPlace() + "." + openText();
    $("v-excl").hidden = !it.exclusive;
    $("v-sizes-wrap").hidden = !(it.sizes || []).length;
    $("v-sizes").innerHTML = (it.sizes || []).map(function (z) { return "<span>" + esc(z) + "</span>"; }).join("");
    selColor = "";
    $("v-colors-wrap").hidden = !(it.colors || []).length;
    if (payInfo && payInfo.phone) { $("v-call").hidden = false; $("v-call").href = "tel:" + payInfo.phone.replace(/[^\d+]/g, ""); $("v-call").textContent = "Call us · " + payInfo.phone; }
    vKeys = it.photos && it.photos.length ? it.photos : [it.photo_key];
    resetFrame();
    showKey(0);
    vKeys.slice(1).forEach(function (k) { getImage(k).catch(function () {}); }); // ready before the swipe
    $("v-thumbs").innerHTML = vKeys.length > 1 ? vKeys.map(function (k, n) {
      return '<button type="button" class="thumb' + (n ? "" : " is-on") + '" data-n="' + n + '">' + (n + 1) + "</button>";
    }).join("") : "";
    $("v-frame").classList.toggle("is-many", vKeys.length > 1);
    current = it;
    paintColors();
    setupReserve(it);
    setupWish(it);
    if (!$("viewer").open) $("viewer").showModal();
  }

  /* ---------- Photo gallery: swipe (loops last → first), arrows, numbers ----------
     Two canvases sit side by side: the next photo is drawn into the hidden one
     first, then both slide together, so there is never a blank frame. */
  var vKeys = [], vAt = 0, sliding = false;
  var cvA = $("viewer-canvas"), cvB = $("viewer-canvas2"), cur = cvA, nxt = cvB, nxtIdx = -1;
  var EASE = "transform .34s cubic-bezier(.22,.61,.36,1)";
  function place(el, x, anim) {
    el.style.transition = anim ? EASE : "none";
    el.style.transform = "translate3d(" + x + "px,0,0)";
  }
  function hide(el) { el.style.transition = "none"; el.style.transform = "translate3d(300%,0,0)"; }
  function frameW() { return $("v-frame").clientWidth || 1; }
  function wrap(n) { return (n + vKeys.length) % vKeys.length; }
  function paintThumbs() {
    Array.prototype.forEach.call($("v-thumbs").children, function (x) { x.classList.toggle("is-on", +x.getAttribute("data-n") === vAt); });
  }
  function resetFrame() {
    cur = cvA; nxt = cvB; nxtIdx = -1; sliding = false;
    cur.width = cur.height = 1;
    place(cur, 0); hide(nxt);
  }
  function showKey(n) {
    vAt = wrap(n);
    var key = vKeys[vAt], el = cur;
    getImage(key).then(function (bmp) { if (vKeys[vAt] === key && cur === el) draw(el, bmp, false); }).catch(function () {});
    paintThumbs();
  }
  // Draw photo n into the hidden canvas (photos are already loaded, so this is instant).
  function prep(n) {
    n = wrap(n);
    if (nxtIdx === n) return Promise.resolve();
    nxtIdx = n;
    var key = vKeys[n], el = nxt;
    return getImage(key).then(function (bmp) { if (nxtIdx === n && nxt === el) draw(el, bmp, false); }).catch(function () {});
  }
  function slideTo(dir, target, fromX) {
    if (sliding || vKeys.length < 2) return;
    var n = wrap(target == null ? vAt + dir : target), W = frameW();
    sliding = true;
    prep(n).then(function () {
      place(cur, fromX || 0); place(nxt, dir * W + (fromX || 0));
      void nxt.offsetWidth;
      place(cur, -dir * W, true); place(nxt, 0, true);
      setTimeout(function () {
        var old = cur; cur = nxt; nxt = old;
        nxtIdx = vAt; vAt = n;
        hide(nxt);
        paintThumbs();
        sliding = false;
      }, 350);
    });
  }
  (function () {
    var frame = $("v-frame"), x0 = null, y0 = 0, dx = 0, lock = null, dir = 0;
    frame.addEventListener("touchstart", function (e) {
      if (e.touches.length > 1 || vKeys.length < 2 || sliding) return;
      x0 = e.touches[0].clientX; y0 = e.touches[0].clientY; dx = 0; lock = null; dir = 0;
    }, { passive: true });
    frame.addEventListener("touchmove", function (e) {
      if (x0 == null) return;
      var mx = e.touches[0].clientX - x0, my = e.touches[0].clientY - y0;
      if (!lock && (Math.abs(mx) > 8 || Math.abs(my) > 8)) lock = Math.abs(mx) > Math.abs(my) ? "x" : "y";
      if (lock !== "x") return;
      e.preventDefault();
      dx = mx;
      var d = mx < 0 ? 1 : -1;
      if (d !== dir) { dir = d; prep(vAt + dir); }
      place(cur, dx); place(nxt, dir * frameW() + dx); // the next photo follows your finger
    }, { passive: false });
    frame.addEventListener("touchend", function () {
      if (x0 == null) return;
      x0 = null;
      if (lock !== "x") return;
      if (Math.abs(dx) > Math.min(60, frameW() * 0.18)) slideTo(dir, null, dx);
      else { place(cur, 0, true); place(nxt, dir * frameW(), true); }
    });
    frame.addEventListener("click", function (e) {
      var g = e.target.closest("[data-go]"); if (g) slideTo(+g.getAttribute("data-go"));
    });
    $("v-thumbs").addEventListener("click", function (e) {
      var t = e.target.closest("[data-n]"); if (!t) return;
      var n = +t.getAttribute("data-n");
      if (n !== vAt) slideTo(n > vAt ? 1 : -1, n);
    });
    document.addEventListener("keydown", function (e) {
      if (!$("viewer").open || /INPUT|TEXTAREA/.test(document.activeElement.tagName)) return;
      if (e.key === "ArrowRight") slideTo(1);
      if (e.key === "ArrowLeft") slideTo(-1);
    });
  })();

  /* ---------- Wishlist ---------- */
  function setupWish(it) {
    var b = $("v-wish");
    b.classList.toggle("is-on", !!it.wished);
    b.querySelector(".wish__heart").textContent = it.wished ? "♥" : "♡";
    $("v-wish-text").textContent = it.reserved
      ? (it.wished ? "We'll tell you when it's back" : "Notify me when it's back")
      : (it.wished ? "Saved to your wishlist" : "Save to my wishlist");
    b.hidden = !!it.my_reservation;
  }
  $("v-wish").addEventListener("click", async function () {
    var it = current; if (!it) return;
    it.wished = !it.wished;
    setupWish(it);
    var r = await api("/api/wish", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ productId: it.id, on: it.wished }) });
    if (r.status !== 200) { it.wished = !it.wished; setupWish(it); return; }
    render(buildChips(activeChip()));
    // Saving a item is the moment alerts make sense: offer them if they're off.
    if (it.wished && (alertState === "off" || alertState === "install")) showAlerts(true);
  });
  $("viewer").addEventListener("click", function (e) {
    if (e.target === this || e.target.closest("[data-close]")) this.close();
  });

  /* ---------- Reserve (free hold to try in store, or pay first if payment accounts are set) ---------- */
  function shopPlace() { return (payInfo && payInfo.place) || "the shop"; }
  function openText() { return payInfo && payInfo.hours ? " We're open " + payInfo.hours + "." : ""; }
  function holdText() { return payInfo && payInfo.hold_days ? "We hold it for " + payInfo.hold_days + " days after we confirm." : "We keep it for you until you pick it up."; }

  /* ---------- Delivery: fee by straight-line distance from the shop ---------- */
  var deliv = { on: false, lat: null, lng: null, area: "", fee: null, km: null };
  function kmBetween(aLat, aLng, bLat, bLng) {
    var R = 6371, rad = Math.PI / 180, dLat = (bLat - aLat) * rad, dLng = (bLng - aLng) * rad;
    var h = Math.pow(Math.sin(dLat / 2), 2) + Math.cos(aLat * rad) * Math.cos(bLat * rad) * Math.pow(Math.sin(dLng / 2), 2);
    return 2 * R * Math.asin(Math.sqrt(h));
  }
  function feeFor(d) {
    var c = payInfo.delivery;
    if (d > c.max_km) return null;
    return Math.max(c.base, Math.round((c.base + c.per_km * d) / 50) * 50);
  }
  function birr(n) { return Math.round(n).toLocaleString("en-US") + " Birr"; }
  function showQuote() {
    var q = $("res-quote");
    if (!deliv.on || (deliv.lat == null && !deliv.area)) { q.hidden = true; refreshAmount(); return; }
    q.hidden = false;
    q.classList.toggle("is-far", deliv.fee == null && deliv.km != null);
    q.textContent = deliv.km == null ? "We'll work out the fee for " + deliv.area + " when you send it."
      : deliv.fee == null ? "That's more than " + payInfo.delivery.max_km + " km from the shop. Please call us and we'll work it out."
      : "About " + deliv.km.toFixed(1) + " km from the shop · delivery " + birr(deliv.fee);
    refreshAmount();
  }
  function refreshAmount() {
    if (!current) return;
    var fee = deliv.on && deliv.fee ? deliv.fee : 0;
    if (paidMode()) $("res-amount").textContent = amountText(current.price, fee);
    else $("res-amount").textContent = deliv.on
      ? (fee ? "Delivery " + birr(fee) + ". We'll confirm in Telegram and call before we come." : "Choose your location to see the delivery fee.")
      : "Free. We put it aside so you can come and try it on.";
  }
  function setHow(v) {
    deliv.on = v === "deliver";
    $("res-deliv").hidden = !deliv.on;
    showQuote();
  }
  function resetDeliv() {
    deliv = { on: false, lat: null, lng: null, area: "", fee: null, km: null };
    var d = payInfo && payInfo.delivery;
    $("res-how").hidden = !d;
    $("res-deliv").hidden = true;
    $("res-gps").textContent = "📍 Use my location";
    if (d) $("res-area").innerHTML = '<option value="">Choose your area</option>' + d.areas.map(function (a) { return "<option>" + esc(a) + "</option>"; }).join("");
    $("res-quote").hidden = true;
  }
  $("res-how").addEventListener("change", function (e) { if (e.target.name === "how") setHow(e.target.value); });
  $("res-area").addEventListener("change", function () {
    deliv.area = this.value; deliv.lat = deliv.lng = null; deliv.km = null; deliv.fee = null;
    $("res-gps").textContent = "📍 Use my location";
    if (deliv.area) quoteArea(deliv.area);
    else showQuote();
  });
  // The fee for an area comes from the server, which holds the area list.
  async function quoteArea(area) {
    var r = await api("/api/delivery-quote?area=" + encodeURIComponent(area));
    if (deliv.area !== area) return;
    if (r.status === 200) { deliv.km = r.data.km; deliv.fee = r.data.fee; }
    showQuote();
  }
  $("res-gps").addEventListener("click", function () {
    var b = this;
    if (!navigator.geolocation) { b.textContent = "Location isn't available. Choose your area below."; return; }
    b.disabled = true; b.textContent = "Finding you…";
    navigator.geolocation.getCurrentPosition(function (pos) {
      b.disabled = false;
      deliv.lat = pos.coords.latitude; deliv.lng = pos.coords.longitude; deliv.area = ""; $("res-area").value = "";
      deliv.km = kmBetween(payInfo.delivery.lat, payInfo.delivery.lng, deliv.lat, deliv.lng);
      deliv.fee = feeFor(deliv.km);
      b.textContent = "📍 Using your location";
      showQuote();
    }, function () {
      b.disabled = false; b.textContent = "Couldn't get your location. Choose your area below.";
    }, { enableHighAccuracy: true, timeout: 15000, maximumAge: 60000 });
  });
  function paidMode() { return !!(payInfo && payInfo.paid); }
  function fmtDate(ts) {
    try { return new Date(ts * 1000).toLocaleDateString(undefined, { weekday: "long", day: "numeric", month: "short" }); } catch (e) { return ""; }
  }
  function amountText(price, fee) {
    fee = fee || 0;
    var pct = payInfo.deposit_percent || 100;
    var n = parseFloat(String(price || "").replace(/,/g, "").replace(/[^0-9.]/g, ""));
    var plus = fee ? " + " + fee.toLocaleString("en-US") + " Birr delivery" : "";
    if (!n) return (pct < 100 ? "Pay a " + pct + "% deposit" : "Pay the price shown") + plus + ".";
    var v = Math.round(n * pct / 100);
    return pct < 100 ? "Deposit to pay: " + (v + fee).toLocaleString("en-US") + " Birr (" + pct + "%" + plus + "). The rest when you get it."
      : "Amount to pay: " + (v + fee).toLocaleString("en-US") + " Birr" + (fee ? " (" + v.toLocaleString("en-US") + " + " + fee.toLocaleString("en-US") + " delivery)" : "");
  }
  /* ---------- Colors: swatches in the viewer and the reserve form share one choice ---------- */
  var selColor = "";
  var COLORS = {
    pink: "#f7a8c4", "light pink": "#fbd3e0", "hot pink": "#ff4fa0", rose: "#e8879c", blush: "#f6c9c4", fuchsia: "#d63aa8", magenta: "#d63aa8",
    red: "#d9302f", maroon: "#7d1f2b", burgundy: "#7d1f2b", wine: "#6e1f33", coral: "#ff7f6a", peach: "#ffc2a1", orange: "#ff8a2a",
    yellow: "#ffd23f", mustard: "#d9a520", gold: "#d4af37", cream: "#f6eedc", ivory: "#fbf6e9", beige: "#e6d5b8", khaki: "#c3b091", nude: "#e3bc9a",
    brown: "#7b5134", tan: "#c99a6b", camel: "#c19a6b", chocolate: "#5a3825", green: "#3fae5a", mint: "#9ee5c8", sage: "#a9bfa0", olive: "#7a7d3a",
    lime: "#b5e550", teal: "#1f9e9a", turquoise: "#33c6c4", aqua: "#6fdde0", blue: "#3f7fe0", "light blue": "#a9d2f5", "sky blue": "#8ecdf5", sky: "#8ecdf5",
    "baby blue": "#bfe0f7", navy: "#1f2f5c", "navy blue": "#1f2f5c", denim: "#4f6d93", purple: "#8a4fd1", lilac: "#c8a8ee", lavender: "#d5c4f2", violet: "#8a4fd1",
    grey: "#9a9ea6", gray: "#9a9ea6", "light grey": "#cfd2d6", "light gray": "#cfd2d6", "dark grey": "#55585e", "dark gray": "#55585e", silver: "#c4c8cd", charcoal: "#3d4045",
    black: "#1d1d1f", white: "#ffffff", "off white": "#f7f3ea", "off-white": "#f7f3ea"
  };
  function swatchStyle(c) {
    var k = String(c).toLowerCase(), hex = COLORS[k];
    if (!hex) { var w = k.split(/[\s-]+/); for (var n = w.length - 1; n >= 0 && !hex; n--) hex = COLORS[w[n]]; }
    if (/multi|rainbow|mix|print/.test(k)) return "background:conic-gradient(#ff6b6b,#ffd23f,#3fae5a,#3f7fe0,#8a4fd1,#ff6b6b)";
    return "background:" + (hex || "repeating-linear-gradient(45deg,#eee 0 4px,#fff 4px 8px)");
  }
  function paintColors() {
    var it = current, cs = (it && it.colors) || [];
    var html = cs.map(function (c) {
      var on = c === selColor;
      return '<button type="button" class="swatch' + (on ? " is-on" : "") + '" role="radio" aria-checked="' + on + '" data-c="' + esc(c) + '">' +
        '<i style="' + swatchStyle(c) + '"></i><span>' + esc(c) + "</span></button>";
    }).join("");
    $("v-colors").innerHTML = html; $("res-colors").innerHTML = html;
    $("v-color-name").textContent = selColor ? " · " + selColor : "";
    $("res-color-name").textContent = selColor ? ": " + selColor : "";
  }
  function pickColor(c) {
    selColor = c; paintColors(); $("res-error").hidden = true;
    var it = current, i = (it.colors || []).indexOf(c);
    if (it.color_photos && i >= 0) {
      var n = vKeys.indexOf(it.color_photos[i]);
      if (n >= 0 && n !== vAt) slideTo(n > vAt ? 1 : -1, n);
    }
  }
  ["v-colors", "res-colors"].forEach(function (id) {
    $(id).addEventListener("click", function (e) {
      var b = e.target.closest("[data-c]"); if (b) pickColor(b.getAttribute("data-c"));
    });
  });

  function setupReserve(it) {
    var form = $("res-form"), st = $("v-status"), btn = $("v-reserve");
    form.hidden = true; $("res-error").hidden = true; form.reset();
    st.hidden = true; btn.hidden = true;
    if (it.my_reservation) {
      var mr = it.my_reservation;
      st.hidden = false;
      var sz = (mr.size ? " in size " + mr.size : "") + (mr.color ? (mr.size ? ", " : " in ") + mr.color : "");
      var until = mr.hold_until ? " until " + fmtDate(mr.hold_until) : "";
      st.textContent = mr.status === "confirmed"
        ? (mr.delivery
          ? "🛵 Confirmed" + sz + ". We'll deliver it to " + (mr.del_address || "you") + " and call before we arrive."
          : mr.gift_name
          ? "🎁 Ready for " + mr.gift_name + sz + until + ". They give their name and pickup code #" + mr.id + " at " + shopPlace() + "." + openText()
          : "🧸 Ready for you" + sz + until + " at " + shopPlace() + ". Pickup code #" + mr.id + "." + openText())
        : (paidMode() ? "We received your payment details and will confirm shortly."
          : mr.delivery ? "We got your delivery request" + (sz ? " for the one" + sz : "") + ". We'll confirm in Telegram."
          : "We got your reservation" + (sz ? " for the one" + sz : "") + ". We'll confirm in Telegram once it's put aside.") + (mr.gift_name ? " It will be held for " + mr.gift_name + "." : "");
      return;
    }
    if (it.reserved) { st.hidden = false; st.textContent = "Sold out for now. Tap below and we'll tell you when it's back."; return; }
    if (!payInfo || !payInfo.enabled) return;
    btn.hidden = false;
    if (it.available > 0 && it.available <= 3) { st.hidden = false; st.textContent = it.available === 1 ? "Only one left 🧸" : "Only " + it.available + " left 🧸"; }
  }
  $("v-reserve").addEventListener("click", function () {
    var it = current; if (!it) return;
    this.hidden = true;
    var sizes = it.sizes || [];
    $("res-size-wrap").hidden = !sizes.length;
    $("res-size").innerHTML = '<option value="">Choose a size</option>' + sizes.map(function (z) { return "<option>" + esc(z) + "</option>"; }).join("");
    $("res-color-wrap").hidden = !(it.colors || []).length;
    paintColors();
    $("res-paid").hidden = !paidMode();
    resetDeliv();
    if (!paidMode()) {
      refreshAmount();
      $("res-accounts").innerHTML = "";
      $("res-note").textContent = holdText() + " Pay when you get it.";
      $("res-giftbox").hidden = true;
      $("res-form").hidden = false;
      $("res-submit").textContent = "Reserve it";
      return;
    }
    $("res-submit").textContent = "Send for confirmation";
    refreshAmount();
    var acc = [];
    if (payInfo.telebirr) acc.push("<div><span>Telebirr</span>" + esc(payInfo.telebirr) + "</div>");
    (payInfo.banks || []).forEach(function (b) { acc.push("<div><span>Bank</span>" + esc(b) + "</div>"); });
    $("res-accounts").innerHTML = acc.join("");
    $("res-note").textContent = holdText();
    $("res-giftbox").hidden = true;
    $("res-form").hidden = false;
    (sizes.length ? $("res-size") : $("res-txn")).focus();
  });

  // Shrink big phone screenshots before uploading.
  function shrink(file) {
    return createImageBitmap(file).then(function (bmp) {
      var k = Math.min(1, 1600 / Math.max(bmp.width, bmp.height));
      var c = document.createElement("canvas"); c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
      c.getContext("2d").drawImage(bmp, 0, 0, c.width, c.height);
      return new Promise(function (res) { c.toBlob(function (b) { res(b || file); }, "image/jpeg", 0.85); });
    }).catch(function () { return file; });
  }

  $("res-form").addEventListener("submit", async function (e) {
    e.preventDefault();
    var err = $("res-error"), sub = $("res-submit"); err.hidden = true;
    var label = sub.textContent;
    var size = $("res-size").value;
    if ((current.sizes || []).length && !size) { err.textContent = "Please choose a size."; err.hidden = false; return; }
    if ((current.colors || []).length && !selColor) { err.textContent = "Please choose a color."; err.hidden = false; $("res-colors").scrollIntoView({ block: "center", behavior: "smooth" }); return; }
    var f = $("res-file").files[0];
    if (paidMode() && !$("res-txn").value.trim()) { err.textContent = "Please enter the transaction number."; err.hidden = false; return; }
    if (paidMode() && !f) { err.textContent = "Please attach the payment screenshot."; err.hidden = false; return; }
    sub.disabled = true; sub.textContent = "Sending…";
    var fd = new FormData();
    fd.append("productId", current.id);
    fd.append("size", size);
    fd.append("color", selColor);
    if (deliv.on) {
      if (deliv.lat == null && !deliv.area) { err.textContent = "Please share your location or choose your area for delivery."; err.hidden = false; sub.disabled = false; sub.textContent = label; return; }
      if (deliv.km != null && deliv.fee == null) { err.textContent = "That's too far for our delivery. Please call us."; err.hidden = false; sub.disabled = false; sub.textContent = label; return; }
      if (!$("res-addr").value.trim()) { err.textContent = "Please tell us where to deliver (building, street, landmark)."; err.hidden = false; sub.disabled = false; sub.textContent = label; return; }
      fd.append("delivery", "1");
      if (deliv.lat != null) { fd.append("lat", deliv.lat); fd.append("lng", deliv.lng); } else fd.append("area", deliv.area);
      fd.append("address", $("res-addr").value.trim());
      fd.append("dphone", $("res-dphone").value.trim());
    }
    if (paidMode()) { fd.append("txn", $("res-txn").value); fd.append("proof", await shrink(f), "proof.jpg"); }
    var gift = $("res-gift").checked;
    if (gift) {
      var gname = $("res-gname").value.trim(), gphone = $("res-gphone").value.trim();
      if (!gname || gphone.replace(/\D/g, "").length < 9) {
        err.textContent = "Please enter the name and phone number of the person picking it up."; err.hidden = false;
        sub.disabled = false; sub.textContent = label; return;
      }
      fd.append("gift", "1"); fd.append("giftName", gname); fd.append("giftPhone", gphone); fd.append("giftNote", $("res-gnote").value.trim());
    }
    var r = await fetch("/api/reserve", { method: "POST", body: fd, credentials: "same-origin" });
    var d = await r.json().catch(function () { return {}; });
    sub.disabled = false; sub.textContent = label;
    if (!r.ok) { err.textContent = d.error && d.error.length > 12 ? d.error : "Something went wrong, please try again or call us."; err.hidden = false; return; }
    current.my_reservation = { id: d.id, status: "pending", size: size || null, color: selColor || null, delivery: deliv.on, del_address: deliv.on ? $("res-addr").value.trim() : null, gift_name: gift ? $("res-gname").value.trim() : null };
    current.available = Math.max(0, (current.available || 1) - 1);
    if (current.available <= 0) current.reserved = true;
    $("res-form").hidden = true;
    setupReserve(current);
    setupWish(current);
    render(buildChips(activeChip()));
    if (alertState === "off" || alertState === "install") showAlerts(true);
  });

  // Discourage the easy ways of saving photos.
  document.addEventListener("contextmenu", function (e) { if (e.target.tagName === "CANVAS") e.preventDefault(); });

  /* ---------- Alerts (web push) ----------
     Android: works in the browser and when installed.
     iPhone (iOS 16.4+): only after Add to Home Screen, so we show the steps. */
  var isIOS = /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  var standalone = (window.matchMedia && matchMedia("(display-mode: standalone)").matches) || navigator.standalone === true;
  var pushOK = "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
  var alertState = "none"; // none | install | off | on | blocked

  function keyBytes(b64) {
    var s = atob(b64.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((b64.length + 3) % 4));
    return Uint8Array.from(s, function (c) { return c.charCodeAt(0); });
  }
  async function currentSub() {
    if (!pushOK) return null;
    var reg = await navigator.serviceWorker.ready;
    return reg.pushManager.getSubscription();
  }

  async function alertsInit() {
    if (pushOK) {
      var sub = await currentSub().catch(function () { return null; });
      if (sub && Notification.permission === "granted") {
        alertState = "on";
        // Keep the server's copy fresh (it's quiet if nothing changed).
        api("/api/push/subscribe", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ subscription: sub.toJSON() }) });
      } else alertState = Notification.permission === "denied" ? "blocked" : "off";
    } else if (isIOS && !standalone) alertState = "install";
    else alertState = "none";
    paintBell();
    var dismissed = parseInt(store.get("hugs.alerts.later") || "0", 10);
    if ((alertState === "off" || alertState === "install") && Date.now() - dismissed > 5 * 864e5) showAlerts(false);
  }

  function paintBell() {
    $("bell").hidden = alertState === "none";
    $("bell").classList.toggle("is-on", alertState === "on");
    $("bell-dot").hidden = !(alertState === "off" || alertState === "install");
  }

  function showAlerts(force) {
    var box = $("alerts");
    if (alertState === "none") { box.hidden = true; return; }
    var t = {
      install: ["Get alerts on your iPhone", "New arrivals" + (me && me.tier === "vip" ? " (you see them " + earlyHours + "h early)" : "") + ", back-in-stock items and your reservations. On iPhone, add Hugs Kids to your home screen first:"],
      off: ["Never miss a new item 🧸", "Get an alert for new arrivals" + (me && me.tier === "vip" ? " (VIPs see them " + earlyHours + "h early)" : "") + ", when a saved item is back in stock, and when your reservation is confirmed."],
      on: ["Alerts are on 🧸", "We'll tell you about new arrivals, saved items back in stock, and your reservations."],
      blocked: ["Alerts are blocked", "Your phone is blocking alerts from Hugs Kids. Allow notifications for this site in your browser or phone settings, then come back."]
    }[alertState];
    $("alerts-title").textContent = t[0];
    $("alerts-text").textContent = t[1];
    $("alerts-steps").hidden = alertState !== "install";
    $("alerts-on").hidden = alertState !== "off";
    $("alerts-off").hidden = alertState !== "on";
    box.hidden = false;
    if (force) box.scrollIntoView({ behavior: "smooth", block: "nearest" });
  }

  $("bell").addEventListener("click", function () {
    if (!$("alerts").hidden) { $("alerts").hidden = true; return; }
    if ($("viewer").open) $("viewer").close();
    showAlerts(true);
  });
  $("alerts-x").addEventListener("click", function () {
    $("alerts").hidden = true;
    if (alertState !== "on") store.set("hugs.alerts.later", String(Date.now()));
  });

  $("alerts-on").addEventListener("click", async function () {
    var b = this;
    b.disabled = true; b.textContent = "One moment…";
    try {
      var perm = await Notification.requestPermission(); // must come straight from the tap (iPhone)
      if (perm !== "granted") { alertState = perm === "denied" ? "blocked" : "off"; return; }
      var reg = await navigator.serviceWorker.ready;
      var k = await api("/api/push/key");
      var opts = { userVisibleOnly: true, applicationServerKey: keyBytes(k.data.key) };
      var sub;
      try { sub = await reg.pushManager.subscribe(opts); }
      catch (e) { // an old subscription with another key: replace it
        var old = await reg.pushManager.getSubscription();
        if (old) await old.unsubscribe();
        sub = await reg.pushManager.subscribe(opts);
      }
      var r = await api("/api/push/subscribe", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ subscription: sub.toJSON() }) });
      alertState = r.status === 200 ? "on" : "off";
    } catch (e) {
      console.error(e);
      $("alerts-text").textContent = "That didn't work. Please try again in a moment.";
    } finally {
      b.disabled = false; b.textContent = "Turn on alerts";
      paintBell();
      if (alertState !== "off") showAlerts(false);
    }
  });

  $("alerts-off").addEventListener("click", async function () {
    var sub = await currentSub().catch(function () { return null; });
    if (sub) {
      await api("/api/push/unsubscribe", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ endpoint: sub.endpoint }) });
      await sub.unsubscribe().catch(function () {});
    }
    alertState = "off"; paintBell();
    $("alerts").hidden = true;
    store.set("hugs.alerts.later", String(Date.now()));
  });

  $("logout").addEventListener("click", async function () {
    await api("/api/logout", { method: "POST" });
    cache = {}; boot();
  });

  /* ---------- Start ---------- */
  async function boot(force) {
    clearTimeout(timer);
    if (!force) {
      var r = await api("/api/me");
      if (r.status === 200) return loadApp();
    }
    if (store.get("hugs.token")) { show("s-wait"); return poll(); }
    show("s-login");
    if (store.get("hugs.src") === "shop" || store.get("hugs.src") === "stand") {
      $("login-title").textContent = "Welcome to Hugs Kids 🧸";
      $("login-lead").textContent = "Join the Hugs Kids club to see prices, save favourites and hear about new arrivals first.";
      $("tg-link").textContent = "Join with Telegram";
    }
    startLogin();
  }
  boot();

  /* ---------- Staying fresh ----------
     Pull down at the top to refresh. The collection also refreshes by itself when
     you come back to the app, and a new version of the app loads on its own. */
  var lastLoad = Date.now(), refreshing = false;
  async function refreshCatalog() {
    if (refreshing || $("s-app").hidden) return;
    refreshing = true;
    try {
      var r = await api("/api/catalog");
      if (r.status === 401) return boot(true);
      if (r.status !== 200) return;
      me = r.data.me; items = r.data.items || [];
      if (current) {
        var fresh = items.filter(function (i) { return i.id === current.id; })[0];
        if (fresh) current = fresh;
      }
      render(buildChips(activeChip()));
      lastLoad = Date.now();
    } finally { refreshing = false; }
  }

  (function pullToRefresh() {
    var bar = $("ptr"), y0 = null, pull = 0, MAX = 110, GO = 70;
    function set(px, label) {
      bar.style.transform = "translate3d(-50%," + (px - 50) + "px,0)";
      bar.style.opacity = Math.min(1, px / GO);
      if (label) $("ptr-text").textContent = label;
    }
    document.addEventListener("touchstart", function (e) {
      if ($("s-app").hidden || $("viewer").open || window.scrollY > 0 || e.touches.length > 1) { y0 = null; return; }
      y0 = e.touches[0].clientY; pull = 0;
      bar.style.transition = "none";
    }, { passive: true });
    document.addEventListener("touchmove", function (e) {
      if (y0 == null) return;
      var d = e.touches[0].clientY - y0;
      if (d <= 0 || window.scrollY > 0) { pull = 0; set(0); return; }
      pull = Math.min(MAX, d * 0.5);
      set(pull, pull >= GO ? "Release to refresh" : "Pull to refresh");
    }, { passive: true });
    document.addEventListener("touchend", async function () {
      if (y0 == null) return;
      y0 = null;
      bar.style.transition = "transform .25s ease, opacity .25s ease";
      if (pull < GO) { set(0); return; }
      set(GO, "Refreshing…"); bar.classList.add("is-busy");
      var t = Date.now();
      await refreshCatalog().catch(function () {});
      if (swReg) swReg.update().catch(function () {});
      setTimeout(function () { bar.classList.remove("is-busy"); set(0); }, Math.max(0, 500 - (Date.now() - t)));
    });
  })();

  document.addEventListener("visibilitychange", function () {
    if (document.visibilityState !== "visible") return;
    if (swReg) swReg.update().catch(function () {});
    if (Date.now() - lastLoad > 60000) refreshCatalog().catch(function () {});
  });

  var swReg = null;
  if ("serviceWorker" in navigator) {
    var hadController = !!navigator.serviceWorker.controller, reloaded = false;
    navigator.serviceWorker.register("/sw.js").then(function (reg) { swReg = reg; }).catch(function () {});
    // A new version took over: reload once, but never in the middle of a reservation.
    navigator.serviceWorker.addEventListener("controllerchange", function () {
      if (!hadController || reloaded) { hadController = true; return; }
      reloaded = true;
      if ($("viewer").open) { $("viewer").addEventListener("close", function () { location.reload(); }, { once: true }); }
      else location.reload();
    });
  }
})();
