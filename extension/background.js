// Gemini 自动允许 · 后台中枢（v3.2）
// 负责：初始化与迁移、定时闹钟、日志与心跳集中写入、图标状态、控制台打开。

const CONFIG_KEY = "gaaConfig";
const SETTINGS_KEY = "gaaSettings";
const STOP_KEY = "gaaStoppedRunId";
const LOG_KEY = "gaaLogs";
const TABS_KEY = "gaaTabs";
const DASHBOARD_PAGE = "status.html";
const MAX_LOGS = 200;
const TAB_STALE_MS = 12 * 3600 * 1000;

let queue = Promise.resolve();
function enqueue(fn) {
  queue = queue.then(fn).catch(err => console.error("[Gemini 自动允许]", err));
  return queue;
}

function normId(w) {
  if (!w) return "";
  const s = String(w).trim();
  const m = s.match(/\/app\/([A-Za-z0-9]+)/i);
  if (m) return m[1].toLowerCase();
  if (/^[A-Za-z0-9]+$/.test(s)) return s.toLowerCase();
  return "";
}
function convFromUrl(u) {
  const m = String(u || "").match(/\/app\/([A-Za-z0-9]+)/i);
  return m ? m[1].toLowerCase() : "";
}
function cleanTitle(t) {
  return String(t || "").replace(/\s*-\s*Google Gemini\s*$/i, "").trim();
}
function nowString() {
  const d = new Date();
  const p = n => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
}
function normalizeConfig(raw) {
  const c = raw && typeof raw === "object" ? raw : {};
  return {
    enabled: c.enabled === true,
    runId: typeof c.runId === "string" ? c.runId : "",
    startAt: Number(c.startAt) || 0,
    until: Number(c.until) || 0,
    watch: Array.isArray(c.watch) ? Array.from(new Set(c.watch.map(normId).filter(Boolean))) : [],
    quotaStop: c.quotaStop !== false,
    updatedAt: typeof c.updatedAt === "string" ? c.updatedAt : ""
  };
}

async function getStored() {
  return chrome.storage.local.get([CONFIG_KEY, SETTINGS_KEY, STOP_KEY]);
}

async function ensureInitialState() {
  const st = await chrome.storage.local.get([CONFIG_KEY, SETTINGS_KEY]);
  let cfg = st[CONFIG_KEY] ? normalizeConfig(st[CONFIG_KEY]) : null;
  if (!cfg) {
    try {
      const r = await fetch(chrome.runtime.getURL("config.json"));
      cfg = normalizeConfig(await r.json());
    } catch (e) {
      cfg = normalizeConfig({});
    }
    await chrome.storage.local.set({ [CONFIG_KEY]: cfg });
  }
  if (!st[SETTINGS_KEY]) {
    const duration = cfg.until && cfg.startAt && cfg.until > cfg.startAt
      ? Math.max(1, Math.round((cfg.until - cfg.startAt) / 60000))
      : 180;
    const settings = {
      watch: cfg.watch.slice(),
      scheduleMode: "now",
      scheduledStart: 0,
      durationMinutes: duration,
      updatedAt: nowString()
    };
    await chrome.storage.local.set({ [SETTINGS_KEY]: settings });
  }
  await syncAlarms(cfg);
  await updateBadge();
  return cfg;
}

async function syncAlarms(cfg) {
  try {
    const all = await chrome.alarms.getAll();
    for (const a of all) {
      if (a.name === "gaa-start" || a.name === "gaa-end") await chrome.alarms.clear(a.name);
    }
    if (!cfg || cfg.enabled !== true) return;
    const now = Date.now();
    if (cfg.startAt && cfg.startAt > now + 1000) {
      chrome.alarms.create("gaa-start", { when: cfg.startAt });
    }
    if (cfg.until && cfg.until > now + 1000) {
      chrome.alarms.create("gaa-end", { when: cfg.until });
    }
  } catch (e) {}
}

async function updateBadge() {
  try {
    const st = await getStored();
    const cfg = st[CONFIG_KEY] ? normalizeConfig(st[CONFIG_KEY]) : null;
    const stopped = st[STOP_KEY] || "";
    let text = "";
    let color = "#7c8b82";
    let title = "Gemini 自动允许";
    if (cfg && cfg.enabled === true) {
      const now = Date.now();
      if (cfg.quotaStop !== false && cfg.runId && stopped === cfg.runId) {
        text = "停";
        color = "#e05252";
        title = "额度达到上限，已自动停止";
      } else if (cfg.startAt && now < cfg.startAt) {
        text = "等";
        color = "#e29a3d";
        title = "等待开始监控";
      } else if (!cfg.until || now >= cfg.until) {
        text = "";
        color = "#7c8b82";
        title = "本轮监控已结束";
      } else {
        text = "开";
        color = "#169c6b";
        title = "正在监控，遇到确认会自动点最后一个允许选项";
      }
    }
    await chrome.action.setBadgeBackgroundColor({ color });
    await chrome.action.setBadgeText({ text });
    await chrome.action.setTitle({ title });
  } catch (e) {}
}

async function broadcastWake() {
  try {
    const tabs = await chrome.tabs.query({ url: "https://gemini.google.com/*" });
    for (const t of tabs) {
      if (t.discarded) continue;
      try {
        chrome.tabs.sendMessage(t.id, { type: "gaaWake" }, () => { void chrome.runtime.lastError; });
      } catch (e) {}
    }
  } catch (e) {}
}

async function injectIntoOpenTabs(reason) {
  const result = { ts: Date.now(), reason, tabs: [] };
  try {
    const tabs = await chrome.tabs.query({ url: "https://gemini.google.com/*" });
    for (const t of tabs) {
      const item = {
        id: t.id,
        title: cleanTitle(t.title).slice(0, 80),
        discarded: !!t.discarded,
        status: t.status || ""
      };
      if (t.discarded) {
        item.inject = "休眠跳过";
      } else {
        try {
          await chrome.scripting.executeScript({ target: { tabId: t.id }, files: ["content.js"] });
          item.inject = "已加载";
        } catch (e) {
          item.inject = "失败：" + String((e && e.message) || e).slice(0, 120);
        }
      }
      result.tabs.push(item);
    }
  } catch (e) {
    result.error = String((e && e.message) || e);
  }
  try { await chrome.storage.local.set({ gaaInject: result }); } catch (e) {}
  return result;
}

function appendLog(entry) {
  return enqueue(async () => {
    const r = await chrome.storage.local.get([LOG_KEY]);
    let logs = Array.isArray(r[LOG_KEY]) ? r[LOG_KEY] : [];
    logs.push({
      t: entry.t || Date.now(),
      type: entry.type || "info",
      msg: String(entry.msg || "").slice(0, 300),
      conv: entry.conv || "",
      title: cleanTitle(entry.title || "").slice(0, 100)
    });
    if (logs.length > MAX_LOGS) logs = logs.slice(-MAX_LOGS);
    await chrome.storage.local.set({ [LOG_KEY]: logs });
  });
}

function handleHeartbeat(msg, sender) {
  const tab = sender.tab || {};
  const conv = normId(msg.conv) || convFromUrl(tab.url);
  if (!conv) return;
  const now = Date.now();
  enqueue(async () => {
    const r = await chrome.storage.local.get([TABS_KEY]);
    const m = r[TABS_KEY] && typeof r[TABS_KEY] === "object" ? r[TABS_KEY] : {};
    m[conv] = {
      watched: !!msg.watched,
      active: !!msg.active,
      state: String(msg.state || ""),
      ts: now,
      title: cleanTitle(msg.title || tab.title || ""),
      url: "/app/" + conv
    };
    for (const k of Object.keys(m)) {
      if (!/^[a-z0-9]{6,}$/.test(k) || now - (m[k].ts || 0) > TAB_STALE_MS) delete m[k];
    }
    await chrome.storage.local.set({ [TABS_KEY]: m });
  });
}

function handleQuota(msg, sender) {
  const tab = sender.tab || {};
  const conv = convFromUrl(tab.url) || normId(msg.conv);
  const title = cleanTitle(tab.title || msg.title || "");
  const runId = String(msg.runId || "");
  return enqueue(async () => {
    const r = await chrome.storage.local.get([CONFIG_KEY, STOP_KEY]);
    const cfg = normalizeConfig(r[CONFIG_KEY]);
    const targetRun = runId || cfg.runId;
    if (!targetRun) return;
    const already = r[STOP_KEY] === targetRun;
    const patch = { [STOP_KEY]: targetRun };
    let logs = null;
    if (!already) {
      const lr = await chrome.storage.local.get([LOG_KEY]);
      logs = Array.isArray(lr[LOG_KEY]) ? lr[LOG_KEY] : [];
      logs.push({
        t: Date.now(),
        type: "quota",
        msg: "检测到额度达到上限，已自动停止监控",
        conv,
        title: title || conv
      });
      if (logs.length > MAX_LOGS) logs = logs.slice(-MAX_LOGS);
      patch[LOG_KEY] = logs;
    }
    await chrome.storage.local.set(patch);
  });
}

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (!msg || typeof msg !== "object" || !msg.type) return;
  if (msg.type === "gaaLog") {
    const log = msg.log || {};
    const tab = sender.tab || {};
    appendLog({
      type: log.type || "info",
      msg: log.msg || "",
      conv: convFromUrl(tab.url) || normId(log.conv),
      title: cleanTitle(tab.title || log.title || "")
    });
    return;
  }
  if (msg.type === "gaaHeartbeat") {
    handleHeartbeat(msg, sender);
    return;
  }
  if (msg.type === "gaaQuota") {
    handleQuota(msg, sender);
    return;
  }
  if (msg.type === "gaaEnsureInjected") {
    ensureInitialState()
      .then(() => injectIntoOpenTabs("dashboard"))
      .then(() => sendResponse({ ok: true }))
      .catch(e => sendResponse({ ok: false, error: String(e) }));
    return true;
  }
  if (msg.type === "gaaClearLogs") {
    enqueue(async () => { await chrome.storage.local.set({ [LOG_KEY]: [] }); });
    sendResponse({ ok: true });
    return true;
  }
});

chrome.storage.onChanged.addListener((changes, area) => {
  if (area !== "local") return;
  if (changes[CONFIG_KEY]) {
    const oldCfg = changes[CONFIG_KEY].oldValue ? normalizeConfig(changes[CONFIG_KEY].oldValue) : null;
    const newCfg = changes[CONFIG_KEY].newValue ? normalizeConfig(changes[CONFIG_KEY].newValue) : null;
    enqueue(async () => {
      await syncAlarms(newCfg);
      await updateBadge();
    });
    if (oldCfg && newCfg) {
      if (newCfg.enabled === true && newCfg.runId && newCfg.runId !== oldCfg.runId) {
        appendLog({
          type: "start",
          msg: "已开启监控，本轮监控 " + newCfg.watch.length + " 个对话"
        });
      } else if (oldCfg.enabled === true && newCfg.enabled !== true) {
        appendLog({ type: "stop", msg: "已手动停止监控" });
      }
    }
    broadcastWake();
  }
  if (changes[STOP_KEY]) {
    updateBadge();
    broadcastWake();
  }
});

chrome.alarms.onAlarm.addListener(async (alarm) => {
  if (!alarm || !alarm.name || alarm.name.indexOf("gaa-") !== 0) return;
  const st = await getStored();
  const cfg = normalizeConfig(st[CONFIG_KEY]);
  const stopped = st[STOP_KEY] || "";
  if (alarm.name === "gaa-end" && cfg.enabled && cfg.until && Date.now() >= cfg.until - 2000) {
    if (!(cfg.quotaStop !== false && cfg.runId && stopped === cfg.runId)) {
      appendLog({ type: "stop", msg: "已到设定时间，自动停止监控" });
    }
  }
  await updateBadge();
  await broadcastWake();
});

async function openDashboard() {
  try {
    const url = chrome.runtime.getURL(DASHBOARD_PAGE);
    const tabs = await chrome.tabs.query({});
    const existing = tabs.find(t => t.url && t.url.split("#")[0].split("?")[0] === url.split("#")[0]);
    if (existing && existing.id) {
      await chrome.tabs.update(existing.id, { active: true });
      if (existing.windowId) await chrome.windows.update(existing.windowId, { focused: true });
    } else {
      await chrome.tabs.create({ url });
    }
  } catch (e) {}
}

chrome.action.onClicked.addListener(() => {
  openDashboard();
});

chrome.runtime.onInstalled.addListener(() => {
  ensureInitialState()
    .then(() => injectIntoOpenTabs("onInstalled"))
    .catch(() => {});
});

chrome.runtime.onStartup.addListener(() => {
  ensureInitialState()
    .then(() => injectIntoOpenTabs("onStartup"))
    .catch(() => {});
});