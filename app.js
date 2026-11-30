(function () {
  "use strict";
  var $ = function (id) { return document.getElementById(id); };
  var listEl = $("list"), summaryEl = $("summary"), statusEl = $("status"), noMatchEl = $("no-match");
  var MAX_COUNT = 300, DEFAULT_TAB = "パーツ", HAVE_TAB = "__have__", HAVE_LABEL = "持ってる", NONE_TAB = "__none__", NONE_LABEL = "持ってない", ALL_TAB = "__all__", ALL_LABEL = "すべて";
  var STORE_KEY = "mpp-counts-v1", HINT_KEY = "mpp-hint-closed-v1";
  var navEl = $("nav"), tabBand = $("tab-band"), subBand = $("sub-band"), scopeNote = $("scope-note"), searchEl = $("search");

  var catalog = [];            // {id,name,label,no,img,group,tab,sub}
  var catalogState = "loading"; // loading | ok | empty | error
  var owned = {};              // id -> count
  var storeOk = true;
  var touched = {};            // 「持ってる」「持ってない」の表示中や検索中でも消さない行
  var query = "", numQ = null;
  var itemCache = {};
  var groups = [], groupMap = {}, rows = {}, structureKey = "";
  var tabs = [], tabMap = {}, tabBtns = {}, subBtns = {}, tabKey = null, subKey = null, centered = false;
  var selTab = DEFAULT_TAB, subMem = {};

  try { localStorage.removeItem("ppb-filter"); } catch (e) {}  // 以前の「すべて／持ってる／持ってない」の切り替えの保存を片付ける
  try {
    var nv = JSON.parse(localStorage.getItem("ppb-nav") || "null");
    if (nv && typeof nv === "object") {
      if (typeof nv.tab === "string" && nv.tab !== "all") selTab = nv.tab;
      if (nv.subs && typeof nv.subs === "object") Object.keys(nv.subs).forEach(function (k) { if (typeof nv.subs[k] === "string") subMem[k] = nv.subs[k]; });
    }
  } catch (e) {}

  function validCount(n) { return typeof n === "number" && isFinite(n) && Math.floor(n) === n && n >= 1 && n <= MAX_COUNT; }
  function loadOwned() {
    var m = {};
    try {
      var raw = localStorage.getItem(STORE_KEY);
      if (raw) {
        var d = JSON.parse(raw);
        if (d && typeof d === "object" && !Array.isArray(d)) Object.keys(d).forEach(function (id) { if (validCount(d[id])) m[id] = d[id]; });
      }
    } catch (e) {}
    return m;
  }
  function saveOwned() {
    try { localStorage.setItem(STORE_KEY, JSON.stringify(owned)); return true; } catch (e) { return false; }
  }
  function checkStore() {
    try {
      localStorage.setItem("mpp-probe", "1"); localStorage.removeItem("mpp-probe");
      storeOk = true;
    } catch (e) { storeOk = false; }
  }
  checkStore();
  owned = loadOwned();

  function norm(s) {
    return String(s).normalize("NFKC").toLowerCase().replace(/[ぁ-ゖ]/g, function (c) { return String.fromCharCode(c.charCodeAt(0) + 0x60); });
  }
  function parseQuery(raw) {
    var q = norm(raw).trim();
    var m = /^(?:no\.?\s*)?(\d+)$/.exec(q);
    return { text: q, num: m ? parseInt(m[1], 10) : null };
  }
  function searching() { return query !== ""; }
  function haveMode() { return selTab === HAVE_TAB && query === ""; }
  function noneMode() { return selTab === NONE_TAB && query === ""; }
  function isListTab(t) { return t === ALL_TAB || t === HAVE_TAB || t === NONE_TAB; }

  function allItems() {
    var out = [];
    catalog.forEach(function (c) {
      var id = c.id, name = c.name;
      var label = typeof c.label === "string" && c.label ? c.label : name;
      var group = c.group || "その他", tab = typeof c.tab === "string" && c.tab ? c.tab : "その他", sub = typeof c.sub === "string" ? c.sub : "";
      var img = typeof c.img === "string" ? c.img : "";
      var it = itemCache[id];
      if (!it || it.name !== name || it.label !== label || it.group !== group || it.tab !== tab || it.sub !== sub || it.img !== img) {
        it = itemCache[id] = { id: id, name: name, label: label, no: typeof c.no === "number" ? c.no : null, img: img, group: group, tab: tab, sub: sub, vis: true, g: null,
          hay: norm(label + " " + String(name).replace(/^\d+\s+/, "")) };
      }
      out.push(it);
    });
    return out;
  }
  function countOf(id) { return owned[id] || 0; }

  function el(tag, cls) { var e = document.createElement(tag); if (cls) e.className = cls; return e; }
  // 画像は、行が画面の近くに来たときだけ読み込む（一度に大量の画像を取りに行かない）
  var imgIO = ("IntersectionObserver" in window) ? new IntersectionObserver(function (entries) {
    entries.forEach(function (en) {
      if (!en.isIntersecting) return;
      imgIO.unobserve(en.target);
      startImg(en.target._img);
    });
  }, { rootMargin: "300px 0px" }) : null;
  function startImg(im) { if (im && im.dataset.src) { im.src = im.dataset.src; delete im.dataset.src; } }
  function lazyImg(row, im) { row._img = im; if (imgIO) imgIO.observe(row); else startImg(im); }
  function makeRow(item) {
    var row = el("article", "row"); row.dataset.id = item.id;
    var thumb = el("div", "thumb");
    var pic = el("div", "pic"); pic.setAttribute("aria-hidden", "true");
    var initial = Array.from(item.label || "?")[0] || "?";
    if (item.img) {
      var im = el("img"); im.loading = "lazy"; im.decoding = "async"; im.alt = ""; im.width = 96; im.height = 96;
      im.addEventListener("error", function () { if (im.parentNode) im.parentNode.removeChild(im); pic.classList.remove("img"); pic.textContent = initial; });
      im.dataset.src = item.img;
      pic.classList.add("img"); pic.appendChild(im);
      if (/\/sprites\/items\//.test(item.img)) pic.classList.add("pixel");
      else if (/\/sprites\/pokemon\/(female\/)?[^\/]+\.png$/.test(item.img)) pic.classList.add("pixel", "pixel96");
      lazyImg(row, im);
    } else pic.textContent = initial;
    thumb.appendChild(pic);
    var text = el("div", "text");
    var meta = el("p", "meta");
    if (item.no !== null) { var no = el("span"); no.textContent = "No." + ("0000" + item.no).slice(-4); meta.appendChild(no); }
    var label = el("p", "label"); label.textContent = item.label;
    text.appendChild(meta); text.appendChild(label);
    var st = el("div", "stepper");
    var minus = el("button", "minus"); minus.type = "button"; minus.id = "minus-" + item.id; minus.dataset.act = "minus"; minus.textContent = "−"; minus.setAttribute("aria-label", item.label + " を1つ減らす");
    var cnt = el("input", "count"); cnt.id = "count-" + item.id; cnt.type = "text"; cnt.setAttribute("inputmode", "numeric"); cnt.setAttribute("pattern", "[0-9]*");
    cnt.maxLength = 3; cnt.autocomplete = "off"; cnt.setAttribute("enterkeyhint", "done"); cnt.setAttribute("aria-label", item.label + " の個数");
    var plus = el("button", "plus"); plus.type = "button"; plus.id = "plus-" + item.id; plus.dataset.act = "plus"; plus.textContent = "＋"; plus.setAttribute("aria-label", item.label + " を1つ増やす");
    st.appendChild(minus); st.appendChild(cnt); st.appendChild(plus);
    row.appendChild(thumb); row.appendChild(text); row.appendChild(st);
    var r = { el: row, item: item, pic: pic, minus: minus, plus: plus, cnt: cnt, editing: false };
    row._r = r;
    return r;
  }
  function updateRow(id) {
    var r = rows[id]; if (!r) return;
    var n = countOf(id);
    if (!r.editing) r.cnt.value = String(n);
    r.el.classList.toggle("has", n >= 1);
    r.minus.disabled = n <= 0;
    r.plus.disabled = n >= MAX_COUNT;
  }
  function updateAllRows() { Object.keys(rows).forEach(updateRow); }

  function makeGroup(name, list, key) {
    var g = { name: name, items: list, key: key, tab: list[0].tab, sub: list[0].sub, built: false, have: 0, sum: 0, matchCount: list.length };
    var sec = el("section", "grp"); sec.dataset.group = name; sec.hidden = true;
    var h = el("h2", "grp-h");
    var nm = el("span", "gh-name"); nm.textContent = name;
    var cn = el("span", "gh-count");
    h.appendChild(nm); h.appendChild(cn);
    var grid = el("div", "grid");
    sec.appendChild(h); sec.appendChild(grid);
    g.sec = sec; g.grid = grid; g.cn = cn;
    return g;
  }
  // 表示対象（vis）の商品のうち、まだ行が無いものだけを作り、catalogの順を保つ位置へ挿入する
  function ensureRows(g) {
    var next = null, made = [];
    for (var i = g.items.length - 1; i >= 0; i--) {
      var it = g.items[i], r = rows[it.id];
      if (r) { if (r.el.hidden === it.vis) r.el.hidden = !it.vis; next = r.el; continue; }
      if (!it.vis) continue;
      r = rows[it.id] = makeRow(it);
      g.grid.insertBefore(r.el, next); next = r.el; made.push(it);
    }
    g.built = true;
    made.forEach(function (it) { updateRow(it.id); });
  }
  function updateGroupStats(g) {
    var have = 0, sum = 0;
    for (var i = 0; i < g.items.length; i++) { var n = countOf(g.items[i].id); if (n >= 1) { have++; sum += n; } }
    g.have = have; g.sum = sum;
    var t = have + " / " + g.items.length;
    if (g.cn.textContent !== t) g.cn.textContent = t;
  }
  function rebuildStructure() {
    var items = allItems();
    var key = catalogState + "\n" + items.map(function (i) { return i.id + "|" + i.label + "|" + i.group + "|" + i.tab + "|" + i.sub + "|" + i.img; }).join("\n");
    if (key === structureKey) return false;
    structureKey = key;
    var order = [], by = {};
    items.forEach(function (it) { if (!by[it.group]) { by[it.group] = []; order.push(it.group); } by[it.group].push(it); });
    var oldMap = groupMap; groupMap = {}; groups = [];
    order.forEach(function (name) {
      var list = by[name], k = list.map(function (i) { return i.id + "|" + i.label + "|" + i.tab + "|" + i.sub + "|" + i.img; }).join("\n");
      var old = oldMap[name], g;
      if (old && old.key === k) { g = old; delete oldMap[name]; }
      else g = makeGroup(name, list, k);
      list.forEach(function (it) { it.g = g; });
      groupMap[name] = g; groups.push(g);
    });
    Object.keys(oldMap).forEach(function (n) { oldMap[n].items.forEach(function (it) { delete rows[it.id]; }); });
    groups.forEach(function (g) { if (!g.built) g.items.forEach(function (it) { delete rows[it.id]; }); });
    tabs = []; tabMap = {};
    groups.forEach(function (g) {
      var t = tabMap[g.tab];
      if (!t) { t = tabMap[g.tab] = { name: g.tab, subs: [] }; tabs.push(t); }
      if (g.sub && t.subs.indexOf(g.sub) < 0) t.subs.push(g.sub);
    });
    listEl.textContent = "";
    if (!items.length) { listEl.appendChild(emptyBox()); return true; }
    groups.forEach(function (g) { listEl.appendChild(g.sec); updateGroupStats(g); });
    return true;
  }
  function emptyBox() {
    var d = el("div", "empty"); d.id = "empty-box";
    var s = el("strong"), t;
    if (catalogState === "loading") { s.textContent = "商品リストを読み込み中です"; t = ""; }
    else if (catalogState === "error") { s.textContent = "商品リストを読み込めませんでした"; t = "catalog.jsonが見つかりません。"; }
    else { s.textContent = "商品がまだありません"; t = ""; }
    d.appendChild(s); if (t) d.appendChild(document.createTextNode(t));
    return d;
  }

  function matches(it) {
    if ((searching() || haveMode() || noneMode()) && touched[it.id]) return true;
    if (haveMode()) return countOf(it.id) >= 1;
    if (noneMode()) return countOf(it.id) < 1;
    if (query) {
      var ok = it.hay.indexOf(query) >= 0 || (numQ !== null && it.no === numQ);
      if (!ok) return false;
    }
    return true;
  }

  function subsOf(tab) { return tabMap[tab] ? tabMap[tab].subs : []; }
  function subTab() {
    for (var i = 0; i < tabs.length; i++) if (tabs[i].subs.length >= 2) return tabs[i].name;
    return "";
  }
  function subOfTab(tab) {
    var subs = subsOf(tab), s = subMem[tab];
    return subs.indexOf(s) >= 0 ? s : (subs[0] || "");
  }
  function inScope(g) {
    if (query !== "") return true;
    if (isListTab(selTab)) return true;
    if (g.tab !== selTab) return false;
    return subsOf(selTab).length >= 2 ? g.sub === subOfTab(selTab) : true;
  }
  function validateSel() {
    if (catalogState === "loading") return;
    var ok = isListTab(selTab) || !!tabMap[selTab];
    if (!ok) selTab = tabMap[DEFAULT_TAB] ? DEFAULT_TAB : (tabs.length ? tabs[0].name : DEFAULT_TAB);
  }
  function saveNav() { try { localStorage.setItem("ppb-nav", JSON.stringify({ tab: selTab, subs: subMem })); } catch (e) {} }
  function mkChip(key, label, attr) {
    var b = el("button", "chip"); b.type = "button"; b.dataset[attr] = key; b.setAttribute("aria-pressed", "false");
    var n = el("span", "chip-n"); n.textContent = label;
    var c = el("span", "chip-c");
    b.appendChild(n); b.appendChild(c);
    return { b: b, c: c };
  }
  function renderNav() {
    navEl.hidden = !groups.length;
    var tk = tabs.map(function (t) { return t.name; }).join("\n") + "\n" + ALL_TAB + "\n" + HAVE_TAB + "\n" + NONE_TAB;
    if (tk !== tabKey) {
      tabKey = tk; tabBand.textContent = ""; tabBtns = {};
      [{ name: ALL_TAB, label: ALL_LABEL }, { name: HAVE_TAB, label: HAVE_LABEL }, { name: NONE_TAB, label: NONE_LABEL }].concat(tabs.map(function (t) { return { name: t.name, label: t.name }; })).forEach(function (t) {
        var c = tabBtns[t.name] = mkChip(t.name, t.label, "tab"); tabBand.appendChild(c.b);
      });
    }
    var st0 = subTab(), subs = st0 ? subsOf(st0) : [];
    var sk = st0 + "\n" + subs.join("\n");
    if (sk !== subKey) {
      subKey = sk; subBand.textContent = ""; subBtns = {};
      subs.forEach(function (n) { var c = subBtns[n] = mkChip(n, n, "sub"); subBand.appendChild(c.b); });
    }
    subBand.hidden = !subs.length || !(selTab === st0 || isListTab(selTab));
    updateNavState(); updateNavCounts();
    if (!centered && groups.length) { centered = true; centerSel(); }
  }
  function updateNavState() {
    var on = query === "", st0 = subTab(), cs = st0 ? subOfTab(st0) : "";
    Object.keys(tabBtns).forEach(function (k) { tabBtns[k].b.setAttribute("aria-pressed", on && k === selTab ? "true" : "false"); });
    Object.keys(subBtns).forEach(function (k) { subBtns[k].b.setAttribute("aria-pressed", on && selTab === st0 && k === cs ? "true" : "false"); });
  }
  function setT(node, t) { if (node.textContent !== t) node.textContent = t; }
  function updateNavCounts() {
    var tabAgg = {}, subAgg = {}, st0 = subTab();
    groups.forEach(function (g) {
      var n = g.items.length;
      var a = tabAgg[g.tab] || (tabAgg[g.tab] = [0, 0]); a[0] += g.have; a[1] += n;
      if (g.sub && g.tab === st0) { var b = subAgg[g.sub] || (subAgg[g.sub] = [0, 0]); b[0] += g.have; b[1] += n; }
    });
    var kinds = 0, total = 0;
    Object.keys(tabAgg).forEach(function (k) { kinds += tabAgg[k][0]; total += tabAgg[k][1]; if (tabBtns[k]) setT(tabBtns[k].c, tabAgg[k][0] + "/" + tabAgg[k][1]); });
    if (tabBtns[ALL_TAB]) setT(tabBtns[ALL_TAB].c, total + "種");
    if (tabBtns[HAVE_TAB]) setT(tabBtns[HAVE_TAB].c, kinds + "種");
    if (tabBtns[NONE_TAB]) setT(tabBtns[NONE_TAB].c, (total - kinds) + "種");
    Object.keys(subAgg).forEach(function (k) { if (subBtns[k]) setT(subBtns[k].c, subAgg[k][0] + "/" + subAgg[k][1]); });
  }
  function centerBtn(band, c) {
    if (!c || band.hidden) return;
    var b = c.b;
    band.scrollLeft = Math.max(0, b.offsetLeft - (band.clientWidth - b.offsetWidth) / 2);
  }
  // 種類タブの帯は中央に寄せず、選んだタブが全部見える最小限だけ動かす（左側のタブを隠さないため）
  function revealBtn(band, c) {
    if (!c || band.hidden) return;
    var b = c.b, l = b.offsetLeft, r = l + b.offsetWidth, v = band.scrollLeft, w = band.clientWidth;
    if (l < v) band.scrollLeft = Math.max(0, l - 8);
    else if (r > v + w) band.scrollLeft = r + 8 - w;
  }
  function centerSel() { revealBtn(tabBand, tabBtns[selTab]); centerBtn(subBand, subBtns[subTab() ? subOfTab(subTab()) : ""]); }
  function clearSearch() { clearTimeout(searchTimer); searchEl.value = ""; query = ""; numQ = null; }
  // 下までスクロールした状態で切り替えたとき、新しい一覧の先頭が見える位置へ戻す
  function scrollToListTop() {
    var target = listEl.getBoundingClientRect().top + window.scrollY - navEl.offsetHeight - 8;
    if (window.scrollY > target) window.scrollTo(0, Math.max(0, target));
  }
  function pickTab(name) {
    if (query !== "") clearSearch();
    selTab = name; touched = {}; saveNav(); renderNav(); applyView(); centerSel(); scrollToListTop();
  }
  function pickSub(name) {
    var st0 = subTab(); if (!st0) return;
    if (query !== "") clearSearch();
    selTab = st0; subMem[st0] = name; touched = {}; saveNav(); renderNav(); applyView(); centerSel(); scrollToListTop();
  }
  tabBand.addEventListener("click", function (e) { var b = e.target.closest("button"); if (b && b.dataset.tab) pickTab(b.dataset.tab); });
  subBand.addEventListener("click", function (e) { var b = e.target.closest("button"); if (b && b.dataset.sub) pickSub(b.dataset.sub); });

  // 検索・選択の変更時だけ、表示範囲の分類を評価する（行は初めて範囲に入ったとき作る）
  function applyView() {
    var hm = haveMode(), lm = hm || noneMode(), s = searching() || lm, visibleGroups = 0;
    groups.forEach(function (g) {
      if (!inScope(g)) { g.sec.hidden = true; return; }
      var mc = 0;
      g.items.forEach(function (it) { it.vis = matches(it); if (it.vis) mc++; });
      g.matchCount = mc;
      var show = !s || mc > 0;
      g.sec.hidden = !show;
      if (!show) return;
      visibleGroups++;
      ensureRows(g);
    });
    scopeNote.hidden = query === "";
    updateNavState();
    noMatchEl.hidden = !(s && groups.length && visibleGroups === 0);
    $("no-match-t").textContent = hm ? "持っている物はまだありません" : noneMode() ? "持っていない物はありません" : "条件に合う商品がありません";
    $("no-match-s").textContent = lm ? "" : "検索の言葉を変えてください";
  }

  function renderSummary() {
    var kinds = 0, sum = 0, total = 0;
    groups.forEach(function (g) { kinds += g.have; sum += g.sum; total += g.items.length; });
    if (catalogState === "loading") summaryEl.textContent = "読み込み中です";
    else {
      summaryEl.textContent = "";
      summaryEl.appendChild(document.createTextNode("持っている"));
      var b1 = el("b"); b1.textContent = kinds; summaryEl.appendChild(b1);
      summaryEl.appendChild(document.createTextNode("種 / 全"));
      var b2 = el("b"); b2.textContent = total; summaryEl.appendChild(b2);
      summaryEl.appendChild(document.createTextNode("種・合計"));
      var b3 = el("b"); b3.textContent = sum; summaryEl.appendChild(b3);
      summaryEl.appendChild(document.createTextNode("個"));
    }
    var msg = storeOk ? "" : "この表示では個数を保存できません。Safariの通常のタブで開いてください";
    statusEl.hidden = !msg; statusEl.textContent = msg;
    ovOpenBtn.disabled = catalogState !== "ok";
  }
  function refreshAll() {
    rebuildStructure();
    validateSel();
    renderNav();
    applyView();
    groups.forEach(updateGroupStats);
    updateNavCounts();
    updateAllRows();
    renderSummary();
  }
  function touchRow(id) {
    updateRow(id);
    var it = itemCache[id];
    if (it && it.g && groupMap[it.g.name] === it.g) updateGroupStats(it.g);
    updateNavCounts();
    renderSummary();
  }
  function ownedReplaced() {
    touched = {};
    groups.forEach(updateGroupStats);
    updateNavCounts();
    updateAllRows();
    applyView();
    renderSummary();
  }

  function setCount(id, n) {
    if (!itemCache[id]) return;
    n = Math.max(0, Math.min(MAX_COUNT, Math.floor(n)));
    if (n === countOf(id)) return;
    touched[id] = true;
    if (n <= 0) delete owned[id]; else owned[id] = n;
    storeOk = saveOwned();
    touchRow(id);
  }
  function change(id, d) { setCount(id, countOf(id) + d); }

  function toHalf(str) { return String(str).replace(/[０-９]/g, function (c) { return String.fromCharCode(c.charCodeAt(0) - 0xFEE0); }); }
  function sanitizeCount(str) {
    var s = toHalf(str).replace(/[^0-9]/g, "").replace(/^0+(?=[0-9])/, "");
    if (s !== "" && parseInt(s, 10) > MAX_COUNT) s = String(MAX_COUNT);
    return s;
  }
  function commitInput(r) {
    var id = r.item.id, v = sanitizeCount(r.cnt.value);
    r.editing = false;
    if (v !== "") setCount(id, parseInt(v, 10));
    updateRow(id);
  }
  function isCount(t) { return t && t.classList && t.classList.contains("count") && t.closest(".row"); }
  listEl.addEventListener("focusin", function (e) {
    var t = e.target; if (!isCount(t)) return;
    t.closest(".row")._r.editing = true;
    t.select();
    setTimeout(function () { if (document.activeElement === t) t.select(); }, 0);
  });
  listEl.addEventListener("focusout", function (e) {
    var t = e.target; if (!isCount(t)) return;
    t._comp = false;
    commitInput(t.closest(".row")._r);
  });
  listEl.addEventListener("compositionstart", function (e) { if (isCount(e.target)) e.target._comp = true; });
  listEl.addEventListener("compositionend", function (e) {
    var t = e.target; if (!isCount(t)) return;
    t._comp = false;
    var v = sanitizeCount(t.value); if (v !== t.value) t.value = v;
  });
  listEl.addEventListener("input", function (e) {
    var t = e.target; if (!isCount(t)) return;
    t.closest(".row")._r.editing = true;
    if (e.isComposing || t._comp) return;
    var v = sanitizeCount(t.value); if (v !== t.value) t.value = v;
  });
  listEl.addEventListener("paste", function (e) {
    var t = e.target; if (!isCount(t)) return;
    var txt = e.clipboardData ? e.clipboardData.getData("text") : "";
    if (/[^0-9]/.test(toHalf(txt))) e.preventDefault();
  });
  listEl.addEventListener("keydown", function (e) {
    var t = e.target; if (!isCount(t)) return;
    if (e.key === "Enter" && !e.isComposing && e.keyCode !== 229) { e.preventDefault(); t.blur(); }
  });
  listEl.addEventListener("click", function (e) {
    var b = e.target.closest("button"); if (!b || !b.dataset.act) return;
    var act = b.dataset.act;
    var row = b.closest(".row"); if (!row) return;
    var id = row.dataset.id;
    if (row._r && row._r.editing) commitInput(row._r);
    if (act === "plus") change(id, 1);
    else if (act === "minus") change(id, -1);
  });

  window.addEventListener("storage", function (e) {
    if (e.key !== null && e.key !== STORE_KEY) return;
    owned = loadOwned();
    ownedReplaced();
  });

  var searchTimer = null;
  $("search").addEventListener("input", function (e) {
    var v = e.target.value;
    clearTimeout(searchTimer);
    searchTimer = setTimeout(function () {
      var pq = parseQuery(v); query = pq.text; numQ = pq.num;
      touched = {};
      applyView();
    }, 150);
  });
  { var pq0 = parseQuery($("search").value); query = pq0.text; numQ = pq0.num; }

  (function () {
    var standalone = false;
    try { standalone = navigator.standalone === true || (window.matchMedia && window.matchMedia("(display-mode: standalone)").matches); } catch (e) {}
    var closed = false;
    try { closed = localStorage.getItem(HINT_KEY) === "1"; } catch (e) {}
    var hint = $("hint");
    hint.hidden = standalone || closed;
    $("hint-close").addEventListener("click", function () {
      hint.hidden = true;
      try { localStorage.setItem(HINT_KEY, "1"); } catch (e) {}
    });
  })();

  var bkText = $("bk-text"), bkOut = $("bk-out"), bkCopyMsg = $("bk-copy-msg");
  var bkIn = $("bk-in"), bkInMsg = $("bk-in-msg"), bkConfirm = $("bk-confirm"), pendingImport = null;
  function selectAll(t) { t.focus(); t.select(); try { t.setSelectionRange(0, t.value.length); } catch (e) {} }
  $("bk-export").addEventListener("click", function () {
    bkText.value = JSON.stringify(owned);
    bkOut.hidden = false; bkCopyMsg.textContent = "";
    selectAll(bkText);
  });
  $("bk-copy").addEventListener("click", function () {
    var p = null;
    try { if (navigator.clipboard && navigator.clipboard.writeText) p = navigator.clipboard.writeText(bkText.value); } catch (e) { p = null; }
    if (!p) { selectAll(bkText); bkCopyMsg.textContent = "文字を選択しました。コピーしてください"; return; }
    p.then(function () { bkCopyMsg.textContent = "コピーしました"; },
      function () { selectAll(bkText); bkCopyMsg.textContent = "文字を選択しました。コピーしてください"; });
  });
  function bkInError(t) { bkInMsg.textContent = t; bkInMsg.classList.add("err"); bkInMsg.hidden = !t; }
  function parseBackup(raw) {
    var d;
    try { d = JSON.parse(raw); } catch (e) { return null; }
    if (!d || typeof d !== "object" || Array.isArray(d)) return null;
    var m = {}, keys = Object.keys(d);
    for (var i = 0; i < keys.length; i++) {
      if (!validCount(d[keys[i]])) return null;
      if (itemCache[keys[i]]) m[keys[i]] = d[keys[i]];
    }
    return m;
  }
  $("bk-load").addEventListener("click", function () {
    pendingImport = null; bkConfirm.hidden = true;
    var m = parseBackup(bkIn.value.trim());
    if (!m) { bkInError("読み込めませんでした。書き出した文字をそのまま貼り付けてください"); return; }
    var kinds = Object.keys(m).length, sum = 0;
    Object.keys(m).forEach(function (k) { sum += m[k]; });
    pendingImport = m;
    bkInError("");
    $("bk-confirm-t").textContent = "今の個数をすべて置き換えます（" + kinds + "種・" + sum + "個）";
    bkConfirm.hidden = false;
  });
  $("bk-no").addEventListener("click", function () { pendingImport = null; bkConfirm.hidden = true; });
  $("bk-yes").addEventListener("click", function () {
    if (!pendingImport) return;
    owned = pendingImport; pendingImport = null; bkConfirm.hidden = true;
    storeOk = saveOwned();
    ownedReplaced();
    bkIn.value = "";
    bkInMsg.textContent = "置き換えました"; bkInMsg.classList.remove("err"); bkInMsg.hidden = false;
  });
  bkIn.addEventListener("input", function () { pendingImport = null; bkConfirm.hidden = true; bkInError(""); });

  var ovEl = $("owned-view"), ovOpenBtn = $("owned-open"), ovSavedY = 0;
  function ovDate() { var d = new Date(); return d.getFullYear() + "/" + (d.getMonth() + 1) + "/" + d.getDate(); }
  function ovTile(it, n) {
    var t = el("article", "tile");
    var th = el("div", "tthumb");
    var pic = el("div", "tpic"); pic.setAttribute("aria-hidden", "true");
    var initial = Array.from(it.label || "?")[0] || "?";
    if (it.img) {
      var im = el("img"); im.loading = "eager"; im.decoding = "async"; im.alt = ""; im.width = 64; im.height = 64;
      im.addEventListener("error", function () { if (im.parentNode) im.parentNode.removeChild(im); pic.classList.remove("img"); pic.textContent = initial; });
      im.src = it.img;
      pic.classList.add("img"); pic.appendChild(im);
      if (/\/sprites\/items\//.test(it.img)) pic.classList.add("pixel");
      else if (/\/sprites\/pokemon\/(female\/)?[^\/]+\.png$/.test(it.img)) pic.classList.add("pixel", "pixel96");
    } else pic.textContent = initial;
    var bd = el("span", "tbadge"); bd.textContent = String(n); bd.setAttribute("aria-label", n + "個");
    th.appendChild(pic); th.appendChild(bd);
    var nm = el("p", "tname");
    var pm = /[(（]/.exec(it.label);
    if (!pm || pm.index === 0) nm.textContent = it.label;
    else {
      nm.appendChild(document.createTextNode(it.label.slice(0, pm.index)));
      var ps = el("span", "tparen"); ps.textContent = it.label.slice(pm.index); nm.appendChild(ps);
    }
    t.appendChild(th); t.appendChild(nm);
    return t;
  }
  function renderOwnedView() {
    ovEl.textContent = "";
    var top = el("div", "ov-top");
    var back = el("button", "btn small"); back.type = "button"; back.id = "owned-back"; back.textContent = "もどる";
    back.addEventListener("click", closeOwned);
    top.appendChild(back); ovEl.appendChild(top);
    var kinds = 0, sum = 0, blocks = [];
    groups.forEach(function (g) {
      var gk = 0, gs = 0, have = [];
      g.items.forEach(function (it) { var n = countOf(it.id); if (n >= 1) { gk++; gs += n; have.push([it, n]); } });
      if (!gk) return;
      kinds += gk; sum += gs;
      var sec = el("section", "ov-grp");
      var h = el("h3", "grp-h");
      var nm = el("span", "gh-name"); nm.textContent = g.name;
      var cn = el("span", "gh-count"); cn.textContent = gk + "種・" + gs + "個";
      h.appendChild(nm); h.appendChild(cn);
      var grid = el("div", "ov-grid");
      have.forEach(function (p) { grid.appendChild(ovTile(p[0], p[1])); });
      sec.appendChild(h); sec.appendChild(grid); blocks.push(sec);
    });
    if (!kinds) {
      var h2 = el("h2", "ov-title"); h2.textContent = "持っている一覧"; ovEl.appendChild(h2);
      var em = el("p", "ov-empty"); em.textContent = "まだ1つも登録されていません"; ovEl.appendChild(em);
      return;
    }
    var title = el("h2", "ov-title"); title.textContent = "持っている一覧";
    var sub = el("p", "ov-sub"); sub.textContent = kinds + "種・合計" + sum + "個（" + ovDate() + "時点）";
    ovEl.appendChild(title); ovEl.appendChild(sub);
    var wrapG = el("div", "ov-groups");
    blocks.forEach(function (b) { wrapG.appendChild(b); });
    ovEl.appendChild(wrapG);
  }
  function openOwned() {
    if (document.activeElement && document.activeElement.blur) document.activeElement.blur();
    ovSavedY = window.scrollY;
    renderOwnedView();
    ovEl.hidden = false; document.body.classList.add("owned-mode");
    window.scrollTo(0, 0);
  }
  function closeOwned() {
    ovEl.hidden = true; ovEl.textContent = ""; document.body.classList.remove("owned-mode");
    window.scrollTo(0, ovSavedY);
    try { ovOpenBtn.focus({ preventScroll: true }); } catch (e) {}
  }
  ovOpenBtn.addEventListener("click", openOwned);

  fetch("catalog.json").then(function (r) { if (!r.ok) throw new Error("http"); return r.json(); })
    .then(function (data) {
      catalog = Array.isArray(data) ? data.filter(function (c) { return c && typeof c.id === "string" && typeof c.name === "string"; }) : [];
      catalogState = catalog.length ? "ok" : "empty";
    }, function () { catalogState = "error"; })
    .then(function () { structureKey = "\u0000"; refreshAll(); });

  structureKey = "\u0000"; refreshAll();
})();

(function () {
  var b = document.getElementById("totop");
  if (!b) return;
  var ticking = false;
  function update() { ticking = false; b.hidden = window.scrollY < 400; }
  window.addEventListener("scroll", function () {
    if (!ticking) { ticking = true; requestAnimationFrame(update); }
  }, { passive: true });
  b.addEventListener("click", function () {
    var reduce = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    window.scrollTo({ top: 0, behavior: reduce ? "auto" : "smooth" });
    b.blur();
  });
  update();
})();
