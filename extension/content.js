// Gemini 自动允许 · 页面内容脚本（v3.2）
// 只在监听的对话里，遇到确认框的允许/确认选项时自动点击最后一个；额度达到上限立即向后台报告并停手。

(() => {
  "use strict";
  const GAA_VER = "3.2";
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

  // 按钮文案统一去掉空白、标点和撇号并转小写，再与以下集合比较；避免 "Allow for this chat" 这类多词文案匹配不到
  function normalizeLabel(s) {
    return String(s || "")
      .replace(/[\u2018\u2019\u02bc'`]/g, "")
      .replace(/[\u201c\u201d]/g, "")
      .replace(/[\s\u200b-\u200d\ufeff,，、;；:：。.!！?？]+/g, "")
      .toLowerCase();
  }
  function normSet(arr) { return new Set(arr.map(normalizeLabel)); }

  const ALLOW_SET = normSet([
    "允许", "允許", "允许一次", "允許一次", "允许本次", "本次允许", "允许此次", "仅本次允许",
    "始终允许", "永遠允許", "永久允许", "总是允许", "一直允许", "允许访问", "允许使用",
    "允许本次对话", "允许本次聊天", "允许此对话", "允许此聊天", "在此对话中允许", "本次对话中允许",
    "同意", "同意一次", "批准", "授权",
    "Allow", "Allow once", "Always allow", "Allow all", "Allow for this chat",
    "Allow for this conversation", "Allow in this chat", "Allow in this conversation",
    "Allow for this session", "Allow for this action", "Allow this time", "Yes, allow",
    "Approve", "Approve once", "Always approve", "Accept", "Accept once", "Accept all",
    "Grant", "Grant access", "Allow access"
  ]);
  const DENY_SET = normSet([
    "不允许", "不允許", "拒绝", "拒絕", "不允许本次", "暂不允许", "暂不允许访问", "不要", "不用了",
    "取消", "关闭", "否", "不", "禁止",
    "Deny", "Block", "Don't allow", "Do not allow", "Reject", "Cancel", "Decline",
    "Not now", "No", "No thanks", "Never allow", "Dismiss", "Close"
  ]);
  const CONFIRM_SET = normSet([
    "继续", "继续执行", "继续操作", "继续前往", "确认", "确认继续", "确定", "确定继续", "是", "是的",
    "好的", "好", "执行", "执行操作", "运行", "仍然继续", "仍要继续", "同意并继续",
    "Continue", "Proceed", "Confirm", "Yes", "OK", "Okay", "Run", "Execute",
    "Go ahead", "Continue anyway", "Proceed anyway", "Yes, continue", "Yes, proceed", "Confirm and continue"
  ]);

  const CARD_SELECTOR = [
    "remy-confirmation-card-v2", "action-card", "gem-permission-card", "permission-card",
    "[role='dialog']", "[role='alertdialog']", "dialog", "mat-dialog-container", ".mat-mdc-dialog-container",
    "[aria-modal='true']"
  ].join(", ");
  const CLICKABLE_SELECTOR = [
    "button", "[role='button']", "gem-button", "mat-button", "[mat-button]",
    "[mat-flat-button]", "[mat-stroked-button]", "[mat-icon-button]"
  ].join(", ");
  const CONVERSATION_SELECTOR = "response-container, model-response, model-response-content, user-query, message-content, structured-content-container, response-element";
  const QUOTA_IGNORE_SELECTOR = CONVERSATION_SELECTOR + ", rich-textarea, textarea, input, [contenteditable='true'], nav, bard-sidenav, [role='navigation']";
  const QUOTA_REGEX = /已达到上限|额度已达到上限|已达到用量上限|今日.{0,12}(?:额度|用量).{0,8}(?:用完|耗尽|上限)|reached your (?:usage )?limit|limit will reset/i;
  const CONTEXT_REGEX = /Are you sure you want to (?:continue|proceed)|Are you sure\?|Do you want to (?:continue|proceed)|Would you like to (?:continue|proceed)|proceed with this action|Let Gemini\b|Choose to let Gemini|Review permissions|(?:让|允许|允許)\s*Gemini|选择让\s*Gemini|查看权限|敏感的操作|相关风险|审核你认为|您确定要继续|你确定要继续|确定要继续执行|确定要执行|是否确定|是否继续|确认要继续|确定继续/i;
  const CONFIRM_GUARD_REGEX = /Are you sure|Do you want to (?:continue|proceed)|Would you like to (?:continue|proceed)|proceed with this action|(?:continue|proceed)\?|您确定要继续|你确定要继续|确定要继续|确定要执行|是否确定|是否继续|确认要继续|确定继续|您确定|你确定/i;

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
  const cardMemory = new WeakMap();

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
  function cleanText(s) {
    return String(s || "").replace(/\s+/g, " ").trim();
  }
  function labelsOf(el) {
    const out = [];
    const add = s => {
      const text = cleanText(s);
      if (!text) return;
      const norm = normalizeLabel(text);
      if (!norm || out.some(x => x.norm === norm)) return;
      out.push({ text, norm });
    };
    try {
      const inner = cleanText(el.innerText || "");
      if (inner) add(inner);
      else add(el.textContent || "");
    } catch (e) {}
    try { add(el.getAttribute("aria-label")); } catch (e) {}
    return out;
  }
  function isDenyLabel(n) {
    if (DENY_SET.has(n)) return true;
    if (/^不(?:允许|允許|同意|批准|授权|授權|访问|继续|执行|接受)(?:本次|此次|访问|使用|此对话|此聊天|本次对话|本次聊天)?$/.test(n)) return true;
    if (/^(?:no|nope|cancel|deny|block|reject|decline|dismiss|skip|close|notnow|nothanks|neverallow|dontallow|donotallow|dontapprove|donotapprove)(?:forthis(?:chat|conversation|session))?$/.test(n)) return true;
    return false;
  }
  function isAllowLabel(n) {
    if (ALLOW_SET.has(n)) return true;
    // 中文：允许、允许一次、始终允许、仅本次允许、允许本次对话、在此对话中允许……
    if (/^(?:好的?|是的?)?(?:仅|只)?(?:始终|永久|总是|一直|本次|此次|当前|本|此)?(?:允许|允許|同意|批准|授权|授權)(?:一次|本次|此次|本次对话|本次聊天|本次会话|此对话|此聊天|此会话|对话|聊天|会话|访问|使用)?$/.test(n)) return true;
    if (/^(?:在|于)?(?:本次|本|此|当前)?(?:对话|聊天|会话)中?(?:始终|一直)?(?:允许|允許|同意|批准)$/.test(n)) return true;
    // 英文：允许类按钮的各种常见组合（空白、标点、大小写已在 normalizeLabel 中处理）
    if (/^(?:yes|ok|okay)?(?:allow|approve|accept|grant)(?:once|all|always|forthis(?:chat|conversation|session|action)|inthis(?:chat|conversation|session)|this(?:chat|conversation|session|time|action)|access|permission|permissions|use)?$/.test(n)) return true;
    if (/^(?:always|yes|ok|okay)(?:allow|approve|accept)$/.test(n)) return true;
    return false;
  }
  function isConfirmLabel(n) {
    if (CONFIRM_SET.has(n)) return true;
    if (/^(?:继续|继续执行|继续操作|继续前往|确认|确认继续|确定|确定继续|执行|执行操作|运行|仍然继续|仍要继续|同意并继续|是的?|好的?)$/.test(n)) return true;
    if (/^(?:continue|proceed|confirm|yes|ok|okay|run|execute|goahead|continueanyway|proceedanyway|yescontinue|yesproceed|confirmandcontinue)$/.test(n)) return true;
    return false;
  }
  function classifyElement(el) {
    const labels = labelsOf(el);
    if (!labels.length) return "";
    if (labels.some(x => isDenyLabel(x.norm))) return "deny";
    if (labels.some(x => isAllowLabel(x.norm))) return "allow";
    if (labels.some(x => isConfirmLabel(x.norm))) return "confirm";
    return "";
  }
  function displayLabel(el) {
    const labels = labelsOf(el);
    if (!labels.length) return "允许";
    const hit = labels.find(x => isAllowLabel(x.norm) || isConfirmLabel(x.norm)) || labels[0];
    const s = hit.text.replace(/[「」"'`]/g, "");
    return s.length > 48 ? s.slice(0, 48) + "…" : s;
  }
  function isDisabled(el) {
    if (!el || !el.isConnected) return true;
    try {
      if (el.disabled === true) return true;
      if (el.matches && el.matches('[disabled], [aria-disabled="true"]')) return true;
      const inner = el.querySelector && el.querySelector('button, [role="button"]');
      if (inner && (inner.disabled === true || inner.matches('[disabled], [aria-disabled="true"]'))) return true;
      if (el.closest && el.closest('[disabled], [aria-disabled="true"], [aria-hidden="true"]')) return true;
    } catch (e) { return true; }
    return false;
  }
  function isRenderable(el) {
    if (!el || !el.isConnected) return false;
    try {
      const cs = getComputedStyle(el);
      if (cs.display === "none" || cs.visibility === "hidden" || parseFloat(cs.opacity) === 0) return false;
      if (typeof el.checkVisibility === "function" && !el.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })) return false;
      const r = el.getBoundingClientRect();
      return r.width > 2 && r.height > 2;
    } catch (e) { return false; }
  }
  function isPointerEnabled(el) {
    try { return getComputedStyle(el).pointerEvents !== "none"; } catch (e) { return false; }
  }
  function isClickable(el) {
    return isRenderable(el) && isPointerEnabled(el) && !isDisabled(el);
  }
  function collectClickables(root) {
    let list = [];
    try { list = Array.from(root.querySelectorAll(CLICKABLE_SELECTOR)); } catch (e) { return []; }
    if (root.nodeType === 1 && root.matches && root.matches(CLICKABLE_SELECTOR)) list.unshift(root);
    // gem-button / mat-button 里如果还有原生 button，保留最内层真正可点的那个，避免同一按钮重复算成两个选项
    return list.filter(el => {
      try { return !el.querySelector(CLICKABLE_SELECTOR); } catch (e) { return true; }
    });
  }
  function hasEnabledNegative(card, allowBtn) {
    for (const d of collectClickables(card)) {
      if (d === allowBtn) continue;
      if (classifyElement(d) !== "deny") continue;
      if (!isClickable(d)) continue;
      return true;
    }
    return false;
  }
  function isDialogLike(el) {
    try {
      return !!(el.matches && el.matches('[role="dialog"], [role="alertdialog"], dialog, mat-dialog-container, .mat-mdc-dialog-container, [aria-modal="true"]'));
    } catch (e) { return false; }
  }
  function cardText(el) {
    try { return el.innerText || el.textContent || ""; } catch (e) { return ""; }
  }
  function isNativeConfirmCard(el) {
    try { return !!(el.matches && el.matches("remy-confirmation-card-v2, action-card")); } catch (e) { return false; }
  }
  function findCardFor(btn, kind) {
    let known = null;
    try { known = btn.closest(CARD_SELECTOR); } catch (e) {}
    if (known) {
      if (!hasEnabledNegative(known, btn)) return null;
      const txt = cardText(known);
      if (kind === "confirm" && !CONFIRM_GUARD_REGEX.test(txt) && !isNativeConfirmCard(known)) return null;
      return { card: known, strict: true };
    }
    // 页面结构如果改版：逐层向上找。即使最近的按钮行已经同时包含「允许」和「不允许」，也继续往上找到带提示语的卡片，不能提前 break
    let el = btn.parentElement;
    let pairAncestor = null;
    for (let i = 0; i < 24 && el && el !== document.body && el !== document.documentElement; i++, el = el.parentElement) {
      if (!hasEnabledNegative(el, btn)) continue;
      if (!pairAncestor) pairAncestor = el;
      const txt = cardText(el);
      const dialog = isDialogLike(el);
      const context = CONTEXT_REGEX.test(txt) || (kind === "confirm" && CONFIRM_GUARD_REGEX.test(txt));
      if (dialog || context) {
        if (kind === "confirm" && !CONFIRM_GUARD_REGEX.test(txt) && !isNativeConfirmCard(el)) continue;
        return { card: el, strict: false };
      }
    }
    // 极端情况下页面没有可读提示语：如果按钮组本身很小（如 3 个按钮）且「不允许 + 允许」成对出现，也按按钮组处理
    if (pairAncestor && kind === "allow") {
      const group = collectClickables(pairAncestor);
      if (group.length >= 2 && group.length <= 8) return { card: pairAncestor, strict: false };
    }
    return null;
  }
  function eligiblePositiveInCard(card) {
    const txt = cardText(card);
    const confirmOk = CONFIRM_GUARD_REGEX.test(txt) || isNativeConfirmCard(card);
    const positives = [];
    for (const b of collectClickables(card)) {
      const kind = classifyElement(b);
      if (kind !== "allow" && !(kind === "confirm" && confirmOk)) continue;
      // 忽略响应式布局里隐藏的重复按钮；但保留可见但暂时禁用的最后一个选项，避免退而点击更弱的选项
      if (!isRenderable(b)) continue;
      positives.push({ btn: b, kind });
    }
    return positives;
  }
  function findTarget() {
    const all = collectClickables(document);
    let targetCard = null;
    for (const btn of all) {
      const kind = classifyElement(btn);
      if (kind !== "allow" && kind !== "confirm") continue;
      if (!isClickable(btn)) continue;
      const info = findCardFor(btn, kind);
      if (!info) continue;
      // 按文档顺序扫描，靠后的通常是页面里最新出现的确认卡片
      targetCard = info.card;
    }
    if (!targetCard) return null;
    const positives = eligiblePositiveInCard(targetCard);
    if (!positives.length) return null;
    // 同一张卡片里可能有「Allow once」「Allow for this chat」等多个允许选项：固定选择最后一个
    const last = positives[positives.length - 1];
    return { card: targetCard, btn: last.btn, label: displayLabel(last.btn) };
  }

  // ---------- 自动点击 ----------
  function tryClick() {
    if (!isAlive() || !active || !cfg) return;
    const now = Date.now();
    if (now - lastClickTs < 1300) return;
    const target = findTarget();
    if (!target) return;
    const { card, btn, label } = target;
    if (!isClickable(btn)) return;
    const rec = cardMemory.get(card);
    if (rec) {
      // 同一张确认卡片只坚持点同一个选项；即使目标按钮短暂消失，也不退而点击更弱的选项
      if (rec.label !== label) return;
      if (now - rec.ts < 4500) return;
      if (rec.attempts >= 5) {
        if (!rec.warned) {
          rec.warned = true;
          sendLog("warn", "已多次点击「" + label + "」，但确认框仍未消失，请看一眼页面");
        }
        return;
      }
    }
    const firstLog = !rec || !rec.logged;
    cardMemory.set(card, {
      ts: now,
      label,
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
    if (firstLog) sendLog("click", "已自动点击「" + label + "」");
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