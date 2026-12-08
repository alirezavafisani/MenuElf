// MenuElf, the silent film page. The behaviour is the live page's own script (backend/front/index.html,
// 3 Dec 2026) with these changes: rows drop the rank number, the dish title says when it opens a
// description, the results reel opens with an iris, results are always cheapest first, one price
// slider (0 to 100 dollars) filters the fetched dishes live, each row links to the kitchen's Google
// page, and the map zooms with a trackpad pinch or a two finger touch.
(() => {
  "use strict";
  const $ = (id) => document.getElementById(id);
  const listing = $("listing"), word = $("word"), rail = $("rail"), tally = $("tally"), mapBox = $("map"), reel = $("reel");
  const panel = $("panel"), scrim = $("scrim"), thread = $("thread");
  const cap = $("cap"), capOut = $("cap-out");
  const CAP_ANY = Number(cap.max);

  // The kitchen count comes from the live data, so it stays right when menus are added.
  const kitchenCaption = document.querySelector("[data-kitchens]");
  if (kitchenCaption) {
    fetch("/health").then((r) => (r.ok ? r.json() : null)).then((h) => {
      const n = h && Number(h.kitchens_with_dishes);
      if (n > 0) kitchenCaption.textContent = "Calgary, " + n.toLocaleString("en-CA") + " kitchens";
    }).catch(() => {});
  }
  const filters = { priceMax: null, diet: new Set() };
  const calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const touch = matchMedia("(hover: none)").matches;
  let here = null;
  let chat = { slug: null, name: null, history: [] };
  let opener = null;

  const money = (v) => {
    if (v === null || v === undefined || v === "") return null;
    const n = typeof v === "number" ? v : parseFloat(String(v).replace(/[^0-9.]/g, ""));
    return Number.isFinite(n) && n > 0 ? "$" + n.toFixed(2) : null;
  };
  const el = (tag, cls, text) => {
    const node = document.createElement(tag);
    if (cls) node.className = cls;
    if (text !== undefined) node.textContent = text;
    return node;
  };

  function line(d) {
    const li = el("li", "item");
    const top = el("div", "top");
    const title = el("button", "title", d.name || "Unnamed dish");
    title.type = "button";
    const price = el("span", "price", money(d.price) || "ask");
    if (!money(d.price)) price.dataset.ask = "";
    top.append(title, price);

    const beneath = el("div", "beneath");
    beneath.append(el("span", "kitchen", d.restaurant || "Unknown kitchen"));
    if (typeof d.distance_km === "number") {
      const walk = el("span", "walk", (d.distance_km < 1
        ? Math.round(d.distance_km * 1000) + " m"
        : d.distance_km.toFixed(1) + " km") + " direct");
      walk.dataset.close = String(d.distance_km <= 2);
      walk.title = "Straight line distance. Tap directions for the road route.";
      beneath.append(walk);
    }

    const doings = el("div", "doings");
    if (d.restaurant_slug) {
      const ask = el("button", "doing", "ask the kitchen");
      ask.type = "button";
      ask.addEventListener("click", () => openKitchen(d.restaurant_slug, d.restaurant, d.name, ask));
      doings.append(ask);
    }
    if (d.directions_url) {
      const go = el("a", "doing", "directions");
      go.href = d.directions_url;
      go.target = "_blank";
      go.rel = "noopener";
      doings.append(go);
    }
    if (d.restaurant) {
      const g = el("a", "doing", "Google page");
      g.href = googlePage(d);
      g.target = "_blank";
      g.rel = "noopener";
      g.setAttribute("aria-label", "Google page for " + d.restaurant + ", reviews and photos, opens in a new tab");
      doings.append(g);
    }

    // The map lights the row's pin; drawMap sets li.light for the kitchen this row belongs to.
    const lit = (on) => () => li.light && li.light(on);
    li.addEventListener("mouseenter", lit(true));
    li.addEventListener("mouseleave", lit(false));
    li.addEventListener("focusin", lit(true));
    li.addEventListener("focusout", lit(false));

    li.append(top, beneath);
    if (d.description) {
      const blurb = el("p", "blurb", d.description);
      blurb.hidden = true;
      title.dataset.more = "";
      title.setAttribute("aria-expanded", "false");
      title.addEventListener("click", () => {
        blurb.hidden = !blurb.hidden;
        title.setAttribute("aria-expanded", String(!blurb.hidden));
      });
      li.append(blurb);
    }
    li.append(doings);
    return li;
  }

  // The restaurant's Google Maps place page: reviews, photos, hours. The place id pins the exact
  // listing when the data has one; otherwise name plus address finds it.
  function googlePage(d) {
    const query = [d.restaurant, d.address || "Calgary, AB"].filter(Boolean).join(", ");
    const url = "https://www.google.com/maps/search/?api=1&query=" + encodeURIComponent(query);
    return d.place_id ? url + "&query_place_id=" + encodeURIComponent(d.place_id) : url;
  }

  const priceOf = (d) => {
    const n = typeof d.price === "number" ? d.price : parseFloat(String(d.price ?? "").replace(/[^0-9.]/g, ""));
    return Number.isFinite(n) && n > 0 ? n : null;
  };

  // One search fetches every match; the slider only hides and shows rows, so it moves live
  // without a request per step. Rows are built once per search and kept with their dish.
  let board = [];   // [{ dish, row }] cheapest first, as the server sent them
  let total = 0;    // matches on the server, when more than it sent
  const PAGE = 150; // rows put on the page at once; "show more" adds the next lot
  let showing = PAGE;

  function paint(dishes, fresh = true, refit = fresh) {
    board = dishes.map((dish) => ({ dish, row: line(dish) }));
    showing = PAGE;
    refresh(fresh, refit);
  }

  function refresh(fresh, refit = fresh) {
    const max = filters.priceMax;
    const fits = board.filter(({ dish }) => max === null || (priceOf(dish) !== null && priceOf(dish) <= max));
    if (!fits.length) {
      listing.replaceChildren();
      mapBox.hidden = true;
      tally.textContent = board.length ? "nothing up to $" + max : "";
      say("Nothing on the board costs that little", " Slide the price up to see more.");
      return;
    }
    say("", "");
    const shown = fits.slice(0, showing);
    listing.replaceChildren(...shown.map((b) => b.row));
    if (fits.length > shown.length) {
      const more = el("button", "more", "show " + Math.min(PAGE, fits.length - shown.length) + " more, of "
        + (fits.length - shown.length) + " left");
      more.type = "button";
      more.addEventListener("click", () => { showing += PAGE; refresh(false); });
      const holder = el("li");
      holder.append(more);
      listing.append(holder);
    }
    const kitchens = new Set(fits.map((b) => b.dish.restaurant)).size;
    tally.textContent = fits.length + (fits.length === 1 ? " dish" : " dishes")
      + " from " + kitchens + (kitchens === 1 ? " kitchen" : " kitchens")
      + (max !== null ? ", up to $" + max : "")
      + (total > board.length && max === null ? ", the cheapest " + board.length + " of " + total : "");
    if (fresh && !calm) { reel.classList.remove("iris"); void reel.offsetWidth; reel.classList.add("iris"); }
    drawMap(shown.map((b) => b.dish), shown.map((b) => b.row), refit);
  }
  reel.addEventListener("animationend", () => reel.classList.remove("iris"));

  // ---------- the map: Leaflet loads on first results, pins carry the cheapest price ----------
  let leaflet = null, map = null, pins = null, drawn = 0;
  function loadLeaflet() {
    if (!leaflet) {
      leaflet = new Promise((resolve, reject) => {
        const css = document.createElement("link");
        css.rel = "stylesheet";
        css.href = "https://unpkg.com/leaflet@1.9.4/dist/leaflet.css";
        css.integrity = "sha256-p4NxAoJBhIIN+hmNHrzRCf9tD/miZyoHS5obTRR9BMY=";
        css.crossOrigin = "anonymous";
        const js = document.createElement("script");
        js.src = "https://unpkg.com/leaflet@1.9.4/dist/leaflet.js";
        js.integrity = "sha256-20nQCchB9co0qIjJZRGuk2/Z9VM+kNiyxNV1lvTlZBo=";
        js.crossOrigin = "anonymous";
        js.onload = () => resolve(window.L);
        js.onerror = () => { leaflet = null; reject(new Error("map library did not load")); };
        // Leaflet's sheet goes first so the toned overrides in silent.css still win.
        document.head.prepend(css);
        document.head.append(js);
      });
    }
    return leaflet;
  }

  function kitchensOf(dishes, rows) {
    const byKitchen = new Map();
    dishes.forEach((d, i) => {
      if (d.lat == null || d.lng == null) return;
      const lat = Number(d.lat), lng = Number(d.lng);
      if (!Number.isFinite(lat) || !Number.isFinite(lng)) return;
      const key = d.restaurant_slug || d.restaurant || lat + "," + lng;
      if (!byKitchen.has(key)) byKitchen.set(key, { name: d.restaurant || "Kitchen", lat, lng, dishes: [], rows: [] });
      byKitchen.get(key).dishes.push(d);
      byKitchen.get(key).rows.push(rows[i]);
    });
    return [...byKitchen.values()];
  }

  function tipRow(name, price) {
    const row = el("span");
    row.append(document.createTextNode(name), el("i", "", price));
    return row;
  }

  function pinFor(L, k) {
    const prices = k.dishes.map((d) => Number(d.price)).filter((n) => Number.isFinite(n) && n > 0);
    const from = prices.length ? money(Math.min(...prices)) : "ask";
    const tag = el("span", "pin", from);
    if (k.dishes.length > 1) tag.append(el("small", "", "+" + (k.dishes.length - 1)));
    const rating = Number(k.dishes[0].rating);
    if (rating > 0) tag.append(el("em", "stars", "\u2605 " + rating.toFixed(1)));
    const marker = L.marker([k.lat, k.lng], {
      icon: L.divIcon({ html: tag, className: "pin-spot", iconSize: null }),
      title: k.name, riseOnHover: true, keyboard: true,
    });
    const tip = el("div");
    tip.append(el("b", "", k.name + (rating > 0 ? "  \u2605 " + rating.toFixed(1) + " on Google" : "")));
    k.dishes.slice(0, 3).forEach((d) => tip.append(tipRow(d.name || "Unnamed dish", money(d.price) || "ask")));
    if (k.dishes.length > 3) tip.append(el("span", "", (k.dishes.length - 3) + " more on the list"));
    marker.bindTooltip(tip, { direction: "auto", offset: [0, -20], className: "pin-tip" });
    const toRow = () => {
      const first = k.rows[0];
      first.scrollIntoView({ behavior: calm ? "auto" : "smooth", block: "center" });
      first.querySelector(".title").focus({ preventScroll: true });
    };
    return wire(marker, tag, [k], k.name + ", " + k.dishes.length
      + (k.dishes.length === 1 ? " dish" : " dishes") + ", from " + from
      + (rating > 0 ? ", rated " + rating.toFixed(1) + " on Google" : ""), toRow);
  }

  function groupPin(L, members) {
    const prices = members.flatMap((k) => k.dishes.map((d) => Number(d.price)))
      .filter((n) => Number.isFinite(n) && n > 0);
    const from = prices.length ? money(Math.min(...prices)) : "ask";
    const tag = el("span", "pin pin-group", String(members.length));
    const spot = L.latLngBounds(members.map((k) => [k.lat, k.lng]));
    const marker = L.marker(spot.getCenter(), {
      icon: L.divIcon({ html: tag, className: "pin-spot", iconSize: null }),
      riseOnHover: true, keyboard: true,
    });
    const tip = el("div");
    tip.append(el("b", "", members.length + " kitchens here"));
    members.slice(0, 5).forEach((k) => {
      const own = k.dishes.map((d) => Number(d.price)).filter((n) => Number.isFinite(n) && n > 0);
      tip.append(tipRow(k.name, own.length ? money(Math.min(...own)) : "ask"));
    });
    if (members.length > 5) tip.append(el("span", "", (members.length - 5) + " more on the list"));
    marker.bindTooltip(tip, { direction: "auto", offset: [0, 0], className: "pin-tip" });
    const open = () => {
      const tight = spot.getNorthEast().distanceTo(spot.getSouthWest()) < 40;
      if (tight || map.getZoom() >= map.getMaxZoom()) {
        const first = members.map((k) => k.rows[0]).sort((a, b) =>
          a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1)[0];
        first.scrollIntoView({ behavior: calm ? "auto" : "smooth", block: "center" });
        first.querySelector(".title").focus({ preventScroll: true });
      } else {
        map.fitBounds(spot, { padding: [60, 60], maxZoom: 18, animate: !calm });
      }
    };
    return wire(marker, tag, members, members.length + " kitchens close together, from " + from, open);
  }

  function wire(marker, tag, kitchens, label, onOpen) {
    const light = (on) => {
      tag.toggleAttribute("data-lit", on);
      kitchens.forEach((k) => k.rows.forEach((r) => r.toggleAttribute("data-lit", on)));
      marker.setZIndexOffset(on ? 1000 : 0);
    };
    kitchens.forEach((k) => { k.light = light; });
    marker.on("mouseover", () => light(true));
    marker.on("mouseout", () => light(false));
    marker.on("click", onOpen);
    marker.on("add", () => {
      const spot = marker.getElement();
      spot.setAttribute("role", "button");
      spot.setAttribute("aria-label", label);
      spot.addEventListener("focus", () => light(true));
      spot.addEventListener("blur", () => light(false));
    });
    return marker;
  }

  let shown = [];
  function placePins() {
    const L = window.L;
    pins.clearLayers();
    const boxes = [];
    shown.forEach((k) => {
      const p = map.latLngToLayerPoint([k.lat, k.lng]);
      const near = boxes.find((b) => Math.abs(b.x - p.x) < 70 && Math.abs(b.y - p.y) < 30);
      if (near) near.members.push(k); else boxes.push({ x: p.x, y: p.y, members: [k] });
    });
    boxes.forEach((b) => (b.members.length === 1 ? pinFor(L, b.members[0]) : groupPin(L, b.members)).addTo(pins));
    if (here) {
      L.marker([here.lat, here.lng], {
        icon: L.divIcon({ html: el("span", "you"), className: "pin-spot", iconSize: null }),
        interactive: false, keyboard: false, zIndexOffset: 3000, // above the pins, so it never hides
      }).addTo(pins);
    }
  }

  // Zoom: a trackpad pinch (a wheel event with ctrlKey) always zooms the map. A plain two finger
  // scroll zooms it only where the map is the sticky side panel; where the map sits in the page
  // flow, a plain scroll keeps scrolling the page so it never gets stuck on the map.
  const sideMap = matchMedia("(min-width: 1080px)");
  function wheelMode() {
    if (!map) return;
    if (sideMap.matches) map.scrollWheelZoom.enable(); else map.scrollWheelZoom.disable();
  }
  sideMap.addEventListener("change", wheelMode);
  mapBox.addEventListener("wheel", (e) => {
    if (!map || !e.ctrlKey || map.scrollWheelZoom.enabled()) return;
    e.preventDefault();
    const at = map.mouseEventToContainerPoint(e);
    map.setZoomAround(at, map.getZoom() - e.deltaY / 90, { animate: false });
  }, { passive: false });

  async function drawMap(dishes, rows, refit = true) {
    const ticket = ++drawn;
    const kitchens = kitchensOf(dishes, rows);
    if (!kitchens.length) { mapBox.hidden = true; return; }
    let L;
    try { L = await loadLeaflet(); } catch (_) { mapBox.hidden = true; return; }
    if (ticket !== drawn) return; // a newer search has painted since
    const wasHidden = mapBox.hidden;
    mapBox.hidden = false;
    if (!map) {
      map = L.map(mapBox, {
        scrollWheelZoom: sideMap.matches, touchZoom: true, dragging: !touch, tap: false,
        zoomSnap: 0.25, zoomDelta: 0.5, wheelPxPerZoomLevel: 90, wheelDebounceTime: 20,
      });
      map.attributionControl.setPrefix(false);
      L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
        maxZoom: 19,
        attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
      }).addTo(map);
      pins = L.layerGroup().addTo(map);
      map.on("zoomend", () => { if (shown.length) placePins(); });
    }
    board.forEach((b) => { b.row.light = null; });
    kitchens.forEach((k) => {
      k.light = () => {};
      k.rows.forEach((r) => { r.light = (on) => k.light(on); });
    });
    shown = kitchens;
    map.invalidateSize();
    if (refit || wasHidden) {
      const points = kitchens.map((k) => [k.lat, k.lng]);
      if (here) points.push([here.lat, here.lng]);
      map.fitBounds(points, { padding: [40, 40], maxZoom: 15, animate: false });
    }
    placePins();
  }

  // ---------- the status line reads like an intertitle ----------
  function say(headline, rest) {
    word.replaceChildren();
    if (!headline) return;
    word.append(el("span", "say-head", headline));
    if (rest && rest.trim()) word.append(el("span", "say-rest", rest.trim()));
  }

  function clearReel() {
    listing.replaceChildren();
    rail.hidden = true;
    mapBox.hidden = true;
  }

  let asked = 0; // a slow earlier search must not paint over a newer one
  async function search() {
    const ticket = ++asked;
    const query = $("q").value.trim();
    say("Lighting the board", "");
    clearReel();
    // No price here: the slider filters what comes back, so it can move without a new request.
    const body = {
      query: query || null,
      dietary: filters.diet.size ? [...filters.diet] : null,
    };
    if (here) { body.lat = here.lat; body.lng = here.lng; }
    let data;
    try {
      const res = await fetch("/search-dishes", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      if (ticket !== asked) return;
      if (res.status === 429) return say("Too many searches", " Wait a minute, then try again.");
      if (!res.ok) throw new Error(res.status);
      data = await res.json();
    } catch (_) {
      if (ticket !== asked) return;
      return say("The board did not light", " Check your connection and search again.");
    }
    if (ticket !== asked) return;
    // Cheapest first, always. The server already sends them that way; sorting again here keeps the
    // rule true even against an older backend. Dishes without a price go last.
    const dishes = (data.dishes || []).slice().sort((a, b) => (priceOf(a) ?? Infinity) - (priceOf(b) ?? Infinity));
    total = data.total || dishes.length;
    measure(dishes);
    if (!dishes.length) {
      board = [];
      return say("Nothing on the board matches", " Try fewer words, or drop a filter.");
    }
    rail.hidden = false;
    paint(dishes);
  }

  async function pickOne() {
    ++asked; // drop any search still on its way
    say("Picking", "");
    clearReel();
    const params = new URLSearchParams({ dish_type: "main" });
    if (filters.priceMax) params.set("max_price", filters.priceMax);
    try {
      const res = await fetch("/random-dish?" + params);
      if (!res.ok) throw new Error(res.status);
      const data = await res.json();
      const dish = data.dish || data;
      if (!dish || !dish.name) return say("Nothing to pick", " Try raising the price.");
      total = 1;
      rail.hidden = false;
      paint([dish]);
      tally.textContent = "one dish, decided";
    } catch (_) {
      say("Could not pick", " Search instead.");
    }
  }

  // ---------- ask the kitchen ----------
  function turn(who, text) {
    const t = el("div", "turn", text);
    t.dataset.who = who;
    thread.append(t);
    thread.scrollTop = thread.scrollHeight;
    return t;
  }

  function offerOpeners(dish) {
    const box = $("openers");
    box.replaceChildren();
    const asks = dish
      ? [`How spicy is the ${dish}?`, `What goes well with the ${dish}?`, "What is worth ordering here?"]
      : ["What is worth ordering here?", "Anything good for a vegetarian?", "What is the cheapest filling dish?"];
    asks.forEach((text) => {
      const b = el("button", "opener", text);
      b.type = "button";
      b.addEventListener("click", () => { $("say").value = text; ask(); });
      box.append(b);
    });
  }

  function openKitchen(slug, name, dish, from) {
    opener = from || null;
    if (chat.slug !== slug) {
      chat = { slug, name, history: [] };
      thread.replaceChildren();
      $("panel-name").textContent = name || "Ask the kitchen";
      $("panel-sub").textContent = "Anything about this menu. Answers come from the menu itself.";
      turn("note", dish ? `You were looking at ${dish}.` : "Ask about ingredients, heat, or what is worth ordering.");
      offerOpeners(dish);
    }
    panel.dataset.open = "true";
    panel.setAttribute("aria-hidden", "false");
    panel.removeAttribute("inert");
    scrim.dataset.on = "true";
    $("say").focus();
  }

  function closeKitchen() {
    if (panel.dataset.open !== "true") return;
    panel.dataset.open = "false";
    panel.setAttribute("aria-hidden", "true");
    panel.setAttribute("inert", "");
    scrim.dataset.on = "false";
    if (opener && opener.isConnected) opener.focus();
  }
  $("shut").addEventListener("click", closeKitchen);
  scrim.addEventListener("click", closeKitchen);
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && panel.dataset.open === "true") closeKitchen();
  });

  async function ask() {
    const field = $("say"), send = $("send");
    const message = field.value.trim();
    if (!message || !chat.slug) return;
    $("openers").replaceChildren();
    turn("you", message);
    field.value = "";
    send.disabled = true;
    const waiting = el("div", "turn");
    waiting.dataset.who = "kitchen";
    const dots = el("span", "saying");
    dots.setAttribute("aria-label", "The kitchen is answering");
    dots.append(el("span"), el("span"), el("span"));
    waiting.append(dots);
    thread.append(waiting);
    thread.scrollTop = thread.scrollHeight;
    try {
      const res = await fetch("/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        // The last ten question and answer pairs, so a follow-up like "which ones" has context.
        body: JSON.stringify({ restaurant: chat.slug, message, history: chat.history.slice(-20) }),
      });
      waiting.remove();
      if (res.status === 429) { turn("note", "That is enough questions for now. Try again later."); return; }
      if (!res.ok) throw new Error(res.status);
      const { reply } = await res.json();
      turn("kitchen", reply);
      chat.history.push({ role: "user", content: message }, { role: "assistant", content: reply });
    } catch (_) {
      waiting.remove();
      turn("note", "The kitchen did not answer. Ask again in a moment.");
    } finally {
      send.disabled = false;
      field.focus();
    }
  }
  $("speak").addEventListener("submit", (e) => { e.preventDefault(); ask(); });
  // On a phone the results card sits below the search, so a typed search closes the keyboard
  // and brings the first dishes up. Filter taps stay put, so several can be set in a row.
  const narrow = matchMedia("(max-width: 899px)");
  $("ask").addEventListener("submit", async (e) => {
    e.preventDefault();
    if (narrow.matches) $("q").blur();
    await search();
    const card = document.querySelector(".card-reel");
    if (narrow.matches && !rail.hidden && card.getBoundingClientRect().top > innerHeight * 0.4) {
      card.scrollIntoView({ behavior: calm ? "auto" : "smooth", block: "start" });
    }
  });

  // ---------- filters, near me, just pick one ----------
  const nearTab = document.querySelector('.tab[data-role="near"]');
  $("tabs").addEventListener("click", (e) => {
    const tab = e.target.closest(".tab");
    if (!tab) return;
    const on = tab.getAttribute("aria-pressed") === "true";
    if (tab.dataset.role === "diet") {
      tab.setAttribute("aria-pressed", String(!on));
      on ? filters.diet.delete(tab.dataset.tag) : filters.diet.add(tab.dataset.tag);
      return search();
    }
    if (tab.dataset.role === "pick") return pickOne();
    if (tab.dataset.role === "near") {
      if (on) {
        tab.setAttribute("aria-pressed", "false");
        here = null;
        return search();
      }
      return locate().then((ok) => ok && search());
    }
  });

  // quiet: the ask on arrival. A refusal or a failure then says nothing, so nobody is nagged.
  function locate(quiet = false) {
    if (!navigator.geolocation) {
      if (!quiet) say("This browser will not share a location", " Distances stay hidden.");
      return Promise.resolve(false);
    }
    if (!quiet) nearTab.textContent = "locating";
    return new Promise((resolve) => {
      navigator.geolocation.getCurrentPosition(
        (pos) => {
          here = { lat: pos.coords.latitude, lng: pos.coords.longitude };
          nearTab.textContent = "near me";
          nearTab.setAttribute("aria-pressed", "true");
          resolve(true);
        },
        (err) => {
          nearTab.textContent = "near me";
          if (quiet) return resolve(false);
          if (err.code === err.PERMISSION_DENIED) {
            say("Location is blocked for this site", " Allow it in your browser's site settings, then try again. Everything else still works.");
          } else {
            say("Could not find your location", " Try again in a moment. Everything else still works.");
          }
          resolve(false);
        },
        { timeout: 10000, maximumAge: 300000 }
      );
    });
  }

  // ---------- the price slider: 0 to 100 dollars, the far end means any price ----------
  let pending = 0;
  function readCap() {
    const v = Number(cap.value);
    filters.priceMax = v >= CAP_ANY ? null : v;
    const label = filters.priceMax === null ? "any price" : "up to $" + v;
    capOut.textContent = label;
    cap.setAttribute("aria-valuetext", label);
    cap.style.setProperty("--fill", (v / CAP_ANY) * 100 + "%");
  }
  cap.addEventListener("input", () => {
    readCap();
    if (pending) return;
    pending = requestAnimationFrame(() => {
      pending = 0;
      if (board.length) { showing = PAGE; refresh(false); }
    });
  });
  readCap();

  // ---------- a shared link opens straight on its dish ----------
  async function openShared(id) {
    try {
      const res = await fetch("/dish/" + encodeURIComponent(id));
      if (!res.ok) throw new Error(res.status);
      const { dish } = await res.json();
      $("q").value = dish.name || "";
      total = 1;
      rail.hidden = false;
      paint([dish]);
      tally.textContent = "sent to you";
      return true;
    } catch (_) { return false; }
  }

  // ---------- every visit asks for the location once, straight away ----------
  // Allowed: the visitor's own dot goes on the map and every row shows its distance. Refused,
  // blocked, or no answer: the page carries on exactly as without it, with no message.
  const toRad = (x) => (x * Math.PI) / 180;
  function distanceKm(d) {
    const lat = Number(d.lat), lng = Number(d.lng);
    if (!here || d.lat == null || d.lng == null || !Number.isFinite(lat) || !Number.isFinite(lng)) return null;
    const a = Math.sin(toRad(lat - here.lat) / 2) ** 2
      + Math.cos(toRad(here.lat)) * Math.cos(toRad(lat)) * Math.sin(toRad(lng - here.lng) / 2) ** 2;
    return Math.round(2 * 6371 * Math.asin(Math.sqrt(a)) * 100) / 100;
  }
  function measure(dishes) {
    dishes.forEach((d) => {
      if (typeof d.distance_km !== "number") {
        const km = distanceKm(d);
        if (km !== null) d.distance_km = km;
      }
    });
    return dishes;
  }
  async function askOnArrival() {
    try {
      if (navigator.permissions) {
        const state = (await navigator.permissions.query({ name: "geolocation" })).state;
        if (state === "denied") return; // said no before; never ask again from here
      }
    } catch (_) { /* no Permissions API: just ask */ }
    if (!(await locate(true))) return;
    if (board.length) paint(measure(board.map((b) => b.dish)), false, true);
  }

  const shared = location.pathname.match(/^\/d\/(.+)$/);
  if (shared) openShared(decodeURIComponent(shared[1])).then((ok) => { if (!ok) search(); });
  else search();
  askOnArrival();
})();
