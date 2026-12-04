// 假的 Google Maps JavaScript API（只在自動化測試時使用，正式網站不會載入）
//
// 測試時 Playwright 會把 map.js 載入的 https://maps.googleapis.com/maps/api/js?... 換成這個檔案。
// 不呼叫真的 Google，不花 API 用量，也不需要網路。
//
// 為了讓測試看得到、點得到，地圖上的東西會畫成簡單的 HTML：
//   標記         <button class="fake-marker" title="社寺名 (縣名)" data-fill="#f4b400">
//   距離標籤     <span class="fake-marker-label">1.2 km</span>
//   資訊視窗     <div class="fake-infowindow">（內容就是網站給的 HTML，按鈕可以點）
//   路線連線     <div class="fake-polyline" data-points="3">
//   地圖本身     #japanMap 上的 data-center、data-zoom
//
// Google 地點搜尋（Place.searchByText、Place.fetchFields）的結果來自 window.__FAKE_SEED__.places：
//   [{ id: "ChIJ...", name: "今宮神社", address: "京都府京都市...", lat: 35.04, lng: 135.74 }]
// 搜尋時名稱包含關鍵字（或關鍵字包含名稱）就算找到。
//
// 測試檢查用：window.__fakeMaps.clickMap({ lat, lng, placeId }) 模擬點地圖（placeId 有值時當作點到 Google 地標）。
(function () {
  const seed = window.__FAKE_SEED__ || {};
  const catalog = (seed.places || []).map((p) => ({ ...p }));
  const maps = [];

  // 讓假地圖上的標記與資訊視窗都看得到、點得到
  const style = document.createElement("style");
  style.textContent = `
    .fake-map { display: flex; flex-direction: column; overflow: hidden; }
    .fake-map-layer { flex: 1; min-height: 0; overflow: auto; display: flex; flex-wrap: wrap; align-content: flex-start; gap: 2px; padding: 2px; }
    .fake-marker { font-size: 9px; padding: 1px 3px; border: 1px solid #999; background: #fff; cursor: pointer; }
    .fake-marker-label { font-size: 9px; color: #9e2a2b; }
    .fake-infowindow { flex: none; max-height: 50%; overflow: auto; background: #fff; border-bottom: 2px solid #333; padding: 6px; }
    .fake-polyline { width: 100%; height: 0; border-top: 2px dashed #9e2a2b; }
  `;
  document.head.appendChild(style);

  class LatLng {
    constructor(lat, lng) {
      if (lat && typeof lat === "object") {
        this._lat = typeof lat.lat === "function" ? lat.lat() : lat.lat;
        this._lng = typeof lat.lng === "function" ? lat.lng() : lat.lng;
      } else {
        this._lat = lat;
        this._lng = lng;
      }
    }
    lat() { return this._lat; }
    lng() { return this._lng; }
    toJSON() { return { lat: this._lat, lng: this._lng }; }
  }

  class MVCObject {
    constructor() { this._listeners = {}; }
    addListener(name, fn) {
      (this._listeners[name] = this._listeners[name] || []).push(fn);
      return { remove: () => { this._listeners[name] = (this._listeners[name] || []).filter((f) => f !== fn); } };
    }
    _trigger(name, ...args) {
      (this._listeners[name] || []).forEach((fn) => fn(...args));
    }
  }

  class Map extends MVCObject {
    constructor(el, opts = {}) {
      super();
      this.el = el;
      this.el.classList.add("fake-map");
      this.el.innerHTML = `<div class="fake-infowindow" hidden></div><div class="fake-map-layer"></div>`;
      this.layer = this.el.querySelector(".fake-map-layer");
      this.iwEl = this.el.querySelector(".fake-infowindow");
      this.setCenter(opts.center || { lat: 0, lng: 0 });
      this.setZoom(opts.zoom ?? 5);
      maps.push(this);
    }
    setCenter(pos) {
      this._center = new LatLng(pos);
      this.el.dataset.center = `${this._center.lat().toFixed(4)},${this._center.lng().toFixed(4)}`;
    }
    getCenter() { return this._center; }
    setZoom(z) {
      this._zoom = z;
      this.el.dataset.zoom = String(z);
    }
    getZoom() { return this._zoom; }
    panTo(pos) { this.setCenter(pos); }
    fitBounds(bounds) {
      const c = bounds.getCenter();
      if (c) this.setCenter(c);
      this.el.dataset.fitted = String(Number(this.el.dataset.fitted || 0) + 1);
    }
  }

  class Marker extends MVCObject {
    constructor(opts = {}) {
      super();
      this.opts = opts;
      this._map = null;
      this._el = null;
      if (opts.map) this.setMap(opts.map);
    }
    getPosition() { return new LatLng(this.opts.position); }
    getTitle() { return this.opts.title; }
    setMap(map) {
      if (this._el) this._el.remove();
      this._el = null;
      this._map = map;
      if (!map) return;
      const label = this.opts.label;
      if (label) {
        const span = document.createElement("span");
        span.className = "fake-marker-label";
        span.textContent = typeof label === "string" ? label : label.text;
        this._el = span;
      } else {
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "fake-marker";
        btn.title = this.opts.title || "";
        btn.textContent = this.opts.title || "marker";
        btn.dataset.fill = this.opts.icon?.fillColor || "";
        btn.dataset.zindex = String(this.opts.zIndex ?? "");
        btn.addEventListener("click", () => this._trigger("click", { latLng: this.getPosition() }));
        this._el = btn;
      }
      map.layer.appendChild(this._el);
    }
    getMap() { return this._map; }
  }

  class InfoWindow extends MVCObject {
    constructor() {
      super();
      this._content = "";
      this._map = null;
    }
    setContent(html) {
      this._content = html;
      if (this._map) this._map.iwEl.innerHTML = html;
    }
    setPosition(pos) { this._position = new LatLng(pos); }
    open(mapOrOpts, anchor) {
      const map = mapOrOpts instanceof Map ? mapOrOpts : (mapOrOpts?.map || anchor?.getMap());
      if (!map) return;
      if (this._map && this._map !== map) this.close();
      this._map = map;
      map.iwEl.innerHTML = this._content;
      map.iwEl.hidden = false;
      map.iwEl.dataset.anchor = anchor?.getTitle?.() || "";
    }
    close() {
      if (!this._map) return;
      this._map.iwEl.hidden = true;
      this._map.iwEl.innerHTML = "";
      this._map = null;
    }
  }

  class Polyline extends MVCObject {
    constructor(opts = {}) {
      super();
      this.opts = opts;
      this._el = null;
      if (opts.map) this.setMap(opts.map);
    }
    setMap(map) {
      if (this._el) this._el.remove();
      this._el = null;
      if (!map) return;
      this._el = document.createElement("div");
      this._el.className = "fake-polyline";
      this._el.dataset.points = String((this.opts.path || []).length);
      map.layer.appendChild(this._el);
    }
  }

  class LatLngBounds {
    constructor() { this.points = []; }
    extend(pt) {
      this.points.push(new LatLng(pt));
      return this;
    }
    getCenter() {
      if (!this.points.length) return null;
      const lat = this.points.reduce((s, p) => s + p.lat(), 0) / this.points.length;
      const lng = this.points.reduce((s, p) => s + p.lng(), 0) / this.points.length;
      return new LatLng(lat, lng);
    }
  }

  // ===== Places API (New) =====

  function toPlace(entry) {
    const place = new Place({ id: entry.id });
    place._fill(entry);
    return place;
  }

  class Place {
    constructor({ id } = {}) {
      this.id = id;
    }
    _fill(entry) {
      this.displayName = entry.name;
      this.formattedAddress = entry.address || "";
      this.location = new LatLng(entry.lat, entry.lng);
    }
    async fetchFields() {
      await new Promise((r) => setTimeout(r, 0));
      const entry = catalog.find((p) => p.id === this.id);
      if (!entry) throw new Error(`NOT_FOUND: 找不到地點 ${this.id}（假的 Google Places）`);
      this._fill(entry);
      return { place: this };
    }
    static async searchByText({ textQuery = "", maxResultCount = 20 } = {}) {
      await new Promise((r) => setTimeout(r, 0));
      window.__fakeMaps.searchLog.push(textQuery);
      const q = String(textQuery).replace(/\s*日本\s*$/, "").trim();
      const places = catalog
        .filter((p) => q && (p.name.includes(q) || q.includes(p.name)))
        .slice(0, maxResultCount)
        .map(toPlace);
      return { places };
    }
  }

  window.google = {
    maps: {
      Map,
      Marker,
      InfoWindow,
      Polyline,
      LatLng,
      LatLngBounds,
      SymbolPath: { CIRCLE: 0, FORWARD_CLOSED_ARROW: 1 },
      event: {
        trigger(obj, name, ...args) {
          if (obj && typeof obj._trigger === "function") obj._trigger(name, ...args);
        },
        addListener(obj, name, fn) { return obj.addListener(name, fn); }
      },
      places: { Place }
    }
  };

  window.__fakeMaps = {
    searchLog: [], // 每次 Google 文字搜尋的關鍵字（用來確認「字數不足時不查 Google」）
    clickMap({ lat, lng, placeId = "" }) {
      const map = maps[0];
      if (!map) throw new Error("地圖還沒建立");
      let stopped = false;
      map._trigger("click", { latLng: new LatLng(lat, lng), placeId: placeId || undefined, stop: () => { stopped = true; } });
      return stopped;
    }
  };

  // 和真的一樣：載入完成後呼叫網址上 callback= 指定的函式
  const src = document.currentScript?.src || "";
  const cb = new URL(src || "https://x/?").searchParams.get("callback");
  if (cb && typeof window[cb] === "function") setTimeout(() => window[cb](), 0);
})();
