// Gemini 自动允许 · 控制台交互（v3.2）
(() => {
  "use strict";

  const KEYS = {
    CONFIG: "gaaConfig",
    SETTINGS: "gaaSettings",
    STOP: "gaaStoppedRunId",
    LOGS: "gaaLogs",
    TABS: "gaaTabs"
  };
  const PRESET_DURS = [30, 60, 120, 180, 360, 720];
  const STALE_HB = 15000;

  const $ = id => document.getElementById(id);
  const heroEl = $("hero");
  const statusPill = $("statusPill");
  const statusPillText = $("statusPillText");
  const ringEl = $("ring");
  const ringValue = $("ringValue");
  const ringLabel = $("ringLabel");
  const heroEyebrow = $("heroEyebrow");
  const heroTitle = $("heroTitle");
  const heroSub = $("heroSub");
  const actionBtn = $("actionBtn");
  const actionHint = $("actionHint");
  const metricWatch = $("metricWatch");
  const metricClicks = $("metricClicks");
  const metricLastClick = $("metricLastClick");
  const metricSchedule = $("metricSchedule");
  const watchPanel = $("watchPanel");
  const watchInput = $("watchInput");
  const watchInputTip = $("watchInputTip");
  const addBtn = $("addBtn");
  const watchList = $("watchList");
  const watchCountBadge = $("watchCountBadge");
  const openSuggest = $("openSuggest");
  const openSuggestList = $("openSuggestList");
  const timePanel = $("timePanel");
  const modeSeg = $("modeSeg");
  const scheduledWrap = $("scheduledWrap");
  const startAtInput = $("startAtInput");
  const durationChips = $("durationChips");
  const customWrap = $("customWrap");
  const customMin = $("customMin");
  const timeSummary = $("timeSummary");
  const timeSummaryText = $("timeSummaryText");
  const timeLockBadge = $("timeLockBadge");
  const timeLockNote = $("timeLockNote");
  const logList = $("logList");
  const clearLogsBtn = $("clearLogsBtn");
  const toastEl = $("toast");

  let cfg = null;
  let settings = null;
  let stopped = "";
  let logs = [];
  let tabsMap = {};
  let openTabs = [];
  let customActive = false;
  let loaded = false;
  let lastLocked = null;
  let toastTimer = null;
  let saveTimer = null;
  const last = { config: "", settings: "", stop: "", logs: "", tabs: "", open: "" };

  // ---------- 小工具 ----------
  const pad = n => String(n).padStart(2, "0");
  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  }
  function cleanTitle(t) {
    return String(t || "").replace(/\s*-\s*Google Gemini\s*$/i, "").trim();
  }
  function nowString() {
    const d = new Date();
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
  }
  function normId(w) {
    if (!w) return "";
    const s = String(w).trim();
    const m = s.match(/\/app\/([A-Za-z0-9]+)/i);
    if (m) return m[1].toLowerCase();
    if (/^[A-Za-z0-9]+$/.test(s)) return s.toLowerCase();
    return "";
  }
  function sameDay(a, b) {
    const x = new Date(a), y = new Date(b);
    return x.getFullYear() === y.getFullYear() && x.getMonth() === y.getMonth() && x.getDate() === y.getDate();
  }
  function dayDiff(ms) {
    const d = new Date(ms), n = new Date();
    const a = new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
    const b = new Date(n.getFullYear(), n.getMonth(), n.getDate()).getTime();
    return Math.round((a - b) / 86400000);
  }
  function clock(ms) {
    const d = new Date(ms);
    return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
  }
  function fmtWhen(ms) {
    if (!ms) return "—";
    const d = new Date(ms);
    const diff = dayDiff(ms);
    const hm = clock(ms);
    if (diff === 0) return `今天 ${hm}`;
    if (diff === 1) return `明天 ${hm}`;
    if (diff === -1) return `昨天 ${hm}`;
    if (d.getFullYear() === new Date().getFullYear()) return `${d.getMonth() + 1}月${d.getDate()}日 ${hm}`;
    return `${d.getFullYear()}年${d.getMonth() + 1}月${d.getDate()}日 ${hm}`;
  }
  function fmtSpan(a, b) {
    if (!a || !b) return "—";
    if (sameDay(a, b)) return `${clock(a)} – ${clock(b)}`;
    const da = new Date(a), db = new Date(b);
    return `${da.getMonth() + 1}/${da.getDate()} ${clock(a)} – ${db.getMonth() + 1}/${db.getDate()} ${clock(b)}`;
  }
  function fmtLogTime(ms) {
    if (!ms) return "";
    const d = new Date(ms);
    const diff = dayDiff(ms);
    if (diff === 0) return `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
    if (diff === -1) return `昨天 ${clock(ms)}`;
    return `${d.getMonth() + 1}月${d.getDate()}日 ${clock(ms)}`;
  }
  function fmtDuration(min) {
    const m = Math.round(Number(min) || 0);
    if (m < 60) return `${m} 分钟`;
    if (m % 60 === 0) return `${m / 60} 小时`;
    return `${Math.floor(m / 60)} 小时 ${m % 60} 分钟`;
  }
  function fmtDurationShort(min) {
    const m = Math.round(Number(min) || 0);
    if (m < 60) return `${m}分钟`;
    if (m % 60 === 0) return `${m / 60}小时`;
    return `${Math.floor(m / 60)}小时${m % 60}分`;
  }
  function fmtCountdown(ms) {
    const total = Math.max(0, Math.floor(ms / 1000));
    const h = Math.floor(total / 3600);
    const m = Math.floor((total % 3600) / 60);
    const s = total % 60;
    return h > 0 ? `${h}:${pad(m)}:${pad(s)}` : `${pad(m)}:${pad(s)}`;
  }
  function clampDur(v) {
    let n = Number(v);
    if (!isFinite(n)) n = 180;
    n = Math.round(n);
    if (n < 1) n = 1;
    if (n > 1440) n = 1440;
    return n;
  }
  function toLocalInputValue(ms) {
    const d = new Date(ms);
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
  }
  function fromLocalInputValue(str) {
    if (!str) return NaN;
    const t = new Date(str).getTime();
    return isFinite(t) ? t : NaN;
  }
  function nextFiveMinutes(ms) {
    const d = new Date(ms);
    d.setSeconds(0, 0);
    const add = 5 - (d.getMinutes() % 5);
    d.setMinutes(d.getMinutes() + add);
    return d.getTime();
  }

  function toast(msg, kind) {
    toastEl.textContent = msg;
    toastEl.dataset.kind = kind || "ok";
    toastEl.classList.add("show");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toastEl.classList.remove("show"), 2600);
  }
  function sendBg(msg) {
    return new Promise(resolve => {
      try {
        chrome.runtime.sendMessage(msg, r => { void chrome.runtime.lastError; resolve(r || null); });
      } catch (e) { resolve(null); }
    });
  }

  // ---------- 状态与设置 ----------
  function defaultSettings() {
    return { watch: [], scheduleMode: "now", scheduledStart: 0, durationMinutes: 180, updatedAt: "" };
  }
  function getSettings() {
    return settings || cfg && {
      watch: Array.isArray(cfg.watch) ? cfg.watch.slice() : [],
      scheduleMode: "now",
      scheduledStart: 0,
      durationMinutes: (cfg.until && cfg.startAt && cfg.until > cfg.startAt) ? clampDur((cfg.until - cfg.startAt) / 60000) : 180,
      updatedAt: ""
    } || defaultSettings();
  }
  function computeState(c, stoppedId) {
    if (!c || c.enabled !== true) return "idle";
    if (c.quotaStop !== false && c.runId && stoppedId && stoppedId === c.runId) return "quota";
    const now = Date.now();
    if (c.startAt && now < c.startAt) return "waiting";
    if (!c.until || now >= c.until) return "expired";
    return "active";
  }
  function isLiveRun(st) {
    return st === "active" || st === "waiting";
  }

  // ---------- 存储读取 ----------
  async function pullStorage(force) {
    let st;
    try {
      st = await chrome.storage.local.get([KEYS.CONFIG, KEYS.SETTINGS, KEYS.STOP, KEYS.LOGS, KEYS.TABS]);
    } catch (e) { return; }
    const nCfg = st[KEYS.CONFIG] || null;
    const nSet = st[KEYS.SETTINGS] || null;
    const nStop = st[KEYS.STOP] || "";
    const nLogs = Array.isArray(st[KEYS.LOGS]) ? st[KEYS.LOGS] : [];
    const nTabs = st[KEYS.TABS] && typeof st[KEYS.TABS] === "object" ? st[KEYS.TABS] : {};
    const cfgSig = JSON.stringify(nCfg);
    const setSig = JSON.stringify(nSet);
    const logsSig = JSON.stringify(nLogs);
    const tabsSig = JSON.stringify(nTabs);

    if (force || cfgSig !== last.config || setSig !== last.settings || nStop !== last.stop) {
      if (setSig !== last.settings) {
        customActive = !PRESET_DURS.includes(clampDur((nSet && nSet.durationMinutes) || 180));
      }
      cfg = nCfg;
      settings = nSet;
      stopped = nStop;
      last.config = cfgSig;
      last.settings = setSig;
      last.stop = nStop;
      loaded = true;
      actionBtn.disabled = false;
      renderHero();
      renderWatch();
      renderSchedule();
    }
    if (force || logsSig !== last.logs) {
      logs = nLogs;
      last.logs = logsSig;
      renderLogs();
      renderHero();
    }
    if (force || tabsSig !== last.tabs) {
      tabsMap = nTabs;
      last.tabs = tabsSig;
      renderWatch();
      renderLogs();
    }
    if (!loaded) {
      loaded = true;
      actionBtn.disabled = false;
      renderHero();
      renderWatch();
      renderSchedule();
    }
  }

  async function refreshOpenTabs(force) {
    try {
      const tabs = await chrome.tabs.query({ url: "https://gemini.google.com/*" });
      const list = [];
      for (const t of tabs) {
        const m = String(t.url || "").match(/\/app\/([A-Za-z0-9]+)/i);
        if (!m) continue;
        list.push({
          tabId: t.id,
          conv: m[1].toLowerCase(),
          title: cleanTitle(t.title) || "Gemini 对话",
          index: t.index || 0
        });
      }
      list.sort((a, b) => a.index - b.index);
      const sig = JSON.stringify(list.map(x => [x.conv, x.title]));
      if (force || sig !== last.open) {
        last.open = sig;
        openTabs = list;
        renderWatch();
      }
    } catch (e) {}
  }

  // ---------- 动态记录整理 ----------
  function normalizedLogs() {
    const out = [];
    for (const l of logs || []) {
      const legacy = !l.type;
      const type = l.type || l.level || "info";
      if (legacy) {
        if (!["click", "quota", "error"].includes(type)) continue;
      } else if (!["click", "quota", "start", "stop", "warn", "error", "info"].includes(type)) {
        continue;
      }
      out.push({
        t: Number(l.t) || 0,
        type,
        msg: String(l.msg || ""),
        conv: String(l.conv || ""),
        title: String(l.title || "")
      });
    }
    out.sort((a, b) => b.t - a.t);
    return out;
  }
  function clicksInRun(list) {
    if (!cfg || !cfg.startAt) return [];
    const start = cfg.startAt;
    const end = cfg.until || Infinity;
    const clicks = list.filter(l => l.type === "click" && l.t >= start && l.t <= end).sort((a, b) => a.t - b.t);
    const dedup = [];
    for (const c of clicks) {
      const prev = dedup[dedup.length - 1];
      if (prev && prev.conv === c.conv && Math.abs(c.t - prev.t) < 3500) continue;
      dedup.push(c);
    }
    return dedup;
  }

  // ---------- 渲染：主状态区 ----------
  function renderHero() {
    const st = computeState(cfg, stopped);
    const now = Date.now();
    const s = getSettings();
    const setWatch = Array.isArray(s.watch) ? s.watch : [];
    const cfgWatch = cfg && Array.isArray(cfg.watch) ? cfg.watch : [];
    const watchCount = isLiveRun(st) ? cfgWatch.length : setWatch.length;
    const live = isLiveRun(st);

    let eyebrow = "当前状态";
    let title = "准备好了，随时开始";
    let sub = "添加要监控的对话，选好持续时间，点一下开始。只有你主动开启时才会工作。";
    let rVal = "待命";
    let rLab = "未启用";
    let p = 0;
    let pill = "未启用";
    let btnText = "开始监控";
    let btnClass = "btn primary";
    let hint = "当前未运行";

    if (st === "active") {
      const remain = Math.max(0, cfg.until - now);
      const total = Math.max(1, cfg.until - cfg.startAt);
      p = Math.max(0, Math.min(100, remain / total * 100));
      eyebrow = "正在守护";
      title = `正在监控 ${watchCount} 个对话`;
      sub = `确认框一出现就点最后一个允许选项，到 ${fmtWhen(cfg.until)} 自动停止。`;
      rVal = fmtCountdown(remain);
      rLab = "剩余";
      pill = "监控中";
      btnText = "停止监控";
      btnClass = "btn stop";
      hint = "到点自动结束，不用一直盯着";
    } else if (st === "waiting") {
      const wait = Math.max(0, cfg.startAt - now);
      eyebrow = "等待开始";
      title = "已排好时间，到点自动开始";
      sub = `将在 ${fmtWhen(cfg.startAt)} 开始，持续 ${fmtDuration(Math.round((cfg.until - cfg.startAt) / 60000))}，${fmtWhen(cfg.until)} 自动停止。`;
      rVal = fmtCountdown(wait);
      rLab = "距开始";
      p = 100;
      pill = "等待开始";
      btnText = "取消等待";
      btnClass = "btn stop";
      hint = "到点会自动开始，无需刷新页面";
    } else if (st === "expired") {
      eyebrow = "已完成";
      title = "本轮监控已结束";
      sub = `已在 ${fmtWhen(cfg.until)} 自动停止，后台没有继续运行。想再来一轮，点「重新开始」。`;
      rVal = "✓";
      rLab = "已结束";
      p = 100;
      pill = "已结束";
      btnText = "重新开始";
      btnClass = "btn primary";
      hint = "可以调整时间后再开始";
    } else if (st === "quota") {
      eyebrow = "已自动停止";
      title = "额度达到上限，已经自动停下";
      sub = "检测到额度提示后立即停手，避免继续消耗或降级。等额度恢复后，点「重新开始」即可。";
      rVal = "停";
      rLab = "额度上限";
      p = 100;
      pill = "额度已上限 · 已停止";
      btnText = "重新开始";
      btnClass = "btn primary";
      hint = "不会在额度耗尽后继续点";
    }

    heroEl.dataset.state = st;
    statusPill.dataset.state = st;
    statusPillText.textContent = pill;
    ringEl.style.setProperty("--p", p.toFixed(1));
    ringValue.textContent = rVal;
    ringLabel.textContent = rLab;
    heroEyebrow.textContent = eyebrow;
    heroTitle.textContent = title;
    heroSub.textContent = sub;
    actionBtn.textContent = btnText;
    actionBtn.className = btnClass;
    actionBtn.dataset.action = live ? "stop" : "start";
    actionBtn.disabled = !loaded;
    actionHint.textContent = hint;

    metricWatch.textContent = `${watchCount} 个`;
    const list = normalizedLogs();
    const clicks = clicksInRun(list);
    metricClicks.textContent = `${clicks.length} 次`;
    metricLastClick.textContent = clicks.length ? fmtLogTime(clicks[clicks.length - 1].t) : "—";
    if (st === "idle") {
      if (s.scheduleMode === "scheduled" && s.scheduledStart) {
        metricSchedule.textContent = `${fmtWhen(s.scheduledStart)} 开始`;
      } else {
        metricSchedule.textContent = `立即 · ${fmtDurationShort(clampDur(s.durationMinutes))}`;
      }
    } else if (cfg && cfg.startAt && cfg.until) {
      metricSchedule.textContent = fmtSpan(cfg.startAt, cfg.until);
    } else {
      metricSchedule.textContent = "—";
    }

    const locked = live;
    if (locked !== lastLocked) {
      lastLocked = locked;
      renderSchedule();
    }
  }

  // ---------- 渲染：监控对话 ----------
  function renderWatch() {
    const s = getSettings();
    const list = Array.isArray(s.watch) ? s.watch : [];
    const st = computeState(cfg, stopped);
    watchCountBadge.textContent = `${list.length} 个`;
    if (!list.length) {
      watchList.innerHTML = '<div class="watch-empty"><strong>还没有添加对话</strong>把 Gemini 对话地址粘贴到上面，点「添加」即可</div>';
    } else {
      let h = "";
      const now = Date.now();
      list.forEach(id => {
        const live = openTabs.find(t => t.conv === id);
        const hb = tabsMap[id];
        const fresh = hb && hb.ts && now - hb.ts < STALE_HB;
        let name = (live && live.title) || (hb && cleanTitle(hb.title)) || "未打开的对话";
        if (name === "Google Gemini" || name === "Gemini") name = "未打开的对话";
        let stateText = "未打开";
        let stateClass = "";
        let dot = "0";
        if (isLiveRun(st)) {
          if (fresh && hb.watched) {
            if (hb.state === "active") { stateText = "监控中"; stateClass = "is-live"; dot = "1"; }
            else if (hb.state === "waiting") { stateText = "等待开始"; stateClass = "is-wait"; dot = "wait"; }
            else if (hb.state === "quota-stopped") { stateText = "额度已上限"; }
            else if (hb.state === "expired") { stateText = "已结束"; }
            else { stateText = "已暂停"; }
          } else if (live) { stateText = "正在连接"; stateClass = "is-wait"; dot = "wait"; }
        } else if (live) {
          stateText = "已打开";
        }
        const meta = [`<span class="watch-id">#${esc(id.slice(0, 8))}</span>`];
        if (live && live.title) meta.push("<span>页签已打开</span>");
        h += `<div class="watch-item">` +
          `<span class="watch-dot" data-on="${dot}"></span>` +
          `<div class="watch-info"><div class="watch-title" title="${esc(name)}">${esc(name)}</div><div class="watch-meta">${meta.join("")}</div></div>` +
          `<span class="watch-state ${stateClass}">${esc(stateText)}</span>` +
          `<button type="button" class="icon-btn" data-remove="${esc(id)}" title="移除" aria-label="移除 ${esc(name)}"><svg class="ico"><use href="#i-x"></use></svg></button>` +
          `</div>`;
      });
      watchList.innerHTML = h;
    }

    // 已打开但未加入的对话
    const seen = new Set();
    const extra = [];
    for (const t of openTabs) {
      if (!t.conv || list.includes(t.conv) || seen.has(t.conv)) continue;
      seen.add(t.conv);
      extra.push(t);
    }
    if (!extra.length) {
      openSuggest.hidden = true;
      openSuggestList.innerHTML = "";
    } else {
      openSuggest.hidden = false;
      openSuggestList.innerHTML = extra.slice(0, 6).map(t =>
        `<div class="suggest-item"><span class="suggest-name" title="${esc(t.title)}">${esc(t.title)}</span><button type="button" class="suggest-add" data-add-conv="${esc(t.conv)}">＋ 加入监控</button></div>`
      ).join("");
    }
  }

  // ---------- 渲染：时间安排 ----------
  function renderSchedule() {
    const s = getSettings();
    const st = computeState(cfg, stopped);
    const locked = isLiveRun(st);
    const ae = document.activeElement;
    const editing = ae && timePanel.contains(ae) && ae.tagName === "INPUT";

    modeSeg.querySelectorAll(".seg").forEach(btn => {
      btn.disabled = locked;
      btn.classList.toggle("active", btn.dataset.mode === s.scheduleMode);
    });
    scheduledWrap.hidden = s.scheduleMode !== "scheduled";
    startAtInput.disabled = locked;
    if (!editing || document.activeElement !== startAtInput) {
      const val = s.scheduledStart ? toLocalInputValue(s.scheduledStart) : "";
      if (startAtInput.value !== val) startAtInput.value = val;
      const minVal = toLocalInputValue(Date.now());
      if (startAtInput.min !== minVal) startAtInput.min = minVal;
    }

    const dur = clampDur(s.durationMinutes || 180);
    durationChips.querySelectorAll(".chip").forEach(chip => {
      const isCustom = chip.dataset.min === "custom";
      chip.disabled = locked;
      if (isCustom) chip.classList.toggle("active", customActive);
      else chip.classList.toggle("active", !customActive && Number(chip.dataset.min) === dur);
    });
    customWrap.hidden = !customActive;
    customMin.disabled = locked;
    if (!editing || document.activeElement !== customMin) {
      if (customMin.value !== String(dur)) customMin.value = String(dur);
    }

    timeLockBadge.hidden = !locked;
    timeLockNote.hidden = !locked;
    renderTimePreview();
  }

  function renderTimePreview() {
    const s = getSettings();
    const mode = s.scheduleMode || "now";
    const dur = clampDur(s.durationMinutes || 180);
    if (mode === "scheduled") {
      const start = Number(s.scheduledStart) || 0;
      if (!start || start <= Date.now() + 1500) {
        timeSummary.dataset.warn = "1";
        timeSummaryText.textContent = "开始时间已经过去，请重新选择一个未来的时间。";
        return;
      }
      const until = start + dur * 60000;
      timeSummary.dataset.warn = "0";
      timeSummaryText.textContent = `${fmtWhen(start)} 开始，${fmtWhen(until)} 自动停止（共 ${fmtDuration(dur)}）`;
    } else {
      const until = Date.now() + dur * 60000;
      timeSummary.dataset.warn = "0";
      timeSummaryText.textContent = `立即开始，预计 ${fmtWhen(until)} 自动停止（共 ${fmtDuration(dur)}）`;
    }
  }

  // ---------- 渲染：最近动态 ----------
  function logTitle(l) {
    if (l.title && l.title !== "Google Gemini" && l.title !== "Gemini") return cleanTitle(l.title);
    const live = openTabs.find(t => t.conv === l.conv);
    if (live && live.title) return live.title;
    const hb = tabsMap[l.conv];
    if (hb && hb.title) return cleanTitle(hb.title);
    return l.conv ? `对话 #${l.conv.slice(0, 8)}` : "";
  }
  function renderLogs() {
    const list = normalizedLogs();
    if (!list.length) {
      logList.innerHTML = '<div class="log-empty"><svg class="ico"><use href="#i-spark"></use></svg><span>还没有动态，开启监控后，每一次点击都会记在这里</span></div>';
      return;
    }
    const iconOf = { click: "i-check", quota: "i-alert", start: "i-play", stop: "i-stop", warn: "i-alert", error: "i-alert", info: "i-spark" };
    let h = "";
    for (const l of list.slice(0, 40)) {
      const title = logTitle(l);
      const showConv = l.type === "click" || l.type === "quota" || l.type === "warn";
      h += `<div class="log-item">` +
        `<div class="log-mark" data-type="${esc(l.type)}"><svg class="ico"><use href="#${iconOf[l.type] || "i-spark"}"></use></svg></div>` +
        `<div class="log-body"><div class="log-line"><span class="log-msg">${esc(l.msg)}</span>` +
        (showConv && title ? `<span class="log-conv" title="${esc(title)}">· ${esc(title)}</span>` : "") +
        `<span class="log-time">${esc(fmtLogTime(l.t))}</span></div></div></div>`;
    }
    logList.innerHTML = h;
  }

  // ---------- 操作：监控列表 ----------
  function setWatchTip(text) {
    if (!text) { watchInputTip.hidden = true; watchInputTip.textContent = ""; return; }
    watchInputTip.hidden = false;
    watchInputTip.textContent = text;
  }
  function parseWatchInput(raw) {
    const s = String(raw || "").trim();
    if (!s) return { error: "请先粘贴 Gemini 对话链接" };
    const m = s.match(/gemini\.google\.com\/app\/([A-Za-z0-9]+)/i) || s.match(/\/app\/([A-Za-z0-9]+)/i) || s.match(/^([A-Za-z0-9]{6,})$/);
    if (!m) return { error: "这看起来不是 Gemini 对话链接，请复制地址栏里 /app/ 后面的完整地址" };
    return { id: m[1].toLowerCase() };
  }
  function saveSettingsLocal(next) {
    settings = next;
    last.settings = JSON.stringify(settings);
    return chrome.storage.local.set({ [KEYS.SETTINGS]: settings }).catch(() => {});
  }
  function saveSettingsPatch(patch) {
    const next = Object.assign({}, getSettings(), patch, { updatedAt: nowString() });
    return saveSettingsLocal(next).then(() => {
      renderHero();
      renderSchedule();
    });
  }
  function applyWatchList(nextWatch) {
    const st = computeState(cfg, stopped);
    const nextSettings = Object.assign({}, getSettings(), { watch: nextWatch.slice(), updatedAt: nowString() });
    settings = nextSettings;
    last.settings = JSON.stringify(settings);
    const updates = { [KEYS.SETTINGS]: settings };
    if (isLiveRun(st) && cfg) {
      cfg = Object.assign({}, cfg, { watch: nextWatch.slice(), updatedAt: nowString() });
      last.config = JSON.stringify(cfg);
      updates[KEYS.CONFIG] = cfg;
    }
    chrome.storage.local.set(updates).catch(() => {});
    renderWatch();
    renderHero();
  }
  function addWatch(id) {
    const list = getSettings().watch.slice();
    if (list.includes(id)) {
      toast("这个对话已经在监控列表里了");
      return false;
    }
    list.push(id);
    applyWatchList(list);
    toast("已加入监控列表");
    return true;
  }
  function removeWatch(id) {
    const list = getSettings().watch.slice();
    const idx = list.indexOf(id);
    if (idx < 0) return;
    if (isLiveRun(computeState(cfg, stopped)) && list.length <= 1) {
      toast("监控进行中，至少保留一个对话；不想监控了可以点「停止监控」", "error");
      return;
    }
    list.splice(idx, 1);
    applyWatchList(list);
    toast("已从监控列表移除");
  }
  function submitWatchInput() {
    const parsed = parseWatchInput(watchInput.value);
    if (parsed.error) {
      setWatchTip(parsed.error);
      watchInput.focus();
      return;
    }
    if (addWatch(parsed.id)) {
      watchInput.value = "";
      setWatchTip("");
    } else {
      setWatchTip("这个对话已经在监控列表里了");
    }
  }

  // ---------- 操作：时间设置 ----------
  function setMode(mode) {
    if (isLiveRun(computeState(cfg, stopped))) return;
    const s = getSettings();
    if (mode === "scheduled") {
      let start = Number(s.scheduledStart) || 0;
      if (!start || start <= Date.now() + 5000) start = nextFiveMinutes(Date.now() + 60000);
      saveSettingsPatch({ scheduleMode: "scheduled", scheduledStart: start }).then(() => {
        startAtInput.value = toLocalInputValue(start);
      });
    } else {
      saveSettingsPatch({ scheduleMode: "now" });
    }
  }
  function chooseDuration(val) {
    if (isLiveRun(computeState(cfg, stopped))) return;
    if (val === "custom") {
      customActive = true;
      const dur = clampDur(getSettings().durationMinutes || 180);
      customMin.value = String(dur);
      renderSchedule();
      customMin.focus();
      customMin.select();
      return;
    }
    const n = clampDur(Number(val));
    customActive = false;
    customMin.value = String(n);
    saveSettingsPatch({ durationMinutes: n });
  }
  function onCustomInput() {
    if (isLiveRun(computeState(cfg, stopped))) return;
    const raw = customMin.value.trim();
    if (!raw) return;
    let n = Number(raw);
    if (!isFinite(n)) return;
    if (n < 1) n = 1;
    if (n > 1440) n = 1440;
    const next = Object.assign({}, getSettings(), { durationMinutes: n, updatedAt: nowString() });
    settings = next;
    renderTimePreview();
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => {
      last.settings = JSON.stringify(settings);
      chrome.storage.local.set({ [KEYS.SETTINGS]: settings }).catch(() => {});
    }, 300);
  }
  function onCustomBlur() {
    if (isLiveRun(computeState(cfg, stopped))) return;
    let n = clampDur(Number(customMin.value));
    customMin.value = String(n);
    if (getSettings().durationMinutes !== n) {
      saveSettingsPatch({ durationMinutes: n });
    }
  }

  // ---------- 操作：开始 / 停止 ----------
  async function startRun() {
    const s = getSettings();
    const watch = Array.isArray(s.watch) ? s.watch.slice() : [];
    if (!watch.length) {
      toast("请先添加至少一个要监控的对话", "error");
      setWatchTip("先粘贴 Gemini 对话链接，把要监控的对话加进来");
      watchPanel.scrollIntoView({ behavior: "smooth", block: "center" });
      watchInput.focus();
      return;
    }
    const dur = clampDur(s.durationMinutes || 180);
    let startAt = Date.now();
    if (s.scheduleMode === "scheduled") {
      startAt = Number(s.scheduledStart) || 0;
      if (!startAt || startAt <= Date.now() + 1000) {
        toast("开始时间需要晚于现在，请重新选一个时间", "error");
        timePanel.scrollIntoView({ behavior: "smooth", block: "center" });
        startAtInput.focus();
        return;
      }
    }
    const until = startAt + dur * 60000;
    const newCfg = {
      enabled: true,
      runId: "run-" + Date.now(),
      startAt,
      until,
      watch,
      quotaStop: true,
      updatedAt: nowString()
    };
    const newSettings = Object.assign({}, s, { watch, durationMinutes: dur, updatedAt: nowString() });
    cfg = newCfg;
    settings = newSettings;
    stopped = "";
    last.config = JSON.stringify(newCfg);
    last.settings = JSON.stringify(newSettings);
    last.stop = "";
    actionBtn.disabled = true;
    try {
      await chrome.storage.local.set({
        [KEYS.CONFIG]: newCfg,
        [KEYS.SETTINGS]: newSettings,
        [KEYS.STOP]: ""
      });
    } catch (e) {
      toast("保存失败，请重试", "error");
      actionBtn.disabled = false;
      return;
    }
    renderHero();
    renderWatch();
    renderSchedule();
    if (startAt > Date.now() + 1000) {
      toast(`已排好时间，${fmtWhen(startAt)} 自动开始`);
    } else {
      toast("已开始监控");
    }
  }
  async function stopRun() {
    if (!cfg) return;
    const next = Object.assign({}, cfg, { enabled: false, updatedAt: nowString() });
    cfg = next;
    last.config = JSON.stringify(next);
    actionBtn.disabled = true;
    try {
      await chrome.storage.local.set({ [KEYS.CONFIG]: next });
    } catch (e) {
      toast("停止失败，请重试", "error");
      actionBtn.disabled = false;
      return;
    }
    renderHero();
    renderWatch();
    renderSchedule();
    toast("已停止监控");
  }

  // ---------- 事件绑定 ----------
  function bindEvents() {
    actionBtn.addEventListener("click", () => {
      if (actionBtn.dataset.action === "stop") stopRun();
      else startRun();
    });
    addBtn.addEventListener("click", submitWatchInput);
    watchInput.addEventListener("keydown", e => {
      if (e.key === "Enter") { e.preventDefault(); submitWatchInput(); }
    });
    watchInput.addEventListener("input", () => setWatchTip(""));
    watchList.addEventListener("click", e => {
      const btn = e.target.closest("[data-remove]");
      if (btn) removeWatch(btn.dataset.remove);
    });
    openSuggestList.addEventListener("click", e => {
      const btn = e.target.closest("[data-add-conv]");
      if (btn) addWatch(btn.dataset.addConv);
    });
    modeSeg.addEventListener("click", e => {
      const btn = e.target.closest("[data-mode]");
      if (btn && !btn.disabled) setMode(btn.dataset.mode);
    });
    durationChips.addEventListener("click", e => {
      const chip = e.target.closest("[data-min]");
      if (chip && !chip.disabled) chooseDuration(chip.dataset.min);
    });
    startAtInput.addEventListener("change", () => {
      if (isLiveRun(computeState(cfg, stopped))) return;
      const t = fromLocalInputValue(startAtInput.value);
      if (!isFinite(t)) return;
      saveSettingsPatch({ scheduleMode: "scheduled", scheduledStart: t });
    });
    customMin.addEventListener("input", onCustomInput);
    customMin.addEventListener("blur", onCustomBlur);
    clearLogsBtn.addEventListener("click", async () => {
      await sendBg({ type: "gaaClearLogs" });
      logs = [];
      last.logs = "[]";
      renderLogs();
      renderHero();
      toast("已清空记录");
    });
    try {
      chrome.storage.onChanged.addListener((changes, area) => {
        if (area !== "local") return;
        if (changes[KEYS.CONFIG] || changes[KEYS.SETTINGS] || changes[KEYS.STOP] || changes[KEYS.LOGS] || changes[KEYS.TABS]) {
          pullStorage(false);
        }
      });
    } catch (e) {}
    document.addEventListener("visibilitychange", () => {
      if (!document.hidden) { refreshOpenTabs(false); pullStorage(false); }
    });
  }

  async function init() {
    bindEvents();
    await sendBg({ type: "gaaEnsureInjected" });
    await refreshOpenTabs(true);
    await pullStorage(true);
    setInterval(renderHero, 1000);
    setInterval(() => {
      refreshOpenTabs(false);
      pullStorage(false);
    }, 1500);
  }

  init();
})();