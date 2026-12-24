// Gemini 自动允许 · 页面内容脚本（v3.1）
// 只在监听的对话里，遇到「确认框」的允许按钮时自动点击；额度达到上限立即向后台报告并停手。

(() => {
  "use strict";
  const GAA_VER = "3.1";
  if (window.top !== window) return;
  function contextAlive() {
    try { chrome.runtime.getManifest(); return !!(chrome.runtime && chrome.runtime.id); } catch (e) { return false; }
  }
  // 扩展重新加载后，旧页面里残留的脚本会失效；同一版本有效实例才跳过，否则新脚本接管
  if (window.__gaaLoaded === GAA_VER && window.__gaaInstance && window.__gaaInstance.alive && window.__gaaInstance.alive()) return;
  window.__gaaLoaded = GAA_VER;
  window.__gaaInstance = { alive: () => contextAlive() && window.__gaaLoaded === GAA_VER };

  const CONFIG_KEY = "gaaConfig";
  const STOP_KEY = "gaaStoppedRunId";

  const ALLOW_SET = new Set([
    "允许", "允許", "允许一次", "允許一次", "允许本次", "本次允许", "允许此次", "仅本次允许",
    "始终允许", "永遠允許", "Allow", "Allow once", "Always allow", "Allow all", "Allow for this chat",
    "Allow this time", "Yes, allow", "Approve", "Approve once", "Accept"
  ]);
  const DENY_SET = new Set([
    "不允许", "不允許", "拒绝", "拒絕", "不允许本次", "Deny", "Block", "Don't allow", "Do not allow", "Reject"
  ]);
  const CARD_SELECTOR = "remy-confirmation-card-v2, action-card";
  const CONVERSATION_SELECTOR = "response-container, model-response, model-response-content, user-query, message-content, structured-content-container, response-element";
  const QUOTA_IGNORE_SELECTOR = CONVERSATION_SELECTOR + ", rich-textarea, textarea, input, [contenteditable='true'], nav, bard-sidenav, [role='navigation']";
  const QUOTA_REGEX = /已达到上限|额度已达到上限|已达到用量上限|今日.{0,12}(?:额度|用量).{0,8}(?:用完|耗尽|上限)|reached your (?:usage )?limit|limit will reset/i;
  const CONTEXT_REGEX = /敏感的操作|相关风险|审核你认为|您确定要继续|确定要继续执行|flagged as potentially unsafe|potentially unsafe|Are you sure you want to continue|review what you think/i;

  let cfg = null;
  let stoppedRunId = "";
  let stateName = "加载中";
  let active = false;
  let observer = null;
  let tickTimer = null;
  let debounceTimer = null;
  let lastQuotaCheck = 0;
  let lastClickTs = 0;
  let lastDirectTick = 0;
  let lastHeartbeat = 0;
  const clickMemory = new WeakMap();
  const loggedMisses = new WeakSet();

  function getConvId() {
    const m = location.pathname.match(/\/app\/([A-Za-z0-9]+)/i);
    return m ? m[1].toLowerCase() : "";
  }
  let convId = getConvId();

  function isAlive() {
    return window.__gaaLoaded === GAA_VER && contextAlive();
  }

  function normId(w) {
    if (!w) return "";
    const s = String(w).trim();
    const m = s.match(/\/app\/([A-Za-z0-9]+)/i);
    if (m) return m[1].toLowerCase();
    if (/^[A-Za-z0-9]+$/.test(s)) return s.toLowerCase();
    return "";
  }
  function isWatched(c) {
    if (!convId || !c || !Array.isArray(c.watch)) return false;
    return c.watch.map(normId).includes(convId);
  }

  function computeState(c) {
    if (!c) return "loading";
    if (!isWatched(c)) return "not-watched";
    if (c.enabled !== true) return "disabled";
    const now = Date.now();
    if (c.quotaStop !== false && c.runId && stoppedRunId && stoppedRunId === c.runId) return "quota-stopped";
    if (c.startAt && now < c.startAt) return "waiting";
    if (!c.until || now >= c.until) return "expired";
    return "active";
  }

  function sendBg(payload) {
    try {
      chrome.runtime.sendMessage(payload, () => { void chrome.runtime.lastError; });
    } catch (e) {}
  }
  function sendLog(type, msg) {
    sendBg({ type: "gaaLog", log: { type, msg, conv: convId, title: document.title } });
  }
  function sendHeartbeat(force) {
    const now = Date.now();
    const watched = !!(cfg && isWatched(cfg));
    const gap = watched ? 5000 : 30000;
    if (!force && now - lastHeartbeat < gap) return;
    lastHeartbeat = now;
    sendBg({
      type: "gaaHeartbeat",
      conv: convId,
      watched,
      active: stateName === "active",
      state: stateName,
      title: document.title,
      ts: now
    });
  }

  // ---------- 元素判断 ----------
  function normalizeText(s) {
    return String(s || "")
      .replace(/[\s\u200b-\u200d\ufeff]+/g, "")
      .replace(/[。.!！?？:：]+$/g, "")
      .trim();
  }
  function labelOf(el) {
    let t = "";
    try { t = el.innerText || ""; } catch (e) {}
    if (!t) { try { t = el.textContent || ""; } catch (e) {} }
    const n = normalizeText(t);
    if (n) return n;
    try { return normalizeText(el.getAttribute("aria-label")); } catch (e) { return ""; }
  }
  function isDisabled(el) {
    if (!el || !el.isConnected) return true;
    try {
      if (el.disabled === true) return true;
      if (el.hasAttribute && el.hasAttribute("disabled")) return true;
      if (el.getAttribute && el.getAttribute("aria-disabled") === "true") return true;
      const inner = el.querySelector && el.querySelector("button");
      if (inner && (inner.disabled === true || inner.getAttribute("aria-disabled") === "true")) return true;
      if (el.closest && el.closest('button[disabled], button[aria-disabled="true"], gem-button[aria-disabled="true"], [role="button"][aria-disabled="true"]')) return true;
    } catch (e) { return true; }
    return false;
  }
  function isRenderable(el) {
    if (!el || !el.isConnected) return false;
    try {
      const cs = getComputedStyle(el);
      if (cs.display === "none" || cs.visibility === "hidden" || parseFloat(cs.opacity) === 0) return false;
      const r = el.getBoundingClientRect();
      return r.width > 2 && r.height > 2;
    } catch (e) { return false; }
  }
  function hasEnabledDeny(card, allowBtn) {
    let list;
    try { list = card.querySelectorAll('button,[role="button"]'); } catch (e) { return false; }
    for (const d of list) {
      if (d === allowBtn) continue;
      if (!DENY_SET.has(labelOf(d))) continue;
      if (isDisabled(d) || !isRenderable(d)) continue;
      return true;
    }
    return false;
  }
  function findCardFor(btn) {
    let nativeCard = null;
    try { nativeCard = btn.closest(CARD_SELECTOR); } catch (e) {}
    if (nativeCard) {
      return hasEnabledDeny(nativeCard, btn) ? { card: nativeCard, strict: true } : null;
    }
    // 页面结构如果改版：向上找同时包含「允许」「不允许」两个可用按钮的最近容器
    let el = btn.parentElement;
    for (let i = 0; i < 16 && el && el !== document.body; i++, el = el.parentElement) {
      if (hasEnabledDeny(el, btn)) {
        let txt = "";
        try { txt = el.innerText || ""; } catch (e) {}
        if (CONTEXT_REGEX.test(txt) || (el.querySelector && el.querySelector('gem-button, mat-dialog-container, [role="dialog"]'))) {
          return { card: el, strict: false };
        }
        break;
      }
    }
    return null;
  }
  function findAllowCandidates() {
    let buttons;
    try { buttons = Array.from(document.querySelectorAll('button,[role="button"]')); } catch (e) { return []; }
    const strictList = [];
    const looseList = [];
    for (const btn of buttons) {
      if (!ALLOW_SET.has(labelOf(btn))) continue;
      if (isDisabled(btn) || !isRenderable(btn)) continue;
      const info = findCardFor(btn);
      if (!info) continue;
      (info.strict ? strictList : looseList).push({ btn, card: info.card });
    }
    // 明确的确认卡片优先；同一类里按文档顺序（靠后的通常是刚出现的）
    return strictList.length ? strictList : looseList;
  }

  // ---------- 自动点击 ----------
  function tryClick() {
    if (!isAlive() || !active || !cfg) return;
    const now = Date.now();
    if (now - lastClickTs < 1300) return;
    const list = findAllowCandidates();
    if (!list.length) return;
    for (let i = list.length - 1; i >= 0; i--) {
      const btn = list[i].btn;
      const rec = clickMemory.get(btn);
      if (rec && now - rec.ts < 4500) continue;
      if (rec && rec.attempts >= 5) {
        if (!rec.warned) {
          rec.warned = true;
          sendLog("warn", "已尝试点击「允许」，但确认框仍未消失，请看一眼页面");
        }
        continue;
      }
      const firstLog = !rec || !rec.logged;
      clickMemory.set(btn, {
        ts: now,
        attempts: rec ? rec.attempts + 1 : 1,
        logged: true,
        warned: rec ? !!rec.warned : false
      });
      lastClickTs = now;
      let clicked = false;
      try { btn.click(); clicked = true; } catch (e) {}
      if (!clicked) {
        try { btn.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, view: window })); } catch (e) {}
      }
      if (firstLog) sendLog("click", "已自动点击「允许」");
      return;
    }
  }

  // ---------- 额度上限判断（只认页面上当前显示的额度提示，忽略聊天记录、侧栏和输入框里的文字） ----------
  function quotaVisible() {
    const body = document.body ? document.body.innerText : "";
    if (!body || !QUOTA_REGEX.test(body)) return false;
    let els;
    try { els = document.querySelectorAll("span,div,p,a,button"); } catch (e) { return false; }
    for (const el of els) {
      if (el.children.length > 15) continue;
      let tx = "";
      try { tx = (el.innerText || "").trim(); } catch (e) {}
      if (!tx || tx.length > 800) continue;
      if (!QUOTA_REGEX.test(tx)) continue;
      try { if (el.closest(QUOTA_IGNORE_SELECTOR)) continue; } catch (e) {}
      try {
        if (el.querySelector("response-container, model-response, user-query, message-content, response-element")) continue;
      } catch (e) {}
      if (isRenderable(el)) return true;
    }
    return false;
  }
  function checkQuota() {
    if (!isAlive() || !active || !cfg || cfg.quotaStop === false) return;
    let hit = false;
    try { hit = quotaVisible(); } catch (e) {}
    if (!hit) return;
    const runId = cfg.runId || "";
    stoppedRunId = runId;
    evaluate();
    sendBg({ type: "gaaQuota", runId, conv: convId, title: document.title });
  }

  function tick() {
    if (!isAlive()) return;
    if (!active || !cfg) return;
    const now = Date.now();
    if (cfg.startAt && now < cfg.startAt) { evaluate(); return; }
    if (cfg.until && now >= cfg.until) { evaluate(); return; }
    if (now - lastQuotaCheck >= 2000) {
      lastQuotaCheck = now;
      checkQuota();
      if (!active) return;
    }
    tryClick();
  }

  function scheduleTick() {
    if (!active || debounceTimer) return;
    debounceTimer = setTimeout(() => {
      debounceTimer = null;
      if (active) tick();
    }, 100);
  }
  function attachObserver() {
    if (observer) return;
    try {
      observer = new MutationObserver(() => {
        if (!active) return;
        // 直接同步检查：后台标签页的定时器可能被浏览器节流，DOM 观察回调不会
        const now = Date.now();
        if (now - lastDirectTick >= 200) {
          lastDirectTick = now;
          tick();
          return;
        }
        scheduleTick();
      });
      observer.observe(document.documentElement, {
        childList: true,
        subtree: true,
        characterData: true,
        attributes: true,
        attributeFilter: ["disabled", "aria-disabled", "class", "style", "hidden", "aria-hidden"]
      });
    } catch (e) {}
  }
  function detachObserver() {
    if (observer) {
      try { observer.disconnect(); } catch (e) {}
      observer = null;
    }
    if (debounceTimer) {
      clearTimeout(debounceTimer);
      debounceTimer = null;
    }
  }

  function evaluate() {
    if (!isAlive()) return;
    const newState = computeState(cfg);
    if (newState === stateName) return;
    stateName = newState;
    if (newState === "active") {
      active = true;
      lastQuotaCheck = 0;
      lastClickTs = 0;
      attachObserver();
      tick();
    } else {
      active = false;
      detachObserver();
    }
    sendHeartbeat(true);
  }

  // ---------- 配置读取与页面切换 ----------
  function loadState(cb) {
    try {
      chrome.storage.local.get([CONFIG_KEY, STOP_KEY], r => {
        if (chrome.runtime.lastError) return;
        cfg = r[CONFIG_KEY] || null;
        stoppedRunId = r[STOP_KEY] || "";
        if (cb) cb();
      });
    } catch (e) {}
  }

  try {
    chrome.storage.onChanged.addListener((changes, area) => {
      if (area !== "local" || !isAlive()) return;
      if (changes[CONFIG_KEY]) cfg = changes[CONFIG_KEY].newValue || null;
      if (changes[STOP_KEY]) stoppedRunId = changes[STOP_KEY].newValue || "";
      if (changes[CONFIG_KEY] || changes[STOP_KEY]) {
        evaluate();
        sendHeartbeat(true);
        if (active) tick();
      }
    });
  } catch (e) {}

  try {
    chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
      if (msg && msg.type === "gaaWake" && isAlive()) {
        evaluate();
        sendHeartbeat(true);
        if (active) tick();
      }
      try { sendResponse({ ok: true }); } catch (e) {}
      return false;
    });
  } catch (e) {}

  loadState(() => {
    if (!isAlive()) return;
    evaluate();
    sendHeartbeat(true);
  });

  if (tickTimer) clearInterval(tickTimer);
  tickTimer = setInterval(() => {
    if (!isAlive()) {
      clearInterval(tickTimer);
      detachObserver();
      return;
    }
    const nid = getConvId();
    if (nid !== convId) {
      // Gemini 是单页应用，切换对话时地址会变但页面不刷新：这里跟着切换监控对象
      convId = nid;
      active = false;
      detachObserver();
      stateName = "加载中";
      lastHeartbeat = 0;
      lastClickTs = 0;
      lastQuotaCheck = 0;
      evaluate();
      sendHeartbeat(true);
      if (active) tick();
      return;
    }
    evaluate();
    if (active) tick();
    sendHeartbeat(false);
  }, 1000);
})();