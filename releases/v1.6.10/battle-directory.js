// 战斗回合与阶段目录 v1.6.10 · 跟随面板主题与字体 · @combatpro-script battle-directory @version 1.6.10
// 用于酒馆助手脚本库；读取当前聊天，目录只显示标题。
(()=>{
  "use strict";
// 符号资源：HP a/b(c%) 或 HP [a/b(c%)]（MP、SP 同理），a、b、c 由英文字母、希腊字母、数字与 + - * / ÷ × ^ 组成、且不全是数字时，
// 显示为中性色资源标签（不画比例条）。全是数字的照旧交给面板原来的格式（按资源着色、低值变色、比例条）。
const SymbolicResources = (() => {
  const part = '[A-Za-z0-9.\\u0391-\\u03A9\\u03B1-\\u03C9\\u03D0-\\u03D7\\u03F0-\\u03F5+\\-*×÷^]+';
  // "/" separates a and b, but a or b may hold "/" too: every piece up to "(c%)" is shown as one amount.
  const pattern = new RegExp('\\b(HP|MP|SP)\\s*\\[?\\s*(' + part + '(?:\\s*\\/\\s*' + part + ')+)\\s*([（(]\\s*' + part + '\\s*%\\s*[)）])(?:\\s*\\])?', 'g');
  const icons = { HP: 'heart', MP: 'droplet', SP: 'bolt' };
  const plain = value => /^\d+(?:\.\d+)?$/.test(value);

  // formatNumeric: the panel's own formatter, run on the rest of the text. Symbolic tags are held out of it,
  // so a value such as "900+100/1200(83%)" is never split into a numeric "HP 900" and loose text.
  function format(text, formatNumeric) {
    const tags = [];
    const marked = text.replace(pattern, (match, type, amount, percentText) => {
      const parts = amount.split('/').map(item => item.trim()), percent = percentText.replace(/[（()）%\s]/g, '');
      if (parts.length === 2 && plain(parts[0]) && plain(parts[1]) && plain(percent)) return match;
      tags.push('<span class="tag tag-resource-neutral tag-resource"><i class="fa-solid fa-' + icons[type] + '"></i> '
        + type + ' ' + parts.join('/') + percentText.replace(/\s+/g, '') + '</span>');
      return '\u0000' + (tags.length - 1) + '\u0000';
    });
    return formatNumeric(marked).replace(/\u0000(\d+)\u0000/g, (all, index) => tags[Number(index)]);
  }

  return { format, pattern, part };
})();
// 单位头像：读取状态栏保存的角色头像，显示在站位轴的单位框里（正文战斗面板与行动选择器共用）。
// 来源与优先级和状态栏相同：
// - 主角：状态栏里上传、填写或从预制头像中选的头像，删除过则不显示，否则用酒馆当前用户头像；
// - 关系列表角色：状态栏里上传、填写或从预制头像中选的头像，删除过则不显示，否则用聊天变量 status.externalAvatars 的外链头像。
// 单位先按“校正站位”的绑定、再按名称（MVU 主角名、用户名、关系列表名）对应到角色。
// 只读：状态栏的头像库不存在时不会新建，也不会改写任何记录。读不到时单位框保持原样。
const UnitAvatars = (() => {
  'use strict';
  const HOSTS = ['files.catbox.moe', 'i.ibb.co', 'wsrv.nl'];
  const DATABASE = 'status-avatar-db', STORE = 'avatars', BINDINGS = 'dlc-combat-actor-bindings', CLONE_BINDINGS = 'dlc-combat-clone-bindings';
  const roots = new Set();
  let scopes = [], info = null, loading = null, generation = 0;
  const text = value => typeof value === 'string' || typeof value === 'number' ? String(value).trim() : '';
  const canonical = value => text(value).replace(/^【\s*(?:蓝方|藍方|红方|紅方)\s*】\s*/, '').replace(/^[\[【]\s*([^\[\]【】]+?)\s*[\]】]$/, (_, inner) => inner)
    .replace(/[（(]\s*MC\s*[=＝]\s*\d+(?:\.\d+)?\s*[)）]/ig, '').replace(/[（(]\s*\d+\s*\/\s*\d+\s*[)）]/g, '').trim();
  // Same rule as the status bar (1.9.29): https only, from three image hosts, and never SVG.
  // Links such as https://wsrv.nl/?url=files.catbox.moe/x.webp have no extension in the path and are allowed.
  function allowedUrl(value) {
    const raw = text(value);
    try {
      const url = new URL(raw);
      if (url.protocol !== 'https:' || !HOSTS.includes(url.hostname.toLowerCase())) return '';
      const decoded = decodeURIComponent(raw.toLowerCase());
      return decoded.includes('.svg') || decoded.includes('image/svg+xml') ? '' : raw;
    } catch (_) { return ''; }
  }
  function api(name) {
    for (const scope of scopes) {
      try { if (scope && typeof scope[name] === 'function') return scope[name].bind(scope); } catch (_) { /* cross-origin */ }
      try { if (scope && scope.TavernHelper && typeof scope.TavernHelper[name] === 'function') return scope.TavernHelper[name].bind(scope.TavernHelper); } catch (_) { /* cross-origin */ }
    }
    return null;
  }
  function context() {
    for (const scope of scopes) {
      try {
        const tavern = scope && scope.SillyTavern;
        const ctx = tavern && (typeof tavern.getContext === 'function' ? tavern.getContext() : tavern);
        if (ctx) return ctx;
      } catch (_) { /* cross-origin */ }
    }
    return null;
  }
  const property = name => { for (const scope of scopes) { try { if (scope && scope[name]) return scope[name]; } catch (_) { /* cross-origin */ } } return null; };

  // Opens the status bar's database only when it already exists; an unexpected upgrade is aborted so nothing is created.
  async function readRecords(scopeKey) {
    // Opaque origins (sandboxed or detached pages) deny IndexedDB, and Chromium then leaves an unhandled rejection behind.
    let idb = null;
    for (const scope of scopes) {
      try { if (scope && scope.origin && scope.origin !== 'null' && scope.indexedDB) { idb = scope.indexedDB; break; } } catch (_) { /* cross-origin */ }
    }
    if (!idb) return [];
    try {
      if (typeof idb.databases === 'function' && !(await idb.databases()).some(entry => entry.name === DATABASE)) return [];
    } catch (_) { /* fall back to the guarded open */ }
    const db = await new Promise(resolve => {
      let created = false, request;
      try { request = idb.open(DATABASE); } catch (_) { resolve(null); return; }
      request.onupgradeneeded = () => { created = true; try { request.transaction.abort(); } catch (_) { /* already aborted */ } };
      request.onsuccess = () => {
        const result = request.result;
        if (created || !result.objectStoreNames.contains(STORE)) { result.close(); resolve(null); } else resolve(result);
      };
      request.onerror = event => { if (event && event.preventDefault) event.preventDefault(); resolve(null); };
      request.onblocked = () => resolve(null);
    });
    if (!db) return [];
    try {
      return await new Promise(resolve => {
        const store = db.transaction(STORE, 'readonly').objectStore(STORE);
        const query = store.indexNames.contains('scope_key') ? store.index('scope_key').getAll(scopeKey) : store.getAll();
        query.onsuccess = () => resolve((query.result || []).filter(record => record && record.scope_key === scopeKey));
        query.onerror = () => resolve([]);
      });
    } catch (_) { return []; } finally { db.close(); }
  }
  // The persona avatar the status bar falls back to; the macro name is assembled so no macro syntax is stored here.
  async function userAvatar(ctx) {
    const macro = '{'.repeat(2) + 'userAvatarPath' + '}'.repeat(2);
    try {
      const substitute = ctx && typeof ctx.substituteParams === 'function' ? ctx.substituteParams.bind(ctx) : null;
      const value = substitute ? text(await substitute(macro)) : '';
      if (value && value !== macro && !value.includes('{')) return value;
    } catch (_) { /* fall back to the chat */ }
    for (const scope of scopes) {
      try {
        const images = scope && scope.document ? scope.document.querySelectorAll('#chat .mes[is_user="true"] .avatar img') : [];
        const image = images[images.length - 1];
        if (image && image.getAttribute('src')) return image.src;
      } catch (_) { /* cross-origin */ }
    }
    return '';
  }
  function statData() {
    const getVariables = api('getVariables'), currentMessage = api('getCurrentMessageId');
    let id = -1;
    try { const value = currentMessage && currentMessage(); if (Number.isInteger(value)) id = value; } catch (_) { /* not a message frame */ }
    for (const messageId of [...new Set([id, -1])]) {
      try {
        const data = getVariables && getVariables({ type: 'message', message_id: messageId });
        if (data && data.stat_data && typeof data.stat_data === 'object') return data.stat_data;
      } catch (_) { /* try the latest message */ }
    }
    return {};
  }
  function bindings(ctx) {
    try {
      const chat = ctx && (typeof ctx.getCurrentChatId === 'function' ? ctx.getCurrentChatId() : ctx.chatId);
      const storage = property('localStorage');
      const store = JSON.parse((storage && storage.getItem(BINDINGS)) || '{}');
      const saved = chat == null ? null : store[String(chat)];
      return saved && typeof saved === 'object' && !Array.isArray(saved) ? saved : {};
    } catch (_) { return {}; }
  }
  function cloneBindings(ctx) {
    try {
      const chat = ctx && (typeof ctx.getCurrentChatId === 'function' ? ctx.getCurrentChatId() : ctx.chatId);
      const storage = property('localStorage');
      const store = JSON.parse((storage && storage.getItem(CLONE_BINDINGS)) || '{}');
      const saved = chat == null ? null : store[String(chat)];
      return Array.isArray(saved) ? saved.filter(item => item && typeof item === 'object') : [];
    } catch (_) { return []; }
  }
  async function load() {
    const ctx = context(), currentCharacter = api('getCurrentCharacterName');
    let character = '';
    try { character = text(currentCharacter && currentCharacter()); } catch (_) { /* no character */ }
    const records = await readRecords('status:' + (character || 'unknown-character'));
    const recorded = new Map(records.map(record => [record.owner_type + '::' + record.owner_name, record]));
    // null: no record; '': removed in the status bar.
    const own = (type, name) => { const record = recorded.get(type + '::' + name); return !record ? null : record.source_type === 'removed' ? '' : text(record.value); };
    const stat = statData(), getVariables = api('getVariables');
    let external = {};
    try { external = ((((getVariables && getVariables({ type: 'chat' })) || {}).status || {}).externalAvatars || {}).partners || {}; } catch (_) { /* no chat variables */ }
    const player = own('player', '主角');
    const partners = new Map();
    const names = new Set([...Object.keys(stat.关系列表 || {}), ...records.filter(record => record.owner_type === 'partner').map(record => record.owner_name), ...Object.keys(external || {})]);
    for (const name of names) {
      const custom = own('partner', name), url = custom !== null ? custom : allowedUrl(external && external[name] && external[name].url);
      if (url && canonical(name)) partners.set(canonical(name), { key: 'relation:' + name, url });
    }
    const protagonist = stat.主角 || {};
    return {
      player: player !== null ? player : await userAvatar(ctx),
      playerNames: new Set([protagonist.姓名, protagonist.名称, ctx && ctx.name1].map(canonical).filter(Boolean)),
      partners, bindings: bindings(ctx), clones: cloneBindings(ctx),
    };
  }
  function urlFor(name) {
    if (!info) return '';
    const key = canonical(name);
    if (!key) return '';
    const bound = Object.entries(info.bindings).find(([, binding]) => binding && canonical(binding.name) === key);
    if (bound) {
      if (bound[0] === 'player') return info.player;
      const partner = [...info.partners.values()].find(entry => entry.key === bound[0]);
      return partner ? partner.url : '';
    }
    if (info.playerNames.has(key) && !info.bindings.player) return info.player;
    const partner = info.partners.get(key);
    if (partner && !info.bindings[partner.key]) return partner.url;
    const clone = Array.isArray(info.clones) ? info.clones.find(entry => entry && canonical(entry.name) === key && entry.sourceKey && entry.sourceKey !== 'basic') : null;
    if (clone) {
      if (clone.sourceKey === 'player') return info.player;
      const srcPartner = [...info.partners.values()].find(entry => entry.key === clone.sourceKey);
      return srcPartner ? srcPartner.url : '';
    }
    return '';
  }
  // Cards carry data-avatar-name; data-avatar-before names the child the avatar goes in front of.
  function decorate(card) {
    const url = urlFor(card.dataset.avatarName || '');
    let slot = card.querySelector(':scope > .unit-avatar');
    if (!url) { if (slot) slot.remove(); return; }
    const doc = card.ownerDocument;
    if (!slot) {
      slot = doc.createElement('span');
      slot.className = 'unit-avatar';
      slot.setAttribute('aria-hidden', 'true');
      const before = card.dataset.avatarBefore ? card.querySelector(':scope > ' + card.dataset.avatarBefore) : null;
      card.insertBefore(slot, before || card.firstChild);
    }
    // Same frame as the status bar's avatar (a square, round, grid-centred shell around a 100% × 100% image),
    // so a tall picture shows its top part (the face) exactly as it does there.
    let image = slot.querySelector('img');
    if (!image) {
      const frame = doc.createElement('span');
      frame.className = 'unit-avatar-frame';
      image = doc.createElement('img');
      image.alt = '';
      image.decoding = 'async';
      image.referrerPolicy = 'no-referrer';
      image.addEventListener('error', () => slot.remove(), { once: true });
      frame.append(image);
      slot.append(frame);
    }
    if (image.getAttribute('src') !== url) image.setAttribute('src', url);
  }
  function fill(root) {
    try { for (const card of root.querySelectorAll('[data-avatar-name]')) decorate(card); } catch (error) { if (typeof console !== 'undefined') console.warn('[战斗美化] 单位头像跳过。', error); }
  }
  function ensure() {
    if (loading) return loading;
    const current = ++generation;
    loading = load().catch(() => ({ player: '', playerNames: new Set(), partners: new Map(), bindings: {} })).then(result => {
      if (current !== generation) return;
      info = result;
      for (const root of [...roots]) { if (root.isConnected) fill(root); else roots.delete(root); }
    });
    return loading;
  }
  // root: an element containing the unit cards; scopeList: the windows to read from (this frame first).
  function attach(root, scopeList) {
    if (!root) return;
    if (scopeList) scopes = scopeList.filter(Boolean);
    for (const old of [...roots]) if (!old.isConnected) roots.delete(old);
    roots.add(root);
    if (info) fill(root);
    ensure();
  }
  // Re-read after a chat change or an explicit refresh; cards keep their current avatars until then.
  function refresh() { loading = null; ensure(); }
  return { attach, refresh, canonical, allowedUrl };
})();
// 战斗目录 · 战况回放状态推演引擎（directory-replay-engine.js）
// 输入 buildBattleIndex 产出的单个 battle 与 stageBodies，前向推演生成不可变的回放帧序列：
// - 自动合并 {站位与距离}+{范围参考}、{攻击行动}+{伤害基准计算}+{结算清单}、{状态维护}+{回合结束} 为有效演出帧；
// - 按回合播放锚点（roundAnchors）默认停在每一回合的回合末（{回合结束} 或该回合最后一步）；
// - 完整推演并校准各单位的：位置与面向、坐标范围、持续区域与当步攻击范围、HP/MP/SP（含符号公式兼容）与差值 Δ、五维属性、集群存活数、状态增删改生命周期。
const BattleReplayEngine = (() => {
  'use strict';

  const NON_UNIT_KEYS = /^(?:当前回合|回合|类型|類型|环境|環境|坐标范围|坐標範圍|位置轴|位置軸|常驻|常駐|状态|狀態|序列|顺序|順序|持续性区域|持續性區域|结果|結果|战果|戰果|演算|消耗|变更|變更|效果|其它效果|其他效果|最终伤害|最終傷害|条件触发|條件觸發|触发|觸發|判定|守方|攻方|单位|單位|行动者|行動者|范围中心|範圍中心|范围目标判定|範圍目標判定|受影响目标|受影響目標|受影响单位(?:\/集群)?|范围攻击覆盖区域|范围动作覆盖区域|范围动作中心|范围动作覆盖区间|有效距离|实际有效距离|站位距离|距离命中修正|射程命中修正|范围攻击中心|范围攻击覆盖区间|范围消耗计算|ΔP计算|意图|意图判定|初始伤害|物理构成值|能量构成值|物理伤害|能量伤害|基础伤害|结算目标|掷骰|命中加值|闪避减值|检定结果|伤害修正|固伤修正|DR修正|巨兽范围承伤|普通集群范围结算|巨兽集群范围结算|集群普攻|集群攻击次数|集群减员|状态施加|状态效果|是否存活|死亡判定|回合资源|行动资源核对|阻挡检定|轨迹|軌跡|移动前|移动后|距离变化|方向|对象|执行|无|無|自身|自己|全体|全體|全体友方|全体敌方|友方|敌方|敵方|地面|空地|场地|場地|固定位置.*|位置\s*[\[【]?\s*[+-]?\d+.*|专有.*|特殊资源.*|行动点数?.*)(?:\s*[（(].*[)）])?$/i;

  const clean = value => typeof value === 'string' || typeof value === 'number' ? String(value).trim() : '';

  function stripOuterBrackets(value) {
    const s = clean(value);
    if (/^[\[【［][^\[\]【】［］]+[\]】］]$/.test(s)) return s.slice(1, -1).trim();
    return s;
  }

  function extractFaction(raw) {
    const norm = AxisNames.normalize(clean(raw));
    const m = norm.match(/^【\s*(蓝方|藍方|红方|紅方)\s*】\s*/);
    if (!m) return { faction: null, text: stripOuterBrackets(norm) };
    return {
      faction: /^[蓝藍]/.test(m[1]) ? 'blue' : 'red',
      text: stripOuterBrackets(norm.slice(m[0].length)),
    };
  }

  function parseUnitMeta(raw) {
    const { faction, text } = extractFaction(raw);
    const mcMatch = text.match(/[（(]\s*MC\s*[=＝:：]\s*(\d+(?:\.\d+)?)\s*[)）]/i);
    const countMatch = text.match(/[（(]\s*(\d+)\s*\/\s*(\d+)\s*[)）]/);
    const displayName = text
      .replace(/[（(]\s*MC\s*[=＝:：]\s*\d+(?:\.\d+)?\s*[)）]/ig, '')
      .replace(/[（(]\s*\d+\s*\/\s*\d+\s*[)）]/g, '')
      .trim();
    return {
      faction,
      fullName: text,
      name: displayName || text,
      mc: mcMatch ? mcMatch[1] : null,
      count: countMatch ? `${countMatch[1]}/${countMatch[2]}` : null,
      canonKey: (displayName || text).replace(/\s+/g, ''),
    };
  }

  function splitTopLevel(text, sepRegex = /[,，、;；]/) {
    const out = [];
    let start = 0, depth = 0;
    const s = clean(text);
    for (let i = 0; i <= s.length; i++) {
      const ch = s[i];
      if (ch && /[（(\[【［]/.test(ch)) depth++;
      else if (ch && /[)）\]】］]/.test(ch)) depth = Math.max(0, depth - 1);
      if (i === s.length || (depth === 0 && sepRegex.test(ch))) {
        const piece = s.slice(start, i).trim();
        if (piece) out.push(piece);
        start = i + 1;
      }
    }
    return out;
  }

  function splitFirstColon(cell) {
    let depth = 0;
    for (let i = 0; i < cell.length; i++) {
      const ch = cell[i];
      if (/[（(\[【［]/.test(ch)) depth++;
      else if (/[)）\]】］]/.test(ch)) depth = Math.max(0, depth - 1);
      else if (depth === 0 && (ch === ':' || ch === '：')) {
        return [cell.slice(0, i).trim(), cell.slice(i + 1).trim()];
      }
    }
    return null;
  }

  function rawRowsOf(body, isStreamingTail = false) {
    const raw = String(body || '');
    const lines = raw.split(/\r?\n/);
    // 流式生成保护：若当前段落所属 <action_info> 尚未闭合且末行未换行，暂不消费末行以免半截数值/半截多列管道提前触发跳变
    if (isStreamingTail && lines.length > 0 && !/\r?\n[\t ]*$/.test(raw)) {
      lines.pop();
    }
    return lines
      .map(l => l.trim())
      .filter(l => /^\|.*\|$/.test(l))
      .map(l => l.slice(1, -1).trim());
  }

  // 匹配任意名称含 think / thought / cot / reason / audit / monologue 的思维链与局部推演标签（自动覆盖 <think>、<recorder_thinking>、<actionThink>、<local_audit>、<antml:thinking> 等全部变体）
  const ANY_THINK_TAG_NAME = '[a-zA-Z0-9_:-]*(?:think|thought|cot|reason|audit|monologue)[a-zA-Z0-9_:-]*';
  const PAIRED_THINK_RE = new RegExp(`(?<!\`)(?:<(${ANY_THINK_TAG_NAME})\\b[^>]*>[\\s\\S]*?<\\/\\1\\s*>)`, 'gi');
  const CLOSE_THINK_TAG_RE = new RegExp(`(?<!\`)<\\/(${ANY_THINK_TAG_NAME})\\s*>(?!\`)`, 'i');
  const UNCLOSED_LINE_THINK_RE = new RegExp(`(?:^|\\r?\\n)[ \\t]*<(?:${ANY_THINK_TAG_NAME})\\b[^>]*>[\\s\\S]*$`, 'i');
  const UNCLOSED_INLINE_THINK_RE = new RegExp(`(?<!\`)<(?:${ANY_THINK_TAG_NAME})\\b[^>]*>[\\s\\S]*$`, 'i');
  const DETAILS_THINK_CLOSED_RE = /<details\b[^>]*>\s*<summary\b[^>]*>[^<]*(?:思考|思维|推演|分析|审计|think|reason|cot|audit)[^<]*<\/summary>[\s\S]*?<\/details\s*>/gi;
  const DETAILS_THINK_UNCLOSED_RE = /<details\b[^>]*>\s*<summary\b[^>]*>[^<]*(?:思考|思维|推演|分析|审计|think|reason|cot|audit)[^<]*<\/summary>[\s\S]*$/i;
  const RECORDER_COT_LINE_RE = /(?:^|\r?\n)[ \t]*(?:[-*>]\s*)?(?:Recorder Identity|Audit Header)\s*:/i;

  // 正向定位整条消息的“纯叙事+面板正文容器区间” [bodyStart, bodyEnd) 与尾部摘要块：
  // 核心设计：思维链内部经常自由引用 <VOID_info>、<char_info>、(<item_info>)、`<status_current_variables>`、`<action_info>` 等各种尖括号标签；
  // 只要直接正向锚定独立成行/行首的 <gametxt> 或 <recorder_body> 正文容器，所有位于正文容器之外的思维链与变量更新块天然 100% 物理隔离，绝不互相干扰！
  function findStoryEnvelope(rawSrc) {
    const s = String(rawSrc || '');
    if (!s) return { bodyStart: 0, bodyEnd: 0, summaries: [], inCotOnly: false };

    const extractSummaries = tailStr => {
      const list = [];
      for (const sm of String(tailStr || '').matchAll(/<(recorder_after_format|recorder_summary)\b[^>]*>[\s\S]*?<\/\1\s*>/gi)) {
        list.push(sm[0]);
      }
      return list;
    };

    // 1. 优先正向定位行首的 <gametxt> / <game_txt> 或 <recorder_body> 正文容器（排除 `- DEFER=[交由<gametxt>执行]` 等思维链行中引用）
    for (const tagName of ['gametxt', 'game_txt', 'recorder_body']) {
      const openRe = new RegExp(`(?:^|\\r?\\n)[ \\t]*<(${tagName})\\b[^>]*>`, 'i');
      const openM = openRe.exec(s);
      if (openM) {
        const bodyStart = openM.index + openM[0].length;
        const closeRe = new RegExp(`<\\/${openM[1]}\\s*>`, 'ig');
        closeRe.lastIndex = bodyStart;
        let lastClose = null;
        for (const cm of s.slice(bodyStart).matchAll(new RegExp(`<\\/${openM[1]}\\s*>`, 'ig'))) {
          lastClose = cm;
        }
        if (lastClose) {
          const bodyEnd = bodyStart + lastClose.index;
          return {
            bodyStart,
            bodyEnd,
            summaries: extractSummaries(s.slice(bodyEnd + lastClose[0].length)),
            inCotOnly: false,
          };
        }
        return { bodyStart, bodyEnd: s.length, summaries: [], inCotOnly: false };
      }
    }

    // 2. 尚未出现 <gametxt>/<recorder_body> 时：检查是否正处于 <recorder_output> 或 Recorder 5步审计头（Recorder Identity / Audit Header）流式推演途中
    const hasRecorderOuter = /^(?:\s*<!--[\s\S]*?-->)*\s*<recorder_output\b/i.test(s);
    const firstPanelIdx = s.search(/(?:^|\r?\n)[ \t]*<action_info\b[^>]*>\s*\{/);
    const headerCheckSlice = firstPanelIdx >= 0 ? s.slice(0, firstPanelIdx) : s;

    if (hasRecorderOuter || RECORDER_COT_LINE_RE.test(headerCheckSlice)) {
      // 若无 <recorder_body>/<gametxt>，检查是否已输出 `- Body Start: ...` 行（兼容未开启外层容器标签的精简 Recorder 模式）
      if (!hasRecorderOuter) {
        const bodyStartM = /(?:^|\r?\n)[ \t]*(?:[-*]\s*)?Body Start\s*:[^\r\n]*(?:\r?\n|$)/i.exec(headerCheckSlice);
        if (bodyStartM) {
          let startPos = bodyStartM.index + bodyStartM[0].length;
          const trailingCloseTag = /^\s*<\/[a-zA-Z0-9_:-]+\s*>\s*/.exec(s.slice(startPos));
          if (trailingCloseTag) startPos += trailingCloseTag[0].length;
          return { bodyStart: startPos, bodyEnd: s.length, summaries: [], inCotOnly: startPos >= s.length };
        }
      }
      if (firstPanelIdx >= 0) {
        return { bodyStart: firstPanelIdx, bodyEnd: s.length, summaries: [], inCotOnly: false };
      }
      return { bodyStart: s.length, bodyEnd: s.length, summaries: [], inCotOnly: true };
    }

    // 3. 兼容预设 Prefill 了开头 <think> 导致消息内只有闭合 </think>（即闭合标签前方不存在对应开标签）的情况
    const closeM = CLOSE_THINK_TAG_RE.exec(headerCheckSlice);
    if (closeM) {
      const beforeClose = headerCheckSlice.slice(0, closeM.index);
      const escapedTag = closeM[1].replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const matchingOpenRe = new RegExp(`(?<!\`)<${escapedTag}\\b[^>]*>`, 'i');
      if (!matchingOpenRe.test(beforeClose)) {
        const pos = closeM.index + closeM[0].length;
        return { bodyStart: pos, bodyEnd: s.length, summaries: [], inCotOnly: pos >= s.length };
      }
    }

    return { bodyStart: 0, bodyEnd: s.length, summaries: [], inCotOnly: false };
  }

  function extractTpMeta(rawSrc) {
    const s = String(rawSrc || '');
    if (!s) return null;
    const m = s.match(/<(?:tp|recorder_timeplace)\b[^>]*>([\s\S]*?)<\/(?:tp|recorder_timeplace)\s*>/i);
    if (!m) return null;
    const norm = v => String(v || '').replace(/[\u200B-\u200D\uFEFF]/g, '').replace(/\s+/g, ' ').trim();
    const inner = m[1];
    const atSep = /[@＠]/.exec(inner);
    const [leftPart, rightPart] = atSep ? [inner.slice(0, atSep.index), inner.slice(atSep.index + 1)] : [inner, ''];
    const weatherTarget = atSep ? rightPart : leftPart;
    const pipeSep = /[|｜]/.exec(weatherTarget);
    let time = leftPart;
    let location = rightPart;
    let weather = '';
    if (pipeSep) {
      weather = weatherTarget.slice(pipeSep.index + 1);
      if (atSep) location = weatherTarget.slice(0, pipeSep.index);
      else time = weatherTarget.slice(0, pipeSep.index);
    }
    time = norm(time);
    location = norm(location);
    weather = norm(weather);
    if (!time && !location && !weather) return null;
    return { time, location, weather };
  }

  function cleanExtractedCotText(rawCot) {
    let s = String(rawCot || '');
    if (!s) return '';
    s = s
      .replace(/^\s*(?:<\/?(?:recorder_output|recorder_body|gametxt|game_txt|main_text|story_body|discussion_record|destined_discussion)\b[^>]*>\s*)+/i, '')
      .replace(/(?:\s*<\/?(?:recorder_output|recorder_body|gametxt|game_txt|main_text|story_body|discussion_record|destined_discussion)\b[^>]*>)+\s*$/i, '')
      .replace(/<(?:tp|recorder_timeplace)\b[^>]*>[\s\S]*?(?:<\/(?:tp|recorder_timeplace)\s*>|$)/gi, '')
      .replace(/(?:\s*<\/?(?:recorder_output|recorder_body|gametxt|game_txt|main_text|story_body|discussion_record|destined_discussion)\b[^>]*>)+\s*$/i, '')
      .replace(/^\s*(?:<\/(?:think|thinking)\s*>\s*)+/i, '')
      .replace(/^\s*<(?:[a-zA-Z0-9_:-]*(?:think|thought|cot|reason|audit|monologue|wrapper)[a-zA-Z0-9_:-]*)\b[^>]*>\s*/i, '')
      .replace(/\s*<\/(?:[a-zA-Z0-9_:-]*(?:think|thought|cot|reason|audit|monologue|wrapper)[a-zA-Z0-9_:-]*)\s*>\s*$/i, '')
      .replace(/^\s*<details\b[^>]*>\s*<summary\b[^>]*>[\s\S]*?<\/summary\s*>/i, '')
      .replace(/<\/details\s*>\s*$/i, '')
      .replace(/<\/(?:recorder|think|thought|cot|reason|audit)[a-zA-Z0-9_:-]*$/i, '');
    return s.replace(/[\u200B-\u200D\uFEFF]/g, '').replace(/\r/g, '').trim();
  }

  function extractInlineCotFromMessage(rawSrc, { isTailMsg = false } = {}) {
    const s = String(rawSrc || '');
    if (!s) return { reasoning: '', isStreamingCot: false, tp: null };
    const tp = extractTpMeta(s);
    const env = findStoryEnvelope(s);
    if (env.inCotOnly) {
      return {
        reasoning: cleanExtractedCotText(s),
        isStreamingCot: true,
        tp,
      };
    }
    if (env.bodyStart > 0) {
      const headSlice = s.slice(0, env.bodyStart)
        .replace(/(?:\s*<(?:gametxt|game_txt|recorder_body|main_text|story_body)\b[^>]*>\s*)+$/i, '');
      return {
        reasoning: cleanExtractedCotText(headSlice),
        isStreamingCot: false,
        tp,
      };
    }
    // 普通无容器消息头部的 <think>...</think> 或流式未闭合 <think>...
    const leadPaired = new RegExp(`^\\s*<(${ANY_THINK_TAG_NAME})\\b[^>]*>([\\s\\S]*?)<\\/\\1\\s*>`, 'i').exec(s);
    if (leadPaired) {
      return {
        reasoning: cleanExtractedCotText(leadPaired[2]),
        isStreamingCot: false,
        tp,
      };
    }
    if (isTailMsg) {
      const leadUnclosed = new RegExp(`^\\s*<(${ANY_THINK_TAG_NAME})\\b[^>]*>([\\s\\S]*)$`, 'i').exec(s);
      if (leadUnclosed) {
        return {
          reasoning: cleanExtractedCotText(leadUnclosed[2]),
          isStreamingCot: true,
          tp,
        };
      }
    }
    return { reasoning: '', isStreamingCot: false, tp };
  }

  function extractLocalThoughtsFromGap(gapRaw, { isTail = false } = {}) {
    const s = String(gapRaw || '');
    if (!s) return '';
    const pieces = [];
    const closedStripped = s.replace(PAIRED_THINK_RE, (full, tag) => {
      const openEnd = full.indexOf('>');
      const closeStart = full.lastIndexOf('</');
      if (openEnd >= 0 && closeStart > openEnd) {
        const inner = full.slice(openEnd + 1, closeStart).trim();
        if (inner) pieces.push(inner);
      }
      return '';
    });
    if (isTail) {
      const unclosed = UNCLOSED_INLINE_THINK_RE.exec(closedStripped);
      if (unclosed) {
        const openEnd = unclosed[0].indexOf('>');
        const inner = openEnd >= 0 ? unclosed[0].slice(openEnd + 1).trim() : '';
        if (inner) pieces.push(inner);
      }
    }
    return pieces.join('\n\n').trim();
  }

  function resolveMessageReasoningRecord(msgId, rawMsg, { readExtraReasoning = null, isTailMsg = false } = {}) {
    const inline = extractInlineCotFromMessage(rawMsg, { isTailMsg });
    const ext = typeof readExtraReasoning === 'function' ? readExtraReasoning(msgId, { isTailMsg }) : null;
    const extText = String(ext?.text || '').replace(/\r/g, '').trim();
    const inlineText = String(inline.reasoning || '').trim();
    const text = inlineText.length >= extText.length ? inlineText : extText;
    const tp = inline.tp || extractTpMeta(ext?.rawMes || '');
    const bodyHasProse = visibleProseLength(cleanBattleProse(rawMsg, { isTail: isTailMsg }).text) > 0
      || matchActionBlocks(rawMsg).length > 0;
    const state = inline.isStreamingCot || (isTailMsg && !bodyHasProse && (ext?.state === 'thinking' || Boolean(text)))
      ? 'thinking'
      : (text ? 'done' : 'none');
    if (!text && state === 'none') return null;
    return {
      messageId: msgId,
      text,
      state,
      title: ext?.title || '命定之诗',
      tp,
    };
  }
  // 精确匹配真实的 <action_info> 战术协议块：仅在正向正文容器区间内匹配，排除一切思维链、反引号代码引用以及不含 {阶段} 标题的伪匹配
  function matchActionBlocks(rawText) {
    const src = String(rawText || '');
    if (!src) return [];
    const env = findStoryEnvelope(src);
    if (env.inCotOnly || env.bodyStart >= env.bodyEnd) return [];

    const rawMatches = [...src.matchAll(/(?<!`)<action_info\b[^>]*>(?!`)([\s\S]*?)(?:<\/action_info\s*>|(?=(?<!`)<action_info\b[^>]*>(?!`))|$)/gi)];

    const thinkSpans = [];
    const maskedClosedThink = src.replace(PAIRED_THINK_RE, full => {
      return ' '.repeat(full.length);
    });
    for (const tm of src.matchAll(PAIRED_THINK_RE)) {
      thinkSpans.push([tm.index, tm.index + tm[0].length]);
    }
    const unclosedThink = UNCLOSED_LINE_THINK_RE.exec(maskedClosedThink);
    if (unclosedThink) {
      thinkSpans.push([unclosedThink.index, src.length]);
    }

    return rawMatches.filter((m, idx) => {
      if (m.index < env.bodyStart || m.index >= env.bodyEnd) return false;
      if (thinkSpans.some(([a, b]) => m.index >= a && m.index < b)) return false;
      if (/^[\t ]*\{[^{}\r\n]+\}[\t ]*\r?$/m.test(m[1])) return true;
      // 仅当处于流式消息最末尾、刚打出 <action_info> 尚未输出完第一行 {阶段} 时保留尾块
      const isStreamingTail = idx === rawMatches.length - 1 && m.index + m[0].length >= env.bodyEnd - 2;
      return isStreamingTail && /^[\s{[【A-Za-z0-9_\u4e00-\u9fa5:-]*$/.test(m[1]) && m[1].length < 48;
    });
  }

  // 剥离局部思维链（如 <actionThink>...</actionThink>）、时间地点与变量指令块：
  // 核心铁律：成对系统块必须严格匹配真实闭合标签 `</\1>`，绝不使用 `(?:<\/\1>|$)` 通配到末尾，从而彻底杜绝文中提及 `(<item_info>)` 或 `<status_*>` 时吞掉后续文字！
  function stripSystemBlocks(raw, { isTail = false } = {}) {
    let s = String(raw || '');
    if (!s) return { text: '', isThinking: false };

    const env = findStoryEnvelope(s);
    if (env.inCotOnly) {
      return { text: '', isThinking: true };
    }
    if (env.bodyStart > 0 || env.bodyEnd < s.length) {
      const sliced = s.slice(env.bodyStart, env.bodyEnd);
      s = env.summaries.length ? `${sliced}\n\n${env.summaries.join('\n\n')}` : sliced;
      if (isTail && !s.trim()) {
        return { text: '', isThinking: true };
      }
    }

    let isThinking = false;
    const closedThinkStripped = s
      .replace(PAIRED_THINK_RE, '')
      .replace(DETAILS_THINK_CLOSED_RE, '');

    if (isTail) {
      if (UNCLOSED_INLINE_THINK_RE.test(closedThinkStripped) || DETAILS_THINK_UNCLOSED_RE.test(closedThinkStripped)) {
        isThinking = true;
      }
      s = closedThinkStripped
        .replace(UNCLOSED_INLINE_THINK_RE, '')
        .replace(DETAILS_THINK_UNCLOSED_RE, '');
    } else {
      s = closedThinkStripped;
    }

    // 1. 仅剥离已闭合的成对非正文协议块（绝不附加 |$ 吞尾！）
    s = s
      .replace(/<!--[\s\S]*?-->/g, '')
      .replace(/(?<!`)<(tp|recorder_timeplace|action_options|options|choices|UpdateVariable|VariableInsert|recorder_variable_update|item_info|status_[\w-]*)\b[^>]*>(?!`)[\s\S]*?<\/\1\s*>/gi, '')
      .replace(/(?<!`)<StatusPlaceHolderImpl\b[^>]*\/?>(?!`)/gi, '');

    // 2. 仅在流式最末端（isTail=true）且标签独立起行时，隐藏正在打字但尚未闭合的尾部系统块与半截标签
    if (isTail) {
      s = s
        .replace(/<!--[\s\S]*$/g, '')
        .replace(/(?:^|\r?\n)[ \t]*<(?:tp|recorder_timeplace|action_options|options|choices|UpdateVariable|VariableInsert|recorder_variable_update)\b[^>]*>[\s\S]*$/gi, '')
        .replace(/(?<!`)<[a-zA-Z_!/][^\r\n>`]*$/, '');
    }
    return { text: s, isThinking };
  }

  function visibleProseLength(htmlStr) {
    return String(htmlStr || '')
      .replace(/<style\b[^>]*>[\s\S]*?(?:<\/style\s*>|$)/gi, '')
      .replace(/<script\b[^>]*>[\s\S]*?(?:<\/script\s*>|$)/gi, '')
      .replace(/<[^>]+>/g, '')
      .replace(/&nbsp;/gi, ' ')
      .replace(/\s+/g, '')
      .length;
  }

  // 对已经过酒馆正则处理的单个切片段落做收尾清洗，并检测是否含有可见实质内容（过滤仅含 <recorder_output><gametxt> 等空壳包裹标签的空段）
  function cleanBattleProse(rawChunk, { isTail = false } = {}) {
    const pre = stripSystemBlocks(rawChunk, { isTail });
    let s = pre.text;
    if (!s) return { text: '', isThinking: pre.isThinking };

    // 处理代码块：完整独立网页/带脚本前端状态栏块予以剥离，纯 HTML 视觉片段予以解包渲染
    s = s.replace(/```([a-zA-Z0-9_-]*)\r?\n([\s\S]*?)(?:```|$)/g, (full, lang, code) => {
      const l = String(lang || '').toLowerCase();
      if (l === 'html' || l === 'htm' || /^\s*</.test(code)) {
        if (/<!doctype\b|<html\b|<script\b/i.test(code)) return '';
        return code;
      }
      return '';
    });

    s = s
      .replace(/<!doctype[^>]*>/gi, '')
      .replace(/<script\b[^>]*>[\s\S]*?(?:<\/script\s*>|$)/gi, '')
      .replace(/<!--[\s\S]*?(?:-->|$)/g, '');
    if (isTail) {
      s = s.replace(/<[a-zA-Z_!/][^\r\n>]*$/, '');
    }
    s = s.replace(/\r/g, '').replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();

    // 若剥离所有标签后无任何可见文字且无分割线/图片/SVG（例如仅有 <recorder_output><recorder_body><gametxt> 空壳），视为空段
    if (visibleProseLength(s) === 0 && !/<(?:img|svg|hr)\b/i.test(s)) {
      return { text: '', isThinking: pre.isThinking };
    }

    return { text: s, isThinking: pre.isThinking };
  }

  function splitMaskedActionGaps(text, blocksCount) {
    const gaps = new Array(blocksCount + 1).fill('');
    if (!blocksCount) {
      gaps[0] = text;
      return { gaps, matchedCount: 0 };
    }
    const splitRe = /@@DLC_ACTION_SPLIT_(\d+)@@/g;
    let lastPos = 0;
    let curIdx = 0;
    let matchedCount = 0;
    for (const m of String(text || '').matchAll(splitRe)) {
      matchedCount++;
      const bIdx = Number(m[1]);
      const targetIdx = Number.isInteger(bIdx) && bIdx >= 0 && bIdx < blocksCount ? bIdx : curIdx;
      const chunk = text.slice(lastPos, m.index);
      gaps[targetIdx] = gaps[targetIdx] ? `${gaps[targetIdx]}\n\n${chunk}` : chunk;
      lastPos = m.index + m[0].length;
      curIdx = Math.min(blocksCount, targetIdx + 1);
    }
    if (!matchedCount) {
      gaps[0] = text;
    } else {
      const tailChunk = text.slice(lastPos);
      gaps[curIdx] = gaps[curIdx] ? `${gaps[curIdx]}\n\n${tailChunk}` : tailChunk;
    }
    return { gaps, matchedCount };
  }

  // 只识别需要独立文档的候选。是否来自当前启用的显示正则仍须由宿主确认。
  const INTERACTIVE_PROSE_RE = /<!doctype\b|<(?:html|head|body|script|iframe|button|input|select|textarea|form|dialog|canvas|video|audio)\b|<[^<>]*[\s/](?:on[\w:-]+|srcdoc)\s*=/i;
  const PROSE_SHELL_NAMES = 'recorder_output|recorder_body|gametxt|game_txt|main_text|story_body';
  const PROSE_SHELL_RE = new RegExp('</?(' + PROSE_SHELL_NAMES + ')(?=[\\s>])[^>]*>', 'gi');
  const PROSE_SHELL_LEAD_RE = new RegExp('^(?:\\s*<(?:' + PROSE_SHELL_NAMES + ')(?=[\\s>])[^>]*>)+', 'i');
  const PROSE_SHELL_TAIL_RE = new RegExp('(?:</(?:' + PROSE_SHELL_NAMES + ')\\s*>\\s*)+$', 'i');
  const PRIVATE_PROSE_RE = new RegExp('@@DLC_(?:ACTION_SPLIT|REC_AFTER)_|</?(?:' + ANY_THINK_TAG_NAME
    + '|action_info|tp|recorder_timeplace|action_options|options|choices|UpdateVariable|VariableInsert|recorder_variable_update|item_info|status_[\\w-]*|StatusPlaceHolderImpl)\\b', 'i');

  // 原楼层含可执行内容时，任何切片都不升级。检查实体解码后的副本，绝不把解码结果用于渲染。
  function hasActiveProseSource(raw) {
    const entities = { lt: '<', gt: '>', amp: '&', colon: ':', tab: '\t', newline: '\n', sol: '/' };
    let s = raw;
    for (let i = 0; i < 4; i++) {
      const decoded = s.replace(/&(?:#x([0-9a-f]+);?|#(\d+);?|(lt|gt|amp|colon|tab|newline|sol);?)/gi, (_, hex, dec, name) => {
        if (name) return entities[name.toLowerCase()];
        const n = parseInt(hex || dec, hex ? 16 : 10);
        return n <= 0x10ffff ? String.fromCodePoint(n) : '';
      });
      if (decoded === s) break;
      s = decoded;
    }
    return INTERACTIVE_PROSE_RE.test(s)
      || /(?:^|[\s/"'])(?:on[\w:-]+|srcdoc)\s*=|&(?:#|lt;|amp;)|@@DLC_(?:ACTION_SPLIT|REC_AFTER)_/i.test(s)
      || /<\s*\/?\s*(?:script|iframe|object|embed|base|meta|link|frame|applet)\b/i.test(s)
      || /(?:java|vb)script:|data:(?:text\/html|image\/svg)/i.test(s.replace(/[\u0000-\u0020]/g, ''));
  }

  // 只复用确实包围正文的协议标签名。不能把原前缀中的审计头、思维链或尾部更新块交给交互页。
  function proseShells(fullSrc, env) {
    const body = fullSrc.slice(env.bodyStart, env.bodyEnd);
    const lead = fullSrc.slice(0, env.bodyStart).replace(PAIRED_THINK_RE, '') + (PROSE_SHELL_LEAD_RE.exec(body)?.[0] || '');
    const tail = (PROSE_SHELL_TAIL_RE.exec(body)?.[0] || '') + fullSrc.slice(env.bodyEnd);
    const tags = [...lead.matchAll(PROSE_SHELL_RE)].filter(m => m[0][1] !== '/').map(m => m[1]);
    const shells = [];
    let prefix = '', suffix = '', cursor = 0;
    for (const name of [...new Set(tags)].reverse()) {
      const close = new RegExp('</' + name + '\\s*>', 'i').exec(tail.slice(cursor));
      if (!close) continue;
      cursor += close.index + close[0].length;
      prefix = '<' + name + '>' + prefix;
      suffix += '</' + name + '>';
      shells.push({ prefix, suffix });
    }
    return shells;
  }

  // HTML 围栏可能只占段落的一部分。保留前后的叙事，禁止把整楼或占位符带进单帧。
  function interactiveProseHtml(rendered, source) {
    if (rendered === source || !INTERACTIVE_PROSE_RE.test(rendered)) return '';
    const html = rendered.replace(/```[ \t]*(?:html?|xhtml|svg)?[ \t]*\r?\n([\s\S]*?)```/gi, '$1').trim();
    if (!html || PRIVATE_PROSE_RE.test(html) || !html.replace(/<script\b[^>]*>[\s\S]*?(?:<\/script\s*>|$)/gi, '').trim()) return '';
    return html;
  }

  // 没有可见字的自定义显示标记也可能是正则入口。只放行纯标记，排除协议、容器和 HTML 空元素。
  function isProseDisplayMarker(source) {
    return /^(?:<[\p{L}_][\p{L}\p{N}_-]*\s*\/>\s*)+$/u.test(source)
      && !PRIVATE_PROSE_RE.test(source) && !hasActiveProseSource(source)
      && !/<(?:recorder_[\w-]+|[\w-]+_info|game_?txt|main_text|story_body|status|style|div|span|p|br|wbr|area|col|param|source|track)\b/i.test(source);
  }

  // 三级防吞没酒馆显示正则管线：
  // Tier 1：整条消息保护 <action_info> 后跑一遍显示正则；
  // Tier 2：若整条消息级前端美化正则（如 <recorder_output>...</recorder_output> -> <!DOCTYPE html>...<script>...）
  //         吞没了分割锚点或清空了原本存在的叙事正文，则自动剥离外层容器壳标签并逐段独立执行行内美化正则（使 <skill_visual>/<ruby>/引号着色等照常生效）；
  // Tier 3：若某一段落仍被单段前端脚本正则吞空，则对该段精准回退至原叙事与内嵌 HTML，彻底杜绝误报“未附带独立叙事段落”！
  function splitMessageProseWithRegex(rawMsg, { msgId, isTailMsg = false, applyTavernRegex = null, allowProseHtml = null } = {}) {
    const fullSrc = String(rawMsg || '');
    const env = findStoryEnvelope(fullSrc);
    if (env.inCotOnly) {
      return { blocksCount: 0, gaps: [''], interactiveGaps: [''], interactiveSources: [''], localThoughts: [''], isThinking: true };
    }
    const src = fullSrc.slice(env.bodyStart, env.bodyEnd);
    const fullBlocks = matchActionBlocks(fullSrc);
    const blocks = fullBlocks.map(b => ({ 0: b[0], 1: b[1], index: b.index - env.bodyStart }));
    const rawGaps = [];
    let masked = '';
    if (!blocks.length) {
      const withSum = env.summaries.length ? `${src}\n\n${env.summaries.join('\n\n')}` : src;
      rawGaps.push(withSum);
      masked = withSum;
    } else {
      let cursor = 0;
      blocks.forEach((b, idx) => {
        const slice = src.slice(cursor, b.index);
        rawGaps.push(slice);
        masked += slice + `\n\n@@DLC_ACTION_SPLIT_${idx}@@\n\n`;
        cursor = b.index + b[0].length;
      });
      let tailSlice = src.slice(cursor);
      if (env.summaries.length) {
        tailSlice = tailSlice ? `${tailSlice}\n\n${env.summaries.join('\n\n')}` : env.summaries.join('\n\n');
      }
      rawGaps.push(tailSlice);
      masked += tailSlice;
    }

    const localThoughts = rawGaps.map((g, k) => extractLocalThoughtsFromGap(g, { isTail: isTailMsg && k === blocks.length }));
    const pre = stripSystemBlocks(masked, { isTail: isTailMsg });
    const interactiveGaps = rawGaps.map(() => '');
    const interactiveSources = rawGaps.map(() => '');
    const result = { blocksCount: blocks.length, localThoughts, interactiveGaps, interactiveSources, isThinking: pre.isThinking };

    if (!pre.text || typeof applyTavernRegex !== 'function') {
      return {
        ...result,
        gaps: rawGaps.map((g, k) => stripSystemBlocks(g, { isTail: isTailMsg && k === blocks.length }).text),
      };
    }

    function runRegex(source, key, tail = false) {
      try {
        const out = applyTavernRegex(source, { messageId: msgId, cacheKey: `${msgId ?? 'live'}:${key}`, isTailMsg: tail });
        if (typeof out === 'string') return out;
      } catch (_) {}
      return source;
    }

    // Tier 1：整楼结果仅供静态美化。交互页必须从单个切片重新生成，防止跨帧重复。
    const tier1Out = runRegex(pre.text, 'whole', isTailMsg);
    const t1 = splitMaskedActionGaps(tier1Out, blocks.length);
    const canUpgrade = !isTailMsg && typeof allowProseHtml === 'function' && !hasActiveProseSource(fullSrc);
    const shells = canUpgrade ? proseShells(fullSrc, env) : [];
    const useWhole = t1.matchedCount === blocks.length && !INTERACTIVE_PROSE_RE.test(tier1Out);

    // Tier 2 & Tier 3：剥离整楼层外层包裹壳标签，逐段执行酒馆行内显示正则并附带单段防吞空兜底
    const safeGaps = rawGaps.map((g, k) => {
      const isGapTail = isTailMsg && k === blocks.length;
      const original = cleanBattleProse(g, { isTail: isGapTail }).text;
      const keepWhole = useWhole && !!cleanBattleProse(t1.gaps[k], { isTail: isGapTail }).text;
      if (original && keepWhole && !canUpgrade) return t1.gaps[k];
      const gPre = stripSystemBlocks(g, { isTail: isGapTail }).text;
      const marker = original ? '' : gPre.replace(PROSE_SHELL_RE, '').trim();
      if (!original && !isProseDisplayMarker(marker)) return '';

      const protectedSummaries = [];
      const gUnwrapped = marker || gPre
        .replace(/<(recorder_after_format|recorder_summary)\b[^>]*>[\s\S]*?(?:<\/\1\s*>|$)/gi, m => {
          const idx = protectedSummaries.push(m) - 1;
          return `@@DLC_REC_AFTER_${idx}@@`;
        })
        .replace(PROSE_SHELL_RE, '');

      const restoreSummaries = str => String(str || '').replace(/@@DLC_REC_AFTER_(\d+)@@/g, (_, idx) => protectedSummaries[Number(idx)] || '');

      const gOut = gUnwrapped === pre.text ? tier1Out : (keepWhole ? null : runRegex(gUnwrapped, `gap${k}`, isGapTail));
      const restoredFallback = restoreSummaries(gUnwrapped);
      const source = restoredFallback.trim();
      if (canUpgrade && source && !PRIVATE_PROSE_RE.test(source) && !hasActiveProseSource(source)
          && !DETAILS_THINK_UNCLOSED_RE.test(source) && !RECORDER_COT_LINE_RE.test(source)) {
        const accept = (input, rendered) => {
          const html = interactiveProseHtml(rendered, input);
          if (!html) return false;
          try {
            if (allowProseHtml(html, input, { messageId: msgId, gapIndex: k }) !== true) return false;
          } catch (_) { return false; }
          interactiveGaps[k] = html;
          interactiveSources[k] = input;
          return true;
        };
        // 每次都只交给正则一段已清理的正文。按需逐层恢复原本存在的外壳，兼容锚定整页的规则。
        const direct = source === gUnwrapped && gOut !== null ? gOut : runRegex(source, `html${k}`);
        if (!accept(source, direct)) {
          for (const [i, { prefix, suffix }] of shells.entries()) {
            const wrapped = prefix + source + suffix;
            if (accept(wrapped, runRegex(wrapped, `html${k}-shell${i}`))) break;
          }
        }
      }
      if (marker) {
        // 只给已批准的交互卡片保留可读的标记兜底。没有匹配或被拒绝时，不凭空生成段落。
        if (interactiveGaps[k]) return marker.replace(/</g, '&lt;').replace(/>/g, '&gt;');
        const output = keepWhole ? t1.gaps[k] : gOut;
        if (INTERACTIVE_PROSE_RE.test(output) || PRIVATE_PROSE_RE.test(output)) return '';
        return cleanBattleProse(output, { isTail: isGapTail }).text;
      }
      // 整楼静态美化、逐段静态美化、原文依次兜底。单字、短句同样不能被空模板吞掉。
      if (keepWhole) return t1.gaps[k];
      const restoredOut = restoreSummaries(gOut);
      const cleanedOut = cleanBattleProse(restoredOut, { isTail: isGapTail }).text;
      if (!cleanedOut) return restoredFallback;
      if (!INTERACTIVE_PROSE_RE.test(restoredOut)) return restoredOut;
      // 美化片段可能只是附加了一个脚本。清除脚本后仍保有原叙事时，保留其静态排版。
      const plain = s => s.replace(/<style\b[^>]*>[\s\S]*?(?:<\/style\s*>|$)/gi, '').replace(/<[^>]+>|\s+/g, '');
      const narrative = plain(original);
      if (!INTERACTIVE_PROSE_RE.test(cleanedOut) && narrative && plain(cleanedOut).includes(narrative)) return cleanedOut;
      return restoredFallback;
    });

    return { ...result, gaps: safeGaps };
  }

  // 将原楼层中的叙事正文与思维链切片并精准对齐到每一个回放帧（支持仅正文/思维链流式增长时 O(1) 增量刷新）
  function attachTimelineProse(timeline, battle, options = {}) {
    const frames = timeline?.frames || [];
    const proseSegments = [];
    const proseByRound = new Map();
    const cotByMessage = new Map();
    const cotByRound = new Map();
    let liveTrailingCot = null;
    let hasActiveThinking = false;

    if (!frames.length) {
      if (timeline) {
        timeline.proseSegments = proseSegments;
        timeline.proseByRound = proseByRound;
        timeline.cotByMessage = cotByMessage;
        timeline.cotByRound = cotByRound;
        timeline.liveTrailingCot = null;
        timeline.hasActiveThinking = false;
      }
      return timeline;
    }

    for (const f of frames) {
      f.proseItems = [];
      f._minBlock = Math.min(...f.stages.map(s => s.blockIndex));
      f._maxBlock = Math.max(...f.stages.map(s => s.blockIndex));
    }

    const messages = options.messages instanceof Map ? options.messages : null;
    const isLive = !!options.isLiveStreaming;
    const liveTrailingMsg = options.liveTrailingMessage || null;
    const applyTavernRegex = typeof options.applyTavernRegex === 'function' ? options.applyTavernRegex : null;
    const allowProseHtml = typeof options.allowProseHtml === 'function' ? options.allowProseHtml : null;
    const chatLength = options.proseChatLength;
    const proseCache = isLive && options.proseCache instanceof Map && Number.isFinite(chatLength) ? options.proseCache : null;
    const readExtraReasoning = typeof options.readExtraReasoning === 'function' ? options.readExtraReasoning : null;
    const msgIds = [...new Set(frames.map(f => f.primaryStage.messageId))].sort((a, b) => a - b);
    const maxBattleMsgId = msgIds[msgIds.length - 1];

    if (messages) {
      for (const msgId of msgIds) {
        const rawMsg = String(messages.get(msgId) || '');
        const isTailMsg = isLive && msgId === maxBattleMsgId && !liveTrailingMsg;
        const cotRec = resolveMessageReasoningRecord(msgId, rawMsg, { readExtraReasoning, isTailMsg });
        if (cotRec) {
          cotByMessage.set(msgId, cotRec);
          if (cotRec.state === 'thinking') hasActiveThinking = true;
        }

        // 只在本次流式生成中复用已完成楼层。聊天长度影响显示正则的深度，不能沿用旧结果。
        const cached = !isTailMsg && proseCache?.get(msgId);
        let split;
        if (cached && cached.rawMsg === rawMsg && cached.chatLength === chatLength && cached.canUpgrade === !!allowProseHtml) {
          split = cached.split;
        } else {
          split = splitMessageProseWithRegex(rawMsg, { msgId, isTailMsg, applyTavernRegex, allowProseHtml });
          if (!isTailMsg) proseCache?.set(msgId, { rawMsg, chatLength, canUpgrade: !!allowProseHtml, split });
        }
        const { blocksCount, gaps, interactiveGaps, interactiveSources, localThoughts = [], isThinking: msgThinking } = split;
        if (msgThinking) hasActiveThinking = true;

        const msgFrames = frames.filter(f => f.primaryStage.messageId === msgId);
        if (!msgFrames.length) continue;

        if (cotRec) {
          for (const rk of new Set(msgFrames.map(f => f.roundKey))) {
            if (!cotByRound.has(rk)) cotByRound.set(rk, []);
            const arr = cotByRound.get(rk);
            if (!arr.some(item => item.messageId === msgId)) arr.push(cotRec);
          }
        }

        const msgSegs = new Array(gaps.length).fill(null);

        for (let k = 0; k < gaps.length; k++) {
          const isTailGap = isTailMsg && k === blocksCount;
          const cleaned = cleanBattleProse(gaps[k], { isTail: isTailGap });
          const localThought = String(localThoughts[k] || '').trim();
          if (cleaned.isThinking) hasActiveThinking = true;
          if (!cleaned.text && !localThought && !interactiveGaps[k]) continue;

          const ownerFrame = k < blocksCount
            ? (msgFrames.find(f => f._maxBlock >= k) || msgFrames[msgFrames.length - 1])
            : msgFrames[msgFrames.length - 1];

          const isAfterLastBlock = k === blocksCount && blocksCount > 0;
          const stageLabel = isAfterLastBlock
            ? (isTailGap ? `${ownerFrame.title} · 实况续写` : `${ownerFrame.title} · 尾声`)
            : ownerFrame.title;

          const seg = {
            id: `m${msgId}:g${k}`,
            messageId: msgId,
            gapIndex: k,
            isTrailing: isAfterLastBlock,
            isLiveTail: isTailGap,
            text: cleaned.text,
            interactiveHtml: interactiveGaps[k],
            interactiveSource: interactiveSources[k],
            localThought,
            roundKey: ownerFrame.roundKey,
            roundTitle: ownerFrame.roundTitle,
            primaryFrameIndex: ownerFrame.index,
            stageLabel,
          };
          msgSegs[k] = seg;
          proseSegments.push(seg);
        }

        for (let fi = 0; fi < msgFrames.length; fi++) {
          const f = msgFrames[fi];
          const addedIds = new Set();
          const pushItem = (seg, role) => {
            if (!seg || addedIds.has(seg.id)) return;
            addedIds.add(seg.id);
            f.proseItems.push({ seg, role });
          };

          for (let k = f._minBlock; k <= Math.min(f._maxBlock, blocksCount - 1); k++) {
            if (msgSegs[k]) {
              const isFirstForGap = !msgFrames.slice(0, fi).some(pf => pf._minBlock <= k && pf._maxBlock >= k);
              pushItem(msgSegs[k], isFirstForGap ? 'own' : 'lead');
            }
          }

          // 若两个 <action_info> 紧邻无间隔或首块前为空壳包裹标签，自动关联最近的先导描写或后续紧随正文
          if (!f.proseItems.length) {
            for (let k = Math.min(f._minBlock - 1, msgSegs.length - 1); k >= 0; k--) {
              if (msgSegs[k]) {
                pushItem(msgSegs[k], 'lead');
                break;
              }
            }
            const nextGapIdx = f._maxBlock + 1;
            if (nextGapIdx < msgSegs.length && msgSegs[nextGapIdx]) {
              if (!f.proseItems.length || /攻击行动|结算清单|战术动作|战斗结算|战意判定/.test(f.primaryStage.baseTitle)) {
                pushItem(msgSegs[nextGapIdx], f.proseItems.length ? 'aftermath' : 'own');
              }
            }
            if (!f.proseItems.length) {
              for (let k = f._maxBlock + 1; k < msgSegs.length; k++) {
                if (msgSegs[k]) {
                  pushItem(msgSegs[k], 'aftermath');
                  break;
                }
              }
            }
          }

          // 本条消息的最后一帧同时挂载消息尾部收束/流式续写正文
          if (fi === msgFrames.length - 1 && msgSegs[blocksCount]) {
            pushItem(msgSegs[blocksCount], 'tail');
          }
        }
      }
    }

    // 新一轮回复刚开始流式输出但尚未打出首个 <action_info> 时，将其思维链与开场正文实时挂到末尾帧
    if (liveTrailingMsg && typeof liveTrailingMsg.text === 'string') {
      const trailingCot = resolveMessageReasoningRecord(liveTrailingMsg.id, liveTrailingMsg.text, {
        readExtraReasoning,
        isTailMsg: true,
      });
      if (trailingCot) {
        liveTrailingCot = trailingCot;
        cotByMessage.set(liveTrailingMsg.id, trailingCot);
        if (trailingCot.state === 'thinking') hasActiveThinking = true;
      }

      const { gaps, localThoughts = [], isThinking: liveThinking } = splitMessageProseWithRegex(liveTrailingMsg.text, {
        msgId: liveTrailingMsg.id,
        isTailMsg: true,
        applyTavernRegex,
      });
      if (liveThinking) hasActiveThinking = true;
      const cleaned = cleanBattleProse(gaps.join('\n\n'), { isTail: true });
      const liveLocalThought = localThoughts.filter(Boolean).join('\n\n').trim();
      if (cleaned.isThinking) hasActiveThinking = true;
      if (cleaned.text || liveLocalThought) {
        const lastFrame = frames[frames.length - 1];
        const liveSeg = {
          id: `m${liveTrailingMsg.id}:live-preamble`,
          messageId: liveTrailingMsg.id,
          gapIndex: 0,
          isTrailing: true,
          isLiveTail: true,
          text: cleaned.text,
          interactiveHtml: '',
          interactiveSource: '',
          localThought: liveLocalThought,
          roundKey: lastFrame.roundKey,
          roundTitle: lastFrame.roundTitle,
          primaryFrameIndex: lastFrame.index,
          stageLabel: '下一条回复实况展开',
        };
        proseSegments.push(liveSeg);
        lastFrame.proseItems.push({ seg: liveSeg, role: 'tail' });
      }
    }

    for (const seg of proseSegments) {
      if (!proseByRound.has(seg.roundKey)) proseByRound.set(seg.roundKey, []);
      proseByRound.get(seg.roundKey).push(seg);
    }

    for (const f of frames) {
      delete f._minBlock;
      delete f._maxBlock;
    }

    timeline.proseSegments = proseSegments;
    timeline.proseByRound = proseByRound;
    timeline.cotByMessage = cotByMessage;
    timeline.cotByRound = cotByRound;
    timeline.liveTrailingCot = liveTrailingCot;
    timeline.hasActiveThinking = hasActiveThinking;
    return timeline;
  }

  function splitPipeCells(row) {
    const out = [];
    let start = 0, depth = 0;
    for (let i = 0; i <= row.length; i++) {
      const ch = row[i];
      if (ch && /[（(\[【［]/.test(ch)) depth++;
      else if (ch && /[)）\]】］]/.test(ch)) depth = Math.max(0, depth - 1);
      if (i === row.length || (depth === 0 && (ch === '|' || ch === '｜'))) {
        const cell = row.slice(start, i).trim();
        if (cell) out.push(cell);
        start = i + 1;
      }
    }
    return out;
  }

  // 一维 + 二维双模空间辅助函数（与世界书 v1.7.8.2 / 行动选择器完全一致）
  function isqrt(s) {
    if (!(s > 0)) return 0;
    let d = Math.floor(Math.sqrt(s));
    while ((d + 1) * (d + 1) <= s) d++;
    while (d * d > s) d--;
    return d;
  }

  // 二维站位距离：S=0→D=0；S>0 时 (D-1)² < S ≤ D²（向上取整 ceil(√S)，D ≤ R ⟺ S ≤ R²）
  function distS(s) {
    if (!(s > 0)) return 0;
    const d = isqrt(s);
    return d * d === s ? d : d + 1;
  }

  function parseCoord2D(value) {
    if (value && typeof value === 'object' && !Array.isArray(value)) {
      const x = Number(value.x), y = Number(value.y);
      return Number.isSafeInteger(x) && Number.isSafeInteger(y) ? { x, y } : null;
    }
    if (typeof value !== 'string') return null;
    const m = /^\s*[（(\[【［]?\s*([+-]?\d+)\s*[,，]\s*([+-]?\d+)\s*[)）\]】］]?\s*$/.exec(value);
    if (!m) return null;
    const x = Number(m[1]), y = Number(m[2]);
    return Number.isSafeInteger(x) && Number.isSafeInteger(y) ? { x, y } : null;
  }

  function parseAnyPositionToken(raw) {
    const s = clean(raw).replace(/^位置\s*[:：]?\s*/, '');
    if (!s) return null;
    const c2 = parseCoord2D(s);
    if (c2) return { is2D: true, value: `${c2.x},${c2.y}`, x: c2.x, y: c2.y };
    const m1 = /^[\[【［]?\s*([+-]?\d+)\s*[\]】］]?$/.exec(s);
    if (m1 && Number.isSafeInteger(Number(m1[1]))) return { is2D: false, value: Number(m1[1]) };
    return null;
  }

  function parseFacing2D(raw) {
    const s = String(raw || '').trim().replace(/^(?:面向|方向|朝向)\s*[:：]?\s*/, '').replace(/^[\[【［(（]\s*|\s*[\]】］)）]$/g, '');
    if (/^(?:东|東|E|\+X|→|正向|正)$/i.test(s)) return 'E';
    if (/^(?:西|W|-X|←|负向|負向|负|負)$/i.test(s)) return 'W';
    if (/^(?:北|N|\+Y|↑)$/i.test(s)) return 'N';
    if (/^(?:南|S|-Y|↓)$/i.test(s)) return 'S';
    return null;
  }

  function fmtPos(p, prefix = '位置') {
    if (p === null || p === undefined) return '';
    const c = parseCoord2D(p);
    if (c) return `${prefix}(${c.x}, ${c.y})`;
    return `${prefix ? prefix + ' ' : ''}${p}`;
  }

  function fmtCoord(p) {
    if (p === null || p === undefined) return '';
    const c = parseCoord2D(p);
    return c ? `(${c.x}, ${c.y})` : String(p);
  }

  function fmtFacingArrow(dir) {
    if (dir === 1 || dir === 'E') return '→';
    if (dir === -1 || dir === 'W') return '←';
    if (dir === 'N') return '↑';
    if (dir === 'S') return '↓';
    return '';
  }

  function fmtFacingWord(dir) {
    if (dir === 1) return '正向';
    if (dir === -1) return '负向';
    return ({ E: '东', W: '西', N: '北', S: '南' })[dir] || '';
  }

  function project2D(cx, cy, x, y, dir) {
    const dx = x - cx, dy = y - cy;
    if (dir === 'E') return { f: dx, s: Math.abs(dy) };
    if (dir === 'W') return { f: -dx, s: Math.abs(dy) };
    if (dir === 'N') return { f: dy, s: Math.abs(dx) };
    if (dir === 'S') return { f: -dy, s: Math.abs(dx) };
    return { f: 0, s: 0 };
  }

  function isCellCoveredByRange2D(rg, x, y) {
    if (!rg) return false;
    if (rg.area2d) {
      const { cx, cy, r, shape, dir } = rg.area2d;
      const d = distS((x - cx) * (x - cx) + (y - cy) * (y - cy));
      if (d > r) return false;
      if (!shape || shape === '圆') return true;
      if (shape === '环') return d >= 1;
      if (!dir) return true;
      const { f, s } = project2D(cx, cy, x, y, dir);
      if (shape === '扇') return f >= 0;
      if (shape === '锥') return f >= s;
      if (shape === '线') return f >= 0 && f <= r && s === 0;
      return true;
    }
    if (Array.isArray(rg.rects2d) && rg.rects2d.length) {
      return rg.rects2d.some(([x1, x2, y1, y2]) => x >= x1 && x <= x2 && y >= y1 && y <= y2);
    }
    return false;
  }

  function defaultTrajCap(range) {
    const x = Number(range);
    if (!Number.isFinite(x) || x < 0) return null;
    const xi = Math.floor(x);
    return isqrt(2 * xi * xi);
  }

  // 二维奇数倍离散直线途经格（与世界书 v1.8.2 及行动选择器完全一致）
  function traceLineCells2D(from, to) {
    const a = parseCoord2D(from), b = parseCoord2D(to);
    if (!a || !b) return { cells: [], intermediate: [], corners: [], length: 0 };
    const dx = b.x - a.x, dy = b.y - a.y;
    const ax = Math.abs(dx), ay = Math.abs(dy);
    const sx = dx > 0 ? 1 : dx < 0 ? -1 : 0;
    const sy = dy > 0 ? 1 : dy < 0 ? -1 : 0;
    let x = a.x, y = a.y, ih = 0, iv = 0;
    const cells = [{ x, y }];
    const corners = [];
    while (ih < ax || iv < ay) {
      const hVal = ih < ax ? ay * (2 * ih + 1) : Infinity;
      const vVal = iv < ay ? ax * (2 * iv + 1) : Infinity;
      if (hVal < vVal) {
        x += sx; ih++;
        cells.push({ x, y });
      } else if (vVal < hVal) {
        y += sy; iv++;
        cells.push({ x, y });
      } else {
        corners.push({ from: { x, y }, to: { x: x + sx, y: y + sy }, sideA: { x: x + sx, y }, sideB: { x, y: y + sy } });
        x += sx; y += sy; ih++; iv++;
        cells.push({ x, y });
      }
    }
    return { cells, intermediate: cells.slice(1, -1), corners, length: ax + ay };
  }

  function tracePath2D(points) {
    const coords = (points || []).map(parseCoord2D).filter(Boolean);
    if (!coords.length) return { points: [], cells: [], intermediate: [], corners: [], totalLength: 0, segments: [] };
    if (coords.length === 1) return { points: coords, cells: [coords[0]], intermediate: [], corners: [], totalLength: 0, segments: [] };
    const cells = [coords[0]];
    const corners = [];
    const segments = [];
    let totalLength = 0;
    for (let i = 1; i < coords.length; i++) {
      const tr = traceLineCells2D(coords[i - 1], coords[i]);
      segments.push(tr.length);
      totalLength += tr.length;
      for (let j = 1; j < tr.cells.length; j++) cells.push(tr.cells[j]);
      corners.push(...tr.corners);
    }
    return { points: coords, cells, intermediate: cells.slice(1, -1), corners, totalLength, segments };
  }

  // 解析世界书 v1.8.2 条件输出行：| 轨迹: [直线/自由/无] (x0,y0)→...→(xn,yn)[, L=...=8 (≤Y9/超出Y7)][ → 沿途交互或受阻结果] |
  function parseTrajectoriesFromRows(rows, meta = {}) {
    const out = [];
    for (const row of rows || []) {
      for (const cell of splitPipeCells(row)) {
        const sp = splitFirstColon(cell);
        if (!sp) continue;
        const k = stripOuterBrackets(sp[0]);
        if (!/^(?:轨迹|軌跡)$/.test(k)) continue;
        const body = clean(sp[1]);
        if (!body) continue;
        const modeM = /^[\[【]?\s*(直线|直線|自由|无|無)(?:\s*[（(]\s*(\d+)\s*[)）])?\s*[\]】]?/.exec(body);
        const mode = !modeM ? 'straight'
          : modeM[1] === '自由' ? 'free'
            : /^(?:无|無)$/.test(modeM[1]) ? 'none'
              : 'straight';
        const modeCap = modeM && modeM[2] !== undefined ? Number(modeM[2]) : null;
        const afterMode = modeM ? body.slice(modeM[0].length).trim() : body;

        // 提取有序坐标链 (x0,y0)→(x1,y1)→...（在 ", L=" 或 "→ 非坐标说明" 处停止）
        const points = [];
        let cursor = 0;
        const firstCoord = /[（(]\s*([+-]?\d+)\s*[,，]\s*([+-]?\d+)\s*[)）]/.exec(afterMode);
        if (firstCoord) {
          points.push({ x: Number(firstCoord[1]), y: Number(firstCoord[2]) });
          cursor = firstCoord.index + firstCoord[0].length;
          while (cursor < afterMode.length) {
            const nextM = /^\s*(?:->|→)\s*[（(]\s*([+-]?\d+)\s*[,，]\s*([+-]?\d+)\s*[)）]/.exec(afterMode.slice(cursor));
            if (!nextM) break;
            points.push({ x: Number(nextM[1]), y: Number(nextM[2]) });
            cursor += nextM[0].length;
          }
        }
        const restAfterChain = afterMode.slice(cursor).trim();

        // 解析 L=... 与 (≤Y... / 超出Y...)
        let length = null;
        const lenEqAll = [...restAfterChain.matchAll(/\bL\s*=\s*([\d+\s]+(?:=\s*\d+)?)/gi)];
        if (lenEqAll.length) {
          const nums = lenEqAll[0][1].match(/\d+/g);
          if (nums && nums.length) length = Number(nums[nums.length - 1]);
        }
        if (length === null && points.length >= 2 && mode !== 'none') {
          length = tracePath2D(points).totalLength;
        }
        const capM = /[（(]\s*(≤|<=|超出)\s*Y\s*[\[【]?\s*(\d+)\s*[\]】]?\s*[)）]/i.exec(restAfterChain);
        const cap = capM ? Number(capM[2]) : modeCap;
        const overLimit = !!(capM && capM[1] === '超出') || /超出\s*Y/.test(restAfterChain);
        const blocked = /阻挡|阻擋|受阻|撞停|无法绕行|無法繞行/.test(restAfterChain);
        const noteM = /(?:->|→)\s*([^|｜]+)$/.exec(restAfterChain);
        const note = noteM ? clean(noteM[1]) : '';
        if (points.length < 2 && !note) continue;
        out.push({
          mode,
          points,
          length,
          cap,
          overLimit,
          blocked,
          note,
          role: meta.role || 'action',
          label: meta.label || (mode === 'free' ? '自由轨迹' : mode === 'none' ? '无轨迹' : '直线轨迹'),
          raw: body,
        });
      }
    }
    return out;
  }

  function range2DBoundingBox(rg) {
    if (!rg) return null;
    if (rg.area2d) {
      const { cx, cy, r } = rg.area2d;
      const ri = Math.floor(r);
      return { minX: cx - ri, maxX: cx + ri, minY: cy - ri, maxY: cy + ri };
    }
    if (Array.isArray(rg.rects2d) && rg.rects2d.length) {
      return {
        minX: Math.min(...rg.rects2d.map(b => b[0])),
        maxX: Math.max(...rg.rects2d.map(b => b[1])),
        minY: Math.min(...rg.rects2d.map(b => b[2])),
        maxY: Math.max(...rg.rects2d.map(b => b[3])),
      };
    }
    return null;
  }

  function extractZoneNameBeforeOpen(rawBefore) {
    const before = String(rawBefore || '').trimEnd();
    if (!before) return '';
    if (/[\]】］]$/.test(before)) {
      let bDepth = 0, openIdx = -1;
      for (let j = before.length - 1; j >= 0; j--) {
        if (/[\]】］]/.test(before[j])) bDepth++;
        else if (/[\[【［]/.test(before[j])) {
          bDepth--;
          if (bDepth === 0) { openIdx = j; break; }
        }
      }
      if (openIdx >= 0) {
        const inner = before.slice(openIdx + 1, before.length - 1).trim();
        let colonIdx = -1, cDepth = 0;
        for (let j = 0; j < inner.length; j++) {
          if (/[（(\[【［]/.test(inner[j])) cDepth++;
          else if (/[)）\]】］]/.test(inner[j])) cDepth = Math.max(0, cDepth - 1);
          else if (cDepth === 0 && (inner[j] === ':' || inner[j] === '：')) { colonIdx = j; break; }
        }
        if (colonIdx >= 0) {
          const left = stripOuterBrackets(inner.slice(0, colonIdx));
          const right = stripOuterBrackets(inner.slice(colonIdx + 1));
          if (/^(?:持续(?:性)?(?:区域|环境)|环境|区域|结界|领域)$/.test(left) && right) return right;
          if (left) return left;
        }
        const whole = stripOuterBrackets(inner);
        if (whole) return whole;
      }
    }
    let nameStart = 0, depth = 0;
    for (let j = before.length - 1; j >= 0; j--) {
      if (/[)）\]】］]/.test(before[j])) depth++;
      else if (/[（(\[【［]/.test(before[j])) {
        if (depth === 0) { nameStart = j + 1; break; }
        depth--;
      } else if (depth === 0 && /[|,:：，、;；]/.test(before[j])) {
        nameStart = j + 1;
        break;
      }
    }
    return stripOuterBrackets(before.slice(nameStart));
  }

  function extractRangeLabelFromPrefix(row, prefix, indexNum) {
    let lastPipe = -1, pDepth = 0;
    for (let j = 0; j < prefix.length; j++) {
      if (/[（(\[【［]/.test(prefix[j])) pDepth++;
      else if (/[)）\]】］]/.test(prefix[j])) pDepth = Math.max(0, pDepth - 1);
      else if (pDepth === 0 && (prefix[j] === '|' || prefix[j] === '｜')) lastPipe = j;
    }
    const localPrefix = prefix.slice(lastPipe + 1);
    const namedAreas = [...localPrefix.matchAll(/[（(]\s*释放者\s*[:：]/g)];
    let enclosingOpen = -1, openDepth = 0;
    for (let j = localPrefix.length - 1; j >= 0; j--) {
      if (/[)）]/.test(localPrefix[j])) openDepth++;
      else if (/[（(]/.test(localPrefix[j])) {
        if (openDepth === 0) { enclosingOpen = j; break; }
        openDepth--;
      }
    }
    const caster = prefix.match(/释放者\s*[:：]\s*([^|,，]+)/);
    const shape = prefix.match(/形状\s*[:：]\s*([^|]+)/);
    const type = localPrefix.match(/类型\s*[:：]\s*([^|]+)/);
    let label;
    if (namedAreas.length) {
      const nameEnd = namedAreas[namedAreas.length - 1].index;
      label = extractZoneNameBeforeOpen(localPrefix.slice(0, nameEnd));
    } else if (enclosingOpen > 0) {
      label = extractZoneNameBeforeOpen(localPrefix.slice(0, enclosingOpen));
      if (/^(?:全场|原地|目标处|指定位置)?(?:生成|创造|展开|布下|张开|释放|施加|形成).*(?:环境|区域|结界|领域|力场)$/.test(label)) {
        const innerFirst = splitTopLevel(localPrefix.slice(enclosingOpen + 1), /[,，;；]/)[0];
        if (innerFirst && !/[:：]|覆[盖蓋][区區][间間域]/.test(innerFirst)) {
          label = stripOuterBrackets(innerFirst);
        }
      }
    } else if (/范围攻击覆盖区[间間域]/.test(row)) {
      label = '本次范围攻击覆盖';
    } else if (/范围动作覆盖区[间間域]/.test(row)) {
      label = '本次范围动作覆盖';
    } else {
      const leadColon = localPrefix.match(/^\s*([^|:：]+?)\s*[:：]\s*$/);
      if (leadColon && !/^(?:环境|環境|持续性区域|持續性區域|持续性区域\/环境|效果|其它效果)$/.test(stripOuterBrackets(leadColon[1]))) {
        label = stripOuterBrackets(leadColon[1]);
      } else {
        const parts = [];
        if (caster) parts.push(stripOuterBrackets(caster[1].replace(/[（(]\s*位置[\s\S]*$/, '')));
        if (shape || (type && !/^(?:标准|標準|突袭|遭遇)/.test(type[1].trim()))) {
          parts.push(stripOuterBrackets((shape || type)[1]));
        }
        label = parts.join(' · ') || `范围 ${indexNum}`;
      }
    }
    return { label, type, shape };
  }

  function parseShapeAndDir2D(rawSpec, fallbackShapeText = '', rowText = '') {
    const combined = `${rawSpec || ''} ${fallbackShapeText || ''}`;
    const shapeM = combined.match(/(圆|环|扇|锥|线)/);
    const shape = shapeM ? shapeM[1] : null;
    let dir = null;
    if (shape && shape !== '圆' && shape !== '环') {
      const dirM = combined.match(/(?:[·/／\s(（\[【]|面向|朝向|方向)\s*(东|東|西|南|北|\+X|-X|\+Y|-Y)\b/i)
        || combined.match(/(东|東|西|南|北|\+X|-X|\+Y|-Y)/i)
        || String(rowText || '').match(/面向\s*[:：]?\s*[\[【(（]?\s*(东|東|西|南|北|\+X|-X|\+Y|-Y)/i);
      if (dirM) dir = parseFacing2D(dirM[1]);
    }
    return { shape, dir };
  }

  function classifyLocalEdgeKind(name, effect) {
    const nm = String(name || ''), ef = String(effect || ''), full = nm + ' ' + ef;
    const closedRe = /(?:未开启|未打开|不可通行|开启时|满足条件|关闭|闭合|紧闭|锁定|上锁|封死|阻断通行|阻挡通行)/;
    const openRe = /(?:已开启|已打开|已破损|已打破|已打通|开启|打开|敞开|洞开|打破|击碎|破损|摧毁|打通|可通行\s*[:：]?\s*是)/;
    if (openRe.test(full) && !closedRe.test(ef)) return 'open';
    if (/(?:窗|栏杆|欄杆|栅栏|柵欄|铁栏|护栏|透明门|允许(?:视线|投射)|可视\s*[:：]?\s*是)/.test(full)) return 'window';
    if (/(?:门|門|闸|閘)/.test(nm)) return 'door';
    return 'wall';
  }

  function parseLocalSpatialFromRows(rows) {
    const terrains = [];
    const edges = [];
    const seenT = new Set();
    const edgeByKey = new Map();
    const SKIP_NAMES = /^(?:位置|中心|坐标|坐標|起点|终点|落点|范围中心|释放者|坐标范围|坐標範圍|覆盖区域|覆盖范围|覆盖区间|外接框|剩余|环境|環境|效果|类型|類型|状态|狀態|说明|說明)$/;
    const atomSrc =
      '(?:' +
        '[（(]\\s*[Xx]?\\s*[+-]?\\d+\\s*[,，]\\s*[Yy]?\\s*[+-]?\\d+\\s*[)）]\\s*(?:↔|<->|⇄|⟷)\\s*[（(]\\s*[Xx]?\\s*[+-]?\\d+\\s*[,，]\\s*[Yy]?\\s*[+-]?\\d+\\s*[)）]' +
      '|' +
        '[\\[【]\\s*[Xx]?\\s*[+-]?\\d+(?:\\s*[~～至]\\s*[+-]?\\d+)?\\s*[,，]\\s*[Yy]?\\s*[+-]?\\d+(?:\\s*[~～至]\\s*[+-]?\\d+)?\\s*[\\]】](?:\\s*[东東西南北])?' +
      '|' +
        '[（(]\\s*[Xx]?\\s*[+-]?\\d+\\s*[~～至]\\s*[+-]?\\d+\\s*[,，]\\s*[Yy]?\\s*[+-]?\\d+(?:\\s*[~～至]\\s*[+-]?\\d+)?\\s*[)）](?:\\s*[东東西南北])?' +
      '|' +
        '[（(]\\s*[Xx]?\\s*[+-]?\\d+(?:\\s*[~～至]\\s*[+-]?\\d+)?\\s*[,，]\\s*[Yy]?\\s*[+-]?\\d+\\s*[~～至]\\s*[+-]?\\d+\\s*[)）](?:\\s*[东東西南北])?' +
      '|' +
        '[（(]\\s*[Xx]?\\s*[+-]?\\d+\\s*[,，]\\s*[Yy]?\\s*[+-]?\\d+\\s*[)）](?:\\s*[东東西南北])?' +
      ')';
    const groupRe = new RegExp(
      '([^\\[\\]【】()（）,，;；:：|｜、\\s][^\\[\\]【】()（）,，;；:：|｜、]{0,22}?)(?:\\s*[:：])?\\s*' +
      '(' + atomSrc + '(?:\\s*(?:、|∪|\\+)\\s*' + atomSrc + ')*)' +
      '(?:\\s*[（(]([^()（）\\[\\]【】]{1,24})[)）])?' +
      '(?:\\s*[:：]\\s*([^\\[\\]【】()（）,，;；|｜]+))?',
      'g'
    );
    const singleAtomRe = new RegExp(atomSrc, 'g');
    const sideOf = ch => ch === '北' ? 'N' : ch === '南' ? 'S' : (ch === '东' || ch === '東') ? 'E' : ch === '西' ? 'W' : null;
    const addEdge = (orient, x, y, name, effect, kind, specLabel) => {
      const key = (orient === 'h' ? 'H:' : 'V:') + x + ',' + y;
      edgeByKey.set(key, { key, orient, x, y, name, effect, kind, specLabel });
    };
    for (const row of rows) {
      const envMatch = String(row || '').match(/(?:^|[|｜])\s*[环環]境\s*[:：]\s*([^|｜\r\n]*)/);
      if (!envMatch) continue;
      const envText = envMatch[1];
      for (const gm of envText.matchAll(groupRe)) {
        const name = stripOuterBrackets(gm[1]);
        if (!name || SKIP_NAMES.test(name)) continue;
        const effect = [clean(gm[3] || ''), clean(gm[4] || '')].filter(Boolean).join(' · ');
        for (const am of gm[2].matchAll(singleAtomRe)) {
          const tok = am[0].trim();
          const pairM = tok.match(/^[（(]\s*[Xx]?\s*([+-]?\d+)\s*[,，]\s*[Yy]?\s*([+-]?\d+)\s*[)）]\s*(?:↔|<->|⇄|⟷)\s*[（(]\s*[Xx]?\s*([+-]?\d+)\s*[,，]\s*[Yy]?\s*([+-]?\d+)\s*[)）]$/);
          if (pairM) {
            const x1 = Number(pairM[1]), y1 = Number(pairM[2]), x2 = Number(pairM[3]), y2 = Number(pairM[4]);
            if (![x1, y1, x2, y2].every(Number.isSafeInteger) || Math.abs(x1 - x2) + Math.abs(y1 - y2) !== 1) continue;
            const kind = classifyLocalEdgeKind(name, effect);
            const specLabel = '(' + x1 + ',' + y1 + ')↔(' + x2 + ',' + y2 + ')';
            if (x1 === x2) addEdge('h', x1, Math.min(y1, y2), name, effect, kind, specLabel);
            else addEdge('v', Math.min(x1, x2), y1, name, effect, kind, specLabel);
            continue;
          }
          const rsM = tok.match(/^([\[【(（])\s*([Xx])?\s*([+-]?\d+)(?:\s*[~～至]\s*([+-]?\d+))?\s*[,，]\s*([Yy])?\s*([+-]?\d+)(?:\s*[~～至]\s*([+-]?\d+))?\s*[\]】)）]\s*([东東西南北])?$/);
          if (!rsM) continue;
          const isSq = rsM[1] === '[' || rsM[1] === '【';
          const hasRangeOrAxis = rsM[4] != null || rsM[7] != null || !!rsM[2] || !!rsM[5] || !!rsM[8];
          if (isSq && !hasRangeOrAxis) continue;
          const rawX1 = Number(rsM[3]), rawX2 = rsM[4] != null ? Number(rsM[4]) : rawX1;
          const rawY1 = Number(rsM[6]), rawY2 = rsM[7] != null ? Number(rsM[7]) : rawY1;
          if (![rawX1, rawX2, rawY1, rawY2].every(Number.isSafeInteger)) continue;
          const minX = Math.min(rawX1, rawX2), maxX = Math.max(rawX1, rawX2);
          const minY = Math.min(rawY1, rawY2), maxY = Math.max(rawY1, rawY2);
          const sideDir = rsM[8] ? sideOf(rsM[8]) : null;
          if (sideDir) {
            if ((maxX - minX + 1) * (maxY - minY + 1) > 256) continue;
            const kind = classifyLocalEdgeKind(name, effect);
            const specLabel = (minX === maxX && minY === maxY ? ('(' + minX + ',' + minY + ')') : ('[' + minX + '~' + maxX + ',' + minY + '~' + maxY + ']')) + rsM[8];
            for (let cx = minX; cx <= maxX; cx++) {
              for (let cy = minY; cy <= maxY; cy++) {
                if (sideDir === 'N') addEdge('h', cx, cy, name, effect, kind, specLabel);
                else if (sideDir === 'S') addEdge('h', cx, cy - 1, name, effect, kind, specLabel);
                else if (sideDir === 'E') addEdge('v', cx, cy, name, effect, kind, specLabel);
                else if (sideDir === 'W') addEdge('v', cx - 1, cy, name, effect, kind, specLabel);
              }
            }
          } else {
            const tKey = name + ':' + minX + '~' + maxX + ',' + minY + '~' + maxY;
            if (seenT.has(tKey)) continue;
            seenT.add(tKey);
            terrains.push({ name, minX, maxX, minY, maxY, effect });
          }
        }
      }
    }
    edges.push(...edgeByKey.values());
    return { terrains, edges };
  }

  function parseLocalTerrainsFromRows(rows) {
    return parseLocalSpatialFromRows(rows).terrains;
  }

  // 与正则 DLC1.7.9.1 完全一致的位置轴解析器（支持一维 位置X 与二维 位置(X, Y)）
  function parseAxisUnitsFromRow(row) {
    const field = row.match(/位置[轴軸]\s*[:：]\s*([^|｜]*)/);
    if (!field) return [];
    const text = AxisNames.expand(field[1]);
    const pattern = /[（(]\s*位置\s*[:：]?\s*(?:[（(\[【［]\s*([+-]?\d+)\s*[,，]\s*([+-]?\d+)\s*[)）\]】］]|[\[【［]?\s*([+-]?\d+)\s*[\]】］]?)\s*(?=[,，;；)）])/g;
    const units = [];
    let end = 0;
    for (const match of text.matchAll(pattern)) {
      if (match.index < end) continue;
      let depth = 1, close = match.index + match[0].length;
      for (; close < text.length; close++) {
        if (/[（(]/.test(text[close])) depth++;
        else if (/[)）]/.test(text[close]) && --depth === 0) break;
      }
      if (depth !== 0) continue;
      const markedName = stripOuterBrackets(text.slice(end, match.index).replace(/^\s*(?:[—–－]+|->|→|[,，;；/／])?\s*/, ''));
      const details = text.slice(match.index + match[0].length, close);
      end = close + 1;
      const meta = parseUnitMeta(markedName);
      const is2D = match[1] !== undefined && match[2] !== undefined;
      if (!meta.fullName) continue;
      if (is2D && (!Number.isSafeInteger(Number(match[1])) || !Number.isSafeInteger(Number(match[2])))) continue;
      if (!is2D && !Number.isSafeInteger(Number(match[3]))) continue;
      const parts = splitTopLevel(details, /[,，;；]/);
      let direction = null;
      const notes = [];
      for (const part of parts) {
        if (is2D) {
          const f2 = /^面向\s*[:：]?\s*[\[【［(（]?\s*(东|東|西|南|北|\+X|-X|\+Y|-Y|E|W|N|S|→|←|↑|↓|正向|负向|負向)\s*[\]】］)）]?\s*$/i.exec(part);
          if (f2) { direction = parseFacing2D(f2[1]); continue; }
        }
        const facing = /^面向\s*[:：]?\s*[\[【［]?\s*(正向|负向|負向|正|负|負|→|←|\+|-)\s*[\]】］]?\s*$/.exec(part);
        if (facing) direction = is2D ? (/^(负|負|←|-)/.test(facing[1]) ? 'W' : 'E') : (/^(负|負|←|-)/.test(facing[1]) ? -1 : 1);
        else notes.push(part);
      }
      units.push({
        ...meta,
        position: is2D ? `${Number(match[1])},${Number(match[2])}` : Number(match[3]),
        is2D,
        direction,
        notes,
      });
    }
    return units;
  }

  function parseAxisBoundsFromRows(rows) {
    for (const row of rows) {
      const field = row.match(/坐[标標][范範][围圍]\s*[:：]\s*([^|｜\r\n]*)/);
      if (!field) continue;
      const seg = field[1];
      const m2 = seg.match(/[\[【(（]?\s*[Xx]?\s*([+-]?\d+)(?:\s*(?:~|～|至|—|–|-)\s*([+-]?\d+))?\s*[,，;；/／]\s*[Yy]?\s*([+-]?\d+)(?:\s*(?:~|～|至|—|–|-)\s*([+-]?\d+))?\s*[\]】)）]?/);
      if (m2 && (m2[2] != null || m2[4] != null || /[Xx].*[,，;；/／]\s*[Yy]/.test(m2[0]))) {
        const x1 = Number(m2[1]), x2 = m2[2] != null ? Number(m2[2]) : x1;
        const y1 = Number(m2[3]), y2 = m2[4] != null ? Number(m2[4]) : y1;
        if ([x1, x2, y1, y2].every(Number.isSafeInteger)) {
          return { is2D: true, minX: Math.min(x1, x2), maxX: Math.max(x1, x2), minY: Math.min(y1, y2), maxY: Math.max(y1, y2) };
        }
      }
      const m1 = seg.match(/[\[【(（]?\s*([+-]?\d+)\s*(?:~|～|,|，|至|—|–|-)\s*([+-]?\d+)\s*[\]】)）]?/);
      if (m1) {
        const min = Number(m1[1]), max = Number(m1[2]);
        if (Number.isSafeInteger(min) && Number.isSafeInteger(max) && min <= max) return { min, max };
      }
    }
    return null;
  }

  function parseAxisRangesFromRows(rows, defaultKind = 'auto') {
    const result = [];
    for (const row of rows) {
      // A. 二维覆盖区域：覆盖区域(中心(Xc, Yc), R=[R], [圆/环/扇·方向/锥·方向/线·方向]) 或 覆盖区域[X1~X2, Y1~Y2]
      const markers2D = [...row.matchAll(/覆[盖蓋][区區]域\s*[:：]?\s*/g)];
      for (let i = 0; i < markers2D.length; i++) {
        // 若同一区域行写有 "覆盖区域(旧) -> 覆盖区域(新)"，跳过箭头前的旧区域，只取箭头后的新区域
        const marker = markers2D[i];
        const start = marker.index + marker[0].length;
        const nextIdx = i + 1 < markers2D.length ? markers2D[i + 1].index : undefined;
        const between = nextIdx !== undefined ? row.slice(start, nextIdx) : '';
        if (nextIdx !== undefined && /^\s*(?:[（(][^)）]*[)）](?:\s*[（(][^)）]*[)）])?|[\[【][^\]】]*[\]】])\s*(?:->|→)\s*$/.test(between)) {
          continue;
        }
        const tail = row.slice(start, nextIdx);
        let prefixIdx = marker.index;
        const arrowBack = row.slice(0, marker.index).match(/^(.*?)覆[盖蓋][区區]域\s*[:：]?\s*(?:[（(][^)）]*[)）]|[\[【][^\]】]*[\]】])\s*(?:->|→)\s*$/);
        if (arrowBack) prefixIdx = arrowBack[1].length;
        const prefix = row.slice(0, prefixIdx);

        // 1) 圆/环/扇/锥/线 形状覆盖区域
        const areaM = tail.match(/^\s*[（(]\s*(?:中心\s*[:：]?\s*)?[（(\[【]\s*([+-]?\d+)\s*[,，]\s*([+-]?\d+)\s*[)）\]】]\s*[,，;；]\s*(?:R\s*[=＝:：]\s*)?[\[【]?\s*(\d+(?:\.\d+)?)\s*[\]】]?(?:\s*[,，;；]\s*([^)）]+))?\s*[)）]/i);
        if (areaM) {
          const cx = Number(areaM[1]), cy = Number(areaM[2]), r = Number(areaM[3]);
          if (Number.isSafeInteger(cx) && Number.isSafeInteger(cy) && Number.isFinite(r) && r >= 0) {
            const { label, type, shape: rowShape } = extractRangeLabelFromPrefix(row, prefix, result.length + 1);
            const { shape, dir } = parseShapeAndDir2D(areaM[4] || '', rowShape ? rowShape[1] : '', row);
            const remaining = tail.match(/剩[余餘]\s*(?:回合\s*[:：]?\s*)?[\[【]?\s*(\d+)\s*[\]】]?\s*(?:回合)?|(?:[,，;；]\s*(?:持续\s*)?[\[【]?\s*(\d+)\s*[\]】]?\s*回合)/);
            const turns = remaining ? Number(remaining[1] ?? remaining[2]) : null;
            const isPersistent = defaultKind === 'persistent'
              || /持续性[区區]域|^\|?\s*环境\s*[:：]|持续性[区區]域\/[环環]境\s*[:：]/.test(row)
              || (type && /持续/.test(type[1]))
              || turns !== null;
            const dirTxt = dir ? `·${fmtFacingWord(dir)}` : '';
            const summary2d = `中心(${cx}, ${cy}) · R=${r}${shape ? ` · ${shape}${dirTxt}` : ''}`;
            result.push({ is2D: true, label, area2d: { cx, cy, r, shape: shape || '圆', dir }, intervals: [], summary2d, turns, persistent: isPersistent });
            continue;
          }
        }

        // 2) 矩形覆盖区域：[X1~X2, Y1~Y2]（支持 ∪ 并集）
        let restRect = tail;
        const rects2d = [];
        const rectPat = /^\s*[\[【(（]\s*([+-]?\d+)\s*[~～至]\s*([+-]?\d+)\s*[,，]\s*([+-]?\d+)\s*[~～至]\s*([+-]?\d+)\s*[\]】)）]/;
        let rm = restRect.match(rectPat);
        while (rm) {
          const x1 = Number(rm[1]), x2 = Number(rm[2]), y1 = Number(rm[3]), y2 = Number(rm[4]);
          if ([x1, x2, y1, y2].every(Number.isSafeInteger)) {
            rects2d.push([Math.min(x1, x2), Math.max(x1, x2), Math.min(y1, y2), Math.max(y1, y2)]);
          }
          restRect = restRect.slice(rm[0].length);
          const union = restRect.match(/^\s*(?:∪|[Uu]|、|\+)\s*/);
          if (union) restRect = restRect.slice(union[0].length);
          rm = union ? restRect.match(rectPat) : null;
        }
        if (rects2d.length) {
          const { label, type } = extractRangeLabelFromPrefix(row, prefix, result.length + 1);
          const remaining = tail.match(/剩[余餘]\s*(?:回合\s*[:：]?\s*)?[\[【]?\s*(\d+)\s*[\]】]?\s*(?:回合)?|(?:[,，;；]\s*(?:持续\s*)?[\[【]?\s*(\d+)\s*[\]】]?\s*回合)/);
          const turns = remaining ? Number(remaining[1] ?? remaining[2]) : null;
          const isPersistent = defaultKind === 'persistent'
            || /持续性[区區]域|^\|?\s*环境\s*[:：]|持续性[区區]域\/[环環]境\s*[:：]/.test(row)
            || (type && /持续/.test(type[1]))
            || turns !== null;
          const summary2d = rects2d.map(([x1, x2, y1, y2]) => `[${x1}~${x2}, ${y1}~${y2}]`).join(' ∪ ');
          result.push({ is2D: true, label, rects2d, intervals: [], summary2d, turns, persistent: isPersistent });
        }
      }

      // B. 一维覆盖区间（兼容 覆盖区间 / 覆盖范围）
      const markers = [...row.matchAll(/覆[盖蓋](?:[区區][间間]|[范範][围圍])\s*[:：]?\s*/g)];
      for (let i = 0; i < markers.length; i++) {
        const marker = markers[i];
        const start = marker.index + marker[0].length;
        const tail = row.slice(start, i + 1 < markers.length ? markers[i + 1].index : undefined);
        let rest = tail;
        const intervals = [];
        const intervalPattern = /^\s*[\[【(（]\s*([+-]?\d+)\s*[,，~～至]\s*([+-]?\d+)\s*[\]】)）]/;
        let interval = rest.match(intervalPattern);
        while (interval) {
          const low = Number(interval[1]), high = Number(interval[2]);
          if (Number.isSafeInteger(low) && Number.isSafeInteger(high) && low <= high) intervals.push([low, high]);
          rest = rest.slice(interval[0].length);
          const union = rest.match(/^\s*(?:∪|[Uu]|、|\+)\s*/);
          if (union) rest = rest.slice(union[0].length);
          interval = union ? rest.match(intervalPattern) : null;
        }
        if (!intervals.length) continue;
        const prefix = row.slice(0, marker.index);
        const { label, type } = extractRangeLabelFromPrefix(row, prefix, result.length + 1);
        const remaining = tail.match(/剩[余餘]\s*(?:回合\s*[:：]?\s*)?[\[【]?\s*(\d+)\s*[\]】]?\s*(?:回合)?|(?:[,，;；]\s*(?:持续\s*)?[\[【]?\s*(\d+)\s*[\]】]?\s*回合)/);
        const turns = remaining ? Number(remaining[1] ?? remaining[2]) : null;
        const isPersistent = defaultKind === 'persistent'
          || /持续性[区區]域|^环境\s*[:：]|^持续性[区區]域\/[环環]境\s*[:：]/.test(row)
          || (type && /持续/.test(type[1]))
          || turns !== null;
        result.push({ label, intervals, turns, persistent: isPersistent });
      }
    }
    return result;
  }

  function parseFiveStats(text) {
    const map = [
      ['力', /(?:^|[\s|｜,，;；/／\[【(（])(?:力量|力)\s*[:：=]?\s*[\[【]?\s*([+-]?\d+(?:\.\d+)?)\s*[\]】]?/],
      ['敏', /(?:^|[\s|｜,，;；/／\[【(（])(?:敏捷|敏)\s*[:：=]?\s*[\[【]?\s*([+-]?\d+(?:\.\d+)?)\s*[\]】]?/],
      ['体', /(?:^|[\s|｜,，;；/／\[【(（])(?:体质|體質|体|體)\s*[:：=]?\s*[\[【]?\s*([+-]?\d+(?:\.\d+)?)\s*[\]】]?/],
      ['智', /(?:^|[\s|｜,，;；/／\[【(（])(?:智力|智)\s*[:：=]?\s*[\[【]?\s*([+-]?\d+(?:\.\d+)?)\s*[\]】]?/],
      ['精', /(?:^|[\s|｜,，;；/／\[【(（])(?:精神|精)\s*[:：=]?\s*[\[【]?\s*([+-]?\d+(?:\.\d+)?)\s*[\]】]?/],
    ];
    const out = {};
    let hitCount = 0;
    for (const [k, re] of map) {
      const m = re.exec(text);
      if (m) {
        out[k] = Number(m[1]);
        hitCount++;
      }
    }
    // 协议中五维属性成组出现，至少命中 3 项才认定为五维属性组，防止“本体2/主力1/精力10”等普通词误判为单位行
    return hitCount >= 3 ? out : null;
  }

  function parseStatusList(rawText) {
    const t = clean(rawText);
    if (!t || /^(?:无|無|暂无|暫無|无异常|無異常|-|—|none)$/i.test(t)) return [];
    const items = splitTopLevel(t, /[,，、;；]/);
    const list = [];
    for (const item of items) {
      const s = stripOuterBrackets(item);
      if (!s || /^(?:无|無|暂无|暫無|无异常|無異常|-|—)$/i.test(s)) continue;
      const parenIdx = s.search(/[（(]/);
      const name = (parenIdx > 0 ? s.slice(0, parenIdx) : s).trim();
      const detail = parenIdx > 0 ? s.slice(parenIdx).replace(/^[（(]|[)）]$/g, '').trim() : '';
      const turnMatch = s.match(/(?:(?:剩[余餘]|持续|持續)\s*|[（(,，\s])[\[【]?\s*(\d+)\s*[\]】]?\s*回合/);
      const stackMatch = s.match(/(?:层数|層數)\s*[\[【]?\s*(\d+)\s*[\]】]?|[x×](\d+)\s*层?/i);
      list.push({
        name: name || s,
        detail,
        turns: turnMatch ? Number(turnMatch[1]) : null,
        stacks: stackMatch ? Number(stackMatch[1] || stackMatch[2]) : null,
        raw: s,
      });
    }
    return list;
  }

  function makeResObj(cur, max, pctOverride = null) {
    const c = Number(cur), m = Number(max);
    if (!Number.isFinite(c) || !Number.isFinite(m)) return null;
    const pct = pctOverride != null && Number.isFinite(Number(pctOverride))
      ? Math.round(Number(pctOverride))
      : (m > 0 ? Math.round(c / m * 100) : 0);
    const ratio = m > 0 ? Math.max(0, Math.min(100, c / m * 100)) : 0;
    return { current: Number(c.toFixed(2)), max: Number(m.toFixed(2)), pct, ratio, symbolic: null };
  }

  function parseResourcesFromText(rawRest) {
    const found = {};
    let rest = rawRest;
    // 先提取符号资源（如 HP λ-a/α-t(β-m%)），避免其内部数字片段被普通数字正则误读
    if (typeof SymbolicResources === 'object' && SymbolicResources.pattern) {
      rest = rawRest.replace(SymbolicResources.pattern, (all, type, amt, pctText) => {
        const ps = amt.split('/').map(s => s.trim());
        const pc = pctText.replace(/[（()）%\s]/g, '');
        if (ps.length === 2 && /^\d+(?:\.\d+)?$/.test(ps[0]) && /^\d+(?:\.\d+)?$/.test(ps[1]) && /^\d+(?:\.\d+)?$/.test(pc)) {
          return all;
        }
        const kind = type.toUpperCase();
        found[kind] = { current: null, max: null, pct: null, ratio: 0, symbolic: `${amt.trim()}${pctText.trim()}` };
        return '';
      });
    }
    const resPattern = /\b(HP|MP|SP)\s*[:：=]?\s*[\[【［]?\s*(\d+(?:\.\d+)?)\s*\/\s*[\[【［]?\s*(\d+(?:\.\d+)?)\s*[\]】］]?(?:\s*[（(]\s*(\d+(?:\.\d+)?)\s*%\s*[)）])?\s*[\]】］]?/gi;
    for (const m of rest.matchAll(resPattern)) {
      const kind = m[1].toUpperCase();
      const obj = makeResObj(m[2], m[3], m[4]);
      if (obj) found[kind] = obj;
    }
    return Object.keys(found).length ? found : null;
  }

  // 将回合内相邻附属阶段合并为“有效演出步”
  function groupRoundStages(round) {
    const stages = round.stages || [];
    const groups = [];
    for (let i = 0; i < stages.length; i++) {
      const st = stages[i];
      const base = st.baseTitle;

      // 1. {站位与距离} 自动吸收紧随其后的 {范围参考}
      if (base === '站位与距离') {
        const bundled = [st];
        while (i + 1 < stages.length && stages[i + 1].baseTitle === '范围参考') {
          bundled.push(stages[++i]);
        }
        groups.push({ primary: st, stages: bundled, round });
        continue;
      }

      // 2. {攻击行动} 自动吸收紧随其后的 {伤害基准计算} 与 {结算清单}
      if (base === '攻击行动') {
        const bundled = [st];
        while (i + 1 < stages.length && (stages[i + 1].baseTitle === '伤害基准计算' || stages[i + 1].baseTitle === '结算清单')) {
          bundled.push(stages[++i]);
        }
        groups.push({ primary: st, stages: bundled, round });
        continue;
      }

      // 3. {状态维护} 若紧邻 {回合结束}，合并入 {回合结束} 同步展示状态到期与回合末面板
      if (base === '状态维护' && i + 1 < stages.length && stages[i + 1].baseTitle === '回合结束') {
        const endStage = stages[++i];
        groups.push({ primary: endStage, stages: [st, endStage], round });
        continue;
      }

      // 4. 战前准备中 {战前资源推演} 若紧邻 {资源总结}，合并为战前资源步
      if (round.kind === 'preparation' && base === '战前资源推演' && i + 1 < stages.length && stages[i + 1].baseTitle === '资源总结') {
        const sumStage = stages[++i];
        groups.push({ primary: sumStage, stages: [st, sumStage], round });
        continue;
      }

      groups.push({ primary: st, stages: [st], round });
    }
    return groups;
  }

  function cloneUnitState(u) {
    return {
      id: u.id,
      canonKey: u.canonKey,
      name: u.name,
      fullName: u.fullName,
      faction: u.faction,
      mc: u.mc,
      count: u.count,
      position: u.position,
      direction: u.direction,
      onAxis: u.onAxis,
      notes: [...(u.notes || [])],
      HP: u.HP ? { ...u.HP } : null,
      MP: u.MP ? { ...u.MP } : null,
      SP: u.SP ? { ...u.SP } : null,
      stats: u.stats ? { ...u.stats } : null,
      statuses: (u.statuses || []).map(s => ({ ...s })),
      order: u.order,
    };
  }

  function fmtNum(n) {
    if (n == null || !Number.isFinite(n)) return '';
    return Number.isInteger(n) ? String(n) : String(Number(n.toFixed(2)));
  }

  function fmtSigned(n) {
    if (!n || !Number.isFinite(n)) return '';
    const v = Number(n.toFixed(2));
    if (v === 0) return '';
    return (v > 0 ? '+' : '') + fmtNum(v);
  }

  function buildBattleTimeline(battle, getBody, options = {}) {
    if (!battle || !Array.isArray(battle.rounds) || !battle.rounds.length) {
      return { battleKey: battle?.key || '', frames: [], roundAnchors: [], stageToFrame: new Map(), proseSegments: [], proseByRound: new Map(), hasActiveThinking: false, stateSignature: '' };
    }
    const streamingStageKeys = options.streamingStageKeys instanceof Set ? options.streamingStageKeys : null;
    const isTailStage = st => !!(streamingStageKeys && streamingStageKeys.has(st.key));

    // 单位注册表与模糊匹配
    const unitMap = new Map();
    let unitSeq = 0;

    // 预设来自 battle.combatants 的阵营知识
    const knownSides = new Map();
    const knownBaseSides = new Map();
    for (const c of battle.combatants || []) {
      const m = parseUnitMeta(c.name);
      if (c.side && m.canonKey) {
        knownSides.set(m.canonKey, c.side);
        const b = AxisNames.base(m.canonKey);
        if (b && !knownBaseSides.has(b)) knownBaseSides.set(b, c.side);
        else if (b && knownBaseSides.get(b) !== c.side) knownBaseSides.set(b, null);
      }
    }

    function findUnit(rawName) {
      const meta = parseUnitMeta(rawName);
      if (!meta.canonKey || NON_UNIT_KEYS.test(meta.name)) return null;
      if (unitMap.has(meta.canonKey)) return unitMap.get(meta.canonKey);
      const base = AxisNames.base(meta.canonKey);
      if (base) {
        const candidates = [...unitMap.values()].filter(u => AxisNames.base(u.canonKey) === base);
        if (candidates.length === 1) return candidates[0];
      }
      return null;
    }

    function ensureUnit(rawName) {
      const meta = parseUnitMeta(rawName);
      if (!meta.canonKey || NON_UNIT_KEYS.test(meta.name)) return null;
      let u = findUnit(rawName);
      if (!u) {
        const base = AxisNames.base(meta.canonKey);
        const inferredSide = meta.faction || knownSides.get(meta.canonKey) || (base ? knownBaseSides.get(base) : null) || null;
        u = {
          id: 'u' + (++unitSeq),
          canonKey: meta.canonKey,
          name: meta.name,
          fullName: meta.fullName,
          faction: inferredSide,
          mc: meta.mc,
          count: meta.count,
          position: null,
          direction: null,
          onAxis: false,
          notes: [],
          HP: null,
          MP: null,
          SP: null,
          stats: null,
          statuses: [],
          order: unitSeq,
        };
        unitMap.set(meta.canonKey, u);
      } else {
        if (meta.faction && !u.faction) u.faction = meta.faction;
        if (meta.mc !== null) u.mc = meta.mc;
        if (meta.count !== null) {
          u.count = meta.count;
          u.fullName = meta.fullName;
        } else if (meta.fullName.length > u.fullName.length && !/\d+\/\d+/.test(u.fullName)) {
          u.fullName = meta.fullName;
        }
      }
      return u;
    }

    function updateUnitResource(u, kind, nextValueOrObj) {
      if (!u) return;
      const prev = u[kind];
      if (typeof nextValueOrObj === 'object' && nextValueOrObj !== null) {
        u[kind] = { ...nextValueOrObj };
        return;
      }
      const nextCur = Math.max(0, Number(nextValueOrObj));
      if (!Number.isFinite(nextCur)) return;
      const max = prev && Number.isFinite(prev.max) ? prev.max : nextCur;
      u[kind] = makeResObj(nextCur, max);
    }

    function upsertStatus(u, stObj, stepStatusLog) {
      if (!u || !stObj || !stObj.name) return;
      const key = stObj.name.replace(/\s+/g, '');
      const idx = u.statuses.findIndex(s => s.name.replace(/\s+/g, '') === key);
      if (idx >= 0) {
        const prev = u.statuses[idx];
        u.statuses[idx] = {
          ...prev,
          detail: stObj.detail || prev.detail,
          turns: stObj.turns !== null ? stObj.turns : prev.turns,
          stacks: stObj.stacks !== null ? stObj.stacks : prev.stacks,
        };
        stepStatusLog.push({ unitId: u.id, type: 'updated', name: stObj.name, turns: u.statuses[idx].turns });
      } else {
        u.statuses.push({ ...stObj });
        stepStatusLog.push({ unitId: u.id, type: 'added', name: stObj.name, turns: stObj.turns });
      }
    }

    function removeStatusByName(u, rawStatusName, stepStatusLog) {
      if (!u || !rawStatusName) return;
      const cleanName = stripOuterBrackets(rawStatusName).replace(/\s+/g, '');
      const idx = u.statuses.findIndex(s => {
        const sn = s.name.replace(/\s+/g, '');
        return sn === cleanName || sn.includes(cleanName) || cleanName.includes(sn);
      });
      if (idx >= 0) {
        const [removed] = u.statuses.splice(idx, 1);
        stepStatusLog.push({ unitId: u.id, type: 'removed', name: removed.name });
      } else {
        stepStatusLog.push({ unitId: u.id, type: 'removed', name: stripOuterBrackets(rawStatusName) });
      }
    }

    // 状态演化全局上下文
    let declaredBounds = null;
    let persistentZones = [];
    let localTerrains = [];
    let localEdges = [];

    const allGroups = [];
    for (const round of battle.rounds) {
      const gs = groupRoundStages(round);
      allGroups.push(...gs);
    }

    // 预扫描首回合开局站位：若第 1 步（如 {战况总览}）时尚未出现任何位置轴，预先借用同回合首个动作前的 {站位与距离} 作为开局初始站位
    if (allGroups.length) {
      const firstRound = allGroups[0].round;
      for (const st of firstRound.stages) {
        if (/^(?:战术动作|攻击行动|结算清单|回合结束)$/.test(st.baseTitle)) break;
        if (st.baseTitle === '站位与距离') {
          const rows = rawRowsOf(getBody(st), isTailStage(st));
          const b = parseAxisBoundsFromRows(rows);
          if (b && !declaredBounds) declaredBounds = b;
          for (const row of rows) {
            for (const au of parseAxisUnitsFromRow(row)) {
              const u = ensureUnit((au.faction === 'blue' ? '【蓝方】' : au.faction === 'red' ? '【红方】' : '') + au.fullName);
              if (u) {
                u.position = au.position;
                u.direction = au.direction;
                u.onAxis = true;
                u.notes = [...au.notes];
              }
            }
          }
          break;
        }
      }
    }

    const frames = [];
    const stageToFrame = new Map();

    allGroups.forEach((group, frameIndex) => {
      // 记录本步开始前快照，用于精确计算 Δ
      const beforeUnits = new Map([...unitMap.values()].map(u => [u.id, cloneUnitState(u)]));
      const stepStatusLog = [];
      const activeActorIds = new Set();
      const hitTargetIds = new Set();
      const transientRanges = [];
      const frameTrajectories = [];
      const eventNotes = [];
      let axisCaption = '';
      let frameAttacker = null;
      let frameMoveName = '';

      for (const stage of group.stages) {
        stageToFrame.set(stage.key, frameIndex);
        const base = stage.baseTitle;
        const rows = rawRowsOf(getBody(stage), isTailStage(stage));

        if (stage.actor) {
          const actorUnit = ensureUnit(stage.actor);
          if (actorUnit) activeActorIds.add(actorUnit.id);
        }

        // 1. 坐标范围与位置轴快照
        const bounds = parseAxisBoundsFromRows(rows);
        if (bounds) {
          if (declaredBounds && Boolean(bounds.is2D) !== Boolean(declaredBounds.is2D)) {
            persistentZones = [];
            localTerrains = [];
          }
          declaredBounds = bounds;
        }

        const axisRows = rows.filter(r => /位置[轴軸]\s*[:：]/.test(r));
        if (axisRows.length) {
          const axisUnits = axisRows.flatMap(parseAxisUnitsFromRow);
          if (axisUnits.length) {
            const seenIds = new Set();
            for (const au of axisUnits) {
              const prefix = au.faction === 'blue' ? '【蓝方】' : au.faction === 'red' ? '【红方】' : '';
              const u = ensureUnit(prefix + au.fullName);
              if (!u) continue;
              seenIds.add(u.id);
              u.position = au.position;
              if (au.direction !== null) u.direction = au.direction;
              u.onAxis = true;
              u.notes = [...au.notes];
            }
            for (const u of unitMap.values()) {
              if (!seenIds.has(u.id)) u.onAxis = false;
            }
            axisCaption = base === '回合结束'
              ? '回合末站位'
              : group.round.kind === 'preparation'
                ? '战前站位'
                : '回合初站位';
          }
        }

        // 2. 场地持续区域、二维局部地形与攻击瞬时范围
        if (base === '战况总览') {
          const parsedSpatial = parseLocalSpatialFromRows(rows);
          if (parsedSpatial.terrains.length || parsedSpatial.edges.length) {
            localTerrains = parsedSpatial.terrains;
            localEdges = parsedSpatial.edges;
          } else if (rows.some(r => /环境\s*[:：]/.test(r))) {
            localTerrains = [];
            localEdges = [];
          }
        }
        if (base === '战况总览' || base === '回合结束' || base === '资源总结') {
          const zones = parseAxisRangesFromRows(rows, 'persistent');
          if (zones.length) persistentZones = zones;
          else if (base === '战况总览' && rows.some(r => /环境\s*[:：]/.test(r)) && !rows.some(r => /覆[盖蓋](?:[区區][间間域]|[范範][围圍])/.test(r))) {
            persistentZones = [];
          }
        } else if (base === '范围参考') {
          const parsedRanges = parseAxisRangesFromRows(rows, 'auto');
          const sigOf = r => JSON.stringify(r.area2d || r.rects2d || r.intervals);
          for (const rg of parsedRanges) {
            if (rg.persistent) {
              const sig = sigOf(rg);
              const idx = persistentZones.findIndex(z => z.label === rg.label || sigOf(z) === sig);
              if (idx >= 0) {
                // 保留更具体的具名区域标题（如“复苏之环”优先于泛化的“艾琳 · 环”）
                const keepLabel = !persistentZones[idx].label.includes(' · ') ? persistentZones[idx].label : rg.label;
                persistentZones[idx] = { ...rg, label: keepLabel };
              } else {
                persistentZones.push(rg);
              }
            } else {
              transientRanges.push(rg);
            }
          }
        } else if (base === '攻击行动' || base.startsWith('战术动作')) {
          const parsedRanges = parseAxisRangesFromRows(rows, 'auto');
          for (const rg of parsedRanges) {
            if (rg.persistent) persistentZones.push(rg);
            else transientRanges.push(rg);
          }
          const trajRole = base.includes('位移') || base.includes('移动') ? 'displacement' : 'action';
          const parsedTrajs = parseTrajectoriesFromRows(rows, {
            role: trajRole,
            label: trajRole === 'displacement' ? '位移轨迹' : (base === '攻击行动' ? '攻击轨迹' : '动作轨迹'),
          });
          for (const tr of parsedTrajs) {
            frameTrajectories.push(tr);
            if (tr.mode === 'free' || tr.blocked || tr.overLimit) {
              const chain = tr.points.map(p => `(${p.x},${p.y})`).join('→');
              const mText = tr.mode === 'free' ? '自由' : tr.mode === 'none' ? '无' : '直线';
              const lText = tr.length !== null && tr.cap !== null ? ` L=${tr.length}/Y${tr.cap}${tr.overLimit ? '(超出)' : ''}` : '';
              eventNotes.push(`轨迹: ${mText} ${chain}${lText}${tr.note ? ' → ' + tr.note : ''}`.trim());
            }
          }
        } else if (base === '结算清单') {
          const parsedTrajs = parseTrajectoriesFromRows(rows, { role: 'displacement', label: '附带位移轨迹' });
          for (const tr of parsedTrajs) frameTrajectories.push(tr);
        }

        // 3. 全量快照行解析（{战况总览} / {资源总结} / {回合结束} / {战前资源推演}）
        if (base === '战况总览' || base === '资源总结' || base === '回合结束' || base === '战前资源推演') {
          let lastRosterUnit = null;
          for (const row of rows) {
            const cells = splitPipeCells(row);
            if (!cells.length) continue;
            const headSplit = splitFirstColon(cells[0]);
            if (!headSplit) continue;
            const headKey = stripOuterBrackets(headSplit[0]);

            // 独立状态行（归属上一个单位）：仅读取“状态:”当前管道列本身，绝不把同行后续的 "| 行动点数 | 星月赠礼 |" 等独立列拼进状态！
            if (/^(?:状态|狀態)$/.test(headKey) && lastRosterUnit) {
              lastRosterUnit.statuses = parseStatusList(headSplit[1]);
              continue;
            }
            if (/^(?:常驻|常駐|专有|專有|特殊资源|特殊資源|行动点|行動點)/.test(headKey)) continue;
            if (NON_UNIT_KEYS.test(headKey)) {
              if (base === '战前资源推演' && /^(?:判定|状态效果|狀態效果)$/.test(headKey) && clean(headSplit[1])) {
                eventNotes.push(clean(headSplit[1]));
              }
              lastRosterUnit = null;
              continue;
            }

            const restJoined = [headSplit[1], ...cells.slice(1)].join(' | ');
            const res = parseResourcesFromText(restJoined);
            const stats = parseFiveStats(restJoined);
            const hasPrimaryUnitRes = !!(res && (res.HP || (res.MP && res.SP)));
            const existingUnit = findUnit(headSplit[0]);
            if (hasPrimaryUnitRes || (existingUnit && (res || stats))) {
              const u = existingUnit || ensureUnit(headSplit[0]);
              if (u) {
                lastRosterUnit = u;
                if (res) {
                  for (const k of ['HP', 'MP', 'SP']) {
                    if (res[k]) u[k] = { ...res[k] };
                  }
                }
                if (stats) u.stats = { ...(u.stats || {}), ...stats };
                // 同行内若单独带有 "| 状态: 护盾(2回合) |" 列，只取该列的值
                for (const c of cells.slice(1)) {
                  const cs = splitFirstColon(c);
                  if (cs && /^(?:状态|狀態)$/.test(stripOuterBrackets(cs[0]))) {
                    u.statuses = parseStatusList(cs[1]);
                  }
                }
              }
            }
          }
        }

        // 4. {回合结算}（回合初 DoT / HoT / 地形收益）
        if (base === '回合结算') {
          for (const row of rows) {
            if (/覆[盖蓋][区區][间間域]/.test(row)) continue;
            const sp = splitFirstColon(row);
            if (!sp) continue;
            const label = stripOuterBrackets(sp[0]);
            if (NON_UNIT_KEYS.test(label)) continue;
            const rest = sp[1];
            // 优先匹配精确剩余或箭头终值：(1700.25→1625.25) 或 (剩余: HP [1835.25])；确认存在资源变更才定位/建档单位
            const remMatch = rest.match(/剩[余餘]\s*[:：]?\s*(HP|MP|SP)\s*[\[【]?\s*(\d+(?:\.\d+)?)\s*[\]】]?/i);
            const arrowMatch = rest.match(/(\d+(?:\.\d+)?)\s*(?:->|→)\s*[\[【]?\s*(\d+(?:\.\d+)?)\s*[\]】]?/);
            const deltaMatch = rest.match(/\b(HP|MP|SP)\s*([+-]\s*\d+(?:\.\d+)?)/i);
            if (!remMatch && !(arrowMatch && deltaMatch) && !deltaMatch) continue;
            const u = findUnit(label) || ensureUnit(label);
            if (!u) continue;
            if (remMatch) {
              updateUnitResource(u, remMatch[1].toUpperCase(), Number(remMatch[2]));
              hitTargetIds.add(u.id);
            } else if (arrowMatch && deltaMatch) {
              updateUnitResource(u, deltaMatch[1].toUpperCase(), Number(arrowMatch[2]));
              hitTargetIds.add(u.id);
            } else if (deltaMatch && u[deltaMatch[1].toUpperCase()]?.current != null) {
              const kind = deltaMatch[1].toUpperCase();
              const d = Number(deltaMatch[2].replace(/\s+/g, ''));
              updateUnitResource(u, kind, u[kind].current + d);
              hitTargetIds.add(u.id);
            }
            const srcMatch = rest.match(/受\s*([^\s]+)\s*影响/);
            if (srcMatch && deltaMatch) {
              eventNotes.push(`${u.name}（${srcMatch[1]} ${deltaMatch[1].toUpperCase()} ${deltaMatch[2].replace(/\s+/g, '')}）`);
            }
          }
        }

        // 5. {战术动作} / {战术动作 - 移动}
        if (base.startsWith('战术动作')) {
          let actorUnit = stage.actor ? ensureUnit(stage.actor) : null;
          let skillType = '';
          let execVerb = '';
          let execName = '';
          const declaredTargets = [];
          const effectValues = [];

          for (const row of rows) {
            for (const cell of splitPipeCells(row)) {
              const sp = splitFirstColon(cell);
              if (!sp) continue;
              const k = stripOuterBrackets(sp[0]), v = sp[1];
              if (/^(?:单位|單位|行动者|行動者)$/.test(k)) {
                actorUnit = ensureUnit(v);
                if (actorUnit) activeActorIds.add(actorUnit.id);
              } else if (/^(?:类型|類型)$/.test(k)) {
                skillType = stripOuterBrackets(v);
              } else if (/^(?:对象|對象|目标|目標)$/.test(k)) {
                if (!/环境|環境|场地|場地|区域|區域|坐标|坐標|空地|地面/.test(v)) {
                  for (const tPart of splitTopLevel(v, /[,，、/／]/)) {
                    const tu = findUnit(tPart);
                    if (tu && !declaredTargets.includes(tu)) declaredTargets.push(tu);
                  }
                }
              } else if (/^(?:执行|執行)$/.test(k)) {
                const rawExec = stripOuterBrackets(clean(v).replace(/^[▶▸▹►•·\s]+/, ''));
                if (rawExec && !/^(?:无|無|-|—|none)$/i.test(rawExec)) {
                  const verbMatch = /^(使用|施放|释放|釋放|发动|發動|开启|開啟|激活|饮用|飲用|服用|投掷|投擲|展开|展開|吟唱|引导|引導|切换|切換|召唤|召喚|布置|架设)(?:\s+|[:：]\s*|(?=[［\[【「『]))(.+)$/.exec(rawExec);
                  const rawNamePart = verbMatch ? verbMatch[2] : rawExec;
                  const parenIdx = rawNamePart.search(/[（(]/);
                  const cleanedName = stripOuterBrackets(parenIdx > 0 ? rawNamePart.slice(0, parenIdx) : rawNamePart)
                    .replace(/^[「『【\[]+|[」』】\]]+$/g, '')
                    .trim();
                  if (cleanedName && !/^(?:无|無|-|—|none)$/i.test(cleanedName)) {
                    execVerb = verbMatch ? verbMatch[1] : '执行';
                    execName = cleanedName;
                  }
                }
              } else if (/^方向$/.test(k) && actorUnit) {
                if (declaredBounds?.is2D || parseCoord2D(actorUnit.position)) {
                  const f2 = v.match(/(?:面向\s*[:：]?\s*)?[\[【［(（]?\s*(东|東|西|南|北|\+X|-X|\+Y|-Y)\s*[\]】］)）]?/i);
                  if (f2) actorUnit.direction = parseFacing2D(f2[1]);
                } else {
                  if (/负向|負向|←/.test(v)) actorUnit.direction = -1;
                  else if (/正向|→/.test(v)) actorUnit.direction = 1;
                }
              } else if (/^(?:移动后|位移后|移至|落点)$/.test(k) && actorUnit) {
                const pm = v.match(/位置\s*[:：]?\s*([（(\[【［]\s*[+-]?\d+\s*[,，]\s*[+-]?\d+\s*[)）\]】］]|[\[【［]?\s*[+-]?\d+\s*[\]】］]?)|^([（(\[【［]\s*[+-]?\d+\s*[,，]\s*[+-]?\d+\s*[)）\]】］]|[\[【［]?\s*[+-]?\d+\s*[\]】］]?)$/);
                const parsedPos = pm ? parseAnyPositionToken(pm[1] ?? pm[2]) : null;
                if (parsedPos) {
                  actorUnit.position = parsedPos.value;
                  actorUnit.onAxis = true;
                }
              } else if (/^消耗$/.test(k) && actorUnit) {
                applyCostCell(actorUnit, v);
              } else if (/^效果$/.test(k)) {
                effectValues.push(v);
              } else if (/^变更|變更$/.test(k)) {
                applyChangeCell(v, hitTargetIds);
              }
            }
          }

          const cleanSkillType = skillType && !/^(?:移动|位移|动作技能|主动技能|战术动作|技能|道具|消耗品|权能|權能|其他|其它)$/.test(skillType) ? skillType : '';
          for (const effVal of effectValues) {
            applyTacticalEffectCell(effVal, {
              actorUnit,
              declaredTargets,
              fallbackBuffName: execName || cleanSkillType,
              hitTargetIds,
              stepStatusLog,
            });
            eventNotes.push(effVal);
          }

          if (actorUnit) {
            if (execName) {
              eventNotes.unshift(`${actorUnit.name} ${execVerb || '执行'}「${execName}」`);
            } else if (skillType) {
              eventNotes.unshift(`${actorUnit.name} 执行「${skillType}」`);
            } else if (base.includes('-')) {
              const subType = clean(base.split('-').slice(1).join('-'));
              if (subType) eventNotes.unshift(`${actorUnit.name} 执行「${subType}」`);
            }
          }
        }

        // 6. {攻击行动}（招式名、守方、MP/SP/HP 消耗、施法位移）
        if (base === '攻击行动') {
          let attacker = stage.actor ? ensureUnit(stage.actor) : null;
          let moveName = '';
          for (const row of rows) {
            for (const cell of splitPipeCells(row)) {
              const sp = splitFirstColon(cell);
              if (!sp) continue;
              const k = stripOuterBrackets(sp[0]), v = sp[1];
              if (/^攻方$/.test(k)) {
                attacker = ensureUnit(v);
                if (attacker) activeActorIds.add(attacker.id);
              } else if (/^守方$/.test(k)) {
                for (const tName of splitTopLevel(v, /[,，、/／]/)) {
                  const tu = ensureUnit(tName);
                  if (tu) hitTargetIds.add(tu.id);
                }
              } else if (/^招式$/.test(k)) {
                const paren = v.search(/[（(]/);
                moveName = stripOuterBrackets(paren > 0 ? v.slice(0, paren) : v).replace(/^[「『【\[]+|[」』】\]]+$/g, '').trim();
              } else if (/^消耗$/.test(k) && attacker) {
                applyCostCell(attacker, v);
              } else if (/^(?:移动后|位移后)$/.test(k) && attacker) {
                const pm = v.match(/位置\s*[:：]?\s*([（(\[【［]\s*[+-]?\d+\s*[,，]\s*[+-]?\d+\s*[)）\]】］]|[\[【［]?\s*[+-]?\d+\s*[\]】］]?)/);
                const parsedPos = pm ? parseAnyPositionToken(pm[1]) : null;
                if (parsedPos) { attacker.position = parsedPos.value; attacker.onAxis = true; }
              } else if (/^效果$/.test(k)) {
                applyTacticalEffectCell(v, {
                  actorUnit: attacker,
                  declaredTargets: [],
                  fallbackBuffName: moveName,
                  hitTargetIds,
                  stepStatusLog,
                });
              }
            }
          }
          if (attacker) frameAttacker = attacker;
          if (moveName) frameMoveName = moveName;
          if (attacker && moveName) {
            eventNotes.unshift(`${attacker.name} 施放「${moveName}」`);
          }
        }

        // 7. {结算清单}（多目标伤害变更、集群减员、状态施加、击退位移、阵亡判定）
        if (base === '结算清单') {
          let currentTarget = null;
          let currentOutcome = '';
          for (const row of rows) {
            // 跳过末尾 `-> 目标: 检定(...)` 汇总复述行，避免重复记录日志（数值本身幂等）
            if (/^(?:->|→)\s*/.test(row)) continue;
            const cells = splitPipeCells(row);
            for (const cell of cells) {
              const sp = splitFirstColon(cell);
              if (!sp) continue;
              const k = stripOuterBrackets(sp[0]), v = sp[1];
              if (/^(?:守方|结算目标|結算目標)$/.test(k)) {
                currentTarget = ensureUnit(v);
                if (currentTarget) hitTargetIds.add(currentTarget.id);
              } else if (/^(?:结果|結果)$/.test(k)) {
                currentOutcome = stripOuterBrackets(v);
              } else if (/^(?:变更|變更)$/.test(k)) {
                const changed = applyChangeCell(v, hitTargetIds, currentTarget);
                if (changed) {
                  let deltaStr = fmtSigned(changed.delta);
                  if (!deltaStr) {
                    deltaStr = '±0';
                    if (!currentOutcome && /护盾|抵消|吸收|免疫|无伤|未损/.test(v)) {
                      currentOutcome = '护盾抵消';
                    }
                  }
                  eventNotes.push(`${changed.unit.name} ${changed.kind} ${deltaStr}${currentOutcome ? `（${currentOutcome}）` : ''}`);
                  currentOutcome = '';
                }
              } else if (/^集群减员$/.test(k)) {
                const cm = v.match(/(\d+\s*\/\s*\d+)/);
                if (cm && currentTarget) {
                  currentTarget.count = cm[1].replace(/\s+/g, '');
                }
              } else if (/^(?:状态效果|狀態效果|附加状态|附加效果)$/.test(k)) {
                if (/失败|未触发|抵抗成功|豁免成功|无效/.test(v)) continue;
                const gain = v.match(/^(.*?)\s*获得\s*([^\s（(,，]+)(?:[（(]([^)）]*)[)）])?(.*)$/);
                if (gain) {
                  const tu = findUnit(gain[1]) || currentTarget || ensureUnit(gain[1]);
                  if (tu) {
                    const stName = stripOuterBrackets(gain[2]);
                    const tail = (gain[3] || '') + ' ' + (gain[4] || '');
                    const tm = tail.match(/(?:持续|持續|剩[余餘])\s*[\[【]?\s*(\d+)\s*[\]】]?\s*回合/);
                    const sm = tail.match(/(?:层数|層數)\s*[\[【]?\s*(\d+)\s*[\]】]?/);
                    upsertStatus(tu, {
                      name: stName,
                      detail: clean(gain[3] || gain[4]),
                      turns: tm ? Number(tm[1]) : null,
                      stacks: sm ? Number(sm[1]) : null,
                      raw: v,
                    }, stepStatusLog);
                  }
                }
              } else if (/^(?:位移|击退|拉拽|移动后)$/.test(k) && currentTarget) {
                const allHits = [...v.matchAll(/位置\s*[:：]?\s*([（(\[【［]\s*[+-]?\d+\s*[,，]\s*[+-]?\d+\s*[)）\]】］]|[\[【［]?\s*[+-]?\d+\s*[\]】］]?)/g)];
                const lastHit = allHits.length ? parseAnyPositionToken(allHits[allHits.length - 1][1]) : null;
                if (lastHit) { currentTarget.position = lastHit.value; currentTarget.onAxis = true; }
              } else if (/^(?:其它效果|其他效果|效果)$/.test(k)) {
                applyTacticalEffectCell(v, {
                  actorUnit: frameAttacker || (stage.actor ? ensureUnit(stage.actor) : null),
                  declaredTargets: currentTarget ? [currentTarget] : [],
                  fallbackBuffName: frameMoveName,
                  hitTargetIds,
                  stepStatusLog,
                });
              }
            }
          }
        }

        // 8. {状态维护}（持续回合递减、到期移除）
        if (base === '状态维护') {
          for (const row of rows) {
            const sp = splitFirstColon(row);
            if (!sp) continue;
            const label = stripOuterBrackets(sp[0]);
            if (NON_UNIT_KEYS.test(label)) {
              continue;
            }
            const u = findUnit(label);
            const rest = sp[1];
            if (!u) {
              // 可能是场地持续区域（如 复苏之环: 持续回合数2 - 1 -> 剩余1回合）
              const zoneIdx = persistentZones.findIndex(z => z.label === label || label.includes(z.label));
              if (zoneIdx >= 0) {
                const remTurn = rest.match(/剩[余餘]\s*[\[【]?\s*(\d+)\s*[\]】]?\s*回合/);
                if (/移除|结束|消散/.test(rest) || (remTurn && Number(remTurn[1]) <= 0)) {
                  persistentZones.splice(zoneIdx, 1);
                } else if (remTurn) {
                  persistentZones[zoneIdx] = { ...persistentZones[zoneIdx], turns: Number(remTurn[1]) };
                }
              }
              continue;
            }
            // 移除判定：流血 结束 -> 效果移除 / [奇袭] 结束 -> [效果移除] / 剩余0回合
            const endMatch = rest.match(/^([^\s:：]+?)\s*(?:结束|到期)?\s*(?:->|→)\s*.*(?:移除|解除|消失)/);
            const zeroRemoveMatch = rest.match(/^([^\s:：]+?)\s+持续回合数.*(?:->|→)\s*剩[余餘]\s*[\[【]?\s*0\s*[\]】]?\s*回合/);
            if (endMatch || zeroRemoveMatch) {
              const stName = stripOuterBrackets((endMatch || zeroRemoveMatch)[1].replace(/(?:结束|到期)$/, ''));
              removeStatusByName(u, stName, stepStatusLog);
              continue;
            }
            const tickMatch = rest.match(/^([^\s:：]+?)\s+持续回合数.*(?:->|→)\s*剩[余餘]\s*[\[【]?\s*(\d+)\s*[\]】]?\s*回合/);
            if (tickMatch) {
              const stName = stripOuterBrackets(tickMatch[1]);
              const rem = Number(tickMatch[2]);
              if (rem > 0) {
                upsertStatus(u, { name: stName, detail: '', turns: rem, stacks: null }, stepStatusLog);
              } else {
                removeStatusByName(u, stName, stepStatusLog);
              }
            }
          }
        }

        // 9. {战斗结算} / {战意判定} 摘要提取
        if (base === '战斗结算' || base === '战意判定') {
          for (const row of rows) {
            for (const cell of splitPipeCells(row)) {
              const sp = splitFirstColon(cell);
              if (sp && /^(?:结果|結果|战果|戰果|胜负)$/.test(stripOuterBrackets(sp[0]))) {
                eventNotes.push(sp[1]);
              }
            }
          }
        }
      }

      if (!axisCaption) {
        axisCaption = `${group.primary.title} · 实时态势`;
      }

      // 汇总本步相对于上一步的单位级变化（Δ位置、ΔHP/MP/SP、Δ集群数、Δ状态）
      const unitSnapshots = [...unitMap.values()].sort((a, b) => a.order - b.order).map(cloneUnitState);
      const unitDiffs = {};
      for (const u of unitSnapshots) {
        const prev = beforeUnits.get(u.id);
        const diff = {
          movedFrom: prev && prev.position !== null && u.position !== null && prev.position !== u.position ? prev.position : null,
          movedTo: prev && prev.position !== null && u.position !== null && prev.position !== u.position ? u.position : null,
          countFrom: prev && prev.count && u.count && prev.count !== u.count ? prev.count : null,
          HP: prev?.HP?.current != null && u.HP?.current != null ? Number((u.HP.current - prev.HP.current).toFixed(2)) : 0,
          MP: prev?.MP?.current != null && u.MP?.current != null ? Number((u.MP.current - prev.MP.current).toFixed(2)) : 0,
          SP: prev?.SP?.current != null && u.SP?.current != null ? Number((u.SP.current - prev.SP.current).toFixed(2)) : 0,
          addedStatuses: [],
          updatedStatuses: [],
          removedStatuses: [],
        };
        for (const item of stepStatusLog) {
          if (item.unitId !== u.id) continue;
          if (item.type === 'added' && !diff.addedStatuses.includes(item.name)) diff.addedStatuses.push(item.name);
          if (item.type === 'updated' && !diff.updatedStatuses.includes(item.name)) diff.updatedStatuses.push(item.name);
          if (item.type === 'removed' && !diff.removedStatuses.includes(item.name)) diff.removedStatuses.push(item.name);
        }
        // 在全量快照（如 {战况总览}）与上一步对比时，自动补齐隐式新增/消失的状态标记（首帧除外）
        if (frameIndex > 0 && prev) {
          const prevNames = new Set((prev.statuses || []).map(s => s.name));
          const curNames = new Set((u.statuses || []).map(s => s.name));
          for (const n of curNames) {
            if (!prevNames.has(n) && !diff.addedStatuses.includes(n)) diff.addedStatuses.push(n);
          }
          if (group.primary.baseTitle === '战况总览') {
            for (const n of prevNames) {
              if (!curNames.has(n) && !diff.removedStatuses.includes(n)) diff.removedStatuses.push(n);
            }
          }
        }
        unitDiffs[u.id] = diff;
      }

      // 合成顶部一句话战况播报
      const autoChanges = [];
      for (const u of unitSnapshots) {
        const d = unitDiffs[u.id];
        if (d.movedFrom !== null) autoChanges.push(`${u.name} ${fmtPos(d.movedFrom)}→${fmtCoord(d.movedTo)}`);
        if (d.HP) autoChanges.push(`${u.name} HP ${fmtSigned(d.HP)}`);
        else if (d.MP) autoChanges.push(`${u.name} MP ${fmtSigned(d.MP)}`);
        else if (d.SP) autoChanges.push(`${u.name} SP ${fmtSigned(d.SP)}`);
        if (d.addedStatuses.length) autoChanges.push(`${u.name} +[${d.addedStatuses.join('/')}]`);
        if (d.removedStatuses.length) autoChanges.push(`${u.name} -[${d.removedStatuses.join('/')}解除]`);
      }
      const headline = eventNotes.length
        ? eventNotes.slice(0, 8).join(' · ')
        : autoChanges.length
          ? autoChanges.slice(0, 8).join(' · ')
          : `${group.round.title} · ${group.primary.title}`;

      const subStagesLabel = group.stages.length > 1
        ? `合并 ${group.stages.map(s => s.baseTitle).join(' + ')}`
        : '';

      const allRanges = [...persistentZones.map(z => ({ ...z })), ...transientRanges.map(z => ({ ...z }))];
      const frameIs2D = !!(declaredBounds?.is2D || unitSnapshots.some(u => parseCoord2D(u.position)) || allRanges.some(r => r.is2D) || frameTrajectories.some(t => t.points.length >= 2));

      frames.push({
        index: frameIndex,
        roundKey: group.round.key,
        roundTitle: group.round.title,
        roundKind: group.round.kind,
        primaryStage: group.primary,
        stages: group.stages,
        stageKeys: group.stages.map(s => s.key),
        title: group.primary.title,
        subStagesLabel,
        headline,
        axisCaption,
        is2D: frameIs2D,
        bounds: declaredBounds ? { ...declaredBounds } : null,
        terrains: localTerrains.map(t => ({ ...t })),
        edges: localEdges.map(e => ({ ...e })),
        ranges: allRanges,
        trajectories: frameTrajectories,
        units: unitSnapshots,
        diffs: unitDiffs,
        activeActorIds: [...activeActorIds],
        hitTargetIds: [...hitTargetIds],
      });
    });

    function applyCostCell(unit, text) {
      // 兼容单资源与多资源同时消耗，如：
      // - MP [330] (剩余: MP [2170.25])
      // - MP 9188, SP 8313 (剩余: MP 27562, SP 24937)
      // - 300MP, 200SP（剩余：2500MP / 1600SP）
      // 必须先将“(剩余: ...)”子句与消耗本体彻底剥离，防止多资源时未加重复“剩余:”前缀的后续资源数值被当成二次消耗扣空！
      const raw = String(text || '');
      const remSegments = [];
      const costOnly = raw
        .replace(/[（(]\s*剩[余餘]\s*[:：]?([^)）]*)[)）]/gi, (_, inner) => {
          remSegments.push(inner);
          return ' ';
        })
        .replace(/剩[余餘]\s*[:：]([^|｜]*)$/gi, (_, inner) => {
          remSegments.push(inner);
          return ' ';
        });

      const resPairRe = /\b(HP|MP|SP)\s*[:：]?\s*[\[【]?\s*(\d+(?:\.\d+)?)(?:\s*\/\s*\d+(?:\.\d+)?)?\s*[\]】]?|(\d+(?:\.\d+)?)(?:\s*\/\s*\d+(?:\.\d+)?)?\s*(HP|MP|SP)\b/gi;
      const handledKinds = new Set();

      for (const seg of remSegments) {
        for (const rm of seg.matchAll(resPairRe)) {
          const kind = (rm[1] || rm[4]).toUpperCase();
          const remVal = Number(rm[2] || rm[3]);
          if (Number.isFinite(remVal)) {
            handledKinds.add(kind);
            updateUnitResource(unit, kind, remVal);
          }
        }
      }

      for (const cm of costOnly.matchAll(resPairRe)) {
        const kind = (cm[1] || cm[4]).toUpperCase();
        if (handledKinds.has(kind)) continue;
        const amt = Number(cm[2] || cm[3]);
        if (Number.isFinite(amt) && unit[kind]?.current != null) {
          updateUnitResource(unit, kind, unit[kind].current - amt);
        }
      }
    }

    function applyChangeCell(text, targetSet, fallbackUnit = null) {
      // 例如：石脊巨兽 HP [12000] -> [8544](59%) (-3456) 或 赤牙狼 HP 1000 -> 766(76.6%) (-234)
      const m = text.match(/^(.*?)\s*\b(HP|MP|SP)\s*[\[【]?\s*(\d+(?:\.\d+)?)\s*[\]】]?\s*(?:->|→)\s*[\[【]?\s*(\d+(?:\.\d+)?)\s*[\]】]?(?:\s*[（(]\s*(\d+(?:\.\d+)?)\s*%\s*[)）])?/i);
      if (!m) return null;
      const rawWho = clean(m[1]);
      const u = (rawWho ? (findUnit(rawWho) || ensureUnit(rawWho)) : null) || fallbackUnit;
      if (!u) return null;
      const kind = m[2].toUpperCase();
      const beforeVal = Number(m[3]), afterVal = Number(m[4]);
      const maxVal = u[kind]?.max != null ? u[kind].max : (m[5] && Number(m[5]) > 0 ? Math.round(afterVal / (Number(m[5]) / 100)) : Math.max(beforeVal, afterVal));
      u[kind] = makeResObj(afterVal, maxVal, m[5]);
      if (targetSet) targetSet.add(u.id);
      return { unit: u, kind, delta: afterVal - beforeVal };
    }

    function splitEffectClauses(rawText) {
      const s = String(rawText || '');
      let normalized = '';
      let depth = 0;
      for (let i = 0; i < s.length; i++) {
        const ch = s[i];
        if (/[（(\[【［]/.test(ch)) depth++;
        else if (/[)）\]】］]/.test(ch)) depth = Math.max(0, depth - 1);
        if (depth === 0) {
          if ((ch === '—' && s[i + 1] === '—') || (ch === '-' && s[i + 1] === '-')) {
            normalized += '；';
            i++;
            continue;
          }
          if ((ch === '/' || ch === '／') && ((/\s/.test(s[i - 1] || '') && /\s/.test(s[i + 1] || '')) || /[)）\]】］]/.test(s[i - 1] || ''))) {
            normalized += '；';
            continue;
          }
        }
        normalized += ch;
      }
      return splitTopLevel(normalized, /[；;\n]/);
    }

    function applyTacticalEffectCell(rawEffect, { actorUnit, declaredTargets = [], fallbackBuffName = '', hitTargetIds, stepStatusLog }) {
      const resolveRecipients = rawWho => {
        const who = stripOuterBrackets(
          clean(rawWho)
            .replace(/^[，,。；;、\s—-]+/, '')
            .replace(/^(?:同时|随后|并且|且|并|使|令|让|为|给)\s*/, '')
            .trim()
        );
        if (!who || /^(?:自身|自己|本人)$/.test(who)) return actorUnit ? [actorUnit] : [];
        if (/^(?:全体友方|全體友方|己方全体|己方全體|友方全体|友方全體|我方全体|全队|全隊|(?:友方|己方|我方|蓝方|藍方|红方|紅方)?[两二三四五六七八九十\d]+人(?:全员|全員)?)$/.test(who)) {
          if (/^[蓝藍]/.test(who)) return [...unitMap.values()].filter(u => u.faction === 'blue');
          if (/^[红紅]/.test(who)) return [...unitMap.values()].filter(u => u.faction === 'red');
          if (declaredTargets.length > 0) return declaredTargets;
          if (actorUnit?.faction) return [...unitMap.values()].filter(u => u.faction === actorUnit.faction);
          return actorUnit ? [actorUnit] : [];
        }
        if (/^(?:全体敌方|全體敵方|敌方全体|敵方全體|所有敌人)$/.test(who)) {
          if (actorUnit?.faction) return [...unitMap.values()].filter(u => u.faction && u.faction !== actorUnit.faction);
          return declaredTargets;
        }
        if (/^(?:全场|全場|全体单位|所有单位|全员|全員)$/.test(who)) {
          return [...unitMap.values()].filter(u => u.HP || u.MP || u.SP || u.onAxis);
        }
        const single = findUnit(who);
        if (single) return [single];
        const multi = [];
        for (const piece of splitTopLevel(who, /[,，、/／与和及]/)) {
          const u = findUnit(piece);
          if (u && !multi.includes(u)) multi.push(u);
        }
        return multi;
      };

      const resPairRe = /\b(HP|MP|SP)\s*[:：]?\s*[\[【]?\s*(\d+(?:\.\d+)?)(?:\s*\/\s*\d+(?:\.\d+)?)?\s*[\]】]?|(\d+(?:\.\d+)?)(?:\s*\/\s*\d+(?:\.\d+)?)?\s*(HP|MP|SP)\b/gi;

      for (const clause of splitEffectClauses(rawEffect)) {
        if (!clause) continue;
        // 跳过纯场地环境生成描述（括号内常含“每回合承受1200点冻伤”等机制说明，并非当步立即扣血）
        if (/生成.*(?:持续性环境|持續性環境|持续性区域|持續性區域|地形|结界|领域)|覆[盖蓋][区區][间間域]/.test(clause)
          && !/剩[余餘]\s*[:：]?\s*(?:HP|MP|SP)/i.test(clause)) {
          continue;
        }

        // 1) 箭头式数值变更：目标 HP 1000 -> 1612
        if (/\b(?:HP|MP|SP)\b.*(?:->|→)/i.test(clause) && applyChangeCell(clause, hitTargetIds, actorUnit)) {
          continue;
        }

        // 2) 资源恢复/改变与 (剩余: HP X) 多资源子句（如：依沐朔珞·星汐恢复HP +973(剩余: HP 1612)、MP +2250(剩余: MP 4450)）
        if (/[（(]\s*剩[余餘]\s*[:：]?/i.test(clause)
          || /(?:恢复|恢復|回复|回復|改变|改變|扣除|损失|損失|治疗|治療|补充|補充)\s*(?:HP|MP|SP)/i.test(clause)) {
          const subjMatch = /^(.*?)(?=(?:恢复|恢復|回复|回復|改变|改變|扣除|损失|損失|治疗|治療|补充|補充)\s*(?:HP|MP|SP)?|\b(?:HP|MP|SP)\s*(?:[:：]|[+-]\s*\d|[（(\[【]))/i.exec(clause);
          const recipients = resolveRecipients(subjMatch ? subjMatch[1] : '');
          if (recipients.length) {
            const remValues = new Map();
            const strippedClause = clause.replace(/[（(]([^)）]*)[)）]/g, (full, inner) => {
              if (/^\s*剩[余餘]\s*[:：]?/i.test(inner)) {
                for (const rm of inner.matchAll(resPairRe)) {
                  const kind = (rm[1] || rm[4]).toUpperCase();
                  const val = Number(rm[2] || rm[3]);
                  if (Number.isFinite(val)) remValues.set(kind, val);
                }
                return ' ';
              }
              return /^\s*[+-]\s*\d+(?:\.\d+)?\s*$/.test(inner) ? full : ' ';
            });

            const deltaValues = new Map();
            for (const dm of strippedClause.matchAll(/\b(HP|MP|SP)\s*[（(\[【]?\s*([+-]\s*\d+(?:\.\d+)?)\s*[\]】)）]?/gi)) {
              const kind = dm[1].toUpperCase();
              const dv = Number(dm[2].replace(/\s+/g, ''));
              if (Number.isFinite(dv) && !remValues.has(kind)) {
                deltaValues.set(kind, (deltaValues.get(kind) || 0) + dv);
              }
            }

            if (remValues.size || deltaValues.size) {
              for (const u of recipients) {
                for (const [kind, val] of remValues) updateUnitResource(u, kind, val);
                for (const [kind, dv] of deltaValues) {
                  if (u[kind]?.current != null) updateUnitResource(u, kind, u[kind].current + dv);
                }
                if (u.id !== actorUnit?.id) hitTargetIds.add(u.id);
              }
            }
          }
        }

        // 3) 显式解除/净化指定状态：目标解除[流血]
        const dispelM = /^(.*?)(?:净化|淨化|解除|驱散|驅散|移除)(?:状态|狀態)?\s*[\[【「]([^\]】」]+)[\]】」]/.exec(clause);
        if (dispelM) {
          const targets = resolveRecipients(dispelM[1]);
          for (const u of targets) removeStatusByName(u, dispelM[2], stepStatusLog);
        }

        // 4) 状态赋予（支持：三人获得[希望之盾](精神检定+4, 持续5回合) / 目标获得状态(状态名,详情,N回合) / 本回合获得...）
        const stFuncM = /^(.*?)(?:本回合)?获得(?:状态|狀態)\s*[（(]([^)）]+)[)）]/.exec(clause);
        const stBrackM = !stFuncM ? /^(.*?)(?:本回合)?获得(?:状态|狀態)?\s*[\[【「]([^\]】」]+)[\]】」](?:\s*[（(]([^)）]*)[)）])?(.*)$/.exec(clause) : null;
        if (stFuncM) {
          const targets = resolveRecipients(stFuncM[1]);
          const parts = splitTopLevel(stFuncM[2], /[,，;；]/);
          const stName = stripOuterBrackets(parts[0] || '');
          if (stName && !/^(?:无|無)$/.test(stName)) {
            const tm = stFuncM[2].match(/(?:持续|持續|剩[余餘])?\s*[\[【]?\s*(\d+)\s*[\]】]?\s*回合/);
            const sm = stFuncM[2].match(/(?:层数|層數)\s*[\[【]?\s*(\d+)\s*[\]】]?/);
            const detail = parts.slice(1).filter(p => !/^\s*(?:持续|持續|剩[余餘])?\s*[\[【]?\s*\d+\s*[\]】]?\s*回合\s*$/.test(p)).join('，');
            for (const u of targets) {
              upsertStatus(u, { name: stName, detail, turns: tm ? Number(tm[1]) : null, stacks: sm ? Number(sm[1]) : null, raw: clause }, stepStatusLog);
              if (u.id !== actorUnit?.id) hitTargetIds.add(u.id);
            }
          }
        } else if (stBrackM) {
          const targets = resolveRecipients(stBrackM[1]);
          const stName = stripOuterBrackets(stBrackM[2]);
          if (stName && !/^(?:无|無)$/.test(stName)) {
            const tail = clean((stBrackM[3] || '') + ' ' + (stBrackM[4] || ''));
            const tm = tail.match(/(?:持续|持續|剩[余餘])?\s*[\[【]?\s*(\d+)\s*[\]】]?\s*回合/);
            const sm = tail.match(/(?:层数|層數)\s*[\[【]?\s*(\d+)\s*[\]】]?/);
            for (const u of targets) {
              upsertStatus(u, { name: stName, detail: clean(stBrackM[3] || stBrackM[4]), turns: tm ? Number(tm[1]) : null, stacks: sm ? Number(sm[1]) : null, raw: clause }, stepStatusLog);
              if (u.id !== actorUnit?.id) hitTargetIds.add(u.id);
            }
          }
        } else if (/修正|增幅|护盾|减免|闪避|隐匿|抗性|免疫|蓄力|定位|嘲讽|反击/.test(clause)) {
          const gainMatch = clause.match(/^(.*?)(?:本回合)?获得\s*([^\s，,。；;]+.*)$/);
          if (gainMatch) {
            const targets = resolveRecipients(gainMatch[1]);
            const resolvedTargets = targets.length ? targets : (actorUnit ? [actorUnit] : []);
            const shortGain = gainMatch[2].replace(/[，,。；;].*$/, '').trim();
            const buffName = fallbackBuffName || (shortGain.length <= 12 ? shortGain : '战术增益');
            const detail = gainMatch[2].trim();
            for (const u of resolvedTargets) {
              upsertStatus(u, { name: buffName, detail, turns: 1, stacks: null, raw: `${buffName}(${detail})` }, stepStatusLog);
            }
          }
        }

        // 5) 效果栏内的位移结算：[目标]位移: 位置[1]→位置[3] 或 位置(1, 2)→位置(3, 2)
        const moveM = /^(.*?)(?:位移|移动|移至|瞬移|闪烁)[^→>-]*(?:->|→|至)\s*位置\s*[:：]?\s*([（(\[【［]\s*[+-]?\d+\s*[,，]\s*[+-]?\d+\s*[)）\]】］]|[\[【［]?\s*[+-]?\d+\s*[\]】］]?)/.exec(clause);
        if (moveM) {
          const targets = resolveRecipients(moveM[1]);
          const u = targets[0] || actorUnit;
          const parsedPos = parseAnyPositionToken(moveM[2]);
          if (u && parsedPos) {
            u.position = parsedPos.value;
            u.onAxis = true;
          }
        }
      }
    }

    // 计算按回合播放停靠点（每回合停一次在回合末：{回合结束} 所在帧，若无则取该回合最后一帧）
    const roundAnchors = [];
    for (const round of battle.rounds) {
      const roundFrames = frames.filter(f => f.roundKey === round.key);
      if (!roundFrames.length) continue;
      const roundEndFrame = roundFrames.find(f => f.stages.some(s => s.baseTitle === '回合结束'));
      const chosen = roundEndFrame || roundFrames[roundFrames.length - 1];
      roundAnchors.push({
        roundKey: round.key,
        roundTitle: round.title,
        frameIndex: chosen.index,
      });
    }

    const stateSignature = JSON.stringify(frames.map(f => [
      f.stageKeys,
      f.roundTitle,
      f.title,
      f.headline,
      f.axisCaption,
      f.bounds,
      f.edges,
      f.ranges,
      f.trajectories,
      f.units,
      f.diffs,
      f.activeActorIds,
      f.hitTargetIds,
    ]));

    const timeline = {
      battleKey: battle.key,
      battleTitle: battle.title,
      frames,
      roundAnchors,
      stageToFrame,
      stateSignature,
    };

    attachTimelineProse(timeline, battle, options);
    return timeline;
  }

  return {
    buildBattleTimeline, attachTimelineProse, splitMessageProseWithRegex, cleanBattleProse, resolveMessageReasoningRecord, matchActionBlocks, fmtNum, fmtSigned,
    isqrt, distS, parseCoord2D, fmtPos, fmtCoord, fmtFacingArrow, fmtFacingWord, isCellCoveredByRange2D, range2DBoundingBox, defaultTrajCap, traceLineCells2D, tracePath2D, parseTrajectoriesFromRows, parseLocalSpatialFromRows,
  };
})();
// 跨 iframe 最高同源窗口爬升、本帧脚本 ID 解析与零流式开销的 iframe 拔除清扫守卫
function resolveCombatHostWindow(win) {
  let cur = win;
  try {
    while (cur.parent && cur.parent !== cur && cur.parent.document) {
      cur = cur.parent;
    }
  } catch {}
  if (cur !== win) return cur;
  try { if (win.parent && win.parent.document) return win.parent; } catch {}
  return win;
}

function resolveOwnCombatScriptId(win) {
  for (const owner of [win, win?.TavernHelper]) {
    if (typeof owner?.getScriptId === 'function') {
      try {
        const id = String(owner.getScriptId() || '').trim();
        if (id) return id;
      } catch {}
    }
  }
  for (const owner of [win, win?.TavernHelper]) {
    if (typeof owner?.getIframeName === 'function') {
      try {
        const m = /^TH-script--[\s\S]*?--([A-Za-z0-9_-]+)$/.exec(String(owner.getIframeName() || ''));
        if (m) return m[1];
      } catch {}
    }
  }
  try {
    const m = /^TH-script--[\s\S]*?--([A-Za-z0-9_-]+)$/.exec(String(win?.name || ''));
    if (m) return m[1];
  } catch {}
  return '';
}

function watchCombatFrameDisconnect(win, hostWin, onDisconnect) {
  let frameEl = null;
  try { frameEl = win.frameElement; } catch { frameEl = null; }
  const observers = [];
  const onUnload = () => onDisconnect();
  win.addEventListener('pagehide', onUnload, { once: true });
  win.addEventListener('beforeunload', onUnload, { once: true });
  if (frameEl) {
    const Obs = frameEl.ownerDocument?.defaultView?.MutationObserver || hostWin?.MutationObserver || win?.MutationObserver;
    if (typeof Obs === 'function') {
      const check = () => { if (!frameEl.isConnected) onDisconnect(); };
      // 仅监听祖先链直接子节点（不开 subtree），保证酒馆流式渲染回复时零额外回调开销
      for (let anc = frameEl.parentNode; anc; anc = anc.parentNode) {
        try {
          const obs = new Obs(check);
          obs.observe(anc, { childList: true });
          observers.push(obs);
        } catch { break; }
      }
    }
  }
  return () => {
    win.removeEventListener('pagehide', onUnload);
    win.removeEventListener('beforeunload', onUnload);
    for (const obs of observers) obs.disconnect();
    observers.length = 0;
  };
}
// Shared by the battle regex, the battle directory and the action picker.
// One localStorage key on the SillyTavern origin holds the player's choice; every
// panel (including already-rendered message iframes) follows its storage event.
const DLCTheme = (() => {
  'use strict';
  const data = {"defaultTheme":"amethyst","tokenNames":["--ink-0","--ink-1","--ink-2","--surface","--surface-hover","--raised-a","--raised-b","--field","--well-a","--well-b","--shade-rgb","--accent-rgb","--gold","--gold-rgb","--gold-bright","--gold-soft","--gold-dim","--frame-rgb","--glow-rgb","--hairline-rgb","--sheen-rgb","--accent-text","--accent-label","--selected-bg","--btn-a","--btn-b","--btn-hover-a","--btn-hover-b","--btn-text","--btn-line-rgb","--focus","--text","--text-soft","--text-key","--text-muted","--neutral-rgb","--neutral-text","--scrollbar","--panel-bg","--panel-border","--topline","--topline-left","--topline-width","--topline-height","--header-bg","--header-hover","--header-line","--title-shadow","--row-bg","--row-border","--row-edge","--heading","--entry-text","--entry-current","--icon-glow"],"defaultFonts":{"title":"song","body":"original"},"themes":[{"id":"amethyst","name":"紫晶","note":"默认 · 原版正则的紫底亮金","auto":false,"preview":{"bg":"#1e1e32","head":"linear-gradient(90deg, #2d2d44 0%, #3d3d5c 50%, #2d2d44 100%)","card":"#252035","line":"rgb(176 142 92 / .45)","accent":"#dfc080","title":"#ffd700","text":"#e8d5b7","muted":"#c9c0d0"}},{"id":"night-gold","name":"夜金","note":"深墨底与古金","auto":false,"preview":{"bg":"#0e121a","head":"linear-gradient(90deg, rgba(185, 149, 89, .06), transparent 56%)","card":"#151a23","line":"rgb(185 149 89 / .45)","accent":"#c9a463","title":"#e4cb92","text":"#e4dccb","muted":"#948e83"}},{"id":"frost-silver","name":"霜银","note":"冷灰底与银白","auto":false,"preview":{"bg":"#111821","head":"linear-gradient(90deg, rgba(150, 166, 184, .08), transparent 56%)","card":"#151c26","line":"rgb(150 166 184 / .45)","accent":"#b4c3d3","title":"#e2eaf3","text":"#e3e8ee","muted":"#8a95a2"}},{"id":"tavern","name":"跟随酒馆","note":"按当前酒馆美化主题配色","auto":true,"preview":null}],"fonts":[{"id":"original","name":"原版","note":"正文默认 · 战斗面板思源宋体，选择器与目录思源黑体","auto":false,"stack":null,"stacks":{"message":"\"Noto Serif SC\", \"Source Han Serif SC\", \"Source Han Serif CN\", serif","panel":"\"Noto Sans SC\", \"Source Han Sans SC\", \"Source Han Sans CN\", \"PingFang SC\", \"Microsoft YaHei\", sans-serif"}},{"id":"song","name":"宋体","note":"标题默认 · 思源宋体","auto":false,"stack":"\"Noto Serif SC\", \"Source Han Serif SC\", \"Source Han Serif CN\", serif","stacks":null},{"id":"sans","name":"思源黑体","note":"无衬线，小字清晰","auto":false,"stack":"\"Noto Sans SC\", \"Source Han Sans SC\", \"Source Han Sans CN\", \"PingFang SC\", \"Microsoft YaHei\", sans-serif","stacks":null},{"id":"kai","name":"楷体","note":"部分手机未内置","auto":false,"stack":"\"Kaiti SC\", \"STKaiti\", \"KaiTi\", \"楷体\", \"BiauKai\", \"Noto Serif SC\", serif","stacks":null},{"id":"hei","name":"黑体","note":"无衬线，小字紧凑","auto":false,"stack":"\"Microsoft YaHei\", \"PingFang SC\", \"Noto Sans SC\", \"Source Han Sans SC\", \"Heiti SC\", sans-serif","stacks":null},{"id":"fangsong","name":"仿宋","note":"细笔古雅","auto":false,"stack":"\"STFangsong\", \"FangSong\", \"仿宋\", \"FangSong_GB2312\", \"Noto Serif SC\", serif","stacks":null},{"id":"tavern","name":"跟随酒馆","note":"使用酒馆正文字体","auto":true,"stack":null,"stacks":null}]};
  const KEY = 'dlc-combat-theme', PULSE = 'dlc-combat-theme-pulse';
  const FONT_KEYS = { title: 'dlc-combat-font-title', body: 'dlc-combat-font-body' };
  const FONT_VARS = { title: '--font-display', body: '--font-body' };
  const ids = new Set(data.themes.map(theme => theme.id)), fontIds = new Set(data.fonts.map(font => font.id));
  const storage = win => { try { return win.localStorage; } catch { return null; } };
  function read(win = window) {
    try { const value = storage(win)?.getItem(KEY); return ids.has(value) ? value : data.defaultTheme; } catch { return data.defaultTheme; }
  }
  // Writing through the host window's Storage makes the event reach every iframe,
  // the calling script's own iframe included.
  function write(id, host = window) {
    if (!ids.has(id)) return false;
    try { storage(host)?.setItem(KEY, id); } catch { return false; }
    return true;
  }
  // Title and body fonts are chosen independently of the colour theme.
  function readFont(kind, win = window) {
    try { const value = storage(win)?.getItem(FONT_KEYS[kind]); return fontIds.has(value) ? value : data.defaultFonts[kind]; } catch { return data.defaultFonts[kind]; }
  }
  function writeFont(kind, id, host = window) {
    if (!FONT_KEYS[kind] || !fontIds.has(id)) return false;
    try { storage(host)?.setItem(FONT_KEYS[kind], id); } catch { return false; }
    return true;
  }
  // surface: 'message' (a battle panel inside a chat message) or 'panel' (picker, directory, settings chips).
  function fontStack(id, hostDoc, surface = 'panel') {
    const font = data.fonts.find(item => item.id === id) || data.fonts.find(item => item.id === data.defaultFonts.body);
    if (font.stacks) return font.stacks[surface] || font.stacks.panel;
    if (!font.auto) return font.stack;
    // The tavern's body font, as actually rendered (themes may override --mainFontFamily).
    try { const family = hostDoc.defaultView.getComputedStyle(hostDoc.body || hostDoc.documentElement).fontFamily; if (family) return family; } catch {}
    return fontStack(data.defaultFonts.body, hostDoc, surface);
  }
  // Asks auto-themed panels to recompute after the tavern theme changed.
  function pulse(host = window) { try { storage(host)?.setItem(PULSE, Date.now() + ':' + Math.random()); } catch {} }

  // ---- colour helpers (sRGB, 0–255 triplets) ----
  function parse(value) {
    const text = String(value || '').trim();
    let match = text.match(/^rgba?\(\s*([\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)(?:[\s,/]+([\d.]+)(%?))?\s*\)$/i);
    if (match) return [match[1], match[2], match[3]].map(Number);
    match = text.match(/^#([0-9a-f]{3}|[0-9a-f]{6})(?:[0-9a-f]{2})?$/i);
    if (!match) return null;
    const hex = match[1].length === 3 ? match[1].replace(/./g, ch => ch + ch) : match[1];
    return [0, 2, 4].map(i => parseInt(hex.slice(i, i + 2), 16));
  }
  const clamp = value => Math.max(0, Math.min(255, Math.round(value)));
  const mix = (a, b, t) => a.map((value, i) => value + (b[i] - value) * t);
  const hex = rgb => '#' + rgb.map(value => clamp(value).toString(16).padStart(2, '0')).join('');
  const trip = rgb => rgb.map(clamp).join(' ');
  const luminance = rgb => {
    const [r, g, b] = rgb.map(value => { const c = clamp(value) / 255; return c <= .03928 ? c / 12.92 : ((c + .055) / 1.055) ** 2.4; });
    return .2126 * r + .7152 * g + .0722 * b;
  };
  const contrast = (a, b) => { const [x, y] = [luminance(a), luminance(b)].sort((p, q) => q - p); return (x + .05) / (y + .05); };
  function hueSat(rgb) {
    const [r, g, b] = rgb.map(value => clamp(value) / 255), max = Math.max(r, g, b), min = Math.min(r, g, b), d = max - min;
    if (!d) return { hue: 0, sat: 0 };
    const hue = max === r ? ((g - b) / d + 6) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
    return { hue: hue * 60, sat: d / (1 - Math.abs(max + min - 1) || 1) };
  }
  // Lowers HSL saturation while keeping hue and lightness.
  function desaturate(rgb, limit) {
    const [r, g, b] = rgb.map(value => clamp(value) / 255), max = Math.max(r, g, b), min = Math.min(r, g, b), l = (max + min) / 2;
    const { hue, sat } = hueSat(rgb); if (sat <= limit) return rgb;
    const c = (1 - Math.abs(2 * l - 1)) * limit, x = c * (1 - Math.abs((hue / 60) % 2 - 1)), m = l - c / 2;
    const [p, q, t] = hue < 60 ? [c, x, 0] : hue < 120 ? [x, c, 0] : hue < 180 ? [0, c, x] : hue < 240 ? [0, x, c] : hue < 300 ? [x, 0, c] : [c, 0, x];
    return [p + m, q + m, t + m].map(value => value * 255);
  }
  const BLACK = [0, 0, 0], WHITE = [255, 255, 255];

  // Derives a full token set from the tavern's SmartTheme colours. The canvas is
  // kept dark because faction, resource and state colours are fixed for dark UI.
  function tavernTokens(doc) {
    let style;
    try { style = doc.defaultView.getComputedStyle(doc.documentElement); } catch { return null; }
    const get = name => parse(style.getPropertyValue(name));
    let bg = get('--SmartThemeBlurTintColor') || get('--SmartThemeChatTintColor');
    let accent = get('--SmartThemeQuoteColor') || get('--SmartThemeEmColor');
    let text = get('--SmartThemeBodyColor');
    if (!bg || !accent || !text) return null;
    for (let i = 0; i < 30 && luminance(bg) > .028; i++) bg = mix(bg, BLACK, .18);
    // An accent that looks like the fixed "editing" blue or "done" green would blur
    // their meaning, so it is pulled toward a neutral silver.
    const { hue, sat } = hueSat(accent);
    const nearState = (hue >= 190 && hue <= 232) || (hue >= 125 && hue <= 172);
    if (sat > .2 && nearState) accent = desaturate(accent, .16);
    for (let i = 0; i < 30 && contrast(accent, bg) < 5; i++) accent = mix(accent, WHITE, .14);
    if (nearState) accent = desaturate(accent, .16);
    for (let i = 0; i < 30 && contrast(text, bg) < 11; i++) text = mix(text, WHITE, .2);
    const bright = mix(accent, WHITE, .38);
    const tokens = {
      'ink-0': hex(bg), 'ink-1': hex(mix(mix(bg, WHITE, .035), accent, .035)), 'ink-2': hex(mix(bg, BLACK, .15)),
      'surface': hex(mix(bg, WHITE, .06)), 'surface-hover': hex(mix(bg, WHITE, .1)), 'raised-a': hex(mix(bg, WHITE, .09)), 'raised-b': hex(mix(bg, WHITE, .05)), 'field': hex(mix(bg, WHITE, .035)),
      'well-a': `rgb(${trip(mix(bg, WHITE, .07))} / .92)`, 'well-b': `rgb(${trip(mix(bg, BLACK, .2))} / .96)`, 'shade-rgb': trip(mix(bg, BLACK, .45)),
      'accent-rgb': trip(mix(accent, bg, .12)), 'gold': hex(accent), 'gold-rgb': trip(accent), 'gold-bright': hex(bright), 'gold-soft': hex(mix(accent, bg, .12)), 'gold-dim': hex(mix(accent, bg, .42)),
      'frame-rgb': trip(mix(accent, bg, .3)), 'glow-rgb': trip(mix(accent, bg, .45)), 'hairline-rgb': trip(mix(accent, WHITE, .2)), 'sheen-rgb': trip(mix(text, WHITE, .5)),
      'accent-text': hex(mix(bright, text, .45)), 'accent-label': hex(mix(accent, text, .45)), 'selected-bg': hex(mix(bg, accent, .13)),
      'btn-a': hex(mix(accent, bg, .5)), 'btn-b': hex(mix(accent, bg, .66)), 'btn-hover-a': hex(mix(accent, bg, .4)), 'btn-hover-b': hex(mix(accent, bg, .58)),
      'btn-text': hex(mix(accent, WHITE, .82)), 'btn-line-rgb': trip(mix(accent, WHITE, .12)),
      'focus': hex(mix(accent, WHITE, .45)), 'text': hex(text), 'text-soft': hex(mix(text, bg, .2)), 'text-key': hex(mix(text, bg, .36)), 'text-muted': hex(mix(text, bg, .42)),
      'neutral-rgb': trip(mix(text, bg, .22)), 'neutral-text': hex(text), 'scrollbar': hex(mix(accent, bg, .55)),
      'panel-bg': `radial-gradient(120% 150% at 0% 0%, rgb(${trip(mix(accent, bg, .45))} / .14), transparent 46%), linear-gradient(160deg, ${hex(mix(mix(bg, WHITE, .035), accent, .035))} 0%, ${hex(bg)} 60%, ${hex(mix(bg, BLACK, .15))} 100%)`,
      'panel-border': `1px solid rgb(${trip(mix(accent, bg, .3))} / .42)`,
      'topline': `linear-gradient(90deg, transparent, rgb(${trip(mix(accent, WHITE, .2))} / .65), transparent)`, 'topline-left': '18px', 'topline-width': 'min(34%, 190px)', 'topline-height': '1px',
      'header-bg': `linear-gradient(90deg, rgb(${trip(mix(accent, bg, .12))} / .08), transparent 58%)`, 'header-hover': `rgb(${trip(mix(accent, bg, .12))} / .06)`, 'header-line': `rgb(${trip(mix(accent, bg, .12))} / .16)`,
      'title-shadow': 'none', 'row-bg': 'rgba(255, 255, 255, .02)', 'row-border': `rgb(${trip(mix(accent, bg, .12))} / .14)`, 'row-edge': `rgb(${trip(mix(accent, bg, .12))} / .18)`,
      'heading': hex(accent), 'entry-text': hex(mix(text, bg, .2)), 'entry-current': hex(bright), 'icon-glow': 'none',
    };
    return Object.fromEntries(Object.entries(tokens).map(([name, value]) => ['--' + name, value]));
  }

  // Applies the stored choice to one root (the regex document element or a
  // script's shadow host); explicit themes come from CSS, the tavern theme inline.
  // 思源宋体 (Noto Serif SC) and 思源黑体 (Noto Sans SC) come from the same Google Fonts
  // address style as the original battle regex. The scripts render in the tavern document,
  // which has neither, so each link is added there once; otherwise Windows falls back to
  // the bitmap SimSun or to another sans font.
  const WEB_FONTS = [
    { id: 'noto-serif-sc', family: 'Noto+Serif+SC', test: stack => /Noto Serif SC/i.test(stack) },
    { id: 'noto-sans-sc', family: 'Noto+Sans+SC', test: stack => /^\s*"?Noto Sans SC/i.test(stack) },
  ];
  function ensureWebFont(doc, font) {
    try {
      if (!doc?.head || doc.querySelector('link[href*="family=' + font.family + '"]')) return;
      const link = doc.createElement('link');
      link.rel = 'stylesheet'; link.href = 'https://fonts.googleapis.com/css2?family=' + font.family + ':wght@400;600;700&display=swap';
      link.setAttribute('data-dlc-font', font.id);
      doc.head.append(link);
    } catch {}
  }
  function applyFonts(target, hostDoc) {
    const hostWin = hostDoc?.defaultView || window;
    // The regex themes its own message document; the scripts theme a host element.
    const surface = target.ownerDocument && target === target.ownerDocument.documentElement ? 'message' : 'panel', stacks = [];
    for (const kind of ['title', 'body']) {
      const id = readFont(kind, hostWin), stack = fontStack(id, hostDoc, surface);
      target.setAttribute('data-dlc-font-' + kind, id);
      target.style.setProperty(FONT_VARS[kind], stack);
      stacks.push(stack);
    }
    for (const font of WEB_FONTS) if (stacks.some(font.test)) ensureWebFont(target.ownerDocument || hostDoc, font);
  }
  function apply(target, hostDoc, id = read(hostDoc?.defaultView || window)) {
    applyFonts(target, hostDoc);
    target.setAttribute('data-dlc-theme', id);
    for (const name of data.tokenNames) target.style.removeProperty(name);
    if (id === 'tavern') {
      const tokens = tavernTokens(hostDoc);
      if (tokens) for (const [name, value] of Object.entries(tokens)) target.style.setProperty(name, value);
      else target.setAttribute('data-dlc-theme', data.defaultTheme);
    }
    return id;
  }
  function watch(win, target, hostDoc, onChange) {
    const handler = event => {
      if (event.key !== KEY && event.key !== PULSE && event.key !== FONT_KEYS.title && event.key !== FONT_KEYS.body && event.key !== null) return;
      // Apply first: an optional call would skip evaluating its argument when no callback is given.
      const id = apply(target, hostDoc);
      onChange?.(id);
    };
    const hostWin = hostDoc?.defaultView;
    win.addEventListener('storage', handler);
    if (hostWin && hostWin !== win) hostWin.addEventListener('storage', handler);
    return () => {
      win.removeEventListener('storage', handler);
      if (hostWin && hostWin !== win) hostWin.removeEventListener('storage', handler);
    };
  }
  // Long-lived scripts notice tavern theme edits and tell the other panels.
  function observeTavern(hostDoc, onChange) {
    const win = hostDoc.defaultView;
    if (!win?.MutationObserver) return () => {};
    let timer = 0, last = '';
    const snapshot = () => { try { const style = win.getComputedStyle(hostDoc.documentElement); return ['--SmartThemeBlurTintColor', '--SmartThemeChatTintColor', '--SmartThemeQuoteColor', '--SmartThemeEmColor', '--SmartThemeBodyColor', '--mainFontFamily'].map(name => style.getPropertyValue(name)).join('|') + '|' + win.getComputedStyle(hostDoc.body || hostDoc.documentElement).fontFamily; } catch { return ''; } };
    last = snapshot();
    const observer = new win.MutationObserver(() => {
      win.clearTimeout(timer);
      timer = win.setTimeout(() => { const next = snapshot(); if (next !== last) { last = next; onChange(); } }, 150);
    });
    observer.observe(hostDoc.documentElement, { attributes: true, attributeFilter: ['style', 'class'] });
    if (hostDoc.body) observer.observe(hostDoc.body, { attributes: true, attributeFilter: ['style', 'class'] });
    return () => { observer.disconnect(); win.clearTimeout(timer); };
  }
  // Colours for the miniature on a settings card; the tavern card is computed live.
  function preview(id, hostDoc) {
    const theme = data.themes.find(item => item.id === id);
    if (!theme?.auto) return theme?.preview || null;
    const t = tavernTokens(hostDoc);
    return t && { bg: t['--ink-1'], head: t['--header-bg'], card: t['--surface'], line: `rgb(${t['--accent-rgb']} / .45)`, accent: t['--gold'], title: t['--gold-bright'], text: t['--text'], muted: t['--text-muted'] };
  }
  // True when any current choice (theme, title font or body font) reads from the tavern.
  const followsTavern = (host = window) => read(host) === 'tavern' || readFont('title', host) === 'tavern' || readFont('body', host) === 'tavern';
  // Panels without their own settings (the battle directory) simply follow the choice.
  function follow(host, target, win = window) {
    const hostDoc = host.document;
    apply(target, hostDoc);
    const stops = [watch(win, target, hostDoc), observeTavern(hostDoc, () => { if (followsTavern(host)) { apply(target, hostDoc); pulse(host); } })];
    return () => stops.forEach(stop => stop());
  }
  return { KEY, PULSE, FONT_KEYS, themes: data.themes, fonts: data.fonts, defaultTheme: data.defaultTheme, defaultFonts: data.defaultFonts, read, write, readFont, writeFont, fontStack, followsTavern, pulse, apply, watch, observeTavern, follow, preview, tavernTokens, contrast, parse, luminance, hueSat };
})();
// 标题栏按钮图标：刷新与关闭改为与齿轮、底部按钮切换相同尺寸的线条图标，四个按钮对齐。
const HeaderIcons={refresh:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M19.4 12.6A7.5 7.5 0 1 1 17.3 6.7"/><path d="M19.6 3.8v4.6H15"/></svg>',close:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" aria-hidden="true"><path d="m6.5 6.5 11 11M17.5 6.5l-11 11"/></svg>'};
// 战斗解析所需的整段聊天：每条消息的编号、正文与角色。直接读取酒馆的聊天数组，结果与酒馆助手
// getChatMessages('0-{{lastMessageId}}', {include_swipes: false}) 中的 message_id、message、role 完全相同，
// 但不再深拷贝每条消息的全部变量与滑动版本——长聊天在手机上每次刷新都要做这份拷贝。
// 取不到酒馆聊天、聊天为空或格式不是酒馆消息时返回 null，调用方照旧使用 getChatMessages。
const ChatTexts = (() => {
  'use strict';
  // The role getChatMessages reports (JS-Slash-Runner src/function/chat_message.ts): narrator messages are system
  // (or unknown when sent as the user), the rest user or assistant.
  const roleOf = message => message.extra?.type === 'narrator' ? (message.is_user ? 'unknown' : 'system') : message.is_user ? 'user' : 'assistant';
  function read(hostWindow) {
    let chat = null;
    try { chat = hostWindow?.SillyTavern?.getContext?.()?.chat; } catch (_) { return null; }
    if (!Array.isArray(chat) || !chat.length || chat.some(message => message && typeof message.mes !== 'string')) return null;
    const result = [];
    chat.forEach((message, id) => { if (message) result.push({ id, text: message.mes, role: roleOf(message) }); });
    return result;
  }
  return { read, roleOf };
})();
// 面板八方向边框与四角拖拽放缩（panel-resize.js）
// 同时支持悬浮面板模式与底部按钮面板模式；双击任一放缩边框即可恢复默认尺寸。
function attachCombatPanelResize({ host, doc, root, panel, minWidth = 320, minHeight = 240, onResize }) {
  const dirs = ['n', 's', 'e', 'w', 'nw', 'ne', 'sw', 'se'];
  let activeCleanup = null;

  function viewportRect() {
    const view = host.visualViewport, margin = 8;
    const left = (view?.offsetLeft || 0) + margin;
    const top = (view?.offsetTop || 0) + margin;
    const right = left + (view?.width || host.innerWidth) - margin * 2;
    const bottom = top + (view?.height || host.innerHeight) - margin * 2;
    return { left, top, right, bottom, width: Math.max(minWidth, right - left), height: Math.max(minHeight, bottom - top) };
  }

  function applySavedFloatingLayout() {
    if (panel.hidden || panel.dataset.bottomEntry === 'true') return false;
    const saved = panel.__dlcCustomRect;
    if (!saved) return false;
    const vp = viewportRect(), origin = root.getBoundingClientRect();
    const w = Math.max(minWidth, Math.min(saved.width, vp.width));
    const h = Math.max(minHeight, Math.min(saved.height, vp.height));
    let absLeft = origin.left + saved.offsetLeft;
    let absTop = origin.top + saved.offsetTop;
    absLeft = Math.max(vp.left, Math.min(absLeft, vp.right - w));
    absTop = Math.max(vp.top, Math.min(absTop, vp.bottom - h));
    saved.offsetLeft = Math.round(absLeft - origin.left);
    saved.offsetTop = Math.round(absTop - origin.top);
    panel.style.width = Math.round(w) + 'px';
    panel.style.height = Math.round(h) + 'px';
    panel.style.maxWidth = 'none';
    panel.style.maxHeight = 'none';
    panel.style.left = saved.offsetLeft + 'px';
    panel.style.top = saved.offsetTop + 'px';
    panel.style.right = 'auto';
    panel.style.bottom = 'auto';
    return true;
  }

  function applySavedBottomLayout() {
    if (panel.hidden || panel.dataset.bottomEntry !== 'true') return;
    const size = panel.__dlcCustomSize;
    if (!size) {
      panel.style.removeProperty('height');
      return;
    }
    const vp = viewportRect();
    const w = Math.max(minWidth, Math.min(size.width, vp.width));
    const h = Math.max(minHeight, Math.min(size.height, vp.height));
    root.style.setProperty('--dlc-mobile-panel-width', Math.round(w) + 'px');
    panel.style.height = Math.round(h) + 'px';
  }

  function resetSize() {
    panel.__dlcCustomSize = null;
    panel.__dlcCustomRect = null;
    panel.style.width = '';
    panel.style.height = '';
    panel.style.maxWidth = '';
    panel.style.maxHeight = '';
    onResize?.();
  }

  for (const dir of dirs) {
    const grip = doc.createElement('div');
    grip.className = 'dlc-resize-handle dlc-resize-' + dir;
    grip.dataset.resizeDir = dir;
    grip.title = '拖动调整面板大小（双击恢复默认尺寸）';
    grip.addEventListener('dblclick', e => {
      e.preventDefault();
      e.stopPropagation();
      resetSize();
    });
    grip.addEventListener('pointerdown', event => {
      if (event.button !== 0 || event.isPrimary === false || panel.hidden) return;
      event.preventDefault();
      event.stopPropagation();
      activeCleanup?.();
      const pointerId = event.pointerId;
      const startX = event.clientX, startY = event.clientY;
      const startBox = panel.getBoundingClientRect();
      panel.classList.add('is-resizing');

      const move = e => {
        if (e.pointerId !== pointerId) return;
        const vp = viewportRect();
        const dx = e.clientX - startX, dy = e.clientY - startY;
        let left = startBox.left, right = startBox.right, top = startBox.top, bottom = startBox.bottom;
        if (dir.includes('e')) right = Math.min(vp.right, Math.max(left + minWidth, startBox.right + dx));
        if (dir.includes('w')) left = Math.max(vp.left, Math.min(right - minWidth, startBox.left + dx));
        if (dir.includes('s')) bottom = Math.min(vp.bottom, Math.max(top + minHeight, startBox.bottom + dy));
        if (dir.includes('n')) top = Math.max(vp.top, Math.min(bottom - minHeight, startBox.top + dy));

        const nextW = Math.round(right - left), nextH = Math.round(bottom - top);
        panel.__dlcCustomSize = { width: nextW, height: nextH };
        if (panel.dataset.bottomEntry === 'true') {
          applySavedBottomLayout();
        } else {
          const origin = root.getBoundingClientRect();
          panel.__dlcCustomRect = {
            width: nextW,
            height: nextH,
            offsetLeft: Math.round(left - origin.left),
            offsetTop: Math.round(top - origin.top),
          };
          applySavedFloatingLayout();
        }
        onResize?.(true);
      };

      const end = e => {
        if (e && e.pointerId !== pointerId) return;
        panel.classList.remove('is-resizing');
        host.removeEventListener('pointermove', move, true);
        host.removeEventListener('pointerup', end, true);
        host.removeEventListener('pointercancel', end, true);
        if (grip.hasPointerCapture?.(pointerId)) grip.releasePointerCapture(pointerId);
        if (activeCleanup === end) activeCleanup = null;
      };

      activeCleanup = end;
      grip.setPointerCapture?.(pointerId);
      host.addEventListener('pointermove', move, true);
      host.addEventListener('pointerup', end, true);
      host.addEventListener('pointercancel', end, true);
    });
    panel.append(grip);
  }

  return {
    syncLayout() {
      if (panel.dataset.bottomEntry === 'true') applySavedBottomLayout();
      else applySavedFloatingLayout();
    },
    resetSize,
    dispose() {
      activeCleanup?.();
    },
  };
}
  // 位置轴里单位名称的读法（正文面板、战斗目录、行动选择器共用）：
  // - 同一位置的多个单位用“、”“/”“／”隔开：单位之间的分隔与“—”相同，如“A(位置2, …)/B(位置2, …)”；几个名字共用一个
  //   “(位置X, …)”时拆成几个单位，位置、面向与备注相同，如“【蓝方】艾琳、莉亚(位置2, …)”；没写阵营的名字沿用前一个名字的阵营。
  //   括号里的分隔符不拆，如“(12/12)”“(冰封、眩晕)”。
  // - 阵营写在名字后面或写成其它括号（“艾琳【蓝方】”“艾琳(蓝方)”“[红方]赤牙狼”）时，改成名字前的“【蓝方】”。
  // - 位置括号后面又跟着括号（“(位置2, 面向正向)(重伤)”）时，并入该单位的备注，不再算作下一个单位的名字。
  // expand() 把位置轴改写成每个单位各带一个“(位置X, …)”、以“ — ”相连的标准写法，各处原有的解析照常读取；
  // 不需要改写时原样返回。base() 去掉名字末尾的括号备注（“艾琳(重伤)”→“艾琳”），供完整名字对不上时按名字配对。
  const AxisNames = (() => {
    const position = /[（(]\s*位置\s*[:：]?\s*(?:[（(\[【［]\s*[+-]?\d+\s*[,，]\s*[+-]?\d+\s*[)）\]】］]|[\[【［]?\s*[+-]?\d+\s*[\]】］]?)\s*(?=[,，;；)）])/g;
    const separator = /^\s*(?:[—–]+|->|→|[,，;；、\/／])?\s*/;
    const listSeparator = /[、\/／]/;
    const leadingMark = /^【\s*(蓝方|藍方|红方|紅方)\s*】/;
    const anyMark = /[【\[［(（]\s*(蓝方|藍方|红方|紅方)\s*[】\]］)）]/;
    const trailingGroup = /\s*(?:\([^()]*\)|（[^（）]*）|\[[^\[\]]*\]|［[^［］]*］|【[^【】]*】)\s*$/;
    const followingGroup = /^\s*(\(([^()]*)\)|（([^（）]*)）)/;

    // The faction mark, wherever and however it is written, as a leading 【蓝方】; [艾琳](重伤) loses the template's square brackets.
    function normalize(name) {
      let text = String(name).trim();
      const found = text.match(anyMark);
      if (found && !(found.index === 0 && leadingMark.test(text))) text = '【' + found[1] + '】' + (text.slice(0, found.index) + text.slice(found.index + found[0].length)).trim();
      return text.replace(/^(【[^【】]*】\s*)?[\[［]([^\[\]［］]+)[\]］](?=\s*[（(])/, (all, faction = '', inner) => faction + inner.trim());
    }

    // Names before one "(位置X, …)", split at top-level separators; a name without a faction mark takes the previous one's.
    function split(text) {
      const names = [];
      let start = 0, depth = 0;
      for (let i = 0; i <= text.length; i++) {
        const ch = text[i];
        if (ch && /[（(\[【［]/.test(ch)) depth++;
        else if (ch && /[)）\]】］]/.test(ch)) depth = Math.max(0, depth - 1);
        if (i === text.length || (depth === 0 && listSeparator.test(ch))) {
          const name = text.slice(start, i).trim();
          if (name) names.push(name);
          start = i + 1;
        }
      }
      let faction = '';
      return names.map(normalize).map(name => {
        const own = name.match(leadingMark);
        if (own) { faction = own[0]; return name; }
        return faction + name;
      });
    }

    // The axis text (after "位置轴:") with every unit written "名称(位置X, …)" and joined by " — ".
    function expand(text) {
      const source = String(text), units = [];
      let end = 0, changed = false;
      for (const match of source.matchAll(position)) {
        if (match.index < end) continue;
        let depth = 1, close = match.index + match[0].length;
        for (; close < source.length; close++) {
          if (/[（(]/.test(source[close])) depth++;
          else if (/[)）]/.test(source[close]) && --depth === 0) break;
        }
        if (depth !== 0) continue;
        const chunk = source.slice(end, match.index), lead = chunk.match(separator)[0];
        if (listSeparator.test(lead)) changed = true;
        const raw = chunk.slice(lead.length).trim(), names = split(raw);
        if (names.length > 1 || (names.length === 1 && names[0] !== raw)) changed = true;
        // Bracket groups right after the position, other than a faction mark, are this unit's notes, so that the next
        // unit's name starts at its own faction mark. After the last unit they are left alone.
        let annotation = source.slice(match.index, close + 1), next = close + 1, group;
        while ((group = source.slice(next).match(followingGroup)) && !/位置/.test(group[1]) && !anyMark.test(group[1])
          && /[（(]\s*位置/.test(source.slice(next + group[0].length))) {
          const note = (group[2] ?? group[3]).trim();
          if (note) annotation = annotation.slice(0, -1) + ', ' + note + annotation.slice(-1);
          next += group[0].length;
          changed = true;
        }
        for (const name of names) units.push(name + annotation);
        end = next;
      }
      return changed && units.length ? units.join(' — ') + source.slice(end) : source;
    }

    // A name without its trailing bracket notes: 艾琳(重伤) → 艾琳, 赤牙狼（精英）[伏击] → 赤牙狼, [艾琳](重伤) → 艾琳.
    function base(name) {
      let value = String(name).trim();
      for (let next = value.replace(trailingGroup, '').trim(); next && next !== value; next = value.replace(trailingGroup, '').trim()) value = next;
      return value.replace(/^[\[［【(（]([^\[\]［］【】()（）]+)[\]］】)）]$/, (all, inner) => inner.trim());
    }

    return { expand, split, normalize, base, separator };
  })();
// A failed/partly unloaded older instance must not strand another launcher.
function runCombatUiCleanup(callbacks) {
  for(const callback of callbacks){try{callback();}catch(error){console.warn('[战斗界面] 清理旧监听时发生异常，继续清理。',error);}}
}
function disposePreviousCombatUi(host,doc,key,rootId) {
  runCombatUiCleanup([()=>host[key]?.dispose()]);
  for(const previous of doc.querySelectorAll('#'+rootId)){
    runCombatUiCleanup([()=>previous.__dlcBattleUiDispose?.(),()=>previous.remove()]);
  }
}
// Tavern Helper owns the native button row. Change only this script's button.
function createMobileScriptEntry({host,doc,root,panel,launcher,toolbar,name,onToggle,onLayout,onModeChange,avoidComposer=false}) {
  const query=host.matchMedia('(max-width: 1000px)');
  let disposed=false,mobile=false,frame=0,eventType='',scriptId='',observer=null,wantedBottom=query.matches;
  let expanded=false,floatingDirection=null,nativeConfirmed=false;
  let nativeGroup=null,styledButton=null,composerNode=null,composerObserver=null;
  let panelObserver=null;
  const settleTimers=new Set();
  const entryStyle=doc.createElement('style');
  const entryOrder=root.id==='dlc-battle-directory'?1:2;
  // Keep the native Vue nodes and their click handlers. In combined QR mode
  // the wrapper is display:contents, so order the actual button as well.
  entryStyle.textContent=`
    [data-dlc-native-entry-group="${root.id}"]{width:auto!important;flex:0 1 auto!important;max-width:calc(50% - 4px)!important;min-width:0!important;order:${entryOrder}!important}
    [data-dlc-native-entry-button="${root.id}"]{order:${entryOrder}!important;white-space:nowrap}
  `;
  const available=typeof getScriptButtons==='function'&&typeof replaceScriptButtons==='function'&&
    typeof getButtonEvent==='function'&&typeof getScriptId==='function'&&typeof eventOn==='function';
  const initialMaxHeight=panel.style.maxHeight,initialMaxWidth=panel.style.maxWidth;
  const initialDisplay=launcher.style.getPropertyValue('display'),initialDisplayPriority=launcher.style.getPropertyPriority('display');
  panel.classList.add('bottom-entry-panel');launcher.classList.add('floating-entry');
  const toggle=doc.createElement('button');toggle.type='button';toggle.className='icon entry-mode-toggle';
  toolbar.insertBefore(toggle,toolbar.querySelector('button'));
  const preferenceKey=()=>root.id+':entry-mode:'+(query.matches?'narrow':'wide');
  function readPreference(){
    try{const value=host.localStorage.getItem(preferenceKey());if(value==='bottom'||value==='floating')return value==='bottom';}catch{}
    return query.matches;
  }
  function paintToggle(){
    toggle.title=wantedBottom?'切换为悬浮入口':'切换为底部按钮';toggle.setAttribute('aria-label',toggle.title);
    toggle.setAttribute('aria-pressed',String(wantedBottom));
    const drawing=wantedBottom?'<rect x="3" y="3" width="18" height="14" rx="2"/><path d="M3 7h18"/><rect x="13" y="13" width="8" height="8" rx="4"/>':'<rect x="3" y="3" width="18" height="18" rx="2"/><path d="M3 15h18M7 18h3M14 18h3"/>';
    toggle.innerHTML='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">'+drawing+'</svg>';
  }
  function nativeButton(){
    const container=scriptId&&doc.getElementById('script_container_'+scriptId);
    return container?[...container.querySelectorAll('.qr--button')].find(node=>node.textContent.trim()===name):null;
  }
  function syncNativeLayout(button){
    const next=wantedBottom?button:null,group=next?.parentElement||null;
    if(nativeGroup!==group){nativeGroup?.removeAttribute('data-dlc-native-entry-group');nativeGroup=group;}
    if(styledButton!==next){styledButton?.removeAttribute('data-dlc-native-entry-button');styledButton=next;}
    if(group&&group.getAttribute('data-dlc-native-entry-group')!==root.id)group.setAttribute('data-dlc-native-entry-group',root.id);
    if(next&&next.getAttribute('data-dlc-native-entry-button')!==root.id)next.setAttribute('data-dlc-native-entry-button',root.id);
    if(next&&!entryStyle.isConnected)doc.head.append(entryStyle);
  }
  function usableButton(button){
    if(!button?.isConnected||!button.getClientRects().length)return false;
    const style=host.getComputedStyle(button);
    if(style.visibility==='hidden'||style.visibility==='collapse'||style.pointerEvents==='none')return false;
    for(let node=button;node;node=node.parentElement){
      if(node.hidden||node.inert)return false;
      const css=host.getComputedStyle(node);
      // display:contents has no painted box; its opacity does not hide children.
      if(css.display==='none'||(css.display!=='contents'&&Number(css.opacity)===0))return false;
    }
    return true;
  }
  function registeredNativeEntry(){
    const get=typeof getAllEnabledScriptButtons==='function'?getAllEnabledScriptButtons:
      host.TavernHelper?.getAllEnabledScriptButtons;
    if(!get||!scriptId)return null;
    try{
      const all=get();
      if(!all||typeof all!=='object'||typeof all.then==='function')return null;
      return Array.isArray(all[scriptId])&&all[scriptId].some(button=>button.button_name===name);
    }catch{return null;}
  }
  function applyEntryVisibility(){
    root.dataset.bottomEntry=String(mobile);
    panel.dataset.bottomEntry=String(mobile);
    // Do not rely solely on a :host descendant selector to hide the launcher.
    // Reapply on every reconciliation, including asynchronous button remounts.
    launcher.hidden=mobile;launcher.setAttribute('aria-hidden',String(mobile));
    if(mobile)launcher.style.setProperty('display','none','important');
    else if(initialDisplay)launcher.style.setProperty('display',initialDisplay,initialDisplayPriority);
    else launcher.style.removeProperty('display');
  }
  function syncExpanded(value){
    // Repeated aria synchronization is not a new opening. Keep the direction
    // throughout dragging, content updates and viewport changes.
    if(expanded!==value){
      expanded=value;floatingDirection=null;
      if(value&&mobile){layout();settleLayout();}
    }
    const button=nativeButton();
    if(button){button.setAttribute('aria-expanded',String(value));button.setAttribute('aria-label',(value?'收起':'打开')+name);}
  }
  function layout(){
    if(!mobile||disposed)return;
    const view=host.visualViewport,viewTop=view?.offsetTop||0,width=view?.width||host.innerWidth;
    let availableBottom=viewTop+(view?.height||host.innerHeight);
    if(avoidComposer){
      const input=doc.getElementById('send_textarea');
      const next=doc.getElementById('send_form')||input?.closest('form')||input;
      if(next!==composerNode){
        composerObserver?.disconnect();composerNode=next;
        if(next&&typeof host.ResizeObserver==='function'){
          composerObserver=new host.ResizeObserver(schedule);composerObserver.observe(next);
        }
      }
      if(next?.getClientRects().length){
        const box=next.getBoundingClientRect(),css=host.getComputedStyle(next);
        if(css.visibility!=='hidden'&&box.bottom>viewTop&&box.top<availableBottom)availableBottom=Math.max(viewTop,box.top);
      }
    }
    const roomWidth=Math.max(0,width-24),roomHeight=Math.max(0,availableBottom-viewTop-24);
    const left=(view?.offsetLeft||0)+12,top=viewTop+12;
    const set=(key,value)=>{const next=value+'px';if(root.style.getPropertyValue(key)!==next)root.style.setProperty(key,next);};
    let center=(view?.offsetLeft||0)+width/2,y=top;
    const limit=query.matches?Infinity:panel.classList.contains('picker')?800:320;
    let panelWidth=Math.max(1,Math.min(limit,roomWidth)),maxHeight=roomHeight;
    set('--dlc-mobile-center',center);set('--dlc-mobile-top',y);
    set('--dlc-mobile-panel-width',panelWidth);set('--dlc-mobile-max-height',maxHeight);
    if(panel.hidden)return;
    // Fixed-position CSS can be scaled/offset by a mobile theme or ancestor.
    // Check the rendered box, rather than deriving its bottom from innerHeight.
    for(let pass=0;pass<2;pass++){
      const box=panel.getBoundingClientRect(),css=host.getComputedStyle(panel);
      const scaleX=box.width/(parseFloat(css.width)||box.width)||1;
      const scaleY=box.height/(parseFloat(css.height)||box.height)||1;
      if(box.width<=roomWidth+.5&&box.height<=roomHeight+.5)break;
      if(box.width>roomWidth+.5){panelWidth=Math.max(0,roomWidth/scaleX);set('--dlc-mobile-panel-width',panelWidth);}
      if(box.height>roomHeight+.5){maxHeight=Math.max(0,roomHeight/scaleY);set('--dlc-mobile-max-height',maxHeight);}
    }
    for(let pass=0;pass<2;pass++){
      const box=panel.getBoundingClientRect(),css=host.getComputedStyle(panel);
      const scaleX=box.width/(parseFloat(css.width)||box.width)||1;
      const scaleY=box.height/(parseFloat(css.height)||box.height)||1;
      const x=left+Math.max(0,(roomWidth-box.width)/2);
      const desiredTop=top+Math.max(0,roomHeight-box.height);
      if(Math.abs(x-box.left)<.5&&Math.abs(desiredTop-box.top)<.5)break;
      center+=(x-box.left)/scaleX;y+=(desiredTop-box.top)/scaleY;
      set('--dlc-mobile-center',center);set('--dlc-mobile-top',y);
    }
  }
  function layoutFloating(){
    if(disposed||mobile||panel.hidden)return;
    const view=host.visualViewport,margin=12,gap=10;
    const left=(view?.offsetLeft||0)+margin,top=(view?.offsetTop||0)+margin;
    const right=left+(view?.width||host.innerWidth)-margin*2,bottom=top+(view?.height||host.innerHeight)-margin*2;
    const anchor=launcher.getBoundingClientRect(),origin=root.getBoundingClientRect();
    if(!floatingDirection)floatingDirection={
      toRight:(anchor.left+anchor.right)/2<=(left+right)/2,
      down:(anchor.top+anchor.bottom)/2<=(top+bottom)/2,
    };
    const {toRight,down}=floatingDirection;
    // Start from the original CSS limits, so dragging away from an edge also
    // restores the available width and height instead of retaining the shrink.
    panel.style.maxWidth=initialMaxWidth;
    panel.style.maxHeight=initialMaxHeight;
    const computed=host.getComputedStyle(panel),cssMaxWidth=computed.maxWidth,cssMax=computed.maxHeight;
    const widthRoom=Math.max(0,toRight?right-anchor.left:anchor.right-left);
    panel.style.maxWidth=cssMaxWidth==='none'?widthRoom+'px':'min('+cssMaxWidth+', '+widthRoom+'px)';
    const room=Math.max(0,down?bottom-anchor.bottom-gap:anchor.top-gap-top);
    panel.style.maxHeight=cssMax==='none'?room+'px':'min('+cssMax+', '+room+'px)';
    const box=panel.getBoundingClientRect();
    const x=Math.max(left,Math.min(toRight?anchor.left:anchor.right-box.width,right-box.width));
    panel.style.left=(x-origin.left)+'px';panel.style.right='auto';
    // Anchor the adjoining edge so expanding a section cannot cover the launcher.
    panel.style.top=down?(Math.min(anchor.bottom+gap,bottom-box.height)-origin.top)+'px':'auto';
    panel.style.bottom=down?'auto':(origin.bottom-Math.max(anchor.top-gap,top+box.height))+'px';
    panel.dataset.expandDirection=(down?'down':'up')+'-'+(toRight?'right':'left');
  }
  function refreshPresence(){
    // The registry also covers asynchronous Vue mounting and a disabled script
    // button switch. Older helpers use DOM detection or a confirmed native click.
    const button=nativeButton();
    syncNativeLayout(button);
    // The helper's enabled-button registry is authoritative. A transient CSS
    // state is not a request to switch back to a floating launcher.
    const registered=registeredNativeEntry();
    const next=!!(wantedBottom&&(registered??(nativeConfirmed||usableButton(button))));
    if(next!==mobile){
      runCombatUiCleanup([()=>onModeChange?.()]);mobile=next;
      if(mobile)settleLayout();
    }
    applyEntryVisibility();
    syncExpanded(!panel.hidden);
  }
  function schedule(){
    if(disposed||frame)return;
    frame=host.requestAnimationFrame(()=>{frame=0;if(disposed)return;refreshPresence();layout();onLayout?.();});
  }
  function settleLayout(){
    for(const timer of settleTimers)host.clearTimeout(timer);settleTimers.clear();
    for(const delay of [80,240,600]){
      const timer=host.setTimeout(()=>{settleTimers.delete(timer);if(mobile&&!panel.hidden)schedule();},delay);
      settleTimers.add(timer);
    }
  }
  function onButtonAnimation(event){
    const button=nativeButton();
    if(button&&event.target?.contains?.(button))schedule();
  }
  function onComposerInput(event){if(composerNode?.contains(event.target))schedule();}
  function setVisible(visible){
    if(!available)return;
    try{
      const buttons=getScriptButtons(),existing=buttons.find(button=>button.name===name);
      if(existing?.visible===visible)return;
      replaceScriptButtons(existing?buttons.map(button=>button.name===name?{...button,visible}:button):[...buttons,{name,visible}]);
    }catch(error){console.warn('[战斗入口] 无法更新底部按钮，保留悬浮入口。',error);}
  }
  function onBreakpoint(){const next=readPreference();if(next!==wantedBottom)nativeConfirmed=false;wantedBottom=next;paintToggle();setVisible(wantedBottom);schedule();}
  function switchMode(){
    wantedBottom=!wantedBottom;nativeConfirmed=false;
    try{host.localStorage.setItem(preferenceKey(),wantedBottom?'bottom':'floating');}catch{}
    paintToggle();setVisible(wantedBottom);schedule();
  }
  toggle.addEventListener('click',switchMode);
  const onClick=()=>{
    if(disposed)return;
    // Even older helper versions without a registry have proved this entry
    // usable when its native event fires. Position before opening the panel.
    nativeConfirmed=true;refreshPresence();layout();onToggle();
  };
  if(available){
    try{scriptId=getScriptId();eventType=getButtonEvent(name);eventOn(eventType,onClick);}
    catch(error){console.warn('[战斗入口] 底部按钮未就绪，保留悬浮入口。',error);scriptId='';}
    if(scriptId){
      observer=new host.MutationObserver(records=>{
        const button=nativeButton();
        // Ignore our positioning/aria updates; watch host button visibility.
        if(records.some(record=>record.type==='childList'||(button&&record.target.contains(button))))schedule();
      });
      observer.observe(doc.documentElement,{childList:true,subtree:true,attributes:true,attributeFilter:['class','style','hidden','inert']});
      onBreakpoint();
    }
  }
  if(!toggle.innerHTML)paintToggle();
  if(!scriptId){toggle.disabled=true;toggle.title='底部入口需要酒馆助手脚本按钮接口';toggle.setAttribute('aria-label',toggle.title);}
  let unbindQuery=()=>{};
  if(typeof query.addEventListener==='function'){
    query.addEventListener('change',onBreakpoint);unbindQuery=()=>query.removeEventListener('change',onBreakpoint);
  }else if(typeof query.addListener==='function'){
    query.addListener(onBreakpoint);unbindQuery=()=>query.removeListener(onBreakpoint);
  }
  host.addEventListener('resize',schedule);
  host.visualViewport?.addEventListener('resize',schedule);
  host.visualViewport?.addEventListener('scroll',schedule);
  const animationEvents=['transitionend','transitioncancel','animationend','animationcancel'];
  for(const event of animationEvents)doc.addEventListener(event,onButtonAnimation,true);
  if(avoidComposer)doc.addEventListener('input',onComposerInput,true);
  if(typeof host.ResizeObserver==='function'){
    panelObserver=new host.ResizeObserver(()=>{if(mobile&&!panel.hidden)schedule();});panelObserver.observe(panel);
  }
  return {
    isMobile:()=>mobile,
    layout,
    layoutFloating,
    syncExpanded,
    focus(){
      const button=mobile?nativeButton():launcher;
      if(button){if(mobile&&!button.hasAttribute('tabindex'))button.tabIndex=-1;try{button.focus({preventScroll:true});}catch{button.focus();}}
    },
    dispose(){
      if(disposed)return;disposed=true;
      runCombatUiCleanup([
        ()=>host.cancelAnimationFrame(frame),()=>observer?.disconnect(),
        ()=>composerObserver?.disconnect(),()=>doc.removeEventListener('input',onComposerInput,true),
        ()=>panelObserver?.disconnect(),()=>{for(const timer of settleTimers)host.clearTimeout(timer);settleTimers.clear();},
        ()=>{nativeGroup?.removeAttribute('data-dlc-native-entry-group');styledButton?.removeAttribute('data-dlc-native-entry-button');entryStyle.remove();},
        ()=>toggle.removeEventListener('click',switchMode),()=>toggle.remove(),unbindQuery,
        ()=>host.removeEventListener('resize',schedule),
        ()=>host.visualViewport?.removeEventListener('resize',schedule),()=>host.visualViewport?.removeEventListener('scroll',schedule),
        ()=>{for(const event of animationEvents)doc.removeEventListener(event,onButtonAnimation,true);},
        ()=>{if(eventType&&typeof eventRemoveListener==='function')eventRemoveListener(eventType,onClick);},
        // Do not remove the helper's shared container or another script's buttons.
        ()=>{if(scriptId)setVisible(false);},
      ]);
    }
  };
}

// Only navigation links pass through this guard; expansion and details stay local.
function createBattleNavigationGuard({host,doc,panel,getIndex,onNavigate,onStatus}) {
  let pending=null,disposed=false;
  const make=(tag,cls,text)=>{const node=doc.createElement(tag);node.className=cls;if(text)node.textContent=text;return node;};
  const layer=make('div','jump-confirm-layer');layer.hidden=true;
  const card=make('section','jump-confirm-card');
  card.setAttribute('role','dialog');card.setAttribute('aria-modal','true');card.setAttribute('aria-label','确认跳转');
  const title=make('h3','jump-confirm-title','确认跳转');
  const message=make('p','jump-confirm-message');message.id='dlc-jump-confirm-message';
  card.setAttribute('aria-describedby',message.id);
  const actions=make('div','jump-confirm-actions');
  const no=make('button','jump-confirm-no','否'),yes=make('button','jump-confirm-yes','是');
  no.type=yes.type='button';actions.append(no,yes);card.append(title,message,actions);layer.append(card);panel.append(layer);
  const focus=node=>{if(node?.isConnected){try{node.focus({preventScroll:true});}catch{node.focus();}}};
  const mobile=()=>host.matchMedia('(max-width: 1000px)').matches||
    (host.matchMedia('(pointer: coarse)').matches&&host.matchMedia('(hover: none)').matches);
  function cancel(restoreFocus=false){
    const origin=pending?.origin;pending=null;layer.hidden=true;
    if(restoreFocus)focus(origin);
  }
  function resolve(battleKey,targetKey,messageStart){
    const battle=getIndex().battles.find(item=>item.key===battleKey);
    if(!battle)return null;
    return messageStart?battle:battle.rounds.flatMap(round=>round.stages).find(stage=>stage.key===targetKey);
  }
  function request(battle,target,{messageStart=false,label}={}){
    if(disposed||!battle||!target)return;
    const current=getIndex(),live=current.battles.find(item=>item.key===battle.key);
    const destination=resolve(battle.key,target.key,messageStart);
    if(!live||!destination)return;
    cancel();
    if(!mobile()||(!messageStart&&live.key===current.currentBattleKey)){
      onNavigate(destination,{messageStart});return;
    }
    const round=live.rounds.find(item=>item.stages.some(stage=>stage.key===target.key));
    const caption=messageStart?live.title:[live.title,label||[round?.title,destination.title].filter(Boolean).join(' · ')].join(' · ');
    pending={battleKey:live.key,targetKey:target.key,messageStart,origin:panel.getRootNode().activeElement};
    message.textContent='是否跳转到「'+caption+'」？';
    layer.hidden=false;focus(no);
  }
  no.addEventListener('click',()=>cancel(true));
  yes.addEventListener('click',()=>{
    const choice=pending;if(!choice||disposed)return;
    cancel(true);
    const destination=resolve(choice.battleKey,choice.targetKey,choice.messageStart);
    if(destination)onNavigate(destination,{messageStart:choice.messageStart});
    else onStatus('目录已变化，请重新选择跳转位置。');
  });
  layer.addEventListener('click',event=>{if(event.target===layer)cancel(true);});
  layer.addEventListener('keydown',event=>{
    if(event.key==='Escape'){event.preventDefault();event.stopPropagation();cancel(true);}
    if(event.key==='Tab'){
      event.preventDefault();event.stopPropagation();
      focus(panel.getRootNode().activeElement===no?yes:no);
    }
  });
  return {request,cancel,dispose(){disposed=true;cancel();layer.remove();}};
}

const MCNameBadge = (() => {
  'use strict';
  const marker = /[（(]\s*MC\s*[=＝]\s*(\d+(?:\.\d+)?)\s*[）)]/gi;
  const controls = new WeakMap();
  let sequence = 0, closeOpen = null;
  const has = value => /[（(]\s*MC\s*[=＝]\s*\d+(?:\.\d+)?\s*[）)]/i.test(String(value ?? ''));
  function badge(doc, value) {
    const number = String(value);
    if (!/^\d+(?:\.\d+)?$/.test(number)) return doc.createTextNode('(MC=' + number + ')');
    const node = doc.createElement('span');
    node.className = 'mc-badge' + (number.length > 2 ? ' mc-badge-wide' : '');
    node.dataset.mc = number;
    node.setAttribute('role', 'img');
    node.setAttribute('aria-label', '巨兽系数 MC=' + number);
    node.title = '巨兽系数 MC=' + number;
    node.innerHTML = '<svg viewBox="0 0 102 48" aria-hidden="true" focusable="false">'
      + '<path class="mc-orca-body" d="M9 22C14 19 20 17 25 16C30 14.5 36 14 40 13.5C43 13 46 2 50 2C53 1 50 8 51 11C52 14 55 15 59 16C73 20 85 27 91 35L97 36L96 39L99 45C94 45 91 41 89 38C76 37 67 33 61 34C49 36 35 37 23 35C13 34 7 33 3.2 30.5C1.3 29.6 2 27 3.5 25.5C5 24 7 23 9 22Z"/>'
      + '<path class="mc-orca-white" d="M3 29C8 28 12 28 17 29C18 31 23 31 26 33C20 35 13 33 7 32Q3 31 3 29Z"/>'
      + '<path class="mc-orca-white" d="M53 35C57 33 58 29 62 28C67 26 74 28 76 31C74 33 69 30 64 31C62 31 60 33 60 34C57 35 55 35 53 35Z"/>'
      + '<path class="mc-orca-saddle" d="M52 14C48 14 47 17 49 20C48 21 47 21 46 21C50 22 52 19 55 17C57 16 58 16 60 16C57 15 54 15 52 14Z"/>'
      + '<ellipse class="mc-orca-white" cx="14" cy="25" rx="4.5" ry="1.7" transform="rotate(-15 14 25)"/>'
      + '<circle class="mc-orca-eye" cx="6.5" cy="27" r=".8"/>'
      + '<path class="mc-orca-fin" d="M22 28C28 28 33 31 35 37C38 45 32 44 26 40C22 36 20 32 22 28Z"/>'
      + '<path class="mc-orca-fin-edge" d="M35 37C38 45 32 44 26 40C22 36 20 32 22 28"/>'
      + '<text class="mc-orca-number" x="43" y="33" text-anchor="middle"' + (number.length > 2 ? ' textLength="27" lengthAdjust="spacingAndGlyphs"' : '') + '>' + number + '</text></svg>';
    return node;
  }
  function decorate(root) {
    if (!root) return root;
    const doc = root.ownerDocument || root;
    const walker = doc.createTreeWalker(root, 4), leaves = [];
    while (walker.nextNode()) {
      const text = walker.currentNode, parent = text.parentElement;
      if (parent && has(text.data) && !parent.closest('script,style,textarea,input,select,svg,.mc-badge,[data-mc-raw]')) leaves.push(text);
    }
    for (const text of leaves) {
      const fragment = doc.createDocumentFragment(); let end = 0;
      for (const match of text.data.matchAll(new RegExp(marker.source, marker.flags))) {
        fragment.append(doc.createTextNode(text.data.slice(end, match.index)), badge(doc, match[1]));
        end = match.index + match[0].length;
      }
      fragment.append(doc.createTextNode(text.data.slice(end))); text.replaceWith(fragment);
    }
    return root;
  }
  function setText(node, value) { node.textContent = String(value ?? ''); return decorate(node); }
  function enhanceSelect(select) {
    if (!select || select.multiple || !Array.from(select.options).some(option => has(option.textContent))) return null;
    if (controls.has(select)) { controls.get(select).refresh(); return controls.get(select).wrapper; }
    const doc = select.ownerDocument, win = doc.defaultView;
    const style = win.getComputedStyle(select), rect = select.getBoundingClientRect();
    const wrapper = doc.createElement('span'); wrapper.className = 'mc-select';
    if (rect.width) wrapper.style.width = Math.ceil(rect.width) + 'px';
    wrapper.style.flex = style.flex || '0 1 auto';
    if (style.minWidth && style.minWidth !== 'auto') wrapper.style.minWidth = 'min(100%, ' + style.minWidth + ')';
    if (style.maxWidth && style.maxWidth !== 'none') wrapper.style.maxWidth = 'min(100%, ' + style.maxWidth + ')';
    for (const [key, value] of [['background', style.backgroundColor], ['color', style.color], ['border', style.borderColor], ['radius', style.borderRadius]]) {
      if (value) wrapper.style.setProperty('--mc-select-' + key, value);
    }
    const trigger = doc.createElement('button'); trigger.type = 'button'; trigger.className = 'mc-select-trigger';
    trigger.setAttribute('role', 'combobox'); trigger.setAttribute('aria-haspopup', 'listbox'); trigger.setAttribute('aria-expanded', 'false');
    const caption = doc.createElement('span'); caption.className = 'mc-select-caption';
    const arrow = doc.createElement('span'); arrow.className = 'mc-select-arrow'; arrow.textContent = '⌄'; arrow.setAttribute('aria-hidden', 'true');
    trigger.append(caption, arrow);
    const menu = doc.createElement('span'); menu.className = 'mc-select-menu'; menu.hidden = true;
    menu.id = 'mc-select-list-' + (++sequence); menu.setAttribute('role', 'listbox');
    const label = select.getAttribute('aria-label') || select.title || '选择单位';
    menu.setAttribute('aria-label', label); trigger.setAttribute('aria-controls', menu.id);
    select.replaceWith(wrapper); wrapper.append(select, trigger, menu);
    select.classList.add('mc-native-select'); select.tabIndex = -1; select.setAttribute('aria-hidden', 'true');
    let active = -1, observer = null, search = '', searchAt = 0, anchorPosition = null;
    const rows = () => Array.from(menu.children);
    const enabled = () => rows().filter(row => !row.disabled);
    function mark(index) {
      active = index;
      rows().forEach((row, i) => row.classList.toggle('mc-option-active', i === active));
      const row = rows()[active];
      if (row) {
        trigger.setAttribute('aria-activedescendant', row.id);
        if (row.offsetTop < menu.scrollTop) menu.scrollTop = row.offsetTop;
        else if (row.offsetTop + row.offsetHeight > menu.scrollTop + menu.clientHeight) menu.scrollTop = row.offsetTop + row.offsetHeight - menu.clientHeight;
      }
    }
    function close() {
      menu.hidden = true; trigger.setAttribute('aria-expanded', 'false'); trigger.removeAttribute('aria-activedescendant');
      doc.removeEventListener('pointerdown', outside, true); win.removeEventListener('resize', close); win.removeEventListener('scroll', scroll, true);
      observer?.disconnect(); observer = null; anchorPosition = null; if (closeOpen === close) closeOpen = null;
    }
    function outside(event) { if (!event.composedPath().includes(wrapper)) close(); }
    function scroll(event) {
      if (menu.contains(event.target) || !anchorPosition) return;
      const now = trigger.getBoundingClientRect();
      if (Math.abs(now.top - anchorPosition.top) > .5 || Math.abs(now.left - anchorPosition.left) > .5) close();
    }
    function choose(index) {
      const option = select.options[index]; if (!option || option.disabled || select.disabled) return;
      const changed = select.selectedIndex !== index;
      select.selectedIndex = index; close(); refresh(); trigger.focus({preventScroll:true});
      if (changed) { select.dispatchEvent(new win.Event('input', {bubbles:true})); select.dispatchEvent(new win.Event('change', {bubbles:true})); }
    }
    function refresh() {
      const nativeStyle = win.getComputedStyle(select);
      for (const [key, value] of [['background', nativeStyle.backgroundColor], ['color', nativeStyle.color], ['border', nativeStyle.borderColor], ['radius', nativeStyle.borderRadius]]) {
        if (value) wrapper.style.setProperty('--mc-select-' + key, value);
      }
      const option = select.options[select.selectedIndex]; setText(caption, option?.textContent || '请选择');
      trigger.disabled = select.disabled;
      trigger.setAttribute('aria-label', label + (option ? '：' + option.textContent : ''));
      menu.replaceChildren();
      Array.from(select.options).forEach((option, index) => {
        const row = doc.createElement('button'); row.type = 'button'; row.className = 'mc-select-option'; row.id = menu.id + '-' + index;
        row.setAttribute('role', 'option'); row.setAttribute('aria-label', option.textContent); row.setAttribute('aria-selected', String(index === select.selectedIndex));
        row.disabled = option.disabled || !!option.parentElement?.disabled; row.setAttribute('aria-disabled', String(row.disabled)); row.dataset.value = option.value;
        setText(row, option.textContent); row.addEventListener('click', () => choose(index)); menu.append(row);
      });
    }
    function open() {
      if (select.disabled) return; closeOpen?.(); refresh(); closeOpen = close;
      menu.hidden = false; trigger.setAttribute('aria-expanded', 'true');
      const bounds = trigger.getBoundingClientRect(), width = Math.min(Math.max(bounds.width, 200), win.innerWidth - 16);
      anchorPosition = {top:bounds.top, left:bounds.left};
      const below = win.innerHeight - bounds.bottom - 8, above = bounds.top - 8, upward = below < 140 && above > below;
      menu.style.width = width + 'px'; menu.style.left = Math.max(8, Math.min(bounds.left, win.innerWidth - width - 8)) + 'px';
      menu.style.maxHeight = Math.max(72, Math.min(300, upward ? above : below)) + 'px';
      menu.style.top = upward ? 'auto' : bounds.bottom + 3 + 'px'; menu.style.bottom = upward ? win.innerHeight - bounds.top + 3 + 'px' : 'auto';
      mark(select.selectedIndex >= 0 && !rows()[select.selectedIndex]?.disabled ? select.selectedIndex : rows().findIndex(row => !row.disabled));
      doc.addEventListener('pointerdown', outside, true); win.addEventListener('resize', close); win.addEventListener('scroll', scroll, true);
      observer = new win.MutationObserver(() => { if (!wrapper.isConnected) close(); });
      observer.observe(wrapper.getRootNode(), {childList:true, subtree:true});
    }
    trigger.addEventListener('click', () => menu.hidden ? open() : close());
    trigger.addEventListener('keydown', event => {
      if (event.key === 'Tab') { close(); return; }
      if (event.key === 'Escape' && !menu.hidden) { event.preventDefault(); event.stopPropagation(); close(); return; }
      if (['ArrowDown','ArrowUp','Home','End'].includes(event.key)) {
        event.preventDefault(); const wasClosed = menu.hidden; if (wasClosed) open();
        const options = enabled(); if (!options.length) return;
        let index = options.findIndex(row => row === rows()[active]);
        if (event.key === 'Home') index = 0;
        else if (event.key === 'End') index = options.length - 1;
        else if (!wasClosed) index = Math.max(0, Math.min(options.length - 1, index + (event.key === 'ArrowDown' ? 1 : -1)));
        mark(rows().indexOf(options[Math.max(0, index)])); return;
      }
      if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); if (menu.hidden) open(); else choose(active); return; }
      if (event.key.length === 1 && !event.ctrlKey && !event.metaKey && !event.altKey) {
        if (menu.hidden) open(); search = Date.now() - searchAt > 700 ? event.key : search + event.key; searchAt = Date.now();
        const index = Array.from(select.options).findIndex((option, i) => !rows()[i].disabled && option.textContent.trim().toLowerCase().startsWith(search.toLowerCase()));
        if (index >= 0) { event.preventDefault(); mark(index); }
      }
    });
    select.addEventListener('change', refresh); select.addEventListener('focus', () => trigger.focus());
    controls.set(select, {wrapper, refresh}); refresh(); return wrapper;
  }
  const syncSelect = select => controls.get(select)?.refresh();
  return {has, badge, decorate, setText, enhanceSelect, syncSelect};
})();

// Both the frontend and directory read names only from the current action's rows.
function actorFromActionRows(stageType, rows) {
  const fieldPattern = stageType === '攻击行动'
    ? /^\s*攻方\s*[:：]\s*(.*?)\s*$/
    : /^战术动作(?:\s*[-—–－]|$)/.test(stageType)
      ? /^\s*(?:单位|單位)\s*[:：]\s*(.*?)\s*$/
      : null;
  if (!fieldPattern) return null;
  for (const row of rows) {
    for (const field of String(row).split(/[|｜]/)) {
      const match = fieldPattern.exec(field);
      if (!match) continue;
      const value = match[1].trim();
      const wrapped = /^\[([^\[\]\r\n]*)\]$/.exec(value);
      return (wrapped ? wrapped[1].trim() : value) || null;
    }
  }
  return null;
}

function readBattleCombatants(battle, bodyFor) {
  const clean = value => String(value ?? '').trim().replace(/\s+/g, ' ');
  const unwrap = value => clean(value).replace(/^(?:\[([^\[\]]+)\]|［([^［］]+)］)$/, (_, a, b) => a || b);
  const nameKey = value => unwrap(value).replace(/[（(]\s*MC\s*[=＝]\s*\d+(?:\.\d+)?\s*[）)]/gi, '')
    .replace(/[（(]\s*\d+\s*\/\s*\d+\s*[）)]\s*$/, '').replace(/\s+/g, '').toLowerCase();
  const markedName = value => {
    const text = AxisNames.normalize(clean(value));
    const marker = /^(?:【\s*(蓝方|藍方|红方|紅方)\s*】|\[\s*(蓝方|藍方|红方|紅方)\s*\])\s*/.exec(text);
    return { name: unwrap(marker ? text.slice(marker[0].length) : text), side: marker ? (/^[蓝藍]/.test(marker[1] || marker[2]) ? 'blue' : 'red') : null };
  };
  const preparation = battle.rounds.find(round => round.kind === 'preparation');
  const sourceRound = preparation || battle.rounds.find(round => round.stages.some(stage => stage.baseTitle === '战况总览'));
  const sourceTitle = preparation ? '资源总结' : '战况总览';
  const sourceStages = (sourceRound?.stages || []).filter(stage => stage.baseTitle === sourceTitle);
  // Preparation summaries can be split across panels; otherwise use the first overview only.
  const rosterStages = preparation ? sourceStages : sourceStages.slice(0, 1);
  const participants = [], seen = new Set();
  const number = '[+＋\\-－]?(?:[0-9０-９]+(?:[.．][0-9０-９]+)?|[.．][0-9０-９]+)';
  const symbolicPart = '[A-Za-z0-9.\\u0391-\\u03A9\\u03B1-\\u03C9\\u03D0-\\u03D7\\u03F0-\\u03F5+\\-*×÷^]+';
  const symbolic = symbolicPart + '(?:\\s*\\/\\s*' + symbolicPart + ')+\\s*[（(]\\s*' + symbolicPart + '\\s*%\\s*[)）]';
  const resourceRow = new RegExp('^(.*?)\\s*[:：]\\s*HP\\s*[:：]?\\s*[\\[［【]?\\s*(?:' + number + '|' + symbolic + ')', 'i');
  for (const line of rosterStages.map(stage => bodyFor(stage)).join('\n').split(/\r?\n/)) {
    const row = /^\s*[|｜](.*)[|｜]\s*$/.exec(line);
    if (!row) continue;
    const field = row[1].split(/[|｜]/)[0].trim();
    const match = resourceRow.exec(field);
    if (!match) continue;
    const person = markedName(match[1]);
    if (!person.name || /^(?:常驻|常駐|状态|狀態|环境|環境|资源|資源|演算|回合|总计|總計|坐标范围|座標範圍)(?:\s*[(（].*[)）])?$/.test(person.name)) continue;
    const key = (person.side || '') + ':' + person.name.replace(/\s+/g, '').toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key); participants.push(person);
  }
  // Use explicit sides on the initial axis in the same preparation/round; never infer sides from facing or user identity.
  const axisStage = sourceRound?.stages.find(stage => stage.baseTitle === '站位与距离' && /位置[轴軸]\s*[:：]/.test(bodyFor(stage)));
  const sides = new Map(), baseSides = new Map();
  for (const field of String(axisStage ? bodyFor(axisStage) : '').matchAll(/位置[轴軸]\s*[:：]\s*([^|｜\r\n]*)/g)) {
    const text = AxisNames.expand(field[1]);
    let end = 0;
    for (const position of text.matchAll(/[（(]\s*位置\s*[:：]?\s*(?:[（(\[【［]\s*[+\-]?\d+\s*[,，]\s*[+\-]?\d+\s*[)）\]】］]|[\[【［]?\s*[+\-]?\d+\s*[\]】］]?)\s*(?=[,，;；)）])/g)) {
      if (position.index < end) continue;
      let depth = 1, close = position.index + position[0].length;
      for (; close < text.length; close++) {
        if (/[（(]/.test(text[close])) depth++;
        else if (/[)）]/.test(text[close]) && --depth === 0) break;
      }
      if (depth) continue;
      const person = markedName(text.slice(end, position.index).replace(/^\s*(?:[—–]+|->|→|[,，;；])?\s*/, ''));
      end = close + 1;
      if (!person.name || !person.side) continue;
      const key = nameKey(person.name);
      if (!sides.has(key)) sides.set(key, person.side);
      else if (sides.get(key) !== person.side) sides.set(key, null);
      const loose = AxisNames.base(key);
      if (!baseSides.has(loose)) baseSides.set(loose, person.side);
      else if (baseSides.get(loose) !== person.side) baseSides.set(loose, null);
    }
  }
  for (const person of participants) if (!person.side) person.side = sides.get(nameKey(person.name)) || baseSides.get(AxisNames.base(nameKey(person.name))) || null;
  return participants;
}

function buildBattleIndex(messages, readActorFromRows = actorFromActionRows) {
  const sections = [];
  const sourceOrders = new WeakMap();
  const stageBodies = new Map();
  const streamingStageKeys = new Set();
  const messageContexts = new Map();
  const orderedMessages = [...(messages || [])].sort((left, right) => left.id - right.id);
  const assistantBefore = new Map(), assistantThrough = new Map(), messageRoles = new Map();
  let assistantCount = 0;
  for (const message of orderedMessages) {
    assistantBefore.set(message.id, assistantCount);
    if (message.role === 'assistant' || message.role == null) assistantCount += 1;
    assistantThrough.set(message.id, assistantCount);
    messageRoles.set(message.id, message.role);
  }
  let sourceOrder = 0;
  const parseContext = text => {
    const clean = value => value.replace(/\s+/g, ' ').trim();
    const separator = /[@＠]/.exec(text);
    const timeAndPlace = separator ? [text.slice(0, separator.index), text.slice(separator.index + 1)] : [text, ''];
    const weatherSeparator = /[|｜]/.exec(separator ? timeAndPlace[1] : timeAndPlace[0]);
    let time = timeAndPlace[0];
    let location = timeAndPlace[1];
    let weather = '';
    if (weatherSeparator) {
      const value = separator ? location : time;
      weather = value.slice(weatherSeparator.index + 1);
      if (separator) location = value.slice(0, weatherSeparator.index);
      else time = value.slice(0, weatherSeparator.index);
    }
    time = clean(time);
    const dateParts = /(复兴纪元\s*[0-9０-９]+\s*年)[\s\-‐‑‒–—－]*([0-9０-９]{1,2})\s*月[\s\-‐‑‒–—－]*([0-9０-９]{1,2})\s*日/.exec(time);
    const date = dateParts ? `${dateParts[1]}${dateParts[2]}月${dateParts[3]}日`.replace(/\s+/g, '').replace(/[０-９]/g, value => String.fromCharCode(value.charCodeAt(0) - 65248)) : '';
    return { date, time, location: clean(location), weather: clean(weather) };
  };
  const contextFor = stage => {
    const source = messageContexts.get(stage.messageId);
    const block = source?.blocks[stage.blockIndex];
    if (!block) return null;
    const preceding = source.tags.filter(tag => tag.end <= block.start).at(-1);
    // Only a sole trailing tag is unambiguous; a later battle's opening tag must not be borrowed.
    const trailing = source.tags.length === 1 && source.tags[0].start >= source.blocks.at(-1).end ? source.tags[0] : null;
    const selected = preceding || trailing;
    return selected ? parseContext(selected.text) : null;
  };
  const traditional = '戰鬥資總結況覽動順與離範圍參術擊傷準計單狀態維護經驗顯時選條觸發當';
  const simplified = '战斗资总结况览动顺与离范围参术击伤准计单状态维护经验显时选条触发当';
  const normalize = value => value.replace(/[戰鬥資總結況覽動順與離範圍參術擊傷準計單狀態維護經驗顯時選條觸發當]/g, character => simplified[traditional.indexOf(character)]);
  const supported = /^(战前资源推演|资源总结|回合结算|战况总览|行动顺序|站位与距离|范围参考|战术动作(?:\s*[-—–－]\s*[^()（）]+)?|攻击行动|伤害基准计算|结算清单|状态维护|回合结束|战意判定|战斗结算|经验结算)(?:\s*[（(](?:存在时显示|可选|条件触发|战斗结束时)[)）])?$/;
  for (const message of orderedMessages) {
    const text = String(message.text || '');
    const contextSource = {
      tags: [...text.matchAll(/<tp\b[^>]*>((?:(?!<\/?tp\b)[\s\S])*?)<\/tp\s*>/gi)].map(match => ({ start: match.index, end: match.index + match[0].length, text: match[1] })),
      blocks: [],
    };
    messageContexts.set(message.id, contextSource);
    const blocks = BattleReplayEngine.matchActionBlocks(text);
    let blockIndex = 0;
    for (const block of blocks) {
      contextSource.blocks.push({ start: block.index, end: block.index + block[0].length });
      const headings = [...block[1].matchAll(/^[\t ]*\{([^{}\r\n]+)\}[\t ]*\r?$/gm)];
      headings.forEach((heading, sectionIndex) => {
        const order = sourceOrder++;
        const rawTitle = heading[1].trim();
        const match = supported.exec(normalize(rawTitle).replace(/^战斗总览/, '战况总览'));
        if (!rawTitle) return;
        const baseTitle = match ? match[1].replace(/\s*[-—–－]\s*/g, ' - ').trim() : rawTitle;
        const body = block[1].slice(heading.index + heading[0].length, headings[sectionIndex + 1]?.index);
        const rows = body.split(/\r?\n/).map(line => line.trim()).filter(line => /^\|.*\|$/.test(line));
        const actor = match ? readActorFromRows(baseTitle, rows) : null;
        const displayTitle = actor ? `${actor}: ${baseTitle}` : baseTitle;
        let number = null;
        if (baseTitle === '战况总览') {
          const digits = /(?:^|[|｜\n])\s*(?:当前)?回合\s*[:：]\s*[\[【［]?\s*([0-9０-９]+)(?=\s*[\]】］|｜\r\n]|\s*$)/m.exec(normalize(body))?.[1];
          if (digits) {
            const parsed = Number(digits.replace(/[０-９]/g, value => String.fromCharCode(value.charCodeAt(0) - 65248)));
            if (Number.isSafeInteger(parsed)) number = parsed;
          }
        }
        const stageKey = `m${message.id}:b${blockIndex}:s${sectionIndex}`;
        stageBodies.set(stageKey, body);
        if (!/<\/action_info\s*>$/i.test(block[0]) && sectionIndex === headings.length - 1) streamingStageKeys.add(stageKey);
        sections.push({
          key: `m${message.id}:b${blockIndex}:s${sectionIndex}`,
          title: displayTitle,
          displayTitle,
          actor,
          baseTitle,
          rawTitle,
          isCombatStage: !!match,
          parentKey: null,
          sourceOrder: order,
          messageId: message.id,
          blockIndex,
          sectionIndex,
          number,
        });
      });
      blockIndex += 1;
    }
  }

  // Generic prefaces belong to the next known stage when it is in the same source block.
  // This retains custom prefaces without allowing an independent production panel to create a battle.
  const prefixTarget = new Map(), prefixes = new Map();
  let nextControl = null;
  for (let index = sections.length - 1; index >= 0; index -= 1) {
    const stage = sections[index];
    if (nextControl && (nextControl.messageId !== stage.messageId || nextControl.blockIndex !== stage.blockIndex)) nextControl = null;
    if (stage.isCombatStage) nextControl = stage;
    else if (nextControl && (messageRoles.get(stage.messageId) === 'assistant' || messageRoles.get(stage.messageId) == null)) prefixTarget.set(stage.key, nextControl.key);
  }
  let previousControl = null, previousBlock = '';
  for (const stage of sections) {
    const blockKey = `${stage.messageId}:${stage.blockIndex}`;
    if (blockKey !== previousBlock) { previousControl = null; previousBlock = blockKey; }
    if (stage.isCombatStage) previousControl = stage;
    else if (previousControl && previousControl.baseTitle !== '战斗结算') prefixTarget.delete(stage.key);
    const target = prefixTarget.get(stage.key);
    if (target) { if (!prefixes.has(target)) prefixes.set(target, []); prefixes.get(target).push(stage); }
  }

  const battles = [];
  let battle = null;
  let round = null;
  let lastNumber = null;
  let pending = [];
  let lastAcceptedMessageId = null;
  const anchor = stage => ({ messageId: stage.messageId, blockIndex: stage.blockIndex, sectionIndex: stage.sectionIndex });
  const startBattle = stage => {
    battle = { key: `battle:${stage.key}`, title: `战斗 ${battles.length + 1}`, ...anchor(stage), context: contextFor(stage), rounds: [], closed: false };
    battles.push(battle);
    round = null;
    lastNumber = null;
    lastAcceptedMessageId = null;
  };
  const startRound = (stage, kind, number = null) => {
    if (!battle || battle.closed) startBattle(stage);
    round = {
      key: `round:${stage.key}`,
      title: kind === 'preparation' ? '战前准备' : number === null ? '未标明回合' : `第${number}回合`,
      number,
      kind,
      ...anchor(stage),
      stages: [],
    };
    battle.rounds.push(round);
    return round;
  };
  const append = stage => {
    const { number, sourceOrder: order, ...entry } = stage;
    sourceOrders.set(entry, order);
    round.stages.push(entry);
    lastAcceptedMessageId = stage.messageId;
  };
  const flush = () => {
    if (!pending.length) return;
    if (!battle || battle.closed || !round || round.kind === 'preparation') startRound(pending[0], 'unknown');
    pending.forEach(append);
    pending = [];
  };

  for (const stage of sections) {
    const name = stage.baseTitle;
    if (!stage.isCombatStage) {
      if (prefixTarget.has(stage.key)) continue;
      const role = messageRoles.get(stage.messageId);
      if (role != null && role !== 'assistant') continue;
      if (pending.length) {
        const pendingIdle = (assistantBefore.get(stage.messageId) || 0) - (assistantThrough.get(pending.at(-1).messageId) || 0);
        if (pendingIdle < 2) pending.push(stage);
        else flush();
        continue;
      }
      const idleReplies = (assistantBefore.get(stage.messageId) || 0) - (assistantThrough.get(lastAcceptedMessageId) || 0);
      if (battle && !battle.closed && round && idleReplies < 2) append(stage);
      continue;
    }
    const prefix = prefixes.get(stage.key) || [];
    if (name === '经验结算' && battle?.closed && round && !pending.length) {
      prefix.forEach(append);
      append(stage);
      continue;
    }
    if (name === '回合结算') {
      pending.push(...prefix, stage);
      continue;
    }
    if (name === '战况总览') {
      const first = pending[0] || prefix[0] || stage;
      if (!battle || battle.closed || (stage.number !== null && lastNumber !== null && stage.number < lastNumber)) startBattle(first);
      if (!round || round.kind === 'preparation' || stage.number === null || round.number !== stage.number) {
        startRound(first, stage.number === null ? 'unknown' : 'round', stage.number);
      }
      if (stage.number !== null) lastNumber = stage.number;
      pending.forEach(append);
      pending = [];
      prefix.forEach(append);
      append(stage);
      continue;
    }
    flush();
    if (name === '战前资源推演' || name === '资源总结') {
      if (!battle || battle.closed || (round && round.kind !== 'preparation')) startBattle(prefix[0] || stage);
      if (!round) startRound(prefix[0] || stage, 'preparation');
    } else {
      // Preparation may include an axis and existing areas, only after a preparation marker in this block.
      const preparationSupplement = round?.kind === 'preparation'
        && (name === '站位与距离' || name === '范围参考')
        && round.stages.some(entry => entry.messageId === stage.messageId && entry.blockIndex === stage.blockIndex
          && (entry.baseTitle === '战前资源推演' || entry.baseTitle === '资源总结'));
      if (!battle || battle.closed || !round || (round.kind === 'preparation' && !preparationSupplement)) {
        startRound(prefix[0] || stage, 'unknown');
      }
    }
    prefix.forEach(append);
    append(stage);
    if (name === '战斗结算') battle.closed = true;
  }
  flush();

  for (const item of battles) {
    item.combatants = readBattleCombatants(item, stage => stageBodies.get(stage.key) || '');
    for (const group of item.rounds) {
      const totals = new Map();
      const counts = new Map();
      let attack = null;
      let previousOrder = null;
      group.stages.forEach(stage => totals.set(stage.displayTitle, (totals.get(stage.displayTitle) || 0) + 1));
      group.stages.forEach(stage => {
        stage.occurrence = (counts.get(stage.displayTitle) || 0) + 1;
        counts.set(stage.displayTitle, stage.occurrence);
        if (totals.get(stage.displayTitle) > 1) stage.title = `${stage.displayTitle}（${stage.occurrence}）`;
        const order = sourceOrders.get(stage);
        if (previousOrder !== null && order !== previousOrder + 1) attack = null;
        if (stage.baseTitle === '攻击行动') attack = stage;
        else if (stage.baseTitle === '伤害基准计算' || stage.baseTitle === '结算清单') stage.parentKey = attack?.key || null;
        else attack = null;
        previousOrder = order;
      });
    }
  }
  const indexResult = { battles, bodyLengthSum: [...stageBodies.values()].reduce((n, s) => n + s.length, 0), unclosedCount: streamingStageKeys.size };
  Object.defineProperty(indexResult, 'stageBodies', { value: stageBodies, enumerable: false });
  Object.defineProperty(indexResult, 'streamingStageKeys', { value: streamingStageKeys, enumerable: false });
  return indexResult;
}

/* Font Awesome Free 6.5.1 by @fontawesome - https://fontawesome.com License - https://fontawesome.com/license/free (Icons: CC BY 4.0, Fonts: SIL OFL 1.1, Code: MIT License) Copyright 2023 Fonticons, Inc.
 * Official solid SVG paths; embedded locally with unchanged geometry.
 * Original SVG files and LICENSE.txt: ./fontawesome-6.5.1/
 */
const stageIconConfig = {
  "站位与距离": {
    "icon": "arrows-left-right",
    "color": "#ffd700"
  },
  "站位與距離": {
    "icon": "arrows-left-right",
    "color": "#ffd700"
  },
  "范围参考": {
    "icon": "ruler-horizontal",
    "color": "#d6bcfa"
  },
  "範圍參考": {
    "icon": "ruler-horizontal",
    "color": "#d6bcfa"
  },
  "回合结束": {
    "icon": "hourglass-end",
    "color": "#e8d5b7"
  },
  "回合結束": {
    "icon": "hourglass-end",
    "color": "#e8d5b7"
  },
  "战况总览": {
    "icon": "scroll",
    "color": "#ffd700"
  },
  "戰況總覽": {
    "icon": "scroll",
    "color": "#ffd700"
  },
  "行动顺序": {
    "icon": "hourglass-half",
    "color": "#63b3ed"
  },
  "行動順序": {
    "icon": "hourglass-half",
    "color": "#63b3ed"
  },
  "攻击行动": {
    "icon": "crosshairs",
    "color": "#fc8181"
  },
  "攻擊行動": {
    "icon": "crosshairs",
    "color": "#fc8181"
  },
  "伤害基准计算": {
    "icon": "calculator",
    "color": "#ed8936"
  },
  "傷害基準計算": {
    "icon": "calculator",
    "color": "#ed8936"
  },
  "结算清单": {
    "icon": "list-check",
    "color": "#68d391"
  },
  "結算清單": {
    "icon": "list-check",
    "color": "#68d391"
  },
  "战术动作": {
    "icon": "chess-knight",
    "color": "#9f7aea"
  },
  "戰術動作": {
    "icon": "chess-knight",
    "color": "#9f7aea"
  },
  "战意判定": {
    "icon": "heart-crack",
    "color": "#f56565"
  },
  "戰意判定": {
    "icon": "heart-crack",
    "color": "#f56565"
  },
  "战斗结算": {
    "icon": "flag-checkered",
    "color": "#48bb78"
  },
  "戰鬥結算": {
    "icon": "flag-checkered",
    "color": "#48bb78"
  },
  "经验结算": {
    "icon": "chart-line",
    "color": "#f6e05e"
  },
  "經驗結算": {
    "icon": "chart-line",
    "color": "#f6e05e"
  },
  "生产准备": {
    "icon": "hammer",
    "color": "#ed8936"
  },
  "生產準備": {
    "icon": "hammer",
    "color": "#ed8936"
  },
  "制作检定": {
    "icon": "flask",
    "color": "#63b3ed"
  },
  "製作檢定": {
    "icon": "flask",
    "color": "#63b3ed"
  },
  "生产结算": {
    "icon": "box-open",
    "color": "#48bb78"
  },
  "生產結算": {
    "icon": "box-open",
    "color": "#48bb78"
  }
};
const stageIconData = {
  "arrows-left-right": {
    "viewBox": "0 0 512 512",
    "paths": [
      "M406.6 374.6l96-96c12.5-12.5 12.5-32.8 0-45.3l-96-96c-12.5-12.5-32.8-12.5-45.3 0s-12.5 32.8 0 45.3L402.7 224l-293.5 0 41.4-41.4c12.5-12.5 12.5-32.8 0-45.3s-32.8-12.5-45.3 0l-96 96c-12.5 12.5-12.5 32.8 0 45.3l96 96c12.5 12.5 32.8 12.5 45.3 0s12.5-32.8 0-45.3L109.3 288l293.5 0-41.4 41.4c-12.5 12.5-12.5 32.8 0 45.3s32.8 12.5 45.3 0z"
    ]
  },
  "ruler-horizontal": {
    "viewBox": "0 0 640 512",
    "paths": [
      "M0 336c0 26.5 21.5 48 48 48l544 0c26.5 0 48-21.5 48-48l0-160c0-26.5-21.5-48-48-48l-64 0 0 80c0 8.8-7.2 16-16 16s-16-7.2-16-16l0-80-64 0 0 80c0 8.8-7.2 16-16 16s-16-7.2-16-16l0-80-64 0 0 80c0 8.8-7.2 16-16 16s-16-7.2-16-16l0-80-64 0 0 80c0 8.8-7.2 16-16 16s-16-7.2-16-16l0-80-64 0 0 80c0 8.8-7.2 16-16 16s-16-7.2-16-16l0-80-64 0c-26.5 0-48 21.5-48 48L0 336z"
    ]
  },
  "hourglass-end": {
    "viewBox": "0 0 384 512",
    "paths": [
      "M32 0C14.3 0 0 14.3 0 32S14.3 64 32 64V75c0 42.4 16.9 83.1 46.9 113.1L146.7 256 78.9 323.9C48.9 353.9 32 394.6 32 437v11c-17.7 0-32 14.3-32 32s14.3 32 32 32H64 320h32c17.7 0 32-14.3 32-32s-14.3-32-32-32V437c0-42.4-16.9-83.1-46.9-113.1L237.3 256l67.9-67.9c30-30 46.9-70.7 46.9-113.1V64c17.7 0 32-14.3 32-32s-14.3-32-32-32H320 64 32zM96 75V64H288V75c0 25.5-10.1 49.9-28.1 67.9L192 210.7l-67.9-67.9C106.1 124.9 96 100.4 96 75z"
    ]
  },
  "scroll": {
    "viewBox": "0 0 576 512",
    "paths": [
      "M0 80v48c0 17.7 14.3 32 32 32H48 96V80c0-26.5-21.5-48-48-48S0 53.5 0 80zM112 32c10 13.4 16 30 16 48V384c0 35.3 28.7 64 64 64s64-28.7 64-64v-5.3c0-32.4 26.3-58.7 58.7-58.7H480V128c0-53-43-96-96-96H112zM464 480c61.9 0 112-50.1 112-112c0-8.8-7.2-16-16-16H314.7c-14.7 0-26.7 11.9-26.7 26.7V384c0 53-43 96-96 96H368h96z"
    ]
  },
  "hourglass-half": {
    "viewBox": "0 0 384 512",
    "paths": [
      "M32 0C14.3 0 0 14.3 0 32S14.3 64 32 64V75c0 42.4 16.9 83.1 46.9 113.1L146.7 256 78.9 323.9C48.9 353.9 32 394.6 32 437v11c-17.7 0-32 14.3-32 32s14.3 32 32 32H64 320h32c17.7 0 32-14.3 32-32s-14.3-32-32-32V437c0-42.4-16.9-83.1-46.9-113.1L237.3 256l67.9-67.9c30-30 46.9-70.7 46.9-113.1V64c17.7 0 32-14.3 32-32s-14.3-32-32-32H320 64 32zM96 75V64H288V75c0 19-5.6 37.4-16 53H112c-10.3-15.6-16-34-16-53zm16 309c3.5-5.3 7.6-10.3 12.1-14.9L192 301.3l67.9 67.9c4.6 4.6 8.6 9.6 12.1 14.9H112z"
    ]
  },
  "crosshairs": {
    "viewBox": "0 0 512 512",
    "paths": [
      "M256 0c17.7 0 32 14.3 32 32V42.4c93.7 13.9 167.7 88 181.6 181.6H480c17.7 0 32 14.3 32 32s-14.3 32-32 32H469.6c-13.9 93.7-88 167.7-181.6 181.6V480c0 17.7-14.3 32-32 32s-32-14.3-32-32V469.6C130.3 455.7 56.3 381.7 42.4 288H32c-17.7 0-32-14.3-32-32s14.3-32 32-32H42.4C56.3 130.3 130.3 56.3 224 42.4V32c0-17.7 14.3-32 32-32zM107.4 288c12.5 58.3 58.4 104.1 116.6 116.6V384c0-17.7 14.3-32 32-32s32 14.3 32 32v20.6c58.3-12.5 104.1-58.4 116.6-116.6H384c-17.7 0-32-14.3-32-32s14.3-32 32-32h20.6C392.1 165.7 346.3 119.9 288 107.4V128c0 17.7-14.3 32-32 32s-32-14.3-32-32V107.4C165.7 119.9 119.9 165.7 107.4 224H128c17.7 0 32 14.3 32 32s-14.3 32-32 32H107.4zM256 224a32 32 0 1 1 0 64 32 32 0 1 1 0-64z"
    ]
  },
  "calculator": {
    "viewBox": "0 0 384 512",
    "paths": [
      "M64 0C28.7 0 0 28.7 0 64V448c0 35.3 28.7 64 64 64H320c35.3 0 64-28.7 64-64V64c0-35.3-28.7-64-64-64H64zM96 64H288c17.7 0 32 14.3 32 32v32c0 17.7-14.3 32-32 32H96c-17.7 0-32-14.3-32-32V96c0-17.7 14.3-32 32-32zm32 160a32 32 0 1 1 -64 0 32 32 0 1 1 64 0zM96 352a32 32 0 1 1 0-64 32 32 0 1 1 0 64zM64 416c0-17.7 14.3-32 32-32h96c17.7 0 32 14.3 32 32s-14.3 32-32 32H96c-17.7 0-32-14.3-32-32zM192 256a32 32 0 1 1 0-64 32 32 0 1 1 0 64zm32 64a32 32 0 1 1 -64 0 32 32 0 1 1 64 0zm64-64a32 32 0 1 1 0-64 32 32 0 1 1 0 64zm32 64a32 32 0 1 1 -64 0 32 32 0 1 1 64 0zM288 448a32 32 0 1 1 0-64 32 32 0 1 1 0 64z"
    ]
  },
  "list-check": {
    "viewBox": "0 0 512 512",
    "paths": [
      "M152.1 38.2c9.9 8.9 10.7 24 1.8 33.9l-72 80c-4.4 4.9-10.6 7.8-17.2 7.9s-12.9-2.4-17.6-7L7 113C-2.3 103.6-2.3 88.4 7 79s24.6-9.4 33.9 0l22.1 22.1 55.1-61.2c8.9-9.9 24-10.7 33.9-1.8zm0 160c9.9 8.9 10.7 24 1.8 33.9l-72 80c-4.4 4.9-10.6 7.8-17.2 7.9s-12.9-2.4-17.6-7L7 273c-9.4-9.4-9.4-24.6 0-33.9s24.6-9.4 33.9 0l22.1 22.1 55.1-61.2c8.9-9.9 24-10.7 33.9-1.8zM224 96c0-17.7 14.3-32 32-32H480c17.7 0 32 14.3 32 32s-14.3 32-32 32H256c-17.7 0-32-14.3-32-32zm0 160c0-17.7 14.3-32 32-32H480c17.7 0 32 14.3 32 32s-14.3 32-32 32H256c-17.7 0-32-14.3-32-32zM160 416c0-17.7 14.3-32 32-32H480c17.7 0 32 14.3 32 32s-14.3 32-32 32H192c-17.7 0-32-14.3-32-32zM48 368a48 48 0 1 1 0 96 48 48 0 1 1 0-96z"
    ]
  },
  "chess-knight": {
    "viewBox": "0 0 448 512",
    "paths": [
      "M96 48L82.7 61.3C70.7 73.3 64 89.5 64 106.5V238.9c0 10.7 5.3 20.7 14.2 26.6l10.6 7c14.3 9.6 32.7 10.7 48.1 3l3.2-1.6c2.6-1.3 5-2.8 7.3-4.5l49.4-37c6.6-5 15.7-5 22.3 0c10.2 7.7 9.9 23.1-.7 30.3L90.4 350C73.9 361.3 64 380 64 400H384l28.9-159c2.1-11.3 3.1-22.8 3.1-34.3V192C416 86 330 0 224 0H83.8C72.9 0 64 8.9 64 19.8c0 7.5 4.2 14.3 10.9 17.7L96 48zm24 68a20 20 0 1 1 40 0 20 20 0 1 1 -40 0zM22.6 473.4c-4.2 4.2-6.6 10-6.6 16C16 501.9 26.1 512 38.6 512H409.4c12.5 0 22.6-10.1 22.6-22.6c0-6-2.4-11.8-6.6-16L384 432H64L22.6 473.4z"
    ]
  },
  "heart-crack": {
    "viewBox": "0 0 512 512",
    "paths": [
      "M119.4 44.1c23.3-3.9 46.8-1.9 68.6 5.3l49.8 77.5-75.4 75.4c-1.5 1.5-2.4 3.6-2.3 5.8s1 4.2 2.6 5.7l112 104c2.9 2.7 7.4 2.9 10.5 .3s3.8-7 1.7-10.4l-60.4-98.1 90.7-75.6c2.6-2.1 3.5-5.7 2.4-8.8L296.8 61.8c28.5-16.7 62.4-23.2 95.7-17.6C461.5 55.6 512 115.2 512 185.1v5.8c0 41.5-17.2 81.2-47.6 109.5L283.7 469.1c-7.5 7-17.4 10.9-27.7 10.9s-20.2-3.9-27.7-10.9L47.6 300.4C17.2 272.1 0 232.4 0 190.9v-5.8c0-69.9 50.5-129.5 119.4-141z"
    ]
  },
  "flag-checkered": {
    "viewBox": "0 0 448 512",
    "paths": [
      "M32 0C49.7 0 64 14.3 64 32V48l69-17.2c38.1-9.5 78.3-5.1 113.5 12.5c46.3 23.2 100.8 23.2 147.1 0l9.6-4.8C423.8 28.1 448 43.1 448 66.1V345.8c0 13.3-8.3 25.3-20.8 30l-34.7 13c-46.2 17.3-97.6 14.6-141.7-7.4c-37.9-19-81.3-23.7-122.5-13.4L64 384v96c0 17.7-14.3 32-32 32s-32-14.3-32-32V400 334 64 32C0 14.3 14.3 0 32 0zM64 187.1l64-13.9v65.5L64 252.6V318l48.8-12.2c5.1-1.3 10.1-2.4 15.2-3.3V238.7l38.9-8.4c8.3-1.8 16.7-2.5 25.1-2.1l0-64c13.6 .4 27.2 2.6 40.4 6.4l23.6 6.9v66.7l-41.7-12.3c-7.3-2.1-14.8-3.4-22.3-3.8v71.4c21.8 1.9 43.3 6.7 64 14.4V244.2l22.7 6.7c13.5 4 27.3 6.4 41.3 7.4V194c-7.8-.8-15.6-2.3-23.2-4.5l-40.8-12v-62c-13-3.8-25.8-8.8-38.2-15c-8.2-4.1-16.9-7-25.8-8.8v72.4c-13-.4-26 .8-38.7 3.6L128 173.2V98L64 114v73.1zM320 335.7c16.8 1.5 33.9-.7 50-6.8l14-5.2V251.9l-7.9 1.8c-18.4 4.3-37.3 5.7-56.1 4.5v77.4zm64-149.4V115.4c-20.9 6.1-42.4 9.1-64 9.1V194c13.9 1.4 28 .5 41.7-2.6l22.3-5.2z"
    ]
  },
  "chart-line": {
    "viewBox": "0 0 512 512",
    "paths": [
      "M64 64c0-17.7-14.3-32-32-32S0 46.3 0 64V400c0 44.2 35.8 80 80 80H480c17.7 0 32-14.3 32-32s-14.3-32-32-32H80c-8.8 0-16-7.2-16-16V64zm406.6 86.6c12.5-12.5 12.5-32.8 0-45.3s-32.8-12.5-45.3 0L320 210.7l-57.4-57.4c-12.5-12.5-32.8-12.5-45.3 0l-112 112c-12.5 12.5-12.5 32.8 0 45.3s32.8 12.5 45.3 0L240 221.3l57.4 57.4c12.5 12.5 32.8 12.5 45.3 0l128-128z"
    ]
  },
  "hammer": {
    "viewBox": "0 0 576 512",
    "paths": [
      "M413.5 237.5c-28.2 4.8-58.2-3.6-80-25.4l-38.1-38.1C280.4 159 272 138.8 272 117.6V105.5L192.3 62c-5.3-2.9-8.6-8.6-8.3-14.7s3.9-11.5 9.5-14l47.2-21C259.1 4.2 279 0 299.2 0h18.1c36.7 0 72 14 98.7 39.1l44.6 42c24.2 22.8 33.2 55.7 26.6 86L503 183l8-8c9.4-9.4 24.6-9.4 33.9 0l24 24c9.4 9.4 9.4 24.6 0 33.9l-88 88c-9.4 9.4-24.6 9.4-33.9 0l-24-24c-9.4-9.4-9.4-24.6 0-33.9l8-8-17.5-17.5zM27.4 377.1L260.9 182.6c3.5 4.9 7.5 9.6 11.8 14l38.1 38.1c6 6 12.4 11.2 19.2 15.7L134.9 484.6c-14.5 17.4-36 27.4-58.6 27.4C34.1 512 0 477.8 0 435.7c0-22.6 10.1-44.1 27.4-58.6z"
    ]
  },
  "flask": {
    "viewBox": "0 0 448 512",
    "paths": [
      "M288 0H160 128C110.3 0 96 14.3 96 32s14.3 32 32 32V196.8c0 11.8-3.3 23.5-9.5 33.5L10.3 406.2C3.6 417.2 0 429.7 0 442.6C0 480.9 31.1 512 69.4 512H378.6c38.3 0 69.4-31.1 69.4-69.4c0-12.8-3.6-25.4-10.3-36.4L329.5 230.4c-6.2-10.1-9.5-21.7-9.5-33.5V64c17.7 0 32-14.3 32-32s-14.3-32-32-32H288zM192 196.8V64h64V196.8c0 23.7 6.6 46.9 19 67.1L309.5 320h-171L173 263.9c12.4-20.2 19-43.4 19-67.1z"
    ]
  },
  "box-open": {
    "viewBox": "0 0 640 512",
    "paths": [
      "M58.9 42.1c3-6.1 9.6-9.6 16.3-8.7L320 64 564.8 33.4c6.7-.8 13.3 2.7 16.3 8.7l41.7 83.4c9 17.9-.6 39.6-19.8 45.1L439.6 217.3c-13.9 4-28.8-1.9-36.2-14.3L320 64 236.6 203c-7.4 12.4-22.3 18.3-36.2 14.3L37.1 170.6c-19.3-5.5-28.8-27.2-19.8-45.1L58.9 42.1zM321.1 128l54.9 91.4c14.9 24.8 44.6 36.6 72.5 28.6L576 211.6v167c0 22-15 41.2-36.4 46.6l-204.1 51c-10.2 2.6-20.9 2.6-31 0l-204.1-51C79 419.7 64 400.5 64 378.5v-167L191.6 248c27.8 8 57.6-3.8 72.5-28.6L318.9 128h2.2z"
    ]
  },
  "circle-info": {
    "viewBox": "0 0 512 512",
    "paths": [
      "M256 512A256 256 0 1 0 256 0a256 256 0 1 0 0 512zM216 336h24V272H216c-13.3 0-24-10.7-24-24s10.7-24 24-24h48c13.3 0 24 10.7 24 24v88h8c13.3 0 24 10.7 24 24s-10.7 24-24 24H216c-13.3 0-24-10.7-24-24s10.7-24 24-24zm40-208a32 32 0 1 1 0 64 32 32 0 1 1 0-64z"
    ]
  }
};
const tacticalIconTitles = Object.keys(stageIconConfig).filter(title => stageIconConfig[title].icon === 'chess-knight');

// stage.baseTitle is the parser's normalized stage title.
// hostDocument is the parent document already supplied by runtime.js.
function createStageIcon(stage) {
  const title = String(stage?.baseTitle || '').trim();
  const tacticalTitle = stage?.isCombatStage !== false && tacticalIconTitles.find(prefix => title.startsWith(prefix));
  const lookupTitle = tacticalTitle || title;
  const config = Object.prototype.hasOwnProperty.call(stageIconConfig, lookupTitle)
    ? stageIconConfig[lookupTitle]
    : {icon:'circle-info', color:'#e8d5b7'};
  const definition = stageIconData[config.icon];
  const svg = hostDocument.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('class', 'phase-icon');
  svg.setAttribute('data-icon', config.icon);
  svg.setAttribute('viewBox', definition.viewBox);
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('focusable', 'false');
  svg.setAttribute('fill', 'currentColor');
  svg.style.color = config.color;
  svg.appendChild(hostDocument.createComment("! Font Awesome Free 6.5.1 by @fontawesome - https://fontawesome.com License - https://fontawesome.com/license/free (Icons: CC BY 4.0, Fonts: SIL OFL 1.1, Code: MIT License) Copyright 2023 Fonticons, Inc. "));
  for (const data of definition.paths) {
    const path = hostDocument.createElementNS('http://www.w3.org/2000/svg', 'path');
    path.setAttribute('d', data);
    svg.appendChild(path);
  }
  return svg;
}
const directoryCss=":host{--ink-0:#141423;--ink-1:#1e1e32;--ink-2:#11111d;--surface:#252035;--surface-hover:#2f2a42;--raised-a:#393045;--raised-b:#292536;--field:#252035;--well-a:rgba(42, 34, 58, .85);--well-b:rgba(14, 15, 27, .94);--shade-rgb:12 11 20;--accent-rgb:176 142 92;--gold:#dfc080;--gold-rgb:223 192 128;--gold-bright:#ffd700;--gold-soft:#d7bb7c;--gold-dim:#8b7355;--frame-rgb:139 115 85;--glow-rgb:120 100 190;--hairline-rgb:255 215 0;--sheen-rgb:255 240 220;--accent-text:#f0dfb9;--accent-label:#e0cb9d;--selected-bg:#3a3045;--btn-a:#776044;--btn-b:#5b4b3e;--btn-hover-a:#856d4f;--btn-hover-b:#665342;--btn-text:#fff0ca;--btn-line-rgb:209 179 118;--focus:#ffe2a0;--text:#e8d5b7;--text-soft:#d2c3ab;--text-key:#c7b4e2;--text-muted:#c9c0d0;--neutral-rgb:200 188 208;--neutral-text:#ece0cd;--scrollbar:#927753;--panel-bg:linear-gradient(180deg, rgba(30, 30, 50, .95) 0%, rgba(20, 20, 35, .98) 100%);--panel-border:2px solid #8b7355;--topline:linear-gradient(90deg, transparent, #ffd700, transparent);--topline-left:0px;--topline-width:100%;--topline-height:3px;--header-bg:linear-gradient(90deg, #2d2d44 0%, #3d3d5c 50%, #2d2d44 100%);--header-hover:linear-gradient(90deg, #3d3d5c 0%, #4d4d6c 50%, #3d3d5c 100%);--header-line:#8b7355;--title-shadow:0 0 10px rgba(255, 215, 0, .3);--row-bg:rgba(0, 0, 0, .3);--row-border:rgba(139, 115, 85, .3);--row-edge:rgba(139, 115, 85, .3);--heading:#dfc080;--entry-text:#d2cbdc;--entry-current:#f4d98d;--icon-glow:0 0 10px rgba(255, 215, 0, .5);--font-display:\"Noto Serif SC\", \"Source Han Serif SC\", \"Source Han Serif CN\", serif;--font-body:\"Noto Sans SC\", \"Source Han Sans SC\", \"Source Han Sans CN\", \"PingFang SC\", \"Microsoft YaHei\", sans-serif}\n:host([data-dlc-theme=\"amethyst\"]){--ink-0:#141423;--ink-1:#1e1e32;--ink-2:#11111d;--surface:#252035;--surface-hover:#2f2a42;--raised-a:#393045;--raised-b:#292536;--field:#252035;--well-a:rgba(42, 34, 58, .85);--well-b:rgba(14, 15, 27, .94);--shade-rgb:12 11 20;--accent-rgb:176 142 92;--gold:#dfc080;--gold-rgb:223 192 128;--gold-bright:#ffd700;--gold-soft:#d7bb7c;--gold-dim:#8b7355;--frame-rgb:139 115 85;--glow-rgb:120 100 190;--hairline-rgb:255 215 0;--sheen-rgb:255 240 220;--accent-text:#f0dfb9;--accent-label:#e0cb9d;--selected-bg:#3a3045;--btn-a:#776044;--btn-b:#5b4b3e;--btn-hover-a:#856d4f;--btn-hover-b:#665342;--btn-text:#fff0ca;--btn-line-rgb:209 179 118;--focus:#ffe2a0;--text:#e8d5b7;--text-soft:#d2c3ab;--text-key:#c7b4e2;--text-muted:#c9c0d0;--neutral-rgb:200 188 208;--neutral-text:#ece0cd;--scrollbar:#927753;--panel-bg:linear-gradient(180deg, rgba(30, 30, 50, .95) 0%, rgba(20, 20, 35, .98) 100%);--panel-border:2px solid #8b7355;--topline:linear-gradient(90deg, transparent, #ffd700, transparent);--topline-left:0px;--topline-width:100%;--topline-height:3px;--header-bg:linear-gradient(90deg, #2d2d44 0%, #3d3d5c 50%, #2d2d44 100%);--header-hover:linear-gradient(90deg, #3d3d5c 0%, #4d4d6c 50%, #3d3d5c 100%);--header-line:#8b7355;--title-shadow:0 0 10px rgba(255, 215, 0, .3);--row-bg:rgba(0, 0, 0, .3);--row-border:rgba(139, 115, 85, .3);--row-edge:rgba(139, 115, 85, .3);--heading:#dfc080;--entry-text:#d2cbdc;--entry-current:#f4d98d;--icon-glow:0 0 10px rgba(255, 215, 0, .5)}\n:host([data-dlc-theme=\"night-gold\"]){--ink-0:#090c12;--ink-1:#0e121a;--ink-2:#0a0d14;--surface:#151a23;--surface-hover:#1b212c;--raised-a:#1f2531;--raised-b:#161b25;--field:#121721;--well-a:rgba(25, 30, 41, .92);--well-b:rgba(10, 13, 19, .96);--shade-rgb:5 7 11;--accent-rgb:185 149 89;--gold:#c9a463;--gold-rgb:201 164 99;--gold-bright:#e4cb92;--gold-soft:#b99559;--gold-dim:#8f7650;--frame-rgb:157 126 74;--glow-rgb:117 92 51;--hairline-rgb:215 183 121;--sheen-rgb:255 244 218;--accent-text:#f0dfb9;--accent-label:#dcc79f;--selected-bg:#211d16;--btn-a:#6d5732;--btn-b:#4d3d24;--btn-hover-a:#7d653b;--btn-hover-b:#5a482a;--btn-text:#fff0c4;--btn-line-rgb:214 180 112;--focus:#f0d79a;--text:#e4dccb;--text-soft:#c2b9a8;--text-key:#a39985;--text-muted:#948e83;--neutral-rgb:185 174 153;--neutral-text:#e7ddca;--scrollbar:#6b5838;--panel-bg:radial-gradient(120% 150% at 0% 0%, rgba(117, 92, 51, .12), transparent 46%), linear-gradient(160deg, #0e121a 0%, #090c12 60%, #0a0d14 100%);--panel-border:1px solid rgba(157, 126, 74, .36);--topline:linear-gradient(90deg, transparent, rgba(215, 183, 121, .62), transparent);--topline-left:18px;--topline-width:min(34%, 190px);--topline-height:1px;--header-bg:linear-gradient(90deg, rgba(185, 149, 89, .06), transparent 56%);--header-hover:rgba(185, 149, 89, .05);--header-line:rgba(185, 149, 89, .13);--title-shadow:none;--row-bg:rgba(255, 255, 255, .02);--row-border:rgba(185, 149, 89, .13);--row-edge:rgba(185, 149, 89, .16);--heading:#c9a463;--entry-text:#c2b9a8;--entry-current:#e4cb92;--icon-glow:none}\n:host([data-dlc-theme=\"frost-silver\"]){--ink-0:#0a0e14;--ink-1:#111821;--ink-2:#0b1017;--surface:#151c26;--surface-hover:#1c2532;--raised-a:#1d2531;--raised-b:#151c26;--field:#10161f;--well-a:rgba(24, 32, 44, .92);--well-b:rgba(9, 13, 19, .96);--shade-rgb:4 7 11;--accent-rgb:150 166 184;--gold:#b4c3d3;--gold-rgb:180 195 211;--gold-bright:#e2eaf3;--gold-soft:#a2b2c3;--gold-dim:#6d7b8a;--frame-rgb:112 128 146;--glow-rgb:78 104 138;--hairline-rgb:205 220 236;--sheen-rgb:232 240 250;--accent-text:#e6edf5;--accent-label:#bccad8;--selected-bg:#1b2533;--btn-a:#4a5d72;--btn-b:#34465a;--btn-hover-a:#566b82;--btn-hover-b:#3d5167;--btn-text:#f1f6fc;--btn-line-rgb:168 188 210;--focus:#d6e6f7;--text:#e3e8ee;--text-soft:#b8c1cc;--text-key:#8e9aa8;--text-muted:#8a95a2;--neutral-rgb:162 174 188;--neutral-text:#e3e8ef;--scrollbar:#4e5e70;--panel-bg:radial-gradient(120% 150% at 0% 0%, rgba(78, 104, 138, .14), transparent 46%), linear-gradient(160deg, #111821 0%, #0a0e14 60%, #0b1017 100%);--panel-border:1px solid rgba(112, 128, 146, .4);--topline:linear-gradient(90deg, transparent, rgba(205, 220, 236, .62), transparent);--topline-left:18px;--topline-width:min(34%, 190px);--topline-height:1px;--header-bg:linear-gradient(90deg, rgba(150, 166, 184, .08), transparent 56%);--header-hover:rgba(150, 166, 184, .06);--header-line:rgba(150, 166, 184, .16);--title-shadow:none;--row-bg:rgba(255, 255, 255, .022);--row-border:rgba(150, 166, 184, .14);--row-edge:rgba(150, 166, 184, .2);--heading:#b4c3d3;--entry-text:#b8c1cc;--entry-current:#e2eaf3;--icon-glow:none}\n/* 战斗目录：配色全部来自主题变量（由 themes.js 生成，插在本表之前），与正则、行动选择器共用。 */\n:host {\n  --line: rgb(var(--accent-rgb) / .13);\n  --line-mid: rgb(var(--accent-rgb) / .26);\n  --line-strong: rgb(var(--accent-rgb) / .48);\n  font-family: var(--font-body);\n  color: var(--text);\n  font-size: 14px;\n  line-height: 1.5;\n  color-scheme: dark;\n}\n*, *::before, *::after { box-sizing: border-box; }\n[hidden] { display: none !important; }\nbutton { font: inherit; color: inherit; cursor: pointer; }\n/* The host's inline font (set before the theme loads) must not win over the chosen body font. */\n.panel, .launcher, .context-panel { font-family: var(--font-body); }\nbutton:focus-visible { outline: 2px solid var(--focus); outline-offset: 2px; }\n\n/* ---------- 悬浮入口 ---------- */\n.launcher {\n  display: flex;\n  align-items: center;\n  gap: 8px;\n  min-height: 44px;\n  padding: 9px 15px;\n  border: 1px solid rgb(var(--accent-rgb) / .58);\n  border-radius: 24px;\n  background: linear-gradient(160deg, var(--raised-b), var(--ink-2));\n  box-shadow: 0 4px 16px rgba(0, 0, 0, .45), inset 0 1px 0 rgb(var(--sheen-rgb) / .05);\n  color: var(--heading);\n  touch-action: none;\n  user-select: none;\n  transition: border-color .18s ease, background-color .18s ease;\n}\n.launcher:hover { border-color: rgb(var(--gold-rgb) / .8); }\n.launcher[aria-expanded=\"true\"] { background: linear-gradient(160deg, var(--selected-bg), var(--ink-2)); border-color: var(--gold); }\n.launcher svg { width: 21px; height: 21px; color: var(--heading); }\n\n/* ---------- 目录面板 ---------- */\n.panel {\n  position: absolute;\n  left: 0;\n  bottom: 54px;\n  display: flex;\n  flex-direction: column;\n  width: min(320px, calc(100vw - 24px));\n  max-height: min(620px, calc(100vh - 150px));\n  overflow: hidden;\n  isolation: isolate;\n  border: var(--panel-border);\n  border-radius: 11px;\n  background: var(--panel-bg), var(--ink-0);\n  box-shadow: 0 12px 34px rgba(0, 0, 0, .55), inset 0 1px 0 rgb(var(--sheen-rgb) / .04);\n}\n.panel::before {\n  content: \"\";\n  position: absolute;\n  z-index: 1;\n  top: 0;\n  left: var(--topline-left);\n  width: var(--topline-width);\n  height: var(--topline-height);\n  background: var(--topline);\n  pointer-events: none;\n}\n.bar {\n  display: flex;\n  flex: none;\n  align-items: center;\n  gap: 4px;\n  padding: 8px 8px 8px 14px;\n  border-bottom: 1px solid var(--header-line);\n  background: var(--header-bg);\n}\n.handle {\n  flex: 1;\n  min-width: 0;\n  color: var(--gold-bright);\n  font-family: var(--font-display);\n  font-size: 16px;\n  font-weight: 600;\n  letter-spacing: .1em;\n  text-shadow: var(--title-shadow);\n  cursor: move;\n  touch-action: none;\n  user-select: none;\n}\n.icon {\n  width: 30px;\n  height: 30px;\n  padding: 0;\n  border: 1px solid transparent;\n  border-radius: 7px;\n  background: transparent;\n  color: var(--text-soft);\n  font-family: \"Microsoft YaHei\", \"PingFang SC\", sans-serif;\n  font-size: 18px;\n  line-height: 1;\n  transition: color .15s ease, background-color .15s ease, border-color .15s ease;\n}\n.icon:hover { color: var(--gold-bright); background: rgb(var(--accent-rgb) / .09); border-color: rgb(var(--accent-rgb) / .28); }\n.entry-mode-toggle { display: inline-flex; align-items: center; justify-content: center; flex: none; }\n.entry-mode-toggle svg { display: block; width: 19px; height: 19px; }\n/* 标题栏的切换、刷新、关闭三个图标同为 18px 线条图标，居中对齐。 */\n.bar .icon { display: inline-flex; align-items: center; justify-content: center; flex: none; }\n.bar .icon svg { display: block; width: 18px; height: 18px; flex: none; }\n.summary { padding: 9px 14px 3px; color: var(--text-muted); font-size: 12px; letter-spacing: .04em; }\n.list {\n  flex: 1 1 auto;\n  min-height: 0;\n  padding: 4px 9px 10px;\n  overflow: auto;\n  overscroll-behavior: contain;\n  scrollbar-width: thin;\n  scrollbar-color: var(--scrollbar) transparent;\n}\n.status {\n  padding: 8px 14px;\n  border-top: 1px solid var(--line);\n  color: var(--text-muted);\n  font-size: 12px;\n  overflow-wrap: anywhere;\n}\n.empty { padding: 18px 12px; color: var(--text-muted); font-size: 13px; text-align: center; }\n.battle-name { margin: 7px 5px; color: var(--gold-soft); font-size: 12px; letter-spacing: .1em; }\n\n/* 分类：旧战斗 / 当前战斗 */\n.battle-category + .battle-category { margin-top: 8px; }\n.category-head { display: flex; align-items: center; min-height: 34px; }\n.category-title {\n  display: flex;\n  align-items: center;\n  gap: 8px;\n  flex: 1;\n  padding: 7px 5px;\n  color: var(--gold-soft);\n  font-size: 12px;\n  letter-spacing: .14em;\n}\n.category-title::after { content: \"\"; flex: 1; height: 1px; background: linear-gradient(90deg, var(--line-mid), transparent); }\n\n/* 折叠箭头 */\n.arrow {\n  flex: 0 0 36px;\n  border: 0;\n  border-radius: 0;\n  background: transparent;\n  color: var(--gold-dim);\n  font-family: \"Microsoft YaHei\", \"PingFang SC\", sans-serif;\n  font-size: 17px;\n  transition: transform .14s ease, color .15s ease, background-color .15s ease;\n}\n.arrow[aria-expanded=\"true\"] { transform: rotate(90deg); color: var(--gold); }\n.arrow:hover { color: var(--gold-bright); background: rgb(var(--accent-rgb) / .09); }\n.arrow:disabled { opacity: .3; cursor: default; }\n.arrow:disabled:hover { background: transparent; color: var(--gold-dim); }\n.history-arrow { align-self: stretch; border-radius: 6px; }\n.attack-arrow { border-radius: 4px; }\n.battle-arrow { align-self: flex-start; height: 41px; transition: color .15s ease, background-color .15s ease; }\n.battle-arrow[aria-expanded=\"true\"] { transform: none; }\n.battle-arrow > span { display: inline-block; transition: transform .14s ease; }\n.battle-arrow[aria-expanded=\"true\"] > span { transform: rotate(90deg); }\n\n/* 战斗卡 */\n.battle {\n  margin: 5px 0;\n  overflow: hidden;\n  border: 1px solid var(--line-mid);\n  border-radius: 8px;\n  background: rgba(255, 255, 255, .018);\n}\n.battle-head { display: flex; background: rgb(var(--accent-rgb) / .045); }\n.battle-link {\n  display: flex;\n  flex: 1;\n  flex-wrap: wrap;\n  align-items: baseline;\n  gap: 2px 4px;\n  min-width: 0;\n  padding: 10px 8px 10px 11px;\n  border: 0;\n  background: transparent;\n  color: var(--heading);\n  font-weight: 600;\n  text-align: left;\n  overflow-wrap: anywhere;\n  transition: background-color .15s ease;\n}\n.battle-link:hover { background: rgb(var(--accent-rgb) / .08); }\n.battle-link[aria-current=\"true\"] { background: rgb(var(--gold-rgb) / .13); box-shadow: inset 2px 0 var(--gold); color: var(--accent-text); }\n.battle-number { white-space: nowrap; }\n.battle-date { color: var(--text-soft); font-size: 12px; font-weight: 400; white-space: nowrap; }\n.context-toggle {\n  display: flex;\n  flex: 0 0 30px;\n  align-self: flex-start;\n  align-items: center;\n  justify-content: center;\n  height: 41px;\n  padding: 0;\n  border: 0;\n  background: transparent;\n  color: var(--gold-dim);\n  transition: color .15s ease, background-color .15s ease;\n}\n.context-toggle:hover, .context-toggle[aria-expanded=\"true\"] { color: var(--gold-bright); background: rgb(var(--accent-rgb) / .09); }\n.context-toggle svg { width: 17px; height: 17px; }\n.battle-rounds { padding: 2px 6px 6px; border-top: 1px solid var(--line); }\n\n/* 回合与阶段 */\n.round {\n  margin: 5px 0;\n  overflow: hidden;\n  border: 1px solid var(--line);\n  border-radius: 7px;\n  background: rgba(255, 255, 255, .015);\n}\n.round-head { display: flex; background: rgba(255, 255, 255, .02); }\n.round-link {\n  flex: 1;\n  padding: 9px 11px;\n  border: 0;\n  background: transparent;\n  color: var(--text);\n  font-weight: 600;\n  text-align: left;\n  letter-spacing: .03em;\n  transition: background-color .15s ease, color .15s ease;\n}\n.round-link:hover { background: rgb(var(--accent-rgb) / .08); color: var(--gold-bright); }\n.phase-list { margin: 0; padding: 3px 6px 7px; list-style: none; border-top: 1px solid var(--line); }\n.phase {\n  display: flex;\n  align-items: center;\n  gap: 8px;\n  width: 100%;\n  padding: 6px 10px;\n  border: 0;\n  border-left: 2px solid transparent;\n  border-radius: 4px;\n  background: transparent;\n  color: var(--entry-text);\n  font-size: 13px;\n  text-align: left;\n  overflow-wrap: anywhere;\n  transition: background-color .15s ease, color .15s ease;\n}\n.phase:hover { background: rgb(var(--accent-rgb) / .08); }\n.phase[aria-current=\"true\"] { color: var(--entry-current); background: rgb(var(--gold-rgb) / .13); border-left-color: var(--gold); }\n.phase-label { flex: 1; min-width: 0; }\n.phase-icon { display: block; flex: 0 0 16px; width: 16px; min-width: 16px; max-width: 16px; height: 16px; }\n.phase-row { display: flex; align-items: stretch; }\n.phase-row > .phase { flex: 1; width: auto; min-width: 0; }\n.attack-children { margin: 0 0 4px 19px; padding: 2px 0 2px 6px; list-style: none; border-left: 1px solid var(--line-mid); }\n.attack-children .phase { font-size: 12px; }\n\n/* ---------- 战斗详情窗（沿用思维链美化风格） ---------- */\n.context-panel {\n  position: fixed;\n  z-index: 1;\n  display: flex;\n  flex-direction: column;\n  width: min(350px, calc(100vw - 24px));\n  max-height: calc(100vh - 24px);\n  overflow: hidden;\n  isolation: isolate;\n  color: var(--text);\n  background: var(--panel-bg), var(--ink-0);\n  border: var(--panel-border);\n  border-radius: 10px;\n  box-shadow: 0 10px 28px rgba(0, 0, 0, .5), inset 0 1px 0 rgb(var(--sheen-rgb) / .035);\n  animation: context-open .14s ease-out;\n}\n@keyframes context-open { from { opacity: 0; transform: translateX(-6px); } to { opacity: 1; transform: translateX(0); } }\n.context-panel::before, .context-panel::after { content: \"\"; position: absolute; z-index: 0; pointer-events: none; }\n.context-panel::before { top: 0; left: 18px; width: min(32%, 180px); height: 1px; background: linear-gradient(90deg, transparent, rgb(var(--hairline-rgb) / .58), transparent); }\n.context-panel::after {\n  right: 13px;\n  bottom: 10px;\n  width: 48px;\n  height: 48px;\n  opacity: .055;\n  background: url(\"data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 64 64' fill='none' stroke='%23c5a46a' stroke-width='1.15' stroke-linecap='round' stroke-linejoin='round'><circle cx='32' cy='32' r='22'/><path d='M32 5v10M32 49v10M5 32h10M49 32h10'/><path d='m32 17 5 10 10 5-10 5-5 10-5-10-10-5 10-5 5-10Z'/><circle cx='32' cy='32' r='3'/></svg>\") no-repeat center / contain;\n}\n.context-bar { position: relative; z-index: 1; display: flex; flex: none; align-items: center; gap: 8px; padding: 10px 10px 10px 14px; background: var(--header-bg); border-bottom: 1px solid var(--header-line); }\n.context-title { flex: 1; margin: 0; color: var(--gold-bright); font: 600 16px/1.45 var(--font-display); letter-spacing: .05em; text-shadow: var(--title-shadow); }\n.context-close { color: var(--text-soft); background: rgb(var(--accent-rgb) / .025); border-color: rgb(var(--accent-rgb) / .12); }\n.context-close:hover { color: var(--gold-bright); background: rgb(var(--accent-rgb) / .09); border-color: rgb(var(--accent-rgb) / .3); }\n.context-body { position: relative; z-index: 1; min-height: 0; padding: 12px 13px 14px; overflow: auto; overscroll-behavior: contain; scrollbar-width: thin; scrollbar-color: var(--scrollbar) transparent; }\n.context-fields { display: flex; flex-direction: column; gap: 1px; min-width: 0; margin: 0; padding: 7px 10px 7px 13px; background: rgba(255, 255, 255, .012); border: 1px solid rgb(var(--accent-rgb) / .09); border-left-color: rgb(var(--accent-rgb) / .4); border-radius: 0 6px 6px 0; }\n.context-row { display: grid; grid-template-columns: 4.8em minmax(0, 1fr); align-items: start; gap: 10px; min-width: 0; padding: 2px 0; font: 13px/1.55 var(--font-body); letter-spacing: .025em; }\n.context-label { display: inline-flex; align-items: center; gap: .55em; min-width: 0; padding-top: .02em; color: var(--text-muted); font-size: 12px; letter-spacing: .1em; white-space: nowrap; }\n.context-label svg { width: 12px; height: 12px; flex: none; color: rgb(var(--accent-rgb) / .8); }\n.context-value { min-width: 0; margin: 0; color: var(--text); font: inherit; white-space: normal; overflow-wrap: anywhere; word-break: break-word; }\n.combatants { margin: 13px 0 0; padding: 11px 0 0; border-top: 1px solid rgb(var(--accent-rgb) / .15); }\n.combatants-title { margin: 0 0 9px; color: var(--gold-soft); font: 600 14px/1.5 var(--font-display); letter-spacing: .08em; }\n.combatants-group { display: flex; flex-direction: column; gap: 5px; margin: 8px 0; }\n.combatants-side { color: var(--text-muted); font: 12px/1.5 var(--font-body); letter-spacing: .06em; }\n.combatants-names { display: flex; flex-wrap: wrap; gap: 6px; }\n.combatant-name { display: inline-flex; align-items: center; flex-wrap: wrap; max-width: 100%; padding: 3px 8px; border: 1px solid rgb(var(--accent-rgb) / .24); border-radius: 5px; background: rgb(var(--accent-rgb) / .04); color: var(--text); font: 13px/1.5 var(--font-body); overflow-wrap: anywhere; }\n.combatants-blue .combatants-side { color: #86b8e6; }\n.combatants-blue .combatant-name { color: #bcdaf5; border-color: rgba(111, 163, 216, .36); background: rgba(76, 128, 186, .1); }\n.combatants-red .combatants-side { color: #e0989c; }\n.combatants-red .combatant-name { color: #f1c0c4; border-color: rgba(214, 120, 128, .36); background: rgba(176, 78, 90, .1); }\n.combatants-empty { color: var(--text-muted); font-size: 12px; }\n.combatant-name .mc-badge { font-size: 10px; }\n@media (max-width: 760px) {\n  .context-fields { padding: 6px 8px 6px 11px; }\n  .context-row { grid-template-columns: 4.35em minmax(0, 1fr); column-gap: 8px; }\n}\n@media (max-width: 420px) {\n  .context-body { padding: 11px; }\n  .context-row { grid-template-columns: 4.05em minmax(0, 1fr); column-gap: 7px; }\n}\n\n/* ---------- 移动端跳转确认 ---------- */\n.jump-confirm-layer { position: absolute; inset: 0; z-index: 10; display: flex; align-items: center; justify-content: center; padding: 12px; background: rgb(var(--shade-rgb) / .78); overscroll-behavior: contain; }\n.jump-confirm-layer[hidden] { display: none !important; }\n.jump-confirm-card {\n  width: 100%;\n  max-width: 320px;\n  max-height: 100%;\n  overflow: auto;\n  padding: 18px;\n  border: 1px solid rgb(var(--accent-rgb) / .5);\n  border-radius: 10px;\n  background: linear-gradient(160deg, var(--raised-b), var(--ink-2));\n  box-shadow: 0 10px 28px rgba(0, 0, 0, .55), inset 0 1px 0 rgb(var(--sheen-rgb) / .05);\n  color: var(--text);\n  font: inherit;\n}\n.jump-confirm-title { margin: 0 0 12px; color: var(--gold-bright); font: 600 16px/1.45 var(--font-display); letter-spacing: .06em; }\n.jump-confirm-message { margin: 0 0 18px; color: var(--text-soft); line-height: 1.7; overflow-wrap: anywhere; }\n.jump-confirm-actions { display: flex; justify-content: flex-end; gap: 12px; }\n.jump-confirm-actions button { min-width: 64px; min-height: 44px; padding: 8px 16px; border: 1px solid var(--line-strong); border-radius: 7px; background: rgba(255, 255, 255, .03); color: var(--text); }\n.jump-confirm-actions button:hover { border-color: var(--gold); }\n.jump-confirm-actions .jump-confirm-yes { border-color: rgb(var(--btn-line-rgb) / .7); background: linear-gradient(160deg, var(--btn-a), var(--btn-b)); color: var(--btn-text); }\n\n/* ---------- 底部按钮模式（布局由移动入口模块控制） ---------- */\n:host([data-bottom-entry=\"true\"]) { left: 0 !important; top: 0 !important; right: auto !important; bottom: auto !important; width: 0 !important; height: 0 !important; }\n:host([data-bottom-entry=\"true\"]) .floating-entry { display: none !important; }\n.floating-entry[hidden] { display: none !important; }\n.bottom-entry-panel[data-bottom-entry=\"true\"] { position: fixed !important; left: var(--dlc-mobile-center, 50%) !important; right: auto !important; top: var(--dlc-mobile-top, 12px) !important; bottom: auto !important; width: var(--dlc-mobile-panel-width, calc(100vw - 24px)) !important; transform: translateX(-50%); max-width: none !important; max-height: max(0px, calc(var(--dlc-mobile-max-height, 90vh) - env(safe-area-inset-bottom, 0px) - env(safe-area-inset-top, 0px))) !important; margin: 0 !important; }\n.bottom-entry-panel[data-bottom-entry=\"true\"] .handle { cursor: default; touch-action: pan-y; }\n\n@media (prefers-reduced-motion: reduce) {\n  .launcher, .icon, .arrow, .battle-arrow > span, .battle-link, .round-link, .phase, .context-toggle { transition: none; }\n  .context-panel { animation: none; }\n}\n@media (forced-colors: active) {\n  .panel, .launcher, .context-panel, .context-fields, .context-bar, .context-close, .jump-confirm-card { color: CanvasText; background: Canvas; border-color: CanvasText; box-shadow: none; }\n  .panel::before, .context-panel::before, .context-panel::after { display: none; }\n  .context-title, .context-label, .context-value, .context-label svg { color: CanvasText; }\n}\n.mc-badge{display:inline-block;width:3.5em;height:1.925em;vertical-align:-.48em;margin:0 .12em;line-height:1;white-space:nowrap;flex:none;isolation:isolate}\n.mc-badge svg{display:block;width:100%;height:100%;overflow:visible}\n.mc-orca-body{fill:#15222e;stroke:#bfd4df;stroke-width:1.15;stroke-linejoin:round}\n.mc-orca-white{fill:#f3f6f4;stroke:none}\n.mc-orca-eye{fill:#071018;stroke:none}\n.mc-orca-saddle{fill:#8ca0aa;stroke:none}\n.mc-orca-fin{fill:#15222e;stroke:none}\n.mc-orca-fin-edge{fill:none;stroke:#bfd4df;stroke-width:1.15;stroke-linecap:round;stroke-linejoin:round}\n.mc-orca-number{fill:#fff;stroke:none;font:bold 21px Arial,sans-serif;letter-spacing:0}\n.mc-badge-wide{width:3.9em}\n.mc-badge-wide .mc-orca-number{font-size:19px}\n.mc-select{display:inline-flex;position:relative;min-width:0;max-width:100%;vertical-align:middle;box-sizing:border-box}\n.mc-native-select{position:absolute!important;width:1px!important;height:1px!important;min-width:0!important;max-width:1px!important;opacity:0!important;clip-path:inset(50%)!important;pointer-events:none!important;overflow:hidden!important}\n.mc-select-trigger{display:flex;align-items:center;justify-content:space-between;gap:8px;width:100%;min-width:0;padding:6px 8px;border:1px solid var(--mc-select-border,rgb(var(--accent-rgb) / .42));border-radius:var(--mc-select-radius,5px);background:var(--mc-select-background,var(--field));color:var(--mc-select-color,var(--text));font:inherit;line-height:1.55;text-align:left;cursor:pointer;box-sizing:border-box}\n.mc-select-caption{display:block;min-width:0;overflow-wrap:anywhere}\n.mc-select-arrow{flex:none;color:inherit}\n.mc-select-trigger:disabled{opacity:.5;cursor:not-allowed}\n.mc-select-trigger:focus-visible,.mc-select-option:focus-visible{outline:2px solid var(--focus);outline-offset:1px}\n.mc-select-menu{position:fixed;z-index:2147483647;display:block;overflow:auto;overscroll-behavior:contain;padding:4px;border:1px solid rgb(var(--accent-rgb) / .46);border-radius:8px;background:var(--surface);color:var(--text);box-shadow:0 10px 28px rgba(0,0,0,.5),inset 0 1px 0 rgb(var(--sheen-rgb) / .04);box-sizing:border-box;scrollbar-width:thin;font:inherit;line-height:1.55}\n.mc-select-menu[hidden]{display:none!important}\n.mc-select-option{display:block;width:100%;padding:6px 8px;border:0;border-radius:5px;background:transparent;color:inherit;text-align:left;font:inherit;line-height:1.55;white-space:normal;overflow-wrap:anywhere;cursor:pointer;box-sizing:border-box}\n.mc-select-option[aria-selected=true]{background:rgb(var(--gold-rgb) / .16);color:var(--accent-label)}\n.mc-select-option.mc-option-active,.mc-select-option:hover:not(:disabled){background:rgba(255,255,255,.065)}\n.mc-select-option:disabled{opacity:.5;cursor:not-allowed}\n/* 面板八方向边框与四角拖拽放缩手柄（panel-resize.css） */\n.picker>.body{flex:1 1 auto}\n.dlc-resize-handle{position:absolute;z-index:14;touch-action:none;user-select:none}\n.dlc-resize-n{top:0;left:10px;right:10px;height:5px;cursor:ns-resize}\n.dlc-resize-s{bottom:0;left:10px;right:10px;height:6px;cursor:ns-resize}\n.dlc-resize-w{left:0;top:10px;bottom:10px;width:6px;cursor:ew-resize}\n.dlc-resize-e{right:0;top:10px;bottom:10px;width:6px;cursor:ew-resize}\n.dlc-resize-nw{top:0;left:0;width:10px;height:10px;cursor:nwse-resize;z-index:15}\n.dlc-resize-ne{top:0;right:0;width:10px;height:10px;cursor:nesw-resize;z-index:15}\n.dlc-resize-sw{bottom:0;left:0;width:12px;height:12px;cursor:nesw-resize;z-index:15}\n.dlc-resize-se{bottom:0;right:0;width:13px;height:13px;cursor:nwse-resize;z-index:15}\n.dlc-resize-se::after{content:\"\";position:absolute;right:3px;bottom:3px;width:7px;height:7px;border-right:1.5px solid rgb(var(--accent-rgb) / .38);border-bottom:1.5px solid rgb(var(--accent-rgb) / .38);border-radius:0 0 2px 0;pointer-events:none}\n.is-resizing{user-select:none!important;transition:none!important}\n/* ---------- 战斗目录 · 战况回放视窗样式（directory-replay.css） ---------- */\n:host {\n  --blue-line: #5f93c8;\n  --blue-text: #cfe3f7;\n  --red-line: #c0727a;\n  --red-text: #f6d3d6;\n}\n\n/* 与「战斗行动选择器」悬浮入口（.launch）严格统一字体族、字重（400）、字号（14px）与行高（1.5），隔绝酒馆全局主题在宿主节点上的 !important 字重渗透 */\n.launcher {\n  font: 400 14px/1.5 var(--font-body);\n  letter-spacing: normal;\n}\n.launcher span {\n  font: inherit;\n  letter-spacing: inherit;\n}\n.panel,\n.context-panel,\n.replay-panel {\n  font: 400 14px/1.5 var(--font-body);\n  letter-spacing: normal;\n}\n\n/* 目录顶栏与每场战斗卡片上的回放入口按钮 */\n.replay-bar-toggle[aria-expanded=\"true\"] {\n  color: var(--accent-text);\n  background: rgb(var(--accent-rgb) / .16);\n  border-color: rgb(var(--accent-rgb) / .42);\n}\n.replay-panel.is-fullscreen {\n  z-index: 5;\n  border-radius: 0 !important;\n  border-width: 0 !important;\n  max-height: none !important;\n}\n.replay-panel.is-fullscreen .dlc-resize-handle {\n  display: none !important;\n}\n.replay-panel.is-fullscreen .replay-header {\n  cursor: default;\n}\n.replay-panel.is-fullscreen .replay-body,\n.replay-panel.is-fixed-height .replay-body {\n  padding: 10px 12px 12px;\n  overflow-y: auto;\n}\n.replay-workspace {\n  position: relative;\n  display: flex;\n  flex-direction: column;\n  flex: none;\n  gap: 10px;\n  width: 100%;\n  min-width: 0;\n}\n.replay-panel.is-fullscreen .replay-workspace,\n.replay-panel.is-fixed-height .replay-workspace {\n  height: 100%;\n}\n.replay-panel.is-fullscreen .replay-stage-split,\n.replay-panel.is-fixed-height .replay-stage-split {\n  flex: 1 1 0%;\n  min-height: 0;\n  overflow-y: auto;\n  overflow-x: hidden;\n  -webkit-overflow-scrolling: touch;\n  scrollbar-width: thin;\n  scrollbar-color: var(--scrollbar) transparent;\n}\n.replay-panel.is-fullscreen .replay-stage-split:not(.is-right-open),\n.replay-panel.is-fixed-height .replay-stage-split:not(.is-right-open) {\n  display: flex;\n  flex-direction: column;\n}\n.replay-panel.is-fullscreen .replay-stage-split:not(.is-right-open) .replay-axis-mount,\n.replay-panel.is-fixed-height .replay-stage-split:not(.is-right-open) .replay-axis-mount {\n  flex: 1 1 auto;\n  display: flex;\n  flex-direction: column;\n  min-height: 0;\n}\n.replay-panel.is-fullscreen .replay-stage-split:not(.is-right-open) .battle-axis,\n.replay-panel.is-fixed-height .replay-stage-split:not(.is-right-open) .battle-axis {\n  flex: 1 1 auto;\n}\n.replay-panel.is-fullscreen .replay-stage-split:not(.is-stacked),\n.replay-panel.is-fixed-height .replay-stage-split:not(.is-stacked) {\n  min-height: 0;\n  grid-template-rows: minmax(0, 1fr);\n  overflow: hidden;\n}\n.replay-panel.is-fullscreen .replay-stage-split:not(.is-stacked) .replay-axis-mount,\n.replay-panel.is-fixed-height .replay-stage-split:not(.is-stacked) .replay-axis-mount {\n  min-height: 0;\n  overflow-y: auto;\n  overflow-x: hidden;\n}\n.replay-panel.is-fullscreen .replay-units-drawer,\n.replay-panel.is-fixed-height .replay-units-drawer,\n.replay-panel.is-fullscreen .replay-units-mount,\n.replay-panel.is-fixed-height .replay-units-mount {\n  flex: none;\n}\n.replay-panel.is-fullscreen .replay-units-wrap {\n  display: flex;\n  flex-wrap: wrap;\n  align-items: flex-start;\n  gap: 10px;\n}\n.replay-panel.is-fullscreen .vitals-group {\n  flex: var(--group-weight, 1) 1 0%;\n  min-width: min(100%, calc(var(--group-min-cols, 1) * 205px + 8px));\n}\n.replay-panel.is-fullscreen .vitals-card-list {\n  display: grid;\n  grid-template-columns: repeat(auto-fit, minmax(205px, 1fr));\n  gap: 7px;\n}\n.replay-panel.is-fullscreen .vitals-unit-card {\n  padding: 7px 8px;\n}\n.replay-panel.is-fullscreen .vitals-res-row {\n  grid-template-columns: 33px 1fr auto;\n  gap: 5px;\n  font-size: 10.5px;\n}\n.replay-maximize-btn[aria-pressed=\"true\"],\n.replay-fullscreen-btn[aria-pressed=\"true\"] {\n  color: var(--accent-text);\n  background: rgb(var(--gold-rgb) / .16);\n  border-color: rgb(var(--gold-rgb) / .48);\n}\n.replay-battle-btn {\n  display: flex;\n  flex: 0 0 30px;\n  align-self: flex-start;\n  align-items: center;\n  justify-content: center;\n  height: 41px;\n  padding: 0;\n  border: 0;\n  background: transparent;\n  color: var(--gold-dim);\n  transition: color .15s ease, background-color .15s ease;\n}\n.replay-battle-btn:hover,\n.replay-battle-btn[aria-pressed=\"true\"] {\n  color: var(--gold-bright);\n  background: rgb(var(--accent-rgb) / .1);\n}\n.replay-battle-btn svg {\n  width: 15px;\n  height: 15px;\n}\n\n/* 侧边伴随 / 响应式战况回放主面板 */\n.replay-panel {\n  position: fixed;\n  z-index: 2;\n  display: flex;\n  flex-direction: column;\n  width: min(680px, calc(100vw - 24px));\n  max-height: min(640px, calc(100vh - 64px));\n  overflow: hidden;\n  isolation: isolate;\n  color: var(--text);\n  background: var(--panel-bg), var(--ink-0);\n  border: var(--panel-border);\n  border-radius: 11px;\n  box-shadow: 0 14px 38px rgba(0, 0, 0, .58), inset 0 1px 0 rgb(var(--sheen-rgb) / .04);\n  font-family: var(--font-body);\n  animation: replay-panel-open .15s ease-out;\n}\n.replay-panel.is-dragging,\n.replay-panel.is-resizing {\n  transition: none !important;\n  user-select: none;\n}\n@keyframes replay-panel-open {\n  from { opacity: 0; transform: translateY(4px); }\n  to { opacity: 1; transform: translateY(0); }\n}\n.replay-panel::before {\n  content: \"\";\n  position: absolute;\n  z-index: 1;\n  top: 0;\n  left: var(--topline-left);\n  width: var(--topline-width);\n  height: var(--topline-height);\n  background: var(--topline);\n  pointer-events: none;\n}\n\n/* 顶栏（支持按住拖拽移动位置，双击标题恢复默认停靠；窄窗/移动端自动优雅折行绝不裁切右侧关闭键） */\n.replay-header {\n  display: flex;\n  flex: none;\n  flex-wrap: wrap;\n  align-items: center;\n  gap: 5px 6px;\n  padding: 8px 8px 8px 14px;\n  background: var(--header-bg);\n  border-bottom: 1px solid var(--header-line);\n  cursor: move;\n  touch-action: none;\n  user-select: none;\n}\n.context-bar {\n  cursor: move;\n  touch-action: none;\n  user-select: none;\n}\n.replay-title-wrap {\n  display: flex;\n  flex: 1 1 170px;\n  align-items: baseline;\n  flex-wrap: wrap;\n  gap: 4px 8px;\n  min-width: 0;\n}\n.replay-title {\n  margin: 0;\n  color: var(--gold-bright);\n  font: 600 15.5px/1.35 var(--font-display);\n  letter-spacing: .06em;\n  text-shadow: var(--title-shadow);\n  white-space: nowrap;\n}\n.replay-step-counter {\n  font-size: 11.5px;\n  color: var(--text-soft);\n  font-variant-numeric: tabular-nums;\n  white-space: nowrap;\n}\n.replay-head-btn {\n  display: inline-flex;\n  align-items: center;\n  gap: 4px;\n  height: 26px;\n  padding: 0 8px;\n  border: 1px solid var(--line-mid);\n  border-radius: 6px;\n  background: rgba(0, 0, 0, .24);\n  color: var(--text-soft);\n  font-size: 11.5px;\n  white-space: nowrap;\n  transition: border-color .15s ease, color .15s ease, background-color .15s ease;\n}\n.replay-head-btn:hover {\n  color: var(--accent-text);\n  border-color: var(--line-strong);\n  background: rgb(var(--accent-rgb) / .1);\n}\n.replay-head-btn[aria-pressed=\"true\"] {\n  color: var(--accent-text);\n  border-color: rgb(var(--gold-rgb) / .55);\n  background: rgb(var(--gold-rgb) / .14);\n}\n.replay-head-btn svg {\n  width: 13px;\n  height: 13px;\n  flex: none;\n}\n\n/* 播放控制区 */\n.replay-controls {\n  display: flex;\n  flex-direction: column;\n  gap: 7px;\n  padding: 9px 12px;\n  border-bottom: 1px solid var(--line);\n  background: rgba(0, 0, 0, .22);\n  flex: none;\n}\n.replay-transport-row {\n  display: flex;\n  align-items: center;\n  justify-content: space-between;\n  flex-wrap: wrap;\n  gap: 6px 8px;\n}\n.replay-transport-btns {\n  display: inline-flex;\n  align-items: center;\n  gap: 4px;\n}\n.replay-ctrl-btn {\n  display: inline-flex;\n  align-items: center;\n  justify-content: center;\n  gap: 4px;\n  min-width: 32px;\n  height: 30px;\n  padding: 0 7px;\n  border: 1px solid var(--line-mid);\n  border-radius: 6px;\n  background: linear-gradient(160deg, var(--raised-a), var(--raised-b));\n  color: var(--text);\n  font-size: 12px;\n  transition: border-color .15s ease, background-color .15s ease, color .15s ease, opacity .15s ease;\n}\n.replay-ctrl-btn:hover:not(:disabled) {\n  border-color: var(--gold);\n  color: var(--accent-text);\n}\n.replay-ctrl-btn:disabled {\n  opacity: .36;\n  cursor: default;\n}\n.replay-ctrl-btn.is-active {\n  border-color: var(--gold);\n  background: linear-gradient(160deg, var(--btn-a), var(--btn-b));\n  color: var(--btn-text);\n  box-shadow: 0 0 10px rgb(var(--gold-rgb) / .22);\n}\n.replay-ctrl-btn svg {\n  width: 13px;\n  height: 13px;\n  flex: none;\n}\n\n.replay-mode-group {\n  display: inline-flex;\n  align-items: center;\n  gap: 6px;\n  flex-wrap: wrap;\n}\n.replay-seg {\n  display: inline-flex;\n  align-items: center;\n  padding: 2px;\n  border: 1px solid var(--line-mid);\n  border-radius: 7px;\n  background: rgba(0, 0, 0, .3);\n}\n.replay-seg-btn {\n  height: 24px;\n  padding: 0 8px;\n  border: 0;\n  border-radius: 5px;\n  background: transparent;\n  color: var(--text-muted);\n  font-size: 11.5px;\n  white-space: nowrap;\n  transition: background-color .14s ease, color .14s ease;\n}\n.replay-seg-btn:hover {\n  color: var(--accent-text);\n}\n.replay-seg-btn[aria-pressed=\"true\"] {\n  background: rgb(var(--gold-rgb) / .18);\n  box-shadow: inset 0 0 0 1px rgb(var(--gold-rgb) / .44);\n  color: var(--accent-text);\n  font-weight: 600;\n}\n\n/* 进度滑轨与当前阶段信息 */\n.replay-scrubber-row {\n  display: flex;\n  flex-direction: column;\n  gap: 4px;\n}\n.replay-stage-bar {\n  display: flex;\n  align-items: center;\n  justify-content: space-between;\n  gap: 8px;\n  min-width: 0;\n  font-size: 12px;\n}\n.replay-stage-curr {\n  display: inline-flex;\n  align-items: center;\n  gap: 6px;\n  min-width: 0;\n  color: var(--accent-text);\n  font-weight: 600;\n}\n.replay-stage-curr .phase-icon {\n  width: 14px;\n  height: 14px;\n  flex: none;\n}\n.replay-stage-curr-text {\n  overflow: hidden;\n  text-overflow: ellipsis;\n  white-space: nowrap;\n}\n.replay-merged-hint {\n  font-size: 11px;\n  color: var(--text-muted);\n  white-space: nowrap;\n}\n.replay-range {\n  width: 100%;\n  height: 5px;\n  margin: 2px 0 0;\n  accent-color: var(--gold);\n  cursor: pointer;\n}\n\n/* 回放主体滚动区（原全宽一句话横条已升级并入右侧多阶段战况记录栏，为坐标轴与单位卡释放纵向空间） */\n.replay-body {\n  flex: 1 1 auto;\n  min-height: 0;\n  padding: 10px 12px 12px;\n  overflow-y: auto;\n  overflow-x: hidden;\n  overflow-anchor: none;\n  overscroll-behavior: contain;\n  scrollbar-width: thin;\n  scrollbar-color: var(--scrollbar) transparent;\n  display: flex;\n  flex-direction: column;\n}\n\n/* ---------- 完整位置轴（与正文正则 DLC1.7.9 完全同款并增强回放动态标记） ---------- */\n.battle-axis {\n  --axis-gold: var(--gold);\n  --axis-border: rgb(var(--accent-rgb) / .26);\n  --axis-muted: var(--axis-muted-val, var(--text-muted));\n  display: flex;\n  flex-direction: column;\n  width: 100%;\n  max-width: 100%;\n  min-width: 0;\n  padding: 11px 12px;\n  border: 1px solid var(--axis-border);\n  border-radius: 8px;\n  background: linear-gradient(165deg, var(--well-a), var(--well-b));\n  color: var(--text);\n  font-size: 12.8px;\n  line-height: 1.45;\n  -webkit-text-size-adjust: 100%;\n  text-size-adjust: 100%;\n  isolation: isolate;\n  flex: none;\n}\n.battle-axis .axis-meta {\n  display: flex;\n  flex-wrap: wrap;\n  align-items: baseline;\n  justify-content: space-between;\n  gap: 4px 12px;\n  margin-bottom: 9px;\n}\n.battle-axis .axis-caption {\n  min-width: 0;\n  color: var(--axis-gold);\n  font-family: var(--font-display);\n  font-size: 14px;\n  font-weight: 600;\n  letter-spacing: .06em;\n  overflow-wrap: anywhere;\n}\n.battle-axis .axis-bounds {\n  color: var(--axis-muted);\n  font-size: 11.5px;\n  font-variant-numeric: tabular-nums;\n}\n.battle-axis .axis-toolbar {\n  display: grid;\n  grid-template-columns: repeat(2, minmax(0, 1fr));\n  align-items: end;\n  gap: 8px;\n  min-width: 0;\n}\n.battle-axis .axis-toolbar label {\n  display: flex;\n  flex-direction: column;\n  gap: 4px;\n  min-width: 0;\n  color: var(--axis-muted);\n  font-size: 11.5px;\n}\n.battle-axis .axis-select {\n  display: block;\n  width: 100%;\n  min-width: 0;\n  max-width: 100%;\n  min-height: 36px;\n  padding: 5px 24px 5px 9px;\n  border: 1px solid var(--line-mid);\n  border-radius: 6px;\n  background: var(--field);\n  color: var(--text);\n  font: inherit;\n  font-size: 12.5px;\n  text-overflow: ellipsis;\n  color-scheme: dark;\n  cursor: pointer;\n}\n.battle-axis .axis-select option { background: var(--field); color: var(--text); }\n.battle-axis .axis-select option[data-faction=\"blue\"] { color: var(--blue-text); }\n.battle-axis .axis-select option[data-faction=\"red\"] { color: var(--red-text); }\n.battle-axis .axis-select[data-faction=\"blue\"] { border-color: var(--blue-line); color: var(--blue-text); }\n.battle-axis .axis-select[data-faction=\"red\"] { border-color: var(--red-line); color: var(--red-text); }\n\n.battle-axis .axis-readout {\n  min-height: 2em;\n  margin: 6px 0 3px;\n  padding: 3px 0;\n  color: var(--text-soft);\n  font-size: 12px;\n  overflow-wrap: anywhere;\n}\n.battle-axis .axis-readout-unit[data-faction=\"blue\"] { color: #a9d0f5; }\n.battle-axis .axis-readout-unit[data-faction=\"red\"] { color: #f2b3b9; }\n.battle-axis .axis-scroll-hint { padding: 1px 0 5px; color: var(--axis-muted); font-size: 11px; }\n.battle-axis .axis-scroll {\n  display: flex;\n  flex-direction: column;\n  flex: 1 1 auto;\n  width: 100%;\n  max-width: 100%;\n  min-width: 0;\n  overflow-x: auto;\n  overflow-y: hidden;\n  padding: 3px 0 8px;\n  overscroll-behavior-x: contain;\n  overscroll-behavior-y: auto;\n  scrollbar-width: thin;\n  scrollbar-color: var(--scrollbar) transparent;\n}\n.battle-axis .axis-track { display: grid; align-items: stretch; flex: 1 1 auto; width: 100%; }\n.battle-axis .axis-cell {\n  display: flex;\n  flex-direction: column;\n  min-width: 0;\n  border-left: 1px solid rgb(var(--accent-rgb) / .08);\n  background: linear-gradient(180deg, transparent, rgb(var(--accent-rgb) / .025));\n}\n.battle-axis .axis-cell:last-child { border-right: 1px solid rgb(var(--accent-rgb) / .08); }\n.battle-axis .axis-cell.is-moved-origin .axis-tick {\n  color: #93c5fd;\n  background: rgba(99, 179, 237, .09);\n}\n.battle-axis .axis-stack {\n  display: flex;\n  flex-direction: column;\n  justify-content: flex-end;\n  gap: 8px;\n  flex: 1;\n  min-width: 0;\n  min-height: 68px;\n  padding: 5px 5px 13px;\n}\n.battle-axis .axis-unit-slot {\n  display: flex;\n  flex-direction: column;\n  gap: 3px;\n  width: 100%;\n  min-width: 0;\n}\n.battle-axis .axis-delta-callout {\n  display: flex;\n  flex-wrap: wrap;\n  justify-content: center;\n  gap: 2.5px;\n  width: 100%;\n  pointer-events: none;\n}\n.battle-axis .axis-delta-tag {\n  display: inline-flex;\n  align-items: center;\n  max-width: 100%;\n  padding: 0 4.5px;\n  border-radius: 4px;\n  font-size: 9.8px;\n  font-weight: 700;\n  line-height: 1.45;\n  font-variant-numeric: tabular-nums;\n  overflow-wrap: anywhere;\n  box-shadow: 0 1px 4px rgba(0, 0, 0, .42);\n}\n.battle-axis .axis-delta-tag.is-loss-hp {\n  color: #ffd6da;\n  background: rgba(188, 42, 56, .82);\n  border: 1px solid rgba(252, 129, 129, .58);\n}\n.battle-axis .axis-delta-tag.is-loss-mp {\n  color: #d6ecff;\n  background: rgba(34, 92, 166, .82);\n  border: 1px solid rgba(104, 178, 248, .58);\n}\n.battle-axis .axis-delta-tag.is-loss-sp {\n  color: #feebc8;\n  background: rgba(158, 88, 22, .82);\n  border: 1px solid rgba(246, 173, 85, .58);\n}\n.battle-axis .axis-delta-tag.is-gain {\n  color: #c6f6d5;\n  background: rgba(28, 110, 70, .82);\n  border: 1px solid rgba(104, 211, 145, .58);\n}\n.battle-axis .axis-delta-tag.is-cluster {\n  color: #fbd38d;\n  background: rgba(138, 68, 24, .8);\n  border: 1px solid rgba(246, 173, 85, .52);\n}\n.battle-axis .axis-delta-tag.is-status-add {\n  color: #e6fffa;\n  background: rgba(24, 94, 88, .84);\n  border: 1px solid rgba(114, 216, 196, .62);\n}\n.battle-axis .axis-delta-tag.is-status-rem {\n  color: #fed7e2;\n  background: rgba(98, 36, 54, .78);\n  border: 1px solid rgba(246, 135, 179, .48);\n  text-decoration: line-through;\n}\n.battle-axis .axis-unit {\n  appearance: none;\n  display: flex;\n  flex-wrap: wrap;\n  align-items: center;\n  justify-content: center;\n  gap: 3px 4px;\n  width: 100%;\n  min-width: 0;\n  min-height: 44px;\n  margin: 0;\n  padding: 6px 5px;\n  border: 1px solid rgb(var(--neutral-rgb) / .32);\n  border-radius: 6px;\n  background: linear-gradient(160deg, var(--raised-a), var(--raised-b));\n  color: var(--text);\n  font: inherit;\n  font-size: 11.8px;\n  line-height: 1.38;\n  text-align: center;\n  white-space: normal;\n  overflow-wrap: anywhere;\n  cursor: pointer;\n  transition: border-color .15s ease, box-shadow .15s ease;\n}\n.battle-axis .axis-unit:hover { border-color: var(--gold); }\n.battle-axis .axis-unit[aria-pressed=\"true\"] {\n  border-color: var(--gold-bright);\n  box-shadow: 0 0 0 2px rgb(var(--gold-rgb) / .82), 0 0 12px rgb(var(--gold-rgb) / .2);\n  color: var(--accent-text);\n}\n.battle-axis .axis-unit[data-faction=\"blue\"] {\n  --axis-side-border: var(--blue-line);\n  --axis-side-text: var(--blue-text);\n  --axis-side-bg: linear-gradient(160deg, #1e3753, #152740);\n}\n.battle-axis .axis-unit[data-faction=\"red\"] {\n  --axis-side-border: var(--red-line);\n  --axis-side-text: var(--red-text);\n  --axis-side-bg: linear-gradient(160deg, #4d252c, #351a20);\n}\n.battle-axis .axis-unit[data-faction] {\n  border-color: var(--axis-side-border);\n  background: var(--axis-side-bg);\n  color: var(--axis-side-text);\n}\n.battle-axis .axis-unit.axis-origin {\n  outline: 1px dashed rgba(226, 216, 238, .75);\n  outline-offset: 2px;\n}\n.battle-axis .axis-unit.is-acting-unit {\n  box-shadow: 0 0 0 1.5px rgba(183, 148, 244, .88), 0 0 12px rgba(159, 122, 234, .35);\n}\n.battle-axis .axis-unit.is-hit-unit {\n  box-shadow: 0 0 0 1.5px rgba(252, 129, 129, .88), 0 0 12px rgba(235, 117, 128, .35);\n}\n.battle-axis .axis-unit .unit-avatar {\n  display: flex;\n  flex: 0 0 100%;\n  align-items: center;\n  justify-content: center;\n}\n.battle-axis .axis-unit .unit-avatar-frame {\n  position: relative;\n  display: grid;\n  place-items: center;\n  flex: none;\n  align-self: center;\n  box-sizing: border-box;\n  width: 36px;\n  height: 36px;\n  overflow: hidden;\n  border: 1.5px solid var(--axis-side-border, rgb(var(--neutral-rgb) / .5));\n  border-radius: 999px;\n  background: rgb(var(--shade-rgb) / .5);\n  box-shadow: 0 1px 4px rgb(0 0 0 / .35);\n}\n.battle-axis .axis-unit .unit-avatar-frame img {\n  display: block;\n  width: 100%;\n  height: 100%;\n  object-fit: cover;\n}\n.battle-axis .axis-selection-markers {\n  display: flex;\n  flex-wrap: wrap;\n  justify-content: flex-end;\n  gap: 2px;\n  width: 100%;\n}\n.battle-axis .axis-selection-markers:not(:has(> :not([hidden]))) { display: none; }\n.battle-axis .axis-selection-marker {\n  display: inline-block;\n  padding: 0 4px;\n  border: 1px solid currentColor;\n  border-radius: 4px;\n  background: rgb(var(--shade-rgb) / .82);\n  font-size: 9.5px;\n  line-height: 1.45;\n}\n.battle-axis .axis-origin-marker { color: #e4dcee; border-style: dashed; }\n.battle-axis .axis-target-marker { color: var(--gold); }\n.battle-axis .axis-act-marker { color: #dcd0ff; border-color: rgba(183,148,244,.7); background: rgba(76,51,130,.65); }\n.battle-axis .axis-hit-marker { color: #ffd2d6; border-color: rgba(252,129,129,.7); background: rgba(130,38,48,.68); }\n.battle-axis .axis-buff-marker { color: #c6f6d5; border-color: rgba(104,211,145,.68); background: rgba(24,96,64,.68); }\n.battle-axis .axis-move-marker { color: #bee3f8; border-color: rgba(99,179,237,.7); background: rgba(30,68,108,.7); }\n.battle-axis .axis-unit-name { min-width: 0; overflow-wrap: anywhere; }\n.battle-axis .axis-facing { flex: 0 0 auto; color: var(--axis-gold); font-size: 1.15em; font-weight: 700; }\n.battle-axis .axis-unit[data-faction] .axis-facing { color: var(--axis-side-text); }\n.battle-axis .axis-unit-tags {\n  display: flex;\n  flex-wrap: wrap;\n  justify-content: center;\n  gap: 3px;\n  width: 100%;\n  min-width: 0;\n  margin-top: 1px;\n}\n.battle-axis .axis-unit-tags > span {\n  max-width: 100%;\n  padding: 1px 5px;\n  border-radius: 4px;\n  background: rgb(var(--shade-rgb) / .45);\n  color: var(--text-soft);\n  font-size: 10.5px;\n}\n.battle-axis .axis-unit-tags > .axis-unit-note {\n  border: 1px solid rgba(170, 140, 230, .38);\n  background: rgba(150, 118, 214, .12);\n  color: #e6dbfb;\n}\n\n/* 位置轴底部双行微缩 HP / MP / SP 条 */\n.battle-axis .axis-unit-bars {\n  display: flex;\n  flex: 0 0 100%;\n  flex-direction: column;\n  gap: 2px;\n  width: 100%;\n  margin-top: 3px;\n  pointer-events: none;\n}\n.battle-axis .axis-mini-pair { display: grid; grid-template-columns: 1fr 1fr; gap: 2px; width: 100%; }\n.battle-axis .axis-mini-bar {\n  display: block;\n  width: 100%;\n  height: 3px;\n  border-radius: 999px;\n  background: rgba(0, 0, 0, .46);\n  overflow: hidden;\n  box-shadow: inset 0 0 0 1px rgba(255, 255, 255, .07);\n}\n.battle-axis .axis-mini-pair .axis-mini-bar { height: 2.5px; }\n.battle-axis .axis-mini-bar > i { display: block; height: 100%; border-radius: 999px; transition: width .2s ease; }\n.battle-axis .axis-mini-bar.is-hp > i { background: linear-gradient(90deg, #c94a56, #eb7580); }\n.battle-axis .axis-mini-bar.is-hp.is-low > i { background: linear-gradient(90deg, #d97b38, #f0a45d); }\n.battle-axis .axis-mini-bar.is-hp.is-critical > i { background: linear-gradient(90deg, #dc2f42, #ff6b7a); }\n.battle-axis .axis-mini-bar.is-mp > i { background: linear-gradient(90deg, #3b7fc4, #68b2f8); }\n.battle-axis .axis-mini-bar.is-sp > i { background: linear-gradient(90deg, #389e68, #64d096); }\n.battle-axis .axis-mini-bar.is-empty > i,\n.battle-axis .axis-mini-bar.is-neutral > i,\n.battle-axis .axis-mini-bar.is-unknown > i { width: 0 !important; }\n\n.battle-axis .axis-tick {\n  position: relative;\n  flex: 0 0 auto;\n  min-height: 30px;\n  padding-top: 8px;\n  border-top: 2px solid rgb(var(--accent-rgb) / .62);\n  color: var(--accent-label);\n  font-size: 11.5px;\n  font-variant-numeric: tabular-nums;\n  text-align: center;\n}\n.battle-axis .axis-tick::before {\n  content: \"\";\n  position: absolute;\n  top: -5px;\n  left: calc(50% - 1px);\n  width: 2px;\n  height: 9px;\n  border-radius: 1px;\n  background: var(--axis-gold);\n}\n.battle-axis .axis-ranges { width: 100%; padding-top: 7px; }\n.battle-axis .axis-region {\n  appearance: none;\n  display: block;\n  width: 100%;\n  margin: 0 0 7px;\n  padding: 2px 0;\n  border: 0;\n  border-radius: 4px;\n  background: transparent;\n  color: inherit;\n  font: inherit;\n  text-align: left;\n  cursor: pointer;\n}\n.battle-axis .axis-region:last-child { margin-bottom: 0; }\n.battle-axis .axis-region-label {\n  position: sticky;\n  left: 0;\n  display: block;\n  width: var(--axis-view-width, 100%);\n  max-width: 100%;\n  margin-bottom: 3px;\n  padding: 0 4px;\n  color: #c9bce0;\n  font-size: 11.5px;\n  overflow-wrap: anywhere;\n}\n.battle-axis .axis-range-number {\n  display: inline-block;\n  min-width: 1.5em;\n  padding: 0 4px;\n  border: 1px solid rgba(181, 154, 232, .6);\n  border-radius: 4px;\n  background: rgba(150, 118, 214, .16);\n  color: #e6dbfb;\n  text-align: center;\n  font-size: .92em;\n  font-variant-numeric: tabular-nums;\n}\n.battle-axis .axis-range-track {\n  position: relative;\n  display: block;\n  height: 16px;\n  overflow: hidden;\n  border-radius: 4px;\n  background: rgb(var(--shade-rgb) / .55);\n}\n.battle-axis .axis-region[aria-pressed=\"true\"] .axis-range-track { box-shadow: inset 0 0 0 1px #cdb8f2; }\n.battle-axis .axis-range-segment {\n  position: absolute;\n  top: 2px;\n  height: 12px;\n  min-width: 2px;\n  border: 1px solid rgba(190, 162, 236, .7);\n  border-radius: 3px;\n  background: repeating-linear-gradient(135deg, rgba(150, 112, 206, .5) 0 6px, rgba(118, 86, 170, .32) 6px 12px);\n}\n.battle-axis .axis-cell.axis-covered {\n  background: linear-gradient(180deg, rgba(160, 128, 210, .07), rgba(160, 128, 210, .22));\n  box-shadow: inset 0 -3px #b39ad6;\n}\n.battle-axis .axis-coverage-note {\n  margin-top: 6px;\n  color: var(--axis-muted);\n  font-size: 11px;\n}\n\n/* ---------- 底部参战单位状态上下伸缩抽屉 + 状态卡（含立绘底纹 + Δ差值徽标 + 状态增删改标签） ---------- */\n.replay-units-drawer {\n  position: relative;\n  display: flex;\n  flex-direction: column;\n  gap: 6px;\n  width: 100%;\n  min-width: 0;\n  flex: none;\n}\n/* 入口随正文滚动。相对工作区末尾定位，避免改变自适应浮窗的高度。 */\n.replay-status-drawer {\n  position: absolute;\n  top: calc(100% + 14px);\n  left: 0;\n  right: 0;\n  min-height: 36px;\n  display: flex;\n  flex-direction: column;\n  border: 1px solid var(--line-mid);\n  border-radius: 8px;\n  overflow: hidden;\n  background: var(--ink-0);\n}\n.replay-status-toggle {\n  display: flex;\n  align-items: center;\n  gap: 10px;\n  flex: none;\n  padding: 0 15px;\n  min-height: 35px;\n  background: var(--header-bg);\n  border: 0;\n  font-size: 12px;\n  touch-action: manipulation;\n}\n.replay-status-toggle:hover { background: var(--header-hover); }\n.replay-status-toggle:focus-visible { outline-offset: -3px; }\n.replay-status-floor { color: var(--text-muted); font-variant-numeric: tabular-nums; }\n.replay-status-action {\n  margin-left: auto;\n  display: inline-flex;\n  align-items: center;\n  gap: 6px;\n  color: var(--accent-text);\n}\n.replay-status-action svg { width: 16px; height: 16px; transform: rotate(180deg); }\n.replay-status-toggle[aria-expanded=\"true\"] svg { transform: none; }\n.replay-status-mount {\n  flex: none;\n  height: clamp(250px, 53vh, 560px);\n  min-height: 0;\n  position: relative;\n}\n.replay-status-frame {\n  display: block;\n  border: none;\n  width: 100%;\n  height: 100%;\n  background: transparent;\n}\n.replay-status-notice {\n  position: absolute;\n  inset: 0;\n  padding: 16px;\n  overflow: auto;\n  text-align: center;\n  color: var(--text-soft);\n  font-size: 13px;\n}\n.replay-units-drawer[hidden],\n.replay-units-mount[hidden] {\n  display: none !important;\n}\n.replay-units-resize-grip {\n  position: relative;\n  flex: none;\n  display: flex;\n  align-items: center;\n  justify-content: center;\n  height: 14px;\n  margin: -6px 0 -4px;\n  cursor: ns-resize;\n  touch-action: none;\n  user-select: none;\n  -webkit-user-select: none;\n}\n.replay-units-drawer.is-collapsed .replay-units-resize-grip {\n  display: none;\n}\n.replay-workspace.is-stage-collapsed > .replay-stage-split {\n  flex: 0 0 0 !important;\n  height: 0;\n  min-height: 0 !important;\n  overflow: hidden !important;\n  visibility: hidden;\n}\n.replay-workspace.is-stage-collapsed .replay-units-resize-grip::after {\n  content: \"▾\";\n  display: flex;\n  align-items: center;\n  justify-content: center;\n  height: 16px;\n  color: var(--accent-text);\n  background: rgb(var(--accent-rgb) / .2);\n}\n.replay-units-resize-grip::after {\n  content: \"\";\n  width: 44px;\n  height: 2.5px;\n  border-radius: 999px;\n  background: rgb(var(--accent-rgb) / .28);\n  transition: width .15s ease, background-color .15s ease, box-shadow .15s ease;\n}\n.replay-units-resize-grip:hover::after,\n.replay-units-drawer.is-resizing-units .replay-units-resize-grip::after {\n  width: 72px;\n  background: var(--gold);\n  box-shadow: 0 0 8px rgb(var(--gold-rgb) / .55);\n}\n.replay-units-bar {\n  display: flex;\n  align-items: center;\n  justify-content: space-between;\n  flex-wrap: wrap;\n  gap: 6px 10px;\n  min-height: 32px;\n  padding: 4px 10px;\n  border: 1px solid rgb(var(--accent-rgb) / .24);\n  border-radius: 7px;\n  background: linear-gradient(90deg, rgba(0, 0, 0, .28), rgb(var(--accent-rgb) / .05));\n  cursor: pointer;\n  user-select: none;\n  transition: border-color .15s ease, background-color .15s ease;\n}\n.replay-units-bar:hover {\n  border-color: rgb(var(--gold-rgb) / .46);\n  background: linear-gradient(90deg, rgb(var(--gold-rgb) / .1), rgb(var(--accent-rgb) / .07));\n}\n.replay-units-summary {\n  display: inline-flex;\n  align-items: center;\n  flex-wrap: wrap;\n  gap: 5px 7px;\n  min-width: 0;\n  flex: 1 1 200px;\n  font-size: 11.5px;\n}\n.replay-units-bar-title {\n  color: var(--gold);\n  font: 600 12.5px/1.3 var(--font-display);\n  letter-spacing: .05em;\n  white-space: nowrap;\n}\n.replay-units-pill {\n  display: inline-flex;\n  align-items: center;\n  gap: 4px;\n  padding: 0 6px;\n  border-radius: 999px;\n  border: 1px solid var(--line-mid);\n  background: rgba(255, 255, 255, .04);\n  color: var(--text-soft);\n  font-size: 10.6px;\n  line-height: 1.5;\n  white-space: nowrap;\n}\n.replay-units-pill.is-blue {\n  color: #cfe3f7;\n  border-color: rgba(104, 178, 248, .42);\n  background: rgba(34, 84, 140, .24);\n}\n.replay-units-pill.is-red {\n  color: #f6d3d6;\n  border-color: rgba(235, 117, 128, .42);\n  background: rgba(130, 38, 48, .24);\n}\n.replay-units-pill.is-actor {\n  color: #e9d8fd;\n  border-color: rgba(183, 148, 244, .45);\n  background: rgba(108, 74, 186, .22);\n}\n.replay-units-pill.is-hit {\n  color: #fed7d7;\n  border-color: rgba(252, 129, 129, .45);\n  background: rgba(175, 44, 54, .22);\n}\n.replay-units-bar-actions {\n  display: inline-flex;\n  align-items: center;\n  gap: 6px;\n  flex: none;\n  margin-left: auto;\n}\n.replay-units-reset-h,\n.replay-units-toggle-btn {\n  appearance: none;\n  display: inline-flex;\n  align-items: center;\n  gap: 4px;\n  height: 22px;\n  padding: 0 8px;\n  border: 1px solid rgb(var(--gold-rgb) / .38);\n  border-radius: 5px;\n  background: rgb(var(--gold-rgb) / .1);\n  color: var(--accent-text);\n  font: inherit;\n  font-size: 11px;\n  line-height: 1;\n  white-space: nowrap;\n  cursor: pointer;\n  transition: border-color .14s ease, background-color .14s ease, color .14s ease;\n}\n.replay-units-reset-h {\n  border-color: var(--line-mid);\n  background: rgba(0, 0, 0, .24);\n  color: var(--text-muted);\n}\n.replay-units-reset-h:hover,\n.replay-units-toggle-btn:hover {\n  border-color: var(--gold-bright);\n  background: rgb(var(--gold-rgb) / .2);\n  color: var(--gold-bright);\n}\n.replay-units-toggle-btn svg {\n  width: 12px;\n  height: 12px;\n  flex: none;\n  transition: transform .18s ease;\n}\n.replay-units-drawer.is-collapsed .replay-units-toggle-btn svg {\n  transform: rotate(180deg);\n}\n.replay-units-mount {\n  width: 100%;\n  min-width: 0;\n}\n.replay-panel.is-fullscreen .replay-units-mount:not(.has-custom-height),\n.replay-panel.is-fixed-height .replay-units-mount:not(.has-custom-height) {\n  max-height: min(30vh, 258px);\n  overflow-y: auto;\n  overflow-x: hidden;\n  -webkit-overflow-scrolling: touch;\n  padding-right: 2px;\n  overscroll-behavior-y: auto;\n  scrollbar-width: thin;\n  scrollbar-color: var(--scrollbar) transparent;\n}\n.replay-panel.is-fullscreen .replay-stage-split.is-stacked:not(.is-right-open) + .replay-units-drawer .replay-units-mount:not(.has-custom-height) {\n  max-height: min(48vh, 430px);\n}\n.replay-panel.is-fullscreen .replay-stage-split.is-stacked.is-right-open + .replay-units-drawer .replay-units-mount:not(.has-custom-height) {\n  max-height: min(20vh, 156px);\n}\n.replay-units-mount.has-custom-height {\n  max-height: var(--replay-units-max-h, 240px);\n  overflow-y: auto;\n  overflow-x: hidden;\n  -webkit-overflow-scrolling: touch;\n  padding-right: 2px;\n  overscroll-behavior-y: auto;\n  scrollbar-width: thin;\n  scrollbar-color: var(--scrollbar) transparent;\n}\n.replay-panel.is-fullscreen .replay-units-mount.has-custom-height,\n.replay-panel.is-fixed-height .replay-units-mount.has-custom-height {\n  height: var(--replay-units-max-h, 240px);\n}\n\n.replay-units-wrap {\n  display: grid;\n  grid-template-columns: repeat(auto-fit, minmax(235px, 1fr));\n  gap: 9px;\n}\n.vitals-group { display: flex; flex-direction: column; gap: 6px; min-width: 0; }\n.vitals-group-head { display: flex; align-items: center; gap: 6px; font-size: 11.5px; color: var(--text-soft); padding: 0 2px; }\n.vitals-group-head small { margin-left: auto; color: var(--text-muted); font-size: 11px; }\n.vitals-faction-dot { width: 7px; height: 7px; border-radius: 999px; background: var(--line-strong); flex: none; }\n.vitals-faction-dot.is-blue { background: #68b2f8; box-shadow: 0 0 6px rgba(104,178,248,.5); }\n.vitals-faction-dot.is-red { background: #eb7580; box-shadow: 0 0 6px rgba(235,117,128,.5); }\n\n.vitals-card-list { display: flex; flex-direction: column; gap: 7px; }\n.vitals-unit-card {\n  position: relative;\n  overflow: hidden;\n  padding: 8px 10px;\n  border: 1px solid var(--line-mid);\n  border-left: 2.5px solid var(--line-strong);\n  border-radius: 7px;\n  background: var(--surface);\n  min-width: 0;\n  transition: border-color .18s ease, box-shadow .18s ease;\n}\n.vitals-unit-card.is-blue { border-left-color: rgba(104, 178, 248, .78); }\n.vitals-unit-card.is-red { border-left-color: rgba(235, 117, 128, .78); }\n.vitals-unit-card.is-current-actor {\n  border-color: rgba(183, 148, 244, .65);\n  box-shadow: inset 2px 0 #b794f4, 0 0 12px rgba(159, 122, 234, .18);\n}\n.vitals-unit-card.is-hit-target {\n  border-color: rgba(252, 129, 129, .62);\n}\n.vitals-unit-card.is-buff-target {\n  border-color: rgba(104, 211, 145, .58);\n}\n.vitals-unit-card.is-defeated {\n  opacity: 1;\n  border-style: dashed;\n}\n.vitals-unit-card > :not(.vitals-card-backdrop) {\n  position: relative;\n  z-index: 1;\n}\n\n.vitals-card-head {\n  display: flex;\n  align-items: center;\n  justify-content: space-between;\n  flex-wrap: wrap;\n  gap: 4px 6px;\n  margin-bottom: 6px;\n}\n.vitals-card-title {\n  display: inline-flex;\n  align-items: center;\n  flex-wrap: wrap;\n  gap: 4px 6px;\n  min-width: 0;\n}\n.vitals-avatar-slot { display: inline-flex; align-items: center; flex: none; }\n.vitals-avatar-slot:empty { display: none; }\n.vitals-avatar-slot .unit-avatar { display: inline-flex; align-items: center; justify-content: center; width: 22px; height: 22px; margin: 0; overflow: hidden; flex: none; }\n.vitals-avatar-slot .unit-avatar-frame {\n  position: relative;\n  display: grid;\n  place-items: center;\n  flex: none;\n  box-sizing: border-box;\n  width: 22px;\n  height: 22px;\n  overflow: hidden;\n  border: 1.5px solid rgb(var(--neutral-rgb) / .5);\n  border-radius: 999px;\n  background: rgb(0 0 0 / .25);\n}\n.vitals-avatar-slot .unit-avatar-frame img { display: block; width: 100%; height: 100%; object-fit: cover; }\n.vitals-unit-card.is-blue .vitals-avatar-slot .unit-avatar-frame { border-color: #5f93c8; }\n.vitals-unit-card.is-red .vitals-avatar-slot .unit-avatar-frame { border-color: #c0727a; }\n\n.vitals-unit-name { font-size: 12.8px; font-weight: 600; color: var(--accent-text); overflow-wrap: anywhere; }\n.vitals-unit-pos,\n.vitals-cluster-badge {\n  font-size: 10.5px;\n  padding: 0 5px;\n  border: 1px solid var(--line-mid);\n  border-radius: 4px;\n  color: var(--text-soft);\n  background: rgba(255, 255, 255, .04);\n  white-space: nowrap;\n}\n.vitals-unit-pos.is-moved {\n  color: #bee3f8;\n  border-color: rgba(99, 179, 237, .55);\n  background: rgba(43, 108, 176, .28);\n}\n.vitals-cluster-badge.is-changed {\n  color: #fbd38d;\n  border-color: rgba(246, 173, 85, .55);\n  background: rgba(156, 66, 33, .28);\n}\n.vitals-card-badges { display: inline-flex; align-items: center; gap: 4px; margin-left: auto; }\n.vitals-actor-tag {\n  font-size: 10px;\n  padding: 1px 5px;\n  border-radius: 4px;\n  color: #e9d8fd;\n  background: rgba(128, 90, 213, .26);\n  border: 1px solid rgba(183, 148, 244, .48);\n  white-space: nowrap;\n}\n.vitals-hit-tag {\n  font-size: 10px;\n  padding: 1px 5px;\n  border-radius: 4px;\n  color: #fed7d7;\n  background: rgba(197, 48, 48, .28);\n  border: 1px solid rgba(252, 129, 129, .48);\n  white-space: nowrap;\n}\n.vitals-buff-tag {\n  font-size: 10px;\n  padding: 1px 5px;\n  border-radius: 4px;\n  color: #c6f6d5;\n  background: rgba(28, 110, 70, .3);\n  border: 1px solid rgba(104, 211, 145, .5);\n  white-space: nowrap;\n}\n.vitals-defeated-tag {\n  font-size: 10px;\n  padding: 1px 5px;\n  border-radius: 4px;\n  color: #ffd0d5;\n  background: rgba(165, 48, 60, .38);\n  border: 1px solid rgba(235, 120, 132, .5);\n  white-space: nowrap;\n}\n\n/* 三资源条 + 扣减残影 + 差值徽标 */\n.vitals-res-list { display: flex; flex-direction: column; gap: 4px; }\n.vitals-res-row {\n  display: grid;\n  grid-template-columns: 36px 1fr auto;\n  align-items: center;\n  gap: 6px;\n  font-size: 11px;\n  line-height: 1.35;\n  font-variant-numeric: tabular-nums;\n}\n.vitals-res-key { display: inline-flex; align-items: center; gap: 3px; font-weight: 600; font-size: 10.5px; color: var(--text-soft); }\n.vitals-res-icon { display: inline-flex; width: 11px; height: 11px; flex: none; }\n.vitals-res-icon svg { width: 11px; height: 11px; }\n.res-hp .vitals-res-icon { color: #eb7580; }\n.res-mp .vitals-res-icon { color: #68b2f8; }\n.res-sp .vitals-res-icon { color: #64d096; }\n\n.vitals-res-track {\n  position: relative;\n  display: block;\n  height: 5.5px;\n  border-radius: 999px;\n  background: rgba(0, 0, 0, .44);\n  border: 1px solid rgba(255, 255, 255, .08);\n  overflow: hidden;\n}\n.vitals-res-ghost {\n  position: absolute;\n  top: 0;\n  left: 0;\n  height: 100%;\n  border-radius: 999px;\n  background: rgba(255, 214, 165, .36);\n  pointer-events: none;\n}\n.res-hp .vitals-res-ghost { background: rgba(252, 145, 155, .42); }\n.res-mp .vitals-res-ghost { background: rgba(125, 192, 250, .42); }\n.res-sp .vitals-res-ghost { background: rgba(246, 185, 105, .42); }\n.vitals-res-row.is-symbolic .vitals-res-fill { width: 0 !important; }\n.vitals-res-fill {\n  position: relative;\n  display: block;\n  height: 100%;\n  border-radius: 999px;\n  transition: width .22s ease;\n}\n.res-hp .vitals-res-fill { background: linear-gradient(90deg, #be424e, #eb7580); }\n.res-hp.is-low .vitals-res-fill { background: linear-gradient(90deg, #cf7432, #eea35a); }\n.res-hp.is-critical .vitals-res-fill { background: linear-gradient(90deg, #d82c3f, #ff6b7a); }\n.res-mp .vitals-res-fill { background: linear-gradient(90deg, #3777ba, #68b2f8); }\n.res-sp .vitals-res-fill { background: linear-gradient(90deg, #339460, #64d096); }\n\n.vitals-res-right { display: inline-flex; align-items: center; gap: 4px; white-space: nowrap; }\n.vitals-res-val { color: var(--text); font-size: 11px; }\n.vitals-res-delta {\n  display: inline-block;\n  padding: 0 4.5px;\n  border-radius: 4px;\n  font-size: 10px;\n  font-weight: 700;\n  line-height: 1.45;\n}\n.vitals-res-delta.is-loss-hp {\n  color: #ffd6da;\n  background: rgba(188, 42, 56, .66);\n  border: 1px solid rgba(252, 129, 129, .52);\n}\n.vitals-res-delta.is-loss-mp {\n  color: #d6ecff;\n  background: rgba(34, 92, 166, .66);\n  border: 1px solid rgba(104, 178, 248, .52);\n}\n.vitals-res-delta.is-loss-sp {\n  color: #feebc8;\n  background: rgba(158, 88, 22, .66);\n  border: 1px solid rgba(246, 173, 85, .52);\n}\n.vitals-res-delta.is-gain {\n  color: #c6f6d5;\n  background: rgba(30, 112, 72, .66);\n  border: 1px solid rgba(104, 211, 145, .52);\n}\n\n/* 状态增删改展示带 */\n.replay-status-strip {\n  display: flex;\n  flex-wrap: wrap;\n  gap: 4px;\n  margin-top: 6px;\n  padding-top: 5px;\n  border-top: 1px dashed var(--line);\n}\n.replay-status-pill {\n  display: inline-flex;\n  align-items: center;\n  gap: 3px;\n  max-width: 100%;\n  padding: 1px 6px;\n  border-radius: 5px;\n  border: 1px solid rgba(170, 140, 230, .38);\n  background: rgba(36, 26, 58, .66);\n  color: #e9d8fd;\n  font-size: 10.5px;\n  line-height: 1.45;\n  backdrop-filter: blur(3px);\n}\n.replay-status-pill.is-added {\n  border-color: rgba(104, 211, 145, .65);\n  background: rgba(24, 72, 52, .68);\n  color: #d5f5e3;\n}\n.replay-status-pill.is-updated {\n  border-color: rgba(246, 173, 85, .58);\n  background: rgba(82, 52, 22, .66);\n  color: #feebc8;\n}\n.replay-status-pill.is-removed {\n  border-color: rgba(252, 129, 129, .45);\n  background: rgba(78, 28, 36, .58);\n  color: #feb2b2;\n  text-decoration: line-through;\n  opacity: .88;\n}\n\n/* 五维彩色图标条（与行动选择器立绘底纹试用版完全一致） */\n.vitals-attr-strip {\n  display: grid;\n  grid-template-columns: repeat(5, minmax(0, 1fr));\n  gap: 3px;\n  margin-top: 6px;\n  padding-top: 5px;\n  border-top: 1px dashed var(--line);\n}\n.vitals-attr-chip {\n  display: flex;\n  align-items: center;\n  justify-content: center;\n  gap: 2.5px;\n  padding: 2px 3px;\n  border: 1px solid var(--line);\n  border-radius: 4px;\n  background: rgba(255, 255, 255, .03);\n  font-size: 10.5px;\n  line-height: 1.45;\n  font-variant-numeric: tabular-nums;\n  white-space: nowrap;\n}\n.vitals-attr-icon {\n  display: inline-flex;\n  align-items: center;\n  justify-content: center;\n  width: 10.5px;\n  height: 10.5px;\n  flex: none;\n  color: var(--attr-color, var(--accent-label));\n}\n.vitals-attr-icon svg { width: 100%; height: 100%; }\n.vitals-attr-chip[data-attr-tone=\"str\"] { --attr-color: #fc8181; border-color: rgba(252,129,129,.34); background: rgba(252,129,129,.08); }\n.vitals-attr-chip[data-attr-tone=\"agi\"] { --attr-color: #68d391; border-color: rgba(104,211,145,.34); background: rgba(104,211,145,.08); }\n.vitals-attr-chip[data-attr-tone=\"con\"] { --attr-color: #f6ad55; border-color: rgba(246,173,85,.34); background: rgba(246,173,85,.08); }\n.vitals-attr-chip[data-attr-tone=\"int\"] { --attr-color: #63b3ed; border-color: rgba(99,179,237,.34); background: rgba(99,179,237,.08); }\n.vitals-attr-chip[data-attr-tone=\"spi\"] { --attr-color: #b794f4; border-color: rgba(183,148,244,.34); background: rgba(183,148,244,.08); }\n.vitals-attr-chip b { font-weight: 600; color: var(--attr-color, var(--accent-label)); }\n.vitals-attr-chip i { font-style: normal; color: var(--accent-text); font-weight: 600; }\n\n/* 立绘底纹双层无痕融合（与行动选择器试用版完全同款） */\n.vitals-unit-card.has-backdrop { box-shadow: inset 0 1px 0 rgba(255, 255, 255, .08); }\n.vitals-card-backdrop {\n  position: absolute;\n  inset: 0;\n  z-index: 0;\n  pointer-events: none;\n  overflow: hidden;\n  border-radius: inherit;\n}\n.vitals-backdrop-wash {\n  position: absolute;\n  inset: -16px;\n  width: calc(100% + 32px);\n  height: calc(100% + 32px);\n  object-fit: cover;\n  object-position: var(--vb-pos, 50% 20%);\n  filter: blur(20px) saturate(1.42) brightness(1.06);\n  opacity: .45;\n  transform: scale(1.1);\n  transition: opacity .2s ease;\n  -webkit-mask-image: linear-gradient(to right, rgba(0,0,0,.88) 0%, rgba(0,0,0,.66) 48%, rgba(0,0,0,.22) 88%, transparent 100%);\n  mask-image: linear-gradient(to right, rgba(0,0,0,.88) 0%, rgba(0,0,0,.66) 48%, rgba(0,0,0,.22) 88%, transparent 100%);\n}\n.vitals-backdrop-img {\n  position: absolute;\n  top: 0;\n  right: 0;\n  bottom: 0;\n  width: min(var(--vb-width, 68%), var(--vb-max-px, 194px));\n  height: 100%;\n  object-fit: cover;\n  object-position: var(--vb-pos, 54% 16%);\n  opacity: .88;\n  filter: saturate(1.12) contrast(1.02) brightness(1.07);\n  transform: scale(1.02);\n  transition: opacity .2s ease, transform .25s ease;\n  -webkit-mask-image: linear-gradient(to left, rgba(0,0,0,1) 0%, rgba(0,0,0,.96) 24%, rgba(0,0,0,.82) 42%, rgba(0,0,0,.55) 59%, rgba(0,0,0,.25) 76%, rgba(0,0,0,.07) 90%, transparent 100%);\n  mask-image: linear-gradient(to left, rgba(0,0,0,1) 0%, rgba(0,0,0,.96) 24%, rgba(0,0,0,.82) 42%, rgba(0,0,0,.55) 59%, rgba(0,0,0,.25) 76%, rgba(0,0,0,.07) 90%, transparent 100%);\n}\n.vitals-unit-card.has-backdrop:hover .vitals-backdrop-wash { opacity: .52; }\n.vitals-unit-card.has-backdrop:hover .vitals-backdrop-img { opacity: .95; transform: scale(1.045); }\n.vitals-unit-card.is-defeated .vitals-backdrop-img { opacity: .84; }\n\n.vitals-unit-card.has-backdrop .vitals-res-val {\n  background: transparent;\n  color: var(--accent-text);\n  font-weight: 600;\n  text-shadow: 0 1px 2px rgba(5,6,12,.98), 0 0 4px rgba(5,6,12,.95), 0 0 10px rgba(5,6,12,.72);\n}\n.vitals-unit-card.has-backdrop .vitals-res-row.is-critical .vitals-res-val { color: #ffc6cd; }\n.vitals-unit-card.has-backdrop .vitals-unit-name {\n  color: var(--accent-text);\n  text-shadow: 0 1px 3px rgba(6,7,14,.9);\n}\n.vitals-unit-card.has-backdrop .vitals-res-key {\n  color: var(--text-soft);\n  text-shadow: 0 1px 3px rgba(6,7,14,.88);\n}\n.vitals-unit-card.has-backdrop .vitals-res-track {\n  background: rgba(8, 9, 16, .52);\n  border-color: rgba(255, 255, 255, .12);\n}\n.vitals-unit-card.has-backdrop .vitals-unit-pos,\n.vitals-unit-card.has-backdrop .vitals-cluster-badge,\n.vitals-unit-card.has-backdrop .vitals-attr-chip {\n  background: rgba(12, 14, 24, .44);\n  text-shadow: 0 1px 2px rgba(6, 7, 14, .92);\n  backdrop-filter: blur(3px);\n}\n.vitals-unit-card.has-backdrop .vitals-attr-strip,\n.vitals-unit-card.has-backdrop .replay-status-strip {\n  border-top-color: rgba(255, 255, 255, .12);\n}\n\n.vitals-backdrop-soft .vitals-backdrop-wash { opacity: .28; }\n.vitals-backdrop-soft .vitals-backdrop-img,\n.vitals-backdrop-soft .vitals-unit-card.is-defeated .vitals-backdrop-img { opacity: .64; }\n.vitals-backdrop-off .vitals-card-backdrop { display: none !important; }\n.vitals-backdrop-off .vitals-unit-card.has-backdrop .vitals-res-val,\n.vitals-backdrop-off .vitals-unit-card.has-backdrop .vitals-unit-name,\n.vitals-backdrop-off .vitals-unit-card.has-backdrop .vitals-res-key {\n  text-shadow: none;\n}\n\n/* ---------- 顶栏实况跟播徽标与分栏正文图标 ---------- */\n.replay-header .icon {\n  display: inline-flex;\n  align-items: center;\n  justify-content: center;\n  flex: none;\n}\n.replay-header .icon svg {\n  display: block;\n  width: 17px;\n  height: 17px;\n  flex: none;\n}\n.replay-log-toggle[aria-pressed=\"true\"],\n.replay-prose-toggle[aria-pressed=\"true\"] {\n  color: var(--accent-text);\n  background: rgb(var(--gold-rgb) / .16);\n  border-color: rgb(var(--gold-rgb) / .48);\n}\n.replay-picker-btn {\n  gap: 5px;\n  font-weight: 600;\n  color: var(--btn-text);\n  border-color: rgb(var(--btn-line-rgb) / .6);\n  background: linear-gradient(160deg, var(--btn-a), var(--btn-b));\n  box-shadow: inset 0 1px 0 rgb(var(--sheen-rgb) / .1);\n}\n.replay-picker-btn:hover {\n  color: #fff8e2;\n  border-color: var(--gold-bright);\n  background: linear-gradient(160deg, var(--btn-hover-a), var(--btn-hover-b));\n}\n.replay-picker-btn[aria-pressed=\"true\"] {\n  color: #fff8e2;\n  border-color: var(--gold-bright);\n  background: linear-gradient(160deg, var(--btn-hover-a), var(--btn-hover-b));\n  box-shadow: 0 0 10px rgb(var(--gold-rgb) / .34);\n}\n.replay-live-btn {\n  gap: 5px;\n  font-weight: 600;\n}\n.replay-live-btn.is-waiting {\n  color: #bee3f8;\n  border-color: rgba(99, 179, 237, .58);\n  background: rgba(34, 84, 140, .34);\n}\n.replay-live-btn.is-thinking {\n  color: #e9d8fd;\n  border-color: rgba(183, 148, 244, .58);\n  background: rgba(85, 60, 154, .34);\n}\n.replay-live-btn.is-following {\n  color: #c6f6d5;\n  border-color: rgba(72, 187, 120, .58);\n  background: rgba(34, 108, 72, .34);\n}\n.replay-live-btn.is-paused-follow {\n  color: #feebc8;\n  border-color: rgba(246, 173, 85, .62);\n  background: rgba(158, 88, 22, .34);\n}\n.replay-live-dot {\n  width: 7px;\n  height: 7px;\n  border-radius: 999px;\n  background: #68d391;\n  box-shadow: 0 0 8px rgba(104, 211, 145, .85);\n  flex: none;\n  animation: replay-live-pulse 1.3s ease-in-out infinite;\n}\n.replay-live-btn.is-waiting .replay-live-dot {\n  background: #63b3ed;\n  box-shadow: 0 0 8px rgba(99, 179, 237, .85);\n}\n.replay-live-btn.is-thinking .replay-live-dot {\n  background: #b794f4;\n  box-shadow: 0 0 8px rgba(183, 148, 244, .85);\n}\n.replay-live-btn.is-paused-follow .replay-live-dot {\n  background: #f6ad55;\n  box-shadow: 0 0 6px rgba(246, 173, 85, .75);\n  animation: none;\n}\n@keyframes replay-live-pulse {\n  0%, 100% { opacity: 1; transform: scale(1); }\n  50% { opacity: .42; transform: scale(.82); }\n}\n\n/* ---------- 上半区：左站位与坐标轴 + 右侧自适应信息栏（100% 战况记录 / 上 70% 当帧同步正文 + 下 30% 战况记录） ---------- */\n.replay-stage-split [hidden] {\n  display: none !important;\n}\n.replay-stage-split {\n  display: block;\n  width: 100%;\n  min-width: 0;\n  flex: none;\n}\n.replay-stage-split.is-right-open:not(.is-stacked) {\n  display: grid;\n  grid-template-columns: clamp(0px, var(--axis-split-pct, 56%), 100% - 260px) 10px minmax(0, 1fr);\n  align-items: stretch;\n}\n.replay-stage-split.is-right-open:not(.is-stacked) .replay-axis-mount {\n  display: flex;\n  flex-direction: column;\n  min-width: 0;\n  min-height: 256px;\n  overflow-x: hidden;\n}\n.replay-stage-split.is-right-open.is-wide-axis-collapsed:not(.is-stacked) {\n  grid-template-columns: 0 18px minmax(0, 1fr);\n}\n.replay-stage-split.is-right-open.is-wide-axis-collapsed:not(.is-stacked) .replay-axis-mount {\n  visibility: hidden;\n  overflow: hidden;\n  height: 0;\n}\n.replay-stage-split.is-right-open.is-wide-axis-collapsed:not(.is-stacked) .replay-split-divider::after {\n  content: \"›\";\n  display: flex;\n  align-items: center;\n  justify-content: center;\n  width: 15px;\n  font-size: 18px;\n  color: var(--accent-text);\n  background: rgb(var(--accent-rgb) / .2);\n}\n.replay-stage-split.is-both-right:not(.is-log-collapsed):not(.is-stacked) .replay-axis-mount,\n.replay-stage-split.is-both-right:not(.is-log-collapsed):not(.is-stacked) .replay-right-column {\n  min-height: 384px;\n}\n.replay-stage-split:not(.is-stacked) .replay-axis-mount,\n.replay-panel.is-fullscreen .replay-stage-split:not(.is-stacked) .replay-axis-mount {\n  display: flex;\n  flex-direction: column;\n}\n.replay-stage-split.is-right-open:not(.is-stacked) .battle-axis,\n.replay-panel.is-fullscreen .replay-stage-split:not(.is-stacked) .battle-axis {\n  flex: 1 1 auto;\n}\n.replay-split-divider {\n  position: relative;\n  display: flex;\n  align-items: center;\n  justify-content: center;\n  cursor: col-resize;\n  touch-action: none;\n  user-select: none;\n  -webkit-user-select: none;\n}\n.replay-split-divider::after {\n  content: \"\";\n  width: 2.5px;\n  height: 40px;\n  border-radius: 999px;\n  background: rgb(var(--accent-rgb) / .3);\n  transition: background-color .15s ease, height .15s ease, box-shadow .15s ease;\n}\n.replay-split-divider:hover::after,\n.replay-stage-split.is-splitting .replay-split-divider::after {\n  height: 64px;\n  background: var(--gold);\n  box-shadow: 0 0 8px rgb(var(--gold-rgb) / .55);\n}\n.replay-stage-split.is-splitting,\n.replay-right-column.is-vsplitting {\n  user-select: none;\n}\n\n.replay-right-column {\n  min-width: 0;\n}\n.replay-stage-split.is-right-open:not(.is-stacked) .replay-right-column {\n  position: relative;\n  min-height: 256px;\n}\n.replay-panel:is(.is-fullscreen,.is-fixed-height) .replay-stage-split.is-right-open:not(.is-stacked) > :is(.replay-axis-mount,.replay-right-column) {\n  min-height: 0;\n}\n.replay-panel:is(.is-fullscreen,.is-fixed-height) .replay-stage-split.is-right-open:not(.is-stacked) .replay-right-inner {\n  overflow-y: auto;\n}\n.replay-stage-split.is-right-open:not(.is-stacked) .replay-right-inner {\n  position: absolute;\n  inset: 0;\n  display: flex;\n  flex-direction: column;\n  min-height: 0;\n}\n\n.replay-prose-pane,\n.replay-log-pane {\n  min-width: 0;\n  min-height: 0;\n  display: flex;\n  flex-direction: column;\n}\n.replay-stage-split.is-right-open:not(.is-both-right):not(.is-stacked) .replay-prose-pane,\n.replay-stage-split.is-right-open:not(.is-both-right):not(.is-stacked) .replay-log-pane,\n.replay-stage-split.is-both-right.is-log-collapsed:not(.is-stacked) .replay-prose-pane {\n  flex: 1 1 0%;\n}\n.replay-stage-split.is-both-right:not(.is-log-collapsed):not(.is-stacked) .replay-prose-pane {\n  flex: 0 0 calc(var(--right-vsplit-pct, 70%) - 4px);\n  min-height: 132px;\n}\n.replay-stage-split.is-both-right:not(.is-log-collapsed):not(.is-stacked) .replay-log-pane {\n  flex: 1 1 0%;\n  min-height: 96px;\n}\n.replay-stage-split.is-both-right.is-log-collapsed:not(.is-stacked) .replay-log-pane {\n  flex: none;\n  margin-top: 6px;\n}\n\n/* 右栏内部上下分栏拖拽条 */\n.replay-vsplit-divider {\n  position: relative;\n  flex: 0 0 8px;\n  display: flex;\n  align-items: center;\n  justify-content: center;\n  cursor: row-resize;\n  touch-action: none;\n  user-select: none;\n  -webkit-user-select: none;\n}\n.replay-vsplit-divider::after {\n  content: \"\";\n  width: 42px;\n  height: 2.5px;\n  border-radius: 999px;\n  background: rgb(var(--accent-rgb) / .3);\n  transition: background-color .15s ease, width .15s ease, box-shadow .15s ease;\n}\n.replay-vsplit-divider:hover::after,\n.replay-right-column.is-vsplitting .replay-vsplit-divider::after {\n  width: 68px;\n  background: var(--gold);\n  box-shadow: 0 0 8px rgb(var(--gold-rgb) / .55);\n}\n\n.replay-prose-inner,\n.replay-log-inner {\n  flex: 1 1 auto;\n  min-height: 0;\n  display: flex;\n  flex-direction: column;\n  overflow: hidden;\n  border: 1px solid rgb(var(--accent-rgb) / .26);\n  border-radius: 8px;\n  background: linear-gradient(165deg, var(--well-a), var(--well-b));\n}\n\n/* 窄视窗自动上下堆叠：保留可触摸上下拖拽分隔条（实时态势 ↔ 同步正文 ↔ 战况记录） */\n.replay-stage-split.is-right-open.is-stacked {\n  display: flex;\n  flex-direction: column;\n  gap: 0;\n}\n.replay-stage-split.is-right-open.is-stacked .replay-axis-mount {\n  flex: none;\n  display: flex;\n  flex-direction: column;\n}\n.replay-stage-split.is-right-open.is-stacked .replay-axis-mount.has-stacked-height {\n  height: var(--stacked-axis-h);\n  min-height: 0;\n  overflow-y: auto;\n  overflow-x: hidden;\n  -webkit-overflow-scrolling: touch;\n}\n.replay-stage-split.is-right-open.is-stacked .replay-axis-mount.is-stacked-collapsed {\n  height: 0 !important;\n  min-height: 0 !important;\n  overflow: hidden !important;\n}\n.replay-stage-split.is-right-open.is-stacked .replay-axis-mount.has-stacked-height .battle-axis {\n  flex: 1 1 auto;\n}\n.replay-stage-split.is-right-open.is-stacked .replay-split-divider {\n  flex: 0 0 18px;\n  width: 100%;\n  height: 18px;\n  cursor: row-resize;\n}\n.replay-stage-split.is-right-open.is-stacked .replay-split-divider.is-axis-collapsed {\n  flex: 0 0 28px;\n  height: 28px;\n}\n.replay-stage-split.is-right-open.is-stacked .replay-split-divider.is-axis-collapsed::after {\n  display: none;\n}\n.replay-stage-split.is-right-open.is-stacked .replay-split-divider.is-axis-collapsed::before {\n  content: \"▾ 下拉或点击展开实时态势\";\n  display: inline-flex;\n  align-items: center;\n  justify-content: center;\n  padding: 2px 10px;\n  border: 1px solid rgb(var(--gold-rgb) / .38);\n  border-radius: 999px;\n  background: rgb(var(--gold-rgb) / .1);\n  color: var(--accent-text);\n  font-size: 11px;\n  line-height: 1.35;\n  white-space: nowrap;\n}\n.replay-stage-split.is-right-open.is-stacked .replay-split-divider::after {\n  width: 48px;\n  height: 3px;\n}\n.replay-stage-split.is-right-open.is-stacked .replay-split-divider:hover::after,\n.replay-stage-split.is-right-open.is-stacked.is-splitting .replay-split-divider::after {\n  width: 76px;\n  height: 3px;\n}\n.replay-stage-split.is-right-open.is-stacked .replay-right-column {\n  display: flex;\n  flex-direction: column;\n  flex: 1 0 auto;\n  min-height: 0;\n}\n.replay-stage-split.is-right-open.is-stacked .replay-right-inner {\n  flex: 1 0 auto;\n  display: flex;\n  flex-direction: column;\n  gap: 0;\n  min-height: 0;\n}\n/* 仅开启同步正文 或 仅开启战况记录（或战况记录已收拢为1行）时：剩余单栏自动铺满全部剩余空间，随上方分隔线与底部单位抽屉实时伸缩，不被双开时的历史高度锁死 */\n.replay-stage-split.is-right-open.is-stacked:not(.is-both-right) .replay-right-column,\n.replay-stage-split.is-both-right.is-log-collapsed.is-stacked .replay-right-column {\n  flex: 1 0 224px;\n}\n.replay-panel.is-fullscreen .replay-stage-split.is-right-open.is-stacked:not(.is-both-right) .replay-right-column,\n.replay-panel.is-fixed-height .replay-stage-split.is-right-open.is-stacked:not(.is-both-right) .replay-right-column,\n.replay-panel.is-fullscreen .replay-stage-split.is-both-right.is-log-collapsed.is-stacked .replay-right-column,\n.replay-panel.is-fixed-height .replay-stage-split.is-both-right.is-log-collapsed.is-stacked .replay-right-column {\n  flex: 1 0 150px;\n}\n.replay-stage-split.is-right-open.is-stacked:not(.is-both-right) .replay-right-inner,\n.replay-stage-split.is-both-right.is-log-collapsed.is-stacked .replay-right-inner {\n  flex: 1 1 0%;\n}\n.replay-stage-split.is-right-open.is-stacked:not(.is-both-right) .replay-prose-pane,\n.replay-stage-split.is-right-open.is-stacked:not(.is-both-right) .replay-log-pane,\n.replay-stage-split.is-both-right.is-log-collapsed.is-stacked .replay-prose-pane {\n  flex: 1 1 0%;\n  min-height: 120px;\n}\n.replay-stage-split.is-right-open.is-stacked:not(.is-both-right) .replay-prose-inner,\n.replay-stage-split.is-right-open.is-stacked:not(.is-both-right) .replay-log-inner,\n.replay-stage-split.is-both-right.is-log-collapsed.is-stacked .replay-prose-inner {\n  flex: 1 1 0%;\n  height: auto;\n  min-height: 0;\n  max-height: none;\n}\n/* 同步正文 + 战况记录同开时：正文按 --stacked-prose-h，战况记录以 --stacked-log-h 为基准并自动吃满底部剩余空间；拖动中间分隔条实时双向调节 */\n.replay-stage-split.is-both-right:not(.is-log-collapsed).is-stacked .replay-vsplit-divider {\n  flex: 0 0 18px;\n  width: 100%;\n  height: 18px;\n  cursor: row-resize;\n}\n.replay-stage-split.is-both-right:not(.is-log-collapsed).is-stacked .replay-vsplit-divider::after {\n  width: 48px;\n  height: 3px;\n}\n.replay-stage-split.is-both-right:not(.is-log-collapsed).is-stacked .replay-prose-pane {\n  flex: 0 0 var(--stacked-prose-h, 224px);\n  min-height: 96px;\n}\n.replay-stage-split.is-both-right:not(.is-log-collapsed).is-stacked .replay-prose-inner {\n  flex: 1 1 0%;\n  height: auto;\n  min-height: 0;\n  max-height: none;\n}\n.replay-stage-split.is-both-right:not(.is-log-collapsed).is-stacked .replay-log-pane:not(.is-bar-mode) {\n  flex: 1 0 var(--stacked-log-h, 196px);\n  min-height: 96px;\n}\n.replay-stage-split.is-both-right:not(.is-log-collapsed).is-stacked .replay-log-pane:not(.is-bar-mode) .replay-log-inner {\n  flex: 1 1 0%;\n  height: auto;\n  min-height: 0;\n  max-height: none;\n}\n.replay-stage-split.is-right-open.is-stacked .replay-log-pane.is-bar-mode {\n  flex: none;\n  margin-top: 8px;\n}\n\n/* ---------- 多阶段战况记录栏（.replay-log-pane） ---------- */\n.replay-log-head {\n  display: flex;\n  align-items: center;\n  justify-content: space-between;\n  flex-wrap: wrap;\n  gap: 5px 8px;\n  padding: 6px 10px;\n  border-bottom: 1px solid var(--line);\n  background: rgba(0, 0, 0, .2);\n  flex: none;\n}\n.replay-log-head-left {\n  display: inline-flex;\n  align-items: center;\n  flex-wrap: wrap;\n  gap: 6px;\n  min-width: 0;\n}\n.replay-log-head-title {\n  display: inline-flex;\n  align-items: center;\n  gap: 5px;\n  color: var(--gold);\n  font: 600 13px/1.35 var(--font-display);\n  letter-spacing: .05em;\n  white-space: nowrap;\n}\n.replay-log-head-title svg {\n  width: 14px;\n  height: 14px;\n  flex: none;\n}\n.replay-log-count-tag {\n  display: inline-flex;\n  align-items: center;\n  padding: 1px 7px;\n  border-radius: 999px;\n  border: 1px solid var(--line-mid);\n  background: rgba(255, 255, 255, .04);\n  color: var(--text-muted);\n  font-size: 10.5px;\n  font-variant-numeric: tabular-nums;\n  white-space: nowrap;\n}\n.replay-log-head-right {\n  display: inline-flex;\n  align-items: center;\n  gap: 6px;\n  margin-left: auto;\n}\n.replay-log-scope-seg .replay-seg-btn {\n  height: 20px;\n  padding: 0 7px;\n  font-size: 10.8px;\n}\n.replay-log-bar-btn {\n  appearance: none;\n  display: inline-flex;\n  align-items: center;\n  gap: 3px;\n  height: 22px;\n  padding: 0 7px;\n  border: 1px solid var(--line-mid);\n  border-radius: 5px;\n  background: rgba(0, 0, 0, .24);\n  color: var(--text-muted);\n  font: inherit;\n  font-size: 10.8px;\n  white-space: nowrap;\n  cursor: pointer;\n  transition: color .14s ease, border-color .14s ease, background-color .14s ease;\n}\n.replay-log-bar-btn:hover {\n  color: var(--accent-text);\n  border-color: var(--line-strong);\n  background: rgb(var(--accent-rgb) / .1);\n}\n.replay-log-bar-btn svg {\n  width: 12px;\n  height: 12px;\n  flex: none;\n}\n\n.replay-log-list {\n  position: relative;\n  flex: 1 1 auto;\n  min-height: 0;\n  padding: 7px 9px 9px;\n  overflow-y: auto;\n  overflow-x: hidden;\n  -webkit-overflow-scrolling: touch;\n  overscroll-behavior-y: auto;\n  scrollbar-width: thin;\n  scrollbar-color: var(--scrollbar) transparent;\n  display: flex;\n  flex-direction: column;\n  gap: 5px;\n}\n.replay-log-round-sep {\n  display: flex;\n  align-items: center;\n  gap: 8px;\n  margin: 3px 0 1px;\n  color: var(--text-muted);\n  font-size: 10.5px;\n  letter-spacing: .06em;\n  user-select: none;\n}\n.replay-log-round-sep:first-child {\n  margin-top: 0;\n}\n.replay-log-round-sep::before,\n.replay-log-round-sep::after {\n  content: \"\";\n  flex: 1 1 auto;\n  height: 1px;\n  background: linear-gradient(90deg, transparent, var(--line-mid), transparent);\n}\n.replay-log-round-sep.is-current-round {\n  color: var(--gold-soft);\n  font-weight: 600;\n}\n.replay-log-round-sep.is-current-round::before,\n.replay-log-round-sep.is-current-round::after {\n  background: linear-gradient(90deg, transparent, rgb(var(--gold-rgb) / .38), transparent);\n}\n.replay-log-round-label {\n  white-space: nowrap;\n}\n\n.replay-log-item {\n  --log-role-line: rgba(154, 166, 188, .44);\n  --log-role-line-active: rgba(196, 208, 228, .85);\n  --log-role-tint: rgba(255, 255, 255, .04);\n  appearance: none;\n  display: flex;\n  flex-direction: column;\n  gap: 3.5px;\n  width: 100%;\n  box-sizing: border-box;\n  margin: 0;\n  padding: 6.5px 9px 7px 10px;\n  border: 1px solid rgba(255, 255, 255, .035);\n  border-left: 3px solid var(--log-role-line);\n  border-radius: 6px;\n  background: rgba(255, 255, 255, .016);\n  color: var(--text);\n  font: inherit;\n  text-align: left;\n  cursor: pointer;\n  transition: opacity .15s ease, background-color .15s ease, border-color .15s ease, box-shadow .15s ease;\n}\n/* 自己（星辉冰青） / 友方（晴空钴蓝） / 敌方（绯红珊瑚） 专属左侧竖线配色 */\n.replay-log-item[data-actor-role=\"self\"] {\n  --log-role-line: #36cde2;\n  --log-role-line-active: #7df2ff;\n  --log-role-tint: rgba(54, 205, 226, .13);\n}\n.replay-log-item[data-actor-role=\"ally\"] {\n  --log-role-line: #5288cc;\n  --log-role-line-active: #82b7ff;\n  --log-role-tint: rgba(82, 136, 204, .13);\n}\n.replay-log-item[data-actor-role=\"enemy\"] {\n  --log-role-line: #d66872;\n  --log-role-line-active: #f6828c;\n  --log-role-tint: rgba(206, 86, 98, .13);\n}\n.replay-log-item:hover {\n  border-color: rgb(var(--accent-rgb) / .28);\n  border-left-color: var(--log-role-line-active);\n  background: linear-gradient(90deg, var(--log-role-tint), rgba(255, 255, 255, .026));\n}\n.replay-log-item.is-active {\n  opacity: 1;\n  border-top-color: rgb(var(--gold-rgb) / .42);\n  border-right-color: rgb(var(--gold-rgb) / .42);\n  border-bottom-color: rgb(var(--gold-rgb) / .42);\n  border-left: 3.5px solid var(--log-role-line-active);\n  background: linear-gradient(90deg, var(--log-role-tint), rgb(var(--gold-rgb) / .04));\n  box-shadow: 0 2px 9px rgba(0, 0, 0, .24), inset 1px 0 6px rgba(255, 255, 255, .04);\n}\n.replay-log-item.is-past {\n  opacity: .88;\n}\n.replay-log-item.is-future {\n  opacity: .48;\n}\n.replay-log-item.is-future:hover {\n  opacity: .88;\n}\n.replay-log-item-head {\n  display: flex;\n  align-items: center;\n  flex-wrap: wrap;\n  gap: 5px;\n  min-width: 0;\n  font-size: 11.5px;\n  line-height: 1.38;\n}\n.replay-log-step-num {\n  padding: 0 4.5px;\n  border-radius: 4px;\n  background: rgba(0, 0, 0, .28);\n  color: var(--text-muted);\n  font-size: 10px;\n  font-variant-numeric: tabular-nums;\n  flex: none;\n}\n.replay-log-item.is-active .replay-log-step-num {\n  color: var(--gold-bright);\n  background: rgb(var(--gold-rgb) / .18);\n  box-shadow: inset 0 0 0 1px rgb(var(--gold-rgb) / .38);\n}\n.replay-log-item-head .phase-icon {\n  width: 13px;\n  height: 13px;\n  flex: none;\n}\n.replay-log-stage-title {\n  color: var(--accent-text);\n  font-weight: 600;\n  min-width: 0;\n  overflow-wrap: anywhere;\n}\n.replay-log-stage-title .log-stage-suffix {\n  color: var(--accent-label);\n  font-weight: 600;\n}\n\n/* 角色名称三色区分：自己（星辉冰青）/ 友方（晴空钴蓝）/ 敌方（绯红珊瑚） */\n.log-unit-name {\n  font-weight: 600;\n  color: var(--text-key);\n}\n.log-unit-name[data-role=\"self\"] {\n  color: #7aefff;\n  text-shadow: 0 0 8px rgba(86, 226, 248, .22);\n}\n.log-unit-name[data-role=\"ally\"] {\n  color: #9bc4f7;\n}\n.log-unit-name[data-role=\"enemy\"] {\n  color: #f4b0b7;\n}\n\n/* 与正文正则美化（DLC1.7.9）及行动选择器（SkillTags / ResourceTag）同款的战况记录行内胶囊体系 */\n.replay-log-item-body {\n  color: var(--text-soft);\n  font-size: 12px;\n  line-height: 1.72;\n  overflow-wrap: anywhere;\n}\n.replay-log-item.is-active .replay-log-item-body {\n  color: var(--text);\n}\n.log-sep-dot {\n  color: rgb(var(--accent-rgb) / .52);\n  margin: 0 1px;\n  font-weight: 700;\n}\n.log-raw-punct {\n  font-size: 0;\n  line-height: 0;\n}\n.log-raw-punct.is-space-after::after {\n  content: \" \";\n  font-size: 11px;\n}\n.log-chip,\n.log-status-chip {\n  --tone: rgb(var(--neutral-rgb));\n  --tone-text: var(--neutral-text);\n  --tone-bg: rgb(var(--neutral-rgb) / .1);\n  --tone-line: rgb(var(--neutral-rgb) / .28);\n  display: inline-flex;\n  align-items: center;\n  gap: 3px;\n  margin: 1px 2px;\n  padding: 0 6px;\n  border: 1px solid var(--tone-line);\n  border-radius: 4.5px;\n  background: var(--tone-bg);\n  color: var(--tone-text);\n  font-size: 11px;\n  font-weight: 600;\n  line-height: 1.56;\n  vertical-align: baseline;\n  overflow-wrap: anywhere;\n}\n.log-chip.tone-violet {\n  --tone: #b8a0ea;\n  --tone-text: #e6dbfb;\n  --tone-bg: rgba(150, 118, 214, .15);\n  --tone-line: rgba(170, 140, 230, .4);\n}\n.log-chip.tone-slate {\n  --tone: #9eabbd;\n  --tone-text: #dfe5ee;\n  --tone-bg: rgba(140, 156, 180, .12);\n  --tone-line: rgba(140, 156, 180, .34);\n}\n.log-chip.tone-blue {\n  --tone: #86b8e6;\n  --tone-text: #d6e8f9;\n  --tone-bg: rgba(84, 136, 196, .15);\n  --tone-line: rgba(110, 160, 214, .4);\n}\n.log-chip.tone-amber {\n  --tone: #e5a866;\n  --tone-text: #f7dcbc;\n  --tone-bg: rgba(212, 140, 72, .14);\n  --tone-line: rgba(222, 156, 92, .42);\n}\n.log-status-chip {\n  --tone: #b8a0ea;\n  --tone-text: #e6dbfb;\n  --tone-bg: rgba(150, 118, 214, .14);\n  --tone-line: rgba(170, 140, 230, .4);\n}\n.log-status-chip.is-add {\n  --tone: #72c8bc;\n  --tone-text: #d4f5ee;\n  --tone-bg: rgba(44, 138, 122, .2);\n  --tone-line: rgba(102, 206, 188, .44);\n}\n.log-status-chip.is-rem {\n  --tone: #e78886;\n  --tone-text: #f9d6d5;\n  --tone-bg: rgba(160, 62, 74, .18);\n  --tone-line: rgba(224, 118, 130, .4);\n  text-decoration: line-through;\n}\n.log-chip-icon {\n  display: inline-flex;\n  align-items: center;\n  justify-content: center;\n  width: 11px;\n  height: 11px;\n  flex: none;\n  color: var(--tone);\n}\n.log-chip-icon svg {\n  display: block;\n  width: 100%;\n  height: 100%;\n}\n\n/* HP / MP / SP 资源实心渐变色块（与正则 .tag-resource 及行动选择器 .resource-tag 同款） */\n.log-res-chip {\n  display: inline-flex;\n  align-items: center;\n  gap: 3.5px;\n  margin: 1px 2px;\n  padding: 0 6px;\n  border-radius: 4px;\n  border: 1px solid rgba(255, 255, 255, .1);\n  color: #fff;\n  font-size: 11px;\n  font-weight: 600;\n  line-height: 1.56;\n  font-variant-numeric: tabular-nums;\n  text-shadow: 0 1px 0 rgba(0, 0, 0, .28);\n  vertical-align: baseline;\n  white-space: nowrap;\n}\n.log-res-chip.is-hp {\n  background: linear-gradient(135deg, #b03a35, #852a27);\n}\n.log-res-chip.is-mp {\n  background: linear-gradient(135deg, #2f66a3, #234c7e);\n}\n.log-res-chip.is-sp {\n  background: linear-gradient(135deg, #358657, #25633f);\n}\n.log-res-chip.is-gain {\n  box-shadow: inset 0 0 0 1px rgba(134, 239, 172, .55);\n}\n.log-res-chip.is-zero {\n  background: #2b3039;\n  color: #cbd5e1;\n  border-color: rgba(148, 163, 184, .32);\n  text-shadow: none;\n}\n.log-res-icon {\n  display: inline-flex;\n  align-items: center;\n  justify-content: center;\n  width: 10.5px;\n  height: 10.5px;\n  flex: none;\n  opacity: .94;\n}\n.log-res-icon svg {\n  display: block;\n  width: 100%;\n  height: 100%;\n}\n\n/* 检定与命中结果着色（与正则 .tx-gold / .tx-good / .tx-amber / .tx-bad 同款） */\n.log-outcome {\n  display: inline-flex;\n  align-items: center;\n  gap: 2px;\n  margin-left: 1px;\n  font-size: 11.2px;\n  font-weight: 700;\n  vertical-align: baseline;\n}\n.log-outcome .log-chip-icon {\n  width: 10.5px;\n  height: 10.5px;\n  color: currentColor;\n}\n.log-outcome.tone-gold {\n  color: var(--gold-bright);\n  text-shadow: 0 0 8px rgb(var(--gold-rgb) / .38);\n}\n.log-outcome.tone-good {\n  color: #8dd5a6;\n}\n.log-outcome.tone-amber {\n  color: #ecc58a;\n}\n.log-outcome.tone-bad {\n  color: #f09494;\n}\n\n/* 五维属性词、距离层次词与坐标区间（与正则 .stat / DistanceTiers 同款） */\n.log-stat-inline {\n  --stat-c: var(--gold);\n  display: inline-flex;\n  align-items: center;\n  gap: 2.5px;\n  margin: 0 1px;\n  padding: 0 4.5px;\n  border: 1px solid color-mix(in srgb, var(--stat-c) 42%, transparent);\n  border-radius: 4px;\n  background: color-mix(in srgb, var(--stat-c) 11%, transparent);\n  color: var(--stat-c);\n  font-size: 10.8px;\n  font-weight: 600;\n  line-height: 1.5;\n  font-variant-numeric: tabular-nums;\n}\n.log-stat-inline.is-str { --stat-c: #ee948e; }\n.log-stat-inline.is-agi { --stat-c: #83d3a0; }\n.log-stat-inline.is-con { --stat-c: #eeb06a; }\n.log-stat-inline.is-int { --stat-c: #7dbaec; }\n.log-stat-inline.is-spi { --stat-c: #bda3f0; }\n.log-stat-icon {\n  display: inline-flex;\n  width: 10px;\n  height: 10px;\n  flex: none;\n}\n.log-stat-icon svg {\n  display: block;\n  width: 100%;\n  height: 100%;\n}\n.log-tier-inline {\n  font-weight: 600;\n  color: var(--tier-c, var(--accent-label));\n}\n.log-tier-inline[data-tier=\"贴身\"] { --tier-c: #ef8f8a; }\n.log-tier-inline[data-tier=\"近程\"] { --tier-c: #e9a866; }\n.log-tier-inline[data-tier=\"中程\"] { --tier-c: #d9c66e; }\n.log-tier-inline[data-tier=\"远程\"] { --tier-c: #86b8e6; }\n.log-tier-inline[data-tier=\"超距\"] { --tier-c: #bda3f0; }\n.log-coord-chip {\n  padding: 0 5px;\n  border-radius: 4px;\n  border: 1px solid rgb(var(--gold-rgb) / .34);\n  background: rgb(var(--accent-rgb) / .1);\n  color: var(--gold-bright);\n  font-size: 10.8px;\n  font-weight: 600;\n  font-variant-numeric: tabular-nums;\n}\n\n.replay-log-merged-tag {\n  margin-left: auto;\n  padding: 0 5px;\n  border-radius: 4px;\n  border: 1px solid var(--line);\n  background: rgba(255, 255, 255, .035);\n  color: var(--text-muted);\n  font-size: 9.8px;\n  white-space: nowrap;\n}\n.replay-log-live-tag {\n  padding: 0 5px;\n  border-radius: 4px;\n  border: 1px solid rgba(104, 211, 145, .48);\n  background: rgba(34, 108, 72, .28);\n  color: #c6f6d5;\n  font-size: 9.8px;\n  font-weight: 600;\n  white-space: nowrap;\n}\n.replay-log-empty {\n  margin: auto 0;\n  padding: 14px 10px;\n  text-align: center;\n  color: var(--text-muted);\n  font-size: 12px;\n  line-height: 1.6;\n}\n\n/* 战况记录收拢为 1 行底栏态（窄高自适应或用户手动收拢，上方同步正文顶边零跳动） */\n.replay-log-compact-bar {\n  --log-bar-line: rgb(var(--gold-rgb) / .65);\n  appearance: none;\n  display: flex;\n  align-items: center;\n  gap: 6px;\n  width: 100%;\n  height: 34px;\n  padding: 0 10px;\n  border: 0;\n  border-left: 3.5px solid var(--log-bar-line);\n  background: linear-gradient(90deg, rgb(var(--gold-rgb) / .11), rgb(var(--accent-rgb) / .03));\n  color: var(--accent-text);\n  font: inherit;\n  font-size: 12px;\n  text-align: left;\n  cursor: pointer;\n  transition: background-color .14s ease, border-color .14s ease;\n}\n.replay-log-compact-bar[data-actor-role=\"self\"] { --log-bar-line: #7df2ff; }\n.replay-log-compact-bar[data-actor-role=\"ally\"] { --log-bar-line: #82b7ff; }\n.replay-log-compact-bar[data-actor-role=\"enemy\"] { --log-bar-line: #f6828c; }\n.replay-log-compact-bar:hover {\n  background: linear-gradient(90deg, rgb(var(--gold-rgb) / .2), rgb(var(--accent-rgb) / .06));\n}\n.replay-log-compact-dot {\n  width: 6.5px;\n  height: 6.5px;\n  border-radius: 999px;\n  background: var(--gold);\n  box-shadow: 0 0 7px rgb(var(--gold-rgb) / .65);\n  flex: none;\n}\n.replay-log-compact-step {\n  color: var(--gold-soft);\n  font-size: 11px;\n  font-weight: 600;\n  font-variant-numeric: tabular-nums;\n  white-space: nowrap;\n  flex: none;\n}\n.replay-log-compact-icon {\n  display: inline-flex;\n  align-items: center;\n  flex: none;\n}\n.replay-log-compact-icon .phase-icon {\n  width: 13px;\n  height: 13px;\n}\n.replay-log-compact-text {\n  flex: 1 1 auto;\n  min-width: 0;\n  overflow: hidden;\n  text-overflow: ellipsis;\n  white-space: nowrap;\n  color: var(--text);\n}\n.replay-log-compact-expand {\n  flex: none;\n  padding: 1px 6px;\n  border-radius: 4px;\n  border: 1px solid rgb(var(--gold-rgb) / .38);\n  background: rgb(var(--gold-rgb) / .12);\n  color: var(--gold-bright);\n  font-size: 10.5px;\n  white-space: nowrap;\n}\n\n.replay-prose-head {\n  display: flex;\n  align-items: center;\n  justify-content: space-between;\n  flex-wrap: wrap;\n  gap: 6px 8px;\n  padding: 8px 11px;\n  border-bottom: 1px solid var(--line);\n  background: rgba(0, 0, 0, .2);\n  flex: none;\n}\n.replay-prose-head-left {\n  display: inline-flex;\n  align-items: center;\n  flex-wrap: wrap;\n  gap: 6px;\n  min-width: 0;\n}\n.replay-prose-head-title {\n  display: inline-flex;\n  align-items: center;\n  gap: 5px;\n  color: var(--gold);\n  font: 600 13.5px/1.35 var(--font-display);\n  letter-spacing: .05em;\n  white-space: nowrap;\n}\n.replay-prose-head-title svg {\n  width: 14px;\n  height: 14px;\n  flex: none;\n}\n.replay-prose-state-tag {\n  display: inline-flex;\n  align-items: center;\n  gap: 4px;\n  padding: 1px 7px;\n  border-radius: 999px;\n  border: 1px solid var(--line-mid);\n  background: rgba(255, 255, 255, .04);\n  color: var(--text-muted);\n  font-size: 11px;\n  white-space: nowrap;\n}\n.replay-prose-state-tag.is-waiting {\n  color: #bee3f8;\n  border-color: rgba(99, 179, 237, .5);\n  background: rgba(34, 84, 140, .28);\n}\n.replay-prose-state-tag.is-streaming {\n  color: #c6f6d5;\n  border-color: rgba(104, 211, 145, .48);\n  background: rgba(34, 108, 72, .28);\n}\n.replay-prose-state-tag.is-thinking {\n  color: #e9d8fd;\n  border-color: rgba(183, 148, 244, .48);\n  background: rgba(85, 60, 154, .28);\n}\n.replay-prose-state-tag.is-finished {\n  color: #b2f5ea;\n  border-color: rgba(79, 209, 197, .45);\n  background: rgba(29, 92, 92, .26);\n}\n.replay-prose-head-right {\n  display: inline-flex;\n  align-items: center;\n  flex-wrap: wrap;\n  gap: 6px;\n  margin-left: auto;\n}\n.replay-cot-toggle-btn {\n  appearance: none;\n  display: inline-flex;\n  align-items: center;\n  gap: 4px;\n  height: 23px;\n  padding: 0 8px;\n  border: 1px solid rgba(185, 149, 89, .38);\n  border-radius: 6px;\n  background: linear-gradient(160deg, rgba(24, 19, 13, .88), rgba(11, 14, 21, .92));\n  color: #ceb078;\n  font: 600 11px/1 \"Palatino Linotype\", \"Book Antiqua\", \"Kaiti SC\", \"STKaiti\", \"KaiTi\", var(--font-body);\n  letter-spacing: .04em;\n  cursor: pointer;\n  white-space: nowrap;\n  transition: color .16s ease, border-color .16s ease, background-color .16s ease, box-shadow .16s ease;\n}\n.replay-cot-toggle-btn[hidden] {\n  display: none !important;\n}\n.replay-cot-toggle-btn svg {\n  width: 13px;\n  height: 13px;\n  flex: none;\n}\n.replay-cot-toggle-btn:hover {\n  color: #e6d1a4;\n  border-color: rgba(211, 187, 138, .66);\n  background: linear-gradient(160deg, rgba(42, 33, 20, .92), rgba(16, 20, 29, .95));\n}\n.replay-cot-toggle-btn[aria-pressed=\"true\"] {\n  color: #eedbb2;\n  border-color: rgba(215, 183, 121, .72);\n  background: linear-gradient(160deg, rgba(58, 44, 24, .88), rgba(22, 24, 34, .92));\n  box-shadow: 0 0 9px rgba(185, 149, 89, .24);\n}\n.replay-cot-toggle-btn.is-thinking {\n  border-color: rgba(211, 187, 138, .68);\n  color: #ead5a8;\n  box-shadow: 0 0 10px rgba(185, 149, 89, .26);\n}\n.replay-prose-scope-seg .replay-seg-btn {\n  height: 21px;\n  padding: 0 7px;\n  font-size: 11px;\n}\n\n.replay-prose-body {\n  position: relative;\n  flex: 1 1 auto;\n  min-height: 0;\n  padding: 9px 11px 11px;\n  overflow-y: auto;\n  overflow-x: hidden;\n  -webkit-overflow-scrolling: touch;\n  overscroll-behavior-y: auto;\n  scrollbar-width: thin;\n  scrollbar-color: var(--scrollbar) transparent;\n  display: flex;\n  flex-direction: column;\n  gap: 7px;\n}\n.replay-prose-seg {\n  padding: 8px 10px 8px 11px;\n  border: 1px solid transparent;\n  border-left: 2.5px solid rgb(var(--accent-rgb) / .24);\n  border-radius: 6px;\n  background: rgba(255, 255, 255, .016);\n  transition: opacity .16s ease, background-color .16s ease, border-color .16s ease;\n  cursor: pointer;\n}\n.replay-prose-seg:hover {\n  border-color: rgb(var(--accent-rgb) / .28);\n  background: rgba(255, 255, 255, .03);\n}\n.replay-prose-seg.is-active {\n  opacity: 1;\n  border-color: rgb(var(--gold-rgb) / .3);\n  border-left-color: var(--gold-bright);\n  background: linear-gradient(90deg, rgb(var(--gold-rgb) / .12), rgb(var(--gold-rgb) / .03));\n  box-shadow: 0 2px 10px rgba(0, 0, 0, .2);\n}\n.replay-prose-seg.is-past {\n  opacity: .76;\n}\n.replay-prose-seg.is-future {\n  opacity: .44;\n}\n.replay-prose-seg.is-future:hover {\n  opacity: .84;\n}\n.replay-prose-seg-meta {\n  display: flex;\n  flex-wrap: wrap;\n  align-items: center;\n  justify-content: space-between;\n  gap: 6px;\n  margin-bottom: 4px;\n  font-size: 11px;\n  color: var(--text-muted);\n}\n.replay-prose-seg.is-active .replay-prose-seg-meta {\n  color: var(--gold-soft);\n  font-weight: 600;\n}\n.replay-prose-role-tag {\n  padding: 0 5px;\n  border-radius: 4px;\n  border: 1px solid rgb(var(--gold-rgb) / .34);\n  background: rgb(var(--gold-rgb) / .1);\n  color: var(--accent-text);\n  font-size: 10px;\n  font-weight: 500;\n}\n.replay-prose-mode {\n  flex: none;\n  margin-left: auto;\n  border: 1px solid rgb(var(--gold-rgb) / .32);\n  border-radius: 5px;\n  padding: 2px 7px;\n  font: inherit;\n  font-weight: 500;\n  color: var(--gold-soft);\n  background: rgb(var(--gold-rgb) / .07);\n  cursor: pointer;\n}\n.replay-prose-mode:hover, .replay-prose-mode:focus-visible {\n  border-color: var(--gold-bright);\n  background: rgb(var(--gold-rgb) / .18);\n}\n.replay-prose-frame {\n  display: block;\n  width: 100%;\n  height: 48px;\n  border: 0;\n  background: transparent;\n  color-scheme: inherit;\n}\n.replay-prose-pages.is-loading {\n  height: 0;\n  overflow: hidden;\n  opacity: 0;\n  pointer-events: none;\n}\n.replay-prose-pages > * + * { margin-top: 6px; }\n.replay-prose-rich[hidden] { display: none; }\n.replay-prose-rich {\n  color: var(--text);\n  font-size: 13.4px;\n  line-height: 1.78;\n  letter-spacing: .02em;\n  overflow-wrap: anywhere;\n}\n.replay-prose-rich p {\n  margin: 0;\n}\n.replay-prose-rich p + p {\n  margin-top: 6px;\n}\n.replay-prose-p-sep {\n  display: block;\n  height: 7px;\n}\n.replay-prose-rich strong,\n.replay-prose-rich b {\n  color: var(--accent-text);\n  font-weight: 600;\n}\n.replay-prose-rich em,\n.replay-prose-rich i {\n  color: var(--text-soft);\n}\n.replay-prose-rich ruby {\n  ruby-align: center;\n}\n.replay-prose-rich rt {\n  font-size: .52em;\n  line-height: 1.2;\n  letter-spacing: .04em;\n  opacity: .94;\n}\n.replay-skill-visual {\n  margin: 8px 0;\n  padding: 6px 8px;\n  text-align: center;\n  line-height: 1.38;\n  overflow-wrap: anywhere;\n}\n.replay-prose-rich blockquote {\n  margin: 6px 0;\n  padding: 5px 10px;\n  border-left: 2.5px solid rgb(var(--gold-rgb) / .45);\n  border-radius: 0 5px 5px 0;\n  background: rgba(255, 255, 255, .025);\n  color: var(--text-soft);\n}\n.replay-prose-rich hr {\n  margin: 8px 0;\n  border: 0;\n  height: 1px;\n  background: linear-gradient(90deg, transparent, var(--line-strong), transparent);\n}\n.replay-prose-rich code {\n  padding: 1px 5px;\n  border-radius: 4px;\n  background: rgba(0, 0, 0, .35);\n  font-size: .9em;\n}\n.replay-prose-rich img {\n  max-width: 100%;\n  height: auto;\n  border-radius: 6px;\n}\n.replay-prose-fold {\n  margin-top: 8px;\n  padding: 5px 9px;\n  border: 1px solid var(--line-mid);\n  border-radius: 6px;\n  background: rgba(0, 0, 0, .2);\n  font-size: 12px;\n  color: var(--text-soft);\n}\n.replay-prose-fold > summary {\n  cursor: pointer;\n  color: var(--accent-label);\n  font-weight: 600;\n  user-select: none;\n}\n.replay-prose-fold-body {\n  margin-top: 5px;\n  padding-top: 5px;\n  border-top: 1px solid var(--line);\n  line-height: 1.65;\n}\n.replay-prose-quote {\n  color: var(--accent-text);\n}\n.replay-prose-waiting-banner {\n  display: flex;\n  align-items: center;\n  gap: 6px;\n  padding: 7px 10px;\n  border-radius: 6px;\n  border: 1px dashed rgba(99, 179, 237, .46);\n  background: rgba(34, 84, 140, .18);\n  color: #bee3f8;\n  font-size: 12px;\n}\n.replay-prose-empty {\n  margin: auto 0;\n  padding: 16px 12px;\n  text-align: center;\n  color: var(--text-muted);\n  font-size: 12.5px;\n  line-height: 1.65;\n}\n.replay-prose-thinking-banner {\n  display: flex;\n  align-items: center;\n  gap: 6px;\n  padding: 6px 10px;\n  border-radius: 6px;\n  border: 1px dashed rgba(183, 148, 244, .42);\n  background: rgba(85, 60, 154, .16);\n  color: #e9d8fd;\n  font-size: 12px;\n}\n.replay-stream-caret {\n  display: inline-block;\n  width: 6px;\n  height: clamp(12px, .98em, 16px);\n  margin-left: 3px;\n  vertical-align: -2px;\n  direction: ltr;\n  unicode-bidi: isolate;\n  border-radius: 1px;\n  background: var(--gold-bright);\n  box-shadow: 0 0 6px rgb(var(--gold-rgb) / .7);\n  animation: replay-caret-blink .85s steps(2, start) infinite;\n}\n@keyframes replay-caret-blink {\n  0%, 49% { opacity: 1; }\n  50%, 100% { opacity: 0; }\n}\n\n/* ---------- 【命定之诗】同款黑曜金典思维链折叠卡 & 阶段局部推演抽屉 ---------- */\n.replay-cot-details {\n  --qqz-night-0: #070a0f;\n  --qqz-night-1: #0b0f16;\n  --qqz-gold: #b99559;\n  --qqz-gold-bright: #d3bb8a;\n  --qqz-text-main: #ded7c8;\n  --qqz-text-soft: #b9b1a2;\n  --qqz-text-muted: #8f8b84;\n  --qqz-display-font: \"Palatino Linotype\", \"Book Antiqua\", Palatino, \"Kaiti SC\", \"STKaiti\", \"KaiTi\", serif;\n  --qqz-reading-font: \"Noto Serif SC\", \"Source Han Serif SC\", \"Songti SC\", \"STSong\", \"SimSun\", serif;\n  position: relative;\n  isolation: isolate;\n  box-sizing: border-box;\n  width: 100%;\n  min-width: 0;\n  flex: none;\n  margin: 0 0 3px;\n  overflow: hidden;\n  color: var(--qqz-text-main);\n  background-color: var(--qqz-night-0);\n  background-image:\n    radial-gradient(120% 150% at 0% 0%, rgba(117, 92, 51, .14) 0%, transparent 48%),\n    linear-gradient(148deg, var(--qqz-night-1) 0%, var(--qqz-night-0) 58%, #090c12 100%);\n  border: 1px solid rgba(157, 126, 74, .34);\n  border-radius: 9px;\n  box-shadow: 0 6px 18px rgba(0, 0, 0, .3), inset 0 1px 0 rgba(255, 244, 218, .04);\n  transition: border-color .2s ease, box-shadow .2s ease;\n}\n.replay-cot-details::before,\n.replay-cot-details::after {\n  content: \"\";\n  position: absolute;\n  pointer-events: none;\n  z-index: 0;\n}\n.replay-cot-details::before {\n  top: 0;\n  left: 16px;\n  width: min(36%, 170px);\n  height: 1px;\n  background: linear-gradient(90deg, transparent, rgba(215, 183, 121, .62), transparent);\n}\n.replay-cot-details::after {\n  right: 12px;\n  bottom: 8px;\n  width: 44px;\n  height: 44px;\n  opacity: .058;\n  background: url(\"data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 64 64' fill='none' stroke='%23c5a46a' stroke-width='1.15' stroke-linecap='round' stroke-linejoin='round'><circle cx='32' cy='32' r='22'/><path d='M32 5v10M32 49v10M5 32h10M49 32h10'/><path d='m32 17 5 10 10 5-10 5-5 10-5-10-10-5 10-5 5-10Z'/><circle cx='32' cy='32' r='3'/></svg>\") no-repeat center / contain;\n}\n.replay-cot-details[data-state=\"thinking\"] {\n  border-color: rgba(196, 158, 90, .5);\n  box-shadow: 0 6px 20px rgba(0, 0, 0, .34), 0 0 12px rgba(185, 149, 89, .14), inset 0 1px 0 rgba(255, 244, 218, .05);\n}\n\n.replay-cot-summary {\n  position: relative;\n  z-index: 2;\n  display: grid;\n  grid-template-columns: minmax(0, 1fr) auto 26px;\n  align-items: center;\n  column-gap: 7px;\n  box-sizing: border-box;\n  width: 100%;\n  min-height: 42px;\n  margin: 0;\n  padding: 8px 11px 8px 12px;\n  cursor: pointer;\n  list-style: none;\n  user-select: none;\n  -webkit-user-select: none;\n  background-color: rgba(255, 255, 255, .012);\n  background-image: linear-gradient(90deg, rgba(185, 149, 89, .045), transparent 52%);\n  transition: background-color .18s ease, box-shadow .18s ease;\n}\n.replay-cot-summary::-webkit-details-marker,\n.replay-cot-summary::marker {\n  display: none;\n  content: \"\";\n}\n.replay-cot-summary:hover {\n  background-color: rgba(185, 149, 89, .05);\n}\n.replay-cot-summary:focus-visible {\n  outline: 2px solid rgba(211, 187, 138, .72);\n  outline-offset: -2px;\n}\n.replay-cot-details[open] > .replay-cot-summary {\n  background-color: rgba(185, 149, 89, .032);\n  box-shadow: inset 0 -1px 0 rgba(185, 149, 89, .24);\n}\n\n.replay-cot-title-wrap {\n  grid-column: 1;\n  grid-row: 1;\n  display: inline-flex;\n  align-items: baseline;\n  gap: 7px;\n  min-width: 0;\n  overflow: hidden;\n}\n.replay-cot-quill {\n  display: inline-flex;\n  align-self: center;\n  width: 17px;\n  height: 17px;\n  flex: none;\n  color: var(--qqz-gold);\n}\n.replay-cot-quill svg {\n  width: 100%;\n  height: 100%;\n}\n.replay-cot-details[data-state=\"thinking\"] .replay-cot-quill {\n  color: var(--qqz-gold-bright);\n  filter: drop-shadow(0 0 6px rgba(211, 187, 138, .35));\n}\n.replay-cot-title {\n  color: var(--qqz-gold);\n  font-family: var(--qqz-display-font);\n  font-size: 13.8px;\n  font-weight: 600;\n  letter-spacing: .12em;\n  white-space: nowrap;\n  text-shadow: 0 1px 10px rgba(185, 149, 89, .1);\n}\n.replay-cot-details[data-state=\"thinking\"] .replay-cot-title {\n  color: var(--qqz-gold-bright);\n}\n.replay-cot-subtitle {\n  color: rgba(185, 177, 162, .68);\n  font-family: var(--qqz-reading-font);\n  font-size: 11px;\n  letter-spacing: .04em;\n  white-space: nowrap;\n  overflow: hidden;\n  text-overflow: ellipsis;\n}\n.replay-cot-status-pill {\n  grid-column: 2;\n  grid-row: 1;\n  display: inline-flex;\n  align-items: center;\n  padding: 2px 7px;\n  border-radius: 999px;\n  border: 1px solid rgba(185, 149, 89, .22);\n  background: rgba(185, 149, 89, .06);\n  color: rgba(211, 187, 138, .82);\n  font-size: 10.5px;\n  line-height: 1.35;\n  white-space: nowrap;\n  font-variant-numeric: tabular-nums;\n}\n.replay-cot-details[data-state=\"thinking\"] .replay-cot-status-pill {\n  border-color: rgba(211, 187, 138, .44);\n  background: rgba(185, 149, 89, .13);\n  color: #efe0bc;\n}\n.replay-cot-arrow {\n  grid-column: 3;\n  grid-row: 1;\n  display: grid;\n  place-items: center;\n  width: 24px;\n  height: 24px;\n  border-radius: 5px;\n  color: rgba(205, 181, 135, .72);\n  transform: rotate(0deg);\n  transition: transform .2s ease, color .18s ease, background-color .18s ease;\n}\n.replay-cot-arrow svg {\n  width: 14px;\n  height: 14px;\n}\n.replay-cot-details[open] .replay-cot-arrow {\n  color: var(--qqz-gold-bright);\n  background: rgba(185, 149, 89, .09);\n  transform: rotate(180deg);\n}\n\n/* 复刻【命定之诗】<tp> 时间 / 地点 / 天象 信息条 */\n.replay-cot-tp-meta {\n  grid-column: 1 / -1;\n  grid-row: 2;\n  display: flex;\n  flex-direction: column;\n  gap: 2px;\n  margin-top: 6px;\n  padding: 5px 9px 5px 11px;\n  background: rgba(255, 255, 255, .014);\n  border: 1px solid rgba(185, 149, 89, .1);\n  border-left: 2px solid rgba(185, 149, 89, .42);\n  border-radius: 0 6px 6px 0;\n}\n.replay-cot-tp-line {\n  display: grid;\n  grid-template-columns: 4.5em minmax(0, 1fr);\n  align-items: start;\n  column-gap: 8px;\n  font-family: var(--qqz-reading-font);\n  font-size: 11px;\n  line-height: 1.45;\n}\n.replay-cot-tp-label {\n  display: inline-flex;\n  align-items: center;\n  gap: 4px;\n  color: rgba(170, 166, 158, .76);\n  font-size: 10.5px;\n  letter-spacing: .08em;\n  white-space: nowrap;\n}\n.replay-cot-tp-label svg {\n  width: 11.5px;\n  height: 11.5px;\n  flex: none;\n  color: rgba(185, 165, 132, .8);\n}\n.replay-cot-tp-line--location .replay-cot-tp-label svg {\n  color: rgba(157, 174, 190, .82);\n}\n.replay-cot-tp-value {\n  color: rgba(218, 209, 190, .84);\n  overflow-wrap: anywhere;\n}\n.replay-cot-tp-line--location .replay-cot-tp-value {\n  color: rgba(196, 204, 214, .84);\n}\n.replay-cot-tp-line--weather .replay-cot-tp-value {\n  color: rgba(202, 196, 184, .78);\n}\n\n.replay-cot-body {\n  position: relative;\n  z-index: 1;\n  box-sizing: border-box;\n  max-height: min(36vh, 300px);\n  padding: 11px 14px 13px;\n  overflow-y: auto;\n  overflow-x: hidden;\n  overscroll-behavior: contain;\n  background-color: rgba(5, 8, 13, .42);\n  background-image: linear-gradient(180deg, rgba(255, 255, 255, .01), transparent 40%);\n  color: var(--qqz-text-main);\n  font-family: var(--qqz-reading-font);\n  font-size: 12.4px;\n  line-height: 1.76;\n  letter-spacing: .02em;\n  scrollbar-width: thin;\n  scrollbar-color: rgba(185, 149, 89, .45) rgba(255, 255, 255, .02);\n}\n.replay-cot-details[open]:not([data-state=\"thinking\"]) .replay-cot-body {\n  animation: replay-cot-reveal .2s cubic-bezier(.2, .8, .2, 1) both;\n}\n@keyframes replay-cot-reveal {\n  from { opacity: 0; transform: translateY(-4px); }\n  to { opacity: 1; transform: translateY(0); }\n}\n\n.replay-cot-gap {\n  height: 6px;\n}\n.replay-cot-audit-line {\n  padding: 2px 7px;\n  margin-bottom: 3px;\n  border-left: 2px solid rgba(185, 149, 89, .38);\n  background: rgba(185, 149, 89, .045);\n  color: #cbbd9f;\n  font-size: 11.6px;\n  line-height: 1.6;\n  overflow-wrap: anywhere;\n}\n.replay-cot-step-head {\n  margin: 7px 0 3px;\n  color: var(--qqz-gold-bright);\n  font-family: var(--qqz-display-font);\n  font-size: 13px;\n  font-weight: 600;\n  letter-spacing: .04em;\n  line-height: 1.5;\n  overflow-wrap: anywhere;\n}\n.replay-cot-body > .replay-cot-step-head:first-child {\n  margin-top: 0;\n}\n.replay-cot-bullet {\n  position: relative;\n  padding-left: calc(13px + var(--cot-indent, 0) * 12px);\n  margin: 2px 0;\n  color: var(--qqz-text-main);\n  overflow-wrap: anywhere;\n}\n.replay-cot-bullet::before {\n  content: \"\";\n  position: absolute;\n  left: calc(3px + var(--cot-indent, 0) * 12px);\n  top: .68em;\n  width: 4px;\n  height: 4px;\n  border-radius: 999px;\n  background: rgba(185, 149, 89, .76);\n}\n.replay-cot-key {\n  color: #ebe1cc;\n  font-weight: 600;\n  margin-right: 3px;\n}\n.replay-cot-line {\n  margin: 2px 0;\n  overflow-wrap: anywhere;\n}\n.replay-cot-code {\n  padding: 1px 5px;\n  border-radius: 4px;\n  border: 1px solid rgba(185, 149, 89, .18);\n  background: rgba(185, 149, 89, .08);\n  color: #dec9a0;\n  font-family: \"Noto Sans Mono\", Consolas, monospace;\n  font-size: .91em;\n}\n.replay-cot-tag-ref {\n  display: inline-block;\n  padding: 0 4px;\n  margin: 0 1px;\n  border-radius: 3px;\n  border: 1px solid rgba(185, 149, 89, .22);\n  background: rgba(185, 149, 89, .065);\n  color: #d7bf93;\n  font-family: \"Noto Sans Mono\", Consolas, monospace;\n  font-size: .89em;\n  line-height: 1.4;\n}\n\n/* 阶段内嵌 <actionThink> 局部推演折叠条 */\n.replay-local-cot {\n  margin: 3px 0 6px;\n  border: 1px solid rgba(185, 149, 89, .24);\n  border-left: 2px solid rgba(185, 149, 89, .54);\n  border-radius: 6px;\n  background: rgba(9, 12, 18, .66);\n  overflow: hidden;\n}\n.replay-local-cot-summary {\n  display: inline-flex;\n  align-items: center;\n  gap: 5px;\n  width: 100%;\n  box-sizing: border-box;\n  padding: 4px 8px;\n  cursor: pointer;\n  list-style: none;\n  user-select: none;\n  color: #cbb07c;\n  font-size: 11px;\n  line-height: 1.4;\n}\n.replay-local-cot-summary::-webkit-details-marker,\n.replay-local-cot-summary::marker {\n  display: none;\n  content: \"\";\n}\n.replay-local-cot-summary:hover {\n  background: rgba(185, 149, 89, .06);\n  color: #e4cfa3;\n}\n.replay-local-cot-icon {\n  display: inline-flex;\n  width: 12px;\n  height: 12px;\n  flex: none;\n}\n.replay-local-cot-icon svg {\n  width: 100%;\n  height: 100%;\n}\n.replay-local-cot-body {\n  max-height: 180px;\n  padding: 6px 10px 8px;\n  overflow-y: auto;\n  border-top: 1px solid rgba(185, 149, 89, .16);\n  color: #d6cfc0;\n  font-family: \"Noto Serif SC\", \"Source Han Serif SC\", \"Songti SC\", \"STSong\", serif;\n  font-size: 11.8px;\n  line-height: 1.68;\n  scrollbar-width: thin;\n  scrollbar-color: rgba(185, 149, 89, .4) transparent;\n}\n\n@media (max-width: 600px) {\n  .replay-header { padding: 7px 7px 7px 11px; gap: 4px 5px; }\n  .replay-head-btn { height: 24px; padding: 0 6px; font-size: 11px; }\n  .replay-units-wrap { grid-template-columns: 1fr; }\n  .battle-axis .axis-toolbar { grid-template-columns: 1fr; }\n  .replay-units-resize-grip { height: 22px; margin: -6px 0 -4px; z-index: 2; }\n  .replay-units-resize-grip::after { width: 54px; height: 3.5px; background: rgb(var(--accent-rgb) / .42); }\n  .replay-stage-split.is-right-open.is-stacked .replay-split-divider:not(.is-axis-collapsed),\n  .replay-stage-split.is-both-right:not(.is-log-collapsed).is-stacked .replay-vsplit-divider { flex: 0 0 22px; height: 22px; z-index: 2; }\n  .replay-stage-split.is-right-open.is-stacked .replay-split-divider::after,\n  .replay-stage-split.is-both-right:not(.is-log-collapsed).is-stacked .replay-vsplit-divider::after { width: 54px; height: 3.5px; background: rgb(var(--accent-rgb) / .42); }\n  .replay-stage-split.is-both-right:not(.is-log-collapsed).is-stacked .replay-prose-pane { flex-basis: var(--stacked-prose-h, 176px); }\n  .replay-stage-split.is-both-right:not(.is-log-collapsed).is-stacked .replay-log-pane:not(.is-bar-mode) { flex-basis: var(--stacked-log-h, 164px); }\n}\n\n/* ---------- 二维交互式地图视窗棋盘（v1.5.5.1，严格 1:1 格宽 + 滚轮/双指缩放 + 自由/长按拖动 + 边缘联动标尺 + 半透明悬浮飘字） ---------- */\n.battle-axis.is-2d-axis .axis-scroll.is-2d-scroll.axis-2d-viewport {\n  position: relative;\n  display: grid;\n  grid-template-columns: 26px minmax(0, 1fr);\n  grid-template-rows: var(--axis-2d-stage-h, 400px) 22px;\n  overflow: hidden;\n  max-height: none;\n  padding: 0;\n  border: 1px solid rgb(var(--accent-rgb) / .22);\n  border-radius: 8px;\n  background: radial-gradient(120% 120% at 50% 0%, rgb(var(--accent-rgb) / .07), transparent 65%), rgba(0, 0, 0, .24);\n  user-select: none;\n  -webkit-user-select: none;\n  overflow: clip;\n  overscroll-behavior: auto;\n}\n.battle-axis .axis-readout-row {\n  display: flex;\n  align-items: center;\n  justify-content: space-between;\n  flex-wrap: wrap;\n  gap: 6px 10px;\n  margin: 6px 0 3px;\n}\n.battle-axis .axis-readout-row .axis-readout {\n  margin: 0;\n  flex: 1 1 220px;\n  min-width: 0;\n}\n.battle-axis .axis-measure-actions {\n  display: inline-flex;\n  align-items: center;\n  gap: 5px;\n  flex: none;\n}\n.battle-axis .axis-measure-btn {\n  appearance: none;\n  display: inline-flex;\n  align-items: center;\n  gap: 3px;\n  height: 22px;\n  padding: 0 7.5px;\n  border: 1px solid rgb(var(--accent-rgb) / .3);\n  border-radius: 5px;\n  background: rgba(16, 18, 26, .6);\n  color: var(--text-soft);\n  font: inherit;\n  font-size: 10.8px;\n  line-height: 1;\n  white-space: nowrap;\n  cursor: pointer;\n  transition: border-color .14s ease, background-color .14s ease, color .14s ease;\n}\n.battle-axis .axis-measure-btn:hover {\n  border-color: rgb(var(--gold-rgb) / .55);\n  color: var(--gold-bright, #f4d99b);\n  background: rgb(var(--gold-rgb) / .13);\n}\n.battle-axis .axis-measure-btn[aria-pressed=\"true\"] {\n  border-color: rgba(216, 198, 246, .78);\n  background: rgba(150, 118, 214, .24);\n  color: #efe6ff;\n}\n.battle-axis.is-2d-axis .axis-scroll.is-2d-scroll.axis-2d-viewport.is-wheel-active {\n  border-color: rgb(var(--gold-rgb) / .48);\n  box-shadow: inset 0 0 0 1px rgb(var(--gold-rgb) / .16);\n}\n.battle-axis.is-2d-axis .axis-scroll.is-2d-scroll.axis-2d-viewport.is-panning {\n  border-color: rgb(var(--gold-rgb) / .62);\n  box-shadow: inset 0 0 0 1px rgb(var(--gold-rgb) / .24);\n}\n.battle-axis.is-2d-axis .axis-2d-stage {\n  grid-column: 2;\n  grid-row: 1;\n  position: relative;\n  overflow: hidden; overflow: clip;\n  width: 100%;\n  height: 100%;\n  cursor: grab;\n  touch-action: none;\n}\n.battle-axis.is-2d-axis .axis-2d-viewport.is-panning .axis-2d-stage,\n.battle-axis.is-2d-axis .axis-2d-viewport.is-panning .axis-2d-stage * {\n  cursor: grabbing !important;\n}\n.battle-axis.is-2d-axis .axis-grid-2d {\n  position: absolute;\n  top: 0;\n  left: 0;\n  display: grid;\n  gap: 2px;\n  width: calc(var(--axis-2d-cols, 8) * var(--axis-2d-base-cell, 44px) + (var(--axis-2d-cols, 8) - 1) * 2px + 6px);\n  max-width: none;\n  min-width: 0;\n  margin: 0;\n  padding: 3px;\n  box-sizing: border-box;\n  transform-origin: 0 0;\n}\n.battle-axis.is-2d-axis .axis-grid-2d img {\n  -webkit-user-drag: none;\n  user-select: none;\n}\n.battle-axis.is-2d-axis .axis-2d-vector {\n  position: absolute;\n  inset: 0;\n  width: 100%;\n  height: 100%;\n  pointer-events: none;\n  z-index: 1;\n  overflow: visible;\n}\n.battle-axis.is-2d-axis .axis-2d-yruler-box {\n  grid-column: 1;\n  grid-row: 1;\n  position: relative;\n  overflow: hidden;\n  background: var(--well-a, rgba(20, 22, 28, .95));\n  border-right: 1px solid rgb(var(--accent-rgb) / .2);\n  z-index: 8;\n}\n.battle-axis.is-2d-axis .axis-2d-yruler-track {\n  position: absolute;\n  top: 0;\n  left: 0;\n  right: 0;\n  display: grid;\n  box-sizing: border-box;\n  will-change: transform;\n}\n.battle-axis.is-2d-axis .axis-2d-xruler-box {\n  grid-column: 2;\n  grid-row: 2;\n  position: relative;\n  overflow: hidden;\n  background: var(--well-a, rgba(20, 22, 28, .95));\n  border-top: 1px solid rgb(var(--accent-rgb) / .2);\n  z-index: 8;\n}\n.battle-axis.is-2d-axis .axis-2d-xruler-track {\n  position: absolute;\n  top: 0;\n  bottom: 0;\n  left: 0;\n  display: grid;\n  box-sizing: border-box;\n  will-change: transform;\n}\n.battle-axis.is-2d-axis .axis-2d-ruler-y,\n.battle-axis.is-2d-axis .axis-2d-ruler-x,\n.battle-axis.is-2d-axis .axis-2d-corner {\n  display: flex;\n  align-items: center;\n  justify-content: center;\n  color: var(--axis-muted);\n  font-size: 10.5px;\n  font-weight: 600;\n  font-variant-numeric: tabular-nums;\n  user-select: none;\n  min-width: 0;\n  min-height: 0;\n  overflow: hidden;\n}\n.battle-axis.is-2d-axis .axis-2d-corner {\n  grid-column: 1;\n  grid-row: 2;\n  z-index: 9;\n  font-size: 9px;\n  background: var(--well-a, rgba(20, 22, 28, .98));\n  border-top: 1px solid rgb(var(--accent-rgb) / .2);\n  border-right: 1px solid rgb(var(--accent-rgb) / .2);\n}\n.battle-axis.is-2d-axis .axis-2d-headbar {\n  display: flex;\n  align-items: center;\n  justify-content: space-between;\n  gap: 8px;\n  padding: 1px 0 5px;\n}\n.battle-axis.is-2d-axis .axis-2d-headbar .axis-scroll-hint {\n  padding: 0;\n}\n.battle-axis.is-2d-axis .axis-2d-map-hud {\n  display: inline-flex;\n  align-items: center;\n  flex: none;\n  margin-left: auto;\n  border: 1px solid rgb(var(--accent-rgb) / .3);\n  border-radius: 6px;\n  background: rgba(16, 18, 26, .65);\n  overflow: hidden;\n}\n.battle-axis.is-2d-axis .axis-2d-map-hud:hover {\n  border-color: rgb(var(--gold-rgb) / .55);\n}\n.battle-axis.is-2d-axis .axis-2d-hud-btn,\n.battle-axis.is-2d-axis .axis-2d-hud-reset {\n  appearance: none;\n  border: 0;\n  background: transparent;\n  color: var(--text);\n  font: inherit;\n  font-size: 11px;\n  font-weight: 600;\n  line-height: 1;\n  height: 22px;\n  padding: 0 7px;\n  cursor: pointer;\n  font-variant-numeric: tabular-nums;\n  transition: background-color .12s ease, color .12s ease;\n}\n.battle-axis.is-2d-axis .axis-2d-hud-reset {\n  min-width: 42px;\n  padding: 0 5px;\n  font-size: 10px;\n  color: var(--axis-gold);\n  border-left: 1px solid rgb(var(--accent-rgb) / .2);\n  border-right: 1px solid rgb(var(--accent-rgb) / .2);\n}\n.battle-axis.is-2d-axis .axis-2d-hud-btn:hover,\n.battle-axis.is-2d-axis .axis-2d-hud-reset:hover {\n  background: rgb(var(--gold-rgb) / .18);\n  color: var(--gold-bright, #f4d99b);\n}\n/* 严格 1:1 等大正方形棋盘格，所有子元素脱离文档流，任何单位数、地形、飘字均不改变格子尺寸 */\n.battle-axis.is-2d-axis .axis-cell-2d {\n  position: relative;\n  display: block;\n  aspect-ratio: 1 / 1;\n  width: 100%;\n  min-width: 0;\n  min-height: 0;\n  padding: 0;\n  border: 1px solid rgb(var(--accent-rgb) / .12);\n  border-radius: 5px;\n  background: rgba(255, 255, 255, .016);\n  box-sizing: border-box;\n  overflow: visible;\n  transition: border-color .14s ease, background-color .14s ease, box-shadow .14s ease;\n}\n.battle-axis.is-2d-axis .axis-cell-2d:has(.axis-delta-callout) {\n  z-index: 4;\n}\n.battle-axis.is-2d-axis .axis-cell-2d.is-alt {\n  background: rgb(var(--accent-rgb) / .03);\n}\n.battle-axis.is-2d-axis .axis-cell-2d:last-child {\n  border-right: 1px solid rgb(var(--accent-rgb) / .12);\n}\n.battle-axis.is-2d-axis .axis-cell-2d:hover {\n  border-color: rgb(var(--gold-rgb) / .45);\n}\n.battle-axis.is-2d-axis .axis-cell-2d.is-origin-cell {\n  border-color: rgba(212, 194, 246, .68);\n  box-shadow: inset 0 0 0 1px rgba(212, 194, 246, .28);\n}\n.battle-axis.is-2d-axis .axis-cell-2d.is-target-cell {\n  border-color: var(--gold-bright, #f4d99b);\n  box-shadow: inset 0 0 0 1px rgb(var(--gold-rgb) / .42), 0 0 10px rgb(var(--gold-rgb) / .16);\n}\n.battle-axis.is-2d-axis .axis-cell-2d.has-terrain {\n  border-color: rgba(218, 178, 108, .38);\n  background-image: repeating-linear-gradient(\n    -45deg,\n    rgba(218, 178, 108, .085) 0,\n    rgba(218, 178, 108, .085) 4px,\n    transparent 4px,\n    transparent 9px\n  );\n}\n.battle-axis.is-2d-axis .axis-cell-2d.is-moved-origin {\n  border-style: dashed;\n  border-color: rgba(132, 198, 255, .58);\n  background-color: rgba(99, 179, 237, .07);\n}\n.battle-axis.is-2d-axis .axis-cell-2d.axis-covered {\n  border-color: rgb(var(--gold-rgb) / .72);\n  background-color: rgb(var(--gold-rgb) / .16);\n  box-shadow: inset 0 0 0 1px rgb(var(--gold-rgb) / .3);\n}\n.battle-axis.is-2d-axis .axis-cell-2d.axis-covered.is-range-center {\n  border-color: var(--gold-bright, #f4d99b);\n  box-shadow: 0 0 0 1.5px rgb(var(--gold-rgb) / .8), inset 0 0 12px rgb(var(--gold-rgb) / .24);\n}\n.battle-axis.is-2d-axis .axis-cell-2d .axis-tick {\n  display: none !important;\n}\n/* 局部地形标签脱离文档流，绝不改变格子尺寸 */\n.battle-axis.is-2d-axis .axis-2d-terrains {\n  position: absolute;\n  inset: 2px;\n  display: flex;\n  flex-wrap: wrap;\n  align-content: center;\n  justify-content: center;\n  gap: 1.5px;\n  padding: 0;\n  pointer-events: none;\n  z-index: 1;\n}\n.battle-axis.is-2d-axis .axis-cell-2d.has-unit .axis-2d-terrains {\n  opacity: .22;\n  align-content: flex-start;\n}\n.battle-axis.is-2d-axis .axis-terrain-chip {\n  display: inline-block;\n  max-width: 100%;\n  padding: 0 3px;\n  border: 1px solid rgba(226, 189, 122, .4);\n  border-radius: 3px;\n  background: rgba(196, 152, 76, .2);\n  color: #efd7a8;\n  font-size: 8px;\n  line-height: 1.25;\n  overflow: hidden;\n  text-overflow: ellipsis;\n  white-space: nowrap;\n}\n/* 同格多单位 k×k (1×1 / 2×2 / 3×3 / 4×4) 平方宫格 */\n.battle-axis.is-2d-axis .axis-cell-2d .axis-stack {\n  position: absolute;\n  inset: 1.5px;\n  display: grid;\n  grid-template-columns: repeat(var(--sub-k, 1), minmax(0, 1fr));\n  grid-template-rows: repeat(var(--sub-k, 1), minmax(0, 1fr));\n  gap: 1.5px;\n  width: auto;\n  height: auto;\n  min-width: 0;\n  min-height: 0;\n  padding: 0;\n  z-index: 2;\n}\n.battle-axis.is-2d-axis .axis-cell-2d .axis-stack[data-subgrid=\"3\"],\n.battle-axis.is-2d-axis .axis-cell-2d .axis-stack[data-subgrid=\"4\"] {\n  inset: 1.5px;\n  gap: 1px;\n}\n.battle-axis.is-2d-axis .axis-cell-2d .axis-stack:empty {\n  display: none;\n}\n.battle-axis.is-2d-axis .axis-cell-2d .axis-unit-slot {\n  position: relative;\n  display: block;\n  width: 100%;\n  height: 100%;\n  min-width: 0;\n  min-height: 0;\n  overflow: visible;\n}\n/* 半透明悬浮资源变动飘字：叠在角色图标正上方，完全脱离文档流，绝不撑高格子 */\n.battle-axis.is-2d-axis .axis-cell-2d .axis-delta-callout {\n  position: absolute;\n  left: 50%;\n  bottom: calc(100% - 5px);\n  transform: translateX(-50%);\n  display: flex;\n  flex-wrap: wrap;\n  justify-content: center;\n  gap: 1.5px;\n  width: max-content;\n  max-width: 116px;\n  z-index: 6;\n  pointer-events: none;\n}\n.battle-axis.is-2d-axis .axis-cell-2d.is-top-row .axis-delta-callout {\n  bottom: auto;\n  top: 0;\n}\n.battle-axis.is-2d-axis .axis-cell-2d .axis-delta-tag {\n  padding: 0 3.5px;\n  font-size: 7.8px;\n  line-height: 1.24;\n  border-radius: 3.5px;\n  white-space: nowrap;\n  overflow: hidden;\n  text-overflow: ellipsis;\n  backdrop-filter: blur(2px);\n  -webkit-backdrop-filter: blur(2px);\n  box-shadow: 0 1px 4px rgba(0, 0, 0, .34);\n}\n.battle-axis.is-2d-axis .axis-cell-2d .axis-delta-tag.is-loss-hp {\n  background: rgba(182, 38, 54, .56);\n  border-color: rgba(252, 129, 129, .44);\n}\n.battle-axis.is-2d-axis .axis-cell-2d .axis-delta-tag.is-loss-mp {\n  background: rgba(30, 86, 158, .56);\n  border-color: rgba(104, 178, 248, .44);\n}\n.battle-axis.is-2d-axis .axis-cell-2d .axis-delta-tag.is-loss-sp {\n  background: rgba(150, 82, 20, .56);\n  border-color: rgba(246, 173, 85, .44);\n}\n.battle-axis.is-2d-axis .axis-cell-2d .axis-delta-tag.is-gain {\n  background: rgba(24, 102, 64, .56);\n  border-color: rgba(104, 211, 145, .44);\n}\n.battle-axis.is-2d-axis .axis-cell-2d .axis-delta-tag.is-cluster {\n  background: rgba(132, 64, 20, .56);\n  border-color: rgba(246, 173, 85, .42);\n}\n.battle-axis.is-2d-axis .axis-cell-2d .axis-delta-tag.is-status-add {\n  background: rgba(20, 88, 82, .56);\n  border-color: rgba(114, 216, 196, .46);\n}\n.battle-axis.is-2d-axis .axis-cell-2d .axis-delta-tag.is-status-rem {\n  background: rgba(94, 34, 52, .54);\n  border-color: rgba(246, 135, 179, .4);\n}\n/* 纯图标战术棋子（无姓名文本，全尺寸保留 HP + MP/SP 双行微缩条；角标与朝向均用 12px+scale 规避移动端浏览器最小字号放大遮挡） */\n.battle-axis.is-2d-axis .axis-cell-2d .axis-unit {\n  position: relative;\n  display: flex;\n  flex-direction: column;\n  flex-wrap: nowrap;\n  align-items: center;\n  justify-content: space-between;\n  gap: 1px;\n  width: 100%;\n  height: 100%;\n  min-width: 0;\n  min-height: 0;\n  padding: 1.5px 1.5px 1.5px;\n  border-radius: 4.5px;\n  overflow: hidden;\n  -webkit-text-size-adjust: 100%;\n  text-size-adjust: 100%;\n}\n.battle-axis.is-2d-axis .axis-cell-2d .axis-unit.is-peer-hover {\n  border-color: var(--gold-bright, #f4d99b);\n  box-shadow: 0 0 0 1.5px rgb(var(--gold-rgb) / .82), 0 0 10px rgb(var(--gold-rgb) / .3);\n}\n.battle-axis.is-2d-axis .axis-cell-2d .axis-stack[data-subgrid=\"2\"] .axis-unit {\n  padding: 1.2px 1px 1px;\n  border-radius: 3.5px;\n  gap: .5px;\n}\n.battle-axis.is-2d-axis .axis-cell-2d .axis-stack[data-subgrid=\"3\"] .axis-unit,\n.battle-axis.is-2d-axis .axis-cell-2d .axis-stack[data-subgrid=\"4\"] .axis-unit {\n  padding: 1px 1px .8px;\n  border-radius: 2.5px;\n  gap: .5px;\n}\n.battle-axis.is-2d-axis .axis-cell-2d .axis-unit .unit-avatar {\n  position: relative;\n  display: flex;\n  align-items: center;\n  justify-content: center;\n  flex: 1 1 0%;\n  width: 100%;\n  min-width: 0;\n  min-height: 0;\n  margin: 0;\n  overflow: hidden;\n}\n.battle-axis.is-2d-axis .axis-cell-2d .axis-unit .unit-avatar-frame {\n  height: 100%;\n  width: auto;\n  aspect-ratio: 1 / 1;\n  min-width: 0;\n  min-height: 0;\n  max-width: 100%;\n  max-height: 32px;\n  border-width: 1.2px;\n}\n.battle-axis.is-2d-axis .axis-cell-2d .axis-stack[data-subgrid=\"2\"] .axis-unit .unit-avatar-frame,\n.battle-axis.is-2d-axis .axis-cell-2d .axis-stack[data-subgrid=\"3\"] .axis-unit .unit-avatar-frame,\n.battle-axis.is-2d-axis .axis-cell-2d .axis-stack[data-subgrid=\"4\"] .axis-unit .unit-avatar-frame {\n  border-width: 1px;\n}\n.battle-axis.is-2d-axis .axis-cell-2d .axis-2d-monogram {\n  display: grid;\n  place-items: center;\n  margin: auto;\n  width: auto;\n  height: 92%;\n  aspect-ratio: 1 / 1;\n  min-width: 0;\n  min-height: 0;\n  max-width: 100%;\n  max-height: 30px;\n  border-radius: 999px;\n  border: 1.2px solid var(--axis-side-border, rgb(var(--neutral-rgb) / .48));\n  background: rgb(var(--shade-rgb) / .6);\n  color: var(--axis-side-text, var(--text));\n  font-size: 12px;\n  font-weight: 700;\n  line-height: 1;\n  overflow: hidden;\n  flex: 1 1 0%;\n}\n.battle-axis.is-2d-axis .axis-cell-2d .axis-2d-monogram::before {\n  content: attr(data-monogram);\n  display: inline-block;\n  font-size: 12px;\n  line-height: 1;\n  white-space: nowrap;\n  transform: scale(0.84);\n  transform-origin: center;\n}\n.battle-axis.is-2d-axis .axis-cell-2d .axis-2d-monogram[data-len=\"2\"]::before {\n  letter-spacing: -.05em;\n  transform: scale(0.62);\n}\n.battle-axis.is-2d-axis .axis-cell-2d .axis-stack[data-subgrid=\"2\"] .axis-2d-monogram {\n  border-width: 1px;\n}\n.battle-axis.is-2d-axis .axis-cell-2d .axis-stack[data-subgrid=\"2\"] .axis-2d-monogram::before {\n  transform: scale(0.56);\n}\n.battle-axis.is-2d-axis .axis-cell-2d .axis-stack[data-subgrid=\"2\"] .axis-2d-monogram[data-len=\"2\"]::before {\n  transform: scale(0.45);\n}\n.battle-axis.is-2d-axis .axis-cell-2d .axis-stack[data-subgrid=\"3\"] .axis-2d-monogram,\n.battle-axis.is-2d-axis .axis-cell-2d .axis-stack[data-subgrid=\"4\"] .axis-2d-monogram {\n  border-width: .8px;\n}\n.battle-axis.is-2d-axis .axis-cell-2d .axis-stack[data-subgrid=\"3\"] .axis-2d-monogram::before,\n.battle-axis.is-2d-axis .axis-cell-2d .axis-stack[data-subgrid=\"4\"] .axis-2d-monogram::before {\n  transform: scale(0.44);\n}\n.battle-axis.is-2d-axis .axis-cell-2d .axis-stack[data-subgrid=\"3\"] .axis-2d-monogram[data-len=\"2\"]::before,\n.battle-axis.is-2d-axis .axis-cell-2d .axis-stack[data-subgrid=\"4\"] .axis-2d-monogram[data-len=\"2\"]::before {\n  transform: scale(0.34);\n}\n.battle-axis.is-2d-axis .axis-cell-2d .axis-unit:has(.unit-avatar) .axis-2d-monogram {\n  display: none;\n}\n.battle-axis.is-2d-axis .axis-cell-2d .axis-unit-name {\n  position: absolute;\n  width: 1px;\n  height: 1px;\n  padding: 0;\n  margin: -1px;\n  overflow: hidden;\n  clip: rect(0, 0, 0, 0);\n  white-space: nowrap;\n  border: 0;\n}\n.battle-axis.is-2d-axis .axis-cell-2d .axis-unit-tags {\n  display: none;\n}\n.battle-axis.is-2d-axis .axis-cell-2d .axis-facing {\n  position: absolute;\n  top: 0.5px;\n  right: 1px;\n  font-size: 12px;\n  line-height: 1;\n  transform: scale(0.66);\n  transform-origin: top right;\n  text-shadow: 0 1px 2px rgba(0, 0, 0, .88);\n  pointer-events: none;\n  z-index: 4;\n}\n.battle-axis.is-2d-axis .axis-cell-2d .axis-stack[data-subgrid=\"2\"] .axis-facing {\n  top: 0;\n  right: .5px;\n  transform: scale(0.48);\n}\n.battle-axis.is-2d-axis .axis-cell-2d .axis-stack[data-subgrid=\"3\"] .axis-facing,\n.battle-axis.is-2d-axis .axis-cell-2d .axis-stack[data-subgrid=\"4\"] .axis-facing {\n  top: 0;\n  right: .5px;\n  transform: scale(0.38);\n}\n.battle-axis.is-2d-axis .axis-cell-2d .axis-selection-markers {\n  position: absolute;\n  top: 0.5px;\n  left: 0.5px;\n  width: auto;\n  max-width: none;\n  flex-wrap: nowrap;\n  justify-content: flex-start;\n  gap: 2px;\n  transform: scale(0.56);\n  transform-origin: top left;\n  z-index: 4;\n  pointer-events: none;\n}\n.battle-axis.is-2d-axis .axis-cell-2d .axis-stack[data-subgrid=\"2\"] .axis-selection-markers,\n.battle-axis.is-2d-axis .axis-cell-2d .axis-stack[data-subgrid=\"3\"] .axis-selection-markers,\n.battle-axis.is-2d-axis .axis-cell-2d .axis-stack[data-subgrid=\"4\"] .axis-selection-markers {\n  display: none;\n}\n.battle-axis.is-2d-axis .axis-cell-2d .axis-selection-marker {\n  padding: 0 3px;\n  font-size: 12px;\n  line-height: 1.18;\n  border-radius: 3.5px;\n  white-space: nowrap;\n}\n/* 1/1、1/4、1/9 全尺寸统一保留 HP + MP/SP 双行微缩条 */\n.battle-axis.is-2d-axis .axis-cell-2d .axis-unit-bars {\n  flex: none;\n  width: 100%;\n  margin-top: auto;\n  gap: 1.3px;\n}\n.battle-axis.is-2d-axis .axis-cell-2d .axis-mini-bar {\n  height: 2.3px;\n}\n.battle-axis.is-2d-axis .axis-cell-2d .axis-mini-pair .axis-mini-bar {\n  height: 1.9px;\n}\n.battle-axis.is-2d-axis .axis-cell-2d .axis-stack[data-subgrid=\"2\"] .axis-unit-bars {\n  gap: 1px;\n}\n.battle-axis.is-2d-axis .axis-cell-2d .axis-stack[data-subgrid=\"2\"] .axis-mini-pair {\n  gap: 1px;\n}\n.battle-axis.is-2d-axis .axis-cell-2d .axis-stack[data-subgrid=\"2\"] .axis-mini-bar {\n  height: 1.6px;\n}\n.battle-axis.is-2d-axis .axis-cell-2d .axis-stack[data-subgrid=\"2\"] .axis-mini-pair .axis-mini-bar {\n  height: 1.4px;\n}\n.battle-axis.is-2d-axis .axis-cell-2d .axis-stack[data-subgrid=\"3\"] .axis-unit-bars,\n.battle-axis.is-2d-axis .axis-cell-2d .axis-stack[data-subgrid=\"4\"] .axis-unit-bars {\n  gap: .8px;\n}\n.battle-axis.is-2d-axis .axis-cell-2d .axis-stack[data-subgrid=\"3\"] .axis-mini-pair,\n.battle-axis.is-2d-axis .axis-cell-2d .axis-stack[data-subgrid=\"4\"] .axis-mini-pair {\n  gap: .8px;\n}\n.battle-axis.is-2d-axis .axis-cell-2d .axis-stack[data-subgrid=\"3\"] .axis-mini-bar,\n.battle-axis.is-2d-axis .axis-cell-2d .axis-stack[data-subgrid=\"4\"] .axis-mini-bar {\n  height: 1.3px;\n}\n.battle-axis.is-2d-axis .axis-cell-2d .axis-stack[data-subgrid=\"3\"] .axis-mini-pair .axis-mini-bar,\n.battle-axis.is-2d-axis .axis-cell-2d .axis-stack[data-subgrid=\"4\"] .axis-mini-pair .axis-mini-bar {\n  height: 1.1px;\n}\n.battle-axis.is-2d-axis .axis-2d-roster {\n  display: flex;\n  flex-wrap: wrap;\n  gap: 5px;\n  margin-top: 7px;\n}\n.battle-axis.is-2d-axis .axis-2d-roster-chip {\n  appearance: none;\n  display: inline-flex;\n  align-items: center;\n  flex-wrap: wrap;\n  gap: 4px;\n  min-width: 0;\n  max-width: 100%;\n  padding: 3px 7px;\n  border: 1px solid rgb(var(--neutral-rgb) / .28);\n  border-radius: 6px;\n  background: linear-gradient(160deg, var(--raised-a), var(--raised-b));\n  color: var(--text);\n  font: inherit;\n  font-size: 11px;\n  line-height: 1.38;\n  cursor: pointer;\n  transition: border-color .14s ease, box-shadow .14s ease;\n}\n.battle-axis.is-2d-axis .axis-2d-roster-chip[data-faction=\"blue\"] {\n  border-color: var(--blue-line);\n  background: linear-gradient(160deg, rgba(30, 55, 83, .78), rgba(21, 39, 64, .85));\n  color: var(--blue-text);\n}\n.battle-axis.is-2d-axis .axis-2d-roster-chip[data-faction=\"red\"] {\n  border-color: var(--red-line);\n  background: linear-gradient(160deg, rgba(77, 37, 44, .78), rgba(53, 26, 32, .85));\n  color: var(--red-text);\n}\n.battle-axis.is-2d-axis .axis-2d-roster-chip:hover,\n.battle-axis.is-2d-axis .axis-2d-roster-chip.is-peer-hover {\n  border-color: var(--gold-bright, #f4d99b);\n  box-shadow: 0 0 0 1px rgb(var(--gold-rgb) / .65), 0 0 10px rgb(var(--gold-rgb) / .22);\n}\n.battle-axis.is-2d-axis .axis-2d-roster-chip.is-origin {\n  outline: 1px dashed rgba(226, 216, 238, .78);\n  outline-offset: 1px;\n}\n.battle-axis.is-2d-axis .axis-2d-roster-chip[aria-pressed=\"true\"] {\n  border-color: var(--gold-bright, #f4d99b);\n  box-shadow: 0 0 0 1.5px rgb(var(--gold-rgb) / .75);\n}\n.battle-axis.is-2d-axis .axis-2d-roster-pos {\n  opacity: .84;\n  font-size: 10.2px;\n  font-variant-numeric: tabular-nums;\n}\n.battle-axis.is-2d-axis .axis-2d-roster-move {\n  padding: 0 4px;\n  border: 1px solid rgba(99, 179, 237, .55);\n  border-radius: 4px;\n  background: rgba(30, 68, 108, .55);\n  color: #bee3f8;\n  font-size: 9.8px;\n  font-variant-numeric: tabular-nums;\n}\n.battle-axis.is-2d-axis .axis-2d-roster-note {\n  padding: 0 4px;\n  border: 1px solid rgba(170, 140, 230, .35);\n  border-radius: 4px;\n  background: rgba(150, 118, 214, .12);\n  color: #e6dbfb;\n  font-size: 9.8px;\n}\n.battle-axis.is-2d-axis .axis-ranges.is-2d-ranges {\n  display: flex;\n  flex-wrap: wrap;\n  gap: 6px;\n  margin-top: 8px;\n  min-width: 0;\n}\n.battle-axis.is-2d-axis .axis-ranges.is-2d-ranges .axis-region {\n  flex: 1 1 220px;\n  margin: 0;\n  padding: 5px 9px;\n  border: 1px solid rgb(var(--accent-rgb) / .22);\n  border-radius: 6px;\n  background: rgb(var(--shade-rgb) / .3);\n}\n.battle-axis.is-2d-axis .axis-ranges.is-2d-ranges .axis-region[aria-pressed=\"true\"] {\n  border-color: var(--gold);\n  background: rgb(var(--gold-rgb) / .12);\n}\n.battle-axis.is-2d-axis .axis-ranges.is-2d-ranges .axis-region-label {\n  position: static;\n  width: auto;\n  margin-bottom: 0;\n  padding: 0;\n}\n\n/* 测距虚线中点的距离胶囊（真实欧氏距离 √S，保留 1 位小数；JS 按 1/zoom 反向缩放，屏幕字号恒定） */\n.axis-2d-vector.axis-2d-vector-labels {\n  z-index: 6;\n}\n.axis-2d-vector-labels .axis-2d-dist-label rect {\n  fill: rgba(14, 13, 22, .86);\n  stroke: rgba(246, 208, 122, .66);\n  stroke-width: 1;\n}\n.axis-2d-vector-labels .axis-2d-dist-label text {\n  fill: #f6d07a;\n  font-family: ui-monospace, \"SFMono-Regular\", Consolas, \"Microsoft YaHei\", sans-serif;\n  font-size: 10.5px;\n  font-weight: 700;\n  letter-spacing: .02em;\n  font-variant-numeric: tabular-nums;\n}\n.axis-2d-vector-labels .axis-2d-dist-label.is-move rect {\n  stroke: rgba(130, 198, 255, .72);\n}\n.axis-2d-vector-labels .axis-2d-dist-label.is-move text {\n  fill: #b5dcff;\n}\n.axis-2d-vector-labels .axis-2d-dist-label.is-traj-free rect{fill:rgba(14,38,36,.94);stroke:rgba(114,212,198,.85)}\n.axis-2d-vector-labels .axis-2d-dist-label.is-traj-free text{fill:#d0f6f0}\n.axis-2d-vector-labels .axis-2d-dist-label.is-traj-blocked rect{fill:rgba(46,18,22,.94);stroke:rgba(240,124,124,.85)}\n.axis-2d-vector-labels .axis-2d-dist-label.is-traj-blocked text{fill:#ffd5d4}\n.axis-cell-2d.is-traj-cell{box-shadow:inset 0 0 0 1px rgba(114,200,188,.5);background:rgba(72,170,158,.13)}\n.axis-cell-2d.is-traj-blocked-cell{box-shadow:inset 0 0 0 1.5px rgba(240,124,124,.78);background:rgba(196,84,82,.16)}\n.axis-trajs-bar{display:flex;flex-wrap:wrap;gap:6px;margin-top:7px}\n.axis-traj-pill{appearance:none;display:inline-flex;align-items:center;gap:5px;padding:4px 9px;border:1px solid rgba(114,200,188,.4);border-radius:6px;background:rgba(72,170,158,.1);color:#d0f0eb;font:inherit;font-size:.82em;cursor:pointer;text-align:left;max-width:100%;overflow-wrap:anywhere}\n.axis-traj-pill:hover,.axis-traj-pill[aria-pressed=\"true\"]{border-color:#72d4c6;background:rgba(72,170,158,.24);color:#fff}\n.axis-traj-pill.is-blocked{border-color:rgba(240,124,124,.55);background:rgba(196,84,82,.13);color:#ffd5d4}\n.axis-traj-pill.is-blocked[aria-pressed=\"true\"]{border-color:#f07c7c;background:rgba(196,84,82,.26)}\n.axis-traj-pill.is-none{border-color:rgba(184,160,234,.45);background:rgba(150,118,214,.12);color:#e6dbfb}\n.axis-traj-badge{padding:0 5px;border-radius:4px;background:rgba(0,0,0,.28);font-weight:700;font-size:.9em;white-space:nowrap}\n.axis-cell-2d.is-void-terrain{background:repeating-linear-gradient(-45deg,rgba(10,10,18,.56) 0 4px,rgba(255,255,255,.018) 4px 8px);border-style:dashed;opacity:.64}\n.axis-edge-bar{position:absolute;z-index:4;pointer-events:none;border-radius:2px}\n.axis-edge-bar.is-n{top:-3px;left:-2px;right:-2px;height:3px}.axis-edge-bar.is-s{bottom:-3px;left:-2px;right:-2px;height:3px}.axis-edge-bar.is-e{right:-3px;top:-2px;bottom:-2px;width:3px}.axis-edge-bar.is-w{left:-3px;top:-2px;bottom:-2px;width:3px}\n.axis-edge-bar.is-wall{background:#e09f67;box-shadow:0 0 4px rgba(224,159,103,.45)}\n.axis-edge-bar.is-door.is-n,.axis-edge-bar.is-door.is-s{background:linear-gradient(90deg,#c9793b 0 22%,#ffe09a 22% 78%,#c9793b 78% 100%);box-shadow:0 0 4px rgba(255,214,130,.45)}\n.axis-edge-bar.is-door.is-e,.axis-edge-bar.is-door.is-w{background:linear-gradient(180deg,#c9793b 0 22%,#ffe09a 22% 78%,#c9793b 78% 100%);box-shadow:0 0 4px rgba(255,214,130,.45)}\n.axis-edge-bar.is-open.is-n,.axis-edge-bar.is-open.is-s{background:linear-gradient(90deg,rgba(126,220,164,.92) 0 22%,rgba(126,220,164,.12) 22% 78%,rgba(126,220,164,.92) 78% 100%)}\n.axis-edge-bar.is-open.is-e,.axis-edge-bar.is-open.is-w{background:linear-gradient(180deg,rgba(126,220,164,.92) 0 22%,rgba(126,220,164,.12) 22% 78%,rgba(126,220,164,.92) 78% 100%)}\n.axis-edge-bar.is-window.is-n,.axis-edge-bar.is-window.is-s{background:repeating-linear-gradient(90deg,#7ed6f7 0 5px,rgba(126,214,247,.16) 5px 8px);box-shadow:0 0 3px rgba(126,214,247,.38)}\n.axis-edge-bar.is-window.is-e,.axis-edge-bar.is-window.is-w{background:repeating-linear-gradient(180deg,#7ed6f7 0 5px,rgba(126,214,247,.16) 5px 8px);box-shadow:0 0 3px rgba(126,214,247,.38)}\n.axis-2d-vector-labels .axis-2d-dist-label.is-cast rect {\n  stroke: rgba(242, 204, 120, .5);\n}\n\n/* 坐标格作为测距端点时的“起 / 标”角标（12px+scale 防移动端最小字号放大） */\n.axis-cell.is-measure-cell-origin::after,\n.axis-cell.is-measure-cell-target::after {\n  position: absolute;\n  top: 1px;\n  left: 1px;\n  z-index: 3;\n  padding: 0 3px;\n  border: 1px solid currentColor;\n  border-radius: 3.5px;\n  background: rgba(12, 14, 22, .84);\n  font-size: 12px;\n  line-height: 1.18;\n  transform: scale(0.6);\n  transform-origin: top left;\n  pointer-events: none;\n}\n.axis-cell.is-measure-cell-origin::after {\n  content: '起';\n  color: #e4dcee;\n  border-style: dashed;\n}\n.axis-cell.is-measure-cell-target::after {\n  content: '标';\n  color: #ebd089;\n}\n.axis-cell.is-measure-cell-origin {\n  position: relative;\n  box-shadow: inset 0 0 0 1px rgba(226, 216, 238, .55);\n}\n.axis-cell.is-measure-cell-target {\n  position: relative;\n  box-shadow: inset 0 0 0 1px rgba(235, 208, 137, .7);\n  background-color: rgba(235, 208, 137, .07);\n}\n.axis-readout.is-armed {\n  color: var(--gold-bright, #f1d998);\n}\n.axis-readout .axis-readout-unit.is-cell {\n  font-variant-numeric: tabular-nums;\n  color: #ebd089;\n}\n\n.battle-axis:not(.is-2d-axis) .axis-cell { cursor: pointer; }";

  const hostWindow = resolveCombatHostWindow(window);
  const hostDocument = hostWindow.document;
  const instanceKey = '__DLC_BATTLE_DIRECTORY_V1__';
  disposePreviousCombatUi(hostWindow,hostDocument,instanceKey,'dlc-battle-directory');
  const stops = [];
  const expanded = new Set();
  const expandedAttacks = new Set();
  const expandedBattles = new Set();
  let historyExpanded = false;
  let destroyed = false;
  let refreshTimer = null;
  let revision = 0;
  let navigation = 0;
  let index = {battles: []};
  let messages = new Map();
  let selected = '';
  let lastSignature = '';
  let open = false;
  let contextBattleKey = '';
  let jumpPromise = null;
  let stopAlignment = null;
  const sourceCache = new WeakMap();
  let mobileEntry = null;
  const root = hostDocument.createElement('div');
  root.id = 'dlc-battle-directory';
  root.style.cssText = 'all:initial;position:fixed;left:16px;bottom:100px;z-index:2147483000;display:block;color-scheme:dark;';
  const shadow = root.attachShadow({mode:'open'});
  const style = hostDocument.createElement('style');
  style.textContent = directoryCss;
  const make = (tag, className, text) => {
    const element = hostDocument.createElement(tag);
    if (className) element.className = className;
    if (text !== undefined) element.textContent = text;
    return element;
  };
  const panel = make('section','panel');
  panel.hidden = true;
  panel.setAttribute('aria-label','战斗回合与阶段目录');
  const bar = make('div','bar');
  const handle = make('div','handle','战斗目录');
  const refreshButton = make('button','icon');
  refreshButton.innerHTML = HeaderIcons.refresh;
  refreshButton.type='button'; refreshButton.title='刷新目录'; refreshButton.setAttribute('aria-label','刷新目录');
  const closeButton = make('button','icon');
  closeButton.innerHTML = HeaderIcons.close;
  closeButton.type='button'; closeButton.title='收起目录'; closeButton.setAttribute('aria-label','收起目录');
  bar.append(handle,refreshButton,closeButton);
  const summary = make('div','summary');
  const list = make('div','list');
  const status = make('div','status','点击战斗、回合或阶段可跳转');
  status.setAttribute('role','status'); status.setAttribute('aria-live','polite');
  panel.append(bar,summary,list,status);
  const contextPanel=make('section','context-panel');contextPanel.hidden=true;
  contextPanel.id='dlc-battle-context';contextPanel.setAttribute('role','dialog');
  contextPanel.setAttribute('aria-labelledby','dlc-battle-context-title');
  const contextBar=make('div','context-bar');
  const contextTitle=make('h2','context-title');contextTitle.id='dlc-battle-context-title';
  const contextClose=make('button','icon context-close','×');contextClose.type='button';
  contextClose.title='关闭战斗详情';contextClose.setAttribute('aria-label','关闭战斗详情');
  contextBar.append(contextTitle,contextClose);
  const contextBody=make('div','context-body');
  const contextFields=make('dl','context-fields');
  const contextValues={};
  const contextPaths={
    time:'<circle cx="8" cy="8" r="5.25"/><path d="M8 4.8v3.5l2.4 1.4"/>',
    location:'<path d="M8 13.2s-3.4-3.55-3.4-6.2A3.4 3.4 0 0 1 8 3.6 3.4 3.4 0 0 1 11.4 7c0 2.65-3.4 6.2-3.4 6.2Z"/><circle cx="8" cy="7" r="1.2"/>',
    weather:'<path d="M4.6 11.2h6.15a2.15 2.15 0 0 0 .2-4.3 3.35 3.35 0 0 0-6.24-.95A2.42 2.42 0 0 0 4.6 11.2Z"/>',
  };
  for(const [key,label] of [['time','时间'],['location','地点'],['weather','天象']]){
    const row=make('div','context-row context-row--'+key);
    const term=make('dt','context-label');
    term.innerHTML='<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.45" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">'+contextPaths[key]+'</svg>';
    term.append(make('span','',label));
    const value=make('dd','context-value context-'+key);
    contextValues[key]=value;row.append(term,value);contextFields.append(row);
  }
  const combatantsSection=make('section','combatants');
  combatantsSection.setAttribute('aria-label','交战双方');
  const combatantsTitle=make('h3','combatants-title','交战双方');
  const combatantsList=make('div','combatants-list');
  combatantsSection.append(combatantsTitle,combatantsList);
  contextBody.append(contextFields,combatantsSection);contextPanel.append(contextBar,contextBody);
  const launcher = make('button','launcher');
  launcher.type='button'; launcher.setAttribute('aria-expanded','false');
  launcher.setAttribute('aria-label','打开战斗目录');
  launcher.innerHTML='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="m16 8-2.5 5.5L8 16l2.5-5.5Z"/></svg><span>战斗目录</span>';
  shadow.append(style,panel,launcher,contextPanel);
  hostDocument.body.append(root);
  let panelResizer=null;
  // The theme is chosen in the action picker's panel settings; the directory follows it.
  stops.push(DLCTheme.follow(hostWindow,root));

  const setStatus = text => { MCNameBadge.setText(status,text); };
  const jumpGuard=createBattleNavigationGuard({host:hostWindow,doc:hostDocument,panel,getIndex:()=>index,onNavigate:navigate,onStatus:setStatus});
  stops.push(()=>jumpGuard.dispose());
  const replayStatusIcons = "/*! CombatPro status icon subset of Font Awesome Free 6.5.1. Copyright 2023 Fonticons, Inc.\nFonticons, Inc. (https://fontawesome.com)\n\n--------------------------------------------------------------------------------\n\nFont Awesome Free License\n\nFont Awesome Free is free, open source, and GPL friendly. You can use it for\ncommercial projects, open source projects, or really almost whatever you want.\nFull Font Awesome Free license: https://fontawesome.com/license/free.\n\n--------------------------------------------------------------------------------\n\n# Icons: CC BY 4.0 License (https://creativecommons.org/licenses/by/4.0/)\n\nThe Font Awesome Free download is licensed under a Creative Commons\nAttribution 4.0 International License and applies to all icons packaged\nas SVG and JS file types.\n\n--------------------------------------------------------------------------------\n\n# Fonts: SIL OFL 1.1 License\n\nIn the Font Awesome Free download, the SIL OFL license applies to all icons\npackaged as web and desktop font files.\n\nCopyright (c) 2023 Fonticons, Inc. (https://fontawesome.com)\nwith Reserved Font Name: \"Font Awesome\".\n\nThis Font Software is licensed under the SIL Open Font License, Version 1.1.\nThis license is copied below, and is also available with a FAQ at:\nhttp://scripts.sil.org/OFL\n\nSIL OPEN FONT LICENSE\nVersion 1.1 - 26 February 2007\n\nPREAMBLE\nThe goals of the Open Font License (OFL) are to stimulate worldwide\ndevelopment of collaborative font projects, to support the font creation\nefforts of academic and linguistic communities, and to provide a free and\nopen framework in which fonts may be shared and improved in partnership\nwith others.\n\nThe OFL allows the licensed fonts to be used, studied, modified and\nredistributed freely as long as they are not sold by themselves. The\nfonts, including any derivative works, can be bundled, embedded,\nredistributed and/or sold with any software provided that any reserved\nnames are not used by derivative works. The fonts and derivatives,\nhowever, cannot be released under any other type of license. The\nrequirement for fonts to remain under this license does not apply\nto any document created using the fonts or their derivatives.\n\nDEFINITIONS\n\"Font Software\" refers to the set of files released by the Copyright\nHolder(s) under this license and clearly marked as such. This may\ninclude source files, build scripts and documentation.\n\n\"Reserved Font Name\" refers to any names specified as such after the\ncopyright statement(s).\n\n\"Original Version\" refers to the collection of Font Software components as\ndistributed by the Copyright Holder(s).\n\n\"Modified Version\" refers to any derivative made by adding to, deleting,\nor substituting — in part or in whole — any of the components of the\nOriginal Version, by changing formats or by porting the Font Software to a\nnew environment.\n\n\"Author\" refers to any designer, engineer, programmer, technical\nwriter or other person who contributed to the Font Software.\n\nPERMISSION & CONDITIONS\nPermission is hereby granted, free of charge, to any person obtaining\na copy of the Font Software, to use, study, copy, merge, embed, modify,\nredistribute, and sell modified and unmodified copies of the Font\nSoftware, subject to the following conditions:\n\n1) Neither the Font Software nor any of its individual components,\nin Original or Modified Versions, may be sold by itself.\n\n2) Original or Modified Versions of the Font Software may be bundled,\nredistributed and/or sold with any software, provided that each copy\ncontains the above copyright notice and this license. These can be\nincluded either as stand-alone text files, human-readable headers or\nin the appropriate machine-readable metadata fields within text or\nbinary files as long as those fields can be easily viewed by the user.\n\n3) No Modified Version of the Font Software may use the Reserved Font\nName(s) unless explicit written permission is granted by the corresponding\nCopyright Holder. This restriction only applies to the primary font name as\npresented to the users.\n\n4) The name(s) of the Copyright Holder(s) or the Author(s) of the Font\nSoftware shall not be used to promote, endorse or advertise any\nModified Version, except to acknowledge the contribution(s) of the\nCopyright Holder(s) and the Author(s) or with their explicit written\npermission.\n\n5) The Font Software, modified or unmodified, in part or in whole,\nmust be distributed entirely under this license, and must not be\ndistributed under any other license. The requirement for fonts to\nremain under this license does not apply to any document created\nusing the Font Software.\n\nTERMINATION\nThis license becomes null and void if any of the above conditions are\nnot met.\n\nDISCLAIMER\nTHE FONT SOFTWARE IS PROVIDED \"AS IS\", WITHOUT WARRANTY OF ANY KIND,\nEXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO ANY WARRANTIES OF\nMERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT\nOF COPYRIGHT, PATENT, TRADEMARK, OR OTHER RIGHT. IN NO EVENT SHALL THE\nCOPYRIGHT HOLDER BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY,\nINCLUDING ANY GENERAL, SPECIAL, INDIRECT, INCIDENTAL, OR CONSEQUENTIAL\nDAMAGES, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING\nFROM, OUT OF THE USE OR INABILITY TO USE THE FONT SOFTWARE OR FROM\nOTHER DEALINGS IN THE FONT SOFTWARE.\n\n--------------------------------------------------------------------------------\n\n# Code: MIT License (https://opensource.org/licenses/MIT)\n\nIn the Font Awesome Free download, the MIT license applies to all non-font and\nnon-icon files.\n\nCopyright 2023 Fonticons, Inc.\n\nPermission is hereby granted, free of charge, to any person obtaining a copy of\nthis software and associated documentation files (the \"Software\"), to deal in the\nSoftware without restriction, including without limitation the rights to use, copy,\nmodify, merge, publish, distribute, sublicense, and/or sell copies of the Software,\nand to permit persons to whom the Software is furnished to do so, subject to the\nfollowing conditions:\n\nThe above copyright notice and this permission notice shall be included in all\ncopies or substantial portions of the Software.\n\nTHE SOFTWARE IS PROVIDED \"AS IS\", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED,\nINCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A\nPARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT\nHOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION\nOF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE\nSOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.\n\n--------------------------------------------------------------------------------\n\n# Attribution\n\nAttribution is required by MIT, SIL OFL, and CC BY licenses. Downloaded Font\nAwesome Free files already contain embedded comments with sufficient\nattribution, so you shouldn't need to do anything additional when using these\nfiles normally.\n\nWe've kept attribution comments terse, so we ask that you do not actively work\nto remove them from files, especially code. They're a great way for folks to\nlearn about Font Awesome.\n\n--------------------------------------------------------------------------------\n\n# Brand Icons\n\nAll brand icons are trademarks of their respective owners. The use of these\ntrademarks does not indicate endorsement of the trademark holder by Font\nAwesome, nor vice versa. **Please do not use brand logos for any purpose except\nto represent the company, product, or service to which they refer.**\n\n*/\n@font-face{font-family:\"CombatPro Status Icons\";font-style:normal;font-weight:900;font-display:block;src:url(data:font/woff2;base64,d09GMgABAAAAABacAAoAAAAAMAwAABZRAwUDAAAAAAAAAAAAAAAAAAAAAAAAAAAABmAAgxTK1AgBNgIkA4FMy2gEIAWDFAcgG10vUZSpWUqisRjbimYXoohL5aERksz+/zTV/t438IbwjUZgjyVLIwc1UWTZTr07qRugUwfwk1p2G3DZZS2xllgLBO7qEy+CllgBKkj3Tl/v/tJfy18ZS1K+L9k+y7KS7Y6NGtSxAOoL71q0sKwlsLAAFhYGdg7W+P/p7G2135tE/khVkIuKsGm5qHbuPI+tGemvPOustUD6xP7kz5LXyZFsBwgqQHaQy6Rm7FIS9Cma9G2Ksojpfn4OY3mjmiNQxjL/TmNqhyb4w3QTXDjiU0UkMgX0+xSAJxz3fBAAcC/eCgA70PUvQgjPn0dA5uBtHFrwxGHr0YP7oA1r/30e/3v0OQD8b9gDANh4xFb8RCKyyIFhLM8ozEbw2P539LeQggB5WDv8i/8akIEwoAN94A6CweTgyODWwe2D04PlwcrgtYOPDz41+Mez9Oyms287+5Wzfzj34Lk/nPvzuavnyXn+fPX8v1649eLYxYmLpy9+89L1l85c+sqlpy8bl73L91z+/GgEMMKIg4Nb9uRT/287+m5hxkJzZA7Nq+YF86z5a/ML5ofMD5rvNd9jvs18rnm7eat51HSM3xmPGzcYdf19ekOv61U90se1p7WW2lNllSpfURzjY/KP5VX5bnlTZaKSl56QHgGEt+eFYI0G+EnsQAKAmynh0Ggh+n5iONmRF7C65SDZUexT59jybSdUMYYdgiwbRmzosKJCp+Q4cblKAAjbExv1SIQ9iGAOFuAmeB6AS5uP9oNEJo/1PXt+ZEfM9O+5lPM6YRJAByFgFnHfineOvxR6OSOJQBL3jxVeV1GoNIkgEAO7m1XDKDU918RHLzOGz8MvLDGTOR9qWCpLMwEnSZw/K+hsetoz2Ko5xesNo3+R9P7vmu7llZrGt810PW8ZaJypWOwJvR/nCGo6AAhrG6DuPDQByiINkoHvUbGkibhEKxTM1JuDYDG6yTOni6po+Wnhma8Huxjfk2VF15XH3MljW7YQEuUxtOjrsVJ91/UkQpj/fXvjLvk8WX48Rgh0+x3XLeow1DqQQvh26I2+QtZhD+L2CpWYn0lMuxgEmR+wpufSxGZK8UCqvOU4L3uukj53RdG4PSSm5bSfY1sWl7ldF6jbSfHjNqL9fMY5rnHba1xNla+7TlY19zW3Ga7DseezJ4m94Vmo1dicA5ZvkHCJekqte8xdsTkoTRYc23ZMpITVv7KnHudkScfn65JMNtlzf/vGtsfGilqbNJDIWjVbYsto1QsIUTCxxbefOe1UQodDhZEEVYsEJWEloSWB7fR4dIFyS0tzf6x33FF2vHCqVoDHBQS0UQ8vYA9acAoAGaXiAqGx6KsAQmyAQYQ4J5rAGoQ1GdP78S7x5Pr0Aju7ZJCkro2VNZKDIJVYtMf2sdR/YBbggFfWEbJO4aksKJpizPQzGm96jPkGr2W8maaiy4JMCfdd1k2FX3ywfoSxzHrkLw1DQ6lquq5VFcOxJctUeceS5wyO5zljTrYcXjUtybZNJW6Awcrs0NnqKs6HMJ6rxgiCW2x4FjaMRxYkKshsmoMpSDqE3+AjCbJ2/O2LEbbPzU1qPWsi27EfIaO2eobqHCaMEezhhN6aX1iYv6aoMHNXXsxH02lac1xj9hYjhAGK9DkaAK4Kj3cUN+cC5wwoscI3BQSac5lKJqSONNvctqvoIRq6LU+GofGtHHabdEXDr0v1J9a2zHxxTJf9K44kU8FxsoZt0fMZ+gjYhQJAU1ZzSKqWhDwj0+6J4+APf7il9z2ECgZ+6ENsbRVASA/7mA47sMyIfs5m3zMlKITtTAmw2XOYi8Y1xxCmFcFeqFQYxC5oGFaZvmXHatP1k2Jzg0CkJQbHy+GpTJdIpn+CWFm8PcUH06y5SMK07vbqFK5uLGWgt4zc3dkhUv6lPHo0ZiBuHQA8VxO9FbfAcXgAwC3Kxlp8pyAshCAq4TCge79uBYGyHBBOFplZp4TlWzOia7deulKELFBb4X43duSxm4vGxxz2hkKXY8e0NRGGRyiDSeVPpfY8G2pHFtaeZ3/lV1RXbl+OHdOZ62d2q2DX4zgEVlaG9NgPYX65k2lCdzz0gemyN4kpJcVaTUK/epL5M+yBM5Q1EgdJsZuQtOFe/98ggi3SNSgMXPihfHciSoK6t0kGk6xTcRV/Xpj8Z9RfGsZU2fINI+sz05JlLIzV491dG08VkKxdPLVQjqYl6ih6qGu64xialtV0jKIEv6JqlZXA07RwfCwaLxSC1LmZCDGKGi7b2rlrYXiLH1SGk02toGpWENiaGgUB2zxRAG40HPXJAnahAlvh7wHQwuDvQwI2ZNoPoco0sdmzNhVaZlBJ234QqHHpgXRXWWLpU4nma9GskYEqCGoQlGajaLvU0NbR+rfO/l466Dg5VVYIp02oubjnynImHJcJh10MgqIyZkLT8iWjtAwQVO3bh3eQjTsOckRW1CExtDH+0ghRZBW40dXRl8iL8N9hHJqwH8CtCDFAo1mCIWBYLpau69k8GvOUWWOkFEtwRkqwdQWKe6ZmkUVk6aWC56k8PwsPW19cUPtfrM5uT1WJHTekyc6iJ94Q5ssn49/r5iwmJ80d7Zw+g1/RLNcc1pCLHxiPxsP5eETLzh17dRlJdWq+Mj02Vvyesyxt+0CpuZii7N4w2aqLjM05gR19jIymOajD0Tuu1LmCVX9vzKpMGb1W4MwGk4K9cBgALRESnYzTkAaFaAX3B0qYERJFbRlTvpjqCWauchzJFL9YjC4WoAy2d9Eg27/sNh3ern6bWEtYetn+goLmIaZx2cTg08OD50nbPHd+dw9Oe7hpsrz7fA4go2v6LnK7mXrq4ujqaEAAPwAeTEEKR+E0PAzgMleBO6ctMnCCqvoVqvmkQdlSzoBZqiGoahTrqYSaQixgcijj5ft9Yeo7qaLSqmHYNmu2nbJZO2XZ6E+9369QnjmMUjm8Lr6cMzXNzCHfD77FchYlWrVtw2Dzpt7NY7eqztq6+eI1DDKZABEFYpPor6/DRlhU7nqADss5tmVVKWlqmlZxb8hmlOouQyhZEySMstxjFawjNbF2PPe6w0UodpHOSIT2Hqb8vO0UTSvTyVgmYrtH6A6of1SnVk9xB2m1SlGqEjfdulEjq53Q3vndXDVH4nXHbSDgjL5BTuMnYF4UnLJvZVIolAPWf0qqDqEJyklbAIAAXpcaOrKiG6kjAEDxHIFApLlmOhRt4TeJXLdmgRK7RFRCJEnTVRLmCywI7gqjKPQJsZESoqqaLuE4z1eW1zfW7z9zJUku4zAq77fMcv3r7vrs+o3Z5aHAj6Oka5pCOAltQny5g4mRu4KAFfIhuVjS9s1L1m22tGZhP3Pbu65xhbU/W9jFdMB/NnYHv+QlZnepsTv4pS/dYRcQzNEqnvXHAFAmgTc2M44MyOyEsa+6RaDiqq2o6DgbV45ks0c2bOw6qCr2qkixxy1S0/TqJ7ZtvXZtXVt7dGvxlOt906SLHAA3enrUIzz+M4SwF/4h0sSlHAmpcgucjJkLc5PQojoTdRkdSKzZVRqd7mOZKFKybdxfff6pGC+GhGGHkVDkWV/X70nTDLHWFaQAe4EkODXEdC6Nsrn29vRwtYVM7dZEknOuRIonpLZK4k/+BSODMUTGjAj/pfcW6+7fgv6gs3WShn+OOosELRnQc1MvleMEi+l+6/V8CJH44S5K/IlzAmEfHGuBD/lE2DORDKe7wmLx9YIkCfjl93AWlX2yCyRPiGJzziS+LJ7AQLprifeIIoCocB6yC1OwBXbCYbgRzgC4Ho5SsiNqG59cJ/HyXOYXMFB+J/Abk+G8IyVkN4sI7sw3aGKiQe3Ml60kj5GJmtMpSobfsxBNE9McM1X4coi+jmathayjEa5qhATx5la/qpfPZUERLZWuBuRebWSReAD/IqVyfNbYuiM1/ZJ+TlJ8J0gQQAwgxDLuJDLpNEdJk9OZK6DYFM3OgnPmtaReud52L3pclxVE49XDM69mqsDNN1E/Pqf5/3HE5w0fxedtKlKqDz9l0jl8ZINN9Wy9ICZez2PFm/8B/hY/AHNTmsYaqwBmNG2Np59csS8nQSMZQUGlukpckWVG0DC0NUuz62vrS+vMMmmuM9bbFEV2RUmW8eoq75pHnldF0XqgT1jbEkV1zZLRXLRFm6wsC9qttTKlGQaCsBHuchxqMA+74SiA69Tkg0SnB/2Qy7XsxRQROhnoO4gbbrXZgtWeyd6KJ9PWAtttdEZL3IZtp9AN0iPIyuUuhS1jxmaebpwe9tyfqy7N0Oyb+GVVAIRw9AMc8Mct1890oAdIaKeRb6Y8IXVFvCJ111vHr0s8HBdoj1whnzlJ0i2G0ICd0CJvJmwzSAa+kkEsWNm1uU/aZiXUjm0xAQHZIzGQeNIBWt2rl+DT6XX/1OIPJERqdNomFeW0rKqSPSN0nf7PYqhOSG5yHG5gTGaFYa8chojdfpz+cHTn3tnhbWuajrquLcoyO6QyJNe5Mp/dn6sQ9vq4wrDcBzJ6ZrSKI/wa2DAJcIBhBIEzje4WabojmD6LL5zwziThh0nXqbrZ0Nvx+9//3qKlgqIYK771h+fixwjwa0bVcXb8gb0mWzHceL4kTPINktiePwlN2MZ6suKiNgcSHWWQKoF5i4tw0zJvokxGqczzuuCW1VEsYoO72CXWLf9SgD20nTxpSNiBnTPv2BiVtNvPim3GXtU/TmKxPEwBBCYDn8JDxDTIeYvlXfIX/S4X0/QYIdPp3oHpNEfGxmMaVwxDyUz2HMedRAqtWvObW9YTgTizvrzr5pqqa3gPjkfROCI9AFzUZ44KDGJjiwAhZnN2UDeWzNI5g2CKrGvLcnNv7y4Yq18vrjcLd399mGIvBibv4QtuodfGbHK2LLYjEcuD6NU9AoMFOAQr8FJ4JwDGPc6mRcynOo5gl2YDz7XU+N1bL4gJj+KLOAlSW97RTm9WjRMngCx+csJjOI5M9CU2SMJidRc0HHfFKEwDPQXAIxHA8oZ9gjh/VNNIGef/bTh8l2ltpLlcBYmUw1w1jq6s5bkyYsmst+0RYWvVqItrB2MRlglBnLkSUTVXRjecP3p0XlNlCQlGhSB0zWzz4Oh86A4OovcCLuf8UORIiIh+rigZIguK51GWDD8vip6JpiRjnqCfy3mexOH1E31qKGZpylcp4VrjPiLmUZZMP1dqKSFiKIiCiIicmI2iKCsqG+PbZqi3LWNYinF4hx4AVHBy36mO7SFsL3GaQjJYxAWNCOc6qWMmbHMZlcc8Yeq85clgo4uaatuqhs5s2TD041IRMw+B64u2EyALHFtYj+UMnnRcX92aNItHNHYvgXqPznPKDsUgW+upjGGaRuap4SxjZirH6/fEEhp2rB9DCjtse7sJKxIo1j3ZlUHz2YuNoHELL5vvj7gM7zXO2KhZrmxYr7r9QcUY+aCm9LF9OvaSM4vJ8EXbbo9vtoMJqg2hDOYTxsjyn972cFCjJGK12PKJ23b8tt0GkCE36uGvsQcaNOE62H++NfsReAm87UQU2hBZR0j++KabinFsDdSiEvSL2NuIacnYV23SoVA2dvx00N6SJS6zh7ZFRaeY9keJKOA5EwawB4PzpvgXqpB8fbwIjq3LCscpsm47T4SUmsU9K9z/3cjQOlA0KQ3LZ11L+EDaHN9KVzSRJ5qiI0FJCg4Ot5hjv5MImYadqsoaZTPCeuwX51uxRaX9s0nKQiiKiKIYivRVRaUmGtUqCwJWVRoTE0qX3s8x5gk8x6kak+VPuMl1MU3lOF7AWm8nl4TjhM69RJZXxpJDvPjM/kaDdk2S9gt4NuyHm+AeeB68Ht4Hn4N/hx/A7+EpAOTFJApWDDRcEqP6lHROKBHSmNLzG4Fhyzm2GRHZCJRgpVeIG+X8clX6V+XhMJViokoyr0zHOaxp6fSusI+64bX6ho5HSPgirSLUTUPACF90uYVmZGI6ZfjJKAIAkeXKPH7y18mi4dezSOcS7SShgY6GtWvEAhErbcUOPbp2WgnYOxH+LSYdVPO7U3SGvf7LuOykE1vssBOreoeWWA3s5Oux5bouABI/6PgXyEXHINnaZRKobqH2GHDKKr1zhCNC+Nb9oJD5JVpm4vCknftuWR/la32BZobpCBW8WuGjn0yz2IAIGQwZpqviVyXpRoI5PQC/qJ5DcuOPe28lYgTinHPzKf4jbISZ4ThNIsblEIafWxh5298Sg+v29UmIS3y+ZI1nmRh8UEKiqLomx1TRdFUhKNU+aQulB4PrTO2PtYsP0F9ZwZc3RRudMABY6prhjyw3s7QzMq6F5fr8e9/2NiCRgA4G5ZN0w434pqQ38b1EC2QsY5FAuP6FFsFTvy+H//RwORA4U/6+6m3lI17v6HqoWAl20Rp+wLCChEWWgcct7N2OtR7P6HqxAZyRXsmFjbAAYB/Tz2NbSIMdSbsZbECGOaGQODVpVWh1moZJ9xXUK7Jh1SaIibYuW9Hvx4mWHb4Pc7mp4QBb0XSEaF4MSeFCn8TlWi3S5sXNMC3IDb9u3B6fENoW9qZyORymGI3XWkhCoegpAj8ajp7Af8IeRFCH7fAgAHoeVCgAyxBzP/IpZXtE/EkjICA/XhZRcXKfMffAyHpJBT6TPtWUJHNx2bELh37tBds55sDBSew/9Eiso8h7h/9NNQ7/9Ke1IirwvPbCF2qmqlC+OKZ6PG+zzt+B2flcMR1OIk4Op6Newz6GfG5rffx4T+hRLyz03m85P5F7iCG5Fl8E03AK3guAZ4qHMmfIuTgIoeAIzQHe22XCXY70XsuzIJWN7J9RNBy3tLBgApfldUo5TlX1Sn99zNMypfJ4Ei/5lYaqchylep65fmlh0Qxbnchd93qH+JCmhUgyuunQTui8sGKGyFk8CywOQ1NJkHwNUcfUMwTDYR8MNLQzUdM6D0K7kwPwP4dbZQ52wa0Arq+YijbbgQepaNtcRkiiKBKpOIAJ4ZaCkvtfZMgQdShzuM92gRHUNR01USQM92easqwI+CaXlnTA6/RoxrK09vmwuoT18V2xR1jBthVUJEljpABnKLxnjIA/yCel0ul8td4z0v3xASAAJ3Dwb8L+t/9D65qLkkrgbYOfv+LO+2D6b6/93OJp7RQACZp0IsCPfrOk/TOu4hZ+8+vYBg5MtkgKLZm1vNYGgG2IpFbOgUo/ZQooTSeGha76cDhSCwFgAHCMngVnBeUNpvX0IcYC6lhljaEePUMTPsOkvH4E5AiGCdJrQMtoOL4Dbx+vZ8EfcB5X8AkC5C2kz1Xyi9zD3P/zJt8VkuJB4TNiWvqa+Ht6g8RJSzKT08o98m+UOeU7qqcuqb/QZuqr2kX9iP5m/ZvGB0zdvMM6ZL/a/rMz76w433Mf8pZ9HhAA6vA0aIw+NkDmPhyFE8AB8jIAbAbAN0FYB5s3IaBAaxMOZuCOnfKbCHAzvPuNEmEzirAAZ2AZHoS7YQlug9vhXoigCjfBFESwHc7A6dKFt8IDcAvcI9Ypm1houxFuGFuLjzc4AxEcRNp2H9yD9l1wU8ZK66C95E7CEtzcMRpl3hG45QFrq6X6Jx5BE5pQhw1QgwQSaEICM9CEBu3lUM1c/P6BrDlnTeuIBmyoNkVfEAbhTtcffw7eAAAAAA==) format(\"woff2\")}\n@font-face{font-family:\"CombatPro Status Icons\";font-style:normal;font-weight:400;font-display:block;src:url(data:font/woff2;base64,d09GMgABAAAAAANIAAoAAAAABeAAAAMAAwUDAAAAAAAAAAAAAAAAAAAAAAAAAAAABmAAPMqERgE2AiQDDMsIBCAFgyAHIBsvBUAuCmxwoXaTSs8thlLEPMO3dYuP/BY8/+33+31mrmAWbR4iYkkrqbAIzSOlkiDJt/rv4ZomX+RcAfPpp0ApJEOSgHKKXNWA3SaBNCkP7MzsGAOuwQce9easxVVXufkTx0yXibNKgd2UqtMydQ20e6Hde6RXETW/ujF24YKSTG76i1U3wJJfucAG6cTrCFoa+Z+Ym6LC1oj4MB9F3Qe6eP2Bn668eoG8MQMEQGrwPWAAKEADUTQCTotU4HgEtUfM8xDEfIdeXW8CaPBeFZJX4oq0Iam2PGF1rTrlBjc6bSWVbDWBAInkCAhRRRNmJTvS4CSd2px/U5FOJAwgiJKci44wuNXFv9EJIZQSIpEcf+K/IT46MDg+XlVJczif6zNwLRQSGFzSCNFey+r1VDKZshO9UjrVV84oZZiYgvqcTxdsG3EFQ96yA6IUQbbXo87khYwybdacIXI2B/ABzVJVLDcQVpePg1QEpDM+ITurCA4q3iJt3mxVS9iWHFY33CMVf10GgDiZOaxEuAhHAGhWhHxBfq3X3vJWKirsssxuAJ01GoOtcinXvZedIrWQSYVDroBgMCa9wvJS6LWvfh5yNYwpEGy3SnQYNc/zBCcM6rUtLgCmNxqDM3K0B558oCf2mHAQPwT5Q77/DXvb/RmTibmDkrqeowBY/IHE6naaklAwnUilIJJIxEuJrMwzLGn2MMKDwT67HROgvuBnHx1+7LuXYqka2yqk0lMVZhy+itkKfxkHCWjbhL7qCMz4Bv7sLg0BvN9uHAF81Dv7XWIIPxx8An+2WV0UwB0IrNVyCgqfOhCwFt2PpjlnHyWAxJ7kMk4jlgNBIe4YQqZChiKEWYam0ragxbBZdHc7DqUJQQ127Dqzb82KVYeMVAvSGM12IJ0rr3NiyYGqt0bghvJ5cw71JvIOY0Aq7iMH8LZZyH/dgX5LVhzZNGcfswzcw5as98Cah9so6ZwFsuXKU5cIoNSi6AkGO/u2cbxPupxRrMQi2fPSTtipnSosa3ENAQAA) format(\"woff2\")}\n.fa-solid,.fa-regular{display:inline-block;font-style:normal;line-height:1;text-rendering:auto;-webkit-font-smoothing:antialiased}\n.fa-solid::before,.fa-regular::before{font-family:\"CombatPro Status Icons\"!important;font-style:normal;font-weight:900!important}\n.fa-regular::before{font-weight:400!important}\n.fa-spin{animation:cp-icon-spin 2s linear infinite}@keyframes cp-icon-spin{to{transform:rotate(360deg)}}\n.fa-angle-down::before{content:\"\\f107\"}\n.fa-atom::before{content:\"\\f5d2\"}\n.fa-box::before{content:\"\\f466\"}\n.fa-briefcase::before{content:\"\\f0b1\"}\n.fa-building-columns::before{content:\"\\f19c\"}\n.fa-campground::before{content:\"\\f6bb\"}\n.fa-chevron-down::before{content:\"\\f078\"}\n.fa-chevron-left::before{content:\"\\f053\"}\n.fa-chevron-right::before{content:\"\\f054\"}\n.fa-circle-minus::before{content:\"\\f056\"}\n.fa-circle-plus::before{content:\"\\f055\"}\n.fa-city::before{content:\"\\f64f\"}\n.fa-clipboard::before{content:\"\\f328\"}\n.fa-clock::before{content:\"\\f017\"}\n.fa-coins::before{content:\"\\f51e\"}\n.fa-compress::before{content:\"\\f066\"}\n.fa-crown::before{content:\"\\f521\"}\n.fa-expand::before{content:\"\\f065\"}\n.fa-eye::before{content:\"\\f06e\"}\n.fa-eye-slash::before{content:\"\\f070\"}\n.fa-file-export::before{content:\"\\f56e\"}\n.fa-fire::before{content:\"\\f06d\"}\n.fa-flag::before{content:\"\\f024\"}\n.fa-gear::before{content:\"\\f013\"}\n.fa-images::before{content:\"\\f302\"}\n.fa-landmark::before{content:\"\\f66f\"}\n.fa-link::before{content:\"\\f0c1\"}\n.fa-list-check::before{content:\"\\f0ae\"}\n.fa-location-dot::before{content:\"\\f3c5\"}\n.fa-magnifying-glass::before{content:\"\\f002\"}\n.fa-map::before{content:\"\\f279\"}\n.fa-minus::before{content:\"\\f068\"}\n.fa-mountain::before{content:\"\\f6fc\"}\n.fa-mug-hot::before{content:\"\\f7b6\"}\n.fa-newspaper::before{content:\"\\f1ea\"}\n.fa-pen::before{content:\"\\f304\"}\n.fa-plus::before{content:\"\\2b\"}\n.fa-rotate-left::before{content:\"\\f2ea\"}\n.fa-rotate-right::before{content:\"\\f2f9\"}\n.fa-scroll::before{content:\"\\f70e\"}\n.fa-shield::before{content:\"\\f132\"}\n.fa-skull-crossbones::before{content:\"\\f714\"}\n.fa-star::before{content:\"\\f005\"}\n.fa-trash-can::before{content:\"\\f2ed\"}\n.fa-tree::before{content:\"\\f1bb\"}\n.fa-upload::before{content:\"\\f093\"}\n.fa-user::before{content:\"\\f007\"}\n.fa-wand-magic-sparkles::before{content:\"\\e2ca\"}\n.fa-water::before{content:\"\\f773\"}\n.fa-xmark::before{content:\"\\f00d\"}";
  const replayProseJQuery = "/*!\n * jQuery 3.7.1\n * Copyright OpenJS Foundation and other contributors, https://openjsf.org/\n *\n * Permission is hereby granted, free of charge, to any person obtaining\n * a copy of this software and associated documentation files (the\n * \"Software\"), to deal in the Software without restriction, including\n * without limitation the rights to use, copy, modify, merge, publish,\n * distribute, sublicense, and/or sell copies of the Software, and to\n * permit persons to whom the Software is furnished to do so, subject to\n * the following conditions:\n *\n * The above copyright notice and this permission notice shall be\n * included in all copies or substantial portions of the Software.\n *\n * THE SOFTWARE IS PROVIDED \"AS IS\", WITHOUT WARRANTY OF ANY KIND,\n * EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF\n * MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND\n * NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE\n * LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION\n * OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION\n * WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.\n */\n/*! jQuery v3.7.1 | (c) OpenJS Foundation and other contributors | jquery.org/license */\n!function(e,t){\"use strict\";\"object\"==typeof module&&\"object\"==typeof module.exports?module.exports=e.document?t(e,!0):function(e){if(!e.document)throw new Error(\"jQuery requires a window with a document\");return t(e)}:t(e)}(\"undefined\"!=typeof window?window:this,function(ie,e){\"use strict\";var oe=[],r=Object.getPrototypeOf,ae=oe.slice,g=oe.flat?function(e){return oe.flat.call(e)}:function(e){return oe.concat.apply([],e)},s=oe.push,se=oe.indexOf,n={},i=n.toString,ue=n.hasOwnProperty,o=ue.toString,a=o.call(Object),le={},v=function(e){return\"function\"==typeof e&&\"number\"!=typeof e.nodeType&&\"function\"!=typeof e.item},y=function(e){return null!=e&&e===e.window},C=ie.document,u={type:!0,src:!0,nonce:!0,noModule:!0};function m(e,t,n){var r,i,o=(n=n||C).createElement(\"script\");if(o.text=e,t)for(r in u)(i=t[r]||t.getAttribute&&t.getAttribute(r))&&o.setAttribute(r,i);n.head.appendChild(o).parentNode.removeChild(o)}function x(e){return null==e?e+\"\":\"object\"==typeof e||\"function\"==typeof e?n[i.call(e)]||\"object\":typeof e}var t=\"3.7.1\",l=/HTML$/i,ce=function(e,t){return new ce.fn.init(e,t)};function c(e){var t=!!e&&\"length\"in e&&e.length,n=x(e);return!v(e)&&!y(e)&&(\"array\"===n||0===t||\"number\"==typeof t&&0<t&&t-1 in e)}function fe(e,t){return e.nodeName&&e.nodeName.toLowerCase()===t.toLowerCase()}ce.fn=ce.prototype={jquery:t,constructor:ce,length:0,toArray:function(){return ae.call(this)},get:function(e){return null==e?ae.call(this):e<0?this[e+this.length]:this[e]},pushStack:function(e){var t=ce.merge(this.constructor(),e);return t.prevObject=this,t},each:function(e){return ce.each(this,e)},map:function(n){return this.pushStack(ce.map(this,function(e,t){return n.call(e,t,e)}))},slice:function(){return this.pushStack(ae.apply(this,arguments))},first:function(){return this.eq(0)},last:function(){return this.eq(-1)},even:function(){return this.pushStack(ce.grep(this,function(e,t){return(t+1)%2}))},odd:function(){return this.pushStack(ce.grep(this,function(e,t){return t%2}))},eq:function(e){var t=this.length,n=+e+(e<0?t:0);return this.pushStack(0<=n&&n<t?[this[n]]:[])},end:function(){return this.prevObject||this.constructor()},push:s,sort:oe.sort,splice:oe.splice},ce.extend=ce.fn.extend=function(){var e,t,n,r,i,o,a=arguments[0]||{},s=1,u=arguments.length,l=!1;for(\"boolean\"==typeof a&&(l=a,a=arguments[s]||{},s++),\"object\"==typeof a||v(a)||(a={}),s===u&&(a=this,s--);s<u;s++)if(null!=(e=arguments[s]))for(t in e)r=e[t],\"__proto__\"!==t&&a!==r&&(l&&r&&(ce.isPlainObject(r)||(i=Array.isArray(r)))?(n=a[t],o=i&&!Array.isArray(n)?[]:i||ce.isPlainObject(n)?n:{},i=!1,a[t]=ce.extend(l,o,r)):void 0!==r&&(a[t]=r));return a},ce.extend({expando:\"jQuery\"+(t+Math.random()).replace(/\\D/g,\"\"),isReady:!0,error:function(e){throw new Error(e)},noop:function(){},isPlainObject:function(e){var t,n;return!(!e||\"[object Object]\"!==i.call(e))&&(!(t=r(e))||\"function\"==typeof(n=ue.call(t,\"constructor\")&&t.constructor)&&o.call(n)===a)},isEmptyObject:function(e){var t;for(t in e)return!1;return!0},globalEval:function(e,t,n){m(e,{nonce:t&&t.nonce},n)},each:function(e,t){var n,r=0;if(c(e)){for(n=e.length;r<n;r++)if(!1===t.call(e[r],r,e[r]))break}else for(r in e)if(!1===t.call(e[r],r,e[r]))break;return e},text:function(e){var t,n=\"\",r=0,i=e.nodeType;if(!i)while(t=e[r++])n+=ce.text(t);return 1===i||11===i?e.textContent:9===i?e.documentElement.textContent:3===i||4===i?e.nodeValue:n},makeArray:function(e,t){var n=t||[];return null!=e&&(c(Object(e))?ce.merge(n,\"string\"==typeof e?[e]:e):s.call(n,e)),n},inArray:function(e,t,n){return null==t?-1:se.call(t,e,n)},isXMLDoc:function(e){var t=e&&e.namespaceURI,n=e&&(e.ownerDocument||e).documentElement;return!l.test(t||n&&n.nodeName||\"HTML\")},merge:function(e,t){for(var n=+t.length,r=0,i=e.length;r<n;r++)e[i++]=t[r];return e.length=i,e},grep:function(e,t,n){for(var r=[],i=0,o=e.length,a=!n;i<o;i++)!t(e[i],i)!==a&&r.push(e[i]);return r},map:function(e,t,n){var r,i,o=0,a=[];if(c(e))for(r=e.length;o<r;o++)null!=(i=t(e[o],o,n))&&a.push(i);else for(o in e)null!=(i=t(e[o],o,n))&&a.push(i);return g(a)},guid:1,support:le}),\"function\"==typeof Symbol&&(ce.fn[Symbol.iterator]=oe[Symbol.iterator]),ce.each(\"Boolean Number String Function Array Date RegExp Object Error Symbol\".split(\" \"),function(e,t){n[\"[object \"+t+\"]\"]=t.toLowerCase()});var pe=oe.pop,de=oe.sort,he=oe.splice,ge=\"[\\\\x20\\\\t\\\\r\\\\n\\\\f]\",ve=new RegExp(\"^\"+ge+\"+|((?:^|[^\\\\\\\\])(?:\\\\\\\\.)*)\"+ge+\"+$\",\"g\");ce.contains=function(e,t){var n=t&&t.parentNode;return e===n||!(!n||1!==n.nodeType||!(e.contains?e.contains(n):e.compareDocumentPosition&&16&e.compareDocumentPosition(n)))};var f=/([\\0-\\x1f\\x7f]|^-?\\d)|^-$|[^\\x80-\\uFFFF\\w-]/g;function p(e,t){return t?\"\\0\"===e?\"\\ufffd\":e.slice(0,-1)+\"\\\\\"+e.charCodeAt(e.length-1).toString(16)+\" \":\"\\\\\"+e}ce.escapeSelector=function(e){return(e+\"\").replace(f,p)};var ye=C,me=s;!function(){var e,b,w,o,a,T,r,C,d,i,k=me,S=ce.expando,E=0,n=0,s=W(),c=W(),u=W(),h=W(),l=function(e,t){return e===t&&(a=!0),0},f=\"checked|selected|async|autofocus|autoplay|controls|defer|disabled|hidden|ismap|loop|multiple|open|readonly|required|scoped\",t=\"(?:\\\\\\\\[\\\\da-fA-F]{1,6}\"+ge+\"?|\\\\\\\\[^\\\\r\\\\n\\\\f]|[\\\\w-]|[^\\0-\\\\x7f])+\",p=\"\\\\[\"+ge+\"*(\"+t+\")(?:\"+ge+\"*([*^$|!~]?=)\"+ge+\"*(?:'((?:\\\\\\\\.|[^\\\\\\\\'])*)'|\\\"((?:\\\\\\\\.|[^\\\\\\\\\\\"])*)\\\"|(\"+t+\"))|)\"+ge+\"*\\\\]\",g=\":(\"+t+\")(?:\\\\((('((?:\\\\\\\\.|[^\\\\\\\\'])*)'|\\\"((?:\\\\\\\\.|[^\\\\\\\\\\\"])*)\\\")|((?:\\\\\\\\.|[^\\\\\\\\()[\\\\]]|\"+p+\")*)|.*)\\\\)|)\",v=new RegExp(ge+\"+\",\"g\"),y=new RegExp(\"^\"+ge+\"*,\"+ge+\"*\"),m=new RegExp(\"^\"+ge+\"*([>+~]|\"+ge+\")\"+ge+\"*\"),x=new RegExp(ge+\"|>\"),j=new RegExp(g),A=new RegExp(\"^\"+t+\"$\"),D={ID:new RegExp(\"^#(\"+t+\")\"),CLASS:new RegExp(\"^\\\\.(\"+t+\")\"),TAG:new RegExp(\"^(\"+t+\"|[*])\"),ATTR:new RegExp(\"^\"+p),PSEUDO:new RegExp(\"^\"+g),CHILD:new RegExp(\"^:(only|first|last|nth|nth-last)-(child|of-type)(?:\\\\(\"+ge+\"*(even|odd|(([+-]|)(\\\\d*)n|)\"+ge+\"*(?:([+-]|)\"+ge+\"*(\\\\d+)|))\"+ge+\"*\\\\)|)\",\"i\"),bool:new RegExp(\"^(?:\"+f+\")$\",\"i\"),needsContext:new RegExp(\"^\"+ge+\"*[>+~]|:(even|odd|eq|gt|lt|nth|first|last)(?:\\\\(\"+ge+\"*((?:-\\\\d)?\\\\d*)\"+ge+\"*\\\\)|)(?=[^-]|$)\",\"i\")},N=/^(?:input|select|textarea|button)$/i,q=/^h\\d$/i,L=/^(?:#([\\w-]+)|(\\w+)|\\.([\\w-]+))$/,H=/[+~]/,O=new RegExp(\"\\\\\\\\[\\\\da-fA-F]{1,6}\"+ge+\"?|\\\\\\\\([^\\\\r\\\\n\\\\f])\",\"g\"),P=function(e,t){var n=\"0x\"+e.slice(1)-65536;return t||(n<0?String.fromCharCode(n+65536):String.fromCharCode(n>>10|55296,1023&n|56320))},M=function(){V()},R=J(function(e){return!0===e.disabled&&fe(e,\"fieldset\")},{dir:\"parentNode\",next:\"legend\"});try{k.apply(oe=ae.call(ye.childNodes),ye.childNodes),oe[ye.childNodes.length].nodeType}catch(e){k={apply:function(e,t){me.apply(e,ae.call(t))},call:function(e){me.apply(e,ae.call(arguments,1))}}}function I(t,e,n,r){var i,o,a,s,u,l,c,f=e&&e.ownerDocument,p=e?e.nodeType:9;if(n=n||[],\"string\"!=typeof t||!t||1!==p&&9!==p&&11!==p)return n;if(!r&&(V(e),e=e||T,C)){if(11!==p&&(u=L.exec(t)))if(i=u[1]){if(9===p){if(!(a=e.getElementById(i)))return n;if(a.id===i)return k.call(n,a),n}else if(f&&(a=f.getElementById(i))&&I.contains(e,a)&&a.id===i)return k.call(n,a),n}else{if(u[2])return k.apply(n,e.getElementsByTagName(t)),n;if((i=u[3])&&e.getElementsByClassName)return k.apply(n,e.getElementsByClassName(i)),n}if(!(h[t+\" \"]||d&&d.test(t))){if(c=t,f=e,1===p&&(x.test(t)||m.test(t))){(f=H.test(t)&&U(e.parentNode)||e)==e&&le.scope||((s=e.getAttribute(\"id\"))?s=ce.escapeSelector(s):e.setAttribute(\"id\",s=S)),o=(l=Y(t)).length;while(o--)l[o]=(s?\"#\"+s:\":scope\")+\" \"+Q(l[o]);c=l.join(\",\")}try{return k.apply(n,f.querySelectorAll(c)),n}catch(e){h(t,!0)}finally{s===S&&e.removeAttribute(\"id\")}}}return re(t.replace(ve,\"$1\"),e,n,r)}function W(){var r=[];return function e(t,n){return r.push(t+\" \")>b.cacheLength&&delete e[r.shift()],e[t+\" \"]=n}}function F(e){return e[S]=!0,e}function $(e){var t=T.createElement(\"fieldset\");try{return!!e(t)}catch(e){return!1}finally{t.parentNode&&t.parentNode.removeChild(t),t=null}}function B(t){return function(e){return fe(e,\"input\")&&e.type===t}}function _(t){return function(e){return(fe(e,\"input\")||fe(e,\"button\"))&&e.type===t}}function z(t){return function(e){return\"form\"in e?e.parentNode&&!1===e.disabled?\"label\"in e?\"label\"in e.parentNode?e.parentNode.disabled===t:e.disabled===t:e.isDisabled===t||e.isDisabled!==!t&&R(e)===t:e.disabled===t:\"label\"in e&&e.disabled===t}}function X(a){return F(function(o){return o=+o,F(function(e,t){var n,r=a([],e.length,o),i=r.length;while(i--)e[n=r[i]]&&(e[n]=!(t[n]=e[n]))})})}function U(e){return e&&\"undefined\"!=typeof e.getElementsByTagName&&e}function V(e){var t,n=e?e.ownerDocument||e:ye;return n!=T&&9===n.nodeType&&n.documentElement&&(r=(T=n).documentElement,C=!ce.isXMLDoc(T),i=r.matches||r.webkitMatchesSelector||r.msMatchesSelector,r.msMatchesSelector&&ye!=T&&(t=T.defaultView)&&t.top!==t&&t.addEventListener(\"unload\",M),le.getById=$(function(e){return r.appendChild(e).id=ce.expando,!T.getElementsByName||!T.getElementsByName(ce.expando).length}),le.disconnectedMatch=$(function(e){return i.call(e,\"*\")}),le.scope=$(function(){return T.querySelectorAll(\":scope\")}),le.cssHas=$(function(){try{return T.querySelector(\":has(*,:jqfake)\"),!1}catch(e){return!0}}),le.getById?(b.filter.ID=function(e){var t=e.replace(O,P);return function(e){return e.getAttribute(\"id\")===t}},b.find.ID=function(e,t){if(\"undefined\"!=typeof t.getElementById&&C){var n=t.getElementById(e);return n?[n]:[]}}):(b.filter.ID=function(e){var n=e.replace(O,P);return function(e){var t=\"undefined\"!=typeof e.getAttributeNode&&e.getAttributeNode(\"id\");return t&&t.value===n}},b.find.ID=function(e,t){if(\"undefined\"!=typeof t.getElementById&&C){var n,r,i,o=t.getElementById(e);if(o){if((n=o.getAttributeNode(\"id\"))&&n.value===e)return[o];i=t.getElementsByName(e),r=0;while(o=i[r++])if((n=o.getAttributeNode(\"id\"))&&n.value===e)return[o]}return[]}}),b.find.TAG=function(e,t){return\"undefined\"!=typeof t.getElementsByTagName?t.getElementsByTagName(e):t.querySelectorAll(e)},b.find.CLASS=function(e,t){if(\"undefined\"!=typeof t.getElementsByClassName&&C)return t.getElementsByClassName(e)},d=[],$(function(e){var t;r.appendChild(e).innerHTML=\"<a id='\"+S+\"' href='' disabled='disabled'></a><select id='\"+S+\"-\\r\\\\' disabled='disabled'><option selected=''></option></select>\",e.querySelectorAll(\"[selected]\").length||d.push(\"\\\\[\"+ge+\"*(?:value|\"+f+\")\"),e.querySelectorAll(\"[id~=\"+S+\"-]\").length||d.push(\"~=\"),e.querySelectorAll(\"a#\"+S+\"+*\").length||d.push(\".#.+[+~]\"),e.querySelectorAll(\":checked\").length||d.push(\":checked\"),(t=T.createElement(\"input\")).setAttribute(\"type\",\"hidden\"),e.appendChild(t).setAttribute(\"name\",\"D\"),r.appendChild(e).disabled=!0,2!==e.querySelectorAll(\":disabled\").length&&d.push(\":enabled\",\":disabled\"),(t=T.createElement(\"input\")).setAttribute(\"name\",\"\"),e.appendChild(t),e.querySelectorAll(\"[name='']\").length||d.push(\"\\\\[\"+ge+\"*name\"+ge+\"*=\"+ge+\"*(?:''|\\\"\\\")\")}),le.cssHas||d.push(\":has\"),d=d.length&&new RegExp(d.join(\"|\")),l=function(e,t){if(e===t)return a=!0,0;var n=!e.compareDocumentPosition-!t.compareDocumentPosition;return n||(1&(n=(e.ownerDocument||e)==(t.ownerDocument||t)?e.compareDocumentPosition(t):1)||!le.sortDetached&&t.compareDocumentPosition(e)===n?e===T||e.ownerDocument==ye&&I.contains(ye,e)?-1:t===T||t.ownerDocument==ye&&I.contains(ye,t)?1:o?se.call(o,e)-se.call(o,t):0:4&n?-1:1)}),T}for(e in I.matches=function(e,t){return I(e,null,null,t)},I.matchesSelector=function(e,t){if(V(e),C&&!h[t+\" \"]&&(!d||!d.test(t)))try{var n=i.call(e,t);if(n||le.disconnectedMatch||e.document&&11!==e.document.nodeType)return n}catch(e){h(t,!0)}return 0<I(t,T,null,[e]).length},I.contains=function(e,t){return(e.ownerDocument||e)!=T&&V(e),ce.contains(e,t)},I.attr=function(e,t){(e.ownerDocument||e)!=T&&V(e);var n=b.attrHandle[t.toLowerCase()],r=n&&ue.call(b.attrHandle,t.toLowerCase())?n(e,t,!C):void 0;return void 0!==r?r:e.getAttribute(t)},I.error=function(e){throw new Error(\"Syntax error, unrecognized expression: \"+e)},ce.uniqueSort=function(e){var t,n=[],r=0,i=0;if(a=!le.sortStable,o=!le.sortStable&&ae.call(e,0),de.call(e,l),a){while(t=e[i++])t===e[i]&&(r=n.push(i));while(r--)he.call(e,n[r],1)}return o=null,e},ce.fn.uniqueSort=function(){return this.pushStack(ce.uniqueSort(ae.apply(this)))},(b=ce.expr={cacheLength:50,createPseudo:F,match:D,attrHandle:{},find:{},relative:{\">\":{dir:\"parentNode\",first:!0},\" \":{dir:\"parentNode\"},\"+\":{dir:\"previousSibling\",first:!0},\"~\":{dir:\"previousSibling\"}},preFilter:{ATTR:function(e){return e[1]=e[1].replace(O,P),e[3]=(e[3]||e[4]||e[5]||\"\").replace(O,P),\"~=\"===e[2]&&(e[3]=\" \"+e[3]+\" \"),e.slice(0,4)},CHILD:function(e){return e[1]=e[1].toLowerCase(),\"nth\"===e[1].slice(0,3)?(e[3]||I.error(e[0]),e[4]=+(e[4]?e[5]+(e[6]||1):2*(\"even\"===e[3]||\"odd\"===e[3])),e[5]=+(e[7]+e[8]||\"odd\"===e[3])):e[3]&&I.error(e[0]),e},PSEUDO:function(e){var t,n=!e[6]&&e[2];return D.CHILD.test(e[0])?null:(e[3]?e[2]=e[4]||e[5]||\"\":n&&j.test(n)&&(t=Y(n,!0))&&(t=n.indexOf(\")\",n.length-t)-n.length)&&(e[0]=e[0].slice(0,t),e[2]=n.slice(0,t)),e.slice(0,3))}},filter:{TAG:function(e){var t=e.replace(O,P).toLowerCase();return\"*\"===e?function(){return!0}:function(e){return fe(e,t)}},CLASS:function(e){var t=s[e+\" \"];return t||(t=new RegExp(\"(^|\"+ge+\")\"+e+\"(\"+ge+\"|$)\"))&&s(e,function(e){return t.test(\"string\"==typeof e.className&&e.className||\"undefined\"!=typeof e.getAttribute&&e.getAttribute(\"class\")||\"\")})},ATTR:function(n,r,i){return function(e){var t=I.attr(e,n);return null==t?\"!=\"===r:!r||(t+=\"\",\"=\"===r?t===i:\"!=\"===r?t!==i:\"^=\"===r?i&&0===t.indexOf(i):\"*=\"===r?i&&-1<t.indexOf(i):\"$=\"===r?i&&t.slice(-i.length)===i:\"~=\"===r?-1<(\" \"+t.replace(v,\" \")+\" \").indexOf(i):\"|=\"===r&&(t===i||t.slice(0,i.length+1)===i+\"-\"))}},CHILD:function(d,e,t,h,g){var v=\"nth\"!==d.slice(0,3),y=\"last\"!==d.slice(-4),m=\"of-type\"===e;return 1===h&&0===g?function(e){return!!e.parentNode}:function(e,t,n){var r,i,o,a,s,u=v!==y?\"nextSibling\":\"previousSibling\",l=e.parentNode,c=m&&e.nodeName.toLowerCase(),f=!n&&!m,p=!1;if(l){if(v){while(u){o=e;while(o=o[u])if(m?fe(o,c):1===o.nodeType)return!1;s=u=\"only\"===d&&!s&&\"nextSibling\"}return!0}if(s=[y?l.firstChild:l.lastChild],y&&f){p=(a=(r=(i=l[S]||(l[S]={}))[d]||[])[0]===E&&r[1])&&r[2],o=a&&l.childNodes[a];while(o=++a&&o&&o[u]||(p=a=0)||s.pop())if(1===o.nodeType&&++p&&o===e){i[d]=[E,a,p];break}}else if(f&&(p=a=(r=(i=e[S]||(e[S]={}))[d]||[])[0]===E&&r[1]),!1===p)while(o=++a&&o&&o[u]||(p=a=0)||s.pop())if((m?fe(o,c):1===o.nodeType)&&++p&&(f&&((i=o[S]||(o[S]={}))[d]=[E,p]),o===e))break;return(p-=g)===h||p%h==0&&0<=p/h}}},PSEUDO:function(e,o){var t,a=b.pseudos[e]||b.setFilters[e.toLowerCase()]||I.error(\"unsupported pseudo: \"+e);return a[S]?a(o):1<a.length?(t=[e,e,\"\",o],b.setFilters.hasOwnProperty(e.toLowerCase())?F(function(e,t){var n,r=a(e,o),i=r.length;while(i--)e[n=se.call(e,r[i])]=!(t[n]=r[i])}):function(e){return a(e,0,t)}):a}},pseudos:{not:F(function(e){var r=[],i=[],s=ne(e.replace(ve,\"$1\"));return s[S]?F(function(e,t,n,r){var i,o=s(e,null,r,[]),a=e.length;while(a--)(i=o[a])&&(e[a]=!(t[a]=i))}):function(e,t,n){return r[0]=e,s(r,null,n,i),r[0]=null,!i.pop()}}),has:F(function(t){return function(e){return 0<I(t,e).length}}),contains:F(function(t){return t=t.replace(O,P),function(e){return-1<(e.textContent||ce.text(e)).indexOf(t)}}),lang:F(function(n){return A.test(n||\"\")||I.error(\"unsupported lang: \"+n),n=n.replace(O,P).toLowerCase(),function(e){var t;do{if(t=C?e.lang:e.getAttribute(\"xml:lang\")||e.getAttribute(\"lang\"))return(t=t.toLowerCase())===n||0===t.indexOf(n+\"-\")}while((e=e.parentNode)&&1===e.nodeType);return!1}}),target:function(e){var t=ie.location&&ie.location.hash;return t&&t.slice(1)===e.id},root:function(e){return e===r},focus:function(e){return e===function(){try{return T.activeElement}catch(e){}}()&&T.hasFocus()&&!!(e.type||e.href||~e.tabIndex)},enabled:z(!1),disabled:z(!0),checked:function(e){return fe(e,\"input\")&&!!e.checked||fe(e,\"option\")&&!!e.selected},selected:function(e){return e.parentNode&&e.parentNode.selectedIndex,!0===e.selected},empty:function(e){for(e=e.firstChild;e;e=e.nextSibling)if(e.nodeType<6)return!1;return!0},parent:function(e){return!b.pseudos.empty(e)},header:function(e){return q.test(e.nodeName)},input:function(e){return N.test(e.nodeName)},button:function(e){return fe(e,\"input\")&&\"button\"===e.type||fe(e,\"button\")},text:function(e){var t;return fe(e,\"input\")&&\"text\"===e.type&&(null==(t=e.getAttribute(\"type\"))||\"text\"===t.toLowerCase())},first:X(function(){return[0]}),last:X(function(e,t){return[t-1]}),eq:X(function(e,t,n){return[n<0?n+t:n]}),even:X(function(e,t){for(var n=0;n<t;n+=2)e.push(n);return e}),odd:X(function(e,t){for(var n=1;n<t;n+=2)e.push(n);return e}),lt:X(function(e,t,n){var r;for(r=n<0?n+t:t<n?t:n;0<=--r;)e.push(r);return e}),gt:X(function(e,t,n){for(var r=n<0?n+t:n;++r<t;)e.push(r);return e})}}).pseudos.nth=b.pseudos.eq,{radio:!0,checkbox:!0,file:!0,password:!0,image:!0})b.pseudos[e]=B(e);for(e in{submit:!0,reset:!0})b.pseudos[e]=_(e);function G(){}function Y(e,t){var n,r,i,o,a,s,u,l=c[e+\" \"];if(l)return t?0:l.slice(0);a=e,s=[],u=b.preFilter;while(a){for(o in n&&!(r=y.exec(a))||(r&&(a=a.slice(r[0].length)||a),s.push(i=[])),n=!1,(r=m.exec(a))&&(n=r.shift(),i.push({value:n,type:r[0].replace(ve,\" \")}),a=a.slice(n.length)),b.filter)!(r=D[o].exec(a))||u[o]&&!(r=u[o](r))||(n=r.shift(),i.push({value:n,type:o,matches:r}),a=a.slice(n.length));if(!n)break}return t?a.length:a?I.error(e):c(e,s).slice(0)}function Q(e){for(var t=0,n=e.length,r=\"\";t<n;t++)r+=e[t].value;return r}function J(a,e,t){var s=e.dir,u=e.next,l=u||s,c=t&&\"parentNode\"===l,f=n++;return e.first?function(e,t,n){while(e=e[s])if(1===e.nodeType||c)return a(e,t,n);return!1}:function(e,t,n){var r,i,o=[E,f];if(n){while(e=e[s])if((1===e.nodeType||c)&&a(e,t,n))return!0}else while(e=e[s])if(1===e.nodeType||c)if(i=e[S]||(e[S]={}),u&&fe(e,u))e=e[s]||e;else{if((r=i[l])&&r[0]===E&&r[1]===f)return o[2]=r[2];if((i[l]=o)[2]=a(e,t,n))return!0}return!1}}function K(i){return 1<i.length?function(e,t,n){var r=i.length;while(r--)if(!i[r](e,t,n))return!1;return!0}:i[0]}function Z(e,t,n,r,i){for(var o,a=[],s=0,u=e.length,l=null!=t;s<u;s++)(o=e[s])&&(n&&!n(o,r,i)||(a.push(o),l&&t.push(s)));return a}function ee(d,h,g,v,y,e){return v&&!v[S]&&(v=ee(v)),y&&!y[S]&&(y=ee(y,e)),F(function(e,t,n,r){var i,o,a,s,u=[],l=[],c=t.length,f=e||function(e,t,n){for(var r=0,i=t.length;r<i;r++)I(e,t[r],n);return n}(h||\"*\",n.nodeType?[n]:n,[]),p=!d||!e&&h?f:Z(f,u,d,n,r);if(g?g(p,s=y||(e?d:c||v)?[]:t,n,r):s=p,v){i=Z(s,l),v(i,[],n,r),o=i.length;while(o--)(a=i[o])&&(s[l[o]]=!(p[l[o]]=a))}if(e){if(y||d){if(y){i=[],o=s.length;while(o--)(a=s[o])&&i.push(p[o]=a);y(null,s=[],i,r)}o=s.length;while(o--)(a=s[o])&&-1<(i=y?se.call(e,a):u[o])&&(e[i]=!(t[i]=a))}}else s=Z(s===t?s.splice(c,s.length):s),y?y(null,t,s,r):k.apply(t,s)})}function te(e){for(var i,t,n,r=e.length,o=b.relative[e[0].type],a=o||b.relative[\" \"],s=o?1:0,u=J(function(e){return e===i},a,!0),l=J(function(e){return-1<se.call(i,e)},a,!0),c=[function(e,t,n){var r=!o&&(n||t!=w)||((i=t).nodeType?u(e,t,n):l(e,t,n));return i=null,r}];s<r;s++)if(t=b.relative[e[s].type])c=[J(K(c),t)];else{if((t=b.filter[e[s].type].apply(null,e[s].matches))[S]){for(n=++s;n<r;n++)if(b.relative[e[n].type])break;return ee(1<s&&K(c),1<s&&Q(e.slice(0,s-1).concat({value:\" \"===e[s-2].type?\"*\":\"\"})).replace(ve,\"$1\"),t,s<n&&te(e.slice(s,n)),n<r&&te(e=e.slice(n)),n<r&&Q(e))}c.push(t)}return K(c)}function ne(e,t){var n,v,y,m,x,r,i=[],o=[],a=u[e+\" \"];if(!a){t||(t=Y(e)),n=t.length;while(n--)(a=te(t[n]))[S]?i.push(a):o.push(a);(a=u(e,(v=o,m=0<(y=i).length,x=0<v.length,r=function(e,t,n,r,i){var o,a,s,u=0,l=\"0\",c=e&&[],f=[],p=w,d=e||x&&b.find.TAG(\"*\",i),h=E+=null==p?1:Math.random()||.1,g=d.length;for(i&&(w=t==T||t||i);l!==g&&null!=(o=d[l]);l++){if(x&&o){a=0,t||o.ownerDocument==T||(V(o),n=!C);while(s=v[a++])if(s(o,t||T,n)){k.call(r,o);break}i&&(E=h)}m&&((o=!s&&o)&&u--,e&&c.push(o))}if(u+=l,m&&l!==u){a=0;while(s=y[a++])s(c,f,t,n);if(e){if(0<u)while(l--)c[l]||f[l]||(f[l]=pe.call(r));f=Z(f)}k.apply(r,f),i&&!e&&0<f.length&&1<u+y.length&&ce.uniqueSort(r)}return i&&(E=h,w=p),c},m?F(r):r))).selector=e}return a}function re(e,t,n,r){var i,o,a,s,u,l=\"function\"==typeof e&&e,c=!r&&Y(e=l.selector||e);if(n=n||[],1===c.length){if(2<(o=c[0]=c[0].slice(0)).length&&\"ID\"===(a=o[0]).type&&9===t.nodeType&&C&&b.relative[o[1].type]){if(!(t=(b.find.ID(a.matches[0].replace(O,P),t)||[])[0]))return n;l&&(t=t.parentNode),e=e.slice(o.shift().value.length)}i=D.needsContext.test(e)?0:o.length;while(i--){if(a=o[i],b.relative[s=a.type])break;if((u=b.find[s])&&(r=u(a.matches[0].replace(O,P),H.test(o[0].type)&&U(t.parentNode)||t))){if(o.splice(i,1),!(e=r.length&&Q(o)))return k.apply(n,r),n;break}}}return(l||ne(e,c))(r,t,!C,n,!t||H.test(e)&&U(t.parentNode)||t),n}G.prototype=b.filters=b.pseudos,b.setFilters=new G,le.sortStable=S.split(\"\").sort(l).join(\"\")===S,V(),le.sortDetached=$(function(e){return 1&e.compareDocumentPosition(T.createElement(\"fieldset\"))}),ce.find=I,ce.expr[\":\"]=ce.expr.pseudos,ce.unique=ce.uniqueSort,I.compile=ne,I.select=re,I.setDocument=V,I.tokenize=Y,I.escape=ce.escapeSelector,I.getText=ce.text,I.isXML=ce.isXMLDoc,I.selectors=ce.expr,I.support=ce.support,I.uniqueSort=ce.uniqueSort}();var d=function(e,t,n){var r=[],i=void 0!==n;while((e=e[t])&&9!==e.nodeType)if(1===e.nodeType){if(i&&ce(e).is(n))break;r.push(e)}return r},h=function(e,t){for(var n=[];e;e=e.nextSibling)1===e.nodeType&&e!==t&&n.push(e);return n},b=ce.expr.match.needsContext,w=/^<([a-z][^\\/\\0>:\\x20\\t\\r\\n\\f]*)[\\x20\\t\\r\\n\\f]*\\/?>(?:<\\/\\1>|)$/i;function T(e,n,r){return v(n)?ce.grep(e,function(e,t){return!!n.call(e,t,e)!==r}):n.nodeType?ce.grep(e,function(e){return e===n!==r}):\"string\"!=typeof n?ce.grep(e,function(e){return-1<se.call(n,e)!==r}):ce.filter(n,e,r)}ce.filter=function(e,t,n){var r=t[0];return n&&(e=\":not(\"+e+\")\"),1===t.length&&1===r.nodeType?ce.find.matchesSelector(r,e)?[r]:[]:ce.find.matches(e,ce.grep(t,function(e){return 1===e.nodeType}))},ce.fn.extend({find:function(e){var t,n,r=this.length,i=this;if(\"string\"!=typeof e)return this.pushStack(ce(e).filter(function(){for(t=0;t<r;t++)if(ce.contains(i[t],this))return!0}));for(n=this.pushStack([]),t=0;t<r;t++)ce.find(e,i[t],n);return 1<r?ce.uniqueSort(n):n},filter:function(e){return this.pushStack(T(this,e||[],!1))},not:function(e){return this.pushStack(T(this,e||[],!0))},is:function(e){return!!T(this,\"string\"==typeof e&&b.test(e)?ce(e):e||[],!1).length}});var k,S=/^(?:\\s*(<[\\w\\W]+>)[^>]*|#([\\w-]+))$/;(ce.fn.init=function(e,t,n){var r,i;if(!e)return this;if(n=n||k,\"string\"==typeof e){if(!(r=\"<\"===e[0]&&\">\"===e[e.length-1]&&3<=e.length?[null,e,null]:S.exec(e))||!r[1]&&t)return!t||t.jquery?(t||n).find(e):this.constructor(t).find(e);if(r[1]){if(t=t instanceof ce?t[0]:t,ce.merge(this,ce.parseHTML(r[1],t&&t.nodeType?t.ownerDocument||t:C,!0)),w.test(r[1])&&ce.isPlainObject(t))for(r in t)v(this[r])?this[r](t[r]):this.attr(r,t[r]);return this}return(i=C.getElementById(r[2]))&&(this[0]=i,this.length=1),this}return e.nodeType?(this[0]=e,this.length=1,this):v(e)?void 0!==n.ready?n.ready(e):e(ce):ce.makeArray(e,this)}).prototype=ce.fn,k=ce(C);var E=/^(?:parents|prev(?:Until|All))/,j={children:!0,contents:!0,next:!0,prev:!0};function A(e,t){while((e=e[t])&&1!==e.nodeType);return e}ce.fn.extend({has:function(e){var t=ce(e,this),n=t.length;return this.filter(function(){for(var e=0;e<n;e++)if(ce.contains(this,t[e]))return!0})},closest:function(e,t){var n,r=0,i=this.length,o=[],a=\"string\"!=typeof e&&ce(e);if(!b.test(e))for(;r<i;r++)for(n=this[r];n&&n!==t;n=n.parentNode)if(n.nodeType<11&&(a?-1<a.index(n):1===n.nodeType&&ce.find.matchesSelector(n,e))){o.push(n);break}return this.pushStack(1<o.length?ce.uniqueSort(o):o)},index:function(e){return e?\"string\"==typeof e?se.call(ce(e),this[0]):se.call(this,e.jquery?e[0]:e):this[0]&&this[0].parentNode?this.first().prevAll().length:-1},add:function(e,t){return this.pushStack(ce.uniqueSort(ce.merge(this.get(),ce(e,t))))},addBack:function(e){return this.add(null==e?this.prevObject:this.prevObject.filter(e))}}),ce.each({parent:function(e){var t=e.parentNode;return t&&11!==t.nodeType?t:null},parents:function(e){return d(e,\"parentNode\")},parentsUntil:function(e,t,n){return d(e,\"parentNode\",n)},next:function(e){return A(e,\"nextSibling\")},prev:function(e){return A(e,\"previousSibling\")},nextAll:function(e){return d(e,\"nextSibling\")},prevAll:function(e){return d(e,\"previousSibling\")},nextUntil:function(e,t,n){return d(e,\"nextSibling\",n)},prevUntil:function(e,t,n){return d(e,\"previousSibling\",n)},siblings:function(e){return h((e.parentNode||{}).firstChild,e)},children:function(e){return h(e.firstChild)},contents:function(e){return null!=e.contentDocument&&r(e.contentDocument)?e.contentDocument:(fe(e,\"template\")&&(e=e.content||e),ce.merge([],e.childNodes))}},function(r,i){ce.fn[r]=function(e,t){var n=ce.map(this,i,e);return\"Until\"!==r.slice(-5)&&(t=e),t&&\"string\"==typeof t&&(n=ce.filter(t,n)),1<this.length&&(j[r]||ce.uniqueSort(n),E.test(r)&&n.reverse()),this.pushStack(n)}});var D=/[^\\x20\\t\\r\\n\\f]+/g;function N(e){return e}function q(e){throw e}function L(e,t,n,r){var i;try{e&&v(i=e.promise)?i.call(e).done(t).fail(n):e&&v(i=e.then)?i.call(e,t,n):t.apply(void 0,[e].slice(r))}catch(e){n.apply(void 0,[e])}}ce.Callbacks=function(r){var e,n;r=\"string\"==typeof r?(e=r,n={},ce.each(e.match(D)||[],function(e,t){n[t]=!0}),n):ce.extend({},r);var i,t,o,a,s=[],u=[],l=-1,c=function(){for(a=a||r.once,o=i=!0;u.length;l=-1){t=u.shift();while(++l<s.length)!1===s[l].apply(t[0],t[1])&&r.stopOnFalse&&(l=s.length,t=!1)}r.memory||(t=!1),i=!1,a&&(s=t?[]:\"\")},f={add:function(){return s&&(t&&!i&&(l=s.length-1,u.push(t)),function n(e){ce.each(e,function(e,t){v(t)?r.unique&&f.has(t)||s.push(t):t&&t.length&&\"string\"!==x(t)&&n(t)})}(arguments),t&&!i&&c()),this},remove:function(){return ce.each(arguments,function(e,t){var n;while(-1<(n=ce.inArray(t,s,n)))s.splice(n,1),n<=l&&l--}),this},has:function(e){return e?-1<ce.inArray(e,s):0<s.length},empty:function(){return s&&(s=[]),this},disable:function(){return a=u=[],s=t=\"\",this},disabled:function(){return!s},lock:function(){return a=u=[],t||i||(s=t=\"\"),this},locked:function(){return!!a},fireWith:function(e,t){return a||(t=[e,(t=t||[]).slice?t.slice():t],u.push(t),i||c()),this},fire:function(){return f.fireWith(this,arguments),this},fired:function(){return!!o}};return f},ce.extend({Deferred:function(e){var o=[[\"notify\",\"progress\",ce.Callbacks(\"memory\"),ce.Callbacks(\"memory\"),2],[\"resolve\",\"done\",ce.Callbacks(\"once memory\"),ce.Callbacks(\"once memory\"),0,\"resolved\"],[\"reject\",\"fail\",ce.Callbacks(\"once memory\"),ce.Callbacks(\"once memory\"),1,\"rejected\"]],i=\"pending\",a={state:function(){return i},always:function(){return s.done(arguments).fail(arguments),this},\"catch\":function(e){return a.then(null,e)},pipe:function(){var i=arguments;return ce.Deferred(function(r){ce.each(o,function(e,t){var n=v(i[t[4]])&&i[t[4]];s[t[1]](function(){var e=n&&n.apply(this,arguments);e&&v(e.promise)?e.promise().progress(r.notify).done(r.resolve).fail(r.reject):r[t[0]+\"With\"](this,n?[e]:arguments)})}),i=null}).promise()},then:function(t,n,r){var u=0;function l(i,o,a,s){return function(){var n=this,r=arguments,e=function(){var e,t;if(!(i<u)){if((e=a.apply(n,r))===o.promise())throw new TypeError(\"Thenable self-resolution\");t=e&&(\"object\"==typeof e||\"function\"==typeof e)&&e.then,v(t)?s?t.call(e,l(u,o,N,s),l(u,o,q,s)):(u++,t.call(e,l(u,o,N,s),l(u,o,q,s),l(u,o,N,o.notifyWith))):(a!==N&&(n=void 0,r=[e]),(s||o.resolveWith)(n,r))}},t=s?e:function(){try{e()}catch(e){ce.Deferred.exceptionHook&&ce.Deferred.exceptionHook(e,t.error),u<=i+1&&(a!==q&&(n=void 0,r=[e]),o.rejectWith(n,r))}};i?t():(ce.Deferred.getErrorHook?t.error=ce.Deferred.getErrorHook():ce.Deferred.getStackHook&&(t.error=ce.Deferred.getStackHook()),ie.setTimeout(t))}}return ce.Deferred(function(e){o[0][3].add(l(0,e,v(r)?r:N,e.notifyWith)),o[1][3].add(l(0,e,v(t)?t:N)),o[2][3].add(l(0,e,v(n)?n:q))}).promise()},promise:function(e){return null!=e?ce.extend(e,a):a}},s={};return ce.each(o,function(e,t){var n=t[2],r=t[5];a[t[1]]=n.add,r&&n.add(function(){i=r},o[3-e][2].disable,o[3-e][3].disable,o[0][2].lock,o[0][3].lock),n.add(t[3].fire),s[t[0]]=function(){return s[t[0]+\"With\"](this===s?void 0:this,arguments),this},s[t[0]+\"With\"]=n.fireWith}),a.promise(s),e&&e.call(s,s),s},when:function(e){var n=arguments.length,t=n,r=Array(t),i=ae.call(arguments),o=ce.Deferred(),a=function(t){return function(e){r[t]=this,i[t]=1<arguments.length?ae.call(arguments):e,--n||o.resolveWith(r,i)}};if(n<=1&&(L(e,o.done(a(t)).resolve,o.reject,!n),\"pending\"===o.state()||v(i[t]&&i[t].then)))return o.then();while(t--)L(i[t],a(t),o.reject);return o.promise()}});var H=/^(Eval|Internal|Range|Reference|Syntax|Type|URI)Error$/;ce.Deferred.exceptionHook=function(e,t){ie.console&&ie.console.warn&&e&&H.test(e.name)&&ie.console.warn(\"jQuery.Deferred exception: \"+e.message,e.stack,t)},ce.readyException=function(e){ie.setTimeout(function(){throw e})};var O=ce.Deferred();function P(){C.removeEventListener(\"DOMContentLoaded\",P),ie.removeEventListener(\"load\",P),ce.ready()}ce.fn.ready=function(e){return O.then(e)[\"catch\"](function(e){ce.readyException(e)}),this},ce.extend({isReady:!1,readyWait:1,ready:function(e){(!0===e?--ce.readyWait:ce.isReady)||(ce.isReady=!0)!==e&&0<--ce.readyWait||O.resolveWith(C,[ce])}}),ce.ready.then=O.then,\"complete\"===C.readyState||\"loading\"!==C.readyState&&!C.documentElement.doScroll?ie.setTimeout(ce.ready):(C.addEventListener(\"DOMContentLoaded\",P),ie.addEventListener(\"load\",P));var M=function(e,t,n,r,i,o,a){var s=0,u=e.length,l=null==n;if(\"object\"===x(n))for(s in i=!0,n)M(e,t,s,n[s],!0,o,a);else if(void 0!==r&&(i=!0,v(r)||(a=!0),l&&(a?(t.call(e,r),t=null):(l=t,t=function(e,t,n){return l.call(ce(e),n)})),t))for(;s<u;s++)t(e[s],n,a?r:r.call(e[s],s,t(e[s],n)));return i?e:l?t.call(e):u?t(e[0],n):o},R=/^-ms-/,I=/-([a-z])/g;function W(e,t){return t.toUpperCase()}function F(e){return e.replace(R,\"ms-\").replace(I,W)}var $=function(e){return 1===e.nodeType||9===e.nodeType||!+e.nodeType};function B(){this.expando=ce.expando+B.uid++}B.uid=1,B.prototype={cache:function(e){var t=e[this.expando];return t||(t={},$(e)&&(e.nodeType?e[this.expando]=t:Object.defineProperty(e,this.expando,{value:t,configurable:!0}))),t},set:function(e,t,n){var r,i=this.cache(e);if(\"string\"==typeof t)i[F(t)]=n;else for(r in t)i[F(r)]=t[r];return i},get:function(e,t){return void 0===t?this.cache(e):e[this.expando]&&e[this.expando][F(t)]},access:function(e,t,n){return void 0===t||t&&\"string\"==typeof t&&void 0===n?this.get(e,t):(this.set(e,t,n),void 0!==n?n:t)},remove:function(e,t){var n,r=e[this.expando];if(void 0!==r){if(void 0!==t){n=(t=Array.isArray(t)?t.map(F):(t=F(t))in r?[t]:t.match(D)||[]).length;while(n--)delete r[t[n]]}(void 0===t||ce.isEmptyObject(r))&&(e.nodeType?e[this.expando]=void 0:delete e[this.expando])}},hasData:function(e){var t=e[this.expando];return void 0!==t&&!ce.isEmptyObject(t)}};var _=new B,z=new B,X=/^(?:\\{[\\w\\W]*\\}|\\[[\\w\\W]*\\])$/,U=/[A-Z]/g;function V(e,t,n){var r,i;if(void 0===n&&1===e.nodeType)if(r=\"data-\"+t.replace(U,\"-$&\").toLowerCase(),\"string\"==typeof(n=e.getAttribute(r))){try{n=\"true\"===(i=n)||\"false\"!==i&&(\"null\"===i?null:i===+i+\"\"?+i:X.test(i)?JSON.parse(i):i)}catch(e){}z.set(e,t,n)}else n=void 0;return n}ce.extend({hasData:function(e){return z.hasData(e)||_.hasData(e)},data:function(e,t,n){return z.access(e,t,n)},removeData:function(e,t){z.remove(e,t)},_data:function(e,t,n){return _.access(e,t,n)},_removeData:function(e,t){_.remove(e,t)}}),ce.fn.extend({data:function(n,e){var t,r,i,o=this[0],a=o&&o.attributes;if(void 0===n){if(this.length&&(i=z.get(o),1===o.nodeType&&!_.get(o,\"hasDataAttrs\"))){t=a.length;while(t--)a[t]&&0===(r=a[t].name).indexOf(\"data-\")&&(r=F(r.slice(5)),V(o,r,i[r]));_.set(o,\"hasDataAttrs\",!0)}return i}return\"object\"==typeof n?this.each(function(){z.set(this,n)}):M(this,function(e){var t;if(o&&void 0===e)return void 0!==(t=z.get(o,n))?t:void 0!==(t=V(o,n))?t:void 0;this.each(function(){z.set(this,n,e)})},null,e,1<arguments.length,null,!0)},removeData:function(e){return this.each(function(){z.remove(this,e)})}}),ce.extend({queue:function(e,t,n){var r;if(e)return t=(t||\"fx\")+\"queue\",r=_.get(e,t),n&&(!r||Array.isArray(n)?r=_.access(e,t,ce.makeArray(n)):r.push(n)),r||[]},dequeue:function(e,t){t=t||\"fx\";var n=ce.queue(e,t),r=n.length,i=n.shift(),o=ce._queueHooks(e,t);\"inprogress\"===i&&(i=n.shift(),r--),i&&(\"fx\"===t&&n.unshift(\"inprogress\"),delete o.stop,i.call(e,function(){ce.dequeue(e,t)},o)),!r&&o&&o.empty.fire()},_queueHooks:function(e,t){var n=t+\"queueHooks\";return _.get(e,n)||_.access(e,n,{empty:ce.Callbacks(\"once memory\").add(function(){_.remove(e,[t+\"queue\",n])})})}}),ce.fn.extend({queue:function(t,n){var e=2;return\"string\"!=typeof t&&(n=t,t=\"fx\",e--),arguments.length<e?ce.queue(this[0],t):void 0===n?this:this.each(function(){var e=ce.queue(this,t,n);ce._queueHooks(this,t),\"fx\"===t&&\"inprogress\"!==e[0]&&ce.dequeue(this,t)})},dequeue:function(e){return this.each(function(){ce.dequeue(this,e)})},clearQueue:function(e){return this.queue(e||\"fx\",[])},promise:function(e,t){var n,r=1,i=ce.Deferred(),o=this,a=this.length,s=function(){--r||i.resolveWith(o,[o])};\"string\"!=typeof e&&(t=e,e=void 0),e=e||\"fx\";while(a--)(n=_.get(o[a],e+\"queueHooks\"))&&n.empty&&(r++,n.empty.add(s));return s(),i.promise(t)}});var G=/[+-]?(?:\\d*\\.|)\\d+(?:[eE][+-]?\\d+|)/.source,Y=new RegExp(\"^(?:([+-])=|)(\"+G+\")([a-z%]*)$\",\"i\"),Q=[\"Top\",\"Right\",\"Bottom\",\"Left\"],J=C.documentElement,K=function(e){return ce.contains(e.ownerDocument,e)},Z={composed:!0};J.getRootNode&&(K=function(e){return ce.contains(e.ownerDocument,e)||e.getRootNode(Z)===e.ownerDocument});var ee=function(e,t){return\"none\"===(e=t||e).style.display||\"\"===e.style.display&&K(e)&&\"none\"===ce.css(e,\"display\")};function te(e,t,n,r){var i,o,a=20,s=r?function(){return r.cur()}:function(){return ce.css(e,t,\"\")},u=s(),l=n&&n[3]||(ce.cssNumber[t]?\"\":\"px\"),c=e.nodeType&&(ce.cssNumber[t]||\"px\"!==l&&+u)&&Y.exec(ce.css(e,t));if(c&&c[3]!==l){u/=2,l=l||c[3],c=+u||1;while(a--)ce.style(e,t,c+l),(1-o)*(1-(o=s()/u||.5))<=0&&(a=0),c/=o;c*=2,ce.style(e,t,c+l),n=n||[]}return n&&(c=+c||+u||0,i=n[1]?c+(n[1]+1)*n[2]:+n[2],r&&(r.unit=l,r.start=c,r.end=i)),i}var ne={};function re(e,t){for(var n,r,i,o,a,s,u,l=[],c=0,f=e.length;c<f;c++)(r=e[c]).style&&(n=r.style.display,t?(\"none\"===n&&(l[c]=_.get(r,\"display\")||null,l[c]||(r.style.display=\"\")),\"\"===r.style.display&&ee(r)&&(l[c]=(u=a=o=void 0,a=(i=r).ownerDocument,s=i.nodeName,(u=ne[s])||(o=a.body.appendChild(a.createElement(s)),u=ce.css(o,\"display\"),o.parentNode.removeChild(o),\"none\"===u&&(u=\"block\"),ne[s]=u)))):\"none\"!==n&&(l[c]=\"none\",_.set(r,\"display\",n)));for(c=0;c<f;c++)null!=l[c]&&(e[c].style.display=l[c]);return e}ce.fn.extend({show:function(){return re(this,!0)},hide:function(){return re(this)},toggle:function(e){return\"boolean\"==typeof e?e?this.show():this.hide():this.each(function(){ee(this)?ce(this).show():ce(this).hide()})}});var xe,be,we=/^(?:checkbox|radio)$/i,Te=/<([a-z][^\\/\\0>\\x20\\t\\r\\n\\f]*)/i,Ce=/^$|^module$|\\/(?:java|ecma)script/i;xe=C.createDocumentFragment().appendChild(C.createElement(\"div\")),(be=C.createElement(\"input\")).setAttribute(\"type\",\"radio\"),be.setAttribute(\"checked\",\"checked\"),be.setAttribute(\"name\",\"t\"),xe.appendChild(be),le.checkClone=xe.cloneNode(!0).cloneNode(!0).lastChild.checked,xe.innerHTML=\"<textarea>x</textarea>\",le.noCloneChecked=!!xe.cloneNode(!0).lastChild.defaultValue,xe.innerHTML=\"<option></option>\",le.option=!!xe.lastChild;var ke={thead:[1,\"<table>\",\"</table>\"],col:[2,\"<table><colgroup>\",\"</colgroup></table>\"],tr:[2,\"<table><tbody>\",\"</tbody></table>\"],td:[3,\"<table><tbody><tr>\",\"</tr></tbody></table>\"],_default:[0,\"\",\"\"]};function Se(e,t){var n;return n=\"undefined\"!=typeof e.getElementsByTagName?e.getElementsByTagName(t||\"*\"):\"undefined\"!=typeof e.querySelectorAll?e.querySelectorAll(t||\"*\"):[],void 0===t||t&&fe(e,t)?ce.merge([e],n):n}function Ee(e,t){for(var n=0,r=e.length;n<r;n++)_.set(e[n],\"globalEval\",!t||_.get(t[n],\"globalEval\"))}ke.tbody=ke.tfoot=ke.colgroup=ke.caption=ke.thead,ke.th=ke.td,le.option||(ke.optgroup=ke.option=[1,\"<select multiple='multiple'>\",\"</select>\"]);var je=/<|&#?\\w+;/;function Ae(e,t,n,r,i){for(var o,a,s,u,l,c,f=t.createDocumentFragment(),p=[],d=0,h=e.length;d<h;d++)if((o=e[d])||0===o)if(\"object\"===x(o))ce.merge(p,o.nodeType?[o]:o);else if(je.test(o)){a=a||f.appendChild(t.createElement(\"div\")),s=(Te.exec(o)||[\"\",\"\"])[1].toLowerCase(),u=ke[s]||ke._default,a.innerHTML=u[1]+ce.htmlPrefilter(o)+u[2],c=u[0];while(c--)a=a.lastChild;ce.merge(p,a.childNodes),(a=f.firstChild).textContent=\"\"}else p.push(t.createTextNode(o));f.textContent=\"\",d=0;while(o=p[d++])if(r&&-1<ce.inArray(o,r))i&&i.push(o);else if(l=K(o),a=Se(f.appendChild(o),\"script\"),l&&Ee(a),n){c=0;while(o=a[c++])Ce.test(o.type||\"\")&&n.push(o)}return f}var De=/^([^.]*)(?:\\.(.+)|)/;function Ne(){return!0}function qe(){return!1}function Le(e,t,n,r,i,o){var a,s;if(\"object\"==typeof t){for(s in\"string\"!=typeof n&&(r=r||n,n=void 0),t)Le(e,s,n,r,t[s],o);return e}if(null==r&&null==i?(i=n,r=n=void 0):null==i&&(\"string\"==typeof n?(i=r,r=void 0):(i=r,r=n,n=void 0)),!1===i)i=qe;else if(!i)return e;return 1===o&&(a=i,(i=function(e){return ce().off(e),a.apply(this,arguments)}).guid=a.guid||(a.guid=ce.guid++)),e.each(function(){ce.event.add(this,t,i,r,n)})}function He(e,r,t){t?(_.set(e,r,!1),ce.event.add(e,r,{namespace:!1,handler:function(e){var t,n=_.get(this,r);if(1&e.isTrigger&&this[r]){if(n)(ce.event.special[r]||{}).delegateType&&e.stopPropagation();else if(n=ae.call(arguments),_.set(this,r,n),this[r](),t=_.get(this,r),_.set(this,r,!1),n!==t)return e.stopImmediatePropagation(),e.preventDefault(),t}else n&&(_.set(this,r,ce.event.trigger(n[0],n.slice(1),this)),e.stopPropagation(),e.isImmediatePropagationStopped=Ne)}})):void 0===_.get(e,r)&&ce.event.add(e,r,Ne)}ce.event={global:{},add:function(t,e,n,r,i){var o,a,s,u,l,c,f,p,d,h,g,v=_.get(t);if($(t)){n.handler&&(n=(o=n).handler,i=o.selector),i&&ce.find.matchesSelector(J,i),n.guid||(n.guid=ce.guid++),(u=v.events)||(u=v.events=Object.create(null)),(a=v.handle)||(a=v.handle=function(e){return\"undefined\"!=typeof ce&&ce.event.triggered!==e.type?ce.event.dispatch.apply(t,arguments):void 0}),l=(e=(e||\"\").match(D)||[\"\"]).length;while(l--)d=g=(s=De.exec(e[l])||[])[1],h=(s[2]||\"\").split(\".\").sort(),d&&(f=ce.event.special[d]||{},d=(i?f.delegateType:f.bindType)||d,f=ce.event.special[d]||{},c=ce.extend({type:d,origType:g,data:r,handler:n,guid:n.guid,selector:i,needsContext:i&&ce.expr.match.needsContext.test(i),namespace:h.join(\".\")},o),(p=u[d])||((p=u[d]=[]).delegateCount=0,f.setup&&!1!==f.setup.call(t,r,h,a)||t.addEventListener&&t.addEventListener(d,a)),f.add&&(f.add.call(t,c),c.handler.guid||(c.handler.guid=n.guid)),i?p.splice(p.delegateCount++,0,c):p.push(c),ce.event.global[d]=!0)}},remove:function(e,t,n,r,i){var o,a,s,u,l,c,f,p,d,h,g,v=_.hasData(e)&&_.get(e);if(v&&(u=v.events)){l=(t=(t||\"\").match(D)||[\"\"]).length;while(l--)if(d=g=(s=De.exec(t[l])||[])[1],h=(s[2]||\"\").split(\".\").sort(),d){f=ce.event.special[d]||{},p=u[d=(r?f.delegateType:f.bindType)||d]||[],s=s[2]&&new RegExp(\"(^|\\\\.)\"+h.join(\"\\\\.(?:.*\\\\.|)\")+\"(\\\\.|$)\"),a=o=p.length;while(o--)c=p[o],!i&&g!==c.origType||n&&n.guid!==c.guid||s&&!s.test(c.namespace)||r&&r!==c.selector&&(\"**\"!==r||!c.selector)||(p.splice(o,1),c.selector&&p.delegateCount--,f.remove&&f.remove.call(e,c));a&&!p.length&&(f.teardown&&!1!==f.teardown.call(e,h,v.handle)||ce.removeEvent(e,d,v.handle),delete u[d])}else for(d in u)ce.event.remove(e,d+t[l],n,r,!0);ce.isEmptyObject(u)&&_.remove(e,\"handle events\")}},dispatch:function(e){var t,n,r,i,o,a,s=new Array(arguments.length),u=ce.event.fix(e),l=(_.get(this,\"events\")||Object.create(null))[u.type]||[],c=ce.event.special[u.type]||{};for(s[0]=u,t=1;t<arguments.length;t++)s[t]=arguments[t];if(u.delegateTarget=this,!c.preDispatch||!1!==c.preDispatch.call(this,u)){a=ce.event.handlers.call(this,u,l),t=0;while((i=a[t++])&&!u.isPropagationStopped()){u.currentTarget=i.elem,n=0;while((o=i.handlers[n++])&&!u.isImmediatePropagationStopped())u.rnamespace&&!1!==o.namespace&&!u.rnamespace.test(o.namespace)||(u.handleObj=o,u.data=o.data,void 0!==(r=((ce.event.special[o.origType]||{}).handle||o.handler).apply(i.elem,s))&&!1===(u.result=r)&&(u.preventDefault(),u.stopPropagation()))}return c.postDispatch&&c.postDispatch.call(this,u),u.result}},handlers:function(e,t){var n,r,i,o,a,s=[],u=t.delegateCount,l=e.target;if(u&&l.nodeType&&!(\"click\"===e.type&&1<=e.button))for(;l!==this;l=l.parentNode||this)if(1===l.nodeType&&(\"click\"!==e.type||!0!==l.disabled)){for(o=[],a={},n=0;n<u;n++)void 0===a[i=(r=t[n]).selector+\" \"]&&(a[i]=r.needsContext?-1<ce(i,this).index(l):ce.find(i,this,null,[l]).length),a[i]&&o.push(r);o.length&&s.push({elem:l,handlers:o})}return l=this,u<t.length&&s.push({elem:l,handlers:t.slice(u)}),s},addProp:function(t,e){Object.defineProperty(ce.Event.prototype,t,{enumerable:!0,configurable:!0,get:v(e)?function(){if(this.originalEvent)return e(this.originalEvent)}:function(){if(this.originalEvent)return this.originalEvent[t]},set:function(e){Object.defineProperty(this,t,{enumerable:!0,configurable:!0,writable:!0,value:e})}})},fix:function(e){return e[ce.expando]?e:new ce.Event(e)},special:{load:{noBubble:!0},click:{setup:function(e){var t=this||e;return we.test(t.type)&&t.click&&fe(t,\"input\")&&He(t,\"click\",!0),!1},trigger:function(e){var t=this||e;return we.test(t.type)&&t.click&&fe(t,\"input\")&&He(t,\"click\"),!0},_default:function(e){var t=e.target;return we.test(t.type)&&t.click&&fe(t,\"input\")&&_.get(t,\"click\")||fe(t,\"a\")}},beforeunload:{postDispatch:function(e){void 0!==e.result&&e.originalEvent&&(e.originalEvent.returnValue=e.result)}}}},ce.removeEvent=function(e,t,n){e.removeEventListener&&e.removeEventListener(t,n)},ce.Event=function(e,t){if(!(this instanceof ce.Event))return new ce.Event(e,t);e&&e.type?(this.originalEvent=e,this.type=e.type,this.isDefaultPrevented=e.defaultPrevented||void 0===e.defaultPrevented&&!1===e.returnValue?Ne:qe,this.target=e.target&&3===e.target.nodeType?e.target.parentNode:e.target,this.currentTarget=e.currentTarget,this.relatedTarget=e.relatedTarget):this.type=e,t&&ce.extend(this,t),this.timeStamp=e&&e.timeStamp||Date.now(),this[ce.expando]=!0},ce.Event.prototype={constructor:ce.Event,isDefaultPrevented:qe,isPropagationStopped:qe,isImmediatePropagationStopped:qe,isSimulated:!1,preventDefault:function(){var e=this.originalEvent;this.isDefaultPrevented=Ne,e&&!this.isSimulated&&e.preventDefault()},stopPropagation:function(){var e=this.originalEvent;this.isPropagationStopped=Ne,e&&!this.isSimulated&&e.stopPropagation()},stopImmediatePropagation:function(){var e=this.originalEvent;this.isImmediatePropagationStopped=Ne,e&&!this.isSimulated&&e.stopImmediatePropagation(),this.stopPropagation()}},ce.each({altKey:!0,bubbles:!0,cancelable:!0,changedTouches:!0,ctrlKey:!0,detail:!0,eventPhase:!0,metaKey:!0,pageX:!0,pageY:!0,shiftKey:!0,view:!0,\"char\":!0,code:!0,charCode:!0,key:!0,keyCode:!0,button:!0,buttons:!0,clientX:!0,clientY:!0,offsetX:!0,offsetY:!0,pointerId:!0,pointerType:!0,screenX:!0,screenY:!0,targetTouches:!0,toElement:!0,touches:!0,which:!0},ce.event.addProp),ce.each({focus:\"focusin\",blur:\"focusout\"},function(r,i){function o(e){if(C.documentMode){var t=_.get(this,\"handle\"),n=ce.event.fix(e);n.type=\"focusin\"===e.type?\"focus\":\"blur\",n.isSimulated=!0,t(e),n.target===n.currentTarget&&t(n)}else ce.event.simulate(i,e.target,ce.event.fix(e))}ce.event.special[r]={setup:function(){var e;if(He(this,r,!0),!C.documentMode)return!1;(e=_.get(this,i))||this.addEventListener(i,o),_.set(this,i,(e||0)+1)},trigger:function(){return He(this,r),!0},teardown:function(){var e;if(!C.documentMode)return!1;(e=_.get(this,i)-1)?_.set(this,i,e):(this.removeEventListener(i,o),_.remove(this,i))},_default:function(e){return _.get(e.target,r)},delegateType:i},ce.event.special[i]={setup:function(){var e=this.ownerDocument||this.document||this,t=C.documentMode?this:e,n=_.get(t,i);n||(C.documentMode?this.addEventListener(i,o):e.addEventListener(r,o,!0)),_.set(t,i,(n||0)+1)},teardown:function(){var e=this.ownerDocument||this.document||this,t=C.documentMode?this:e,n=_.get(t,i)-1;n?_.set(t,i,n):(C.documentMode?this.removeEventListener(i,o):e.removeEventListener(r,o,!0),_.remove(t,i))}}}),ce.each({mouseenter:\"mouseover\",mouseleave:\"mouseout\",pointerenter:\"pointerover\",pointerleave:\"pointerout\"},function(e,i){ce.event.special[e]={delegateType:i,bindType:i,handle:function(e){var t,n=e.relatedTarget,r=e.handleObj;return n&&(n===this||ce.contains(this,n))||(e.type=r.origType,t=r.handler.apply(this,arguments),e.type=i),t}}}),ce.fn.extend({on:function(e,t,n,r){return Le(this,e,t,n,r)},one:function(e,t,n,r){return Le(this,e,t,n,r,1)},off:function(e,t,n){var r,i;if(e&&e.preventDefault&&e.handleObj)return r=e.handleObj,ce(e.delegateTarget).off(r.namespace?r.origType+\".\"+r.namespace:r.origType,r.selector,r.handler),this;if(\"object\"==typeof e){for(i in e)this.off(i,t,e[i]);return this}return!1!==t&&\"function\"!=typeof t||(n=t,t=void 0),!1===n&&(n=qe),this.each(function(){ce.event.remove(this,e,n,t)})}});var Oe=/<script|<style|<link/i,Pe=/checked\\s*(?:[^=]|=\\s*.checked.)/i,Me=/^\\s*<!\\[CDATA\\[|\\]\\]>\\s*$/g;function Re(e,t){return fe(e,\"table\")&&fe(11!==t.nodeType?t:t.firstChild,\"tr\")&&ce(e).children(\"tbody\")[0]||e}function Ie(e){return e.type=(null!==e.getAttribute(\"type\"))+\"/\"+e.type,e}function We(e){return\"true/\"===(e.type||\"\").slice(0,5)?e.type=e.type.slice(5):e.removeAttribute(\"type\"),e}function Fe(e,t){var n,r,i,o,a,s;if(1===t.nodeType){if(_.hasData(e)&&(s=_.get(e).events))for(i in _.remove(t,\"handle events\"),s)for(n=0,r=s[i].length;n<r;n++)ce.event.add(t,i,s[i][n]);z.hasData(e)&&(o=z.access(e),a=ce.extend({},o),z.set(t,a))}}function $e(n,r,i,o){r=g(r);var e,t,a,s,u,l,c=0,f=n.length,p=f-1,d=r[0],h=v(d);if(h||1<f&&\"string\"==typeof d&&!le.checkClone&&Pe.test(d))return n.each(function(e){var t=n.eq(e);h&&(r[0]=d.call(this,e,t.html())),$e(t,r,i,o)});if(f&&(t=(e=Ae(r,n[0].ownerDocument,!1,n,o)).firstChild,1===e.childNodes.length&&(e=t),t||o)){for(s=(a=ce.map(Se(e,\"script\"),Ie)).length;c<f;c++)u=e,c!==p&&(u=ce.clone(u,!0,!0),s&&ce.merge(a,Se(u,\"script\"))),i.call(n[c],u,c);if(s)for(l=a[a.length-1].ownerDocument,ce.map(a,We),c=0;c<s;c++)u=a[c],Ce.test(u.type||\"\")&&!_.access(u,\"globalEval\")&&ce.contains(l,u)&&(u.src&&\"module\"!==(u.type||\"\").toLowerCase()?ce._evalUrl&&!u.noModule&&ce._evalUrl(u.src,{nonce:u.nonce||u.getAttribute(\"nonce\")},l):m(u.textContent.replace(Me,\"\"),u,l))}return n}function Be(e,t,n){for(var r,i=t?ce.filter(t,e):e,o=0;null!=(r=i[o]);o++)n||1!==r.nodeType||ce.cleanData(Se(r)),r.parentNode&&(n&&K(r)&&Ee(Se(r,\"script\")),r.parentNode.removeChild(r));return e}ce.extend({htmlPrefilter:function(e){return e},clone:function(e,t,n){var r,i,o,a,s,u,l,c=e.cloneNode(!0),f=K(e);if(!(le.noCloneChecked||1!==e.nodeType&&11!==e.nodeType||ce.isXMLDoc(e)))for(a=Se(c),r=0,i=(o=Se(e)).length;r<i;r++)s=o[r],u=a[r],void 0,\"input\"===(l=u.nodeName.toLowerCase())&&we.test(s.type)?u.checked=s.checked:\"input\"!==l&&\"textarea\"!==l||(u.defaultValue=s.defaultValue);if(t)if(n)for(o=o||Se(e),a=a||Se(c),r=0,i=o.length;r<i;r++)Fe(o[r],a[r]);else Fe(e,c);return 0<(a=Se(c,\"script\")).length&&Ee(a,!f&&Se(e,\"script\")),c},cleanData:function(e){for(var t,n,r,i=ce.event.special,o=0;void 0!==(n=e[o]);o++)if($(n)){if(t=n[_.expando]){if(t.events)for(r in t.events)i[r]?ce.event.remove(n,r):ce.removeEvent(n,r,t.handle);n[_.expando]=void 0}n[z.expando]&&(n[z.expando]=void 0)}}}),ce.fn.extend({detach:function(e){return Be(this,e,!0)},remove:function(e){return Be(this,e)},text:function(e){return M(this,function(e){return void 0===e?ce.text(this):this.empty().each(function(){1!==this.nodeType&&11!==this.nodeType&&9!==this.nodeType||(this.textContent=e)})},null,e,arguments.length)},append:function(){return $e(this,arguments,function(e){1!==this.nodeType&&11!==this.nodeType&&9!==this.nodeType||Re(this,e).appendChild(e)})},prepend:function(){return $e(this,arguments,function(e){if(1===this.nodeType||11===this.nodeType||9===this.nodeType){var t=Re(this,e);t.insertBefore(e,t.firstChild)}})},before:function(){return $e(this,arguments,function(e){this.parentNode&&this.parentNode.insertBefore(e,this)})},after:function(){return $e(this,arguments,function(e){this.parentNode&&this.parentNode.insertBefore(e,this.nextSibling)})},empty:function(){for(var e,t=0;null!=(e=this[t]);t++)1===e.nodeType&&(ce.cleanData(Se(e,!1)),e.textContent=\"\");return this},clone:function(e,t){return e=null!=e&&e,t=null==t?e:t,this.map(function(){return ce.clone(this,e,t)})},html:function(e){return M(this,function(e){var t=this[0]||{},n=0,r=this.length;if(void 0===e&&1===t.nodeType)return t.innerHTML;if(\"string\"==typeof e&&!Oe.test(e)&&!ke[(Te.exec(e)||[\"\",\"\"])[1].toLowerCase()]){e=ce.htmlPrefilter(e);try{for(;n<r;n++)1===(t=this[n]||{}).nodeType&&(ce.cleanData(Se(t,!1)),t.innerHTML=e);t=0}catch(e){}}t&&this.empty().append(e)},null,e,arguments.length)},replaceWith:function(){var n=[];return $e(this,arguments,function(e){var t=this.parentNode;ce.inArray(this,n)<0&&(ce.cleanData(Se(this)),t&&t.replaceChild(e,this))},n)}}),ce.each({appendTo:\"append\",prependTo:\"prepend\",insertBefore:\"before\",insertAfter:\"after\",replaceAll:\"replaceWith\"},function(e,a){ce.fn[e]=function(e){for(var t,n=[],r=ce(e),i=r.length-1,o=0;o<=i;o++)t=o===i?this:this.clone(!0),ce(r[o])[a](t),s.apply(n,t.get());return this.pushStack(n)}});var _e=new RegExp(\"^(\"+G+\")(?!px)[a-z%]+$\",\"i\"),ze=/^--/,Xe=function(e){var t=e.ownerDocument.defaultView;return t&&t.opener||(t=ie),t.getComputedStyle(e)},Ue=function(e,t,n){var r,i,o={};for(i in t)o[i]=e.style[i],e.style[i]=t[i];for(i in r=n.call(e),t)e.style[i]=o[i];return r},Ve=new RegExp(Q.join(\"|\"),\"i\");function Ge(e,t,n){var r,i,o,a,s=ze.test(t),u=e.style;return(n=n||Xe(e))&&(a=n.getPropertyValue(t)||n[t],s&&a&&(a=a.replace(ve,\"$1\")||void 0),\"\"!==a||K(e)||(a=ce.style(e,t)),!le.pixelBoxStyles()&&_e.test(a)&&Ve.test(t)&&(r=u.width,i=u.minWidth,o=u.maxWidth,u.minWidth=u.maxWidth=u.width=a,a=n.width,u.width=r,u.minWidth=i,u.maxWidth=o)),void 0!==a?a+\"\":a}function Ye(e,t){return{get:function(){if(!e())return(this.get=t).apply(this,arguments);delete this.get}}}!function(){function e(){if(l){u.style.cssText=\"position:absolute;left:-11111px;width:60px;margin-top:1px;padding:0;border:0\",l.style.cssText=\"position:relative;display:block;box-sizing:border-box;overflow:scroll;margin:auto;border:1px;padding:1px;width:60%;top:1%\",J.appendChild(u).appendChild(l);var e=ie.getComputedStyle(l);n=\"1%\"!==e.top,s=12===t(e.marginLeft),l.style.right=\"60%\",o=36===t(e.right),r=36===t(e.width),l.style.position=\"absolute\",i=12===t(l.offsetWidth/3),J.removeChild(u),l=null}}function t(e){return Math.round(parseFloat(e))}var n,r,i,o,a,s,u=C.createElement(\"div\"),l=C.createElement(\"div\");l.style&&(l.style.backgroundClip=\"content-box\",l.cloneNode(!0).style.backgroundClip=\"\",le.clearCloneStyle=\"content-box\"===l.style.backgroundClip,ce.extend(le,{boxSizingReliable:function(){return e(),r},pixelBoxStyles:function(){return e(),o},pixelPosition:function(){return e(),n},reliableMarginLeft:function(){return e(),s},scrollboxSize:function(){return e(),i},reliableTrDimensions:function(){var e,t,n,r;return null==a&&(e=C.createElement(\"table\"),t=C.createElement(\"tr\"),n=C.createElement(\"div\"),e.style.cssText=\"position:absolute;left:-11111px;border-collapse:separate\",t.style.cssText=\"box-sizing:content-box;border:1px solid\",t.style.height=\"1px\",n.style.height=\"9px\",n.style.display=\"block\",J.appendChild(e).appendChild(t).appendChild(n),r=ie.getComputedStyle(t),a=parseInt(r.height,10)+parseInt(r.borderTopWidth,10)+parseInt(r.borderBottomWidth,10)===t.offsetHeight,J.removeChild(e)),a}}))}();var Qe=[\"Webkit\",\"Moz\",\"ms\"],Je=C.createElement(\"div\").style,Ke={};function Ze(e){var t=ce.cssProps[e]||Ke[e];return t||(e in Je?e:Ke[e]=function(e){var t=e[0].toUpperCase()+e.slice(1),n=Qe.length;while(n--)if((e=Qe[n]+t)in Je)return e}(e)||e)}var et=/^(none|table(?!-c[ea]).+)/,tt={position:\"absolute\",visibility:\"hidden\",display:\"block\"},nt={letterSpacing:\"0\",fontWeight:\"400\"};function rt(e,t,n){var r=Y.exec(t);return r?Math.max(0,r[2]-(n||0))+(r[3]||\"px\"):t}function it(e,t,n,r,i,o){var a=\"width\"===t?1:0,s=0,u=0,l=0;if(n===(r?\"border\":\"content\"))return 0;for(;a<4;a+=2)\"margin\"===n&&(l+=ce.css(e,n+Q[a],!0,i)),r?(\"content\"===n&&(u-=ce.css(e,\"padding\"+Q[a],!0,i)),\"margin\"!==n&&(u-=ce.css(e,\"border\"+Q[a]+\"Width\",!0,i))):(u+=ce.css(e,\"padding\"+Q[a],!0,i),\"padding\"!==n?u+=ce.css(e,\"border\"+Q[a]+\"Width\",!0,i):s+=ce.css(e,\"border\"+Q[a]+\"Width\",!0,i));return!r&&0<=o&&(u+=Math.max(0,Math.ceil(e[\"offset\"+t[0].toUpperCase()+t.slice(1)]-o-u-s-.5))||0),u+l}function ot(e,t,n){var r=Xe(e),i=(!le.boxSizingReliable()||n)&&\"border-box\"===ce.css(e,\"boxSizing\",!1,r),o=i,a=Ge(e,t,r),s=\"offset\"+t[0].toUpperCase()+t.slice(1);if(_e.test(a)){if(!n)return a;a=\"auto\"}return(!le.boxSizingReliable()&&i||!le.reliableTrDimensions()&&fe(e,\"tr\")||\"auto\"===a||!parseFloat(a)&&\"inline\"===ce.css(e,\"display\",!1,r))&&e.getClientRects().length&&(i=\"border-box\"===ce.css(e,\"boxSizing\",!1,r),(o=s in e)&&(a=e[s])),(a=parseFloat(a)||0)+it(e,t,n||(i?\"border\":\"content\"),o,r,a)+\"px\"}function at(e,t,n,r,i){return new at.prototype.init(e,t,n,r,i)}ce.extend({cssHooks:{opacity:{get:function(e,t){if(t){var n=Ge(e,\"opacity\");return\"\"===n?\"1\":n}}}},cssNumber:{animationIterationCount:!0,aspectRatio:!0,borderImageSlice:!0,columnCount:!0,flexGrow:!0,flexShrink:!0,fontWeight:!0,gridArea:!0,gridColumn:!0,gridColumnEnd:!0,gridColumnStart:!0,gridRow:!0,gridRowEnd:!0,gridRowStart:!0,lineHeight:!0,opacity:!0,order:!0,orphans:!0,scale:!0,widows:!0,zIndex:!0,zoom:!0,fillOpacity:!0,floodOpacity:!0,stopOpacity:!0,strokeMiterlimit:!0,strokeOpacity:!0},cssProps:{},style:function(e,t,n,r){if(e&&3!==e.nodeType&&8!==e.nodeType&&e.style){var i,o,a,s=F(t),u=ze.test(t),l=e.style;if(u||(t=Ze(s)),a=ce.cssHooks[t]||ce.cssHooks[s],void 0===n)return a&&\"get\"in a&&void 0!==(i=a.get(e,!1,r))?i:l[t];\"string\"===(o=typeof n)&&(i=Y.exec(n))&&i[1]&&(n=te(e,t,i),o=\"number\"),null!=n&&n==n&&(\"number\"!==o||u||(n+=i&&i[3]||(ce.cssNumber[s]?\"\":\"px\")),le.clearCloneStyle||\"\"!==n||0!==t.indexOf(\"background\")||(l[t]=\"inherit\"),a&&\"set\"in a&&void 0===(n=a.set(e,n,r))||(u?l.setProperty(t,n):l[t]=n))}},css:function(e,t,n,r){var i,o,a,s=F(t);return ze.test(t)||(t=Ze(s)),(a=ce.cssHooks[t]||ce.cssHooks[s])&&\"get\"in a&&(i=a.get(e,!0,n)),void 0===i&&(i=Ge(e,t,r)),\"normal\"===i&&t in nt&&(i=nt[t]),\"\"===n||n?(o=parseFloat(i),!0===n||isFinite(o)?o||0:i):i}}),ce.each([\"height\",\"width\"],function(e,u){ce.cssHooks[u]={get:function(e,t,n){if(t)return!et.test(ce.css(e,\"display\"))||e.getClientRects().length&&e.getBoundingClientRect().width?ot(e,u,n):Ue(e,tt,function(){return ot(e,u,n)})},set:function(e,t,n){var r,i=Xe(e),o=!le.scrollboxSize()&&\"absolute\"===i.position,a=(o||n)&&\"border-box\"===ce.css(e,\"boxSizing\",!1,i),s=n?it(e,u,n,a,i):0;return a&&o&&(s-=Math.ceil(e[\"offset\"+u[0].toUpperCase()+u.slice(1)]-parseFloat(i[u])-it(e,u,\"border\",!1,i)-.5)),s&&(r=Y.exec(t))&&\"px\"!==(r[3]||\"px\")&&(e.style[u]=t,t=ce.css(e,u)),rt(0,t,s)}}}),ce.cssHooks.marginLeft=Ye(le.reliableMarginLeft,function(e,t){if(t)return(parseFloat(Ge(e,\"marginLeft\"))||e.getBoundingClientRect().left-Ue(e,{marginLeft:0},function(){return e.getBoundingClientRect().left}))+\"px\"}),ce.each({margin:\"\",padding:\"\",border:\"Width\"},function(i,o){ce.cssHooks[i+o]={expand:function(e){for(var t=0,n={},r=\"string\"==typeof e?e.split(\" \"):[e];t<4;t++)n[i+Q[t]+o]=r[t]||r[t-2]||r[0];return n}},\"margin\"!==i&&(ce.cssHooks[i+o].set=rt)}),ce.fn.extend({css:function(e,t){return M(this,function(e,t,n){var r,i,o={},a=0;if(Array.isArray(t)){for(r=Xe(e),i=t.length;a<i;a++)o[t[a]]=ce.css(e,t[a],!1,r);return o}return void 0!==n?ce.style(e,t,n):ce.css(e,t)},e,t,1<arguments.length)}}),((ce.Tween=at).prototype={constructor:at,init:function(e,t,n,r,i,o){this.elem=e,this.prop=n,this.easing=i||ce.easing._default,this.options=t,this.start=this.now=this.cur(),this.end=r,this.unit=o||(ce.cssNumber[n]?\"\":\"px\")},cur:function(){var e=at.propHooks[this.prop];return e&&e.get?e.get(this):at.propHooks._default.get(this)},run:function(e){var t,n=at.propHooks[this.prop];return this.options.duration?this.pos=t=ce.easing[this.easing](e,this.options.duration*e,0,1,this.options.duration):this.pos=t=e,this.now=(this.end-this.start)*t+this.start,this.options.step&&this.options.step.call(this.elem,this.now,this),n&&n.set?n.set(this):at.propHooks._default.set(this),this}}).init.prototype=at.prototype,(at.propHooks={_default:{get:function(e){var t;return 1!==e.elem.nodeType||null!=e.elem[e.prop]&&null==e.elem.style[e.prop]?e.elem[e.prop]:(t=ce.css(e.elem,e.prop,\"\"))&&\"auto\"!==t?t:0},set:function(e){ce.fx.step[e.prop]?ce.fx.step[e.prop](e):1!==e.elem.nodeType||!ce.cssHooks[e.prop]&&null==e.elem.style[Ze(e.prop)]?e.elem[e.prop]=e.now:ce.style(e.elem,e.prop,e.now+e.unit)}}}).scrollTop=at.propHooks.scrollLeft={set:function(e){e.elem.nodeType&&e.elem.parentNode&&(e.elem[e.prop]=e.now)}},ce.easing={linear:function(e){return e},swing:function(e){return.5-Math.cos(e*Math.PI)/2},_default:\"swing\"},ce.fx=at.prototype.init,ce.fx.step={};var st,ut,lt,ct,ft=/^(?:toggle|show|hide)$/,pt=/queueHooks$/;function dt(){ut&&(!1===C.hidden&&ie.requestAnimationFrame?ie.requestAnimationFrame(dt):ie.setTimeout(dt,ce.fx.interval),ce.fx.tick())}function ht(){return ie.setTimeout(function(){st=void 0}),st=Date.now()}function gt(e,t){var n,r=0,i={height:e};for(t=t?1:0;r<4;r+=2-t)i[\"margin\"+(n=Q[r])]=i[\"padding\"+n]=e;return t&&(i.opacity=i.width=e),i}function vt(e,t,n){for(var r,i=(yt.tweeners[t]||[]).concat(yt.tweeners[\"*\"]),o=0,a=i.length;o<a;o++)if(r=i[o].call(n,t,e))return r}function yt(o,e,t){var n,a,r=0,i=yt.prefilters.length,s=ce.Deferred().always(function(){delete u.elem}),u=function(){if(a)return!1;for(var e=st||ht(),t=Math.max(0,l.startTime+l.duration-e),n=1-(t/l.duration||0),r=0,i=l.tweens.length;r<i;r++)l.tweens[r].run(n);return s.notifyWith(o,[l,n,t]),n<1&&i?t:(i||s.notifyWith(o,[l,1,0]),s.resolveWith(o,[l]),!1)},l=s.promise({elem:o,props:ce.extend({},e),opts:ce.extend(!0,{specialEasing:{},easing:ce.easing._default},t),originalProperties:e,originalOptions:t,startTime:st||ht(),duration:t.duration,tweens:[],createTween:function(e,t){var n=ce.Tween(o,l.opts,e,t,l.opts.specialEasing[e]||l.opts.easing);return l.tweens.push(n),n},stop:function(e){var t=0,n=e?l.tweens.length:0;if(a)return this;for(a=!0;t<n;t++)l.tweens[t].run(1);return e?(s.notifyWith(o,[l,1,0]),s.resolveWith(o,[l,e])):s.rejectWith(o,[l,e]),this}}),c=l.props;for(!function(e,t){var n,r,i,o,a;for(n in e)if(i=t[r=F(n)],o=e[n],Array.isArray(o)&&(i=o[1],o=e[n]=o[0]),n!==r&&(e[r]=o,delete e[n]),(a=ce.cssHooks[r])&&\"expand\"in a)for(n in o=a.expand(o),delete e[r],o)n in e||(e[n]=o[n],t[n]=i);else t[r]=i}(c,l.opts.specialEasing);r<i;r++)if(n=yt.prefilters[r].call(l,o,c,l.opts))return v(n.stop)&&(ce._queueHooks(l.elem,l.opts.queue).stop=n.stop.bind(n)),n;return ce.map(c,vt,l),v(l.opts.start)&&l.opts.start.call(o,l),l.progress(l.opts.progress).done(l.opts.done,l.opts.complete).fail(l.opts.fail).always(l.opts.always),ce.fx.timer(ce.extend(u,{elem:o,anim:l,queue:l.opts.queue})),l}ce.Animation=ce.extend(yt,{tweeners:{\"*\":[function(e,t){var n=this.createTween(e,t);return te(n.elem,e,Y.exec(t),n),n}]},tweener:function(e,t){v(e)?(t=e,e=[\"*\"]):e=e.match(D);for(var n,r=0,i=e.length;r<i;r++)n=e[r],yt.tweeners[n]=yt.tweeners[n]||[],yt.tweeners[n].unshift(t)},prefilters:[function(e,t,n){var r,i,o,a,s,u,l,c,f=\"width\"in t||\"height\"in t,p=this,d={},h=e.style,g=e.nodeType&&ee(e),v=_.get(e,\"fxshow\");for(r in n.queue||(null==(a=ce._queueHooks(e,\"fx\")).unqueued&&(a.unqueued=0,s=a.empty.fire,a.empty.fire=function(){a.unqueued||s()}),a.unqueued++,p.always(function(){p.always(function(){a.unqueued--,ce.queue(e,\"fx\").length||a.empty.fire()})})),t)if(i=t[r],ft.test(i)){if(delete t[r],o=o||\"toggle\"===i,i===(g?\"hide\":\"show\")){if(\"show\"!==i||!v||void 0===v[r])continue;g=!0}d[r]=v&&v[r]||ce.style(e,r)}if((u=!ce.isEmptyObject(t))||!ce.isEmptyObject(d))for(r in f&&1===e.nodeType&&(n.overflow=[h.overflow,h.overflowX,h.overflowY],null==(l=v&&v.display)&&(l=_.get(e,\"display\")),\"none\"===(c=ce.css(e,\"display\"))&&(l?c=l:(re([e],!0),l=e.style.display||l,c=ce.css(e,\"display\"),re([e]))),(\"inline\"===c||\"inline-block\"===c&&null!=l)&&\"none\"===ce.css(e,\"float\")&&(u||(p.done(function(){h.display=l}),null==l&&(c=h.display,l=\"none\"===c?\"\":c)),h.display=\"inline-block\")),n.overflow&&(h.overflow=\"hidden\",p.always(function(){h.overflow=n.overflow[0],h.overflowX=n.overflow[1],h.overflowY=n.overflow[2]})),u=!1,d)u||(v?\"hidden\"in v&&(g=v.hidden):v=_.access(e,\"fxshow\",{display:l}),o&&(v.hidden=!g),g&&re([e],!0),p.done(function(){for(r in g||re([e]),_.remove(e,\"fxshow\"),d)ce.style(e,r,d[r])})),u=vt(g?v[r]:0,r,p),r in v||(v[r]=u.start,g&&(u.end=u.start,u.start=0))}],prefilter:function(e,t){t?yt.prefilters.unshift(e):yt.prefilters.push(e)}}),ce.speed=function(e,t,n){var r=e&&\"object\"==typeof e?ce.extend({},e):{complete:n||!n&&t||v(e)&&e,duration:e,easing:n&&t||t&&!v(t)&&t};return ce.fx.off?r.duration=0:\"number\"!=typeof r.duration&&(r.duration in ce.fx.speeds?r.duration=ce.fx.speeds[r.duration]:r.duration=ce.fx.speeds._default),null!=r.queue&&!0!==r.queue||(r.queue=\"fx\"),r.old=r.complete,r.complete=function(){v(r.old)&&r.old.call(this),r.queue&&ce.dequeue(this,r.queue)},r},ce.fn.extend({fadeTo:function(e,t,n,r){return this.filter(ee).css(\"opacity\",0).show().end().animate({opacity:t},e,n,r)},animate:function(t,e,n,r){var i=ce.isEmptyObject(t),o=ce.speed(e,n,r),a=function(){var e=yt(this,ce.extend({},t),o);(i||_.get(this,\"finish\"))&&e.stop(!0)};return a.finish=a,i||!1===o.queue?this.each(a):this.queue(o.queue,a)},stop:function(i,e,o){var a=function(e){var t=e.stop;delete e.stop,t(o)};return\"string\"!=typeof i&&(o=e,e=i,i=void 0),e&&this.queue(i||\"fx\",[]),this.each(function(){var e=!0,t=null!=i&&i+\"queueHooks\",n=ce.timers,r=_.get(this);if(t)r[t]&&r[t].stop&&a(r[t]);else for(t in r)r[t]&&r[t].stop&&pt.test(t)&&a(r[t]);for(t=n.length;t--;)n[t].elem!==this||null!=i&&n[t].queue!==i||(n[t].anim.stop(o),e=!1,n.splice(t,1));!e&&o||ce.dequeue(this,i)})},finish:function(a){return!1!==a&&(a=a||\"fx\"),this.each(function(){var e,t=_.get(this),n=t[a+\"queue\"],r=t[a+\"queueHooks\"],i=ce.timers,o=n?n.length:0;for(t.finish=!0,ce.queue(this,a,[]),r&&r.stop&&r.stop.call(this,!0),e=i.length;e--;)i[e].elem===this&&i[e].queue===a&&(i[e].anim.stop(!0),i.splice(e,1));for(e=0;e<o;e++)n[e]&&n[e].finish&&n[e].finish.call(this);delete t.finish})}}),ce.each([\"toggle\",\"show\",\"hide\"],function(e,r){var i=ce.fn[r];ce.fn[r]=function(e,t,n){return null==e||\"boolean\"==typeof e?i.apply(this,arguments):this.animate(gt(r,!0),e,t,n)}}),ce.each({slideDown:gt(\"show\"),slideUp:gt(\"hide\"),slideToggle:gt(\"toggle\"),fadeIn:{opacity:\"show\"},fadeOut:{opacity:\"hide\"},fadeToggle:{opacity:\"toggle\"}},function(e,r){ce.fn[e]=function(e,t,n){return this.animate(r,e,t,n)}}),ce.timers=[],ce.fx.tick=function(){var e,t=0,n=ce.timers;for(st=Date.now();t<n.length;t++)(e=n[t])()||n[t]!==e||n.splice(t--,1);n.length||ce.fx.stop(),st=void 0},ce.fx.timer=function(e){ce.timers.push(e),ce.fx.start()},ce.fx.interval=13,ce.fx.start=function(){ut||(ut=!0,dt())},ce.fx.stop=function(){ut=null},ce.fx.speeds={slow:600,fast:200,_default:400},ce.fn.delay=function(r,e){return r=ce.fx&&ce.fx.speeds[r]||r,e=e||\"fx\",this.queue(e,function(e,t){var n=ie.setTimeout(e,r);t.stop=function(){ie.clearTimeout(n)}})},lt=C.createElement(\"input\"),ct=C.createElement(\"select\").appendChild(C.createElement(\"option\")),lt.type=\"checkbox\",le.checkOn=\"\"!==lt.value,le.optSelected=ct.selected,(lt=C.createElement(\"input\")).value=\"t\",lt.type=\"radio\",le.radioValue=\"t\"===lt.value;var mt,xt=ce.expr.attrHandle;ce.fn.extend({attr:function(e,t){return M(this,ce.attr,e,t,1<arguments.length)},removeAttr:function(e){return this.each(function(){ce.removeAttr(this,e)})}}),ce.extend({attr:function(e,t,n){var r,i,o=e.nodeType;if(3!==o&&8!==o&&2!==o)return\"undefined\"==typeof e.getAttribute?ce.prop(e,t,n):(1===o&&ce.isXMLDoc(e)||(i=ce.attrHooks[t.toLowerCase()]||(ce.expr.match.bool.test(t)?mt:void 0)),void 0!==n?null===n?void ce.removeAttr(e,t):i&&\"set\"in i&&void 0!==(r=i.set(e,n,t))?r:(e.setAttribute(t,n+\"\"),n):i&&\"get\"in i&&null!==(r=i.get(e,t))?r:null==(r=ce.find.attr(e,t))?void 0:r)},attrHooks:{type:{set:function(e,t){if(!le.radioValue&&\"radio\"===t&&fe(e,\"input\")){var n=e.value;return e.setAttribute(\"type\",t),n&&(e.value=n),t}}}},removeAttr:function(e,t){var n,r=0,i=t&&t.match(D);if(i&&1===e.nodeType)while(n=i[r++])e.removeAttribute(n)}}),mt={set:function(e,t,n){return!1===t?ce.removeAttr(e,n):e.setAttribute(n,n),n}},ce.each(ce.expr.match.bool.source.match(/\\w+/g),function(e,t){var a=xt[t]||ce.find.attr;xt[t]=function(e,t,n){var r,i,o=t.toLowerCase();return n||(i=xt[o],xt[o]=r,r=null!=a(e,t,n)?o:null,xt[o]=i),r}});var bt=/^(?:input|select|textarea|button)$/i,wt=/^(?:a|area)$/i;function Tt(e){return(e.match(D)||[]).join(\" \")}function Ct(e){return e.getAttribute&&e.getAttribute(\"class\")||\"\"}function kt(e){return Array.isArray(e)?e:\"string\"==typeof e&&e.match(D)||[]}ce.fn.extend({prop:function(e,t){return M(this,ce.prop,e,t,1<arguments.length)},removeProp:function(e){return this.each(function(){delete this[ce.propFix[e]||e]})}}),ce.extend({prop:function(e,t,n){var r,i,o=e.nodeType;if(3!==o&&8!==o&&2!==o)return 1===o&&ce.isXMLDoc(e)||(t=ce.propFix[t]||t,i=ce.propHooks[t]),void 0!==n?i&&\"set\"in i&&void 0!==(r=i.set(e,n,t))?r:e[t]=n:i&&\"get\"in i&&null!==(r=i.get(e,t))?r:e[t]},propHooks:{tabIndex:{get:function(e){var t=ce.find.attr(e,\"tabindex\");return t?parseInt(t,10):bt.test(e.nodeName)||wt.test(e.nodeName)&&e.href?0:-1}}},propFix:{\"for\":\"htmlFor\",\"class\":\"className\"}}),le.optSelected||(ce.propHooks.selected={get:function(e){var t=e.parentNode;return t&&t.parentNode&&t.parentNode.selectedIndex,null},set:function(e){var t=e.parentNode;t&&(t.selectedIndex,t.parentNode&&t.parentNode.selectedIndex)}}),ce.each([\"tabIndex\",\"readOnly\",\"maxLength\",\"cellSpacing\",\"cellPadding\",\"rowSpan\",\"colSpan\",\"useMap\",\"frameBorder\",\"contentEditable\"],function(){ce.propFix[this.toLowerCase()]=this}),ce.fn.extend({addClass:function(t){var e,n,r,i,o,a;return v(t)?this.each(function(e){ce(this).addClass(t.call(this,e,Ct(this)))}):(e=kt(t)).length?this.each(function(){if(r=Ct(this),n=1===this.nodeType&&\" \"+Tt(r)+\" \"){for(o=0;o<e.length;o++)i=e[o],n.indexOf(\" \"+i+\" \")<0&&(n+=i+\" \");a=Tt(n),r!==a&&this.setAttribute(\"class\",a)}}):this},removeClass:function(t){var e,n,r,i,o,a;return v(t)?this.each(function(e){ce(this).removeClass(t.call(this,e,Ct(this)))}):arguments.length?(e=kt(t)).length?this.each(function(){if(r=Ct(this),n=1===this.nodeType&&\" \"+Tt(r)+\" \"){for(o=0;o<e.length;o++){i=e[o];while(-1<n.indexOf(\" \"+i+\" \"))n=n.replace(\" \"+i+\" \",\" \")}a=Tt(n),r!==a&&this.setAttribute(\"class\",a)}}):this:this.attr(\"class\",\"\")},toggleClass:function(t,n){var e,r,i,o,a=typeof t,s=\"string\"===a||Array.isArray(t);return v(t)?this.each(function(e){ce(this).toggleClass(t.call(this,e,Ct(this),n),n)}):\"boolean\"==typeof n&&s?n?this.addClass(t):this.removeClass(t):(e=kt(t),this.each(function(){if(s)for(o=ce(this),i=0;i<e.length;i++)r=e[i],o.hasClass(r)?o.removeClass(r):o.addClass(r);else void 0!==t&&\"boolean\"!==a||((r=Ct(this))&&_.set(this,\"__className__\",r),this.setAttribute&&this.setAttribute(\"class\",r||!1===t?\"\":_.get(this,\"__className__\")||\"\"))}))},hasClass:function(e){var t,n,r=0;t=\" \"+e+\" \";while(n=this[r++])if(1===n.nodeType&&-1<(\" \"+Tt(Ct(n))+\" \").indexOf(t))return!0;return!1}});var St=/\\r/g;ce.fn.extend({val:function(n){var r,e,i,t=this[0];return arguments.length?(i=v(n),this.each(function(e){var t;1===this.nodeType&&(null==(t=i?n.call(this,e,ce(this).val()):n)?t=\"\":\"number\"==typeof t?t+=\"\":Array.isArray(t)&&(t=ce.map(t,function(e){return null==e?\"\":e+\"\"})),(r=ce.valHooks[this.type]||ce.valHooks[this.nodeName.toLowerCase()])&&\"set\"in r&&void 0!==r.set(this,t,\"value\")||(this.value=t))})):t?(r=ce.valHooks[t.type]||ce.valHooks[t.nodeName.toLowerCase()])&&\"get\"in r&&void 0!==(e=r.get(t,\"value\"))?e:\"string\"==typeof(e=t.value)?e.replace(St,\"\"):null==e?\"\":e:void 0}}),ce.extend({valHooks:{option:{get:function(e){var t=ce.find.attr(e,\"value\");return null!=t?t:Tt(ce.text(e))}},select:{get:function(e){var t,n,r,i=e.options,o=e.selectedIndex,a=\"select-one\"===e.type,s=a?null:[],u=a?o+1:i.length;for(r=o<0?u:a?o:0;r<u;r++)if(((n=i[r]).selected||r===o)&&!n.disabled&&(!n.parentNode.disabled||!fe(n.parentNode,\"optgroup\"))){if(t=ce(n).val(),a)return t;s.push(t)}return s},set:function(e,t){var n,r,i=e.options,o=ce.makeArray(t),a=i.length;while(a--)((r=i[a]).selected=-1<ce.inArray(ce.valHooks.option.get(r),o))&&(n=!0);return n||(e.selectedIndex=-1),o}}}}),ce.each([\"radio\",\"checkbox\"],function(){ce.valHooks[this]={set:function(e,t){if(Array.isArray(t))return e.checked=-1<ce.inArray(ce(e).val(),t)}},le.checkOn||(ce.valHooks[this].get=function(e){return null===e.getAttribute(\"value\")?\"on\":e.value})});var Et=ie.location,jt={guid:Date.now()},At=/\\?/;ce.parseXML=function(e){var t,n;if(!e||\"string\"!=typeof e)return null;try{t=(new ie.DOMParser).parseFromString(e,\"text/xml\")}catch(e){}return n=t&&t.getElementsByTagName(\"parsererror\")[0],t&&!n||ce.error(\"Invalid XML: \"+(n?ce.map(n.childNodes,function(e){return e.textContent}).join(\"\\n\"):e)),t};var Dt=/^(?:focusinfocus|focusoutblur)$/,Nt=function(e){e.stopPropagation()};ce.extend(ce.event,{trigger:function(e,t,n,r){var i,o,a,s,u,l,c,f,p=[n||C],d=ue.call(e,\"type\")?e.type:e,h=ue.call(e,\"namespace\")?e.namespace.split(\".\"):[];if(o=f=a=n=n||C,3!==n.nodeType&&8!==n.nodeType&&!Dt.test(d+ce.event.triggered)&&(-1<d.indexOf(\".\")&&(d=(h=d.split(\".\")).shift(),h.sort()),u=d.indexOf(\":\")<0&&\"on\"+d,(e=e[ce.expando]?e:new ce.Event(d,\"object\"==typeof e&&e)).isTrigger=r?2:3,e.namespace=h.join(\".\"),e.rnamespace=e.namespace?new RegExp(\"(^|\\\\.)\"+h.join(\"\\\\.(?:.*\\\\.|)\")+\"(\\\\.|$)\"):null,e.result=void 0,e.target||(e.target=n),t=null==t?[e]:ce.makeArray(t,[e]),c=ce.event.special[d]||{},r||!c.trigger||!1!==c.trigger.apply(n,t))){if(!r&&!c.noBubble&&!y(n)){for(s=c.delegateType||d,Dt.test(s+d)||(o=o.parentNode);o;o=o.parentNode)p.push(o),a=o;a===(n.ownerDocument||C)&&p.push(a.defaultView||a.parentWindow||ie)}i=0;while((o=p[i++])&&!e.isPropagationStopped())f=o,e.type=1<i?s:c.bindType||d,(l=(_.get(o,\"events\")||Object.create(null))[e.type]&&_.get(o,\"handle\"))&&l.apply(o,t),(l=u&&o[u])&&l.apply&&$(o)&&(e.result=l.apply(o,t),!1===e.result&&e.preventDefault());return e.type=d,r||e.isDefaultPrevented()||c._default&&!1!==c._default.apply(p.pop(),t)||!$(n)||u&&v(n[d])&&!y(n)&&((a=n[u])&&(n[u]=null),ce.event.triggered=d,e.isPropagationStopped()&&f.addEventListener(d,Nt),n[d](),e.isPropagationStopped()&&f.removeEventListener(d,Nt),ce.event.triggered=void 0,a&&(n[u]=a)),e.result}},simulate:function(e,t,n){var r=ce.extend(new ce.Event,n,{type:e,isSimulated:!0});ce.event.trigger(r,null,t)}}),ce.fn.extend({trigger:function(e,t){return this.each(function(){ce.event.trigger(e,t,this)})},triggerHandler:function(e,t){var n=this[0];if(n)return ce.event.trigger(e,t,n,!0)}});var qt=/\\[\\]$/,Lt=/\\r?\\n/g,Ht=/^(?:submit|button|image|reset|file)$/i,Ot=/^(?:input|select|textarea|keygen)/i;function Pt(n,e,r,i){var t;if(Array.isArray(e))ce.each(e,function(e,t){r||qt.test(n)?i(n,t):Pt(n+\"[\"+(\"object\"==typeof t&&null!=t?e:\"\")+\"]\",t,r,i)});else if(r||\"object\"!==x(e))i(n,e);else for(t in e)Pt(n+\"[\"+t+\"]\",e[t],r,i)}ce.param=function(e,t){var n,r=[],i=function(e,t){var n=v(t)?t():t;r[r.length]=encodeURIComponent(e)+\"=\"+encodeURIComponent(null==n?\"\":n)};if(null==e)return\"\";if(Array.isArray(e)||e.jquery&&!ce.isPlainObject(e))ce.each(e,function(){i(this.name,this.value)});else for(n in e)Pt(n,e[n],t,i);return r.join(\"&\")},ce.fn.extend({serialize:function(){return ce.param(this.serializeArray())},serializeArray:function(){return this.map(function(){var e=ce.prop(this,\"elements\");return e?ce.makeArray(e):this}).filter(function(){var e=this.type;return this.name&&!ce(this).is(\":disabled\")&&Ot.test(this.nodeName)&&!Ht.test(e)&&(this.checked||!we.test(e))}).map(function(e,t){var n=ce(this).val();return null==n?null:Array.isArray(n)?ce.map(n,function(e){return{name:t.name,value:e.replace(Lt,\"\\r\\n\")}}):{name:t.name,value:n.replace(Lt,\"\\r\\n\")}}).get()}});var Mt=/%20/g,Rt=/#.*$/,It=/([?&])_=[^&]*/,Wt=/^(.*?):[ \\t]*([^\\r\\n]*)$/gm,Ft=/^(?:GET|HEAD)$/,$t=/^\\/\\//,Bt={},_t={},zt=\"*/\".concat(\"*\"),Xt=C.createElement(\"a\");function Ut(o){return function(e,t){\"string\"!=typeof e&&(t=e,e=\"*\");var n,r=0,i=e.toLowerCase().match(D)||[];if(v(t))while(n=i[r++])\"+\"===n[0]?(n=n.slice(1)||\"*\",(o[n]=o[n]||[]).unshift(t)):(o[n]=o[n]||[]).push(t)}}function Vt(t,i,o,a){var s={},u=t===_t;function l(e){var r;return s[e]=!0,ce.each(t[e]||[],function(e,t){var n=t(i,o,a);return\"string\"!=typeof n||u||s[n]?u?!(r=n):void 0:(i.dataTypes.unshift(n),l(n),!1)}),r}return l(i.dataTypes[0])||!s[\"*\"]&&l(\"*\")}function Gt(e,t){var n,r,i=ce.ajaxSettings.flatOptions||{};for(n in t)void 0!==t[n]&&((i[n]?e:r||(r={}))[n]=t[n]);return r&&ce.extend(!0,e,r),e}Xt.href=Et.href,ce.extend({active:0,lastModified:{},etag:{},ajaxSettings:{url:Et.href,type:\"GET\",isLocal:/^(?:about|app|app-storage|.+-extension|file|res|widget):$/.test(Et.protocol),global:!0,processData:!0,async:!0,contentType:\"application/x-www-form-urlencoded; charset=UTF-8\",accepts:{\"*\":zt,text:\"text/plain\",html:\"text/html\",xml:\"application/xml, text/xml\",json:\"application/json, text/javascript\"},contents:{xml:/\\bxml\\b/,html:/\\bhtml/,json:/\\bjson\\b/},responseFields:{xml:\"responseXML\",text:\"responseText\",json:\"responseJSON\"},converters:{\"* text\":String,\"text html\":!0,\"text json\":JSON.parse,\"text xml\":ce.parseXML},flatOptions:{url:!0,context:!0}},ajaxSetup:function(e,t){return t?Gt(Gt(e,ce.ajaxSettings),t):Gt(ce.ajaxSettings,e)},ajaxPrefilter:Ut(Bt),ajaxTransport:Ut(_t),ajax:function(e,t){\"object\"==typeof e&&(t=e,e=void 0),t=t||{};var c,f,p,n,d,r,h,g,i,o,v=ce.ajaxSetup({},t),y=v.context||v,m=v.context&&(y.nodeType||y.jquery)?ce(y):ce.event,x=ce.Deferred(),b=ce.Callbacks(\"once memory\"),w=v.statusCode||{},a={},s={},u=\"canceled\",T={readyState:0,getResponseHeader:function(e){var t;if(h){if(!n){n={};while(t=Wt.exec(p))n[t[1].toLowerCase()+\" \"]=(n[t[1].toLowerCase()+\" \"]||[]).concat(t[2])}t=n[e.toLowerCase()+\" \"]}return null==t?null:t.join(\", \")},getAllResponseHeaders:function(){return h?p:null},setRequestHeader:function(e,t){return null==h&&(e=s[e.toLowerCase()]=s[e.toLowerCase()]||e,a[e]=t),this},overrideMimeType:function(e){return null==h&&(v.mimeType=e),this},statusCode:function(e){var t;if(e)if(h)T.always(e[T.status]);else for(t in e)w[t]=[w[t],e[t]];return this},abort:function(e){var t=e||u;return c&&c.abort(t),l(0,t),this}};if(x.promise(T),v.url=((e||v.url||Et.href)+\"\").replace($t,Et.protocol+\"//\"),v.type=t.method||t.type||v.method||v.type,v.dataTypes=(v.dataType||\"*\").toLowerCase().match(D)||[\"\"],null==v.crossDomain){r=C.createElement(\"a\");try{r.href=v.url,r.href=r.href,v.crossDomain=Xt.protocol+\"//\"+Xt.host!=r.protocol+\"//\"+r.host}catch(e){v.crossDomain=!0}}if(v.data&&v.processData&&\"string\"!=typeof v.data&&(v.data=ce.param(v.data,v.traditional)),Vt(Bt,v,t,T),h)return T;for(i in(g=ce.event&&v.global)&&0==ce.active++&&ce.event.trigger(\"ajaxStart\"),v.type=v.type.toUpperCase(),v.hasContent=!Ft.test(v.type),f=v.url.replace(Rt,\"\"),v.hasContent?v.data&&v.processData&&0===(v.contentType||\"\").indexOf(\"application/x-www-form-urlencoded\")&&(v.data=v.data.replace(Mt,\"+\")):(o=v.url.slice(f.length),v.data&&(v.processData||\"string\"==typeof v.data)&&(f+=(At.test(f)?\"&\":\"?\")+v.data,delete v.data),!1===v.cache&&(f=f.replace(It,\"$1\"),o=(At.test(f)?\"&\":\"?\")+\"_=\"+jt.guid+++o),v.url=f+o),v.ifModified&&(ce.lastModified[f]&&T.setRequestHeader(\"If-Modified-Since\",ce.lastModified[f]),ce.etag[f]&&T.setRequestHeader(\"If-None-Match\",ce.etag[f])),(v.data&&v.hasContent&&!1!==v.contentType||t.contentType)&&T.setRequestHeader(\"Content-Type\",v.contentType),T.setRequestHeader(\"Accept\",v.dataTypes[0]&&v.accepts[v.dataTypes[0]]?v.accepts[v.dataTypes[0]]+(\"*\"!==v.dataTypes[0]?\", \"+zt+\"; q=0.01\":\"\"):v.accepts[\"*\"]),v.headers)T.setRequestHeader(i,v.headers[i]);if(v.beforeSend&&(!1===v.beforeSend.call(y,T,v)||h))return T.abort();if(u=\"abort\",b.add(v.complete),T.done(v.success),T.fail(v.error),c=Vt(_t,v,t,T)){if(T.readyState=1,g&&m.trigger(\"ajaxSend\",[T,v]),h)return T;v.async&&0<v.timeout&&(d=ie.setTimeout(function(){T.abort(\"timeout\")},v.timeout));try{h=!1,c.send(a,l)}catch(e){if(h)throw e;l(-1,e)}}else l(-1,\"No Transport\");function l(e,t,n,r){var i,o,a,s,u,l=t;h||(h=!0,d&&ie.clearTimeout(d),c=void 0,p=r||\"\",T.readyState=0<e?4:0,i=200<=e&&e<300||304===e,n&&(s=function(e,t,n){var r,i,o,a,s=e.contents,u=e.dataTypes;while(\"*\"===u[0])u.shift(),void 0===r&&(r=e.mimeType||t.getResponseHeader(\"Content-Type\"));if(r)for(i in s)if(s[i]&&s[i].test(r)){u.unshift(i);break}if(u[0]in n)o=u[0];else{for(i in n){if(!u[0]||e.converters[i+\" \"+u[0]]){o=i;break}a||(a=i)}o=o||a}if(o)return o!==u[0]&&u.unshift(o),n[o]}(v,T,n)),!i&&-1<ce.inArray(\"script\",v.dataTypes)&&ce.inArray(\"json\",v.dataTypes)<0&&(v.converters[\"text script\"]=function(){}),s=function(e,t,n,r){var i,o,a,s,u,l={},c=e.dataTypes.slice();if(c[1])for(a in e.converters)l[a.toLowerCase()]=e.converters[a];o=c.shift();while(o)if(e.responseFields[o]&&(n[e.responseFields[o]]=t),!u&&r&&e.dataFilter&&(t=e.dataFilter(t,e.dataType)),u=o,o=c.shift())if(\"*\"===o)o=u;else if(\"*\"!==u&&u!==o){if(!(a=l[u+\" \"+o]||l[\"* \"+o]))for(i in l)if((s=i.split(\" \"))[1]===o&&(a=l[u+\" \"+s[0]]||l[\"* \"+s[0]])){!0===a?a=l[i]:!0!==l[i]&&(o=s[0],c.unshift(s[1]));break}if(!0!==a)if(a&&e[\"throws\"])t=a(t);else try{t=a(t)}catch(e){return{state:\"parsererror\",error:a?e:\"No conversion from \"+u+\" to \"+o}}}return{state:\"success\",data:t}}(v,s,T,i),i?(v.ifModified&&((u=T.getResponseHeader(\"Last-Modified\"))&&(ce.lastModified[f]=u),(u=T.getResponseHeader(\"etag\"))&&(ce.etag[f]=u)),204===e||\"HEAD\"===v.type?l=\"nocontent\":304===e?l=\"notmodified\":(l=s.state,o=s.data,i=!(a=s.error))):(a=l,!e&&l||(l=\"error\",e<0&&(e=0))),T.status=e,T.statusText=(t||l)+\"\",i?x.resolveWith(y,[o,l,T]):x.rejectWith(y,[T,l,a]),T.statusCode(w),w=void 0,g&&m.trigger(i?\"ajaxSuccess\":\"ajaxError\",[T,v,i?o:a]),b.fireWith(y,[T,l]),g&&(m.trigger(\"ajaxComplete\",[T,v]),--ce.active||ce.event.trigger(\"ajaxStop\")))}return T},getJSON:function(e,t,n){return ce.get(e,t,n,\"json\")},getScript:function(e,t){return ce.get(e,void 0,t,\"script\")}}),ce.each([\"get\",\"post\"],function(e,i){ce[i]=function(e,t,n,r){return v(t)&&(r=r||n,n=t,t=void 0),ce.ajax(ce.extend({url:e,type:i,dataType:r,data:t,success:n},ce.isPlainObject(e)&&e))}}),ce.ajaxPrefilter(function(e){var t;for(t in e.headers)\"content-type\"===t.toLowerCase()&&(e.contentType=e.headers[t]||\"\")}),ce._evalUrl=function(e,t,n){return ce.ajax({url:e,type:\"GET\",dataType:\"script\",cache:!0,async:!1,global:!1,converters:{\"text script\":function(){}},dataFilter:function(e){ce.globalEval(e,t,n)}})},ce.fn.extend({wrapAll:function(e){var t;return this[0]&&(v(e)&&(e=e.call(this[0])),t=ce(e,this[0].ownerDocument).eq(0).clone(!0),this[0].parentNode&&t.insertBefore(this[0]),t.map(function(){var e=this;while(e.firstElementChild)e=e.firstElementChild;return e}).append(this)),this},wrapInner:function(n){return v(n)?this.each(function(e){ce(this).wrapInner(n.call(this,e))}):this.each(function(){var e=ce(this),t=e.contents();t.length?t.wrapAll(n):e.append(n)})},wrap:function(t){var n=v(t);return this.each(function(e){ce(this).wrapAll(n?t.call(this,e):t)})},unwrap:function(e){return this.parent(e).not(\"body\").each(function(){ce(this).replaceWith(this.childNodes)}),this}}),ce.expr.pseudos.hidden=function(e){return!ce.expr.pseudos.visible(e)},ce.expr.pseudos.visible=function(e){return!!(e.offsetWidth||e.offsetHeight||e.getClientRects().length)},ce.ajaxSettings.xhr=function(){try{return new ie.XMLHttpRequest}catch(e){}};var Yt={0:200,1223:204},Qt=ce.ajaxSettings.xhr();le.cors=!!Qt&&\"withCredentials\"in Qt,le.ajax=Qt=!!Qt,ce.ajaxTransport(function(i){var o,a;if(le.cors||Qt&&!i.crossDomain)return{send:function(e,t){var n,r=i.xhr();if(r.open(i.type,i.url,i.async,i.username,i.password),i.xhrFields)for(n in i.xhrFields)r[n]=i.xhrFields[n];for(n in i.mimeType&&r.overrideMimeType&&r.overrideMimeType(i.mimeType),i.crossDomain||e[\"X-Requested-With\"]||(e[\"X-Requested-With\"]=\"XMLHttpRequest\"),e)r.setRequestHeader(n,e[n]);o=function(e){return function(){o&&(o=a=r.onload=r.onerror=r.onabort=r.ontimeout=r.onreadystatechange=null,\"abort\"===e?r.abort():\"error\"===e?\"number\"!=typeof r.status?t(0,\"error\"):t(r.status,r.statusText):t(Yt[r.status]||r.status,r.statusText,\"text\"!==(r.responseType||\"text\")||\"string\"!=typeof r.responseText?{binary:r.response}:{text:r.responseText},r.getAllResponseHeaders()))}},r.onload=o(),a=r.onerror=r.ontimeout=o(\"error\"),void 0!==r.onabort?r.onabort=a:r.onreadystatechange=function(){4===r.readyState&&ie.setTimeout(function(){o&&a()})},o=o(\"abort\");try{r.send(i.hasContent&&i.data||null)}catch(e){if(o)throw e}},abort:function(){o&&o()}}}),ce.ajaxPrefilter(function(e){e.crossDomain&&(e.contents.script=!1)}),ce.ajaxSetup({accepts:{script:\"text/javascript, application/javascript, application/ecmascript, application/x-ecmascript\"},contents:{script:/\\b(?:java|ecma)script\\b/},converters:{\"text script\":function(e){return ce.globalEval(e),e}}}),ce.ajaxPrefilter(\"script\",function(e){void 0===e.cache&&(e.cache=!1),e.crossDomain&&(e.type=\"GET\")}),ce.ajaxTransport(\"script\",function(n){var r,i;if(n.crossDomain||n.scriptAttrs)return{send:function(e,t){r=ce(\"<script>\").attr(n.scriptAttrs||{}).prop({charset:n.scriptCharset,src:n.url}).on(\"load error\",i=function(e){r.remove(),i=null,e&&t(\"error\"===e.type?404:200,e.type)}),C.head.appendChild(r[0])},abort:function(){i&&i()}}});var Jt,Kt=[],Zt=/(=)\\?(?=&|$)|\\?\\?/;ce.ajaxSetup({jsonp:\"callback\",jsonpCallback:function(){var e=Kt.pop()||ce.expando+\"_\"+jt.guid++;return this[e]=!0,e}}),ce.ajaxPrefilter(\"json jsonp\",function(e,t,n){var r,i,o,a=!1!==e.jsonp&&(Zt.test(e.url)?\"url\":\"string\"==typeof e.data&&0===(e.contentType||\"\").indexOf(\"application/x-www-form-urlencoded\")&&Zt.test(e.data)&&\"data\");if(a||\"jsonp\"===e.dataTypes[0])return r=e.jsonpCallback=v(e.jsonpCallback)?e.jsonpCallback():e.jsonpCallback,a?e[a]=e[a].replace(Zt,\"$1\"+r):!1!==e.jsonp&&(e.url+=(At.test(e.url)?\"&\":\"?\")+e.jsonp+\"=\"+r),e.converters[\"script json\"]=function(){return o||ce.error(r+\" was not called\"),o[0]},e.dataTypes[0]=\"json\",i=ie[r],ie[r]=function(){o=arguments},n.always(function(){void 0===i?ce(ie).removeProp(r):ie[r]=i,e[r]&&(e.jsonpCallback=t.jsonpCallback,Kt.push(r)),o&&v(i)&&i(o[0]),o=i=void 0}),\"script\"}),le.createHTMLDocument=((Jt=C.implementation.createHTMLDocument(\"\").body).innerHTML=\"<form></form><form></form>\",2===Jt.childNodes.length),ce.parseHTML=function(e,t,n){return\"string\"!=typeof e?[]:(\"boolean\"==typeof t&&(n=t,t=!1),t||(le.createHTMLDocument?((r=(t=C.implementation.createHTMLDocument(\"\")).createElement(\"base\")).href=C.location.href,t.head.appendChild(r)):t=C),o=!n&&[],(i=w.exec(e))?[t.createElement(i[1])]:(i=Ae([e],t,o),o&&o.length&&ce(o).remove(),ce.merge([],i.childNodes)));var r,i,o},ce.fn.load=function(e,t,n){var r,i,o,a=this,s=e.indexOf(\" \");return-1<s&&(r=Tt(e.slice(s)),e=e.slice(0,s)),v(t)?(n=t,t=void 0):t&&\"object\"==typeof t&&(i=\"POST\"),0<a.length&&ce.ajax({url:e,type:i||\"GET\",dataType:\"html\",data:t}).done(function(e){o=arguments,a.html(r?ce(\"<div>\").append(ce.parseHTML(e)).find(r):e)}).always(n&&function(e,t){a.each(function(){n.apply(this,o||[e.responseText,t,e])})}),this},ce.expr.pseudos.animated=function(t){return ce.grep(ce.timers,function(e){return t===e.elem}).length},ce.offset={setOffset:function(e,t,n){var r,i,o,a,s,u,l=ce.css(e,\"position\"),c=ce(e),f={};\"static\"===l&&(e.style.position=\"relative\"),s=c.offset(),o=ce.css(e,\"top\"),u=ce.css(e,\"left\"),(\"absolute\"===l||\"fixed\"===l)&&-1<(o+u).indexOf(\"auto\")?(a=(r=c.position()).top,i=r.left):(a=parseFloat(o)||0,i=parseFloat(u)||0),v(t)&&(t=t.call(e,n,ce.extend({},s))),null!=t.top&&(f.top=t.top-s.top+a),null!=t.left&&(f.left=t.left-s.left+i),\"using\"in t?t.using.call(e,f):c.css(f)}},ce.fn.extend({offset:function(t){if(arguments.length)return void 0===t?this:this.each(function(e){ce.offset.setOffset(this,t,e)});var e,n,r=this[0];return r?r.getClientRects().length?(e=r.getBoundingClientRect(),n=r.ownerDocument.defaultView,{top:e.top+n.pageYOffset,left:e.left+n.pageXOffset}):{top:0,left:0}:void 0},position:function(){if(this[0]){var e,t,n,r=this[0],i={top:0,left:0};if(\"fixed\"===ce.css(r,\"position\"))t=r.getBoundingClientRect();else{t=this.offset(),n=r.ownerDocument,e=r.offsetParent||n.documentElement;while(e&&(e===n.body||e===n.documentElement)&&\"static\"===ce.css(e,\"position\"))e=e.parentNode;e&&e!==r&&1===e.nodeType&&((i=ce(e).offset()).top+=ce.css(e,\"borderTopWidth\",!0),i.left+=ce.css(e,\"borderLeftWidth\",!0))}return{top:t.top-i.top-ce.css(r,\"marginTop\",!0),left:t.left-i.left-ce.css(r,\"marginLeft\",!0)}}},offsetParent:function(){return this.map(function(){var e=this.offsetParent;while(e&&\"static\"===ce.css(e,\"position\"))e=e.offsetParent;return e||J})}}),ce.each({scrollLeft:\"pageXOffset\",scrollTop:\"pageYOffset\"},function(t,i){var o=\"pageYOffset\"===i;ce.fn[t]=function(e){return M(this,function(e,t,n){var r;if(y(e)?r=e:9===e.nodeType&&(r=e.defaultView),void 0===n)return r?r[i]:e[t];r?r.scrollTo(o?r.pageXOffset:n,o?n:r.pageYOffset):e[t]=n},t,e,arguments.length)}}),ce.each([\"top\",\"left\"],function(e,n){ce.cssHooks[n]=Ye(le.pixelPosition,function(e,t){if(t)return t=Ge(e,n),_e.test(t)?ce(e).position()[n]+\"px\":t})}),ce.each({Height:\"height\",Width:\"width\"},function(a,s){ce.each({padding:\"inner\"+a,content:s,\"\":\"outer\"+a},function(r,o){ce.fn[o]=function(e,t){var n=arguments.length&&(r||\"boolean\"!=typeof e),i=r||(!0===e||!0===t?\"margin\":\"border\");return M(this,function(e,t,n){var r;return y(e)?0===o.indexOf(\"outer\")?e[\"inner\"+a]:e.document.documentElement[\"client\"+a]:9===e.nodeType?(r=e.documentElement,Math.max(e.body[\"scroll\"+a],r[\"scroll\"+a],e.body[\"offset\"+a],r[\"offset\"+a],r[\"client\"+a])):void 0===n?ce.css(e,t,i):ce.style(e,t,n,i)},s,n?e:void 0,n)}})}),ce.each([\"ajaxStart\",\"ajaxStop\",\"ajaxComplete\",\"ajaxError\",\"ajaxSuccess\",\"ajaxSend\"],function(e,t){ce.fn[t]=function(e){return this.on(t,e)}}),ce.fn.extend({bind:function(e,t,n){return this.on(e,null,t,n)},unbind:function(e,t){return this.off(e,null,t)},delegate:function(e,t,n,r){return this.on(t,e,n,r)},undelegate:function(e,t,n){return 1===arguments.length?this.off(e,\"**\"):this.off(t,e||\"**\",n)},hover:function(e,t){return this.on(\"mouseenter\",e).on(\"mouseleave\",t||e)}}),ce.each(\"blur focus focusin focusout resize scroll click dblclick mousedown mouseup mousemove mouseover mouseout mouseenter mouseleave change select submit keydown keypress keyup contextmenu\".split(\" \"),function(e,n){ce.fn[n]=function(e,t){return 0<arguments.length?this.on(n,null,e,t):this.trigger(n)}});var en=/^[\\s\\uFEFF\\xA0]+|([^\\s\\uFEFF\\xA0])[\\s\\uFEFF\\xA0]+$/g;ce.proxy=function(e,t){var n,r,i;if(\"string\"==typeof t&&(n=e[t],t=e,e=n),v(e))return r=ae.call(arguments,2),(i=function(){return e.apply(t||this,r.concat(ae.call(arguments)))}).guid=e.guid=e.guid||ce.guid++,i},ce.holdReady=function(e){e?ce.readyWait++:ce.ready(!0)},ce.isArray=Array.isArray,ce.parseJSON=JSON.parse,ce.nodeName=fe,ce.isFunction=v,ce.isWindow=y,ce.camelCase=F,ce.type=x,ce.now=Date.now,ce.isNumeric=function(e){var t=ce.type(e);return(\"number\"===t||\"string\"===t)&&!isNaN(e-parseFloat(e))},ce.trim=function(e){return null==e?\"\":(e+\"\").replace(en,\"$1\")},\"function\"==typeof define&&define.amd&&define(\"jquery\",[],function(){return ce});var tn=ie.jQuery,nn=ie.$;return ce.noConflict=function(e){return ie.$===ce&&(ie.$=nn),e&&ie.jQuery===ce&&(ie.jQuery=tn),ce},\"undefined\"==typeof e&&(ie.jQuery=ie.$=ce),ce});";
// 仅识别当前酒馆 AI 显示正则明确提供的代码。楼层捕获值只能成为内容。
  function parseProseDocument(html) {
    const doc = hostDocument.implementation.createHTMLDocument('');
    const fenced = /^\s*\x60{3}(?:html?|xhtml)?[ \t]*\r?\n([\s\S]*?)\x60{3}\s*$/i.exec(html);
    doc.documentElement.innerHTML = fenced ? fenced[1] : html;
    // 单一 srcdoc 外壳直接使用回放的隔离页。内层代码和捕获文本仍按同一套规则检查。
    const child = doc.body?.firstElementChild;
    if (child?.matches('iframe[srcdoc]') && doc.body.childElementCount === 1 &&
        !doc.body.textContent.trim() && !doc.head.querySelector('script')) {
      const nested = child.getAttribute('srcdoc');
      if (nested) doc.documentElement.innerHTML = nested;
    }
    return doc;
  }

  function proseActiveParts(doc) {
    const parts = [];
    for (const el of doc.querySelectorAll('*')) {
      if (el.localName === 'script') {
        const src = el.getAttribute('src');
        parts.push(['script', el.getAttribute('type') || '', src, el.textContent.trim()]);
      } else if (el.localName === 'iframe') {
        parts.push(['iframe', el.getAttribute('src'), el.getAttribute('srcdoc')]);
      }
      for (const attr of el.attributes) {
        if (/^on/i.test(attr.name)) parts.push(['event', attr.name, attr.value.trim()]);
      }
    }
    return parts.map(part => JSON.stringify(part));
  }

  function readProseTemplates() {
    const helper = window.TavernHelper || hostWindow.TavernHelper;
    const read = typeof getTavernRegexes === 'function' ? getTavernRegexes : helper?.getTavernRegexes;
    const templates = new Map();
    const add = rules => {
      if (!Array.isArray(rules)) return;
      for (const r of rules) {
        if (!r || r.enabled === false || r.disabled || (r.promptOnly && !r.markdownOnly)
          || r.destination?.display === false || r.source?.ai_output === false
          || (Array.isArray(r.placement) && !r.placement.includes(2))) continue;
        const raw = String(r.replace_string ?? r.replaceString ?? '');
        if (!/<(?:!doctype|html|body|head|button|input|select|textarea|dialog|form|audio|video|script|iframe|canvas)\b|\son\w+\s*=/i.test(raw)) continue;
        if (!templates.has(raw)) templates.set(raw, []);
        templates.get(raw).push([r.min_depth ?? r.minDepth, r.max_depth ?? r.maxDepth]);
      }
    };
    if (typeof read === 'function') {
      const scopes = [{type:'global'}, {type:'preset', name:'in_use'}];
      const charEnabled = typeof isCharacterTavernRegexesEnabled === 'function'
        ? isCharacterTavernRegexesEnabled : helper?.isCharacterTavernRegexesEnabled;
      if (charEnabled?.() !== false) scopes.push({type:'character', name:'current'});
      for (const scope of scopes) {
        try { add(read.call(helper, scope)); } catch (_) {}
      }
    } else {
      const ctx = hostWindow.SillyTavern?.getContext?.();
      add(ctx?.getRegexScripts?.() ?? ctx?.extensionSettings?.regex);
    }
    return [...templates].map(([raw, ranges]) => ({raw, ranges}));
  }

  function makeProsePermissionProbe(total) {
    let templates;
    try {
      if (isLiveStreaming) {
        liveProseTemplates ??= {rules:readProseTemplates(), segments:new Map()};
        templates = liveProseTemplates.rules;
      } else templates = readProseTemplates();
    } catch (_) { return null; }
    if (!templates.length) return null;
    return (html, source, {messageId}) => {
      if (!source || !Number.isInteger(messageId)) return false;
      const depth = Math.max(0, total - 1 - messageId);
      const available = templates.filter(rule => rule.ranges.some(([min, max]) =>
        (min == null || min < 0 || depth >= min) && (max == null || max < 0 || depth <= max)));
      if (!available.length) return false;
      const parts = proseActiveParts(parseProseDocument(html));
      // 无脚本的整页或表单仍可使用独立样式。执行部分必须逐一精确匹配，不能把 $1 当作代码。
      return parts.every(part => !/\$(?:\d+|&|<[^>]+>)|<\/script/i.test(part) && available.some(rule => {
        rule.parts ??= new Set(proseActiveParts(parseProseDocument(rule.raw)));
        return rule.parts.has(part);
      }));
    };
  }

  // 这是序列化到无同源权限的子页面内的代码，不能引用外部作用域。
  function startProsePage({id, source, variables, mvu, token}) {
    const send = (state, height) => parent.postMessage({kind:'combat-prose-view', token, state, height}, '*');
    const current = n => n == null || n === 'latest' || Number(n) === -1 || Number(n) === id;
    const read = (data, opts = {}) => (!opts.type || opts.type === 'message') && current(opts.message_id)
      ? structuredClone(data) : {};
    const api = {
      getCurrentMessageId: () => id,
      getChatMessages: n => current(n) ? [{message_id:id, role:'assistant', message:source}] : [],
      getVariables: opts => read(variables, opts),
      waitGlobalInitialized: async name => { if (!window[name]) throw Error('此视图未提供 ' + name); },
    };
    Object.assign(window, api);
    window.TavernHelper = api;
    window.Mvu = {getMvuData: opts => read(mvu || variables, opts)};
    let failed = false, last = 0, pending = false;
    const fail = () => { if (!failed) send('error'); failed = true; };
    addEventListener('error', fail);
    addEventListener('unhandledrejection', fail);
    function measure() {
      if (pending || failed) return;
      pending = true;
      // 浏览器可暂停折叠栏或视口外跨域 iframe 的动画帧。初次排版不依赖动画帧。
      setTimeout(() => {
        pending = false;
        const body = document.body;
        if (failed || !body) return;
        const height = Math.ceil(body.getBoundingClientRect().height);
        if (height > 0 && height !== last && (body.innerText.trim() || body.querySelector('svg,canvas,img,input,iframe,video,audio,textarea,select,button'))) {
          last = height;
          send('ready', height);
        }
      }, 16);
    }
    addEventListener('load', () => {
      new ResizeObserver(measure).observe(document.body);
      new MutationObserver(measure).observe(document.body, {childList:true, subtree:true, characterData:true});
      measure();
    }, {once:true});
  }

  function proseVariableSnapshot(id, code) {
    if (!/\b(?:getVariables|getMvuData)\b/.test(code)) return {};
    const helper = window.TavernHelper || hostWindow.TavernHelper;
    const opts = {type:'message', message_id:id};
    function snapshot(fn, owner) {
      try {
        const obj = fn?.call(owner, opts);
        if (obj?.stat_data && typeof obj.stat_data === 'object') return {stat_data:obj.stat_data};
      } catch (_) {}
      return null;
    }
    const getter = typeof getVariables === 'function' ? getVariables : helper?.getVariables;
    const mv = typeof Mvu !== 'undefined' ? Mvu : (window.Mvu || hostWindow.Mvu);
    const variables = /\bgetVariables\b/.test(code) ? snapshot(getter, helper) : null;
    const mvu = /\bgetMvuData\b/.test(code) ? snapshot(mv?.getMvuData, mv) : null;
    return {variables:variables || {}, mvu};
  }

  function proseToken() {
    return Array.from(hostWindow.crypto.getRandomValues(new Uint8Array(16)), n => n.toString(16).padStart(2,'0')).join('');
  }

  function createProsePage(seg, token) {
    const html = seg.interactiveHtml;
    const doc = parseProseDocument(html);
    const nonce = proseToken();
    const makeScript = text => {
      const el = doc.createElement('script');
      el.setAttribute('nonce', nonce);
      el.textContent = text;
      return el;
    };
    doc.querySelectorAll('meta,base,link,object,embed,applet,frame,frameset,template,noscript').forEach(el => el.remove());
    const scriptList = [...doc.querySelectorAll('script')];
    const code = proseActiveParts(doc).join('\n');
    let needJq = /\bjQuery\b|\$\s*[.(]/.test(code);
    for (const el of scriptList) {
      if (el.hasAttribute('src')) {
        if (!/\/jquery(?:[-.][\d.]+)?(?:\.min)?\.js(?:\?|$)/i.test(el.getAttribute('src'))) throw Error('需要外部脚本');
        needJq = true;
        el.remove();
        continue;
      }
      if (el.namespaceURI !== 'http://www.w3.org/1999/xhtml') throw Error('非 HTML 脚本');
      el.setAttribute('nonce', nonce);
    }
    // 不传递父页面引用或任意消息代理。外链子页只允许正则模板写死的 HTTPS 地址。
    const frames = new Set();
    for (const el of doc.querySelectorAll('iframe')) {
      const src = el.getAttribute('src') || '';
      if (el.hasAttribute('srcdoc')) {
        el.removeAttribute('src');
        if (/<script\b|\son\w+=/i.test(el.getAttribute('srcdoc'))) throw Error('内嵌页脚本');
      } else {
        const url = new URL(src);
        if (url.protocol !== 'https:' || url.username || url.password) throw Error('不支持的嵌入地址');
        frames.add(url.origin);
      }
      el.setAttribute('sandbox', 'allow-scripts');
      el.setAttribute('referrerpolicy', 'no-referrer');
      el.removeAttribute('allow');
    }
    let seq = 0;
    for (const el of doc.querySelectorAll('*')) {
      for (const attr of [...el.attributes]) {
        if (/^on/i.test(attr.name)) {
          el.removeAttribute(attr.name);
          if (!/^on[a-z]+$/i.test(attr.name) || /<\/script/i.test(attr.value)) throw Error('事件格式');
          const key = 'p' + seq++;
          el.setAttribute('data-prose-' + key, '');
          const code = 'document.querySelector("[data-prose-' + key + ']").' + attr.name + '=function(event){\n' + attr.value + '\n};';
          const bind = makeScript(code);
          if (el === doc.body || el === doc.documentElement || el === doc.head) doc.body.prepend(bind);
          else el.after(bind);
        } else if (/^(?:href|xlink:href|action|formaction|ping|target|download)$/i.test(attr.name) && !attr.value.startsWith('#')) {
          el.removeAttribute(attr.name);
        }
      }
    }
    const policy = doc.createElement('meta');
    policy.httpEquiv = 'Content-Security-Policy';
    policy.content = "default-src 'none'; base-uri 'none'; form-action 'none'; style-src 'unsafe-inline'; img-src data:; font-src data:; script-src 'nonce-" +
      nonce + "'; frame-src " + ([...frames].join(' ') || "'none'") + ";";
    const theme = hostWindow.getComputedStyle(replayProseBody);
    const css = doc.createElement('style');
    css.textContent = 'html,body{margin:0;padding:0}body{display:flow-root;overflow-wrap:anywhere;font:14px/1.75 system-ui,sans-serif;color:' +
      theme.color + '}img,iframe,video{max-width:100%}button,input,select,textarea{font:inherit}';
    const params = {id:seg.messageId, source:seg.interactiveSource, token, ...proseVariableSnapshot(seg.messageId, code)};
    const json = JSON.stringify(params).replace(/</g,'\\u003c').replace(/\u2028/g,'\\u2028').replace(/\u2029/g,'\\u2029');
    const boot = makeScript('(' + startProsePage.toString() + ')(' + json + ');');
    doc.head.prepend(policy, css, boot, ...(needJq ? [makeScript(replayProseJQuery)] : []));
    return '<!DOCTYPE html>\n' + doc.documentElement.outerHTML;
  }

  function clearProseViews(id) {
    for (const view of proseViews.values()) {
      if (id == null || Number(id) === view.seg.messageId) view.dispose();
    }
  }

  function reusableProseView(seg) {
    const view = proseViews.get(seg.id);
    if (!view) return null;
    if (view.card.parentNode === replayProseBody && seg.interactiveHtml &&
      ['interactiveHtml','interactiveSource','text','primaryFrameIndex','localThought','stageLabel']
        .every(key => view.seg[key] === seg[key])) return view;
    view.dispose();
    return null;
  }

  function syncProseChildren(next) {
    // replaceChildren 即便接收相同的 iframe 也会重新加载。保留阅读范围内的原节点。
    const wanted = new Set(next);
    for (const view of proseViews.values()) if (!wanted.has(view.card)) view.dispose();
    for (const el of [...replayProseBody.children]) if (!wanted.has(el)) el.remove();
    let cursor = replayProseBody.firstElementChild;
    for (const el of next) {
      if (cursor === el) cursor = cursor.nextElementSibling;
      else if (el.isConnected && replayProseBody.moveBefore) replayProseBody.moveBefore(el, cursor);
      else replayProseBody.insertBefore(el, cursor);
    }
  }

  // 同一段可能有两个同名卡片。仅按原文中可独立复现的成对标签拆分，
  // 保留中间的普通叙事，并让各模板读取自己的片段，避免跨卡片查找重复 ID。
  function prosePages(seg) {
    const whole = seg.interactiveHtml;
    if (!['html','body','!doctype'].some(tag =>
      (whole.match(new RegExp('<' + tag + '\\b', 'gi')) || []).length > 1)) return [seg];
    const total = ChatTexts.read(hostWindow)?.length ?? Math.max(1, messages.size);
    const approve = makeProsePermissionProbe(total);
    const source = seg.interactiveSource.replace(/<\/?(?:recorder_output|recorder_body|gametxt|game_txt|main_text|story_body)\b[^>]*>/gi, '');
    const pages = [];
    let offset = 0, count = 0;
    const addText = s => {
      if (/<(?:html|body|!doctype|script|iframe)\b/i.test(s)) throw Error('无法独立定位交互页');
      if (s.trim()) pages.push({text:s.trim()});
    };
    for (const [part] of source.matchAll(/<([\p{L}_][\p{L}\p{N}_:-]*)(?:\s[^<>]*?)?>([\s\S]*?)<\/\1\s*>/gu)) {
      const raw = runDisplayRegex(part, Math.max(0, total - seg.messageId - 1));
      if (typeof raw !== 'string' || raw === part || !/<(?:html|body|!doctype)\b/i.test(raw)) continue;
      const html = raw.replace(/\x60{3}[ \t]*(?:html?|xhtml)?[ \t]*\r?\n([\s\S]*?)\x60{3}/gi, '$1').trim();
      const at = whole.indexOf(html, offset);
      if (at < 0 || !approve?.(html, part, {messageId:seg.messageId, gapIndex:seg.gapIndex + '.' + count})) continue;
      addText(whole.slice(offset, at));
      pages.push({...seg, interactiveSource:part, interactiveHtml:html});
      offset = at + html.length;
      count++;
    }
    addText(whole.slice(offset));
    if (count < 2) throw Error('无法拆分交互页');
    return pages;
  }

  function installProseView(seg, card, meta) {
    const fallback = card.querySelector('.replay-prose-rich');
    const button = make('button', 'replay-prose-mode');
    button.type = 'button';
    meta.append(button);
    const frames = new Map();
    let viewport, timer;
    function showStatic(failed = false) {
      hostWindow.clearTimeout(timer);
      hostWindow.removeEventListener('message', receive);
      viewport?.remove();
      viewport = null;
      frames.clear();
      if (fallback) fallback.hidden = false;
      button.textContent = failed ? '重试交互' : '交互视图';
      button.title = failed ? '交互模板未能显示，已恢复正文。点击重新加载' : '使用酒馆显示正则重新加载此段交互内容';
      button.setAttribute('aria-pressed','false');
    }
    function receive(e) {
      const data = e.data;
      if (data?.kind !== 'combat-prose-view') return;
      const frame = frames.get(data.token);
      if (!frame || e.source !== frame.contentWindow) return;
      if (data.state === 'error') { showStatic(true); return; }
      if (data.state !== 'ready' || !Number.isFinite(data.height) || data.height <= 0) return;
      frame.style.height = Math.max(36, Math.min(720, Math.ceil(data.height))) + 'px';
      frame.classList.remove('is-loading');
      if (viewport.querySelector('.is-loading')) return;
      hostWindow.clearTimeout(timer);
      viewport.classList.remove('is-loading');
      if (fallback) fallback.hidden = true;
    }
    function showInteractive() {
      try {
        viewport = make('div', 'replay-prose-pages is-loading');
        for (const page of prosePages(seg)) {
          if (!page.interactiveHtml) {
            renderSanitizedProseHtml(viewport, page.text);
            continue;
          }
          const token = proseToken();
          const frame = make('iframe', 'replay-prose-frame is-loading');
          frame.title = '交互正文 · 楼层 #' + seg.messageId + ' · ' + seg.stageLabel;
          frame.setAttribute('sandbox', 'allow-scripts');
          frame.setAttribute('referrerpolicy', 'no-referrer');
          frame.srcdoc = createProsePage(page, token);
          frames.set(token, frame);
          viewport.append(frame);
        }
        hostWindow.addEventListener('message', receive);
        timer = hostWindow.setTimeout(() => showStatic(true), 5000);
        button.textContent = '静态正文';
        button.title = '停止此段交互，显示静态正文';
        button.setAttribute('aria-pressed','true');
        card.append(viewport);
      } catch (_) { showStatic(true); }
    }
    button.addEventListener('click', e => {
      e.stopPropagation();
      if (viewport) showStatic();
      else showInteractive();
    });
    proseViews.set(seg.id, {card, button, seg, dispose() {
      showStatic();
      proseViews.delete(seg.id);
    }});
    showInteractive();
  }
// ---------- 战斗目录 · 战况回放控制器与视图（directory-replay.js） ----------
  const VITALS_BACKDROP_KEY = 'dlc-combatpro-vitals-backdrop';
  const REPLAY_SPEED_KEY = 'dlc-directory-replay-speed';
  const REPLAY_FOLLOW_KEY = 'dlc-directory-replay-follow';
  const REPLAY_GRANULARITY_KEY = 'dlc-directory-replay-granularity';
  const REPLAY_SPLIT_PCT_KEY = 'dlc-directory-replay-split-pct';
  const REPLAY_VSPLIT_PCT_KEY = 'dlc-directory-replay-vsplit-pct';
  const REPLAY_PROSE_SCOPE_KEY = 'dlc-directory-replay-prose-scope';
  const REPLAY_LOG_SCOPE_KEY = 'dlc-directory-replay-log-scope';
  const REPLAY_UNITS_COLLAPSED_KEY = 'dlc-directory-replay-units-collapsed';
  const REPLAY_UNITS_HEIGHT_KEY = 'dlc-directory-replay-units-height';
  const REPLAY_STACKED_AXIS_H_KEY = 'dlc-directory-replay-stacked-axis-h';
  const REPLAY_STACKED_PROSE_H_KEY = 'dlc-directory-replay-stacked-prose-h';
  const REPLAY_STACKED_LOG_H_KEY = 'dlc-directory-replay-stacked-log-h';

  const REPLAY_RES_SVGS = {
    HP: '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M12 21.35l-1.45-1.32C5.4 15.36 2 12.28 2 8.5 2 5.42 4.42 3 7.5 3c1.74 0 3.41.81 4.5 2.09C13.09 3.81 14.76 3 16.5 3 19.58 3 22 5.42 22 8.5c0 3.78-3.4 6.86-8.55 11.54L12 21.35z"/></svg>',
    MP: '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M12 2.5S5.5 10.2 5.5 14.8a6.5 6.5 0 0 0 13 0C18.5 10.2 12 2.5 12 2.5z"/></svg>',
    SP: '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M13 2L4 14h6l-1 8 9-12h-6l1-8z"/></svg>',
  };

  // Font Awesome Free 6.5.1 Solid (CC BY 4.0) 五维图标
  const REPLAY_FA_ATTR_ICONS = {
    力: { tone: 'str', viewBox: '0 0 640 512', path: 'M96 64c0-17.7 14.3-32 32-32h32c17.7 0 32 14.3 32 32V224v64V448c0 17.7-14.3 32-32 32H128c-17.7 0-32-14.3-32-32V384H64c-17.7 0-32-14.3-32-32V288c-17.7 0-32-14.3-32-32s14.3-32 32-32V160c0-17.7 14.3-32 32-32H96V64zm448 0v64h32c17.7 0 32 14.3 32 32v64c17.7 0 32 14.3 32 32s-14.3 32-32 32v64c0 17.7-14.3 32-32 32H544v64c0 17.7-14.3 32-32 32H480c-17.7 0-32-14.3-32-32V288 224 64c0-17.7 14.3-32 32-32h32c17.7 0 32 14.3 32 32zM416 224v64H224V224H416z' },
    敏: { tone: 'agi', viewBox: '0 0 512 512', path: 'M278.5 215.6L23 471c-9.4 9.4-9.4 24.6 0 33.9s24.6 9.4 33.9 0l74.8-74.8c7.4 4.6 15.3 8.2 23.8 10.5C200.3 452.8 270 454.5 338 409.4c12.2-8.1 5.8-25.4-8.8-25.4l-16.1 0c-5.1 0-9.2-4.1-9.2-9.2c0-4.1 2.7-7.6 6.5-8.8l97.7-29.3c3.4-1 6.4-3.1 8.4-6.1c4.4-6.4 8.6-12.9 12.6-19.6c6.2-10.3-1.5-23-13.5-23l-38.6 0c-5.1 0-9.2-4.1-9.2-9.2c0-4.1 2.7-7.6 6.5-8.8l80.9-24.3c4.6-1.4 8.4-4.8 10.2-9.3C494.5 163 507.8 86.1 511.9 36.8c.8-9.9-3-19.6-10-26.6s-16.7-10.8-26.6-10C391.5 7 228.5 40.5 137.4 131.6C57.3 211.7 56.7 302.3 71.3 356.4c2.1 7.9 12 9.6 17.8 3.8L253.6 195.8c6.2-6.2 16.4-6.2 22.6 0c5.4 5.4 6.1 13.6 2.2 19.8z' },
    体: { tone: 'con', viewBox: '0 0 512 512', path: 'M269.4 2.9C265.2 1 260.7 0 256 0s-9.2 1-13.4 2.9L54.3 82.8c-22 9.3-38.4 31-38.3 57.2c.5 99.2 41.3 280.7 213.6 363.2c16.7 8 36.1 8 52.8 0C454.7 420.7 495.5 239.2 496 140c.1-26.2-16.3-47.9-38.3-57.2L269.4 2.9zM144 221.3c0-33.8 27.4-61.3 61.3-61.3c16.2 0 31.8 6.5 43.3 17.9l7.4 7.4 7.4-7.4c11.5-11.5 27.1-17.9 43.3-17.9c33.8 0 61.3 27.4 61.3 61.3c0 16.2-6.5 31.8-17.9 43.3l-82.7 82.7c-6.2 6.2-16.4 6.2-22.6 0l-82.7-82.7c-11.5-11.5-17.9-27.1-17.9-43.3z' },
    智: { tone: 'int', viewBox: '0 0 512 512', path: 'M184 0c30.9 0 56 25.1 56 56V456c0 30.9-25.1 56-56 56c-28.9 0-52.7-21.9-55.7-50.1c-5.2 1.4-10.7 2.1-16.3 2.1c-35.3 0-64-28.7-64-64c0-7.4 1.3-14.6 3.6-21.2C21.4 367.4 0 338.2 0 304c0-31.9 18.7-59.5 45.8-72.3C37.1 220.8 32 207 32 192c0-30.7 21.6-56.3 50.4-62.6C80.8 123.9 80 118 80 112c0-29.9 20.6-55.1 48.3-62.1C131.3 21.9 155.1 0 184 0zM328 0c28.9 0 52.6 21.9 55.7 49.9c27.8 7 48.3 32.1 48.3 62.1c0 6-.8 11.9-2.4 17.4c28.8 6.2 50.4 31.9 50.4 62.6c0 15-5.1 28.8-13.8 39.7C493.3 244.5 512 272.1 512 304c0 34.2-21.4 63.4-51.6 74.8c2.3 6.6 3.6 13.8 3.6 21.2c0 35.3-28.7 64-64 64c-5.6 0-11.1-.7-16.3-2.1c-3 28.2-26.8 50.1-55.7 50.1c-30.9 0-56-25.1-56-56V56c0-30.9 25.1-56 56-56z' },
    精: { tone: 'spi', viewBox: '0 0 576 512', path: 'M288 32c-80.8 0-145.5 36.8-192.6 80.6C48.6 156 17.3 208 2.5 243.7c-3.3 7.9-3.3 16.7 0 24.6C17.3 304 48.6 356 95.4 399.4C142.5 443.2 207.2 480 288 480s145.5-36.8 192.6-80.6c46.8-43.5 78.1-95.4 93-131.1c3.3-7.9 3.3-16.7 0-24.6c-14.9-35.7-46.2-87.7-93-131.1C433.5 68.8 368.8 32 288 32zM144 256a144 144 0 1 1 288 0 144 144 0 1 1 -288 0zm144-64c0 35.3-28.7 64-64 64c-7.1 0-13.9-1.2-20.3-3.3c-5.5-1.8-11.9 1.6-11.7 7.4c.3 6.9 1.3 13.8 3.2 20.7c13.7 51.2 66.4 81.6 117.6 67.9s81.6-66.4 67.9-117.6c-11.1-41.5-47.8-69.4-88.6-71.1c-5.8-.2-9.2 6.1-7.4 11.7c2.1 6.4 3.3 13.2 3.3 20.3z' },
  };

  const REPLAY_ICONS = {
    barPlay: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><polygon points="10.2 8.4 16.2 12 10.2 15.6" fill="currentColor" stroke="none"/></svg>',
    battlePlay: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polygon points="7 5.5 18.5 12 7 18.5"/></svg>',
    prevRound: '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><rect x="4" y="5" width="2.4" height="14" rx="1"/><path d="M19 5.6v12.8L9.2 12 19 5.6z"/></svg>',
    prevStage: '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M16.8 5.2v13.6L6.8 12l10-6.8z"/></svg>',
    reversePlay: '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M12.2 5.6v12.8L3.2 12l9-6.4zm8.6 0v12.8L11.8 12l9-6.4z"/></svg>',
    forwardPlay: '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M6.8 4.8l12 7.2-12 7.2V4.8z"/></svg>',
    pause: '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><rect x="6.5" y="5" width="3.8" height="14" rx="1"/><rect x="13.7" y="5" width="3.8" height="14" rx="1"/></svg>',
    nextStage: '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M7.2 5.2v13.6L17.2 12l-10-6.8z"/></svg>',
    nextRound: '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M5 5.6v12.8L14.8 12 5 5.6z"/><rect x="17.6" y="5" width="2.4" height="14" rx="1"/></svg>',
    link: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"/><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"/></svg>',
    logList: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M8.5 6.5h11.5M8.5 12h11.5M8.5 17.5h8.5"/><circle cx="4.5" cy="6.5" r="1.25" fill="currentColor" stroke="none"/><circle cx="4.5" cy="12" r="1.25" fill="currentColor" stroke="none"/><circle cx="4.5" cy="17.5" r="1.25" fill="currentColor" stroke="none"/></svg>',
    proseSplit: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="4" width="18" height="16" rx="2.5"/><line x1="12" y1="4" x2="12" y2="20"/><circle cx="7.5" cy="10.2" r="1.6"/><path d="M5.3 15.2h4.4"/><path d="M14.6 8.8h4M14.6 12.2h4M14.6 15.6h2.7"/></svg>',
    swords: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><g transform="translate(12 12) rotate(-45)"><path d="M0-10.5 2-8V4.2h-4V-8Z"/><path d="M-3.8 4.6h7.6M0 4.6v4.6"/></g><g transform="translate(12 12) rotate(45)"><path d="M0-10.5 2-8V4.2h-4V-8Z"/><path d="M-3.8 4.6h7.6M0 4.6v4.6"/></g></svg>',
    book: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20"/><path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z"/></svg>',
    quill: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.35" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M19.5 3.5c-5.6.4-10 3.2-12.3 7.5-1.1 2.1-1.5 4.3-1.6 6.5 2.2-.2 4.4-.8 6.4-2 4.2-2.4 6.8-6.6 7.5-12Z"/><path d="M5 20c2.5-4.2 5.8-7.5 10.1-10.1"/><path d="M7.8 15.8H4.6M11.4 11.8H8.1"/></svg>',
    chevronDown: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m4 6 4 4 4-4"/></svg>',
    tpTime: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.45" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="8" cy="8" r="5.25"/><path d="M8 4.8v3.5l2.4 1.4"/></svg>',
    tpLocation: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.45" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M8 13.2s-3.4-3.55-3.4-6.2A3.4 3.4 0 0 1 8 3.6 3.4 3.4 0 0 1 11.4 7c0 2.65-3.4 6.2-3.4 6.2Z"/><circle cx="8" cy="7" r="1.2"/></svg>',
    tpWeather: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.45" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4.6 11.2h6.15a2.15 2.15 0 0 0 .2-4.3 3.35 3.35 0 0 0-6.24-.95A2.42 2.42 0 0 0 4.6 11.2Z"/></svg>',
    maximizeEnter: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3.5" y="4.5" width="17" height="15" rx="2"/><line x1="3.5" y1="8.5" x2="20.5" y2="8.5"/></svg>',
    maximizeExit: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3.5" y="7.5" width="13.5" height="12" rx="1.8"/><path d="M7.5 7.5V5.8A1.8 1.8 0 0 1 9.3 4h9.4a1.8 1.8 0 0 1 1.8 1.8v8.4a1.8 1.8 0 0 1-1.8 1.8H17"/></svg>',
    fullscreenEnter: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/></svg>',
    fullscreenExit: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 4v5H4M15 4v5h5M9 20v-5H4M15 20v-5h5"/></svg>',
  };

  const SPEED_PRESETS = [
    { id: '0.75x', label: '0.75x', ms: 2500 },
    { id: '1x', label: '1x', ms: 1500 },
    { id: '2x', label: '2x', ms: 800 },
  ];

  const BACKDROP_MODES = [
    { id: 'vivid', label: '底纹:鲜明', tip: '点击切换立绘底纹档位（当前：鲜明同源环境光融合底纹）' },
    { id: 'soft', label: '底纹:柔和', tip: '点击切换立绘底纹档位（当前：柔和半透立绘底纹）' },
    { id: 'off', label: '底纹:小头像', tip: '点击切换立绘底纹档位（当前：仅显示圆形小头像）' },
  ];

  function readStorage(key, fallback) {
    try {
      const val = hostWindow.localStorage?.getItem(key);
      return val != null ? val : fallback;
    } catch (_) {
      return fallback;
    }
  }

  function writeStorage(key, val) {
    try { hostWindow.localStorage?.setItem(key, val); } catch (_) {}
  }

  let replayBattleKey = '';
  let replayTimeline = null;
  let replayCursor = 0;
  let replayPlayState = 'paused'; // 'paused' | 'forward' | 'reverse'
  let replayGranularity = readStorage(REPLAY_GRANULARITY_KEY, 'stage') === 'round' ? 'round' : 'stage';
  let replaySpeedId = SPEED_PRESETS.some(s => s.id === readStorage(REPLAY_SPEED_KEY, '1x')) ? readStorage(REPLAY_SPEED_KEY, '1x') : '1x';
  let replayFollowChat = readStorage(REPLAY_FOLLOW_KEY, 'true') !== 'false';
  let replayBackdropMode = (() => {
    const v = readStorage(VITALS_BACKDROP_KEY, 'vivid');
    return v === 'off' || v === 'soft' ? v : 'vivid';
  })();
  let replayTimer = null;
  let replayMaximized = false;       // 窗口最大化（铺满当前浏览器/Tauri视口）
  let replayTrueFullscreen = false;  // 真正的全屏（接管并覆盖整个电脑屏幕，隐藏窗口标题栏与系统任务栏）
  let preFullscreenMaximized = false;
  let usedTauriFullscreen = false;
  let replayCustomBox = null; // { left, top, width, height }（均使用视口坐标，支持标题栏自由拖拽与八方向缩放）
  let replayFreePos = null;   // { left, top }（仅拖拽移动但未手动固定高度时）
  let measureOriginUnitId = '';
  let measureTargetUnitId = '';
  let replayMeasurePickMode = 'target';
let replayMeasureArmed = '';
  let lastAxisScrollLeft = 0;
  let replayCamera2D = null;
  let replayWheelActive2D = false;
  let activeOutsideWheelCleanup = null;
  let activeReplayRelayout2D = null;
  let replayUnitsCollapsed = readStorage(REPLAY_UNITS_COLLAPSED_KEY, 'false') === 'true';
  const savedUnitsHeight = readStorage(REPLAY_UNITS_HEIGHT_KEY, '');
  let replayUnitsFill = savedUnitsHeight === 'full';
  let replayUnitsCustomHeight = (() => {
    const n = Number(savedUnitsHeight);
    return Number.isFinite(n) && n >= 96 ? Math.round(n) : null;
  })();
  let replayUnitsFixedHostHeight = null;
  let stackedAxisHeight = (() => {
    const raw = readStorage(REPLAY_STACKED_AXIS_H_KEY, '');
    if (raw === '') return null;
    const n = Number(raw);
    return Number.isFinite(n) && n >= 0 && n <= 640 ? Math.round(n) : null;
  })();
  let stackedProseHeight = (() => {
    const n = Number(readStorage(REPLAY_STACKED_PROSE_H_KEY, ''));
    return Number.isFinite(n) && n >= 96 && n <= 560 ? Math.round(n) : null;
  })();
  let stackedLogHeight = (() => {
    const n = Number(readStorage(REPLAY_STACKED_LOG_H_KEY, ''));
    return Number.isFinite(n) && n >= 96 && n <= 560 ? Math.round(n) : null;
  })();
  let activeAxisResizeObserver = null;
  let activePanelResizeObserver = null;
  let activeRightColResizeObserver = null;
  let replayDismissedDuringOpenSession = false;
  let pendingAutoOpenReplayOnOpen = false;

  // 实况流式四阶段状态机与右侧「上同步正文 · 下战况记录」自适应双层分栏状态
  // liveGenPhase: 'idle'（静止/已完结） | 'waiting'（已发送等待下一条回复开始输出） | 'thinking'（下一条已开始输出·思考推演中） | 'streaming'（下一条正在流式输出）
  let liveGenPhase = 'idle';
  let isLiveStreaming = false;
  let liveFollowLocked = true;
  let replayProseOpen = false;
  let replayProseUserOverride = null;
  let replayProseScope = readStorage(REPLAY_PROSE_SCOPE_KEY, 'round') === 'frame' ? 'frame' : 'round';
  let replayLogOpen = true;
  let replayLogUserOverride = null;
  let replayLogScope = readStorage(REPLAY_LOG_SCOPE_KEY, 'all') === 'round' ? 'round' : 'all';
  let replayLogBarOverride = null;
  let replayRightAutoCompact = false;
  const savedAxisPct = Number(readStorage(REPLAY_SPLIT_PCT_KEY, '56'));
  let axisSplitPct = Number.isFinite(savedAxisPct) ? Math.max(0, Math.min(74, savedAxisPct)) : 56;
  let rightVerticalSplitPct = Math.max(45, Math.min(82, Number(readStorage(REPLAY_VSPLIT_PCT_KEY, '70')) || 70));
  let streamThrottleTimer = null;
  let streamWatchInterval = null;
  let lastStreamTokenAt = 0;
  let lastStreamObservedSig = '';
  let lastProseAutoScrollLock = true;
  let justFinishedMsgId = null;
  let liveStreamBuffer = '';
  let liveReasoningBuffer = '';
  const streamBaseline = {
    maxIdBefore: -1,
    assistantId: -1,
    currentChars: 0,
    nextReplyStarted: false,
    untouchedAssistantId: -1,
    untouchedAssistantText: '',
    untouchedReasoning: '',
  };
  const tavernRegexCache = new Map();
  const proseViews = new Map();
  let liveProseTemplates = null;
  stops.push(() => clearProseViews());
  const cotUserOpenByMsg = new Map();
  const cotScrollByMsg = new Map();
  const localCotOpenBySeg = new Map();
  let observedPickerPanel = null;
  let pickerPanelObserver = null;

  function replaySafeViewport(margin = 6) {
    const view = hostWindow.visualViewport;
    const left = (view?.offsetLeft || 0) + margin;
    const top = (view?.offsetTop || 0) + margin;
    const right = (view?.offsetLeft || 0) + (view?.width || hostWindow.innerWidth) - margin;
    const bottom = (view?.offsetTop || 0) + (view?.height || hostWindow.innerHeight) - margin;
    return {
      left,
      top,
      right: Math.max(left + 260, right),
      bottom: Math.max(top + 220, bottom),
      width: Math.max(260, right - left),
      height: Math.max(220, bottom - top),
    };
  }

  // 直接按真实渲染盒（getBoundingClientRect）校准 position:fixed 元素，兼容酒馆 body 存在 transform/filter/zoom 的情况
  function placeFixedViewportPanel(el, { left, top, width, height = null, maxHeight = null, edgeToEdge = false }) {
    const vp = replaySafeViewport(edgeToEdge ? 0 : 6);
    const w = edgeToEdge ? Math.ceil(vp.width) : Math.max(280, Math.min(width, vp.width));
    el.style.right = 'auto';
    el.style.bottom = 'auto';
    el.style.maxWidth = 'none';
    el.style.width = Math.round(w) + 'px';
    if (height !== null) {
      const h = edgeToEdge ? Math.ceil(vp.height) : Math.max(240, Math.min(height, vp.height));
      el.style.height = Math.round(h) + 'px';
      el.style.maxHeight = 'none';
    } else {
      el.style.height = '';
      const mh = Math.max(240, Math.min(maxHeight ?? vp.height, vp.height));
      el.style.maxHeight = Math.round(mh) + 'px';
    }

    let cssLeft = Math.round(left);
    let cssTop = Math.round(top);
    el.style.left = cssLeft + 'px';
    el.style.top = cssTop + 'px';

    for (let pass = 0; pass < 2; pass++) {
      const box = el.getBoundingClientRect();
      const comp = hostWindow.getComputedStyle(el);
      const scaleX = box.width / (parseFloat(comp.width) || box.width) || 1;
      const scaleY = box.height / (parseFloat(comp.height) || box.height) || 1;
      if (!edgeToEdge && box.height > vp.height + 0.5) {
        const capped = Math.max(200, vp.height / scaleY);
        if (height !== null) el.style.height = Math.round(capped) + 'px';
        else el.style.maxHeight = Math.round(capped) + 'px';
      } else if (edgeToEdge && (Math.abs(box.width - vp.width) > 0.5 || Math.abs(box.height - vp.height) > 0.5)) {
        el.style.width = Math.ceil(vp.width / scaleX) + 'px';
        el.style.height = Math.ceil(vp.height / scaleY) + 'px';
      }
      const nowBox = el.getBoundingClientRect();
      const targetLeft = edgeToEdge ? vp.left : Math.max(vp.left, Math.min(left, vp.right - nowBox.width));
      const targetTop = edgeToEdge ? vp.top : Math.max(vp.top, Math.min(top, vp.bottom - nowBox.height));
      if (Math.abs(nowBox.left - targetLeft) < 0.5 && Math.abs(nowBox.top - targetTop) < 0.5) break;
      cssLeft += (targetLeft - nowBox.left) / scaleX;
      cssTop += (targetTop - nowBox.top) / scaleY;
      el.style.left = Math.round(cssLeft) + 'px';
      el.style.top = Math.round(cssTop) + 'px';
    }
  }

  // 顶栏战况回放按钮（挂在刷新按钮左侧）
  const replayBarButton = make('button', 'icon replay-bar-toggle');
  replayBarButton.type = 'button';
  replayBarButton.innerHTML = REPLAY_ICONS.barPlay;
  replayBarButton.title = '打开战况回放';
  replayBarButton.setAttribute('aria-label', '打开战况回放');
  replayBarButton.setAttribute('aria-expanded', 'false');
  bar.insertBefore(replayBarButton, refreshButton);

  // 战况回放视窗 DOM
  const replayPanel = make('section', 'replay-panel');
  replayPanel.hidden = true;
  replayPanel.id = 'dlc-battle-replay';
  replayPanel.setAttribute('role', 'dialog');
  replayPanel.setAttribute('aria-label', '战斗战况回放视窗');
  replayPanel.tabIndex = -1;

  const replayHeader = make('div', 'replay-header');
  const replayTitleWrap = make('div', 'replay-title-wrap');
  const replayTitle = make('h2', 'replay-title', '战况回放');
  const replayStepCounter = make('span', 'replay-step-counter');
  replayTitleWrap.append(replayTitle, replayStepCounter);

  const replayLiveBtn = make('button', 'replay-head-btn replay-live-btn is-following');
  replayLiveBtn.type = 'button';
  replayLiveBtn.hidden = true;
  const replayLiveDot = make('span', 'replay-live-dot');
  const replayLiveLabel = make('span', '', '实况跟播');
  replayLiveBtn.append(replayLiveDot, replayLiveLabel);

  const replayPickerBtn = make('button', 'replay-head-btn replay-picker-btn');
  replayPickerBtn.type = 'button';
  replayPickerBtn.innerHTML = REPLAY_ICONS.swords + '<span>行动选择</span>';
  replayPickerBtn.title = '直接在当前回放/全屏视窗上方呼出「战斗行动选择器」，无需退出回放窗口即可排布并发送下一回合行动';
  replayPickerBtn.setAttribute('aria-label', '打开或收起战斗行动选择器');
  replayPickerBtn.setAttribute('aria-pressed', 'false');

  const replayBackdropBtn = make('button', 'replay-head-btn replay-backdrop-btn');
  replayBackdropBtn.type = 'button';

  const replayFollowBtn = make('button', 'replay-head-btn replay-follow-btn');
  replayFollowBtn.type = 'button';
  replayFollowBtn.innerHTML = REPLAY_ICONS.link + '<span>跟随正文</span>';
  replayFollowBtn.title = '开启后，回放切换阶段时同步滚动聊天正文到对应面板';

  const replayLogBtn = make('button', 'icon replay-log-toggle');
  replayLogBtn.type = 'button';
  replayLogBtn.innerHTML = REPLAY_ICONS.logList;
  replayLogBtn.title = '切换右侧多阶段战况记录栏（默认开启）';
  replayLogBtn.setAttribute('aria-label', '切换右侧多阶段战况记录栏');
  replayLogBtn.setAttribute('aria-pressed', 'true');

  const replayProseBtn = make('button', 'icon replay-prose-toggle');
  replayProseBtn.type = 'button';
  replayProseBtn.innerHTML = REPLAY_ICONS.proseSplit;
  replayProseBtn.title = '展开当帧同步正文（与战况记录上下分栏展示；回放默认折叠，实时播放默认开启）';
  replayProseBtn.setAttribute('aria-label', '切换右侧当帧同步正文分栏');
  replayProseBtn.setAttribute('aria-pressed', 'false');

  const replayMaximizeBtn = make('button', 'icon replay-maximize-btn');
  replayMaximizeBtn.type = 'button';
  replayMaximizeBtn.innerHTML = REPLAY_ICONS.maximizeEnter;
  replayMaximizeBtn.title = '窗口最大化（铺满当前酒馆视口）';
  replayMaximizeBtn.setAttribute('aria-label', '窗口最大化');
  replayMaximizeBtn.setAttribute('aria-pressed', 'false');

  const replayFullscreenBtn = make('button', 'icon replay-fullscreen-btn');
  replayFullscreenBtn.type = 'button';
  replayFullscreenBtn.innerHTML = REPLAY_ICONS.fullscreenEnter;
  replayFullscreenBtn.title = '全屏（覆盖整个电脑屏幕）';
  replayFullscreenBtn.setAttribute('aria-label', '全屏（覆盖整个电脑屏幕）');
  replayFullscreenBtn.setAttribute('aria-pressed', 'false');

  const replayCloseBtn = make('button', 'icon replay-close');
  replayCloseBtn.type = 'button';
  replayCloseBtn.innerHTML = HeaderIcons.close;
  replayCloseBtn.title = '关闭战况回放';
  replayCloseBtn.setAttribute('aria-label', '关闭战况回放');

  replayHeader.append(replayTitleWrap, replayLiveBtn, replayPickerBtn, replayBackdropBtn, replayFollowBtn, replayLogBtn, replayProseBtn, replayMaximizeBtn, replayFullscreenBtn, replayCloseBtn);

  // 控制器区域
  const replayControls = make('div', 'replay-controls');
  const transportRow = make('div', 'replay-transport-row');
  const transportBtns = make('div', 'replay-transport-btns');

  const mkCtrlBtn = (cls, svg, title) => {
    const b = make('button', 'replay-ctrl-btn ' + cls);
    b.type = 'button';
    b.innerHTML = svg;
    b.title = title;
    b.setAttribute('aria-label', title);
    return b;
  };

  const btnPrevRound = mkCtrlBtn('btn-prev-round', REPLAY_ICONS.prevRound, '后退一个回合（停在上一回合末）');
  const btnPrevStage = mkCtrlBtn('btn-prev-stage', REPLAY_ICONS.prevStage, '后退一个阶段（←）');
  const btnAutoReverse = mkCtrlBtn('btn-auto-reverse', REPLAY_ICONS.reversePlay + '<span>倒放</span>', '自动倒放 / 暂停');
  const btnAutoPlay = mkCtrlBtn('btn-auto-play', REPLAY_ICONS.forwardPlay + '<span>播放</span>', '自动播放 / 暂停（Space）');
  const btnNextStage = mkCtrlBtn('btn-next-stage', REPLAY_ICONS.nextStage, '前进一个阶段（→）');
  const btnNextRound = mkCtrlBtn('btn-next-round', REPLAY_ICONS.nextRound, '前进一个回合（停在下一回合末）');
  transportBtns.append(btnPrevRound, btnPrevStage, btnAutoReverse, btnAutoPlay, btnNextStage, btnNextRound);

  const modeGroup = make('div', 'replay-mode-group');
  const granSeg = make('div', 'replay-seg replay-granularity-seg');
  granSeg.setAttribute('role', 'group');
  granSeg.setAttribute('aria-label', '自动播放步进粒度');
  const btnGranStage = make('button', 'replay-seg-btn', '按阶段');
  btnGranStage.type = 'button';
  btnGranStage.dataset.gran = 'stage';
  btnGranStage.title = '自动播放/倒放时按合并后的阶段逐步推进';
  const btnGranRound = make('button', 'replay-seg-btn', '按回合');
  btnGranRound.type = 'button';
  btnGranRound.dataset.gran = 'round';
  btnGranRound.title = '自动播放/倒放时每回合停一次（停在回合末）';
  granSeg.append(btnGranStage, btnGranRound);

  const speedSeg = make('div', 'replay-seg replay-speed-seg');
  speedSeg.setAttribute('role', 'group');
  speedSeg.setAttribute('aria-label', '播放速度');
  const speedBtns = SPEED_PRESETS.map(sp => {
    const b = make('button', 'replay-seg-btn', sp.label);
    b.type = 'button';
    b.dataset.speed = sp.id;
    b.title = `播放倍速 ${sp.label}`;
    speedSeg.append(b);
    return b;
  });

  modeGroup.append(granSeg, speedSeg);
  transportRow.append(transportBtns, modeGroup);

  const scrubberRow = make('div', 'replay-scrubber-row');
  const stageBar = make('div', 'replay-stage-bar');
  const stageCurr = make('div', 'replay-stage-curr');
  const stageMergedHint = make('span', 'replay-merged-hint');
  stageBar.append(stageCurr, stageMergedHint);
  const replayRange = make('input', 'replay-range');
  replayRange.type = 'range';
  replayRange.min = '0';
  replayRange.max = '0';
  replayRange.value = '0';
  replayRange.setAttribute('aria-label', '战况回放进度滑轨');
  scrubberRow.append(stageBar, replayRange);

  replayControls.append(transportRow, scrubberRow);

  const replayBody = make('div', 'replay-body');
  const replayStageSplit = make('div', 'replay-stage-split is-right-open is-log-open');
  replayStageSplit.style.setProperty('--axis-split-pct', axisSplitPct + '%');

  const replayAxisMount = make('div', 'replay-axis-mount');
  const replaySplitDivider = make('div', 'replay-split-divider');
  replaySplitDivider.title = '左右拖动调节站位轴与右侧信息栏的宽度比例（双击恢复默认比例）';

  const replayRightColumn = make('div', 'replay-right-column');
  replayRightColumn.style.setProperty('--right-vsplit-pct', rightVerticalSplitPct + '%');
  const replayRightInner = make('div', 'replay-right-inner');

  const replayProsePane = make('aside', 'replay-prose-pane');
  replayProsePane.hidden = true;
  replayProsePane.setAttribute('aria-label', '当帧同步正文');
  const replayProseInner = make('div', 'replay-prose-inner');
  const replayProseHead = make('div', 'replay-prose-head');
  const replayProseHeadLeft = make('div', 'replay-prose-head-left');
  const replayProseHeadTitle = make('span', 'replay-prose-head-title');
  replayProseHeadTitle.innerHTML = REPLAY_ICONS.book + '<span>当帧同步正文</span>';
  const replayProseStateTag = make('span', 'replay-prose-state-tag', '');
  replayProseHeadLeft.append(replayProseHeadTitle, replayProseStateTag);

  const replayProseHeadRight = make('div', 'replay-prose-head-right');
  const btnProseCotToggle = make('button', 'replay-cot-toggle-btn');
  btnProseCotToggle.type = 'button';
  btnProseCotToggle.hidden = true;
  btnProseCotToggle.innerHTML = REPLAY_ICONS.quill + '<span class="replay-cot-toggle-label">思维链</span>';
  btnProseCotToggle.title = '展开或折叠当前思维链（命定之诗）';
  btnProseCotToggle.setAttribute('aria-label', '展开或折叠当前思维链');
  btnProseCotToggle.setAttribute('aria-pressed', 'false');

  const replayProseScopeSeg = make('div', 'replay-seg replay-prose-scope-seg');
  replayProseScopeSeg.setAttribute('role', 'group');
  replayProseScopeSeg.setAttribute('aria-label', '正文显示范围');
  const btnScopeRound = make('button', 'replay-seg-btn', '本轮连贯');
  btnScopeRound.type = 'button';
  btnScopeRound.dataset.scope = 'round';
  btnScopeRound.title = '展示当前回合完整叙事，高亮并自动居中当帧段落（点击任意段落可跳至对应阶段）';
  const btnScopeFrame = make('button', 'replay-seg-btn', '仅当帧');
  btnScopeFrame.type = 'button';
  btnScopeFrame.dataset.scope = 'frame';
  btnScopeFrame.title = '仅展示与当前阶段直接关联的正文描写';
  replayProseScopeSeg.append(btnScopeRound, btnScopeFrame);

  replayProseHeadRight.append(btnProseCotToggle, replayProseScopeSeg);
  replayProseHead.append(replayProseHeadLeft, replayProseHeadRight);
  const replayProseBody = make('div', 'replay-prose-body');
  replayProseBody.addEventListener('scroll', () => {
    const distFromBottom = replayProseBody.scrollHeight - replayProseBody.scrollTop - replayProseBody.clientHeight;
    lastProseAutoScrollLock = distFromBottom <= 56;
  }, { passive: true });

  replayProseInner.append(replayProseHead, replayProseBody);
  replayProsePane.append(replayProseInner);

  const replayVsplitDivider = make('div', 'replay-vsplit-divider');
  replayVsplitDivider.hidden = true;
  replayVsplitDivider.title = '上下拖动调节当帧同步正文与战况记录的高度比例（双击恢复 7:3 默认比例）';

  // 多阶段持续战况记录栏（替代原全宽一句话横条：回放默认占满右栏 100%，开启同步正文时默认下置 30% 并支持 1 行收拢）
  const replayLogPane = make('aside', 'replay-log-pane');
  replayLogPane.setAttribute('aria-label', '多阶段战况记录');
  const replayLogInner = make('div', 'replay-log-inner');
  const replayLogHead = make('div', 'replay-log-head');
  const replayLogHeadLeft = make('div', 'replay-log-head-left');
  const replayLogHeadTitle = make('span', 'replay-log-head-title');
  replayLogHeadTitle.innerHTML = REPLAY_ICONS.logList + '<span>战况记录</span>';
  const replayLogCountTag = make('span', 'replay-log-count-tag', '');
  replayLogHeadLeft.append(replayLogHeadTitle, replayLogCountTag);

  const replayLogHeadRight = make('div', 'replay-log-head-right');
  const replayLogScopeSeg = make('div', 'replay-seg replay-log-scope-seg');
  replayLogScopeSeg.setAttribute('role', 'group');
  replayLogScopeSeg.setAttribute('aria-label', '战况记录范围');
  const btnLogScopeAll = make('button', 'replay-seg-btn', '全战');
  btnLogScopeAll.type = 'button';
  btnLogScopeAll.dataset.logScope = 'all';
  btnLogScopeAll.title = '持续记录整场战斗全部回合与阶段（点击任意条目可直达该阶段）';
  const btnLogScopeRound = make('button', 'replay-seg-btn', '本轮');
  btnLogScopeRound.type = 'button';
  btnLogScopeRound.dataset.logScope = 'round';
  btnLogScopeRound.title = '仅筛选展示当前回合的阶段记录';
  replayLogScopeSeg.append(btnLogScopeAll, btnLogScopeRound);

  const btnLogBarToggle = make('button', 'replay-log-bar-btn');
  btnLogBarToggle.type = 'button';
  btnLogBarToggle.hidden = true;
  btnLogBarToggle.innerHTML = REPLAY_ICONS.chevronDown + '<span>收拢1行</span>';
  btnLogBarToggle.title = '将战况记录收拢为底部 1 行当步摘要条，为上方同步正文让出更多空间';
  btnLogBarToggle.setAttribute('aria-label', '收拢战况记录为单行底栏');

  replayLogHeadRight.append(replayLogScopeSeg, btnLogBarToggle);
  replayLogHead.append(replayLogHeadLeft, replayLogHeadRight);

  const replayLogList = make('div', 'replay-log-list');
  const replayLogCompactBar = make('button', 'replay-log-compact-bar');
  replayLogCompactBar.type = 'button';
  replayLogCompactBar.hidden = true;
  replayLogCompactBar.title = '点击展开完整多阶段战况记录列表';
  const replayLogCompactDot = make('span', 'replay-log-compact-dot');
  const replayLogCompactStep = make('span', 'replay-log-compact-step');
  const replayLogCompactIcon = make('span', 'replay-log-compact-icon');
  const replayLogCompactText = make('span', 'replay-log-compact-text');
  const replayLogCompactExpand = make('span', 'replay-log-compact-expand');
  replayLogCompactExpand.innerHTML = '<span>展开记录</span>';
  replayLogCompactBar.append(replayLogCompactDot, replayLogCompactStep, replayLogCompactIcon, replayLogCompactText, replayLogCompactExpand);

  replayLogInner.append(replayLogHead, replayLogList, replayLogCompactBar);
  replayLogPane.append(replayLogInner);

  replayRightInner.append(replayProsePane, replayVsplitDivider, replayLogPane);
  replayRightColumn.append(replayRightInner);
  replayStageSplit.append(replayAxisMount, replaySplitDivider, replayRightColumn);

  const replayUnitsDrawer = make('section', 'replay-units-drawer');
  replayUnitsDrawer.setAttribute('aria-label', '参战单位状态区');
  const replayUnitsResizeGrip = make('div', 'replay-units-resize-grip');
  replayUnitsResizeGrip.title = '上下拖动调节下方参战单位状态区高度（双击恢复自动高度）';
  const replayUnitsBar = make('div', 'replay-units-bar');
  const replayUnitsSummary = make('div', 'replay-units-summary');
  const replayUnitsBarTitle = make('span', 'replay-units-bar-title', '参战单位状态');
  replayUnitsSummary.append(replayUnitsBarTitle);
  const replayUnitsBarActions = make('div', 'replay-units-bar-actions');
  const btnUnitsResetH = make('button', 'replay-units-reset-h', '自动高度');
  btnUnitsResetH.type = 'button';
  btnUnitsResetH.hidden = true;
  btnUnitsResetH.title = '恢复参战单位状态区自动高度';
  const btnUnitsDrawerToggle = make('button', 'replay-units-toggle-btn');
  btnUnitsDrawerToggle.type = 'button';
  replayUnitsBarActions.append(btnUnitsResetH, btnUnitsDrawerToggle);
  replayUnitsBar.append(replayUnitsSummary, replayUnitsBarActions);
  const replayUnitsMount = make('div', 'replay-units-mount');
  replayUnitsDrawer.append(replayUnitsResizeGrip, replayUnitsBar, replayUnitsMount);
  // 战场和单位卡共享原有的完整可视高度。状态栏位于下一个滚动位置。
  const replayWorkspace = make('div', 'replay-workspace');
  replayWorkspace.append(replayStageSplit, replayUnitsDrawer);
  replayBody.append(replayWorkspace);

  function getUnitsHeightBounds() {
    // 把实际换行后的标题、拖动线、间距算入高度。不为上半区预扣固定空间。
    const h = replayBody.clientHeight;
    if (!h) return { minH: 96, maxH: 520 };
    const bodyCss = hostWindow.getComputedStyle(replayBody);
    const padding = parseFloat(bodyCss.paddingTop) + parseFloat(bodyCss.paddingBottom);
    const gap = parseFloat(hostWindow.getComputedStyle(replayWorkspace).rowGap) || 0;
    const chrome = replayUnitsDrawer.offsetHeight - replayUnitsMount.offsetHeight;
    const maxH = Math.max(1, Math.floor(h - padding - gap - chrome));
    return { minH: Math.min(96, maxH), maxH };
  }
  function syncStackedHeights() {
    const hasAxisH = stackedAxisHeight !== null;
    const axisCollapsed = hasAxisH && stackedAxisHeight <= 0;
    replayAxisMount.classList.toggle('has-stacked-height', hasAxisH);
    replayAxisMount.classList.toggle('is-stacked-collapsed', axisCollapsed);
    replaySplitDivider.classList.toggle('is-axis-collapsed', axisCollapsed);
    if (hasAxisH) replayAxisMount.style.setProperty('--stacked-axis-h', `${stackedAxisHeight}px`);
    else replayAxisMount.style.removeProperty('--stacked-axis-h');
    if (stackedProseHeight !== null) replayStageSplit.style.setProperty('--stacked-prose-h', `${stackedProseHeight}px`);
    else replayStageSplit.style.removeProperty('--stacked-prose-h');
    if (stackedLogHeight !== null) replayStageSplit.style.setProperty('--stacked-log-h', `${stackedLogHeight}px`);
    else replayStageSplit.style.removeProperty('--stacked-log-h');
  }
  function syncUnitsDrawerUi() {
    replayUnitsDrawer.classList.toggle('is-collapsed', replayUnitsCollapsed);
    replayUnitsMount.hidden = replayUnitsCollapsed;
    const fill = replayUnitsFill && !replayUnitsCollapsed && !replayUnitsDrawer.hidden;
    replayWorkspace.classList.toggle('is-stage-collapsed', fill);
    replayUnitsResizeGrip.title = fill ? '下拉或点击恢复上方战场与记录' : '上下拖动调整单位区，拖至顶部收起上方区域，双击恢复自动高度';
    replayPanel.classList.toggle('is-fixed-height', Boolean(replayCustomBox) || (!isEdgeToEdgeMode() && (replayUnitsFixedHostHeight !== null || fill)));
    const hasCustomH = !replayUnitsCollapsed && (fill || replayUnitsCustomHeight !== null);
    replayUnitsMount.classList.toggle('has-custom-height', hasCustomH);
    btnUnitsResetH.hidden = !hasCustomH;
    if (btnUnitsDrawerToggle.getAttribute('aria-expanded') !== String(!replayUnitsCollapsed)) {
      btnUnitsDrawerToggle.setAttribute('aria-expanded', String(!replayUnitsCollapsed));
      btnUnitsDrawerToggle.innerHTML = REPLAY_ICONS.chevronDown + `<span>${replayUnitsCollapsed ? '展开单位状态' : '收起单位状态'}</span>`;
    }
    if (hasCustomH) {
      const { minH, maxH } = getUnitsHeightBounds();
      // 缩小窗口后，普通高度不应误变成无法单击恢复的全高模式。
      const clampedH = fill ? maxH : Math.min(Math.max(minH, replayUnitsCustomHeight), Math.max(1, maxH - 25));
      replayUnitsMount.style.setProperty('--replay-units-max-h', `${clampedH}px`);
    } else {
      replayUnitsMount.style.removeProperty('--replay-units-max-h');
    }
    const tip = replayUnitsCollapsed
      ? '向上展开参战单位立绘状态卡'
      : '向下收起参战单位状态卡为单行底栏，为上方战场地图与战况记录腾出空间';
    btnUnitsDrawerToggle.title = tip;
    replayUnitsBar.title = tip;
  }
  function setUnitsDrawerCollapsed(nextCollapsed) {
    replayUnitsCollapsed = Boolean(nextCollapsed);
    writeStorage(REPLAY_UNITS_COLLAPSED_KEY, String(replayUnitsCollapsed));
    syncUnitsDrawerUi();
    positionReplay();
  }
  syncStackedHeights();
  syncUnitsDrawerUi();

  btnUnitsDrawerToggle.addEventListener('click', e => {
    e.stopPropagation();
    setUnitsDrawerCollapsed(!replayUnitsCollapsed);
  });
  function resetUnitsHeight() {
    replayUnitsFill = false;
    replayUnitsCustomHeight = null;
    replayUnitsFixedHostHeight = null;
    try { hostWindow.localStorage?.removeItem(REPLAY_UNITS_HEIGHT_KEY); } catch (_) {}
    syncUnitsDrawerUi();
    positionReplay();
  }
  btnUnitsResetH.addEventListener('click', e => {
    e.stopPropagation();
    resetUnitsHeight();
  });
  replayUnitsBar.addEventListener('click', e => {
    if (e.target.closest('button')) return;
    setUnitsDrawerCollapsed(!replayUnitsCollapsed);
  });
  replayUnitsResizeGrip.addEventListener('dblclick', e => {
    e.preventDefault();
    e.stopPropagation();
    resetUnitsHeight();
  });
  replayUnitsResizeGrip.addEventListener('pointerdown', event => {
    if ((event.pointerType === 'mouse' && event.button !== 0) || event.isPrimary === false || replayUnitsCollapsed) return;
    event.preventDefault();
    event.stopPropagation();
    activeReplayInteractionCleanup?.();
    const pid = event.pointerId;
    const startY = event.clientY;
    const wasFull = replayUnitsFill;
    let moved = false;
    const scaleY = replayBody.offsetHeight ? replayBody.getBoundingClientRect().height / replayBody.offsetHeight || 1 : 1;
    // 浮窗锁高会重排内容并截短滚动距离。只用锁高前的可见高度计算分隔线位置。
    const visibleStageH = replayStageSplit.getBoundingClientRect().height / scaleY - replayBody.scrollTop;
    replayUnitsDrawer.classList.add('is-resizing-units');
    const onMove = e => {
      if (e.pointerId !== pid) return;
      if (e.cancelable) e.preventDefault();
      const dy = (startY - e.clientY) / scaleY;
      if (!moved && Math.abs(dy) < 3) return;
      if (!moved && !isEdgeToEdgeMode() && !replayCustomBox && replayUnitsFixedHostHeight === null && replayPanel.offsetHeight) {
        replayUnitsFixedHostHeight = replayPanel.offsetHeight;
        replayPanel.style.height = `${replayUnitsFixedHostHeight}px`;
        replayPanel.classList.add('is-fixed-height');
      }
      moved = true;
      replayBody.scrollTop = 0;
      btnUnitsResetH.hidden = false;
      const { minH, maxH } = getUnitsHeightBounds();
      const nextH = maxH - Math.round(visibleStageH - dy);
      replayUnitsFill = nextH >= maxH - 24;
      replayUnitsCustomHeight = replayUnitsFill ? null : Math.max(minH, Math.min(maxH, nextH));
      syncUnitsDrawerUi();
      activeReplayRelayout2D?.();
    };
    const onEnd = e => {
      if (e && e.pointerId !== pid) return;
      replayUnitsDrawer.classList.remove('is-resizing-units');
      if (wasFull && !moved && e?.type === 'pointerup') {
        resetUnitsHeight();
      } else if (replayUnitsFill) {
        writeStorage(REPLAY_UNITS_HEIGHT_KEY, 'full');
      } else if (replayUnitsCustomHeight !== null) {
        writeStorage(REPLAY_UNITS_HEIGHT_KEY, String(replayUnitsCustomHeight));
      }
      hostWindow.removeEventListener('pointermove', onMove, true);
      hostWindow.removeEventListener('pointerup', onEnd, true);
      hostWindow.removeEventListener('pointercancel', onEnd, true);
      try { if (replayUnitsResizeGrip.hasPointerCapture?.(pid)) replayUnitsResizeGrip.releasePointerCapture(pid); } catch (_) {}
      if (activeReplayInteractionCleanup === onEnd) activeReplayInteractionCleanup = null;
    };
    activeReplayInteractionCleanup = onEnd;
    hostWindow.addEventListener('pointermove', onMove, true);
    hostWindow.addEventListener('pointerup', onEnd, true);
    hostWindow.addEventListener('pointercancel', onEnd, true);
    try { replayUnitsResizeGrip.setPointerCapture?.(pid); } catch (_) {}
  });

  // 楼层状态栏独立于逐帧推演的参战单位卡。折叠时不运行正则，也不保留页面实例。
  const statusDrawer = make('section', 'replay-status-drawer');
  const statusToggle = make('button', 'replay-status-toggle');
  statusToggle.type = 'button';
  statusToggle.setAttribute('aria-expanded', 'false');
  const statusTitle = make('span', 'replay-units-bar-title', '状态栏');
  const statusFloor = make('span', 'replay-status-floor');
  const statusArrow = make('span', 'replay-status-action');
  statusArrow.innerHTML = '<span>展开</span>' + REPLAY_ICONS.chevronDown;
  statusToggle.append(statusTitle, statusFloor, statusArrow);
  const statusMount = make('div', 'replay-status-mount');
  statusMount.id = 'replay-status-mount';
  statusToggle.setAttribute('aria-controls', statusMount.id);
  statusMount.hidden = true;
  statusDrawer.append(statusToggle, statusMount);
  replayWorkspace.append(statusDrawer);
  replayPanel.append(replayHeader, replayControls, replayBody);
  shadow.append(replayPanel);
  UnitAvatars.attach(replayPanel, [window, hostWindow]);

  let statusMessageId = null;
  let cancelStatusLoad = null;
  function clearStatusMount() {
    cancelStatusLoad?.();
    cancelStatusLoad = null;
    statusMount.replaceChildren();
    statusMessageId = null;
    statusFloor.textContent = '';
  }
  let statusAtBottom = false;
  replayBody.addEventListener('scroll', () => {
    statusAtBottom = !statusMount.hidden && replayBody.scrollHeight - replayBody.scrollTop - replayBody.clientHeight <= 2;
  }, { passive: true });
  function fitReplayStatus() {
    if (statusMount.hidden || !replayBody.clientHeight) return;
    const height = Math.max(160, replayBody.clientHeight - statusToggle.offsetHeight - 12);
    if (statusMount.style.height !== height + 'px') {
      statusMount.style.height = height + 'px';
      if (statusAtBottom) replayBody.scrollTop = replayBody.scrollHeight;
    }
  }
  function setReplayStatusOpen(expand) {
    if (expand === !statusMount.hidden) return;
    statusToggle.setAttribute('aria-expanded', String(expand));
    statusArrow.firstChild.textContent = expand ? '收起' : '展开';
    statusMount.hidden = !expand;
    statusAtBottom = expand;
    replayPanel.classList.toggle('is-status-open', expand);
    if (expand) syncReplayStatus();
    else clearStatusMount();
    if (!replayPanel.hidden) {
      fitReplayStatus();
      replayBody.scrollTop = expand ? replayBody.scrollHeight : 0;
    }
  }
  statusToggle.addEventListener('click', () => setReplayStatusOpen(statusMount.hidden));
  stops.push(clearStatusMount);

  // 宽屏：左右分栏拖拽（站位与坐标轴 vs 右侧信息栏）；窄屏/移动端（is-stacked）：上下拖拽调节实时态势高度
  function syncAxisSplit() {
    const stacked = replayStageSplit.classList.contains('is-stacked');
    replayStageSplit.style.setProperty('--axis-split-pct', axisSplitPct + '%');
    replayStageSplit.classList.toggle('is-wide-axis-collapsed', axisSplitPct === 0);
    replaySplitDivider.title = stacked ? '上下拖动调节实时态势高度，双击恢复自动高度'
      : axisSplitPct === 0 ? '右拉或点击恢复战场'
      : '左右拖动调整战场宽度，拖至左侧收起战场，双击恢复默认比例';
  }
  syncAxisSplit();
  replaySplitDivider.addEventListener('dblclick', e => {
    e.preventDefault();
    e.stopPropagation();
    if (replayStageSplit.classList.contains('is-stacked')) {
      stackedAxisHeight = null;
      try { hostWindow.localStorage?.removeItem(REPLAY_STACKED_AXIS_H_KEY); } catch (_) {}
      syncStackedHeights();
      activeReplayRelayout2D?.();
      return;
    }
    axisSplitPct = 56;
    writeStorage(REPLAY_SPLIT_PCT_KEY, String(axisSplitPct));
    syncAxisSplit();
    activeReplayRelayout2D?.();
  });
  replaySplitDivider.addEventListener('pointerdown', event => {
    if ((event.pointerType === 'mouse' && event.button !== 0) || event.isPrimary === false || !(replayProseOpen || replayLogOpen)) return;
    event.preventDefault();
    event.stopPropagation();
    activeReplayInteractionCleanup?.();
    const pid = event.pointerId;
    const isStacked = replayStageSplit.classList.contains('is-stacked');
    const startX = event.clientX;
    const startY = event.clientY;
    const stageRect = replayStageSplit.getBoundingClientRect();
    const axisRect = replayAxisMount.getBoundingClientRect();
    const startScrollTop = isStacked ? (replayStageSplit.scrollTop || 0) : 0;
    const initAxisScrollTop = isStacked ? (replayAxisMount.scrollTop || 0) : 0;
    const visibleAxisH = Math.max(0, Math.round(axisRect.bottom - stageRect.top));
    const startAxisH = (isStacked && startScrollTop > 4)
      ? visibleAxisH
      : Math.max(0, Math.round(axisRect.height || 0));
    const wasCollapsed = isStacked ? stackedAxisHeight === 0 : axisSplitPct === 0;
    let transferredScroll = false;
    let moved = false;
    replayStageSplit.classList.add('is-splitting');
    const onMove = e => {
      if (e.pointerId !== pid) return;
      if (e.cancelable) e.preventDefault();
      if (isStacked) {
        const dy = e.clientY - startY;
        if (Math.abs(dy) >= 4) moved = true;
        const maxH = Math.max(320, Math.min(640, Math.round((replayBody.clientHeight || 640) * 0.82)));
        const rawH = Math.round(startAxisH + dy);
        // 向上可一直拖到 0px 自动收起实时态势（为正文/战况记录腾出整屏空间），向下拉即可重新展开
        stackedAxisHeight = rawH <= 24 ? 0 : Math.max(24, Math.min(maxH, rawH));
        if (startScrollTop > 4 && !transferredScroll) {
          transferredScroll = true;
          replayStageSplit.scrollTop = 0;
        }
        syncStackedHeights();
        if (transferredScroll && stackedAxisHeight > 0) {
          replayAxisMount.scrollTop = Math.max(0, initAxisScrollTop + startScrollTop);
        }
        if (stackedAxisHeight >= 150) activeReplayRelayout2D?.();
        return;
      }
      const dx = e.clientX - startX;
      if (!stageRect.width || (!moved && Math.abs(dx) < 3)) return;
      moved = true;
      const width = axisRect.width + dx;
      const snap = 24 * stageRect.width / (replayStageSplit.offsetWidth || stageRect.width);
      axisSplitPct = width <= snap ? 0 : Math.min(74, Math.round(10000 * width / stageRect.width) / 100);
      syncAxisSplit();
    };
    const onEnd = e => {
      if (e && e.pointerId !== pid) return;
      replayStageSplit.classList.remove('is-splitting');
      if (isStacked) {
        if (wasCollapsed && !moved) {
          stackedAxisHeight = null;
          try { hostWindow.localStorage?.removeItem(REPLAY_STACKED_AXIS_H_KEY); } catch (_) {}
          syncStackedHeights();
          activeReplayRelayout2D?.();
        } else if (stackedAxisHeight !== null) {
          writeStorage(REPLAY_STACKED_AXIS_H_KEY, String(stackedAxisHeight));
        }
      } else {
        if (wasCollapsed && !moved && e?.type === 'pointerup') {
          axisSplitPct = 56;
          syncAxisSplit();
        }
        writeStorage(REPLAY_SPLIT_PCT_KEY, String(axisSplitPct));
        activeReplayRelayout2D?.();
      }
      hostWindow.removeEventListener('pointermove', onMove, true);
      hostWindow.removeEventListener('pointerup', onEnd, true);
      hostWindow.removeEventListener('pointercancel', onEnd, true);
      try { if (replaySplitDivider.hasPointerCapture?.(pid)) replaySplitDivider.releasePointerCapture(pid); } catch (_) {}
      if (activeReplayInteractionCleanup === onEnd) activeReplayInteractionCleanup = null;
    };
    activeReplayInteractionCleanup = onEnd;
    hostWindow.addEventListener('pointermove', onMove, true);
    hostWindow.addEventListener('pointerup', onEnd, true);
    hostWindow.addEventListener('pointercancel', onEnd, true);
    try { replaySplitDivider.setPointerCapture?.(pid); } catch (_) {}
  });

  // 右栏内部上下分栏拖拽调节（宽屏调比例 --right-vsplit-pct；移动端堆叠同步上下调节「当帧同步正文」与「战况记录」高度）
  replayVsplitDivider.addEventListener('dblclick', e => {
    e.preventDefault();
    e.stopPropagation();
    if (replayStageSplit.classList.contains('is-stacked')) {
      stackedProseHeight = null;
      stackedLogHeight = null;
      try {
        hostWindow.localStorage?.removeItem(REPLAY_STACKED_PROSE_H_KEY);
        hostWindow.localStorage?.removeItem(REPLAY_STACKED_LOG_H_KEY);
      } catch (_) {}
      syncStackedHeights();
      return;
    }
    rightVerticalSplitPct = 70;
    writeStorage(REPLAY_VSPLIT_PCT_KEY, String(rightVerticalSplitPct));
    replayRightColumn.style.setProperty('--right-vsplit-pct', rightVerticalSplitPct + '%');
  });
  replayVsplitDivider.addEventListener('pointerdown', event => {
    if ((event.pointerType === 'mouse' && event.button !== 0) || event.isPrimary === false || !(replayProseOpen && replayLogOpen)) return;
    event.preventDefault();
    event.stopPropagation();
    activeReplayInteractionCleanup?.();
    const pid = event.pointerId;
    const isStacked = replayStageSplit.classList.contains('is-stacked');
    const startY = event.clientY;
    const startProseH = Math.max(96, Math.round(replayProseInner.getBoundingClientRect().height || 224));
    const startLogH = Math.max(96, Math.round(replayLogInner.getBoundingClientRect().height || 196));
    replayRightColumn.classList.add('is-vsplitting');
    const onMove = e => {
      if (e.pointerId !== pid) return;
      if (e.cancelable) e.preventDefault();
      if (isStacked) {
        const dy = e.clientY - startY;
        const maxPaneH = Math.max(560, Math.round((replayBody.clientHeight || 640) * 0.85));
        const nextProse = Math.max(96, Math.min(maxPaneH, Math.round(startProseH + dy)));
        const appliedDy = nextProse - startProseH;
        const nextLog = Math.max(96, Math.min(maxPaneH, Math.round(startLogH - appliedDy)));
        stackedProseHeight = nextProse;
        stackedLogHeight = nextLog;
        syncStackedHeights();
        return;
      }
      const box = replayRightInner.getBoundingClientRect();
      if (box.height < 220) return;
      const pct = Math.round(Math.max(45, Math.min(82, (e.clientY - box.top) / box.height * 100)));
      rightVerticalSplitPct = pct;
      replayRightColumn.style.setProperty('--right-vsplit-pct', pct + '%');
    };
    const onEnd = e => {
      if (e && e.pointerId !== pid) return;
      replayRightColumn.classList.remove('is-vsplitting');
      if (isStacked) {
        if (stackedProseHeight !== null) writeStorage(REPLAY_STACKED_PROSE_H_KEY, String(stackedProseHeight));
        if (stackedLogHeight !== null) writeStorage(REPLAY_STACKED_LOG_H_KEY, String(stackedLogHeight));
      } else {
        writeStorage(REPLAY_VSPLIT_PCT_KEY, String(rightVerticalSplitPct));
      }
      hostWindow.removeEventListener('pointermove', onMove, true);
      hostWindow.removeEventListener('pointerup', onEnd, true);
      hostWindow.removeEventListener('pointercancel', onEnd, true);
      try { if (replayVsplitDivider.hasPointerCapture?.(pid)) replayVsplitDivider.releasePointerCapture(pid); } catch (_) {}
      if (activeReplayInteractionCleanup === onEnd) activeReplayInteractionCleanup = null;
    };
    activeReplayInteractionCleanup = onEnd;
    hostWindow.addEventListener('pointermove', onMove, true);
    hostWindow.addEventListener('pointerup', onEnd, true);
    hostWindow.addEventListener('pointercancel', onEnd, true);
    try { replayVsplitDivider.setPointerCapture?.(pid); } catch (_) {}
  });

  function setStackedMode(nextStacked) {
    const nowStacked = Boolean(nextStacked);
    const wasStacked = replayStageSplit.classList.contains('is-stacked');
    replayStageSplit.classList.toggle('is-stacked', nowStacked);
    if (wasStacked !== nowStacked) syncAxisSplit();
    if (nowStacked && replayRightAutoCompact) {
      replayRightAutoCompact = false;
      syncRightSplitUi();
    } else if (wasStacked !== nowStacked) {
      syncRightSplitUi();
    }
  }

  if (typeof hostWindow.ResizeObserver === 'function') {
    activePanelResizeObserver = new hostWindow.ResizeObserver(entries => {
      const w = entries[0]?.contentRect.width || replayPanel.getBoundingClientRect().width || 0;
      if (w > 0) setStackedMode(w < 720);
      syncUnitsDrawerUi();
      fitReplayStatus();
      activeReplayRelayout2D?.();
    });
    activePanelResizeObserver.observe(replayPanel);

    activeRightColResizeObserver = new hostWindow.ResizeObserver(entries => {
      const h = entries[0]?.contentRect.height || replayRightColumn.getBoundingClientRect().height || 0;
      if (h > 0) {
        const nextCompact = !replayStageSplit.classList.contains('is-stacked') && h < 330;
        if (nextCompact !== replayRightAutoCompact) {
          replayRightAutoCompact = nextCompact;
          if (replayProseOpen && replayLogOpen && replayLogBarOverride === null) {
            syncRightSplitUi();
          }
        }
      }
    });
    activeRightColResizeObserver.observe(replayRightColumn);
  }

  // 专用于 position:fixed 回放视窗的视口坐标八方向缩放 + 顶栏拖拽移动（绝不混用 root 相对偏移）
  let activeReplayInteractionCleanup = null;
  function resetReplayCustomLayout() {
    replayCustomBox = null;
    replayFreePos = null;
    replayUnitsFixedHostHeight = null;
    replayPanel.style.height = '';
    positionReplay();
  }

  let lastNativeFsExitAt = 0;

  function getTauriWindowController() {
    try {
      const tauri = hostWindow.__TAURI__;
      if (typeof tauri?.window?.getCurrentWindow === 'function') return tauri.window.getCurrentWindow();
      if (typeof tauri?.window?.getCurrent === 'function') return tauri.window.getCurrent();
      if (tauri?.window?.appWindow) return tauri.window.appWindow;
      const internals = hostWindow.__TAURI_INTERNALS__;
      if (typeof internals?.invoke === 'function') {
        const label = internals?.metadata?.currentWindow?.label || 'main';
        return {
          setFullscreen(value) {
            return internals.invoke('plugin:window|set_fullscreen', { label, value: Boolean(value) });
          },
        };
      }
    } catch (_) {}
    return null;
  }

  function isHostDomFullscreen() {
    return !!(hostDocument.fullscreenElement || hostDocument.webkitFullscreenElement);
  }

  function isEdgeToEdgeMode() {
    return replayMaximized || replayTrueFullscreen;
  }

  function syncFullscreenUi() {
    const edgeMode = isEdgeToEdgeMode();
    replayPanel.classList.toggle('is-fullscreen', edgeMode);
    replayPanel.classList.toggle('is-maximized', replayMaximized && !replayTrueFullscreen);
    replayPanel.classList.toggle('is-true-fullscreen', replayTrueFullscreen);

    // 1. 窗口最大化按钮状态
    const maxActive = replayMaximized && !replayTrueFullscreen;
    replayMaximizeBtn.setAttribute('aria-pressed', String(maxActive));
    replayMaximizeBtn.innerHTML = maxActive ? REPLAY_ICONS.maximizeExit : REPLAY_ICONS.maximizeEnter;
    const maxTip = maxActive
      ? '退出窗口最大化（还原侧边窗口，Esc）'
      : replayTrueFullscreen
        ? '退出系统全屏并切换为窗口最大化'
        : '窗口最大化（铺满当前酒馆视口）';
    replayMaximizeBtn.title = maxTip;
    replayMaximizeBtn.setAttribute('aria-label', maxTip);

    // 2. 真正的全屏按钮状态（覆盖整个电脑屏幕）
    replayFullscreenBtn.setAttribute('aria-pressed', String(replayTrueFullscreen));
    replayFullscreenBtn.innerHTML = replayTrueFullscreen ? REPLAY_ICONS.fullscreenExit : REPLAY_ICONS.fullscreenEnter;
    const fsTip = replayTrueFullscreen
      ? '退出全屏（还原电脑窗口，Esc）'
      : '全屏（覆盖整个电脑屏幕，隐藏窗口标题栏与任务栏）';
    replayFullscreenBtn.title = fsTip;
    replayFullscreenBtn.setAttribute('aria-label', fsTip);
  }

  function releaseOsFullscreen() {
    if (usedTauriFullscreen) {
      usedTauriFullscreen = false;
      try { getTauriWindowController()?.setFullscreen?.(false); } catch (_) {}
    }
    if (isHostDomFullscreen()) {
      try {
        const exitFn = hostDocument.exitFullscreen || hostDocument.webkitExitFullscreen;
        if (typeof exitFn === 'function') Promise.resolve(exitFn.call(hostDocument)).catch(() => {});
      } catch (_) {}
    }
  }

  function toggleReplayMaximize(forceVal) {
    if (replayTrueFullscreen) {
      // 从真全屏点击“窗口最大化”：退出系统级全屏，保留视口内窗口最大化
      replayTrueFullscreen = false;
      replayMaximized = typeof forceVal === 'boolean' ? forceVal : true;
      releaseOsFullscreen();
      syncFullscreenUi();
      positionReplay();
      return;
    }
    replayMaximized = typeof forceVal === 'boolean' ? forceVal : !replayMaximized;
    syncFullscreenUi();
    positionReplay();
  }

  function toggleReplayTrueFullscreen(forceVal) {
    const next = typeof forceVal === 'boolean' ? forceVal : !replayTrueFullscreen;
    if (!next) {
      if (!replayTrueFullscreen) return;
      replayTrueFullscreen = false;
      replayMaximized = preFullscreenMaximized;
      releaseOsFullscreen();
      syncFullscreenUi();
      positionReplay();
      return;
    }

    preFullscreenMaximized = replayMaximized;
    replayTrueFullscreen = true;
    syncFullscreenUi();
    positionReplay();

    const settleLayout = () => {
      if (destroyed) return;
      positionReplay();
      hostWindow.setTimeout(() => { if (!destroyed) positionReplay(); }, 120);
    };

    const requestDomFs = () => {
      const docEl = hostDocument.documentElement;
      const req = docEl?.requestFullscreen || docEl?.webkitRequestFullscreen;
      if (typeof req === 'function') {
        Promise.resolve(req.call(docEl, { navigationUI: 'hide' }))
          .then(settleLayout)
          .catch(settleLayout);
      }
    };

    const tauriWin = getTauriWindowController();
    if (tauriWin && typeof tauriWin.setFullscreen === 'function') {
      usedTauriFullscreen = true;
      Promise.resolve(tauriWin.setFullscreen(true))
        .then(settleLayout)
        .catch(() => {
          usedTauriFullscreen = false;
          requestDomFs();
        });
    } else {
      requestDomFs();
    }
  }

  const onHostFullscreenChange = () => {
    if (destroyed) return;
    if (!isHostDomFullscreen() && replayTrueFullscreen && !usedTauriFullscreen) {
      lastNativeFsExitAt = Date.now();
      replayTrueFullscreen = false;
      replayMaximized = preFullscreenMaximized;
      syncFullscreenUi();
    }
    positionReplay();
  };
  hostDocument.addEventListener('fullscreenchange', onHostFullscreenChange);
  hostDocument.addEventListener('webkitfullscreenchange', onHostFullscreenChange);
  stops.push(() => {
    hostDocument.removeEventListener('fullscreenchange', onHostFullscreenChange);
    hostDocument.removeEventListener('webkitfullscreenchange', onHostFullscreenChange);
    if (replayTrueFullscreen) releaseOsFullscreen();
  });

  replayTitleWrap.title = '按住顶栏可自由拖动回放窗口（双击恢复默认停靠 / 退出最大化或全屏）';
  replayHeader.addEventListener('dblclick', e => {
    if (e.target.closest('button')) return;
    e.preventDefault();
    if (replayTrueFullscreen) toggleReplayTrueFullscreen(false);
    else if (replayMaximized) toggleReplayMaximize(false);
    else resetReplayCustomLayout();
  });

  replayHeader.addEventListener('pointerdown', event => {
    if ((event.pointerType === 'mouse' && event.button !== 0) || event.isPrimary === false || replayPanel.hidden || isEdgeToEdgeMode()) return;
    if (event.target.closest('button,input,select,a')) return;
    event.preventDefault();
    activeReplayInteractionCleanup?.();
    const pointerId = event.pointerId;
    const startX = event.clientX, startY = event.clientY;
    const startBox = replayPanel.getBoundingClientRect();
    let moved = false;
    replayPanel.classList.add('is-dragging');

    const move = e => {
      if (e.pointerId !== pointerId) return;
      const dx = e.clientX - startX, dy = e.clientY - startY;
      if (!moved && Math.hypot(dx, dy) < 4) return;
      moved = true;
      const vp = replaySafeViewport();
      const nextLeft = Math.max(vp.left, Math.min(startBox.left + dx, vp.right - startBox.width));
      const nextTop = Math.max(vp.top, Math.min(startBox.top + dy, vp.bottom - startBox.height));
      if (replayCustomBox) {
        replayCustomBox.left = nextLeft;
        replayCustomBox.top = nextTop;
      } else {
        replayFreePos = { left: nextLeft, top: nextTop };
      }
      positionReplay();
    };

    const end = e => {
      if (e && e.pointerId !== pointerId) return;
      replayPanel.classList.remove('is-dragging');
      hostWindow.removeEventListener('pointermove', move, true);
      hostWindow.removeEventListener('pointerup', end, true);
      hostWindow.removeEventListener('pointercancel', end, true);
      try { if (replayHeader.hasPointerCapture?.(pointerId)) replayHeader.releasePointerCapture(pointerId); } catch (_) {}
      if (activeReplayInteractionCleanup === end) activeReplayInteractionCleanup = null;
    };

    activeReplayInteractionCleanup = end;
    hostWindow.addEventListener('pointermove', move, true);
    hostWindow.addEventListener('pointerup', end, true);
    hostWindow.addEventListener('pointercancel', end, true);
    try { replayHeader.setPointerCapture?.(pointerId); } catch (_) {}
  });

  for (const dir of ['n', 's', 'e', 'w', 'nw', 'ne', 'sw', 'se']) {
    const grip = make('div', 'dlc-resize-handle dlc-resize-' + dir);
    grip.dataset.resizeDir = dir;
    grip.title = '拖动调整回放视窗大小（双击恢复默认尺寸与停靠位置）';
    grip.addEventListener('dblclick', e => {
      e.preventDefault();
      e.stopPropagation();
      resetReplayCustomLayout();
    });
    grip.addEventListener('pointerdown', event => {
      if ((event.pointerType === 'mouse' && event.button !== 0) || event.isPrimary === false || replayPanel.hidden) return;
      event.preventDefault();
      event.stopPropagation();
      activeReplayInteractionCleanup?.();
      const pointerId = event.pointerId;
      const startX = event.clientX, startY = event.clientY;
      const startBox = replayPanel.getBoundingClientRect();
      const minW = 340, minH = 260;
      replayPanel.classList.add('is-resizing');

      const move = e => {
        if (e.pointerId !== pointerId) return;
        const vp = replaySafeViewport();
        const dx = e.clientX - startX, dy = e.clientY - startY;
        let left = startBox.left, right = startBox.right, top = startBox.top, bottom = startBox.bottom;
        if (dir.includes('e')) right = Math.min(vp.right, Math.max(left + minW, startBox.right + dx));
        if (dir.includes('w')) left = Math.max(vp.left, Math.min(right - minW, startBox.left + dx));
        if (dir.includes('s')) bottom = Math.min(vp.bottom, Math.max(top + minH, startBox.bottom + dy));
        if (dir.includes('n')) top = Math.max(vp.top, Math.min(bottom - minH, startBox.top + dy));
        replayCustomBox = {
          left: Math.round(left),
          top: Math.round(top),
          width: Math.round(right - left),
          height: Math.round(bottom - top),
        };
        replayFreePos = null;
        positionReplay();
      };

      const end = e => {
        if (e && e.pointerId !== pointerId) return;
        replayPanel.classList.remove('is-resizing');
        hostWindow.removeEventListener('pointermove', move, true);
        hostWindow.removeEventListener('pointerup', end, true);
        hostWindow.removeEventListener('pointercancel', end, true);
        try { if (grip.hasPointerCapture?.(pointerId)) grip.releasePointerCapture(pointerId); } catch (_) {}
        if (activeReplayInteractionCleanup === end) activeReplayInteractionCleanup = null;
      };

      activeReplayInteractionCleanup = end;
      hostWindow.addEventListener('pointermove', move, true);
      hostWindow.addEventListener('pointerup', end, true);
      hostWindow.addEventListener('pointercancel', end, true);
      try { grip.setPointerCapture?.(pointerId); } catch (_) {}
    });
    replayPanel.append(grip);
  }

  stops.push(() => activeReplayInteractionCleanup?.());
  stops.push(() => activeOutsideWheelCleanup?.());
  stops.push(() => stopReplayTimer());
  stops.push(() => activeAxisResizeObserver?.disconnect());
  stops.push(() => activePanelResizeObserver?.disconnect());
  stops.push(() => activeRightColResizeObserver?.disconnect());
  stops.push(() => pickerPanelObserver?.disconnect());
  stops.push(() => {
    if (streamThrottleTimer) hostWindow.clearTimeout(streamThrottleTimer);
    if (streamWatchInterval) hostWindow.clearInterval(streamWatchInterval);
  });

  // ---------- 行动选择器桥接（支持在回放/全屏中一键置顶呼出并发送行动，无需退回主界面） ----------
  function findActionPickerElements() {
    const pickerRoot = hostDocument.getElementById('dlc-action-picker');
    const sr = pickerRoot?.shadowRoot || null;
    if (!pickerRoot || !sr) return null;
    return {
      pickerRoot,
      pickerPanel: sr.querySelector('.picker'),
      pickerLaunch: sr.querySelector('.launch'),
      pickerRefresh: sr.querySelector('.bar .icon[aria-label="刷新技能与站位"]'),
    };
  }

  function syncActionPickerUi() {
    const found = findActionPickerElements();
    if (!found || !found.pickerPanel) {
      replayPickerBtn.setAttribute('aria-pressed', 'false');
      return;
    }
    if (observedPickerPanel !== found.pickerPanel && typeof hostWindow.MutationObserver === 'function') {
      pickerPanelObserver?.disconnect();
      observedPickerPanel = found.pickerPanel;
      pickerPanelObserver = new hostWindow.MutationObserver(() => syncActionPickerUi());
      pickerPanelObserver.observe(found.pickerPanel, { attributes: true, attributeFilter: ['hidden'] });
    }
    const isPickerOpen = !found.pickerPanel.hidden;
    // 打开行动选择器时将其提升至战况回放（2147483000）之上；收起时退回下方，避免右下角悬浮球遮挡全屏回放单位卡
    found.pickerRoot.style.zIndex = isPickerOpen ? '2147483005' : '2147482999';
    replayPickerBtn.setAttribute('aria-pressed', String(isPickerOpen));
    replayPickerBtn.title = isPickerOpen
      ? '收起战斗行动选择器（Esc）'
      : '直接在当前回放/全屏视窗上方呼出「战斗行动选择器」，无需退出窗口即可排布并发送下一回合行动';
  }

  function isActionPickerOpen() {
    const found = findActionPickerElements();
    return !!(found?.pickerPanel && !found.pickerPanel.hidden);
  }

  function toggleActionPickerFromReplay(forceOpen) {
    const found = findActionPickerElements();
    if (!found || !found.pickerLaunch || !found.pickerPanel) {
      setStatus('未检测到「战斗行动选择器」，请确认已在酒馆助手启用行动选择器脚本');
      return false;
    }
    const currentlyOpen = !found.pickerPanel.hidden;
    const wantOpen = typeof forceOpen === 'boolean' ? forceOpen : !currentlyOpen;
    if (wantOpen === currentlyOpen) {
      syncActionPickerUi();
      return wantOpen;
    }
    if (wantOpen) {
      found.pickerRoot.style.zIndex = '2147483005';
    }
    found.pickerLaunch.click();
    if (wantOpen && found.pickerRefresh) {
      // 打开时顺带触发一次站位与技能刷新，确保刚播完的最新回合态势立即同步进选择器
      found.pickerRefresh.click();
    }
    syncActionPickerUi();
    return wantOpen;
  }

  // ---------- 酒馆原生显示正则管线桥接 + 富文本安全清洗渲染器 ----------
  function runDisplayRegex(src, depth) {
    const thFmt = typeof formatAsTavernRegexedString === 'function'
      ? formatAsTavernRegexedString
      : (window.TavernHelper?.formatAsTavernRegexedString || hostWindow.TavernHelper?.formatAsTavernRegexedString);
    if (typeof thFmt === 'function') return thFmt(src, 'ai_output', 'display', { depth });
    const ctx = hostWindow.SillyTavern?.getContext?.();
    return ctx?.getRegexedString?.(src, ctx.regex_placement?.AI_OUTPUT ?? 2, { isMarkdown: true, isPrompt: false, depth });
  }
  function applyTavernDisplayRegex(maskedText, { messageId, cacheKey: customCacheKey } = {}, totalLen = null) {
    const src = String(maskedText || '');
    if (!src) return '';
    const cacheKey = String(customCacheKey || (messageId != null ? `${messageId}:whole` : 'live:whole'));
    const hit = tavernRegexCache.get(cacheKey);

    totalLen ??= ChatTexts.read(hostWindow)?.length ?? Math.max(1, messages.size);
    const numId = Number(messageId);
    const depth = Number.isFinite(numId) ? Math.max(0, totalLen - 1 - numId) : 0;
    if (hit && hit.src === src && hit.depth === depth) return hit.out;

    let out = src;
    try {
      const res = runDisplayRegex(src, depth);
      if (typeof res === 'string') out = res;
    } catch (_) {}

    if (tavernRegexCache.size > 160) {
      const oldest = tavernRegexCache.keys().next().value;
      tavernRegexCache.delete(oldest);
    }
    tavernRegexCache.set(cacheKey, { src, out, depth });
    return out;
  }

  // 仅将固定占位符交给当前启用的显示正则，绝不把消息正文、富文本或其中的脚本传入状态页。
  // 回放是独立显示区，按深度 0 取得模板，实际数据仍绑定当前帧的原始楼层。
  function replayStatusTemplate() {
    const marker = '<StatusPlaceHolderImpl/>';
    let result = runDisplayRegex(marker, 0);
    if (typeof result !== 'string') {
      // 部分宿主只提供读取正则列表的接口。
      const helper = window.TavernHelper || hostWindow.TavernHelper;
      const read = typeof getTavernRegexes === 'function' ? getTavernRegexes : helper?.getTavernRegexes;
      if (typeof read !== 'function') return '';
      const charEnabled = typeof isCharacterTavernRegexesEnabled === 'function'
        ? isCharacterTavernRegexesEnabled : helper?.isCharacterTavernRegexesEnabled;
      const scopes = [{ type: 'global' }, { type: 'preset', name: 'in_use' }];
      if (charEnabled?.() !== false) scopes.push({ type: 'character', name: 'current' });
      for (const scope of scopes) {
        let rules;
        try { rules = read(scope); } catch (_) { continue; }
        const rule = Array.isArray(rules) && rules.find(r =>
          r && r.enabled !== false && !r.disabled && !r.promptOnly && r.destination?.display !== false
          && r.source?.ai_output !== false && (!Array.isArray(r.placement) || r.placement.includes(2))
          && String(r.find_regex ?? r.findRegex ?? '').trim() === marker);
        if (rule) { result = rule.replace_string ?? rule.replaceString; break; }
      }
    }
    const raw = String(result || '').trim();
    const fenced = /^```(?:html)?\s*\n([\s\S]*?)\n```$/i.exec(raw);
    const html = (fenced ? fenced[1] : raw).trim();
    return /^(?:<!doctype\s+html\b|<(?:html|body|script|div|style)\b)/i.test(html) ? html : '';
  }

  function mountReplayStatus(html, id) {
    const iframe = make('iframe', 'replay-status-frame');
    iframe.title = '状态栏 · 楼层 #' + id;
    iframe.allowFullscreen = true;
    statusMount.append(iframe);
    const win = iframe.contentWindow, doc = iframe.contentDocument;
    doc.open();
    // 正则内的加载器使用 $('body').load(...)，必须将选择器限定在新文档内。
    // 按名桥接状态栏依赖，保留原版和 DLC 版自己的资源地址、主题及交互逻辑。
    const scopes = [window, window.TavernHelper, hostWindow.TavernHelper, hostWindow].filter(Boolean);
    const lookup = key => {
      for (const scope of scopes) {
        try { if (scope[key] != null) return scope[key]; } catch (_) {}
      }
    };
    const jq = lookup('jQuery') || lookup('$');
    if (typeof jq === 'function') {
      const scoped = (sel, context) => jq(sel, context ?? doc);
      Object.setPrototypeOf(scoped, jq);
      win.$ = win.jQuery = scoped;
    }
    for (const name of ['_', 'z', 'toastr', 'SillyTavern', 'getVariables', 'getCurrentCharacterId', 'getCurrentCharacterName',
      'waitGlobalInitialized', 'insertOrAssignVariables', 'deleteVariable']) {
      const value = lookup(name);
      if (value != null) win[name] = value;
    }
    Object.defineProperty(win, 'Mvu', { configurable: true, get: () => lookup('Mvu') });
    win.getCurrentMessageId = () => id;
    const loading = make('div', 'replay-status-notice', '正在加载状态栏…');
    loading.setAttribute('role', 'status');
    statusMount.append(loading);
    const ready = () => {
      if (!doc.body || !Array.from(doc.body.childNodes).some(node =>
        node.nodeType === 3 ? node.textContent.trim() : node.nodeType === 1
          && !node.matches('script, style, link, meta') && (node.childElementCount || node.textContent.trim()))) return;
      loading.remove();
      observer.disconnect();
      hostWindow.clearTimeout(timer);
    };
    const observer = new hostWindow.MutationObserver(ready);
    const timer = hostWindow.setTimeout(() => {
      loading.textContent = '状态栏尚未加载完成，请检查资源连接和酒馆助手，或收起后重试。';
    }, 15000);
    cancelStatusLoad = () => { observer.disconnect(); hostWindow.clearTimeout(timer); };
    observer.observe(doc, { childList: true, subtree: true });
    // 状态页依赖酒馆助手在消息 iframe 内注入的图标字体。回放独立建页，局部补齐同一套字形。
    doc.write('<!doctype html><meta charset="utf-8"><style>html,body{margin:0;color-scheme:dark}body{overflow-wrap:anywhere}</style>'
      + '<style data-replay-icons>' + replayStatusIcons + '</style>' + html);
    doc.close();
    ready();
  }

  function syncReplayStatus() {
    if (statusMount.hidden || replayPanel.hidden || destroyed) return;
    const id = replayTimeline?.frames[replayCursor]?.primaryStage?.messageId;
    if (id === statusMessageId) return;
    clearStatusMount();
    statusMessageId = id;
    if (!Number.isInteger(id) || id < 0) {
      statusMount.append(make('div', 'replay-status-notice', '等待战斗楼层…'));
      return;
    }
    statusFloor.textContent = '楼层 #' + id;
    try {
      const html = replayStatusTemplate();
      if (html) mountReplayStatus(html, id);
      else statusMount.append(make('div', 'replay-status-notice', '未找到启用的状态栏正则。请启用后收起再展开。'));
    } catch (_) {
      clearStatusMount();
      statusMessageId = id;
      statusMount.append(make('div', 'replay-status-notice', '状态栏加载失败，请检查酒馆助手和状态栏正则后重试。'));
    }
  }

  // 切换候选回复时楼层号不变，旧页面里的变量快照却已失效。
  function refreshSwipedStatus(messageId) {
    if (destroyed) return;
    const changed = messageId?.message_id ?? messageId;
    liveProseTemplates = null;
    if (changed == null) tavernRegexCache.clear();
    else clearRegexCacheForMessage(changed);
    clearProseViews(changed);
    if (statusMount.hidden || !Number.isInteger(statusMessageId)) return;
    if (changed != null && Number(changed) !== statusMessageId) return;
    clearStatusMount();
    syncReplayStatus();
  }

  const SAFE_HTML_TAGS = new Set([
    'div', 'p', 'span', 'ruby', 'rt', 'rp', 'strong', 'b', 'em', 'i', 'u', 's', 'strike', 'del', 'ins',
    'mark', 'small', 'sub', 'sup', 'font', 'blockquote', 'hr', 'br', 'ul', 'ol', 'li', 'dl', 'dt', 'dd',
    'table', 'thead', 'tbody', 'tfoot', 'tr', 'th', 'td', 'details', 'summary', 'code', 'pre',
    'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'figure', 'figcaption', 'cite', 'q', 'abbr', 'img',
  ]);
  const SAFE_SVG_TAGS = new Set([
    'svg', 'g', 'path', 'circle', 'ellipse', 'rect', 'line', 'polyline', 'polygon', 'defs',
    'lineargradient', 'radialgradient', 'stop', 'text', 'tspan',
  ]);
  const DROP_CONTENT_TAGS = new Set([
    'script', 'iframe', 'object', 'embed', 'form', 'meta', 'link', 'base', 'noscript', 'textarea', 'input', 'button', 'select',
  ]);
  const BLOCK_LIKE_TAGS = new Set([
    'div', 'p', 'blockquote', 'hr', 'ul', 'ol', 'li', 'dl', 'table', 'details', 'summary', 'pre',
    'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'figure', 'skill_visual', 'recorder_after_format', 'recorder_summary',
  ]);
  const SAFE_ATTR_NAMES = new Set([
    'class', 'title', 'open', 'dir', 'lang', 'align', 'color', 'size', 'face', 'width', 'height',
    'colspan', 'rowspan', 'alt', 'viewbox', 'fill', 'stroke', 'stroke-width', 'stroke-linecap',
    'stroke-linejoin', 'd', 'cx', 'cy', 'r', 'rx', 'ry', 'x', 'y', 'x1', 'y1', 'x2', 'y2', 'points',
    'transform', 'offset', 'stop-color', 'stop-opacity', 'opacity',
  ]);

  function sanitizeCssRuleText(cssText) {
    return String(cssText || '')
      .replace(/@import\b[^;]*;?/gi, '')
      .replace(/expression\s*\([^)]*\)/gi, '')
      .replace(/url\s*\(\s*['"]?\s*javascript:[^)]*\)/gi, '')
      .replace(/(^|[},])\s*(?:html|body|:root)\b/gi, '$1 .replay-prose-rich');
  }

  function sanitizeInlineStyle(styleVal) {
    return String(styleVal || '')
      .replace(/expression\s*\([^)]*\)/gi, '')
      .replace(/url\s*\(\s*['"]?\s*javascript:[^)]*\)/gi, '')
      .replace(/position\s*:\s*(?:fixed|sticky)/gi, 'position:relative');
  }

  function appendInlineMarkdownTokens(targetFrag, textSlice, allowQuoteTint) {
    const tokenRe = /(\*\*[^*\n]+\*\*|\*[^*\s][^*\n]*\*|~~[^~\n]+~~|`[^`\n]+`|「[^」\n]+」|“[^”\n]+”)/g;
    let lastIdx = 0;
    for (const m of textSlice.matchAll(tokenRe)) {
      if (m.index > lastIdx) {
        targetFrag.append(hostDocument.createTextNode(textSlice.slice(lastIdx, m.index)));
      }
      const tok = m[0];
      if (tok.startsWith('**') && tok.endsWith('**')) {
        targetFrag.append(make('strong', '', tok.slice(2, -2)));
      } else if (tok.startsWith('*') && tok.endsWith('*')) {
        targetFrag.append(make('em', '', tok.slice(1, -1)));
      } else if (tok.startsWith('~~') && tok.endsWith('~~')) {
        targetFrag.append(make('del', '', tok.slice(2, -2)));
      } else if (tok.startsWith('`') && tok.endsWith('`')) {
        targetFrag.append(make('code', '', tok.slice(1, -1)));
      } else if (allowQuoteTint) {
        targetFrag.append(make('span', 'replay-prose-quote', tok));
      } else {
        targetFrag.append(hostDocument.createTextNode(tok));
      }
      lastIdx = m.index + tok.length;
    }
    if (lastIdx < textSlice.length) {
      targetFrag.append(hostDocument.createTextNode(textSlice.slice(lastIdx)));
    }
  }

  function prepareMarkdownBlocks(rawHtml) {
    const protectedBlocks = [];
    let s = String(rawHtml || '').replace(/<(style|pre)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, match => {
      const idx = protectedBlocks.push(match) - 1;
      return `@@DLC_PROTECTED_${idx}@@`;
    });
    s = s
      .replace(/^[ \t]*(?:---+|\*\*\*+)[ \t]*$/gm, '<hr>')
      .replace(/^[ \t]*>[ \t]?(.*)$/gm, '<blockquote>$1</blockquote>');
    s = s.replace(/@@DLC_PROTECTED_(\d+)@@/g, (_, idx) => protectedBlocks[Number(idx)] || '');
    return s;
  }

  function renderSanitizedProseHtml(container, rawHtml, { showCaret = false } = {}) {
    const wrap = make('div', 'replay-prose-rich');
    const prepared = prepareMarkdownBlocks(rawHtml);
    const parsed = new hostWindow.DOMParser().parseFromString(`<body>${prepared}</body>`, 'text/html');

    function sanitizeNodeList(parentSrc, inSvg = false, hasStyledColor = false) {
      const frag = hostDocument.createDocumentFragment();
      const children = [...parentSrc.childNodes];
      children.forEach((node, idx) => {
        if (node.nodeType === 3) {
          let txt = node.nodeValue || '';
          if (!txt) return;
          const pTag = parentSrc.nodeName.toLowerCase();
          if (pTag === 'pre' || pTag === 'code' || pTag === 'rt' || pTag === 'rp') {
            frag.append(hostDocument.createTextNode(txt));
            return;
          }
          const prevEl = idx > 0 && children[idx - 1].nodeType === 1 ? children[idx - 1].nodeName.toLowerCase() : (idx === 0 ? pTag : '');
          const nextEl = idx < children.length - 1 && children[idx + 1].nodeType === 1 ? children[idx + 1].nodeName.toLowerCase() : (idx === children.length - 1 ? pTag : '');
          if (prevEl === 'body' || BLOCK_LIKE_TAGS.has(prevEl) || !SAFE_HTML_TAGS.has(prevEl)) {
            txt = txt.replace(/^[ \t]*\n+[ \t]*/, '');
          }
          if (nextEl === 'body' || BLOCK_LIKE_TAGS.has(nextEl) || !SAFE_HTML_TAGS.has(nextEl)) {
            txt = txt.replace(/[ \t]*\n+[ \t]*$/, '');
          }
          if (!txt) return;

          const paraParts = txt.split(/\n{2,}/);
          paraParts.forEach((pPart, pIdx) => {
            if (pIdx > 0) frag.append(make('span', 'replay-prose-p-sep'));
            const lineParts = pPart.split(/\n/);
            lineParts.forEach((lineStr, lIdx) => {
              if (lIdx > 0) frag.append(hostDocument.createElement('br'));
              if (lineStr) appendInlineMarkdownTokens(frag, lineStr, !hasStyledColor);
            });
          });
          return;
        }

        if (node.nodeType !== 1) return;
        const tag = node.nodeName.toLowerCase();
        if (DROP_CONTENT_TAGS.has(tag)) return;

        if (tag === 'style') {
          const css = sanitizeCssRuleText(node.textContent || '');
          if (css.trim()) {
            const st = hostDocument.createElement('style');
            st.textContent = css;
            frag.append(st);
          }
          return;
        }

        if (tag === 'skill_visual') {
          const box = make('div', 'replay-skill-visual');
          box.append(sanitizeNodeList(node, false, hasStyledColor));
          if (box.textContent.trim() || box.querySelector('img,svg,ruby,span')) frag.append(box);
          return;
        }

        if (tag === 'recorder_after_format' || tag === 'recorder_summary') {
          const inner = sanitizeNodeList(node, false, hasStyledColor);
          const foldBody = make('div', 'replay-prose-fold-body');
          foldBody.append(inner);
          if (foldBody.textContent.trim()) {
            const det = make('details', 'replay-prose-fold');
            det.append(make('summary', '', '战况记录摘要'), foldBody);
            frag.append(det);
          }
          return;
        }

        const isSvg = inSvg || tag === 'svg';
        if (isSvg && SAFE_SVG_TAGS.has(tag)) {
          const svgEl = hostDocument.createElementNS('http://www.w3.org/2000/svg', tag === 'lineargradient' ? 'linearGradient' : tag === 'radialgradient' ? 'radialGradient' : tag);
          for (const attr of node.attributes) {
            const an = attr.name.toLowerCase();
            if (an.startsWith('on')) continue;
            if (an === 'style') svgEl.setAttribute('style', sanitizeInlineStyle(attr.value));
            else if (SAFE_ATTR_NAMES.has(an) || an === 'viewbox') svgEl.setAttribute(attr.name, attr.value);
          }
          svgEl.append(sanitizeNodeList(node, true, true));
          frag.append(svgEl);
          return;
        }

        if (SAFE_HTML_TAGS.has(tag)) {
          const outEl = hostDocument.createElement(tag);
          let nextHasColor = hasStyledColor || tag === 'font';
          for (const attr of node.attributes) {
            const an = attr.name.toLowerCase();
            if (an.startsWith('on')) continue;
            if (an === 'style') {
              const cleanSt = sanitizeInlineStyle(attr.value);
              if (cleanSt) {
                outEl.setAttribute('style', cleanSt);
                if (/(?:^|;)\s*color\s*:/i.test(cleanSt)) nextHasColor = true;
              }
            } else if (an === 'src' && tag === 'img') {
              if (/^(?:https?:|data:image\/|\/)/i.test(attr.value.trim())) {
                outEl.setAttribute('src', attr.value.trim());
                outEl.setAttribute('referrerpolicy', 'no-referrer');
              }
            } else if (SAFE_ATTR_NAMES.has(an) || an.startsWith('data-')) {
              outEl.setAttribute(attr.name, attr.value);
            }
          }
          outEl.append(sanitizeNodeList(node, false, nextHasColor));
          frag.append(outEl);
          return;
        }

        // 其它未知自定义 XML 包裹标签（如未闭合时的 <recorder_output>、<recorder_body>、<gametxt> 等）：无痕解包保留内部节点，杜绝裸标签源码外露！
        frag.append(sanitizeNodeList(node, false, hasStyledColor));
      });
      return frag;
    }

    wrap.append(sanitizeNodeList(parsed.body, false, false));
    MCNameBadge.decorate(wrap);

    if (showCaret) {
      const caret = make('span', 'replay-stream-caret');
      caret.setAttribute('aria-hidden', 'true');
      // 必须沿 childNodes（含末端文本节点！）寻址而非 lastElementChild：
      // 旧版只看 lastElementChild 会跳过末尾正在打字的纯文本节点，误钻入前方的 <ruby><rt> 注音、台词引号或空行分隔块内！
      const ATOMIC_CARET_TAGS = /^(?:BR|HR|IMG|SVG|DETAILS|SUMMARY|STYLE|SCRIPT|RUBY|RT|RP|CODE|PRE|TABLE|TR|UL|OL|DL)$/i;
      const ATOMIC_CARET_CLASSES = ['replay-prose-p-sep', 'mc-badge', 'replay-prose-quote', 'replay-prose-fold'];
      let target = wrap;
      while (target) {
        let last = target.lastChild;
        while (last && last.nodeType === 3 && !(last.nodeValue || '').trim()) {
          last = last.previousSibling;
        }
        if (!last) break;
        if (last.nodeType === 3) {
          if (last.nextSibling) target.insertBefore(caret, last.nextSibling);
          else target.append(caret);
          target = null;
          break;
        }
        if (last.nodeType !== 1) break;
        const tag = last.tagName || '';
        const isAtomicClass = ATOMIC_CARET_CLASSES.some(cls => last.classList?.contains(cls));
        if (ATOMIC_CARET_TAGS.test(tag) || isAtomicClass) {
          if (tag.toUpperCase() === 'DETAILS' && last.previousSibling) {
            target.insertBefore(caret, last);
          } else if (last.nextSibling) {
            target.insertBefore(caret, last.nextSibling);
          } else {
            target.append(caret);
          }
          target = null;
          break;
        }
        target = last;
      }
      if (target) target.append(caret);
    }

    container.append(wrap);
  }

  // ---------- 【命定之诗】同款思维链读取、纯文本安全排版与可折叠法典卡片 ----------
  function readMessageExtraReasoning(msgId, { isTailMsg = false } = {}) {
    let text = '';
    let state = '';
    let title = '';
    let rawMes = '';
    try {
      const stCtx = hostWindow?.SillyTavern?.getContext?.() || null;
      const rawChat = Array.isArray(stCtx?.chat) ? stCtx.chat : (Array.isArray(hostWindow?.chat) ? hostWindow.chat : null);
      const numId = Number(msgId);
      if (rawChat && Number.isInteger(numId) && numId >= 0 && rawChat[numId]) {
        const msgObj = rawChat[numId];
        rawMes = typeof msgObj.mes === 'string' && !isPlaceholderReplyText(msgObj.mes) ? msgObj.mes : '';
        const extra = msgObj.extra || {};
        const extraReas = String(extra.reasoning || '').replace(/[\u200B-\u200D\uFEFF]/g, '').trim();
        if (extraReas) text = extraReas;
        if (typeof extra.reasoning_state === 'string') state = extra.reasoning_state;
        if (typeof extra.reasoning_header_title === 'string' && extra.reasoning_header_title.trim()) {
          title = extra.reasoning_header_title.trim();
        }
      }
      if (isTailMsg) {
        const sp = stCtx?.streamingProcessor;
        const spReas = typeof sp?.reasoning === 'string'
          ? sp.reasoning
          : (typeof sp?.reasoning_buffer === 'string' ? sp.reasoning_buffer : '');
        if (spReas && spReas.trim().length > text.length) {
          text = spReas.trim();
          if (!state) state = 'thinking';
        }
        if (liveReasoningBuffer && liveReasoningBuffer.trim().length > text.length) {
          text = liveReasoningBuffer.trim();
          if (!state) state = 'thinking';
        }
      }
      if (Number.isInteger(numId) && numId >= 0) {
        const domMes = hostDocument.querySelector(`#chat [mesid="${numId}"]`);
        if (domMes) {
          const streamDom = domMes.querySelector('.qqz_reasoning_stream');
          const nativeDom = domMes.querySelector('.mes_reasoning');
          const domTxt = String((streamDom || nativeDom)?.textContent || '').replace(/[\u200B-\u200D\uFEFF]/g, '').trim();
          if (domTxt.length > text.length) text = domTxt;
          if (!state) {
            const ds = domMes.getAttribute('data-reasoning-state') || domMes.querySelector('.mes_reasoning_details')?.getAttribute('data-state') || '';
            if (ds) state = ds;
          }
        }
      }
    } catch (_) {}
    if (!text && !rawMes && !state) return null;
    return { text, state, title: title || '命定之诗', rawMes };
  }

  // 纯 DOM 文本节点构建器（严禁经由 DOMParser('text/html')，确保 <VOID_info>、<char_info>、(<item_info>)、`<status_current_variables>` 100% 原样可见！）
  function appendCotInlineTokens(target, lineStr) {
    const tokenRe = /(`[^`\n]+`|\*\*[^*\n]+\*\*|<\/?[A-Za-z\u4e00-\u9fa5_][\w\u4e00-\u9fa5:.-]*>)/g;
    let lastIdx = 0;
    for (const m of lineStr.matchAll(tokenRe)) {
      if (m.index > lastIdx) {
        target.append(hostDocument.createTextNode(lineStr.slice(lastIdx, m.index)));
      }
      const tok = m[0];
      if (tok.startsWith('`') && tok.endsWith('`')) {
        target.append(make('code', 'replay-cot-code', tok.slice(1, -1)));
      } else if (tok.startsWith('**') && tok.endsWith('**')) {
        target.append(make('strong', '', tok.slice(2, -2)));
      } else {
        target.append(make('span', 'replay-cot-tag-ref', tok));
      }
      lastIdx = m.index + tok.length;
    }
    if (lastIdx < lineStr.length) {
      target.append(hostDocument.createTextNode(lineStr.slice(lastIdx)));
    }
  }

  function renderCotSafeContent(bodyEl, cotText, { showCaret = false } = {}) {
    const lines = String(cotText || '').replace(/\r/g, '').split('\n');
    let prevBlank = false;
    for (const rawLine of lines) {
      const trimmed = rawLine.trim();
      if (!trimmed) {
        if (!prevBlank && bodyEl.childNodes.length > 0) {
          bodyEl.append(make('div', 'replay-cot-gap'));
        }
        prevBlank = true;
        continue;
      }
      prevBlank = false;

      if (/^(?:#{1,4}\s+|Step\s*\d+\s*[:：])/i.test(trimmed)) {
        const h = make('div', 'replay-cot-step-head');
        appendCotInlineTokens(h, trimmed.replace(/^#{1,4}\s+/, ''));
        bodyEl.append(h);
        continue;
      }

      if (/^(?:Recorder Identity|Audit Header)\s*[:：]/i.test(trimmed)) {
        const audit = make('div', 'replay-cot-audit-line');
        appendCotInlineTokens(audit, trimmed);
        bodyEl.append(audit);
        continue;
      }

      const bulletM = /^([ \t]*)(?:[-*•]|\d+\.)\s+(.*)$/.exec(rawLine);
      if (bulletM) {
        const indentSpaces = bulletM[1].replace(/\t/g, '  ').length;
        const indentLevel = Math.min(4, Math.floor(indentSpaces / 2));
        const item = make('div', 'replay-cot-bullet');
        if (indentLevel > 0) item.style.setProperty('--cot-indent', String(indentLevel));
        const rest = bulletM[2];
        const keyM = /^([0-9A-Za-z_\u4e00-\u9fa5 /._-]{1,32})([:：=])(.*)$/.exec(rest);
        if (keyM) {
          item.append(make('strong', 'replay-cot-key', `${keyM[1]}${keyM[2]}`));
          appendCotInlineTokens(item, keyM[3]);
        } else {
          appendCotInlineTokens(item, rest);
        }
        bodyEl.append(item);
        continue;
      }

      const lineNode = make('div', 'replay-cot-line');
      appendCotInlineTokens(lineNode, rawLine);
      bodyEl.append(lineNode);
    }

    if (showCaret) {
      const caret = make('span', 'replay-stream-caret');
      caret.setAttribute('aria-hidden', 'true');
      const lastChild = bodyEl.lastElementChild;
      if (lastChild && !lastChild.classList.contains('replay-cot-gap')) {
        lastChild.append(caret);
      } else {
        bodyEl.append(caret);
      }
    }
  }

  function snapshotOpenCotScrollStates() {
    for (const det of replayProseBody.querySelectorAll('.replay-cot-details')) {
      const mid = det.dataset.msgId;
      const b = det.querySelector('.replay-cot-body');
      if (mid && b && det.open) {
        const stickBottom = b.scrollHeight <= b.clientHeight + 4 || (b.scrollHeight - b.scrollTop - b.clientHeight <= 28);
        cotScrollByMsg.set(mid, { top: b.scrollTop, stickBottom });
      }
    }
  }

  function updateCotCardSummaryHint(detailsEl) {
    if (!detailsEl) return;
    const pill = detailsEl.querySelector('.replay-cot-status-pill');
    if (!pill) return;
    const state = detailsEl.dataset.state || 'done';
    const charLen = Number(detailsEl.dataset.cotChars || '0');
    const lenLabel = charLen > 0 ? ` · ${charLen}字` : '';
    if (state === 'thinking') {
      pill.textContent = `推演中${lenLabel}`;
    } else {
      pill.textContent = `${detailsEl.open ? '收起思维链' : '查看思维链'}${lenLabel}`;
    }
  }

  function syncCotToggleButtonUi() {
    const cards = [...replayProseBody.querySelectorAll('.replay-cot-details')];
    if (!cards.length) {
      btnProseCotToggle.hidden = true;
      btnProseCotToggle.setAttribute('aria-pressed', 'false');
      return;
    }
    btnProseCotToggle.hidden = false;
    const anyOpen = cards.some(d => d.open);
    const anyThinking = cards.some(d => d.dataset.state === 'thinking');
    btnProseCotToggle.setAttribute('aria-pressed', String(anyOpen));
    btnProseCotToggle.classList.toggle('is-thinking', anyThinking);
    const labelEl = btnProseCotToggle.querySelector('.replay-cot-toggle-label');
    if (labelEl) {
      labelEl.textContent = anyThinking
        ? (anyOpen ? '推演中·折叠' : '推演中·查看')
        : (anyOpen ? '收起思维链' : '思维链');
    }
    btnProseCotToggle.title = anyOpen
      ? '折叠当前思维链卡片（命定之诗）'
      : '展开查看完整思维链（命定之诗）';
  }

  function createCotCodexCard(cotRec, { subtitle = '' } = {}) {
    const msgKey = String(cotRec.messageId ?? 'live');
    const isThinking = cotRec.state === 'thinking';
    const details = make('details', 'replay-cot-details');
    details.dataset.msgId = msgKey;
    details.dataset.state = isThinking ? 'thinking' : 'done';
    const textContent = String(cotRec.text || '');
    details.dataset.cotChars = String(textContent.length);

    // 默认展开策略（与【命定之诗】auto_expand 一致）：正在思考推演时自动展开实时检视；进入正文/历史回放后默认折叠让位正文；用户手动点击后严格记忆选择！
    const shouldOpen = cotUserOpenByMsg.has(msgKey) ? cotUserOpenByMsg.get(msgKey) : isThinking;
    details.open = Boolean(shouldOpen);

    const summary = make('summary', 'replay-cot-summary');
    const titleWrap = make('div', 'replay-cot-title-wrap');
    const quillSpan = make('span', 'replay-cot-quill');
    quillSpan.innerHTML = REPLAY_ICONS.quill;
    const baseTitle = cotRec.title || '命定之诗';
    const titleText = make('span', 'replay-cot-title', baseTitle);
    const subSpan = make('span', 'replay-cot-subtitle', subtitle || '思维推演');
    titleWrap.append(quillSpan, titleText, subSpan);

    const statusPill = make('span', 'replay-cot-status-pill');
    const arrowSpan = make('span', 'replay-cot-arrow');
    arrowSpan.innerHTML = REPLAY_ICONS.chevronDown;

    summary.append(titleWrap, statusPill, arrowSpan);

    // 复刻【命定之诗】<tp> 时间 / 地点 / 天象 三栏元信息带
    if (cotRec.tp && (cotRec.tp.time || cotRec.tp.location || cotRec.tp.weather)) {
      const tpBox = make('div', 'replay-cot-tp-meta');
      const tpDefs = [
        ['time', '时间', REPLAY_ICONS.tpTime, cotRec.tp.time],
        ['location', '地点', REPLAY_ICONS.tpLocation, cotRec.tp.location],
        ['weather', '天象', REPLAY_ICONS.tpWeather, cotRec.tp.weather],
      ];
      for (const [kind, label, svg, val] of tpDefs) {
        if (!val) continue;
        const row = make('div', `replay-cot-tp-line replay-cot-tp-line--${kind}`);
        const lbl = make('span', 'replay-cot-tp-label');
        lbl.innerHTML = svg + `<span>${label}</span>`;
        const vNode = make('span', 'replay-cot-tp-value', val);
        row.append(lbl, vNode);
        tpBox.append(row);
      }
      if (tpBox.childNodes.length) summary.append(tpBox);
    }

    summary.addEventListener('click', e => {
      e.preventDefault();
      e.stopPropagation();
      const next = !details.open;
      details.open = next;
      cotUserOpenByMsg.set(msgKey, next);
      updateCotCardSummaryHint(details);
      syncCotToggleButtonUi();
    });

    const body = make('div', 'replay-cot-body');
    if (textContent) {
      renderCotSafeContent(body, textContent, { showCaret: isThinking });
    } else if (isThinking) {
      const waitLine = make('div', 'replay-cot-line', '正在建立战况裁决思维通道');
      const caret = make('span', 'replay-stream-caret');
      caret.setAttribute('aria-hidden', 'true');
      waitLine.append(caret);
      body.append(waitLine);
    }

    body.addEventListener('scroll', () => {
      const stickBottom = body.scrollHeight <= body.clientHeight + 4 || (body.scrollHeight - body.scrollTop - body.clientHeight <= 28);
      cotScrollByMsg.set(msgKey, { top: body.scrollTop, stickBottom });
    }, { passive: true });

    details.append(summary, body);
    updateCotCardSummaryHint(details);

    if (details.open) {
      const saved = cotScrollByMsg.get(msgKey);
      hostWindow.requestAnimationFrame(() => {
        if (!details.isConnected || !details.open) return;
        if (isThinking && (!saved || saved.stickBottom)) {
          body.scrollTop = body.scrollHeight;
        } else if (saved) {
          body.scrollTop = saved.top;
        }
      });
    }

    return details;
  }

  function createLocalThoughtDrawer(seg, isStreamingSeg) {
    const thought = String(seg.localThought || '').trim();
    if (!thought) return null;
    const det = make('details', 'replay-local-cot');
    const autoOpen = isStreamingSeg && !seg.text;
    det.open = localCotOpenBySeg.has(seg.id) ? localCotOpenBySeg.get(seg.id) : autoOpen;
    const sum = make('summary', 'replay-local-cot-summary');
    const icon = make('span', 'replay-local-cot-icon');
    icon.innerHTML = REPLAY_ICONS.quill;
    const label = make('span', 'replay-local-cot-label', det.open ? '收起本步推演（actionThink）' : `查看本步推演（actionThink · ${thought.length}字）`);
    sum.append(icon, label);
    sum.addEventListener('click', e => {
      e.preventDefault();
      e.stopPropagation();
      det.open = !det.open;
      localCotOpenBySeg.set(seg.id, det.open);
      label.textContent = det.open ? '收起本步推演（actionThink）' : `查看本步推演（actionThink · ${thought.length}字）`;
    });
    const body = make('div', 'replay-local-cot-body');
    renderCotSafeContent(body, thought, { showCaret: isStreamingSeg && !seg.text });
    det.append(sum, body);
    return det;
  }

  function isLogBarModeActive() {
    const autoCompact = replayStageSplit.classList.contains('is-stacked') ? false : replayRightAutoCompact;
    return Boolean(
      replayProseOpen
      && replayLogOpen
      && (replayLogBarOverride !== null ? replayLogBarOverride : autoCompact)
    );
  }

  function syncRightSplitUi() {
    const rightOpen = replayProseOpen || replayLogOpen;
    const bothOpen = replayProseOpen && replayLogOpen;
    const barMode = isLogBarModeActive();

    replayStageSplit.classList.toggle('is-right-open', rightOpen);
    replayStageSplit.classList.toggle('is-prose-open', replayProseOpen);
    replayStageSplit.classList.toggle('is-log-open', replayLogOpen);
    replayStageSplit.classList.toggle('is-both-right', bothOpen);
    replayStageSplit.classList.toggle('is-log-collapsed', barMode);

    replayRightColumn.hidden = !rightOpen;
    replaySplitDivider.hidden = !rightOpen;
    replayProsePane.hidden = !replayProseOpen;
    if (!replayProseOpen) clearProseViews();
    replayLogPane.hidden = !replayLogOpen;
    replayLogPane.classList.toggle('is-bar-mode', barMode);
    replayVsplitDivider.hidden = !(bothOpen && !barMode);

    replayLogHead.hidden = barMode;
    replayLogList.hidden = barMode;
    replayLogCompactBar.hidden = !barMode;
    btnLogBarToggle.hidden = !bothOpen;

    replayProseBtn.setAttribute('aria-pressed', String(replayProseOpen));
    const proseTip = replayProseOpen
      ? (replayLogOpen ? '收起当帧同步正文（右栏恢复 100% 战况记录）' : '收起右侧同步正文（恢复全宽站位与坐标轴）')
      : (replayLogOpen ? '展开当帧同步正文（上 70% 同步正文 · 下 30% 战况记录）' : '展开当帧同步正文（左站位与坐标轴 · 右同步正文）');
    replayProseBtn.title = proseTip;
    replayProseBtn.setAttribute('aria-label', proseTip);

    replayLogBtn.setAttribute('aria-pressed', String(replayLogOpen));
    const logTip = replayLogOpen
      ? (replayProseOpen ? '收起战况记录栏（右栏仅展示当帧同步正文）' : '收起右侧多阶段战况记录栏（恢复全宽站位与坐标轴）')
      : '展开右侧多阶段战况记录栏';
    replayLogBtn.title = logTip;
    replayLogBtn.setAttribute('aria-label', logTip);

    btnScopeRound.setAttribute('aria-pressed', String(replayProseScope === 'round'));
    btnScopeFrame.setAttribute('aria-pressed', String(replayProseScope === 'frame'));
    btnLogScopeAll.setAttribute('aria-pressed', String(replayLogScope === 'all'));
    btnLogScopeRound.setAttribute('aria-pressed', String(replayLogScope === 'round'));
  }
  const syncProseSplitUi = syncRightSplitUi;

  function scrollLogListToActive(scrollMode) {
    if (!replayLogOpen || isLogBarModeActive() || scrollMode === 'none') return;
    hostWindow.requestAnimationFrame(() => {
      if (replayPanel.hidden || !replayLogOpen || isLogBarModeActive()) return;
      const activeEl = replayLogList.querySelector('.replay-log-item.is-active');
      if (!activeEl) return;
      if (scrollMode === 'stream-tail') {
        const bottomEdge = activeEl.offsetTop + activeEl.offsetHeight;
        if (bottomEdge > replayLogList.scrollTop + replayLogList.clientHeight - 8 || activeEl.offsetTop < replayLogList.scrollTop) {
          replayLogList.scrollTop = Math.max(0, bottomEdge - replayLogList.clientHeight + 14);
        }
        return;
      }
      const viewTop = replayLogList.scrollTop;
      const viewBottom = viewTop + replayLogList.clientHeight;
      const itemTop = activeEl.offsetTop;
      const itemBottom = itemTop + activeEl.offsetHeight;
      if (itemTop < viewTop + 12 || itemBottom > viewBottom - 12) {
        replayLogList.scrollTop = Math.max(0, itemTop - Math.max(12, (replayLogList.clientHeight - activeEl.offsetHeight) * 0.35));
      }
    });
  }

  const LOG_BEAUTIFY_SVGS = {
    wandSparkles: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m21.64 3.64-1.28-1.28a1.21 1.21 0 0 0-1.72 0L2.36 18.64a1.21 1.21 0 0 0 0 1.72l1.28 1.28a1.2 1.2 0 0 0 1.72 0L21.64 5.36a1.2 1.2 0 0 0 0-1.72Z"/><path d="m14 7 3 3"/><path d="M5 6v4M3 8h4M19 14v4M17 16h4"/></svg>',
    play: '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><polygon points="6.5 4.8 19 12 6.5 19.2"/></svg>',
    statusBurst: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 2.8 4.8 5.8v5.5c0 4.5 3 8 7.2 9.6 4.2-1.6 7.2-5.1 7.2-9.6V5.8Z"/><path d="m12 7.8 1.2 2.6 2.8.4-2 2 .5 2.8L12 14.2l-2.5 1.4.5-2.8-2-2 2.8-.4Z"/></svg>',
    envPin: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 21s-6.5-6.2-6.5-11.2a6.5 6.5 0 0 1 13 0C18.5 14.8 12 21 12 21Z"/><circle cx="12" cy="9.8" r="2.3"/></svg>',
    moveArrow: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2.5 12h2.2M7.4 12h2.2M12.3 12h8.4M16.6 7.6 21 12l-4.4 4.4"/></svg>',
    outcomeGold: '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="m12 2.5 2.7 6 6.5.6-4.9 4.3 1.5 6.4L12 16.4l-5.8 3.4 1.5-6.4-4.9-4.3 6.5-.6Z"/></svg>',
    outcomeGood: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 6 9 17l-5-5"/></svg>',
    outcomeAmber: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="8.5"/><path d="M12 3.5v17"/></svg>',
    outcomeBad: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M18 6 6 18M6 6l12 12"/></svg>',
  };

  function logCanonKey(raw) {
    return UnitAvatars.canonical(String(raw || '')).replace(/\s+/g, '');
  }

  function escapeRegexLiteral(str) {
    return String(str || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  }

  // 解析本场战斗中各参战单位的「自己(self) / 友方(ally) / 敌方(enemy)」身份映射（只读酒馆主角信息与校正站位绑定）
  function buildLogRelationDirectory(timeline) {
    const unitById = new Map();
    if (timeline && Array.isArray(timeline.frames)) {
      for (const f of timeline.frames) {
        for (const u of f.units || []) {
          const prev = unitById.get(u.id);
          unitById.set(u.id, prev ? { ...prev, ...u, faction: u.faction || prev.faction } : { ...u });
        }
      }
    }

    let boundSelfKey = '';
    const selfCandidateKeys = new Set();
    try {
      const stCtx = hostWindow?.SillyTavern?.getContext?.() || null;
      const chatId = stCtx && (typeof stCtx.getCurrentChatId === 'function' ? stCtx.getCurrentChatId() : stCtx.chatId);
      if (chatId != null) {
        const rawBindings = hostWindow?.localStorage?.getItem('dlc-combat-actor-bindings');
        const parsedBindings = rawBindings ? JSON.parse(rawBindings) : null;
        const chatBindings = parsedBindings?.[String(chatId)];
        if (chatBindings?.player?.name) {
          boundSelfKey = logCanonKey(chatBindings.player.name);
        }
      }
      if (stCtx?.name1) {
        const k = logCanonKey(stCtx.name1);
        if (k) selfCandidateKeys.add(k);
      }
      const getVarFn = typeof getVariables === 'function'
        ? getVariables
        : (window.TavernHelper?.getVariables || hostWindow?.TavernHelper?.getVariables);
      if (typeof getVarFn === 'function') {
        for (const arg of [{ type: 'message', message_id: -1 }, undefined]) {
          try {
            const v = arg ? getVarFn(arg) : getVarFn();
            const hero = v?.stat_data?.主角;
            if (hero && typeof hero === 'object') {
              for (const n of [hero.姓名, hero.名称]) {
                const k = logCanonKey(n);
                if (k) selfCandidateKeys.add(k);
              }
              break;
            }
          } catch (_) {}
        }
      }
    } catch (_) {}

    const allUnits = [...unitById.values()];
    const selfIds = new Set();

    if (boundSelfKey) {
      for (const u of allUnits) {
        const uk = logCanonKey(u.name);
        if (uk === boundSelfKey || AxisNames.base(uk) === AxisNames.base(boundSelfKey)) {
          selfIds.add(u.id);
        }
      }
    }
    if (!selfIds.size && selfCandidateKeys.size) {
      for (const u of allUnits) {
        const uk = logCanonKey(u.name);
        const ub = AxisNames.base(uk);
        if (selfCandidateKeys.has(uk) || (ub && selfCandidateKeys.has(ub))) {
          selfIds.add(u.id);
        }
      }
      // 兼容酒馆人设名仅写名而不含姓氏后缀（如“依沐朔珞”对应“依沐朔珞·星汐”）且唯一匹配的情形
      if (!selfIds.size) {
        for (const cand of selfCandidateKeys) {
          if (cand.length < 2) continue;
          const prefixHits = allUnits.filter(u => logCanonKey(u.name).startsWith(cand + '·'));
          if (prefixHits.length === 1) {
            selfIds.add(prefixHits[0].id);
            break;
          }
        }
      }
    }

    let playerFaction = 'blue';
    for (const id of selfIds) {
      const f = unitById.get(id)?.faction;
      if (f === 'blue' || f === 'red') {
        playerFaction = f;
        break;
      }
    }

    const roleById = new Map();
    const roleByName = new Map();
    const shortPrefixCandidates = new Map();

    for (const u of allUnits) {
      const role = selfIds.has(u.id)
        ? 'self'
        : u.faction === playerFaction
          ? 'ally'
          : (u.faction && u.faction !== playerFaction)
            ? 'enemy'
            : 'neutral';
      roleById.set(u.id, role);
      for (const variant of [u.fullName, u.name]) {
        const trimmed = String(variant || '').trim();
        if (trimmed && trimmed.length >= 2) {
          if (!roleByName.has(trimmed) || role !== 'neutral') {
            roleByName.set(trimmed, role);
          }
        }
      }
      const dotIdx = String(u.name || '').indexOf('·');
      if (dotIdx >= 2) {
        const shortName = u.name.slice(0, dotIdx).trim();
        if (!shortPrefixCandidates.has(shortName)) shortPrefixCandidates.set(shortName, []);
        shortPrefixCandidates.get(shortName).push(role);
      }
    }

    for (const [shortName, roles] of shortPrefixCandidates) {
      if (roles.length === 1 && !roleByName.has(shortName)) {
        roleByName.set(shortName, roles[0]);
      }
    }

    const sortedNames = [...roleByName.keys()].sort((a, b) => b.length - a.length);
    const unitAltSource = sortedNames.map(escapeRegexLiteral).join('|');

    function resolveUnitRoleByRawName(rawName) {
      const ck = logCanonKey(rawName);
      if (!ck) return 'neutral';
      for (const u of allUnits) {
        const uk = logCanonKey(u.name);
        if (uk === ck || AxisNames.base(uk) === AxisNames.base(ck)) {
          return roleById.get(u.id) || 'neutral';
        }
      }
      return 'neutral';
    }

    function resolveFrameActorRole(f) {
      if (!f) return 'neutral';
      if (Array.isArray(f.activeActorIds) && f.activeActorIds.length) {
        const r = roleById.get(f.activeActorIds[0]);
        if (r && r !== 'neutral') return r;
      }
      if (f.primaryStage?.actor) {
        return resolveUnitRoleByRawName(f.primaryStage.actor);
      }
      return 'neutral';
    }

    return { roleById, roleByName, unitAltSource, resolveUnitRoleByRawName, resolveFrameActorRole };
  }

  function makeSvgIconSpan(cls, svgHtml) {
    const s = make('span', cls);
    s.setAttribute('aria-hidden', 'true');
    s.innerHTML = svgHtml;
    return s;
  }

  function classifyOutcomeTone(rawInner) {
    const t = String(rawInner || '').replace(/^[（(\s]+|[)）\s]+$/g, '');
    if (/暴击|致命|大成功|精益求精|完胜/.test(t)) return { tone: 'gold', svg: LOG_BEAUTIFY_SVGS.outcomeGold };
    if (/未命中|失手|闪避|无效|失败|大失败|抵抗成功|豁免成功/.test(t)) return { tone: 'bad', svg: LOG_BEAUTIFY_SVGS.outcomeBad };
    if (/勉强|擦伤|偏斜|格挡|减半|部分有效|护盾抵消/.test(t)) return { tone: 'amber', svg: LOG_BEAUTIFY_SVGS.outcomeAmber };
    return { tone: 'good', svg: LOG_BEAUTIFY_SVGS.outcomeGood };
  }

  function renderBeautifiedStageTitle(container, f, relDir) {
    container.replaceChildren();
    const fullTitle = String(f?.title || '');
    const colonIdx = f?.primaryStage?.actor ? fullTitle.indexOf(':') : -1;
    if (colonIdx > 0) {
      const actorPart = fullTitle.slice(0, colonIdx).trim();
      const stagePart = fullTitle.slice(colonIdx);
      const actorRole = relDir.resolveFrameActorRole(f);
      const actorEl = make('span', 'log-unit-name', actorPart);
      actorEl.dataset.role = actorRole;
      MCNameBadge.decorate(actorEl);
      const restEl = make('span', 'log-stage-suffix', stagePart);
      MCNameBadge.decorate(restEl);
      container.append(actorEl, restEl);
      return;
    }
    container.textContent = fullTitle;
    MCNameBadge.decorate(container);
  }

  // 与正文正则美化（DLC1.7.9）及行动选择器（SkillTags / ResourceTag）完全同款的战况记录富文本着色器（保留 100% 原始 textContent）
  function renderBeautifiedLogText(container, rawText, relDir) {
    container.replaceChildren();
    const text = String(rawText || '');
    if (!text) return;

    const patternParts = [
      // 1. 攻击施放招式：施放「招式名」
      '(?<castVerb>施放)(?<castMove>「[^」\\n]+」)',
      // 2. 战术动作执行：使用「技能/道具」/ 执行「移动」
      '(?<execAll>(?:使用|释放|釋放|发动|發動|开启|開啟|激活|饮用|飲用|服用|投掷|投擲|展开|展開|吟唱|引导|引導|切换|切換|召唤|召喚|布置|架设|执行)「[^」\\n]+」)',
      // 3. 状态增删胶囊：+[霜滞] / -[流血解除]
      '(?<stDiff>[+-]\\[[^\\[\\]\\n]+\\])',
      // 4. 获得状态胶囊：获得[希望之盾]
      '(?<stGrantPrefix>获得(?:状态|狀態)?\\s*)(?<stGrantTag>[\\[【][^\\]】\\n]+[\\]】])',
      // 5. 场地持续环境/区域真名高亮
      '(?<envPrefix>(?:持续性环境|持續性環境|持续性区域|持續性區域)\\s*[（(])(?<envName>[^,，）)\\n]+)',
      // 6. HP / MP / SP 资源色块（含恢复/扣减/±0/剩余/比例）
      '\\b(?<resKind>HP|MP|SP)(?<resVal>\\s*(?:[+-±]\\s*\\d+(?:\\.\\d+)?|[\\[【]?\\s*\\d+(?:\\.\\d+)?(?:\\s*\\/\\s*\\d+(?:\\.\\d+)?)?(?:\\s*[（(]\\s*\\d+(?:\\.\\d+)?\\s*%[)）])?\\s*[\\]】]?))(?![\\d./])',
      // 7. 站位移动胶囊：一维 位置 1→2 及二维 位置(2, 2)→(6, 4)
      '(?<posMove>位置\\s*(?:[（(]\\s*[+-]?\\d+\\s*[,，]\\s*[+-]?\\d+\\s*[)）]\\s*(?:->|→)\\s*[（(]\\s*[+-]?\\d+\\s*[,，]\\s*[+-]?\\d+\\s*[)）]|[+-]?\\d+\\s*(?:->|→)\\s*[+-]?\\d+))',
      // 7b. 轨迹摘要胶囊：轨迹: 自由 (2,2)→(2,4)→(6,4) ...
      '(?<trajLog>(?:轨迹|軌跡)\\s*[:：]\\s*(?:直线|直線|自由|无|無)[^·\\n]*)',
      // 8. 覆盖区间坐标高亮：覆盖区间[0, 8]
      '(?<covPrefix>覆[盖蓋][区區][间間]\\s*)(?<covVal>\\[[+-]?\\d+\\s*[,，~～]\\s*[+-]?\\d+\\](?:\\s*∪\\s*\\[[+-]?\\d+\\s*[,，~～]\\s*[+-]?\\d+\\])*)',
      // 9. 命中与检定结果胶囊：（有效）/（勉强）/（平暴击）/（未命中）
      '(?<outcome>[（(]\\s*(?:平?暴击|致命一击|大成功|精益求精|完胜|有效|命中|成功|胜利|逃跑成功|勉强|擦伤|偏斜|格挡|减半|部分有效|护盾抵消[^)）\\n]*|未命中|失手|闪避|无效|失败|大失败|逃跑失败|抵抗成功|豁免成功)\\s*[)）])',
    ];
    if (relDir?.unitAltSource) {
      patternParts.push(`(?<unitName>${relDir.unitAltSource})`);
    }
    patternParts.push(
      // 11. 五维属性与检定词：精神检定+4 / 力量 / 敏捷 / 体质 / 智力 / 精神
      '(?<statTerm>(?:力量|敏捷|体质|智力|精神)(?:检定\\s*[+-]?\\d+)?)',
      // 12. 距离层次词：贴身 / 近程 / 中程 / 远程 / 超距
      '(?<distTier>(?:贴身|近程|中程|远程|超视距|超距)(?:\\s*[（(][^()（）\\n]*[)）])?)',
      // 13. 子句分隔圆点
      '(?<sepDot>\\s+·\\s+)'
    );

    const tokenRe = new RegExp(patternParts.join('|'), 'g');
    const frag = hostDocument.createDocumentFragment();
    let lastIdx = 0;

    const appendPlain = slice => {
      if (!slice) return;
      const span = hostDocument.createElement('span');
      span.textContent = slice;
      MCNameBadge.decorate(span);
      while (span.firstChild) frag.append(span.firstChild);
    };

    for (const m of text.matchAll(tokenRe)) {
      if (m.index > lastIdx) {
        appendPlain(text.slice(lastIdx, m.index));
      }
      const g = m.groups || {};

      if (g.castVerb) {
        appendPlain(g.castVerb);
        const innerMove = g.castMove.slice(1, -1);
        const chip = make('span', 'log-chip tone-violet');
        chip.append(
          makeSvgIconSpan('log-chip-icon', LOG_BEAUTIFY_SVGS.wandSparkles),
          make('span', 'log-raw-punct', '「'),
          hostDocument.createTextNode(innerMove),
          make('span', 'log-raw-punct', '」')
        );
        frag.append(chip);
      } else if (g.execAll) {
        const isEscape = /逃跑/.test(g.execAll);
        const brIdx = g.execAll.indexOf('「');
        const verbPart = brIdx > 0 ? g.execAll.slice(0, brIdx) : '';
        const namePart = brIdx > 0 ? g.execAll.slice(brIdx + 1, -1) : g.execAll;
        const chip = make('span', 'log-chip ' + (isEscape ? 'tone-amber' : 'tone-slate'));
        chip.append(makeSvgIconSpan('log-chip-icon', LOG_BEAUTIFY_SVGS.play));
        if (verbPart) {
          chip.append(
            hostDocument.createTextNode(verbPart),
            make('span', 'log-raw-punct is-space-after', '「'),
            hostDocument.createTextNode(namePart),
            make('span', 'log-raw-punct', '」')
          );
        } else {
          chip.append(hostDocument.createTextNode(g.execAll));
        }
        frag.append(chip);
      } else if (g.stDiff) {
        const isAdd = g.stDiff.startsWith('+');
        const sign = g.stDiff[0];
        const stInner = g.stDiff.slice(2, -1);
        const chip = make('span', 'log-status-chip ' + (isAdd ? 'is-add' : 'is-rem'));
        chip.append(
          makeSvgIconSpan('log-chip-icon', LOG_BEAUTIFY_SVGS.statusBurst),
          hostDocument.createTextNode(sign),
          make('span', 'log-raw-punct', '['),
          hostDocument.createTextNode(stInner),
          make('span', 'log-raw-punct', ']')
        );
        frag.append(chip);
      } else if (g.stGrantPrefix) {
        appendPlain(g.stGrantPrefix);
        const openBr = g.stGrantTag[0];
        const closeBr = g.stGrantTag[g.stGrantTag.length - 1];
        const stInner = g.stGrantTag.slice(1, -1);
        const chip = make('span', 'log-status-chip');
        chip.append(
          makeSvgIconSpan('log-chip-icon', LOG_BEAUTIFY_SVGS.statusBurst),
          make('span', 'log-raw-punct', openBr),
          hostDocument.createTextNode(stInner),
          make('span', 'log-raw-punct', closeBr)
        );
        frag.append(chip);
      } else if (g.envPrefix) {
        appendPlain(g.envPrefix);
        const chip = make('span', 'log-chip tone-blue');
        chip.append(makeSvgIconSpan('log-chip-icon', LOG_BEAUTIFY_SVGS.envPin), hostDocument.createTextNode(g.envName));
        frag.append(chip);
      } else if (g.resKind) {
        const kind = g.resKind.toUpperCase();
        const rawV = g.resVal;
        const trimmedV = rawV.trim();
        const isGain = trimmedV.startsWith('+');
        const isZero = trimmedV.startsWith('±0') || /^[+-]?0(?:\.0+)?$/.test(trimmedV);
        const cls = `log-res-chip is-${kind.toLowerCase()}${isGain ? ' is-gain' : isZero ? ' is-zero' : ''}`;
        const chip = make('span', cls);
        chip.append(makeSvgIconSpan('log-res-icon', REPLAY_RES_SVGS[kind]), hostDocument.createTextNode(g.resKind + g.resVal));
        frag.append(chip);
      } else if (g.posMove) {
        const chip = make('span', 'log-chip tone-violet');
        chip.append(makeSvgIconSpan('log-chip-icon', LOG_BEAUTIFY_SVGS.moveArrow), hostDocument.createTextNode(g.posMove));
        frag.append(chip);
      } else if (g.trajLog) {
        const isBad = /超出|阻挡|阻擋|受阻|撞停|无法绕行/.test(g.trajLog);
        const isNone = /(?:轨迹|軌跡)\s*[:：]\s*(?:无|無)/.test(g.trajLog);
        const chip = make('span', 'log-chip ' + (isBad ? 'tone-red' : isNone ? 'tone-violet' : 'tone-teal'));
        chip.append(makeSvgIconSpan('log-chip-icon', LOG_BEAUTIFY_SVGS.moveArrow), hostDocument.createTextNode(g.trajLog));
        frag.append(chip);
      } else if (g.covPrefix) {
        appendPlain(g.covPrefix);
        frag.append(make('span', 'log-coord-chip', g.covVal));
      } else if (g.outcome) {
        const info = classifyOutcomeTone(g.outcome);
        const chip = make('span', `log-outcome tone-${info.tone}`);
        chip.append(makeSvgIconSpan('log-chip-icon', info.svg), hostDocument.createTextNode(g.outcome));
        frag.append(chip);
      } else if (g.unitName) {
        const role = relDir.roleByName.get(g.unitName) || relDir.resolveUnitRoleByRawName(g.unitName);
        const uSpan = make('span', 'log-unit-name', g.unitName);
        uSpan.dataset.role = role;
        MCNameBadge.decorate(uSpan);
        frag.append(uSpan);
      } else if (g.statTerm) {
        const keyChar = g.statTerm[0];
        const attrKey = ({ 力: '力', 敏: '敏', 体: '体', 智: '智', 精: '精' })[keyChar];
        const spec = attrKey ? REPLAY_FA_ATTR_ICONS[attrKey] : null;
        if (spec) {
          const stSpan = make('span', `log-stat-inline is-${spec.tone}`);
          stSpan.append(
            makeSvgIconSpan('log-stat-icon', `<svg viewBox="${spec.viewBox}" fill="currentColor" aria-hidden="true"><path d="${spec.path}"/></svg>`),
            hostDocument.createTextNode(g.statTerm)
          );
          frag.append(stSpan);
        } else {
          appendPlain(g.statTerm);
        }
      } else if (g.distTier) {
        const tierWord = (g.distTier.match(/^(贴身|近程|中程|远程|超视距|超距)/) || [])[1] || '';
        const tSpan = make('span', 'log-tier-inline', g.distTier);
        tSpan.dataset.tier = tierWord === '超视距' ? '超距' : tierWord;
        frag.append(tSpan);
      } else if (g.sepDot) {
        frag.append(make('span', 'log-sep-dot', g.sepDot));
      } else {
        appendPlain(m[0]);
      }

      lastIdx = m.index + m[0].length;
    }

    if (lastIdx < text.length) {
      appendPlain(text.slice(lastIdx));
    }
    container.append(frag);
  }

  function renderReplayLog(frame, { scrollMode = 'center' } = {}) {
    if (!replayLogOpen) return;
    replayLogList.replaceChildren();

    if (!frame || !replayTimeline || !replayTimeline.frames.length) {
      delete replayLogCompactBar.dataset.actorRole;
      replayLogCountTag.textContent = liveGenPhase === 'waiting' ? '等待输出' : '等待阶段';
      replayLogCompactStep.textContent = '实况待命';
      replayLogCompactIcon.replaceChildren();
      replayLogCompactText.textContent = liveGenPhase === 'waiting'
        ? '请求已提交，等待下一条回复开始输出…'
        : '下一条回复正在输出，首个 <action_info> 阶段到达后自动载入记录…';
      const emptyMsg = liveGenPhase === 'waiting'
        ? '⏳ 请求已提交，等待下一条回复开始输出…'
        : isLiveStreaming
          ? '✦ 下一条回复已开始输出，首个 <action_info> 阶段到达后自动持续记录各阶段摘要…'
          : '暂无阶段记录';
      replayLogList.append(make('div', 'replay-log-empty', emptyMsg));
      return;
    }

    const total = replayTimeline.frames.length;
    const relDir = buildLogRelationDirectory(replayTimeline);
    replayLogCountTag.textContent = `步 ${replayCursor + 1} / ${total}`;

    // 同步更新单行底栏视图（同样套用三色竖线与富文本色块美化）
    const activeActorRole = relDir.resolveFrameActorRole(frame);
    replayLogCompactBar.dataset.actorRole = activeActorRole;
    replayLogCompactStep.textContent = `[${replayCursor + 1}/${total}]`;
    replayLogCompactIcon.replaceChildren(createStageIcon(frame.primaryStage));
    renderBeautifiedLogText(replayLogCompactText, frame.headline, relDir);
    replayLogCompactBar.title = `当前：${frame.roundTitle} · ${frame.title} — ${frame.headline}\n（点击展开多阶段战况记录列表）`;

    const displayFrames = replayLogScope === 'round'
      ? replayTimeline.frames.filter(f => f.roundKey === frame.roundKey)
      : replayTimeline.frames;

    let lastRoundKey = '';
    for (const f of displayFrames) {
      if (replayLogScope === 'all' && f.roundKey !== lastRoundKey) {
        lastRoundKey = f.roundKey;
        const sep = make('div', 'replay-log-round-sep' + (f.roundKey === frame.roundKey ? ' is-current-round' : ''));
        sep.append(make('span', 'replay-log-round-label', f.roundTitle || '阶段记录'));
        replayLogList.append(sep);
      }

      const isActive = f.index === replayCursor;
      const actorRole = relDir.resolveFrameActorRole(f);
      const relCls = isActive ? ' is-active' : f.index < replayCursor ? ' is-past' : ' is-future';
      const item = make('button', 'replay-log-item' + relCls);
      item.type = 'button';
      item.dataset.frameIndex = String(f.index);
      item.dataset.actorRole = actorRole;
      item.setAttribute('aria-current', String(isActive));

      const itemHead = make('div', 'replay-log-item-head');
      const stepNum = make('span', 'replay-log-step-num', `#${f.index + 1}`);
      const iconNode = createStageIcon(f.primaryStage);
      const stageTitle = make('span', 'replay-log-stage-title');
      renderBeautifiedStageTitle(stageTitle, f, relDir);
      itemHead.append(stepNum, iconNode, stageTitle);

      if (f.stages && f.stages.length > 1) {
        itemHead.append(make('span', 'replay-log-merged-tag', f.stages.map(s => s.baseTitle).join('+')));
      }
      if (isLiveStreaming && f.index === total - 1 && liveGenPhase === 'streaming') {
        itemHead.append(make('span', 'replay-log-live-tag', '实况'));
      }

      const itemBody = make('div', 'replay-log-item-body');
      renderBeautifiedLogText(itemBody, f.headline, relDir);

      item.append(itemHead, itemBody);
      item.title = isActive ? '当前所处阶段' : `点击跳转至「${f.roundTitle} · ${f.title}」（步 ${f.index + 1}/${total}）`;
      item.addEventListener('click', () => {
        if (f.index !== replayCursor) {
          stopReplayTimer();
          goToReplayFrame(f.index);
        }
      });

      replayLogList.append(item);
    }

    scrollLogListToActive(scrollMode);
  }

  function syncLiveBadgeUi() {
    syncActionPickerUi();
    if (liveGenPhase === 'idle') {
      replayLiveBtn.hidden = true;
      return;
    }
    replayLiveBtn.hidden = false;
    replayLiveBtn.className = 'replay-head-btn replay-live-btn';
    if (liveGenPhase === 'waiting') {
      replayLiveBtn.classList.add('is-waiting');
      replayLiveLabel.textContent = '等待下一条输出…';
      replayLiveBtn.title = '请求已发出，正在等待下一条回复开始输出第一个字…';
    } else if (liveGenPhase === 'thinking') {
      replayLiveBtn.classList.add('is-thinking');
      replayLiveLabel.textContent = !liveFollowLocked ? '下一条思考中 · 回到实况' : '下一条已开始 · 思考中';
      replayLiveBtn.title = '下一条回复已经开始输出（当前处于思维链推演阶段）';
    } else {
      replayLiveBtn.classList.add(liveFollowLocked ? 'is-following' : 'is-paused-follow');
      replayLiveLabel.textContent = liveFollowLocked ? '下一条输出中 · 跟播' : '下一条输出中 · 回到实况';
      replayLiveBtn.title = liveFollowLocked
        ? '下一条回复正在流式输出并实时跟播最新阶段（点击可暂时锁定当前帧以便回看）'
        : '下一条回复仍在后台流式输出，点击立即跳回最新实况帧并恢复跟播';
    }
  }

  function scrollProseBodyToTarget(scrollMode) {
    if (!replayProseOpen || scrollMode === 'none') return;
    hostWindow.requestAnimationFrame(() => {
      if (replayPanel.hidden || !replayProseOpen) return;
      if (scrollMode === 'stream-tail') {
        if (!lastProseAutoScrollLock) return;
        const thinkingCard = replayProseBody.querySelector('.replay-cot-details[data-state="thinking"][open]');
        const actives = replayProseBody.querySelectorAll('.replay-prose-seg.is-active');
        const lastActive = thinkingCard || actives[actives.length - 1] || replayProseBody.lastElementChild;
        if (!lastActive) return;
        const bottomEdge = lastActive.offsetTop + lastActive.offsetHeight;
        const desired = Math.max(0, bottomEdge - replayProseBody.clientHeight + 22);
        replayProseBody.scrollTop = desired;
        return;
      }
      const firstSeg = replayProseBody.querySelector('.replay-prose-seg');
      const firstActive = replayProseBody.querySelector('.replay-prose-seg.is-active');
      if (!firstActive) return;
      if (firstActive === firstSeg && firstActive.offsetTop <= 130 && !replayProseBody.querySelector('.replay-cot-details[open]')) {
        replayProseBody.scrollTop = 0;
        return;
      }
      const desired = Math.max(0, firstActive.offsetTop - Math.max(10, (replayProseBody.clientHeight - firstActive.offsetHeight) * 0.28));
      replayProseBody.scrollTop = desired;
    });
  }

  function computeProseStateBadge(frame) {
    if (liveGenPhase === 'waiting') {
      return { cls: ' is-waiting', text: '⏳ 等待下一条回复开始输出…' };
    }
    if (liveGenPhase === 'thinking' || (isLiveStreaming && replayTimeline?.hasActiveThinking)) {
      const chars = streamBaseline.currentChars > 0 ? ` · ${streamBaseline.currentChars}字` : '';
      return { cls: ' is-thinking', text: `✦ 下一条已开始输出 · 思考推演中${chars}` };
    }
    if (liveGenPhase === 'streaming') {
      const chars = streamBaseline.currentChars > 0 ? ` · ${streamBaseline.currentChars}字` : '';
      return { cls: ' is-streaming', text: `● 下一条正在输出${chars}` };
    }
    if (justFinishedMsgId !== null && frame && frame.primaryStage.messageId === justFinishedMsgId) {
      return { cls: ' is-finished', text: `✓ 本条回复输出完毕 · ${frame.roundTitle || ''}`.replace(/ · $/, '') };
    }
    return { cls: '', text: frame?.roundTitle || '正文同步' };
  }

  function renderReplayProse(frame, { scrollMode = 'center' } = {}) {
    if (!replayProseOpen) return;
    snapshotOpenCotScrollStates();
    const nextProse = [];

    const badgeInfo = computeProseStateBadge(frame);
    replayProseStateTag.className = 'replay-prose-state-tag' + badgeInfo.cls;
    replayProseStateTag.textContent = badgeInfo.text;

    if (!frame || !replayTimeline) {
      syncProseChildren([make('div', 'replay-prose-empty', '暂无可展示的同步正文')]);
      syncCotToggleButtonUi();
      return;
    }

    // 1. 收集当前视图所属的思维链卡片（支持同回合跨多楼层及「仅当帧」精准过滤）
    const primaryCots = [];
    const seenCotIds = new Set();
    const addPrimaryCot = rec => {
      if (!rec || seenCotIds.has(rec.messageId)) return;
      seenCotIds.add(rec.messageId);
      primaryCots.push(rec);
    };
    if (replayProseScope === 'frame') {
      const msgCot = replayTimeline.cotByMessage?.get(frame.primaryStage.messageId);
      if (msgCot) addPrimaryCot(msgCot);
      else for (const rec of replayTimeline.cotByRound?.get(frame.roundKey) || []) addPrimaryCot(rec);
    } else {
      for (const rec of replayTimeline.cotByRound?.get(frame.roundKey) || []) addPrimaryCot(rec);
      const msgCot = replayTimeline.cotByMessage?.get(frame.primaryStage.messageId);
      if (msgCot) addPrimaryCot(msgCot);
    }

    for (const cotRec of primaryCots) {
      const sub = primaryCots.length > 1 ? `思维推演 · #${cotRec.messageId}` : `${frame.roundTitle || '本回合'} · 思维推演`;
      nextProse.push(createCotCodexCard(cotRec, { subtitle: sub }));
    }

    const activeItems = frame.proseItems || [];
    const activeRoleMap = new Map(activeItems.map(it => [it.seg.id, it.role]));

    let displaySegs = [];
    if (replayProseScope === 'frame') {
      displaySegs = activeItems.map(it => it.seg);
    } else {
      const roundList = replayTimeline.proseByRound?.get(frame.roundKey) || [];
      const seen = new Set();
      for (const seg of roundList) {
        seen.add(seg.id);
        displaySegs.push(seg);
      }
      for (const it of activeItems) {
        if (!seen.has(it.seg.id)) {
          seen.add(it.seg.id);
          displaySegs.push(it.seg);
        }
      }
    }

    const isWaitingNext = liveGenPhase === 'waiting';
    const isThinkingNow = liveGenPhase === 'thinking' || !!(isLiveStreaming && replayTimeline?.hasActiveThinking);
    const trailingCot = replayTimeline.liveTrailingCot && !seenCotIds.has(replayTimeline.liveTrailingCot.messageId)
      ? replayTimeline.liveTrailingCot
      : null;

    const ROLE_LABELS = {
      lead: '先导描写',
      aftermath: '战果余波',
      tail: isLiveStreaming ? '实况续写' : '回合尾声',
    };

    if (displaySegs.length) {
      for (const seg of displaySegs) {
        const isActive = activeRoleMap.has(seg.id);
        const relClass = isActive
          ? ' is-active'
          : seg.primaryFrameIndex < frame.index
            ? ' is-past'
            : ' is-future';
        const metaRow = make('div', 'replay-prose-seg-meta');
        const stageSpan = make('span', '', `✦ ${seg.stageLabel}`);
        MCNameBadge.decorate(stageSpan);
        metaRow.append(stageSpan);

        const role = activeRoleMap.get(seg.id);
        if (isActive && role && ROLE_LABELS[role]) {
          metaRow.append(make('span', 'replay-prose-role-tag', ROLE_LABELS[role]));
        }
        const view = reusableProseView(seg);
        const segCard = view?.card || make('article');
        segCard.dataset.segId = seg.id;
        segCard.className = 'replay-prose-seg' + relClass;
        segCard.title = isActive ? '当前阶段对应正文' : `点击跳转到「${seg.stageLabel}」`;
        nextProse.push(segCard);
        if (view) {
          metaRow.append(view.button);
          segCard.firstElementChild.replaceWith(metaRow);
          continue;
        }
        segCard.append(metaRow);

        const isStreamingSeg = Boolean(isLiveStreaming && seg.isLiveTail);
        const localDrawer = createLocalThoughtDrawer(seg, isStreamingSeg);
        if (localDrawer) segCard.append(localDrawer);

        if (seg.text) {
          renderSanitizedProseHtml(segCard, seg.text, {
            showCaret: isStreamingSeg && liveGenPhase === 'streaming',
          });
        }

        if (seg.interactiveHtml && !isStreamingSeg) installProseView(seg, segCard, metaRow);
        segCard.addEventListener('click', e => {
          if (e.target?.closest?.('details,summary,a,button,iframe')) return;
          if (typeof seg.primaryFrameIndex === 'number' && seg.primaryFrameIndex !== replayCursor) {
            stopReplayTimer();
            goToReplayFrame(seg.primaryFrameIndex);
          }
        });

      }
    } else if (!isWaitingNext && !isThinkingNow && !trailingCot) {
      const fallback = make('div', 'replay-prose-empty');
      fallback.append(
        make('div', '', `「${frame.roundTitle} · ${frame.title}」未附带独立叙事段落`),
        make('div', '', `当步摘要：${frame.headline}`)
      );
      nextProse.push(fallback);
    }

    // 2. 若已提交下一回合行动且新回复正在流式输出思维链（尚未产出首个 <action_info>），在底部直接挂载新回复的实况思维链卡片！
    if (trailingCot && (frame.index >= replayTimeline.frames.length - 1 || trailingCot.state === 'thinking')) {
      nextProse.push(createCotCodexCard(trailingCot, { subtitle: '下一条回复 · 思维推演' }));
    }

    if (isWaitingNext) {
      nextProse.push(make('div', 'replay-prose-waiting-banner', '⏳ 已发送行动，正在等待下一条回复开始输出…'));
    } else if (isThinkingNow && !primaryCots.some(c => c.state === 'thinking') && (!trailingCot || trailingCot.state !== 'thinking')) {
      nextProse.push(make('div', 'replay-prose-thinking-banner', '✦ 下一条回复已开始输出，正在推演阶段行动与数值结算…'));
    }

    syncProseChildren(nextProse);
    syncCotToggleButtonUi();
    scrollProseBodyToTarget(scrollMode);
  }

  function syncBackdropUi() {
    replayPanel.classList.toggle('vitals-backdrop-soft', replayBackdropMode === 'soft');
    replayPanel.classList.toggle('vitals-backdrop-off', replayBackdropMode === 'off');
    const info = BACKDROP_MODES.find(m => m.id === replayBackdropMode) || BACKDROP_MODES[0];
    replayBackdropBtn.textContent = info.label;
    replayBackdropBtn.title = info.tip;
    replayBackdropBtn.setAttribute('aria-pressed', String(replayBackdropMode !== 'off'));
  }

  function syncFollowUi() {
    replayFollowBtn.setAttribute('aria-pressed', String(replayFollowChat));
  }

  function syncModeButtons() {
    btnGranStage.setAttribute('aria-pressed', String(replayGranularity === 'stage'));
    btnGranRound.setAttribute('aria-pressed', String(replayGranularity === 'round'));
    for (const b of speedBtns) {
      b.setAttribute('aria-pressed', String(b.dataset.speed === replaySpeedId));
    }
    const isPlaying = replayPlayState === 'forward';
    const isReversing = replayPlayState === 'reverse';
    btnAutoPlay.classList.toggle('is-active', isPlaying);
    btnAutoPlay.innerHTML = (isPlaying ? REPLAY_ICONS.pause : REPLAY_ICONS.forwardPlay) + `<span>${isPlaying ? '暂停' : '播放'}</span>`;
    btnAutoReverse.classList.toggle('is-active', isReversing);
    btnAutoReverse.innerHTML = (isReversing ? REPLAY_ICONS.pause : REPLAY_ICONS.reversePlay) + `<span>${isReversing ? '暂停' : '倒放'}</span>`;
  }

  function stopReplayTimer() {
    if (replayTimer) {
      hostWindow.clearInterval(replayTimer);
      replayTimer = null;
    }
    if (replayPlayState !== 'paused') {
      replayPlayState = 'paused';
      syncModeButtons();
    }
  }

  function currentSpeedMs() {
    return (SPEED_PRESETS.find(s => s.id === replaySpeedId) || SPEED_PRESETS[1]).ms;
  }

  function nextRoundFrameIndex(fromIdx) {
    if (!replayTimeline?.roundAnchors.length) return fromIdx;
    for (const a of replayTimeline.roundAnchors) {
      if (a.frameIndex > fromIdx) return a.frameIndex;
    }
    return fromIdx;
  }

  function prevRoundFrameIndex(fromIdx) {
    if (!replayTimeline?.roundAnchors.length) return 0;
    for (let i = replayTimeline.roundAnchors.length - 1; i >= 0; i--) {
      if (replayTimeline.roundAnchors[i].frameIndex < fromIdx) {
        return replayTimeline.roundAnchors[i].frameIndex;
      }
    }
    return 0;
  }

  function stepReplayTick() {
    if (!replayTimeline || !replayTimeline.frames.length) {
      stopReplayTimer();
      return;
    }
    const total = replayTimeline.frames.length;
    if (replayPlayState === 'forward') {
      const nextIdx = replayGranularity === 'round'
        ? nextRoundFrameIndex(replayCursor)
        : Math.min(total - 1, replayCursor + 1);
      if (nextIdx === replayCursor) {
        stopReplayTimer();
        setStatus('战况回放已到达最后一帧');
        return;
      }
      goToReplayFrame(nextIdx, { fromTimer: true });
      if (nextIdx >= total - 1 || (replayGranularity === 'round' && nextRoundFrameIndex(nextIdx) === nextIdx)) {
        stopReplayTimer();
      }
    } else if (replayPlayState === 'reverse') {
      const prevIdx = replayGranularity === 'round'
        ? prevRoundFrameIndex(replayCursor)
        : Math.max(0, replayCursor - 1);
      if (prevIdx === replayCursor) {
        stopReplayTimer();
        setStatus('战况回放已倒回到起始帧');
        return;
      }
      goToReplayFrame(prevIdx, { fromTimer: true });
      if (prevIdx <= 0) {
        stopReplayTimer();
      }
    }
  }

  function startReplayTimer(direction) {
    if (!replayTimeline || !replayTimeline.frames.length) return;
    if (replayTimer) {
      hostWindow.clearInterval(replayTimer);
      replayTimer = null;
    }
    const total = replayTimeline.frames.length;
    if (direction === 'forward' && replayCursor >= total - 1) {
      const startIdx = replayGranularity === 'round' && replayTimeline.roundAnchors.length
        ? replayTimeline.roundAnchors[0].frameIndex
        : 0;
      goToReplayFrame(startIdx, { fromTimer: true });
    } else if (direction === 'reverse' && replayCursor <= 0) {
      goToReplayFrame(total - 1, { fromTimer: true });
    }
    replayPlayState = direction;
    syncModeButtons();
    replayTimer = hostWindow.setInterval(stepReplayTick, currentSpeedMs());
  }

  function togglePlayDirection(direction) {
    if (replayPlayState === direction) {
      stopReplayTimer();
    } else {
      startReplayTimer(direction);
    }
  }

  function calibrateBackdropImage(backdropNode, imgNode) {
    const w = imgNode.naturalWidth || 0, h = imgNode.naturalHeight || 0;
    if (!w || !h) return;
    const aspect = h / w;
    if (aspect <= 0.92) {
      backdropNode.style.setProperty('--vb-width', '76%');
      backdropNode.style.setProperty('--vb-max-px', '250px');
      backdropNode.style.setProperty('--vb-pos', '55% 32%');
    } else if (aspect <= 1.22) {
      backdropNode.style.setProperty('--vb-width', '65%');
      backdropNode.style.setProperty('--vb-max-px', '205px');
      backdropNode.style.setProperty('--vb-pos', '52% 24%');
    } else if (aspect <= 1.78) {
      backdropNode.style.setProperty('--vb-width', '68%');
      backdropNode.style.setProperty('--vb-max-px', '194px');
      backdropNode.style.setProperty('--vb-pos', '54% 16%');
    } else {
      backdropNode.style.setProperty('--vb-width', '63%');
      backdropNode.style.setProperty('--vb-max-px', '184px');
      backdropNode.style.setProperty('--vb-pos', '54% 10%');
    }
  }

  function syncCardBackdrop(card) {
    const srcImg = card.querySelector('.vitals-avatar-slot img');
    const url = srcImg?.getAttribute('src') || '';
    let backdrop = card.querySelector(':scope > .vitals-card-backdrop');
    if (!url) {
      if (backdrop) backdrop.remove();
      card.classList.remove('has-backdrop');
      return;
    }
    if (!backdrop) {
      backdrop = make('div', 'vitals-card-backdrop');
      backdrop.setAttribute('aria-hidden', 'true');
      const washImg = make('img', 'vitals-backdrop-wash');
      washImg.alt = '';
      washImg.decoding = 'async';
      washImg.referrerPolicy = 'no-referrer';
      const bgImg = make('img', 'vitals-backdrop-img');
      bgImg.alt = '';
      bgImg.decoding = 'async';
      bgImg.referrerPolicy = 'no-referrer';
      bgImg.addEventListener('load', () => calibrateBackdropImage(backdrop, bgImg));
      bgImg.addEventListener('error', () => {
        backdrop.remove();
        card.classList.remove('has-backdrop');
      }, { once: true });
      backdrop.append(washImg, bgImg);
      card.insertBefore(backdrop, card.firstChild);
    }
    card.classList.add('has-backdrop');
    const washImg = backdrop.querySelector('.vitals-backdrop-wash');
    const bgImg = backdrop.querySelector('.vitals-backdrop-img');
    if (washImg && washImg.getAttribute('src') !== url) washImg.setAttribute('src', url);
    if (bgImg && bgImg.getAttribute('src') !== url) bgImg.setAttribute('src', url);
    if (bgImg?.complete && bgImg.naturalWidth > 0) calibrateBackdropImage(backdrop, bgImg);
  }

  function attachReplayBackdrops(container) {
    for (const card of container.querySelectorAll('.vitals-unit-card')) {
      syncCardBackdrop(card);
      const slot = card.querySelector('.vitals-avatar-slot');
      if (slot && !slot._vbObserved) {
        slot._vbObserved = true;
        const obs = new hostWindow.MutationObserver(() => syncCardBackdrop(card));
        obs.observe(slot, { childList: true, subtree: true, attributes: true, attributeFilter: ['src'] });
      }
    }
  }

  function miniToneClass(kind, res) {
    if (!res || res.symbolic) return ' is-unknown';
    if (res.max <= 0) return ' is-neutral';
    if (res.current <= 0) return ' is-empty';
    if (kind === 'HP' && res.pct <= 30) return ' is-critical';
    if (res.pct <= ({ HP: 50, MP: 35, SP: 35 })[kind]) return ' is-low';
    return '';
  }

  function renderReplayAxis(frame) {
    activeAxisResizeObserver?.disconnect();
    activeAxisResizeObserver = null;
    activeOutsideWheelCleanup?.();
    activeOutsideWheelCleanup = null;
    activeReplayRelayout2D = null;
    const prevScrollNode = replayAxisMount.querySelector('.axis-scroll');
    const prevScrollTop = prevScrollNode ? prevScrollNode.scrollTop : 0;
    if (prevScrollNode) lastAxisScrollLeft = prevScrollNode.scrollLeft;
    replayAxisMount.replaceChildren();

    if (frame.is2D) {
      const axisUnits2D = frame.units
        .filter(u => u.onAxis && BattleReplayEngine.parseCoord2D(u.position))
        .sort((a, b) => {
          const ca = BattleReplayEngine.parseCoord2D(a.position), cb = BattleReplayEngine.parseCoord2D(b.position);
          return ca.x - cb.x || ca.y - cb.y || a.order - b.order;
        });
      if (!axisUnits2D.length) {
        const emptyBox = make('div', 'battle-axis');
        const meta = make('div', 'axis-meta');
        meta.append(make('span', 'axis-caption', frame.axisCaption || '当前态势'), make('span', 'axis-bounds', '本阶段暂无二维坐标数据'));
        emptyBox.append(meta);
        replayAxisMount.append(emptyBox);
        return;
      }
      renderReplayAxis2D(frame, axisUnits2D, prevScrollTop);
      return;
    }

    const axisUnits = frame.units
      .filter(u => u.onAxis && Number.isSafeInteger(u.position))
      .sort((a, b) => a.position - b.position || a.order - b.order);

    if (!axisUnits.length) {
      const emptyBox = make('div', 'battle-axis');
      const meta = make('div', 'axis-meta');
      meta.append(make('span', 'axis-caption', frame.axisCaption || '当前态势'), make('span', 'axis-bounds', '本阶段暂无位置轴数据'));
      emptyBox.append(meta);
      replayAxisMount.append(emptyBox);
      return;
    }

    const positions = axisUnits.map(u => u.position);
    const rangeEdges = (frame.ranges || []).flatMap(r => r.intervals.flat());
    const min = frame.bounds ? Math.min(frame.bounds.min, ...positions) : Math.min(...positions, ...rangeEdges);
    const max = frame.bounds ? Math.max(frame.bounds.max, ...positions) : Math.max(...positions, ...rangeEdges);
    const count = Math.min(201, Math.max(1, max - min + 1));

    const axisRoot = make('div', 'battle-axis');
    const meta = make('div', 'axis-meta');
    meta.append(
      make('span', 'axis-caption', frame.axisCaption || '当前站位'),
      make('span', 'axis-bounds', `${frame.bounds ? '坐标范围' : '当前分布'} ${min} ～ ${max}`)
    );
    axisRoot.append(meta);

    // 测距起点 / 测距目标交互栏（支持单位与位置格 @pos 自由组合 + 再点同一目标/起点取消测距 → 下次点击设新起点）
    const maxPos1D = min + count - 1;
    const isCellRef1D = ref => typeof ref === 'string' && /^@[+-]?\d+$/.test(ref);
    const parseCellPos1D = ref => { const n = Number(ref.slice(1)); return Number.isSafeInteger(n) ? n : null; };
    const refValid1D = ref => {
      if (!ref) return false;
      if (!isCellRef1D(ref)) return axisUnits.some(u => u.id === ref);
      const p = parseCellPos1D(ref);
      return p !== null && p >= min && p <= maxPos1D;
    };
    const unitOfRef1D = ref => (ref && !isCellRef1D(ref) ? axisUnits.find(u => u.id === ref) : null) || null;
    const refPos1D = ref => isCellRef1D(ref) ? parseCellPos1D(ref) : (unitOfRef1D(ref) ? Number(unitOfRef1D(ref).position) : null);
    if (!refValid1D(measureOriginUnitId)) measureOriginUnitId = axisUnits[0].id;
    if (!replayMeasureArmed && (!refValid1D(measureTargetUnitId) || (axisUnits.length > 1 && measureTargetUnitId === measureOriginUnitId))) {
      measureTargetUnitId = ([...axisUnits].reverse().find(u => u.id !== measureOriginUnitId) || axisUnits[axisUnits.length - 1]).id;
    }

    const toolbar = make('div', 'axis-toolbar');
    const selectors = [];
    const syncMeasureSelect1D = idx => {
      const select = selectors[idx];
      if (!select) return;
      const ref = idx === 0 ? measureOriginUnitId : measureTargetUnitId;
      const blank = idx === 0 ? replayMeasureArmed === 'origin' : !!replayMeasureArmed;
      select.replaceChildren();
      if (blank) {
        const ph = make('option', '', idx === 0 ? '— 点击坐标轴任意单位或位置格设为起点 —' : '— 点击坐标轴任意单位或位置格设为目标 —');
        ph.value = '';
        select.append(ph);
      }
      if (!blank && isCellRef1D(ref) && refValid1D(ref)) {
        const opt = make('option', '', `位置格 ${parseCellPos1D(ref)}`);
        opt.value = ref;
        opt.dataset.cell = 'true';
        select.append(opt);
      }
      for (const u of axisUnits) {
        const opt = make('option', '', `${u.fullName}（位置 ${u.position}）`);
        opt.value = u.id;
        if (u.faction) opt.dataset.faction = u.faction;
        select.append(opt);
      }
      select.value = blank ? '' : ref;
    };
    for (const [idx, title] of [[0, '测距起点'], [1, '测距目标']]) {
      const label = make('label', '', title);
      const select = make('select', 'axis-select');
      select.setAttribute('aria-label', `选择${title}（单位或位置格）`);
      label.append(select);
      selectors.push(select);
      toolbar.append(label);
      syncMeasureSelect1D(idx);
    }
    axisRoot.append(toolbar);

    const readoutRow1D = make('div', 'axis-readout-row');
    const readout = make('div', 'axis-readout');
    readout.setAttribute('aria-live', 'polite');
    const measureActions1D = make('div', 'axis-measure-actions');
    const btnPickMode1D = make('button', 'axis-measure-btn axis-measure-mode');
    btnPickMode1D.type = 'button';
    btnPickMode1D.title = '切换左键/触屏点击单位或位置格时的作用（右键点击始终直接设为测距起点）';
    const syncPickMode1D = () => {
      const isOrig = replayMeasurePickMode === 'origin';
      btnPickMode1D.dataset.pickMode = replayMeasurePickMode;
      btnPickMode1D.setAttribute('aria-pressed', String(isOrig));
      btnPickMode1D.textContent = isOrig ? '点选：设起点' : '点选：设目标';
    };
    syncPickMode1D();
    btnPickMode1D.addEventListener('click', () => {
      replayMeasurePickMode = replayMeasurePickMode === 'origin' ? 'target' : 'origin';
      syncPickMode1D();
    });
    const btnSwap1D = make('button', 'axis-measure-btn axis-measure-swap', '⇄ 互换');
    btnSwap1D.type = 'button';
    btnSwap1D.title = '一键互换测距起点与测距目标';
    btnSwap1D.setAttribute('aria-label', '互换测距起点与测距目标');
    btnSwap1D.addEventListener('click', () => {
      if (replayMeasureArmed) return;
      const tmp = measureOriginUnitId;
      measureOriginUnitId = measureTargetUnitId;
      measureTargetUnitId = tmp;
      updateDistanceReadout();
    });
    const applyMeasureOrigin1D = ref => {
      if (!refValid1D(ref)) return;
      const prev = measureOriginUnitId;
      measureOriginUnitId = ref;
      if (replayMeasureArmed === 'origin') measureTargetUnitId = '';
      else if (measureTargetUnitId === ref) measureTargetUnitId = prev !== ref && refValid1D(prev) ? prev : '';
      replayMeasureArmed = refValid1D(measureTargetUnitId) ? '' : 'target';
      updateDistanceReadout();
    };
    const cancelMeasure1D = () => {
      measureTargetUnitId = '';
      replayMeasureArmed = 'origin';
      updateDistanceReadout();
    };
    const applyMeasureTarget1D = ref => {
      if (!refValid1D(ref)) return;
      if (ref === measureOriginUnitId) { cancelMeasure1D(); return; }
      measureTargetUnitId = ref;
      replayMeasureArmed = '';
      updateDistanceReadout();
    };
    const measureTap1D = (ref, forceOrigin = false) => {
      if (!refValid1D(ref)) return;
      if (forceOrigin || replayMeasurePickMode === 'origin' || replayMeasureArmed === 'origin') { applyMeasureOrigin1D(ref); return; }
      if (ref === measureOriginUnitId || (!replayMeasureArmed && ref === measureTargetUnitId)) { cancelMeasure1D(); return; }
      applyMeasureTarget1D(ref);
    };
    measureActions1D.append(btnPickMode1D, btnSwap1D);
    readoutRow1D.append(readout, measureActions1D);
    axisRoot.append(readoutRow1D);

    const scrollHint = make('div', 'axis-scroll-hint', '↔ 左右滑动查看战场');
    scrollHint.hidden = true;
    axisRoot.append(scrollHint);

    const scroll = make('div', 'axis-scroll');
    scroll.tabIndex = 0;
    const minTrackPx = count * 88;
    const track = make('div', 'axis-track');
    track.style.gridTemplateColumns = `repeat(${count}, minmax(88px, 1fr))`;
    track.style.minWidth = `${minTrackPx}px`;

    const movedOrigins = new Set();
    for (const u of axisUnits) {
      const d = frame.diffs[u.id];
      if (d && d.movedFrom !== null) movedOrigins.add(d.movedFrom);
    }

    const buttons = [];
    const cells = [];
    const actorSet = new Set(frame.activeActorIds || []);
    const hitSet = new Set(frame.hitTargetIds || []);

    for (let pos = min; pos <= min + count - 1; pos++) {
      const cell = make('div', 'axis-cell');
      cell.dataset.position = String(pos);
      if (movedOrigins.has(pos)) cell.classList.add('is-moved-origin');
      cell.addEventListener('click', ev => {
        if (ev.target.closest('button')) return;
        measureTap1D('@' + pos, ev.shiftKey);
      });
      cell.addEventListener('contextmenu', ev => {
        if (ev.target.closest('button')) return;
        ev.preventDefault();
        ev.stopPropagation();
        measureTap1D('@' + pos, true);
      });
      cells.push(cell);
      const stack = make('div', 'axis-stack');

      for (const unit of axisUnits) {
        if (unit.position !== pos) continue;
        const diff = frame.diffs[unit.id] || {};
        const slotWrap = make('div', 'axis-unit-slot');

        // 当前帧发生变化的 HP/MP/SP、集群减员与状态增删，直接标在对应站位卡片正上方紧邻处
        const callout = make('div', 'axis-delta-callout');
        for (const kind of ['HP', 'MP', 'SP']) {
          const dv = diff[kind] || 0;
          if (!dv) continue;
          const toneCls = dv > 0 ? 'is-gain' : 'is-loss-' + kind.toLowerCase();
          callout.append(make('span', 'axis-delta-tag ' + toneCls, `${kind} ${BattleReplayEngine.fmtSigned(dv)}`));
        }
        if (diff.countFrom && unit.count) {
          callout.append(make('span', 'axis-delta-tag is-cluster', `${diff.countFrom}→${unit.count}`));
        }
        for (const addSt of diff.addedStatuses || []) {
          callout.append(make('span', 'axis-delta-tag is-status-add', `+${addSt}`));
        }
        for (const remSt of diff.removedStatuses || []) {
          callout.append(make('span', 'axis-delta-tag is-status-rem', `-${remSt}`));
        }
        if (callout.children.length) slotWrap.append(callout);

        const isBeneficialTarget = !actorSet.has(unit.id)
          && hitSet.has(unit.id)
          && (diff.HP || 0) >= 0
          && (diff.MP || 0) >= 0
          && (diff.SP || 0) >= 0
          && !diff.countFrom
          && ((diff.HP || 0) > 0 || (diff.MP || 0) > 0 || (diff.SP || 0) > 0 || ((diff.addedStatuses || []).length > 0 && frame.primaryStage?.baseTitle?.startsWith('战术动作')));

        const btn = make('button', 'axis-unit');
        btn.type = 'button';
        btn.dataset.unitId = unit.id;
        if (unit.faction) btn.dataset.faction = unit.faction;
        if (actorSet.has(unit.id)) btn.classList.add('is-acting-unit');
        else if (isBeneficialTarget) btn.classList.add('is-buffed-unit');
        else if (hitSet.has(unit.id)) btn.classList.add('is-hit-unit');

        const markers = make('span', 'axis-selection-markers');
        const originMarker = make('span', 'axis-selection-marker axis-origin-marker', '起点');
        const targetMarker = make('span', 'axis-selection-marker axis-target-marker', '目标');
        originMarker.hidden = true;
        targetMarker.hidden = true;
        markers.append(originMarker, targetMarker);
        if (diff.movedFrom !== null) {
          markers.append(make('span', 'axis-selection-marker axis-move-marker', `${diff.movedFrom}→${diff.movedTo}`));
        } else if (actorSet.has(unit.id)) {
          markers.append(make('span', 'axis-selection-marker axis-act-marker', '行动'));
        } else if (isBeneficialTarget) {
          markers.append(make('span', 'axis-selection-marker axis-buff-marker', '受益'));
        } else if (hitSet.has(unit.id)) {
          markers.append(make('span', 'axis-selection-marker axis-hit-marker', '受击'));
        }
        btn.append(markers);

        // 圆形角色头像挂载点（与正文正则 DLC1.7.9 完全一致）
        btn.dataset.avatarName = unit.fullName;
        btn.dataset.avatarBefore = '.axis-unit-name';

        const unitName = make('span', 'axis-unit-name', unit.name);
        if (unit.mc !== null) unitName.append(MCNameBadge.badge(hostDocument, unit.mc));
        btn.append(unitName);

        if (unit.direction !== null) {
          btn.append(make('span', 'axis-facing', unit.direction > 0 ? '→' : '←'));
        }
        if (unit.count !== null || (unit.notes && unit.notes.length)) {
          const tags = make('span', 'axis-unit-tags');
          if (unit.count !== null) tags.append(make('span', '', unit.count));
          for (const note of unit.notes || []) tags.append(make('span', 'axis-unit-note', note));
          btn.append(tags);
        }

        // 底部双行微缩 HP / MP / SP 进度条
        if (unit.HP || unit.MP || unit.SP) {
          const barsWrap = make('span', 'axis-unit-bars');
          barsWrap.setAttribute('aria-hidden', 'true');
          if (unit.HP && !unit.HP.symbolic) {
            const hpBar = make('span', 'axis-mini-bar is-hp' + miniToneClass('HP', unit.HP));
            const fill = make('i');
            fill.style.width = unit.HP.ratio + '%';
            hpBar.append(fill);
            barsWrap.append(hpBar);
          }
          if ((unit.MP && !unit.MP.symbolic) || (unit.SP && !unit.SP.symbolic)) {
            const pair = make('span', 'axis-mini-pair');
            for (const kind of ['MP', 'SP']) {
              const r = unit[kind];
              const bar = make('span', 'axis-mini-bar is-' + kind.toLowerCase() + miniToneClass(kind, r));
              const fill = make('i');
              fill.style.width = (r && !r.symbolic ? r.ratio : 0) + '%';
              bar.append(fill);
              pair.append(bar);
            }
            barsWrap.append(pair);
          }
          if (barsWrap.children.length) btn.append(barsWrap);
        }

        const tip = [`${unit.faction === 'blue' ? '【蓝方】' : unit.faction === 'red' ? '【红方】' : ''}${unit.fullName} · 位置 ${unit.position}`];
        for (const k of ['HP', 'MP', 'SP']) {
          const r = unit[k];
          if (r) tip.push(r.symbolic ? `${k} ${r.symbolic}` : `${k} ${BattleReplayEngine.fmtNum(r.current)}/${BattleReplayEngine.fmtNum(r.max)}(${r.pct}%)`);
        }
        btn.title = tip.join(' · ');

        btn.addEventListener('click', ev => {
          ev.stopPropagation();
          measureTap1D(unit.id, ev.shiftKey);
        });
        btn.addEventListener('contextmenu', ev => {
          ev.preventDefault();
          ev.stopPropagation();
          measureTap1D(unit.id, true);
        });
        buttons.push(btn);
        slotWrap.append(btn);
        stack.append(slotWrap);
      }

      cell.append(stack, make('div', 'axis-tick', String(pos)));
      track.append(cell);
    }
    scroll.append(track);

    // 场地持续区域与本步范围覆盖条
    const rangeButtons = [];
    let activeRangeIdx = null;
    const coverageNote = make('div', 'axis-coverage-note', '范围仅标示位置覆盖，点击条目可高亮对应坐标格。');
    function selectRange(idx) {
      activeRangeIdx = activeRangeIdx === idx ? null : idx;
      rangeButtons.forEach((b, bi) => b.setAttribute('aria-pressed', String(bi === activeRangeIdx)));
      const rg = activeRangeIdx === null ? null : frame.ranges[activeRangeIdx];
      for (const c of cells) {
        const p = Number(c.dataset.position);
        const cov = !!rg && rg.intervals.some(([lo, hi]) => p >= lo && p <= hi);
        c.classList.toggle('axis-covered', cov);
      }
      coverageNote.textContent = rg
        ? `已高亮范围 ${activeRangeIdx + 1}「${rg.label}」覆盖的位置，再次点击可取消。`
        : '范围仅标示位置覆盖，点击条目可高亮对应坐标格。';
      MCNameBadge.decorate(coverageNote);
    }

    if (frame.ranges && frame.ranges.length) {
      const rangesWrap = make('div', 'axis-ranges');
      rangesWrap.style.minWidth = `${minTrackPx}px`;
      frame.ranges.forEach((rg, idx) => {
        const region = make('button', 'axis-region');
        region.type = 'button';
        region.setAttribute('aria-pressed', 'false');
        const intervals = rg.intervals.map(([lo, hi]) => `[${lo}, ${hi}]`).join(' ∪ ');
        const rLabel = make('span', 'axis-region-label');
        rLabel.append(
          make('span', 'axis-range-number', String(idx + 1)),
          hostDocument.createTextNode(` ${rg.label} · 覆盖 ${intervals}${rg.turns !== null ? ` · 剩余 ${rg.turns} 回合` : ''}`)
        );
        MCNameBadge.decorate(rLabel);
        region.append(rLabel);
        const lane = make('span', 'axis-range-track');
        lane.setAttribute('aria-hidden', 'true');
        for (const [lo, hi] of rg.intervals) {
          const s = Math.max(lo, min), e = Math.min(hi, min + count - 1);
          if (s > e) continue;
          const seg = make('span', 'axis-range-segment');
          seg.style.left = `${(s - min) / count * 100}%`;
          seg.style.width = `${(e - s + 1) / count * 100}%`;
          lane.append(seg);
        }
        region.append(lane);
        region.addEventListener('click', () => selectRange(idx));
        rangeButtons.push(region);
        rangesWrap.append(region);
      });
      scroll.append(rangesWrap);
    }

    axisRoot.append(scroll);
    if (frame.ranges && frame.ranges.length) {
      axisRoot.append(coverageNote);
      // 若本步有范围攻击瞬时区间，自动高亮展示覆盖格
      const transientIdx = frame.ranges.findIndex(r => !r.persistent);
      if (transientIdx >= 0) selectRange(transientIdx);
    }

    const distanceName = d => d === 0 ? '贴身' : d <= 2 ? '近程' : d <= 5 ? '中程' : d <= 10 ? '远程' : '超距';
    function updateDistanceReadout() {
      if (!refValid1D(measureOriginUnitId)) measureOriginUnitId = axisUnits[0].id;
      const originShown = replayMeasureArmed !== 'origin';
      const hasTarget = !replayMeasureArmed && refValid1D(measureTargetUnitId) && (axisUnits.length <= 1 || measureTargetUnitId !== measureOriginUnitId);
      const a = originShown ? unitOfRef1D(measureOriginUnitId) : null;
      const b = hasTarget ? unitOfRef1D(measureTargetUnitId) : null;
      const posA = originShown ? refPos1D(measureOriginUnitId) : null;
      const posB = hasTarget ? refPos1D(measureTargetUnitId) : null;
      const mkTag = (u, p) => {
        if (!u) return make('span', 'axis-readout-unit is-cell', `位置格 ${p}`);
        const t = make('span', 'axis-readout-unit', u.name);
        if (u.mc !== null) t.append(MCNameBadge.badge(hostDocument, u.mc));
        if (u.faction) t.dataset.faction = u.faction;
        return t;
      };
      readout.classList.toggle('is-armed', !!replayMeasureArmed);
      if (posA !== null && posB !== null) {
        const dist = Math.abs(posA - posB);
        readout.replaceChildren(
          mkTag(a, posA),
          hostDocument.createTextNode(' → '),
          mkTag(b, posB),
          hostDocument.createTextNode(`：距离 ${dist}（${distanceName(dist)}）${b?.count ? ` · ${b.count}` : ''}`)
        );
      } else if (posA !== null) {
        readout.replaceChildren(
          hostDocument.createTextNode('起点已设为 '),
          mkTag(a, posA),
          hostDocument.createTextNode(' · 请点击目标单位或位置格测距（再点起点可取消）')
        );
      } else {
        readout.replaceChildren(hostDocument.createTextNode('已取消测距 · 请点击任意单位或位置格设为新测距起点'));
      }
      syncMeasureSelect1D(0);
      syncMeasureSelect1D(1);
      selectors.forEach((sel, idx) => {
        const f = (idx === 0 ? a : b)?.faction;
        if (f) sel.dataset.faction = f;
        else delete sel.dataset.faction;
        MCNameBadge.syncSelect(sel);
      });
      const origIsCell = originShown && isCellRef1D(measureOriginUnitId);
      const targIsCell = hasTarget && isCellRef1D(measureTargetUnitId);
      for (const c of cells) {
        const p = Number(c.dataset.position);
        c.classList.toggle('is-measure-cell-origin', origIsCell && p === posA);
        c.classList.toggle('is-measure-cell-target', targIsCell && p === posB);
      }
      const origId = a?.id || '', targId = b?.id || '';
      for (const btn of buttons) {
        const isOrig = btn.dataset.unitId === origId;
        const isTarg = btn.dataset.unitId === targId;
        btn.classList.toggle('axis-origin', isOrig);
        btn.setAttribute('aria-pressed', String(isTarg));
        const om = btn.querySelector('.axis-origin-marker');
        const tm = btn.querySelector('.axis-target-marker');
        if (om) om.hidden = !isOrig;
        if (tm) tm.hidden = !isTarg;
      }
    }

    selectors[0].addEventListener('change', () => { if (selectors[0].value) applyMeasureOrigin1D(selectors[0].value); });
    selectors[1].addEventListener('change', () => { if (selectors[1].value) applyMeasureTarget1D(selectors[1].value); });
    updateDistanceReadout();

    if (typeof hostWindow.ResizeObserver === 'function') {
      activeAxisResizeObserver = new hostWindow.ResizeObserver(entries => {
        const w = entries[0]?.contentRect.width || 0;
        if (w > 0) scroll.style.setProperty('--axis-view-width', `${w}px`);
        scrollHint.hidden = scroll.scrollWidth <= scroll.clientWidth + 1;
      });
      activeAxisResizeObserver.observe(scroll);
    }

    replayAxisMount.append(axisRoot);
    selectors.forEach(sel => MCNameBadge.enhanceSelect?.(sel));
    updateDistanceReadout();
    if (lastAxisScrollLeft > 0) scroll.scrollLeft = lastAxisScrollLeft;
  }

  function renderReplayAxis2D(frame, axisUnits, prevScrollTop = 0) {
    const coords = axisUnits.map(u => BattleReplayEngine.parseCoord2D(u.position)).filter(Boolean);
    const xs = coords.map(c => c.x), ys = coords.map(c => c.y);
    for (const t of frame.terrains || []) {
      xs.push(t.minX, t.maxX);
      ys.push(t.minY, t.maxY);
    }
    for (const tr of frame.trajectories || []) {
      for (const pt of tr.points || []) { xs.push(pt.x); ys.push(pt.y); }
    }
    if (!frame.bounds?.is2D) {
      for (const rg of frame.ranges || []) {
        const bb = BattleReplayEngine.range2DBoundingBox(rg);
        if (bb) { xs.push(bb.minX, bb.maxX); ys.push(bb.minY, bb.maxY); }
      }
    }
    let minX = frame.bounds?.is2D ? Math.min(frame.bounds.minX, ...xs) : Math.min(...xs);
    let maxX = frame.bounds?.is2D ? Math.max(frame.bounds.maxX, ...xs) : Math.max(...xs);
    let minY = frame.bounds?.is2D ? Math.min(frame.bounds.minY, ...ys) : Math.min(...ys);
    let maxY = frame.bounds?.is2D ? Math.max(frame.bounds.maxY, ...ys) : Math.max(...ys);
    if (maxX - minX > 60) maxX = minX + 60;
    if (maxY - minY > 60) maxY = minY + 60;
    const cols = Math.max(1, maxX - minX + 1);

    const axisRoot = make('div', 'battle-axis is-2d-axis');
    const meta = make('div', 'axis-meta');
    meta.append(
      make('span', 'axis-caption', `${frame.axisCaption || '当前站位'} · 二维战场网格`),
      make('span', 'axis-bounds', `${frame.bounds?.is2D ? '坐标范围' : '当前分布'} [${minX}~${maxX}, ${minY}~${maxY}] · ↑北(+Y) →东(+X)`)
    );
    axisRoot.append(meta);

    // 测距端点：单位 id 或坐标格 '@x,y'；replayMeasureArmed = '' 正常 | 'origin' 已取消待设起点 | 'target' 已设起点待设目标
    const isCellRef2D = ref => typeof ref === 'string' && ref.startsWith('@') && ref.includes(',');
    const refValid2D = ref => {
      if (!ref) return false;
      if (!isCellRef2D(ref)) return axisUnits.some(u => u.id === ref);
      const c = BattleReplayEngine.parseCoord2D(ref.slice(1));
      return !!c && c.x >= minX && c.x <= maxX && c.y >= minY && c.y <= maxY;
    };
    const unitOfRef2D = ref => (ref && !isCellRef2D(ref) ? axisUnits.find(u => u.id === ref) : null) || null;
    const refCoord2D = ref => BattleReplayEngine.parseCoord2D(isCellRef2D(ref) ? ref.slice(1) : unitOfRef2D(ref)?.position);
    if (!refValid2D(measureOriginUnitId)) measureOriginUnitId = axisUnits[0].id;
    if (!replayMeasureArmed && (!refValid2D(measureTargetUnitId) || (axisUnits.length > 1 && measureTargetUnitId === measureOriginUnitId))) {
      measureTargetUnitId = ([...axisUnits].reverse().find(u => u.id !== measureOriginUnitId) || axisUnits[axisUnits.length - 1]).id;
    }

    const toolbar = make('div', 'axis-toolbar');
    const selectors = [];
    const syncMeasureSelect2D = idx => {
      const select = selectors[idx];
      if (!select) return;
      const ref = idx === 0 ? measureOriginUnitId : measureTargetUnitId;
      const blank = idx === 0 ? replayMeasureArmed === 'origin' : !!replayMeasureArmed;
      select.replaceChildren();
      if (blank) {
        const ph = make('option', '', idx === 0 ? '— 点击地图任意单位或坐标格设为起点 —' : '— 点击地图任意单位或坐标格设为目标 —');
        ph.value = '';
        select.append(ph);
      }
      if (!blank && isCellRef2D(ref) && refValid2D(ref)) {
        const opt = make('option', '', `坐标格${BattleReplayEngine.fmtCoord(ref.slice(1))}`);
        opt.value = ref;
        opt.dataset.cell = 'true';
        select.append(opt);
      }
      for (const u of axisUnits) {
        const opt = make('option', '', `${u.fullName}（${BattleReplayEngine.fmtPos(u.position)}）`);
        opt.value = u.id;
        if (u.faction) opt.dataset.faction = u.faction;
        select.append(opt);
      }
      select.value = blank ? '' : ref;
    };
    for (const [idx, title] of [[0, '测距起点'], [1, '测距目标']]) {
      const label = make('label', '', title);
      const select = make('select', 'axis-select');
      select.setAttribute('aria-label', `选择${title}（单位或坐标格）`);
      label.append(select);
      selectors.push(select);
      toolbar.append(label);
      syncMeasureSelect2D(idx);
    }
    axisRoot.append(toolbar);

    const readoutRow1D = make('div', 'axis-readout-row');
    const readout = make('div', 'axis-readout');
    readout.setAttribute('aria-live', 'polite');
    const measureActions1D = make('div', 'axis-measure-actions');
    const btnPickMode1D = make('button', 'axis-measure-btn axis-measure-mode');
    btnPickMode1D.type = 'button';
    btnPickMode1D.title = '切换左键/触屏点击单位时的作用（右键点击单位始终直接设为测距起点）';
    const syncPickMode1D = () => {
      const isOrig = replayMeasurePickMode === 'origin';
      btnPickMode1D.dataset.pickMode = replayMeasurePickMode;
      btnPickMode1D.setAttribute('aria-pressed', String(isOrig));
      btnPickMode1D.textContent = isOrig ? '点选：设起点' : '点选：设目标';
    };
    syncPickMode1D();
    btnPickMode1D.addEventListener('click', () => {
      replayMeasurePickMode = replayMeasurePickMode === 'origin' ? 'target' : 'origin';
      syncPickMode1D();
    });
    const btnSwap1D = make('button', 'axis-measure-btn axis-measure-swap', '⇄ 互换');
    btnSwap1D.type = 'button';
    btnSwap1D.title = '一键互换测距起点与测距目标';
    btnSwap1D.setAttribute('aria-label', '互换测距起点与测距目标');
    btnSwap1D.addEventListener('click', () => {
      if (replayMeasureArmed) return;
      const tmp = measureOriginUnitId;
      measureOriginUnitId = measureTargetUnitId;
      measureTargetUnitId = tmp;
      updateDistanceReadout2D();
    });
    // 设起点：若恰为当前目标则互换；取消测距后设起点则等待下一次点击设目标
    const applyMeasureOrigin2D = ref => {
      if (!refValid2D(ref)) return;
      const prev = measureOriginUnitId;
      measureOriginUnitId = ref;
      if (replayMeasureArmed === 'origin') measureTargetUnitId = '';
      else if (measureTargetUnitId === ref) measureTargetUnitId = prev !== ref && refValid2D(prev) ? prev : '';
      replayMeasureArmed = refValid2D(measureTargetUnitId) ? '' : 'target';
      updateDistanceReadout2D();
    };
    const applyMeasureTarget2D = ref => {
      if (!refValid2D(ref)) return;
      if (ref === measureOriginUnitId) { cancelMeasure2D(); return; }
      measureTargetUnitId = ref;
      replayMeasureArmed = '';
      updateDistanceReadout2D();
    };
    const cancelMeasure2D = () => {
      measureTargetUnitId = '';
      replayMeasureArmed = 'origin';
      updateDistanceReadout2D();
    };
    // 单指闭环：点新位置 = 改目标；再点当前目标/起点（含双击）= 取消测距；取消后下一次点击 = 设起点，再下一次 = 设目标
    const measureTap2D = (ref, forceOrigin = false) => {
      if (!refValid2D(ref)) return;
      if (forceOrigin || replayMeasurePickMode === 'origin' || replayMeasureArmed === 'origin') { applyMeasureOrigin2D(ref); return; }
      if (ref === measureOriginUnitId || (!replayMeasureArmed && ref === measureTargetUnitId)) { cancelMeasure2D(); return; }
      applyMeasureTarget2D(ref);
    };
    measureActions1D.append(btnPickMode1D, btnSwap1D);
    readoutRow1D.append(readout, measureActions1D);
    axisRoot.append(readoutRow1D);

    const headBar = make('div', 'axis-2d-headbar');
    const HINT_INACTIVE = '点击地图激活滚轮缩放（或 Ctrl+滚轮）· 按住拖动 · 右键设起点';
    const HINT_ACTIVE = '滚轮缩放已激活（移出地图恢复翻页）· 按住拖动 · 右键设起点';
    const scrollHint = make('div', 'axis-scroll-hint', replayWheelActive2D ? HINT_ACTIVE : HINT_INACTIVE);
    headBar.append(scrollHint);

    const scroll = make('div', 'axis-scroll is-2d-scroll axis-2d-viewport' + (replayWheelActive2D ? ' is-wheel-active' : ''));
    scroll.dataset.wheelActive = String(replayWheelActive2D);
    scroll.tabIndex = 0;
    const rows = Math.max(1, maxY - minY + 1);

    const yRulerBox = make('div', 'axis-2d-yruler-box');
    yRulerBox.setAttribute('aria-hidden', 'true');
    const yRulerTrack = make('div', 'axis-2d-yruler-track');
    yRulerTrack.style.gridTemplateRows = `repeat(${rows}, minmax(0, 1fr))`;
    yRulerBox.append(yRulerTrack);

    const stage = make('div', 'axis-2d-stage');
    const grid = make('div', 'axis-grid-2d');
    grid.style.setProperty('--axis-2d-cols', String(cols));
    grid.style.gridTemplateColumns = `repeat(${cols}, minmax(0, 1fr))`;
    stage.append(grid);

    const xRulerBox = make('div', 'axis-2d-xruler-box');
    xRulerBox.setAttribute('aria-hidden', 'true');
    const xRulerTrack = make('div', 'axis-2d-xruler-track');
    xRulerTrack.style.gridTemplateColumns = `repeat(${cols}, minmax(0, 1fr))`;
    xRulerBox.append(xRulerTrack);

    const hud = make('div', 'axis-2d-map-hud');
    const btnZoomIn = make('button', 'axis-2d-hud-btn', '+');
    btnZoomIn.type = 'button';
    btnZoomIn.dataset.zoomAct = 'in';
    btnZoomIn.title = '放大战场地图';
    btnZoomIn.setAttribute('aria-label', '放大战场地图');
    const btnZoomReset = make('button', 'axis-2d-hud-reset', '100%');
    btnZoomReset.type = 'button';
    btnZoomReset.dataset.zoomAct = 'reset';
    btnZoomReset.title = '复位地图缩放与居中视角';
    btnZoomReset.setAttribute('aria-label', '复位地图缩放与居中视角');
    const btnZoomOut = make('button', 'axis-2d-hud-btn', '−');
    btnZoomOut.type = 'button';
    btnZoomOut.dataset.zoomAct = 'out';
    btnZoomOut.title = '缩小战场地图';
    btnZoomOut.setAttribute('aria-label', '缩小战场地图');
    hud.append(btnZoomIn, btnZoomReset, btnZoomOut);

    const monogramById = (() => {
      const charsList = axisUnits.map(u => Array.from(String(u.name || u.fullName || '?').replace(/[（(][^）)]*[）)]/g, '').trim()));
      const byFirst = new Map();
      charsList.forEach((arr, idx) => {
        const c0 = arr[0] || '?';
        if (!byFirst.has(c0)) byFirst.set(c0, []);
        byFirst.get(c0).push({ arr, idx });
      });
      const map = new Map();
      for (const [c0, group] of byFirst.entries()) {
        if (group.length === 1) { map.set(axisUnits[group[0].idx].id, c0); continue; }
        group.forEach((item, gi) => {
          let diff = '';
          for (let pos = item.arr.length - 1; pos >= 1; pos--) {
            const ch = item.arr[pos];
            if (/[·・\-_\s]/.test(ch)) continue;
            if (group.every((other, oi) => oi === gi || other.arr[pos] !== ch)) { diff = ch; break; }
          }
          map.set(axisUnits[item.idx].id, c0 + (diff || String(gi + 1)));
        });
      }
      return map;
    })();

    const svgNS = 'http://www.w3.org/2000/svg';
    const vectorSvg = hostDocument.createElementNS(svgNS, 'svg');
    vectorSvg.setAttribute('class', 'axis-2d-vector');
    vectorSvg.setAttribute('aria-hidden', 'true');
    grid.append(vectorSvg);
    const labelSvg = hostDocument.createElementNS(svgNS, 'svg');
    labelSvg.setAttribute('class', 'axis-2d-vector axis-2d-vector-labels');
    labelSvg.setAttribute('aria-hidden', 'true');
    grid.append(labelSvg);

    const movedOrigins = new Set();
    const moveSegments = [];
    for (const u of axisUnits) {
      const d = frame.diffs[u.id];
      if (d && d.movedFrom !== null) {
        movedOrigins.add(String(d.movedFrom));
        const fromC = BattleReplayEngine.parseCoord2D(d.movedFrom);
        const toC = BattleReplayEngine.parseCoord2D(d.movedTo ?? u.position);
        if (fromC && toC && (fromC.x !== toC.x || fromC.y !== toC.y)) {
          moveSegments.push({ from: fromC, to: toC });
        }
      }
    }

    const unitsByCell = new Map();
    for (const u of axisUnits) {
      const c = BattleReplayEngine.parseCoord2D(u.position);
      if (!c) continue;
      const k = `${c.x},${c.y}`;
      if (!unitsByCell.has(k)) unitsByCell.set(k, []);
      unitsByCell.get(k).push(u);
    }

    const terrainsAt = (x, y) => (frame.terrains || []).filter(t => x >= t.minX && x <= t.maxX && y >= t.minY && y <= t.maxY);

    const buttons = [];
    const btnByUnitId = new Map();
    const cells = [];
    const cellByKey = new Map();
    const actorSet = new Set(frame.activeActorIds || []);
    const hitSet = new Set(frame.hitTargetIds || []);

    for (let y = maxY; y >= minY; y--) {
      const yRuler = make('div', 'axis-2d-ruler-y', String(y));
      yRuler.title = `Y = ${y}`;
      yRulerTrack.append(yRuler);

      for (let x = minX; x <= maxX; x++) {
        const key = `${x},${y}`;
        const cellUnits = unitsByCell.get(key) || [];
        const cell = make('div', 'axis-cell axis-cell-2d' + (((x + y) & 1) ? ' is-alt' : '') + (y === maxY ? ' is-top-row' : ''));
        cell.dataset.position = key;
        cell.dataset.x = String(x);
        cell.dataset.y = String(y);
        if (movedOrigins.has(key)) cell.classList.add('is-moved-origin');
        if (cellUnits.length) cell.classList.add('has-unit');
        const cellTerrains = terrainsAt(x, y);
        if (cellTerrains.length) {
          cell.classList.add('has-terrain');
          if (cellTerrains.some(t => /(?:界外|空缺|去掉)/.test(t.name))) cell.classList.add('is-void-terrain');
        }
        cell.title = `位置(${x}, ${y})` + (cellTerrains.length ? ' · ' + cellTerrains.map(t => t.effect ? `${t.name}：${t.effect}` : t.name).join('；') : '');
        cells.push(cell);
        cellByKey.set(key, cell);
        // 点空坐标格测距（单位↔格点、格点↔格点），右键直接设为测距起点
        cell.addEventListener('click', ev => {
          if (ev.target.closest('button')) return;
          measureTap2D('@' + key, ev.shiftKey);
        });
        cell.addEventListener('contextmenu', ev => {
          if (ev.target.closest('button')) return;
          ev.preventDefault();
          ev.stopPropagation();
          if (Date.now() < suppressClickUntil) return;
          measureTap2D('@' + key, true);
        });

        if (cellTerrains.length) {
          const tWrap = make('div', 'axis-2d-terrains');
          for (const t of cellTerrains) {
            const chip = make('span', 'axis-terrain-chip', t.name);
            chip.title = t.effect ? `${t.name}：${t.effect}` : t.name;
            tWrap.append(chip);
          }
          cell.append(tWrap);
        }

        const stack = make('div', 'axis-stack');
        if (cellUnits.length) {
          const subK = cellUnits.length <= 1 ? 1 : cellUnits.length <= 4 ? 2 : cellUnits.length <= 9 ? 3 : 4;
          stack.dataset.subgrid = String(subK);
          stack.style.setProperty('--sub-k', String(subK));
        }
        for (const unit of cellUnits) {
          const diff = frame.diffs[unit.id] || {};
          const slotWrap = make('div', 'axis-unit-slot');

          const callout = make('div', 'axis-delta-callout');
          for (const kind of ['HP', 'MP', 'SP']) {
            const dv = diff[kind] || 0;
            if (!dv) continue;
            const toneCls = dv > 0 ? 'is-gain' : 'is-loss-' + kind.toLowerCase();
            callout.append(make('span', 'axis-delta-tag ' + toneCls, `${kind}${BattleReplayEngine.fmtSigned(dv)}`));
          }
          if (diff.countFrom && unit.count) {
            callout.append(make('span', 'axis-delta-tag is-cluster', `${diff.countFrom}→${unit.count}`));
          }
          for (const addSt of diff.addedStatuses || []) {
            callout.append(make('span', 'axis-delta-tag is-status-add', `+${addSt}`));
          }
          for (const remSt of diff.removedStatuses || []) {
            callout.append(make('span', 'axis-delta-tag is-status-rem', `-${remSt}`));
          }
          if (callout.children.length) slotWrap.append(callout);

          const isBeneficialTarget = !actorSet.has(unit.id)
            && hitSet.has(unit.id)
            && (diff.HP || 0) >= 0
            && (diff.MP || 0) >= 0
            && (diff.SP || 0) >= 0
            && !diff.countFrom
            && ((diff.HP || 0) > 0 || (diff.MP || 0) > 0 || (diff.SP || 0) > 0 || ((diff.addedStatuses || []).length > 0 && frame.primaryStage?.baseTitle?.startsWith('战术动作')));

          const btn = make('button', 'axis-unit');
          btn.type = 'button';
          btn.dataset.unitId = unit.id;
          if (unit.faction) btn.dataset.faction = unit.faction;
          if (actorSet.has(unit.id)) btn.classList.add('is-acting-unit');
          else if (isBeneficialTarget) btn.classList.add('is-buffed-unit');
          else if (hitSet.has(unit.id)) btn.classList.add('is-hit-unit');

          const markers = make('span', 'axis-selection-markers');
          const originMarker = make('span', 'axis-selection-marker axis-origin-marker', '起');
          const targetMarker = make('span', 'axis-selection-marker axis-target-marker', '标');
          originMarker.hidden = true;
          targetMarker.hidden = true;
          markers.append(originMarker, targetMarker);
          if (diff.movedFrom !== null) {
            markers.append(make('span', 'axis-selection-marker axis-move-marker', '移'));
          } else if (actorSet.has(unit.id)) {
            markers.append(make('span', 'axis-selection-marker axis-act-marker', '行'));
          } else if (isBeneficialTarget) {
            markers.append(make('span', 'axis-selection-marker axis-buff-marker', '益'));
          } else if (hitSet.has(unit.id)) {
            markers.append(make('span', 'axis-selection-marker axis-hit-marker', '击'));
          }
          btn.append(markers);

          const monogramText = monogramById.get(unit.id) || '?';
          const monogram = make('span', 'axis-2d-monogram');
          monogram.dataset.monogram = monogramText;
          if (Array.from(monogramText).length >= 2) monogram.dataset.len = '2';
          monogram.setAttribute('aria-hidden', 'true');
          btn.append(monogram);

          btn.dataset.avatarName = unit.fullName;
          btn.dataset.avatarBefore = '.axis-unit-name';

          const unitName = make('span', 'axis-unit-name', unit.name);
          if (unit.mc !== null) unitName.append(MCNameBadge.badge(hostDocument, unit.mc));
          btn.append(unitName);

          const arrow = BattleReplayEngine.fmtFacingArrow(unit.direction);
          if (arrow) {
            btn.append(make('span', 'axis-facing', arrow));
          }

          if (unit.HP || unit.MP || unit.SP) {
            const barsWrap = make('span', 'axis-unit-bars');
            barsWrap.setAttribute('aria-hidden', 'true');
            if (unit.HP && !unit.HP.symbolic) {
              const hpBar = make('span', 'axis-mini-bar is-hp' + miniToneClass('HP', unit.HP));
              const fill = make('i');
              fill.style.width = unit.HP.ratio + '%';
              hpBar.append(fill);
              barsWrap.append(hpBar);
            }
            if ((unit.MP && !unit.MP.symbolic) || (unit.SP && !unit.SP.symbolic)) {
              const pair = make('span', 'axis-mini-pair');
              for (const kind of ['MP', 'SP']) {
                const r = unit[kind];
                const bar = make('span', 'axis-mini-bar is-' + kind.toLowerCase() + miniToneClass(kind, r));
                const fill = make('i');
                fill.style.width = (r && !r.symbolic ? r.ratio : 0) + '%';
                bar.append(fill);
                pair.append(bar);
              }
              barsWrap.append(pair);
            }
            if (barsWrap.children.length) btn.append(barsWrap);
          }

          const fWord = BattleReplayEngine.fmtFacingWord(unit.direction);
          const tip = [`${unit.faction === 'blue' ? '【蓝方】' : unit.faction === 'red' ? '【红方】' : ''}${unit.fullName} · 位置(${x}, ${y})${fWord ? ' · 面向' + fWord : ''}`];
          if (diff.movedFrom !== null) {
            tip.push(`位移 ${BattleReplayEngine.fmtCoord(diff.movedFrom)}→${BattleReplayEngine.fmtCoord(diff.movedTo ?? unit.position)}`);
          }
          for (const k of ['HP', 'MP', 'SP']) {
            const r = unit[k];
            if (r) tip.push(r.symbolic ? `${k} ${r.symbolic}` : `${k} ${BattleReplayEngine.fmtNum(r.current)}/${BattleReplayEngine.fmtNum(r.max)}(${r.pct}%)`);
          }
          btn.title = tip.join(' · ');

          btn.addEventListener('click', ev => {
            ev.stopPropagation();
            measureTap2D(unit.id, ev.shiftKey);
          });
          btn.addEventListener('contextmenu', ev => {
            ev.preventDefault();
            ev.stopPropagation();
            if (Date.now() < suppressClickUntil) return;
            measureTap2D(unit.id, true);
          });
          buttons.push(btn);
          btnByUnitId.set(unit.id, btn);
          slotWrap.append(btn);
          stack.append(slotWrap);
        }

        cell.append(stack);
        grid.append(cell);
      }
    }

    if (Array.isArray(frame.edges) && frame.edges.length) {
      const appendEdgeTip = (cEl, sideWord, e) => {
        if (!cEl) return;
        const desc = sideWord + '格边·' + e.name + (e.effect ? '（' + e.effect + '）' : '');
        if (!String(cEl.title || '').includes(desc)) cEl.title = (cEl.title ? cEl.title + ' · ' : '') + desc;
      };
      for (const e of frame.edges) {
        const kindCls = ' is-' + (e.kind || 'wall');
        if (e.orient === 'h') {
          const sCell = cellByKey.get(e.x + ',' + e.y), nCell = cellByKey.get(e.x + ',' + (e.y + 1));
          appendEdgeTip(sCell, '北侧', e); appendEdgeTip(nCell, '南侧', e);
          if (sCell) sCell.append(make('span', 'axis-edge-bar is-n' + kindCls));
          else if (nCell) nCell.append(make('span', 'axis-edge-bar is-s' + kindCls));
        } else {
          const wCell = cellByKey.get(e.x + ',' + e.y), eCell = cellByKey.get((e.x + 1) + ',' + e.y);
          appendEdgeTip(wCell, '东侧', e); appendEdgeTip(eCell, '西侧', e);
          if (wCell) wCell.append(make('span', 'axis-edge-bar is-e' + kindCls));
          else if (eCell) eCell.append(make('span', 'axis-edge-bar is-w' + kindCls));
        }
      }
    }

    for (let x = minX; x <= maxX; x++) {
      const xRuler = make('div', 'axis-2d-ruler-x', String(x));
      xRuler.title = `X = ${x}`;
      xRulerTrack.append(xRuler);
    }
    const corner = make('div', 'axis-2d-corner', 'Y\\X');
    corner.setAttribute('aria-hidden', 'true');
    headBar.append(hud);
    axisRoot.append(headBar);
    scroll.append(yRulerBox, stage, xRulerBox, corner);
    axisRoot.append(scroll);

    const rosterBar = make('div', 'axis-2d-roster');
    const rosterChips = [];
    for (const unit of axisUnits) {
      const c = BattleReplayEngine.parseCoord2D(unit.position);
      const diff = frame.diffs[unit.id] || {};
      const chip = make('button', 'axis-2d-roster-chip');
      chip.type = 'button';
      chip.dataset.unitId = unit.id;
      if (unit.faction) chip.dataset.faction = unit.faction;
      const nameSpan = make('span', 'axis-2d-roster-name', unit.name);
      if (unit.mc !== null) nameSpan.append(MCNameBadge.badge(hostDocument, unit.mc));
      chip.append(nameSpan);
      const arrow = BattleReplayEngine.fmtFacingArrow(unit.direction);
      const posLabel = (c ? `(${c.x},${c.y})` : String(unit.position)) + (arrow ? ` ${arrow}` : '');
      chip.append(make('span', 'axis-2d-roster-pos', posLabel));
      if (diff.movedFrom !== null) {
        chip.append(make('span', 'axis-2d-roster-move', `${BattleReplayEngine.fmtCoord(diff.movedFrom)}→${BattleReplayEngine.fmtCoord(diff.movedTo ?? unit.position)}`));
      }
      if (unit.count !== null) chip.append(make('span', 'axis-2d-roster-note', unit.count));
      for (const note of unit.notes || []) chip.append(make('span', 'axis-2d-roster-note', note));
      chip.addEventListener('click', ev => {
        measureTap2D(unit.id, ev.shiftKey);
      });
      chip.addEventListener('contextmenu', ev => {
        ev.preventDefault();
        ev.stopPropagation();
        measureTap2D(unit.id, true);
      });
      const peerBtn = btnByUnitId.get(unit.id);
      if (peerBtn) {
        chip.addEventListener('mouseenter', () => peerBtn.classList.add('is-peer-hover'));
        chip.addEventListener('mouseleave', () => peerBtn.classList.remove('is-peer-hover'));
        peerBtn.addEventListener('mouseenter', () => chip.classList.add('is-peer-hover'));
        peerBtn.addEventListener('mouseleave', () => chip.classList.remove('is-peer-hover'));
      }
      rosterChips.push(chip);
      rosterBar.append(chip);
    }
    axisRoot.append(rosterBar);

    const rangeButtons = [];
    let activeRangeIdx = null;
    const coverageNote = make('div', 'axis-coverage-note', '范围仅标示二维坐标覆盖，点击条目可在网格上高亮覆盖格。');
    function selectRange2D(idx) {
      activeRangeIdx = activeRangeIdx === idx ? null : idx;
      rangeButtons.forEach((b, bi) => b.setAttribute('aria-pressed', String(bi === activeRangeIdx)));
      const rg = activeRangeIdx === null ? null : frame.ranges[activeRangeIdx];
      let hitCells = 0;
      for (const c of cells) {
        const cx = Number(c.dataset.x), cy = Number(c.dataset.y);
        const cov = !!rg && (rg.is2D
          ? BattleReplayEngine.isCellCoveredByRange2D(rg, cx, cy)
          : (rg.intervals || []).some(([lo, hi]) => cx >= lo && cx <= hi));
        const isCenter = !!(rg?.area2d && rg.area2d.cx === cx && rg.area2d.cy === cy);
        c.classList.toggle('axis-covered', cov);
        c.classList.toggle('is-range-center', isCenter);
        if (cov) hitCells++;
      }
      coverageNote.textContent = rg
        ? `已高亮范围 ${activeRangeIdx + 1}「${rg.label}」（共覆盖 ${hitCells} 格），再次点击可取消。`
        : '范围仅标示二维坐标覆盖，点击条目可在网格上高亮覆盖格。';
      MCNameBadge.decorate(coverageNote);
    }

    const frameTrajs = Array.isArray(frame.trajectories) ? frame.trajectories.filter(t => t.points && t.points.length >= 2) : [];
    let activeTrajIdx = null;
    const trajButtons = [];
    function applyTrajCellHighlights2D() {
      const normalCells = new Set();
      const blockedCells = new Set();
      const shown = activeTrajIdx === null ? frameTrajs : (frameTrajs[activeTrajIdx] ? [frameTrajs[activeTrajIdx]] : []);
      for (const tr of shown) {
        if (tr.mode === 'none') continue;
        const traced = BattleReplayEngine.tracePath2D(tr.points);
        for (const c of traced.intermediate) {
          const k = `${c.x},${c.y}`;
          if (tr.blocked || tr.overLimit) blockedCells.add(k);
          else normalCells.add(k);
        }
      }
      for (const cell of cells) {
        const k = cell.dataset.position;
        cell.classList.toggle('is-traj-cell', normalCells.has(k) && !blockedCells.has(k));
        cell.classList.toggle('is-traj-blocked-cell', blockedCells.has(k));
      }
    }
    function selectTraj2D(idx) {
      activeTrajIdx = activeTrajIdx === idx ? null : idx;
      trajButtons.forEach((b, bi) => b.setAttribute('aria-pressed', String(bi === activeTrajIdx)));
      applyTrajCellHighlights2D();
      drawVector2D(lastPair?.ca || null, lastPair?.cb || null);
    }
    if (frameTrajs.length) {
      const trajBar = make('div', 'axis-trajs-bar');
      frameTrajs.forEach((tr, idx) => {
        const btn = make('button', 'axis-traj-pill' + (tr.blocked || tr.overLimit ? ' is-blocked' : tr.mode === 'none' ? ' is-none' : ''));
        btn.type = 'button';
        btn.setAttribute('aria-pressed', 'false');
        const modeTxt = tr.mode === 'free' ? '自由' : tr.mode === 'none' ? '无' : '直线';
        const chainTxt = tr.points.map(p => `(${p.x},${p.y})`).join('→');
        const lenTxt = tr.length !== null && tr.cap !== null ? ` · L=${tr.length}/Y${tr.cap}${tr.overLimit ? '(超出)' : ''}` : '';
        const noteTxt = tr.note ? ` · ${tr.note}` : '';
        btn.append(
          make('span', 'axis-traj-badge', `${tr.label}·${modeTxt}`),
          hostDocument.createTextNode(`${chainTxt}${lenTxt}${noteTxt}`)
        );
        btn.title = '点击单独高亮/取消隔离该轨迹途经格';
        btn.addEventListener('click', () => selectTraj2D(idx));
        trajButtons.push(btn);
        trajBar.append(btn);
      });
      axisRoot.append(trajBar);
      applyTrajCellHighlights2D();
    }

    if (frame.ranges && frame.ranges.length) {
      const rangesWrap = make('div', 'axis-ranges is-2d-ranges');
      frame.ranges.forEach((rg, idx) => {
        const region = make('button', 'axis-region');
        region.type = 'button';
        region.setAttribute('aria-pressed', 'false');
        const desc = rg.summary2d || (rg.intervals || []).map(([lo, hi]) => `[${lo}, ${hi}]`).join(' ∪ ');
        const rLabel = make('span', 'axis-region-label');
        rLabel.append(
          make('span', 'axis-range-number', String(idx + 1)),
          hostDocument.createTextNode(` ${rg.label} · 覆盖 ${desc}${rg.turns !== null ? ` · 剩余 ${rg.turns} 回合` : ''}`)
        );
        MCNameBadge.decorate(rLabel);
        region.append(rLabel);
        region.addEventListener('click', () => selectRange2D(idx));
        rangeButtons.push(region);
        rangesWrap.append(region);
      });
      axisRoot.append(rangesWrap, coverageNote);
      const transientIdx = frame.ranges.findIndex(r => !r.persistent);
      if (transientIdx >= 0) selectRange2D(transientIdx);
    }

    let lastPair = null;
    const currentZoom2D = () => { try { return zoom; } catch { return 1; } };
    // 虚线中点距离胶囊：真实欧氏距离 √S 保留 1 位小数，按 1/zoom 反向缩放保持屏幕恒定字号
    const appendDistLabel2D = (x1, y1, x2, y2, ca, cb, tone) => {
      const s = (ca.x - cb.x) * (ca.x - cb.x) + (ca.y - cb.y) * (ca.y - cb.y);
      const text = Math.sqrt(s).toFixed(1);
      const mx = (x1 + x2) / 2, my = (y1 + y2) / 2;
      const g = hostDocument.createElementNS(svgNS, 'g');
      g.setAttribute('class', 'axis-2d-dist-label is-' + tone);
      g.setAttribute('data-mx', mx.toFixed(2));
      g.setAttribute('data-my', my.toFixed(2));
      const z = currentZoom2D();
      g.setAttribute('transform', `translate(${mx.toFixed(2)},${my.toFixed(2)}) scale(${(1 / (z > 0 ? z : 1)).toFixed(4)})`);
      const w = Math.round(text.length * 6.6 + 12), h = 16;
      const rect = hostDocument.createElementNS(svgNS, 'rect');
      rect.setAttribute('x', String(-w / 2));
      rect.setAttribute('y', String(-h / 2));
      rect.setAttribute('width', String(w));
      rect.setAttribute('height', String(h));
      rect.setAttribute('rx', String(h / 2));
      const label = hostDocument.createElementNS(svgNS, 'text');
      label.setAttribute('x', '0');
      label.setAttribute('y', '0.5');
      label.setAttribute('text-anchor', 'middle');
      label.setAttribute('dominant-baseline', 'central');
      label.textContent = text;
      g.append(rect, label);
      labelSvg.append(g);
    };
    function drawVector2D(ca, cb) {
      const gw = grid.offsetWidth, gh = grid.offsetHeight;
      vectorSvg.replaceChildren();
      labelSvg.replaceChildren();
      if (!gw || !gh) return;
      vectorSvg.setAttribute('viewBox', `0 0 ${gw} ${gh}`);
      labelSvg.setAttribute('viewBox', `0 0 ${gw} ${gh}`);
      const shownTrajs = activeTrajIdx === null ? frameTrajs : (frameTrajs[activeTrajIdx] ? [frameTrajs[activeTrajIdx]] : []);
      const coveredMoveEnds = new Set(shownTrajs.map(tr => {
        const p0 = tr.points[0], pN = tr.points[tr.points.length - 1];
        return `${p0.x},${p0.y}->${pN.x},${pN.y}`;
      }));
      for (const seg of moveSegments) {
        if (coveredMoveEnds.has(`${seg.from.x},${seg.from.y}->${seg.to.x},${seg.to.y}`)) continue;
        const cFrom = cellByKey.get(`${seg.from.x},${seg.from.y}`);
        const cTo = cellByKey.get(`${seg.to.x},${seg.to.y}`);
        if (!cFrom || !cTo) continue;
        const mx1 = cFrom.offsetLeft + cFrom.offsetWidth / 2;
        const my1 = cFrom.offsetTop + cFrom.offsetHeight / 2;
        const mx2 = cTo.offsetLeft + cTo.offsetWidth / 2;
        const my2 = cTo.offsetTop + cTo.offsetHeight / 2;
        const mLine = hostDocument.createElementNS(svgNS, 'line');
        mLine.setAttribute('x1', String(mx1));
        mLine.setAttribute('y1', String(my1));
        mLine.setAttribute('x2', String(mx2));
        mLine.setAttribute('y2', String(my2));
        mLine.setAttribute('stroke', 'rgba(130, 198, 255, 0.78)');
        mLine.setAttribute('stroke-width', '1.8');
        mLine.setAttribute('stroke-dasharray', '4 2.5');
        mLine.setAttribute('stroke-linecap', 'round');
        mLine.setAttribute('vector-effect', 'non-scaling-stroke');
        const mOrigin = hostDocument.createElementNS(svgNS, 'circle');
        mOrigin.setAttribute('cx', String(mx1));
        mOrigin.setAttribute('cy', String(my1));
        mOrigin.setAttribute('r', '2.5');
        mOrigin.setAttribute('fill', 'rgba(130, 198, 255, 0.88)');
        vectorSvg.append(mLine, mOrigin);
        appendDistLabel2D(mx1, my1, mx2, my2, seg.from, seg.to, 'move');
      }
      for (const tr of shownTrajs) {
        const pts = tr.points.map(p => {
          const cell = cellByKey.get(`${p.x},${p.y}`);
          return cell ? { p, x: cell.offsetLeft + cell.offsetWidth / 2, y: cell.offsetTop + cell.offsetHeight / 2 } : null;
        }).filter(Boolean);
        if (pts.length < 2) continue;
        const isBad = tr.blocked || tr.overLimit;
        const stroke = isBad ? 'rgba(240, 124, 124, 0.92)'
          : tr.mode === 'free' ? 'rgba(114, 212, 198, 0.92)'
            : tr.mode === 'none' ? 'rgba(184, 160, 234, 0.88)'
              : 'rgba(130, 198, 255, 0.88)';
        const poly = hostDocument.createElementNS(svgNS, 'polyline');
        poly.setAttribute('points', pts.map(it => `${it.x},${it.y}`).join(' '));
        poly.setAttribute('fill', 'none');
        poly.setAttribute('stroke', stroke);
        poly.setAttribute('stroke-width', tr.mode === 'free' ? '2.2' : '1.9');
        if (tr.mode === 'none') poly.setAttribute('stroke-dasharray', '2 4');
        else if (tr.mode === 'straight') poly.setAttribute('stroke-dasharray', '5 3');
        poly.setAttribute('stroke-linecap', 'round');
        poly.setAttribute('stroke-linejoin', 'round');
        poly.setAttribute('vector-effect', 'non-scaling-stroke');
        vectorSvg.append(poly);
        pts.forEach((it, idx) => {
          const isEnd = idx === pts.length - 1;
          if (isEnd && isBad) {
            const xMark = hostDocument.createElementNS(svgNS, 'path');
            xMark.setAttribute('d', `M${it.x - 4},${it.y - 4}L${it.x + 4},${it.y + 4}M${it.x + 4},${it.y - 4}L${it.x - 4},${it.y + 4}`);
            xMark.setAttribute('stroke', stroke);
            xMark.setAttribute('stroke-width', '2.1');
            xMark.setAttribute('stroke-linecap', 'round');
            vectorSvg.append(xMark);
            return;
          }
          const dot = hostDocument.createElementNS(svgNS, 'circle');
          dot.setAttribute('cx', String(it.x));
          dot.setAttribute('cy', String(it.y));
          dot.setAttribute('r', idx === 0 ? '2.8' : isEnd ? '3.3' : '3.8');
          dot.setAttribute('fill', stroke);
          vectorSvg.append(dot);
        });
        const midIdx = Math.floor((pts.length - 1) / 2);
        const aPt = pts[midIdx], bPt = pts[midIdx + 1];
        const mx = (aPt.x + bPt.x) / 2, my = (aPt.y + bPt.y) / 2;
        const badgeText = tr.mode === 'free' && tr.length !== null
          ? (tr.cap !== null ? `L=${tr.length}/${tr.cap}` : `L=${tr.length}`)
          : isBad ? '受阻'
            : tr.mode === 'none' ? '无轨迹'
              : null;
        if (badgeText) {
          const g = hostDocument.createElementNS(svgNS, 'g');
          g.setAttribute('class', 'axis-2d-dist-label ' + (isBad ? 'is-traj-blocked' : tr.mode === 'free' ? 'is-traj-free' : 'is-move'));
          g.setAttribute('data-mx', mx.toFixed(2));
          g.setAttribute('data-my', my.toFixed(2));
          const z = currentZoom2D();
          g.setAttribute('transform', `translate(${mx.toFixed(2)},${my.toFixed(2)}) scale(${(1 / (z > 0 ? z : 1)).toFixed(4)})`);
          const w = Math.round(badgeText.length * 6.8 + 12), h = 16;
          const rect = hostDocument.createElementNS(svgNS, 'rect');
          rect.setAttribute('x', String(-w / 2)); rect.setAttribute('y', String(-h / 2));
          rect.setAttribute('width', String(w)); rect.setAttribute('height', String(h)); rect.setAttribute('rx', String(h / 2));
          const lbl = hostDocument.createElementNS(svgNS, 'text');
          lbl.setAttribute('x', '0'); lbl.setAttribute('y', '0.5');
          lbl.setAttribute('text-anchor', 'middle'); lbl.setAttribute('dominant-baseline', 'central');
          lbl.textContent = badgeText;
          g.append(rect, lbl);
          labelSvg.append(g);
        }
      }
      if (!ca || !cb) return;
      const cellA = cellByKey.get(`${ca.x},${ca.y}`);
      const cellB = cellByKey.get(`${cb.x},${cb.y}`);
      if (!cellA || !cellB || (ca.x === cb.x && ca.y === cb.y)) return;
      const x1 = cellA.offsetLeft + cellA.offsetWidth / 2;
      const y1 = cellA.offsetTop + cellA.offsetHeight / 2;
      const x2 = cellB.offsetLeft + cellB.offsetWidth / 2;
      const y2 = cellB.offsetTop + cellB.offsetHeight / 2;
      if (ca.x !== cb.x && ca.y !== cb.y) {
        const ortho = hostDocument.createElementNS(svgNS, 'polyline');
        ortho.setAttribute('points', `${x1},${y1} ${x2},${y1} ${x2},${y2}`);
        ortho.setAttribute('fill', 'none');
        ortho.setAttribute('stroke', 'rgba(214, 196, 245, 0.28)');
        ortho.setAttribute('stroke-width', '1.1');
        ortho.setAttribute('stroke-dasharray', '2 3');
        ortho.setAttribute('vector-effect', 'non-scaling-stroke');
        vectorSvg.append(ortho);
      }
      const line = hostDocument.createElementNS(svgNS, 'line');
      line.setAttribute('x1', String(x1));
      line.setAttribute('y1', String(y1));
      line.setAttribute('x2', String(x2));
      line.setAttribute('y2', String(y2));
      line.setAttribute('stroke', 'rgba(246, 208, 122, 0.72)');
      line.setAttribute('stroke-width', '1.65');
      line.setAttribute('stroke-dasharray', '5 3');
      line.setAttribute('stroke-linecap', 'round');
      line.setAttribute('vector-effect', 'non-scaling-stroke');
      const dotA = hostDocument.createElementNS(svgNS, 'circle');
      dotA.setAttribute('cx', String(x1));
      dotA.setAttribute('cy', String(y1));
      dotA.setAttribute('r', '2.5');
      dotA.setAttribute('fill', 'rgba(226, 212, 248, 0.85)');
      const dotB = hostDocument.createElementNS(svgNS, 'circle');
      dotB.setAttribute('cx', String(x2));
      dotB.setAttribute('cy', String(y2));
      dotB.setAttribute('r', '2.9');
      dotB.setAttribute('fill', 'rgba(250, 214, 128, 0.92)');
      vectorSvg.append(line, dotA, dotB);
      appendDistLabel2D(x1, y1, x2, y2, ca, cb, 'measure');
    }

    const distanceName = d => d === 0 ? '贴身' : d <= 2 ? '近程' : d <= 5 ? '中程' : d <= 10 ? '远程' : '超距';
    function updateDistanceReadout2D() {
      if (!refValid2D(measureOriginUnitId)) measureOriginUnitId = axisUnits[0].id;
      const originShown = replayMeasureArmed !== 'origin';
      const hasTarget = !replayMeasureArmed && refValid2D(measureTargetUnitId) && measureTargetUnitId !== measureOriginUnitId;
      const a = originShown ? unitOfRef2D(measureOriginUnitId) : null;
      const b = hasTarget ? unitOfRef2D(measureTargetUnitId) : null;
      const ca = originShown ? refCoord2D(measureOriginUnitId) : null;
      const cb = hasTarget ? refCoord2D(measureTargetUnitId) : null;
      lastPair = ca && cb ? { ca, cb } : null;
      const mkTag = (u, c) => {
        if (!u) return make('span', 'axis-readout-unit is-cell', `坐标格(${c.x}, ${c.y})`);
        const t = make('span', 'axis-readout-unit', u.name);
        if (u.mc !== null) t.append(MCNameBadge.badge(hostDocument, u.mc));
        if (u.faction) t.dataset.faction = u.faction;
        return t;
      };
      readout.classList.toggle('is-armed', !!replayMeasureArmed);
      if (ca && cb) {
        const dx = Math.abs(ca.x - cb.x), dy = Math.abs(ca.y - cb.y), s = dx * dx + dy * dy;
        const dist = BattleReplayEngine.distS(s);
        readout.replaceChildren(
          mkTag(a, ca),
          hostDocument.createTextNode(' → '),
          mkTag(b, cb),
          hostDocument.createTextNode(`：距离 ${dist}（${distanceName(dist)} · ΔX=${dx}, ΔY=${dy}, S=${s} · 实距 ${Math.sqrt(s).toFixed(1)}）${b?.count ? ` · ${b.count}` : ''}`)
        );
      } else if (ca) {
        readout.replaceChildren(
          hostDocument.createTextNode('起点已设为 '),
          mkTag(a, ca),
          hostDocument.createTextNode(' · 请点击目标单位或坐标格测距（再点起点可取消）')
        );
      } else {
        readout.replaceChildren(hostDocument.createTextNode('已取消测距 · 请点击任意单位或坐标格设为新测距起点'));
      }
      syncMeasureSelect2D(0);
      syncMeasureSelect2D(1);
      selectors.forEach((sel, idx) => {
        const f = (idx === 0 ? a : b)?.faction;
        if (f) sel.dataset.faction = f;
        else delete sel.dataset.faction;
        MCNameBadge.syncSelect(sel);
      });
      const keyOrigin = ca ? `${ca.x},${ca.y}` : null;
      const keyTarget = cb ? `${cb.x},${cb.y}` : null;
      const origIsCell = originShown && isCellRef2D(measureOriginUnitId);
      const targIsCell = hasTarget && isCellRef2D(measureTargetUnitId);
      for (const c of cells) {
        c.classList.toggle('is-origin-cell', c.dataset.position === keyOrigin);
        c.classList.toggle('is-target-cell', c.dataset.position === keyTarget);
        c.classList.toggle('is-measure-cell-origin', origIsCell && c.dataset.position === keyOrigin);
        c.classList.toggle('is-measure-cell-target', targIsCell && c.dataset.position === keyTarget);
      }
      const origId = a?.id || '', targId = b?.id || '';
      for (const btn of buttons) {
        const isOrig = btn.dataset.unitId === origId;
        const isTarg = btn.dataset.unitId === targId;
        btn.classList.toggle('axis-origin', isOrig);
        btn.setAttribute('aria-pressed', String(isTarg));
        const om = btn.querySelector('.axis-origin-marker');
        const tm = btn.querySelector('.axis-target-marker');
        if (om) om.hidden = !isOrig;
        if (tm) tm.hidden = !isTarg;
      }
      for (const chip of rosterChips) {
        const isOrig = chip.dataset.unitId === origId;
        const isTarg = chip.dataset.unitId === targId;
        chip.classList.toggle('is-origin', isOrig);
        chip.setAttribute('aria-pressed', String(isTarg));
      }
      if (typeof hostWindow.requestAnimationFrame === 'function') {
        hostWindow.requestAnimationFrame(() => drawVector2D(ca, cb));
      } else {
        drawVector2D(ca, cb);
      }
    }

    selectors[0].addEventListener('change', () => { if (selectors[0].value) applyMeasureOrigin2D(selectors[0].value); });
    selectors[1].addEventListener('change', () => { if (selectors[1].value) applyMeasureTarget2D(selectors[1].value); });
    updateDistanceReadout2D();

    const MIN_ZOOM = 0.5, MAX_ZOOM = 3.2;
    const savedCam = replayCamera2D && replayCamera2D.battleKey === replayBattleKey ? replayCamera2D : null;
    let zoom = savedCam ? savedCam.zoom : 1;
    let panX = savedCam ? savedCam.panX : 0;
    let panY = savedCam ? savedCam.panY : 0;
    let baseCellPx = savedCam?.baseCellPx || 44;
    let stageW = savedCam?.stageW || 0;
    let stageH = savedCam?.stageH || 0;
    let cameraReady = Boolean(savedCam && savedCam.stageW > 0 && savedCam.stageH > 0);
    let appliedOnce = false;
    const boardWidth = () => grid.offsetWidth || (cols * baseCellPx + (cols - 1) * 2 + 6);
    const boardHeight = () => grid.offsetHeight || (rows * baseCellPx + (rows - 1) * 2 + 6);

    function saveReplayCam() {
      replayCamera2D = { battleKey: replayBattleKey, zoom, panX, panY, stageW, stageH, baseCellPx };
    }
    function clampCamera() {
      if (!stageW || !stageH) return;
      const bw = boardWidth() * zoom, bh = boardHeight() * zoom;
      const mx = Math.min(100, Math.max(40, stageW * 0.25));
      const my = Math.min(100, Math.max(40, stageH * 0.25));
      const cx = (stageW - bw) / 2, cy = (stageH - bh) / 2;
      panX = Math.max(Math.min(cx, mx - bw), Math.min(Math.max(cx, stageW - mx), panX));
      panY = Math.max(Math.min(cy, my - bh), Math.min(Math.max(cy, stageH - my), panY));
    }
    function applyCamera() {
      clampCamera();
      const bw = boardWidth() * zoom, bh = boardHeight() * zoom;
      grid.style.transform = `translate(${panX.toFixed(2)}px,${panY.toFixed(2)}px) scale(${zoom.toFixed(4)})`;
      xRulerTrack.style.width = `${bw.toFixed(2)}px`;
      xRulerTrack.style.padding = `0 ${(3 * zoom).toFixed(2)}px`;
      xRulerTrack.style.gap = `${(2 * zoom).toFixed(2)}px`;
      xRulerTrack.style.transform = `translateX(${panX.toFixed(2)}px)`;
      yRulerTrack.style.height = `${bh.toFixed(2)}px`;
      yRulerTrack.style.padding = `${(3 * zoom).toFixed(2)}px 0`;
      yRulerTrack.style.gap = `${(2 * zoom).toFixed(2)}px`;
      yRulerTrack.style.transform = `translateY(${panY.toFixed(2)}px)`;
      btnZoomReset.textContent = `${Math.round(zoom * 100)}%`;
      scroll.dataset.zoom = zoom.toFixed(3);
      const invZoom = (1 / (zoom > 0 ? zoom : 1)).toFixed(4);
      for (const g of labelSvg.querySelectorAll('.axis-2d-dist-label')) g.setAttribute('transform', `translate(${g.getAttribute('data-mx')},${g.getAttribute('data-my')}) scale(${invZoom})`);
      saveReplayCam();
    }
    function resetCamera() {
      zoom = 1;
      const bw = boardWidth(), bh = boardHeight();
      panX = (stageW - bw) / 2;
      panY = (stageH - bh) / 2;
      if ((bw > stageW + 4 || bh > stageH + 4) && lastPair) {
        const cA = cellByKey.get(`${lastPair.ca.x},${lastPair.ca.y}`);
        const cB = cellByKey.get(`${lastPair.cb.x},${lastPair.cb.y}`);
        if (cA && cB) {
          const focusX = (cA.offsetLeft + cA.offsetWidth / 2 + cB.offsetLeft + cB.offsetWidth / 2) / 2;
          const focusY = (cA.offsetTop + cA.offsetHeight / 2 + cB.offsetTop + cB.offsetHeight / 2) / 2;
          if (bw > stageW + 4) panX = stageW / 2 - focusX;
          if (bh > stageH + 4) panY = stageH / 2 - focusY;
        }
      }
      applyCamera();
    }
    function zoomAt(nextZoom, sx, sy) {
      const clamped = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, nextZoom));
      if (Math.abs(clamped - zoom) < 0.0005) return;
      const wx = (sx - panX) / zoom, wy = (sy - panY) / zoom;
      zoom = clamped;
      panX = sx - wx * zoom;
      panY = sy - wy * zoom;
      applyCamera();
    }

    const setReplayWheelActive = flag => {
      const next = Boolean(flag);
      replayWheelActive2D = next;
      scroll.classList.toggle('is-wheel-active', next);
      scroll.dataset.wheelActive = String(next);
      scrollHint.textContent = next ? HINT_ACTIVE : HINT_INACTIVE;
    };
    scroll.addEventListener('mouseleave', () => setReplayWheelActive(false));
    const onOutsidePointerDown = ev => {
      if (!replayWheelActive2D) return;
      const path = typeof ev.composedPath === 'function' ? ev.composedPath() : [];
      if (!path.includes(scroll) && !path.includes(hud)) {
        setReplayWheelActive(false);
      }
    };
    hostDocument.addEventListener('pointerdown', onOutsidePointerDown, true);
    activeOutsideWheelCleanup = () => hostDocument.removeEventListener('pointerdown', onOutsidePointerDown, true);

    btnZoomIn.addEventListener('click', () => { setReplayWheelActive(true); zoomAt(zoom * 1.22, stageW / 2, stageH / 2); });
    btnZoomOut.addEventListener('click', () => { setReplayWheelActive(true); zoomAt(zoom / 1.22, stageW / 2, stageH / 2); });
    btnZoomReset.addEventListener('click', () => { setReplayWheelActive(true); resetCamera(); });

    stage.addEventListener('wheel', ev => {
      if (!replayWheelActive2D && !ev.ctrlKey && !ev.metaKey) return;
      ev.preventDefault();
      ev.stopPropagation();
      if (!stageW || !stageH) return;
      const rect = stage.getBoundingClientRect();
      const sx = Math.max(0, Math.min(stageW, ev.clientX - rect.left));
      const sy = Math.max(0, Math.min(stageH, ev.clientY - rect.top));
      const rawDelta = ev.deltaMode === 1 ? ev.deltaY * 32 : ev.deltaMode === 2 ? ev.deltaY * 240 : ev.deltaY;
      const clampedDelta = Math.max(-240, Math.min(240, rawDelta));
      zoomAt(zoom * Math.exp(-clampedDelta * 0.0016), sx, sy);
    }, { passive: false });

    let suppressClickUntil = 0;
    stage.addEventListener('click', ev => {
      setReplayWheelActive(true);
      if (Date.now() < suppressClickUntil) {
        ev.preventDefault();
        ev.stopPropagation();
        suppressClickUntil = 0;
      }
    }, true);

    let activePanCleanup = null;
    const startReplayPan = (ev, isPointer) => {
      if (isPointer && ev.pointerType === 'touch') return;
      if (ev.button !== 0 && ev.button !== 1) return;
      setReplayWheelActive(true);
      if (ev.button === 1) ev.preventDefault();
      activePanCleanup?.();
      const pid = isPointer ? ev.pointerId : null;
      const startX = ev.clientX, startY = ev.clientY, startPanX = panX, startPanY = panY;
      let didDrag = false;
      const holdTimer = hostWindow.setTimeout(() => { scroll.classList.add('is-panning'); }, 170);
      const moveEvt = isPointer ? 'pointermove' : 'mousemove';
      const upEvt = isPointer ? 'pointerup' : 'mouseup';
      const onMove = mv => {
        if (isPointer && mv.pointerId !== pid) return;
        const dx = mv.clientX - startX, dy = mv.clientY - startY;
        if (!didDrag && Math.hypot(dx, dy) > 4) {
          didDrag = true;
          hostWindow.clearTimeout(holdTimer);
          scroll.classList.add('is-panning');
        }
        if (didDrag || scroll.classList.contains('is-panning')) {
          if (mv.cancelable) mv.preventDefault();
          panX = startPanX + dx;
          panY = startPanY + dy;
          applyCamera();
        }
      };
      const onUp = up => {
        if (isPointer && up && up.pointerId !== undefined && up.pointerId !== pid) return;
        hostWindow.clearTimeout(holdTimer);
        scroll.classList.remove('is-panning');
        hostWindow.removeEventListener(moveEvt, onMove, true);
        hostWindow.removeEventListener(upEvt, onUp, true);
        if (isPointer) hostWindow.removeEventListener('pointercancel', onUp, true);
        if (activePanCleanup === onUp) activePanCleanup = null;
        if (didDrag) suppressClickUntil = Date.now() + 130;
      };
      activePanCleanup = onUp;
      hostWindow.addEventListener(moveEvt, onMove, true);
      hostWindow.addEventListener(upEvt, onUp, true);
      if (isPointer) hostWindow.addEventListener('pointercancel', onUp, true);
    };
    stage.addEventListener('pointerdown', ev => startReplayPan(ev, true), true);
    stage.addEventListener('mousedown', ev => { if (!activePanCleanup) startReplayPan(ev, false); }, true);

    let tStartX = 0, tStartY = 0, tStartPanX = 0, tStartPanY = 0;
    let pinchStartDist = 0, pinchStartZoom = 1, prevMidX = 0, prevMidY = 0;
    let didTouchGesture = false, touchHoldTimer = null;
    stage.addEventListener('touchstart', ev => {
      if (ev.touches.length >= 2) {
        ev.preventDefault();
        hostWindow.clearTimeout(touchHoldTimer);
        scroll.classList.add('is-panning');
        const t0 = ev.touches[0], t1 = ev.touches[1];
        pinchStartDist = Math.max(8, Math.hypot(t1.clientX - t0.clientX, t1.clientY - t0.clientY));
        pinchStartZoom = zoom;
        prevMidX = (t0.clientX + t1.clientX) / 2;
        prevMidY = (t0.clientY + t1.clientY) / 2;
        didTouchGesture = true;
      } else if (ev.touches.length === 1) {
        const t0 = ev.touches[0];
        tStartX = t0.clientX;
        tStartY = t0.clientY;
        tStartPanX = panX;
        tStartPanY = panY;
        didTouchGesture = false;
        hostWindow.clearTimeout(touchHoldTimer);
        touchHoldTimer = hostWindow.setTimeout(() => { scroll.classList.add('is-panning'); }, 180);
      }
    }, { passive: false });

    stage.addEventListener('touchmove', ev => {
      if (ev.touches.length >= 2) {
        ev.preventDefault();
        const t0 = ev.touches[0], t1 = ev.touches[1];
        const midX = (t0.clientX + t1.clientX) / 2, midY = (t0.clientY + t1.clientY) / 2;
        const dist = Math.max(8, Math.hypot(t1.clientX - t0.clientX, t1.clientY - t0.clientY));
        panX += midX - prevMidX;
        panY += midY - prevMidY;
        prevMidX = midX;
        prevMidY = midY;
        const rect = stage.getBoundingClientRect();
        const sx = midX - rect.left, sy = midY - rect.top;
        const nextZ = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, pinchStartZoom * (dist / pinchStartDist)));
        const wx = (sx - panX) / zoom, wy = (sy - panY) / zoom;
        zoom = nextZ;
        panX = sx - wx * zoom;
        panY = sy - wy * zoom;
        didTouchGesture = true;
        applyCamera();
      } else if (ev.touches.length === 1) {
        const t0 = ev.touches[0];
        const dx = t0.clientX - tStartX, dy = t0.clientY - tStartY;
        if (!didTouchGesture && Math.hypot(dx, dy) > 5) {
          didTouchGesture = true;
          hostWindow.clearTimeout(touchHoldTimer);
          scroll.classList.add('is-panning');
        }
        if (didTouchGesture || scroll.classList.contains('is-panning')) {
          ev.preventDefault();
          panX = tStartPanX + dx;
          panY = tStartPanY + dy;
          applyCamera();
        }
      }
    }, { passive: false });

    const onTouchEnd = ev => {
      hostWindow.clearTimeout(touchHoldTimer);
      if (ev.touches && ev.touches.length === 1) {
        tStartX = ev.touches[0].clientX;
        tStartY = ev.touches[0].clientY;
        tStartPanX = panX;
        tStartPanY = panY;
      } else if (!ev.touches || ev.touches.length === 0) {
        scroll.classList.remove('is-panning');
        if (didTouchGesture) suppressClickUntil = Date.now() + 140;
        didTouchGesture = false;
      }
    };
    stage.addEventListener('touchend', onTouchEnd);
    stage.addEventListener('touchcancel', onTouchEnd);

    const layoutReplayViewport = () => {
      if (!axisRoot.isConnected) return;
      const w = stage.clientWidth || 0;
      if (!w) return;
      const vw = scroll.clientWidth || 0;
      if (vw > 0) scroll.style.setProperty('--axis-view-width', `${vw}px`);
      const fitWCell = (w - 6 - (cols - 1) * 2) / Math.max(cols, 1);

      let nextBase, nextStageH;
      const bodyH = replayBody.clientHeight || 0;
      const nonViewportH = Math.max(136, (axisRoot.offsetHeight || 0) - (scroll.offsetHeight || 0));
      const drawerH = replayUnitsDrawer.hidden
        ? 0
        : (replayUnitsCollapsed ? (replayUnitsBar.offsetHeight || 34) : (replayUnitsDrawer.offsetHeight || 205));
      const edgeMode = isEdgeToEdgeMode();
      const isStacked = replayStageSplit.classList.contains('is-stacked');
      const rightOpen = replayStageSplit.classList.contains('is-right-open');
      const minCellPx = isStacked ? 40 : 36;
      if (isStacked && rightOpen && stackedAxisHeight !== null) {
        if (stackedAxisHeight < 150 && cameraReady) return;
        const budgetStageH = Math.max(170, Math.min(560, stackedAxisHeight - nonViewportH - 22));
        nextBase = Math.max(minCellPx, Math.min(56, Math.floor((budgetStageH - 8) / Math.max(rows, 1)), fitWCell));
        nextStageH = Math.round(budgetStageH);
      } else if (edgeMode && bodyH > 300) {
        const splitH = replayStageSplit.clientHeight || 0;
        const availAxisH = (isStacked && !rightOpen && splitH > 120)
          ? splitH
          : (bodyH - 22 - (drawerH > 0 ? drawerH + 10 : 0));
        const rawBudget = availAxisH - nonViewportH - 26;
        const budgetStageH = (isStacked && rightOpen)
          ? Math.max(190, Math.min(340, Math.round(availAxisH * 0.54) - nonViewportH + 96))
          : Math.max(160, Math.min(720, rawBudget));
        nextBase = Math.max(minCellPx, Math.min(56, Math.floor((budgetStageH - 8) / Math.max(rows, 1)), fitWCell));
        nextStageH = Math.round(budgetStageH);
      } else {
        const maxStageCap = replayUnitsCollapsed ? 520 : 420;
        nextBase = Math.max(minCellPx, Math.min(56, Math.floor((maxStageCap - 8) / Math.max(rows, 1)), fitWCell));
        const nextBoardH = rows * nextBase + (rows - 1) * 2 + 6;
        nextStageH = Math.min(maxStageCap, Math.max(210, Math.round(nextBoardH + 8)));
      }

      const sizeChanged = Math.abs(w - stageW) > 1 || Math.abs(nextStageH - stageH) > 2 || Math.abs(nextBase - baseCellPx) > 0.5;
      if (!appliedOnce || !cameraReady || sizeChanged) {
        appliedOnce = true;
        const prevW = stageW, prevH = stageH;
        const prevBw = cols * baseCellPx + (cols - 1) * 2 + 6;
        const prevBh = rows * baseCellPx + (rows - 1) * 2 + 6;
        const uCenter = (cameraReady && prevW > 0 && prevBw > 0) ? ((prevW / 2 - panX) / (prevBw * zoom)) : 0.5;
        const vCenter = (cameraReady && prevH > 0 && prevBh > 0) ? ((prevH / 2 - panY) / (prevBh * zoom)) : 0.5;
        stageW = w;
        stageH = nextStageH;
        baseCellPx = nextBase;
        grid.style.setProperty('--axis-2d-base-cell', `${nextBase.toFixed(2)}px`);
        scroll.style.setProperty('--axis-2d-stage-h', `${nextStageH}px`);
        if (!cameraReady) {
          cameraReady = true;
          resetCamera();
        } else {
          const newBw = cols * nextBase + (cols - 1) * 2 + 6;
          const newBh = rows * nextBase + (rows - 1) * 2 + 6;
          panX = w / 2 - uCenter * (newBw * zoom);
          panY = nextStageH / 2 - vCenter * (newBh * zoom);
          applyCamera();
        }
      }
      if (lastPair) drawVector2D(lastPair.ca, lastPair.cb);
    };
    activeReplayRelayout2D = layoutReplayViewport;

    if (typeof hostWindow.ResizeObserver === 'function') {
      activeAxisResizeObserver = new hostWindow.ResizeObserver(layoutReplayViewport);
      activeAxisResizeObserver.observe(scroll);
      activeAxisResizeObserver.observe(stage);
    }

    replayAxisMount.append(axisRoot);
    selectors.forEach(sel => MCNameBadge.enhanceSelect?.(sel));
    updateDistanceReadout2D();
    layoutReplayViewport();
  }

  function renderReplayUnits(frame) {
    replayUnitsMount.replaceChildren();
    const validUnits = frame.units.filter(u => u.HP || u.MP || u.SP || u.onAxis || u.position !== null);
    if (!validUnits.length) {
      replayUnitsDrawer.hidden = true;
      return;
    }
    replayUnitsDrawer.hidden = false;

    const blueCnt = validUnits.filter(u => u.faction === 'blue').length;
    const redCnt = validUnits.filter(u => u.faction === 'red').length;
    const otherCnt = validUnits.length - blueCnt - redCnt;
    replayUnitsSummary.replaceChildren(replayUnitsBarTitle);
    if (blueCnt > 0) replayUnitsSummary.append(make('span', 'replay-units-pill is-blue', `蓝方 ${blueCnt}`));
    if (redCnt > 0) replayUnitsSummary.append(make('span', 'replay-units-pill is-red', `红方 ${redCnt}`));
    if (otherCnt > 0 && !blueCnt && !redCnt) replayUnitsSummary.append(make('span', 'replay-units-pill', `参战 ${otherCnt}`));
    else if (otherCnt > 0) replayUnitsSummary.append(make('span', 'replay-units-pill', `其他 ${otherCnt}`));

    const actorUnits = validUnits.filter(u => (frame.activeActorIds || []).includes(u.id));
    if (actorUnits.length) {
      const p = make('span', 'replay-units-pill is-actor', `本步：${actorUnits.map(u => u.name).join('、')}`);
      MCNameBadge.decorate(p);
      replayUnitsSummary.append(p);
    }
    const hitUnits = validUnits.filter(u => !(frame.activeActorIds || []).includes(u.id) && (frame.hitTargetIds || []).includes(u.id));
    if (hitUnits.length) {
      const p = make('span', 'replay-units-pill is-hit', `受影响：${hitUnits.slice(0, 2).map(u => u.name).join('、')}${hitUnits.length > 2 ? ` 等${hitUnits.length}人` : ''}`);
      MCNameBadge.decorate(p);
      replayUnitsSummary.append(p);
    }
    syncUnitsDrawerUi();

    const hasFaction = validUnits.some(u => u.faction === 'blue' || u.faction === 'red');
    const groupsSpec = hasFaction
      ? [['blue', '蓝方阵营'], ['red', '红方阵营'], [null, '其他参战单位']]
      : [[null, '参战单位']];

    const wrap = make('div', 'replay-units-wrap');
    const actorSet = new Set(frame.activeActorIds || []);
    const hitSet = new Set(frame.hitTargetIds || []);

    for (const [side, sideLabel] of groupsSpec) {
      const listUnits = hasFaction
        ? validUnits.filter(u => u.faction === side)
        : validUnits;
      if (!listUnits.length) continue;

      const groupBox = make('div', 'vitals-group');
      // 全屏模式下各阵营按实际单位人数比例分配横向宽度，确保 4+2 / 5+1 / 3+3 等共 6 单位时均能在一行内等宽并排展示
      groupBox.style.setProperty('--group-weight', String(Math.max(1, listUnits.length)));
      groupBox.style.setProperty('--group-min-cols', String(Math.min(listUnits.length, 2)));
      const gHead = make('div', 'vitals-group-head');
      const dot = make('span', 'vitals-faction-dot' + (side ? ' is-' + side : ''));
      const gTitle = make('strong', '', sideLabel);
      const gCount = make('small', '', `${listUnits.length} 单位`);
      gHead.append(dot, gTitle, gCount);

      const cardList = make('div', 'vitals-card-list');
      for (const u of listUnits) {
        const diff = frame.diffs[u.id] || {};
        const defeated = u.HP && !u.HP.symbolic && u.HP.max > 0 && u.HP.current <= 0;
        const isBeneficialTarget = !actorSet.has(u.id)
          && hitSet.has(u.id)
          && (diff.HP || 0) >= 0
          && (diff.MP || 0) >= 0
          && (diff.SP || 0) >= 0
          && !diff.countFrom
          && ((diff.HP || 0) > 0 || (diff.MP || 0) > 0 || (diff.SP || 0) > 0 || ((diff.addedStatuses || []).length > 0 && frame.primaryStage?.baseTitle?.startsWith('战术动作')));
        const card = make('div', 'vitals-unit-card'
          + (u.faction ? ' is-' + u.faction : '')
          + (actorSet.has(u.id) ? ' is-current-actor' : '')
          + (isBeneficialTarget ? ' is-buff-target' : (!actorSet.has(u.id) && hitSet.has(u.id) ? ' is-hit-target' : ''))
          + (defeated ? ' is-defeated' : ''));
        card.dataset.unitId = u.id;

        // 头部：小圆头像 + 名称 + 位置/位移 + 集群减员 + 行动/受击/无法战斗标记
        const head = make('div', 'vitals-card-head');
        const titleRow = make('div', 'vitals-card-title');
        const avatarSlot = make('span', 'vitals-avatar-slot');
        avatarSlot.dataset.avatarName = u.fullName;
        const nameEl = make('strong', 'vitals-unit-name');
        MCNameBadge.setText(nameEl, u.name);
        titleRow.append(avatarSlot, nameEl);

        if (u.position !== null) {
          const arrow = BattleReplayEngine.fmtFacingArrow(u.direction);
          const facingTxt = arrow ? ` · ${arrow}` : '';
          const posText = diff.movedFrom !== null
            ? `${BattleReplayEngine.fmtPos(diff.movedFrom)}→${BattleReplayEngine.fmtCoord(diff.movedTo)}${facingTxt}`
            : `${BattleReplayEngine.fmtPos(u.position)}${facingTxt}`;
          const posBadge = make('span', 'vitals-unit-pos' + (diff.movedFrom !== null ? ' is-moved' : ''), posText);
          titleRow.append(posBadge);
        }
        if (u.count) {
          const cntText = diff.countFrom ? `${diff.countFrom}→${u.count}` : u.count;
          const cntBadge = make('span', 'vitals-cluster-badge' + (diff.countFrom ? ' is-changed' : ''), cntText);
          titleRow.append(cntBadge);
        }
        head.append(titleRow);

        const badges = make('div', 'vitals-card-badges');
        if (defeated) badges.append(make('span', 'vitals-defeated-tag', '无法战斗'));
        if (actorSet.has(u.id)) badges.append(make('span', 'vitals-actor-tag', '本步行动'));
        else if (isBeneficialTarget) badges.append(make('span', 'vitals-buff-tag', '受益'));
        else if (hitSet.has(u.id)) badges.append(make('span', 'vitals-hit-tag', '受影响'));
        if (badges.children.length) head.append(badges);
        card.append(head);

        // HP / MP / SP 资源条 + 扣减残影 + 差值徽标
        const resList = make('div', 'vitals-res-list');
        for (const kind of ['HP', 'MP', 'SP']) {
          const r = u[kind];
          if (!r) continue;
          const tone = miniToneClass(kind, r);
          const row = make('div', `vitals-res-row res-${kind.toLowerCase()}${tone}${r.symbolic ? ' is-symbolic' : ''}`);
          const keyEl = make('span', 'vitals-res-key');
          const iconEl = make('span', 'vitals-res-icon');
          iconEl.innerHTML = REPLAY_RES_SVGS[kind];
          keyEl.append(iconEl, hostDocument.createTextNode(kind));

          const trackEl = make('span', 'vitals-res-track');
          const dVal = diff[kind] || 0;
          if (!r.symbolic && dVal < 0 && r.max > 0) {
            const ghost = make('span', 'vitals-res-ghost');
            const prevRatio = Math.max(0, Math.min(100, (r.current - dVal) / r.max * 100));
            ghost.style.width = prevRatio + '%';
            trackEl.append(ghost);
          }
          const fillEl = make('span', 'vitals-res-fill');
          fillEl.style.width = (r.symbolic ? 0 : r.ratio) + '%';
          trackEl.append(fillEl);

          const rightEl = make('span', 'vitals-res-right');
          const valText = r.symbolic
            ? r.symbolic
            : `${BattleReplayEngine.fmtNum(r.current)}/${BattleReplayEngine.fmtNum(r.max)}(${r.pct}%)`;
          rightEl.append(make('span', 'vitals-res-val', valText));

          if (dVal !== 0) {
            const deltaCls = dVal > 0 ? 'is-gain' : `is-loss-${kind.toLowerCase()}`;
            const deltaBadge = make('span', 'vitals-res-delta ' + deltaCls, BattleReplayEngine.fmtSigned(dVal));
            rightEl.append(deltaBadge);
          }
          row.append(keyEl, trackEl, rightEl);
          resList.append(row);
        }
        if (resList.children.length) card.append(resList);

        // 状态栏（当前持有状态 + 本步新增/更新高亮 + 本步到期移除划线提示）
        const addedSet = new Set(diff.addedStatuses || []);
        const updatedSet = new Set(diff.updatedStatuses || []);
        const removedList = diff.removedStatuses || [];
        if ((u.statuses && u.statuses.length) || removedList.length) {
          const stStrip = make('div', 'replay-status-strip');
          for (const st of u.statuses || []) {
            const isAdded = addedSet.has(st.name);
            const isUpd = !isAdded && updatedSet.has(st.name);
            const cls = 'replay-status-pill' + (isAdded ? ' is-added' : isUpd ? ' is-updated' : '');
            const prefix = isAdded ? '+' : '';
            const suffix = st.turns !== null ? ` · ${st.turns}回合` : '';
            const stackTxt = st.stacks && st.stacks > 1 ? ` ×${st.stacks}` : '';
            const pill = make('span', cls, `${prefix}${st.name}${stackTxt}${suffix}`);
            if (st.detail) pill.title = `${st.name}：${st.detail}`;
            stStrip.append(pill);
          }
          for (const remName of removedList) {
            const pill = make('span', 'replay-status-pill is-removed', `-${remName} · 已移除`);
            pill.title = `${remName} 已在本阶段结束/移除`;
            stStrip.append(pill);
          }
          card.append(stStrip);
        }

        // 五维彩色图标条
        if (u.stats) {
          const attrStrip = make('div', 'vitals-attr-strip');
          for (const k of ['力', '敏', '体', '智', '精']) {
            const spec = REPLAY_FA_ATTR_ICONS[k];
            const chip = make('span', 'vitals-attr-chip');
            chip.dataset.attrTone = spec.tone;
            const ic = make('span', 'vitals-attr-icon');
            ic.setAttribute('aria-hidden', 'true');
            ic.innerHTML = `<svg viewBox="${spec.viewBox}" fill="currentColor"><path d="${spec.path}"/></svg>`;
            const b = make('b', '', k);
            const val = make('i', '', u.stats[k] != null ? String(u.stats[k]) : '-');
            chip.append(ic, b, val);
            attrStrip.append(chip);
          }
          card.append(attrStrip);
        }

        cardList.append(card);
      }

      groupBox.append(gHead, cardList);
      wrap.append(groupBox);
    }

    replayUnitsMount.append(wrap);
    activeReplayRelayout2D?.();
  }

  function positionReplay() {
    if (replayPanel.hidden || !open) return;
    if (isEdgeToEdgeMode()) {
      const fullVp = replaySafeViewport(0);
      replayPanel.dataset.side = replayTrueFullscreen ? 'true-fullscreen' : 'maximized';
      placeFixedViewportPanel(replayPanel, {
        left: fullVp.left,
        top: fullVp.top,
        width: fullVp.width,
        height: fullVp.height,
        edgeToEdge: true,
      });
      setStackedMode(fullVp.width < 720);
      syncUnitsDrawerUi();
      activeReplayRelayout2D?.();
      return;
    }
    if (replayCustomBox) {
      placeFixedViewportPanel(replayPanel, replayCustomBox);
      setStackedMode(replayCustomBox.width < 720);
      syncUnitsDrawerUi();
      activeReplayRelayout2D?.();
      return;
    }
    const openVp = replaySafeViewport(12);
    const gap = 10;
    const bounds = panel.getBoundingClientRect();
    const rightSpace = openVp.right - bounds.right - gap;
    const leftSpace = bounds.left - gap - openVp.left;
    const preferredMaxW = replayProseOpen ? 1040 : (replayLogOpen ? 960 : 680);
    let width = Math.min(preferredMaxW, openVp.width);
    let left;
    let side = 'right';
    if (rightSpace >= Math.min(width, 360)) {
      width = Math.min(width, rightSpace);
      left = bounds.right + gap;
    } else if (leftSpace >= Math.min(width, 360)) {
      width = Math.min(width, leftSpace);
      left = bounds.left - gap - width;
      side = 'left';
    } else {
      left = Math.max(openVp.left, Math.min(bounds.left, openVp.right - width));
      side = 'overlay';
    }
    const defaultMaxH = Math.min(replayProseOpen && replayLogOpen ? 720 : ((replayProseOpen || replayLogOpen) ? 680 : 640), openVp.height);
    const desiredLeft = replayFreePos ? replayFreePos.left : left;
    const desiredTop = replayFreePos ? replayFreePos.top : Math.max(openVp.top, bounds.top);
    replayPanel.dataset.side = side;
    const lockedH = replayUnitsFixedHostHeight !== null ? Math.min(replayUnitsFixedHostHeight, defaultMaxH)
      : (replayUnitsFill && !replayUnitsCollapsed && !replayUnitsDrawer.hidden ? defaultMaxH : undefined);
    placeFixedViewportPanel(replayPanel, {
      left: desiredLeft,
      top: desiredTop,
      width,
      height: lockedH,
      maxHeight: defaultMaxH,
    });
    setStackedMode(replayPanel.getBoundingClientRect().width < 720);
    syncUnitsDrawerUi();
    activeReplayRelayout2D?.();
  }

  function syncDirectoryTreeHighlight(frame, { scrollTree = true } = {}) {
    if (!frame || !replayBattleKey) return;
    let treeChanged = false;
    if (!expandedBattles.has(replayBattleKey)) {
      expandedBattles.add(replayBattleKey);
      treeChanged = true;
    }
    // 若在旧战斗中回放，自动展开旧战斗分类
    const currentBattle = index.battles.find(b => b.key === index.currentBattleKey);
    if (currentBattle?.key !== replayBattleKey && !historyExpanded) {
      historyExpanded = true;
      treeChanged = true;
    }
    if (!expanded.has(frame.roundKey)) {
      expanded.add(frame.roundKey);
      treeChanged = true;
    }
    selected = frame.primaryStage.key;
    if (treeChanged) {
      render();
      clampPosition();
    }
    shadow.querySelectorAll('.phase,.battle-link').forEach(btn => {
      btn.setAttribute('aria-current', String((btn.dataset.stageKey || btn.dataset.battleKey) === selected));
    });
    shadow.querySelectorAll('.replay-battle-btn').forEach(btn => {
      btn.setAttribute('aria-pressed', String(!replayPanel.hidden && btn.dataset.battleKey === replayBattleKey));
    });
    if (scrollTree) {
      const activeNode = shadow.querySelector(`.phase[data-stage-key="${CSS.escape(selected)}"]`);
      if (activeNode) {
        const listRect = list.getBoundingClientRect();
        const nodeRect = activeNode.getBoundingClientRect();
        if (nodeRect.top < listRect.top + 8) list.scrollTop += nodeRect.top - listRect.top - 16;
        else if (nodeRect.bottom > listRect.bottom - 8) list.scrollTop += nodeRect.bottom - listRect.bottom + 16;
      }
    }
  }

  // 严格检测酒馆是否正处于真实的生成状态（避免因主题把 #mes_stop 设为 opacity:0 而非 display:none 导致误判常亮！）
  function isSillyTavernGeneratingStrict() {
    try {
      const stopBtn = hostDocument.querySelector('#mes_stop');
      const sendBtn = hostDocument.querySelector('#send_but');
      if (!stopBtn || !stopBtn.getClientRects().length) return false;
      const stopStyle = hostWindow.getComputedStyle(stopBtn);
      if (stopStyle.display === 'none' || stopStyle.visibility === 'hidden' || parseFloat(stopStyle.opacity || '1') <= 0.05) {
        return false;
      }
      if (sendBtn) {
        const sendStyle = hostWindow.getComputedStyle(sendBtn);
        const sendVisible = sendBtn.getClientRects().length > 0
          && sendStyle.display !== 'none'
          && sendStyle.visibility !== 'hidden'
          && parseFloat(sendStyle.opacity || '1') > 0.05;
        // 仅当发送按钮已隐藏、停止按钮真正显露时才认定正在生成
        if (sendVisible) return false;
      }
      return true;
    } catch (_) {
      return false;
    }
  }

  function isPlaceholderReplyText(txt) {
    const t = String(txt || '').trim();
    return !t || t === '...' || t === '…';
  }

  function detectActiveReasoningLength(targetMsgId) {
    let len = liveReasoningBuffer.length;
    try {
      const stCtx = hostWindow?.SillyTavern?.getContext?.();
      const sp = stCtx?.streamingProcessor;
      const spReas = typeof sp?.reasoning === 'string'
        ? sp.reasoning
        : (typeof sp?.reasoning_buffer === 'string' ? sp.reasoning_buffer : '');
      if (spReas.length > len) len = spReas.length;

      const rawChat = stCtx?.chat;
      if (Array.isArray(rawChat) && targetMsgId >= 0 && rawChat[targetMsgId]) {
        const chatReas = String(rawChat[targetMsgId]?.extra?.reasoning || '');
        if (chatReas && (targetMsgId !== streamBaseline.untouchedAssistantId || chatReas !== streamBaseline.untouchedReasoning)) {
          if (chatReas.length > len) len = chatReas.length;
        }
      }

      if (targetMsgId >= 0) {
        const domMes = hostDocument.querySelector(`#chat .mes[mesid="${targetMsgId}"] .mes_reasoning`);
        const domTxt = (domMes?.textContent || '').trim();
        if (domTxt && (targetMsgId !== streamBaseline.untouchedAssistantId || domTxt !== streamBaseline.untouchedReasoning)) {
          if (domTxt.length > len) len = domTxt.length;
        }
      }
    } catch (_) {}
    return len;
  }

  // 融合酒馆 chat 数组与 StreamingProcessor.temp_text / STREAM_TOKEN_RECEIVED 实时缓冲：
  // 酒馆流式期间 chat[id].mes 会长期保持为 '...' 占位符直至生成结束才落盘，此处直接透传实时流缓冲，使目录推演与右侧正文同步逐字更新！
  function readLiveChatTexts(hostWin) {
    const base = ChatTexts.read(hostWin);
    let stCtx = null;
    try { stCtx = hostWin?.SillyTavern?.getContext?.() || null; } catch (_) {}
    const sp = stCtx?.streamingProcessor || null;
    const spText = typeof sp?.temp_text === 'string' && !isPlaceholderReplyText(sp.temp_text) ? sp.temp_text : '';
    const bufText = !isPlaceholderReplyText(liveStreamBuffer) ? liveStreamBuffer : '';
    const activeLiveText = spText || (isLiveStreaming ? bufText : '');

    if (!base) return null;
    if (!isLiveStreaming && !sp) return base;

    const cloned = base.slice();
    const spMsgId = Number.isInteger(sp?.messageId) ? sp.messageId : -1;
    const lastIdx = cloned.length - 1;

    // 剥离末尾流式占位符 '...'，避免将其误判为已输出正文
    if (lastIdx >= 0 && cloned[lastIdx].role === 'assistant' && isPlaceholderReplyText(cloned[lastIdx].text)) {
      cloned[lastIdx] = { ...cloned[lastIdx], text: activeLiveText || '' };
    }

    if (activeLiveText) {
      if (spMsgId >= 0 && spMsgId < cloned.length) {
        const cur = cloned[spMsgId];
        if (isPlaceholderReplyText(cur.text) || activeLiveText.length >= cur.text.length || cur.text === streamBaseline.untouchedAssistantText) {
          cloned[spMsgId] = { ...cur, role: 'assistant', text: activeLiveText };
        }
      } else if (spMsgId >= cloned.length) {
        cloned.push({ id: spMsgId, role: 'assistant', text: activeLiveText });
      } else if (lastIdx >= 0 && cloned[lastIdx].role === 'assistant' && (cloned[lastIdx].id > streamBaseline.maxIdBefore || cloned[lastIdx].text === streamBaseline.untouchedAssistantText)) {
        if (isPlaceholderReplyText(cloned[lastIdx].text) || activeLiveText.length > cloned[lastIdx].text.length || cloned[lastIdx].text === streamBaseline.untouchedAssistantText) {
          cloned[lastIdx] = { ...cloned[lastIdx], text: activeLiveText };
        }
      } else if (lastIdx < 0 || cloned[lastIdx].role !== 'assistant') {
        cloned.push({ id: lastIdx + 1, role: 'assistant', text: activeLiveText });
      }
    }
    return cloned;
  }

  function refreshLivePhaseFromChat() {
    if (liveGenPhase === 'idle') return;
    let stCtx = null;
    try { stCtx = hostWindow?.SillyTavern?.getContext?.() || null; } catch (_) {}
    const sp = stCtx?.streamingProcessor || null;
    if (Number.isInteger(sp?.messageId) && sp.messageId - 1 < streamBaseline.maxIdBefore) {
      streamBaseline.maxIdBefore = sp.messageId - 1;
    }

    const chatList = readLiveChatTexts(hostWindow);
    const last = chatList && chatList.length ? chatList[chatList.length - 1] : null;

    // 若重成/续写直接改写了既有末尾 assistant 楼层，检测到正文或思维链变动后立即解锁该楼层追踪
    if (last && last.role === 'assistant' && last.id === streamBaseline.untouchedAssistantId && streamBaseline.maxIdBefore >= last.id) {
      const reasNow = detectActiveReasoningLength(last.id);
      if (last.text !== streamBaseline.untouchedAssistantText || reasNow > streamBaseline.untouchedReasoning.length) {
        streamBaseline.maxIdBefore = last.id - 1;
        cotUserOpenByMsg.delete(String(last.id));
        cotScrollByMsg.delete(String(last.id));
      }
    }

    if (!last || last.role !== 'assistant' || (streamBaseline.maxIdBefore >= 0 && last.id <= streamBaseline.maxIdBefore)) {
      const pendingTargetId = Number.isInteger(sp?.messageId) ? sp.messageId : (last ? last.id + 1 : 0);
      const earlyReasLen = detectActiveReasoningLength(pendingTargetId);
      if (earlyReasLen > 0) {
        streamBaseline.assistantId = pendingTargetId;
        streamBaseline.currentChars = earlyReasLen;
        streamBaseline.nextReplyStarted = true;
        liveGenPhase = 'thinking';
        return;
      }
      liveGenPhase = 'waiting';
      streamBaseline.nextReplyStarted = false;
      streamBaseline.currentChars = 0;
      return;
    }

    const rawLen = (last.text || '').length;
    const reasLen = detectActiveReasoningLength(last.id);
    if (rawLen === 0) {
      if (reasLen > 0) {
        streamBaseline.assistantId = last.id;
        streamBaseline.currentChars = reasLen;
        streamBaseline.nextReplyStarted = true;
        liveGenPhase = 'thinking';
        return;
      }
      liveGenPhase = 'waiting';
      streamBaseline.nextReplyStarted = false;
      streamBaseline.currentChars = 0;
      return;
    }

    streamBaseline.assistantId = last.id;
    streamBaseline.currentChars = rawLen + reasLen;
    streamBaseline.nextReplyStarted = true;
    const probe = BattleReplayEngine.cleanBattleProse(last.text, { isTail: true });
    if (probe.isThinking && !probe.text && !BattleReplayEngine.matchActionBlocks(last.text).length) {
      liveGenPhase = 'thinking';
    } else {
      liveGenPhase = 'streaming';
    }
  }

  function currentTimelineOptions(targetBattle) {
    const total = ChatTexts.read(hostWindow)?.length ?? Math.max(1, messages.size);
    let liveTrailingMessage = null;
    if (isLiveStreaming && targetBattle) {
      const stageMsgIds = targetBattle.rounds.flatMap(r => r.stages.map(s => s.messageId));
      const maxBattleMsgId = stageMsgIds.length ? Math.max(...stageMsgIds) : -1;
      const chatList = readLiveChatTexts(hostWindow);
      if (chatList && chatList.length) {
        const lastMsg = chatList[chatList.length - 1];
        if (lastMsg && lastMsg.role === 'assistant' && lastMsg.id > maxBattleMsgId) {
          liveTrailingMessage = { id: lastMsg.id, text: lastMsg.text };
        }
      } else if (messages.size > 0 && liveGenPhase === 'streaming') {
        const maxId = Math.max(...messages.keys());
        if (maxId > maxBattleMsgId && maxId > streamBaseline.maxIdBefore) {
          liveTrailingMessage = { id: maxId, text: messages.get(maxId) || '' };
        }
      }
      if (!liveTrailingMessage && liveGenPhase === 'thinking') {
        const pendingId = streamBaseline.assistantId > maxBattleMsgId ? streamBaseline.assistantId : maxBattleMsgId + 1;
        if (detectActiveReasoningLength(pendingId) > 0) {
          liveTrailingMessage = { id: pendingId, text: '' };
        }
      }
    }
    return {
      streamingStageKeys: isLiveStreaming ? (index.streamingStageKeys || null) : null,
      messages,
      isLiveStreaming,
      liveTrailingMessage,
      applyTavernRegex: (text, info) => applyTavernDisplayRegex(text, info, total),
      allowProseHtml: makeProsePermissionProbe(total),
      proseCache: isLiveStreaming ? liveProseTemplates?.segments : null,
      proseChatLength: total,
      readExtraReasoning: readMessageExtraReasoning,
    };
  }

  function renderLivePendingReplay() {
    if (replayPanel.hidden) return;
    refreshLivePhaseFromChat();
    replayTitle.textContent = liveGenPhase === 'waiting' ? '实况战报 · 等待下一条输出' : '实况战报 · 正在输出';
    replayStepCounter.textContent = liveGenPhase === 'waiting' ? '等待首个字返回…' : '等待首个战术面板…';
    replayRange.max = '0';
    replayRange.value = '0';
    stageCurr.replaceChildren(make('span', 'replay-stage-curr-text', liveGenPhase === 'waiting' ? '已发送请求，等待下一条回复开始输出…' : '下一条回复已开始输出…'));
    stageMergedHint.textContent = '';
    btnPrevStage.disabled = true;
    btnNextStage.disabled = true;
    btnPrevRound.disabled = true;
    btnNextRound.disabled = true;

    syncBackdropUi();
    syncFollowUi();
    syncFullscreenUi();
    syncRightSplitUi();
    syncLiveBadgeUi();
    syncModeButtons();

    const emptyBox = make('div', 'battle-axis');
    const meta = make('div', 'axis-meta');
    meta.append(make('span', 'axis-caption', '实况待命'), make('span', 'axis-bounds', '等待战术阶段流入…'));
    syncReplayStatus();
    emptyBox.append(meta);
    replayAxisMount.replaceChildren(emptyBox);
    replayUnitsMount.replaceChildren();
    replayUnitsDrawer.hidden = true;
    if (replayLogOpen) {
      renderReplayLog(null, { scrollMode: 'none' });
    }

    if (replayProseOpen) {
      snapshotOpenCotScrollStates();
      clearProseViews();
      replayProseBody.replaceChildren();
      const chatList = readLiveChatTexts(hostWindow);
      const last = chatList && chatList.length ? chatList[chatList.length - 1] : null;
      const isNewAssistant = last && last.role === 'assistant' && (streamBaseline.maxIdBefore < 0 || last.id > streamBaseline.maxIdBefore);
      const pendingMsgId = isNewAssistant ? last.id : (streamBaseline.assistantId >= 0 ? streamBaseline.assistantId : 'live');
      const rawText = isNewAssistant ? last.text : '';
      const pendingCot = liveGenPhase !== 'waiting'
        ? BattleReplayEngine.resolveMessageReasoningRecord(pendingMsgId, rawText, {
            readExtraReasoning: readMessageExtraReasoning,
            isTailMsg: true,
          })
        : null;
      const { gaps, localThoughts = [], isThinking } = BattleReplayEngine.splitMessageProseWithRegex(rawText, {
        msgId: pendingMsgId,
        isTailMsg: true,
        applyTavernRegex: applyTavernDisplayRegex,
      });
      const cleaned = BattleReplayEngine.cleanBattleProse(gaps.join('\n\n'), { isTail: true });
      const liveLocalThought = localThoughts.filter(Boolean).join('\n\n').trim();
      const badgeInfo = computeProseStateBadge(null);
      replayProseStateTag.className = 'replay-prose-state-tag' + badgeInfo.cls;
      replayProseStateTag.textContent = badgeInfo.text;

      if (pendingCot) {
        replayProseBody.append(createCotCodexCard(pendingCot, { subtitle: '实况开场 · 思维推演' }));
      }

      if (liveGenPhase === 'waiting') {
        replayProseBody.append(make('div', 'replay-prose-waiting-banner', '⏳ 已发送请求，正在等待下一条回复开始输出…'));
      } else if (cleaned.text || liveLocalThought) {
        const segCard = make('article', 'replay-prose-seg is-active');
        const metaRow = make('div', 'replay-prose-seg-meta');
        metaRow.append(make('span', '', '✦ 下一条回复开场正文'));
        segCard.append(metaRow);
        if (liveLocalThought) {
          const drawer = createLocalThoughtDrawer({ id: `m${pendingMsgId}:pending-local`, localThought: liveLocalThought, text: cleaned.text }, true);
          if (drawer) segCard.append(drawer);
        }
        if (cleaned.text) {
          renderSanitizedProseHtml(segCard, cleaned.text, { showCaret: true });
        }
        replayProseBody.append(segCard);
        scrollProseBodyToTarget('stream-tail');
      } else if (pendingCot) {
        scrollProseBodyToTarget('stream-tail');
      } else if (isThinking || cleaned.isThinking) {
        replayProseBody.append(make('div', 'replay-prose-thinking-banner', '✦ 下一条回复已开始输出，正在推演战况逻辑…'));
      } else {
        replayProseBody.append(make('div', 'replay-prose-waiting-banner', '⏳ 下一条回复准备就绪，即将浮现正文…'));
      }
      syncCotToggleButtonUi();
    }
    positionReplay();
  }

  function renderReplayFrame({ scrollMode = 'center' } = {}) {
    if (replayPanel.hidden || !replayTimeline || !replayTimeline.frames.length) return;
    const total = replayTimeline.frames.length;
    replayCursor = Math.max(0, Math.min(replayCursor, total - 1));
    const frame = replayTimeline.frames[replayCursor];

    replayTitle.textContent = `${replayTimeline.battleTitle} · ${isLiveStreaming && liveFollowLocked ? '实况播放' : '战况回放'}`;
    replayStepCounter.textContent = `${frame.roundTitle} · 步 ${replayCursor + 1} / ${total}`;

    replayRange.max = String(Math.max(0, total - 1));
    replayRange.value = String(replayCursor);

    stageCurr.replaceChildren(
      createStageIcon(frame.primaryStage),
      (() => {
        const span = make('span', 'replay-stage-curr-text', `${frame.roundTitle} · ${frame.title}`);
        MCNameBadge.decorate(span);
        return span;
      })()
    );
    stageMergedHint.textContent = frame.subStagesLabel || '';

    btnPrevStage.disabled = replayCursor <= 0;
    btnNextStage.disabled = replayCursor >= total - 1;
    btnPrevRound.disabled = replayCursor <= 0;
    btnNextRound.disabled = nextRoundFrameIndex(replayCursor) === replayCursor;

    syncBackdropUi();
    syncFollowUi();
    syncFullscreenUi();
    syncRightSplitUi();
    syncLiveBadgeUi();
    syncModeButtons();

    renderReplayAxis(frame);
    renderReplayUnits(frame);
    syncReplayStatus();
    if (replayProseOpen) {
      renderReplayProse(frame, { scrollMode });
    }
    if (replayLogOpen) {
      renderReplayLog(frame, { scrollMode });
    }

    UnitAvatars.attach(replayPanel, [window, hostWindow]);
    attachReplayBackdrops(replayPanel);
    positionReplay();
    // 自动播放或跨楼时，单位数量可能变化。仅在用户停留于底部时跟随状态栏。
    if (statusAtBottom) replayBody.scrollTop = replayBody.scrollHeight;
  }

  function goToReplayFrame(nextIdx, { fromTimer = false, skipChatFollow = false } = {}) {
    if (!replayTimeline || !replayTimeline.frames.length) return;
    replayCursor = Math.max(0, Math.min(nextIdx, replayTimeline.frames.length - 1));
    if (isLiveStreaming) {
      liveFollowLocked = replayCursor >= replayTimeline.frames.length - 1;
    }
    lastProseAutoScrollLock = true;
    const frame = replayTimeline.frames[replayCursor];
    syncDirectoryTreeHighlight(frame);
    renderReplayFrame({ scrollMode: isLiveStreaming && liveFollowLocked ? 'stream-tail' : 'center' });

    if (replayFollowChat && !skipChatFollow && !isLiveStreaming) {
      const stage = frame.primaryStage;
      if (fromTimer) {
        if (messageElement(stage.messageId)) navigate(stage);
      } else {
        jumpGuard.request(index.battles.find(b => b.key === replayBattleKey) || stage, stage);
      }
    }
  }

  function openReplayForBattle(battleKey, initialStageKey = '') {
    tavernRegexCache.clear();
    liveProseTemplates = null;
    if (!isLiveStreaming && isSillyTavernGeneratingStrict()) {
      beginLiveGenerationTracking('dom');
    }
    // 核心默认规则：历史回放默认折叠同步正文、展开 100% 战况记录；实时播放默认同时开启同步正文（上 70%）与战况记录（下 30%）！
    replayProseUserOverride = null;
    replayProseOpen = isLiveStreaming;
    replayLogOpen = replayLogUserOverride !== null ? replayLogUserOverride : true;
    replayLogBarOverride = null;
    lastProseAutoScrollLock = true;

    const targetBattle = index.battles.find(b => b.key === battleKey)
      || index.battles.find(b => b.key === index.currentBattleKey)
      || index.battles[index.battles.length - 1];

    if (!targetBattle) {
      if (isLiveStreaming) {
        if (!contextPanel.hidden) closeContext(false);
        replayBattleKey = '__live_pending__';
        replayTimeline = null;
        liveFollowLocked = true;
        replayPanel.hidden = false;
        replayBarButton.setAttribute('aria-expanded', 'true');
        replayBarButton.title = '收起战况回放';
        renderLivePendingReplay();
        return;
      }
      setStatus('当前聊天暂无可回放的战斗');
      return;
    }
    if (!contextPanel.hidden) closeContext(false);

    const getBody = st => index.stageBodies?.get(st.key) || '';
    replayBattleKey = targetBattle.key;
    replayTimeline = BattleReplayEngine.buildBattleTimeline(targetBattle, getBody, currentTimelineOptions(targetBattle));
    if (!replayTimeline.frames.length) {
      setStatus('该场战斗暂无可解析的阶段数据');
      return;
    }

    if (initialStageKey && replayTimeline.stageToFrame.has(initialStageKey)) {
      replayCursor = replayTimeline.stageToFrame.get(initialStageKey);
      liveFollowLocked = replayCursor >= replayTimeline.frames.length - 1;
    } else if (!isLiveStreaming && selected && replayTimeline.stageToFrame.has(selected)) {
      replayCursor = replayTimeline.stageToFrame.get(selected);
      liveFollowLocked = replayCursor >= replayTimeline.frames.length - 1;
    } else {
      replayCursor = replayTimeline.frames.length - 1;
      liveFollowLocked = true;
    }

    replayPanel.hidden = false;
    replayBarButton.setAttribute('aria-expanded', 'true');
    replayBarButton.title = '收起战况回放';
    syncDirectoryTreeHighlight(replayTimeline.frames[replayCursor]);
    renderReplayFrame({ scrollMode: isLiveStreaming && liveFollowLocked ? 'stream-tail' : 'center' });
  }

  function closeReplay(restoreFocus = false, { byUser = false, fromDirectoryClose = false } = {}) {
    if ((byUser || restoreFocus) && !fromDirectoryClose && open) {
      replayDismissedDuringOpenSession = true;
    }
    stopReplayTimer();
    if (replayTrueFullscreen) {
      replayTrueFullscreen = false;
      releaseOsFullscreen();
    }
    replayPanel.hidden = true;
    clearProseViews();
    setReplayStatusOpen(false);
    replayBody.scrollTop = 0;
    replayBarButton.setAttribute('aria-expanded', 'false');
    replayBarButton.title = '打开战况回放';
    shadow.querySelectorAll('.replay-battle-btn').forEach(b => b.setAttribute('aria-pressed', 'false'));
    if (restoreFocus && replayBarButton.getClientRects().length) replayBarButton.focus();
  }

  // 当玩家展开「战斗目录」时：先等待 refresh() 同步最新聊天状态（防止刚出 {战斗结算} 尚未刷新时读到陈旧 currentBattleKey），若确认处于活跃战斗或流式输出则默认开启播放界面！
  function handleDirectoryOpenStateChange(isOpen) {
    if (!isOpen) {
      pendingAutoOpenReplayOnOpen = false;
      replayDismissedDuringOpenSession = false;
      closeReplay(false, { fromDirectoryClose: true });
      return;
    }
    replayDismissedDuringOpenSession = false;
    pendingAutoOpenReplayOnOpen = true;
  }

  function flushPendingAutoOpenReplay() {
    if (!pendingAutoOpenReplayOnOpen) return;
    pendingAutoOpenReplayOnOpen = false;
    if (!open || !replayPanel.hidden || replayDismissedDuringOpenSession) return;
    if (index.currentBattleKey || isLiveStreaming || isSillyTavernGeneratingStrict()) {
      openReplayForBattle(index.currentBattleKey || '');
    }
  }

  function syncReplayOnIndexRefresh() {
    if (open && replayPanel.hidden && !replayDismissedDuringOpenSession && (index.currentBattleKey || isLiveStreaming)) {
      pendingAutoOpenReplayOnOpen = false;
      openReplayForBattle(index.currentBattleKey || '');
      return;
    }
    if (replayPanel.hidden || !replayBattleKey) return;
    if (isLiveStreaming) refreshLivePhaseFromChat();
    if (
      replayBattleKey === '__live_pending__'
      || (isLiveStreaming && liveFollowLocked && index.currentBattleKey && index.currentBattleKey !== replayBattleKey)
    ) {
      const promoted = index.currentBattleKey || index.battles[index.battles.length - 1]?.key || '';
      if (promoted) replayBattleKey = promoted;
    }
    if (replayBattleKey === '__live_pending__') {
      renderLivePendingReplay();
      return;
    }
    const targetBattle = index.battles.find(b => b.key === replayBattleKey);
    if (!targetBattle) {
      closeReplay(false);
      return;
    }
    const prevStateSig = replayTimeline?.stateSignature || '';
    const prevCursor = replayCursor;
    const prevStageKey = replayTimeline?.frames[replayCursor]?.primaryStage?.key || '';
    const wasAtTail = !replayTimeline || replayCursor >= replayTimeline.frames.length - 1;
    const getBody = st => index.stageBodies?.get(st.key) || '';
    replayTimeline = BattleReplayEngine.buildBattleTimeline(targetBattle, getBody, currentTimelineOptions(targetBattle));
    if (!replayTimeline.frames.length) {
      closeReplay(false);
      return;
    }
    if ((isLiveStreaming && liveFollowLocked) || (wasAtTail && replayPlayState === 'paused')) {
      replayCursor = replayTimeline.frames.length - 1;
    } else if (prevStageKey && replayTimeline.stageToFrame.has(prevStageKey)) {
      replayCursor = replayTimeline.stageToFrame.get(prevStageKey);
    } else {
      replayCursor = Math.min(replayCursor, replayTimeline.frames.length - 1);
    }

    const combatStateChanged = prevStateSig !== replayTimeline.stateSignature || prevCursor !== replayCursor;
    if (combatStateChanged) {
      if (prevCursor !== replayCursor) lastProseAutoScrollLock = true;
      syncDirectoryTreeHighlight(replayTimeline.frames[replayCursor], { scrollTree: !isLiveStreaming || liveFollowLocked });
      renderReplayFrame({ scrollMode: isLiveStreaming && liveFollowLocked ? 'stream-tail' : 'center' });
    } else {
      syncRightSplitUi();
      syncLiveBadgeUi();
      if (replayProseOpen) {
        renderReplayProse(replayTimeline.frames[replayCursor], {
          scrollMode: isLiveStreaming && liveFollowLocked ? 'stream-tail' : 'none',
        });
      }
      if (replayLogOpen) {
        renderReplayLog(replayTimeline.frames[replayCursor], { scrollMode: 'none' });
      }
    }
  }

  // 当仅叙事正文流式增长（<action_info> 结构与阶段未变）时，跳过索引重绘与位置轴重建，直接 O(1) 刷新右侧正文！
  function syncReplayStreamingProseOnly() {
    if (replayPanel.hidden || !replayBattleKey) return;
    if (isLiveStreaming) refreshLivePhaseFromChat();
    if (replayBattleKey === '__live_pending__') {
      renderLivePendingReplay();
      return;
    }
    const targetBattle = index.battles.find(b => b.key === replayBattleKey);
    if (!targetBattle || !replayTimeline) return;
    BattleReplayEngine.attachTimelineProse(replayTimeline, targetBattle, currentTimelineOptions(targetBattle));
    replayTitle.textContent = `${replayTimeline.battleTitle} · ${isLiveStreaming && liveFollowLocked ? '实况播放' : '战况回放'}`;
    syncProseSplitUi();
    syncLiveBadgeUi();
    if (replayProseOpen) {
      renderReplayProse(replayTimeline.frames[replayCursor], {
        scrollMode: isLiveStreaming && liveFollowLocked ? 'stream-tail' : 'none',
      });
    }
  }

  // ---------- 酒馆流式生成四阶段监听（等待响应 -> 思考推演 -> 实况输出 -> 完结归位） ----------
  function scheduleStreamRefresh() {
    if (destroyed || streamThrottleTimer) return;
    streamThrottleTimer = hostWindow.setTimeout(() => {
      streamThrottleTimer = null;
      if (!destroyed) refresh();
    }, 135);
  }

  function appendStreamChunkToBuffer(target, chunk) {
    if (typeof chunk !== 'string' || !chunk || isPlaceholderReplyText(chunk)) return target;
    if (!target) return chunk;
    if (chunk === target) return target;
    if (chunk.length > target.length && chunk.startsWith(target.slice(0, Math.min(20, target.length)))) {
      return chunk;
    }
    return target + chunk;
  }

  function clearRegexCacheForMessage(msgId) {
    if (msgId == null) return;
    const prefix = `${msgId}:`;
    for (const k of [...tavernRegexCache.keys()]) {
      if (k === String(msgId) || k.startsWith(prefix)) {
        tavernRegexCache.delete(k);
      }
    }
  }

  function ensureStreamWatcher() {
    if (streamWatchInterval) return;
    streamWatchInterval = hostWindow.setInterval(() => {
      if (destroyed || !isLiveStreaming) {
        if (streamWatchInterval) {
          hostWindow.clearInterval(streamWatchInterval);
          streamWatchInterval = null;
        }
        return;
      }
      const chatList = readLiveChatTexts(hostWindow);
      const last = chatList && chatList.length ? chatList[chatList.length - 1] : null;
      const reasLen = detectActiveReasoningLength(last ? last.id : -1);
      const sig = last
        ? `${chatList.length}:${last.id}:${last.role}:${last.text.length}:${reasLen}`
        : `0:${liveStreamBuffer.length}:${reasLen}`;
      if (sig && sig !== lastStreamObservedSig) {
        lastStreamObservedSig = sig;
        lastStreamTokenAt = Date.now();
        refreshLivePhaseFromChat();
        syncLiveBadgeUi();
        scheduleStreamRefresh();
        return;
      }
      const idleMs = Date.now() - lastStreamTokenAt;
      const strictlyGenerating = isSillyTavernGeneratingStrict();
      const hasSp = !!hostWindow?.SillyTavern?.getContext?.()?.streamingProcessor;
      // 已开始接收 Token 后超过 2.8 秒无新字符且酒馆发送按钮已恢复（无活跃 StreamingProcessor），自动收束完结状态
      if (!hasSp && ((streamBaseline.nextReplyStarted && idleMs > 2800 && !strictlyGenerating) || (!streamBaseline.nextReplyStarted && idleMs > 9000 && !strictlyGenerating))) {
        handleLiveStreamEnd();
      }
    }, 180);
  }

  function beginLiveGenerationTracking(triggerSource) {
    if (destroyed) return;
    const wasStreaming = isLiveStreaming;
    if (!wasStreaming) {
      if (triggerSource !== 'token' && triggerSource !== 'reasoning') {
        liveStreamBuffer = '';
        liveReasoningBuffer = '';
      }
      let stCtx = null;
      try { stCtx = hostWindow?.SillyTavern?.getContext?.() || null; } catch (_) {}
      const sp = stCtx?.streamingProcessor || null;
      const rawChat = stCtx?.chat;
      const baseList = ChatTexts.read(hostWindow);
      const last = baseList && baseList.length ? baseList[baseList.length - 1] : null;

      streamBaseline.untouchedAssistantId = -1;
      streamBaseline.untouchedAssistantText = '';
      streamBaseline.untouchedReasoning = '';

      if (Number.isInteger(sp?.messageId)) {
        streamBaseline.maxIdBefore = sp.messageId - 1;
        streamBaseline.assistantId = sp.messageId;
      } else if (!last) {
        streamBaseline.maxIdBefore = -1;
        streamBaseline.assistantId = -1;
      } else if (last.role !== 'assistant') {
        streamBaseline.maxIdBefore = last.id;
        streamBaseline.assistantId = -1;
      } else if (isPlaceholderReplyText(last.text)) {
        // 酒馆已插入 '...' 流式占位楼层：该楼层即为本轮新回复！
        streamBaseline.maxIdBefore = last.id - 1;
        streamBaseline.assistantId = last.id;
      } else if (triggerSource === 'token' && !liveStreamBuffer) {
        // 无独立流缓冲（直接就地写入 chat[last].mes 的模式）
        streamBaseline.maxIdBefore = last.id - 1;
        streamBaseline.assistantId = last.id;
      } else {
        // 记录既有末尾 assistant 快照：若后续推入新楼层（id 增大）或重成/续写改写了该楼层，均可立即精确识别！
        streamBaseline.maxIdBefore = last.id;
        streamBaseline.assistantId = -1;
        streamBaseline.untouchedAssistantId = last.id;
        streamBaseline.untouchedAssistantText = last.text;
        streamBaseline.untouchedReasoning = String(rawChat?.[last.id]?.extra?.reasoning || '');
      }

      if (streamBaseline.assistantId >= 0) {
        cotUserOpenByMsg.delete(String(streamBaseline.assistantId));
        cotScrollByMsg.delete(String(streamBaseline.assistantId));
      }
      streamBaseline.currentChars = 0;
      streamBaseline.nextReplyStarted = false;
      lastStreamObservedSig = '';
      justFinishedMsgId = null;
      liveGenPhase = 'waiting';
      isLiveStreaming = true;
      lastStreamTokenAt = Date.now();
      replayProseUserOverride = null;

      if (!replayPanel.hidden) {
        stopReplayTimer();
        if (!replayTimeline || replayCursor >= replayTimeline.frames.length - 1) {
          liveFollowLocked = true;
        }
        replayProseOpen = true;
        lastProseAutoScrollLock = true;
      }
    } else {
      lastStreamTokenAt = Date.now();
    }
    refreshLivePhaseFromChat();
    if (!replayPanel.hidden) {
      syncProseSplitUi();
      syncLiveBadgeUi();
      if (replayProseOpen && replayTimeline?.frames[replayCursor]) {
        renderReplayProse(replayTimeline.frames[replayCursor], { scrollMode: liveFollowLocked ? 'stream-tail' : 'none' });
      }
      positionReplay();
    }
    ensureStreamWatcher();
    scheduleStreamRefresh();
  }

  function handleUserMessageSent() {
    if (destroyed) return;
    liveStreamBuffer = '';
    liveReasoningBuffer = '';
    // 用户刚发出下一回合行动指令：立即进入“等待下一条回复开始输出”监测态！
    beginLiveGenerationTracking('sent');
  }

  function handleLiveStreamStart(type, options, dryRun) {
    // 忽略酒馆插件/记忆总结器发起的 dryRun 预检调用（dryRun 不会触发 GENERATION_ENDED！）
    if (destroyed || dryRun === true || type === 'quiet') return;
    beginLiveGenerationTracking('start');
  }

  function handleLiveStreamToken(tokenOrText) {
    if (destroyed) return;
    if (typeof tokenOrText === 'string' && tokenOrText) {
      liveStreamBuffer = appendStreamChunkToBuffer(liveStreamBuffer, tokenOrText);
    }
    if (!isLiveStreaming) {
      beginLiveGenerationTracking('token');
      return;
    }
    lastStreamTokenAt = Date.now();
    refreshLivePhaseFromChat();
    syncLiveBadgeUi();
    scheduleStreamRefresh();
  }

  function handleLiveStreamFully(fullText) {
    if (destroyed) return;
    if (typeof fullText === 'string' && fullText && !isPlaceholderReplyText(fullText)) {
      liveStreamBuffer = fullText;
    }
    if (isLiveStreaming) {
      lastStreamTokenAt = Date.now();
      refreshLivePhaseFromChat();
      syncLiveBadgeUi();
      scheduleStreamRefresh();
    }
  }

  function handleLiveReasoningToken(reasChunk) {
    if (destroyed) return;
    if (typeof reasChunk === 'string' && reasChunk) {
      liveReasoningBuffer = appendStreamChunkToBuffer(liveReasoningBuffer, reasChunk);
    }
    if (!isLiveStreaming) {
      beginLiveGenerationTracking('reasoning');
      return;
    }
    lastStreamTokenAt = Date.now();
    refreshLivePhaseFromChat();
    syncLiveBadgeUi();
    scheduleStreamRefresh();
  }

  function handleLiveStreamEnd() {
    liveProseTemplates = null;
    if (destroyed) return;
    const finishedId = streamBaseline.assistantId >= 0
      ? streamBaseline.assistantId
      : (() => {
          const chatList = ChatTexts.read(hostWindow);
          const last = chatList && chatList.length ? chatList[chatList.length - 1] : null;
          return last && last.role === 'assistant' ? last.id : null;
        })();

    const hadActiveLive = isLiveStreaming || liveGenPhase !== 'idle';
    isLiveStreaming = false;
    liveGenPhase = 'idle';
    liveStreamBuffer = '';
    liveReasoningBuffer = '';
    if (finishedId !== null) {
      justFinishedMsgId = finishedId;
      clearRegexCacheForMessage(finishedId);
      if (hadActiveLive && finishedId === statusMessageId) {
        clearStatusMount();
        syncReplayStatus();
      }
    }
    if (streamThrottleTimer) {
      hostWindow.clearTimeout(streamThrottleTimer);
      streamThrottleTimer = null;
    }
    if (streamWatchInterval) {
      hostWindow.clearInterval(streamWatchInterval);
      streamWatchInterval = null;
    }
    syncLiveBadgeUi();
    if (hadActiveLive) {
      refresh();
      // 兼容部分酒馆版本先触发 GENERATION_ENDED 再落盘 chat[id].mes 的微任务时序差
      hostWindow.setTimeout(() => {
        if (!destroyed && !isLiveStreaming) {
          if (finishedId !== null) clearRegexCacheForMessage(finishedId);
          refresh();
        }
      }, 80);
    }
  }

  {
    const boundPairs = [];
    const bindEventSource = (emitter, evtName, fn) => {
      if (!emitter || !evtName) return;
      if (boundPairs.some(p => p.emitter === emitter && p.evtName === evtName && p.fn === fn)) return;
      if (typeof emitter.on === 'function') {
        emitter.on(evtName, fn);
        boundPairs.push({ emitter, evtName, fn });
        stops.push(() => {
          if (typeof emitter.removeListener === 'function') emitter.removeListener(evtName, fn);
          else if (typeof emitter.off === 'function') emitter.off(evtName, fn);
        });
      }
    };

    if (typeof eventOn === 'function' && typeof tavern_events !== 'undefined') {
      const bindTh = (key, fn) => {
        const evt = tavern_events[key];
        if (!evt) return;
        eventOn(evt, fn);
        if (typeof eventRemoveListener === 'function') stops.push(() => eventRemoveListener(evt, fn));
      };
      bindTh('MESSAGE_SENT', handleUserMessageSent);
      bindTh('MESSAGE_SWIPED', refreshSwipedStatus);
      bindTh('MESSAGE_SWIPE_DELETED', refreshSwipedStatus);
      bindTh('GENERATION_STARTED', handleLiveStreamStart);
      bindTh('STREAM_TOKEN_RECEIVED', handleLiveStreamToken);
      bindTh('STREAM_TOKEN_RECEIVED_INCREMENTALLY', handleLiveStreamToken);
      bindTh('STREAM_TOKEN_RECEIVED_FULLY', handleLiveStreamFully);
      bindTh('STREAM_REASONING_RECEIVED', handleLiveReasoningToken);
      bindTh('GENERATION_STOPPED', handleLiveStreamEnd);
      bindTh('GENERATION_ENDED', handleLiveStreamEnd);
      bindTh('CHARACTER_MESSAGE_RENDERED', handleLiveStreamEnd);
      bindTh('CHAT_CHANGED', () => {
        tavernRegexCache.clear();
        clearProseViews();
        cotUserOpenByMsg.clear();
        cotScrollByMsg.clear();
        localCotOpenBySeg.clear();
        justFinishedMsgId = null;
        handleLiveStreamEnd();
      });
    }

    try {
      const stCtx = hostWindow.SillyTavern?.getContext?.();
      const es = stCtx?.eventSource;
      const et = stCtx?.eventTypes || stCtx?.event_types || {};
      if (es) {
        if (typeof eventOn !== 'function' || typeof tavern_events === 'undefined' || !tavern_events.MESSAGE_SWIPED) {
          bindEventSource(es, et.MESSAGE_SWIPED || 'message_swiped', refreshSwipedStatus);
        }
        bindEventSource(es, et.MESSAGE_SENT || 'message_sent', handleUserMessageSent);
        bindEventSource(es, et.GENERATION_STARTED || 'generation_started', handleLiveStreamStart);
        bindEventSource(es, et.STREAM_TOKEN_RECEIVED || 'stream_token_received', handleLiveStreamToken);
        bindEventSource(es, et.STREAM_REASONING_RECEIVED || 'stream_reasoning_received', handleLiveReasoningToken);
        bindEventSource(es, et.GENERATION_STOPPED || 'generation_stopped', handleLiveStreamEnd);
        bindEventSource(es, et.GENERATION_ENDED || 'generation_ended', handleLiveStreamEnd);
        bindEventSource(es, et.CHARACTER_MESSAGE_RENDERED || 'character_message_rendered', handleLiveStreamEnd);
      }
    } catch (_) {}
  }

  // 事件绑定
  replayBarButton.addEventListener('click', () => {
    if (!replayPanel.hidden) closeReplay(false, { byUser: true });
    else openReplayForBattle(replayBattleKey && replayBattleKey !== '__live_pending__' ? replayBattleKey : (index.currentBattleKey || index.battles[index.battles.length - 1]?.key || ''));
  });
  replayCloseBtn.addEventListener('click', () => closeReplay(true, { byUser: true }));

  replayPickerBtn.addEventListener('click', () => {
    toggleActionPickerFromReplay();
  });

  replayLogBtn.addEventListener('click', () => {
    replayLogOpen = !replayLogOpen;
    replayLogUserOverride = replayLogOpen;
    if (replayLogOpen) replayLogBarOverride = null;
    syncRightSplitUi();
    if (replayLogOpen) {
      if (replayBattleKey === '__live_pending__') {
        renderLivePendingReplay();
      } else {
        renderReplayLog(replayTimeline?.frames[replayCursor] || null, {
          scrollMode: isLiveStreaming && liveFollowLocked ? 'stream-tail' : 'center',
        });
      }
    }
    positionReplay();
  });

  btnLogBarToggle.addEventListener('click', () => {
    replayLogBarOverride = true;
    syncRightSplitUi();
  });

  replayLogCompactBar.addEventListener('click', () => {
    replayLogBarOverride = false;
    syncRightSplitUi();
    if (replayTimeline?.frames[replayCursor]) {
      renderReplayLog(replayTimeline.frames[replayCursor], { scrollMode: 'center' });
    }
  });

  for (const b of [btnLogScopeAll, btnLogScopeRound]) {
    b.addEventListener('click', () => {
      replayLogScope = b.dataset.logScope;
      writeStorage(REPLAY_LOG_SCOPE_KEY, replayLogScope);
      syncRightSplitUi();
      if (replayLogOpen) {
        renderReplayLog(replayTimeline?.frames[replayCursor] || null, { scrollMode: 'center' });
      }
    });
  }

  replayProseBtn.addEventListener('click', () => {
    replayProseOpen = !replayProseOpen;
    replayProseUserOverride = replayProseOpen;
    lastProseAutoScrollLock = true;
    syncRightSplitUi();
    if (replayProseOpen) {
      if (replayBattleKey === '__live_pending__') {
        renderLivePendingReplay();
      } else if (replayTimeline?.frames[replayCursor]) {
        renderReplayProse(replayTimeline.frames[replayCursor], {
          scrollMode: isLiveStreaming && liveFollowLocked ? 'stream-tail' : 'center',
        });
      }
    }
    if (replayLogOpen && replayTimeline?.frames[replayCursor]) {
      renderReplayLog(replayTimeline.frames[replayCursor], { scrollMode: 'center' });
    }
    positionReplay();
  });

  replayLiveBtn.addEventListener('click', () => {
    if (!isLiveStreaming) return;
    if (!liveFollowLocked) {
      stopReplayTimer();
      liveFollowLocked = true;
      lastProseAutoScrollLock = true;
      if (index.currentBattleKey && index.currentBattleKey !== replayBattleKey) {
        replayBattleKey = index.currentBattleKey;
        syncReplayOnIndexRefresh();
      } else if (replayTimeline?.frames.length) {
        goToReplayFrame(replayTimeline.frames.length - 1, { skipChatFollow: true });
      }
    } else if (liveGenPhase === 'streaming' || liveGenPhase === 'thinking') {
      liveFollowLocked = false;
      syncLiveBadgeUi();
    }
  });

  btnProseCotToggle.addEventListener('click', () => {
    const cards = [...replayProseBody.querySelectorAll('.replay-cot-details')];
    if (!cards.length) return;
    const nextOpen = !cards.some(d => d.open);
    for (const d of cards) {
      d.open = nextOpen;
      if (d.dataset.msgId) cotUserOpenByMsg.set(d.dataset.msgId, nextOpen);
      updateCotCardSummaryHint(d);
    }
    syncCotToggleButtonUi();
    if (nextOpen && cards[0]) {
      replayProseBody.scrollTop = Math.max(0, cards[0].offsetTop - 6);
    }
  });

  for (const b of [btnScopeRound, btnScopeFrame]) {
    b.addEventListener('click', () => {
      replayProseScope = b.dataset.scope;
      writeStorage(REPLAY_PROSE_SCOPE_KEY, replayProseScope);
      lastProseAutoScrollLock = true;
      syncProseSplitUi();
      if (replayProseOpen && replayTimeline?.frames[replayCursor]) {
        renderReplayProse(replayTimeline.frames[replayCursor], { scrollMode: 'center' });
      }
    });
  }

  btnPrevStage.addEventListener('click', () => {
    stopReplayTimer();
    goToReplayFrame(replayCursor - 1);
  });
  btnNextStage.addEventListener('click', () => {
    stopReplayTimer();
    goToReplayFrame(replayCursor + 1);
  });
  btnPrevRound.addEventListener('click', () => {
    stopReplayTimer();
    goToReplayFrame(prevRoundFrameIndex(replayCursor));
  });
  btnNextRound.addEventListener('click', () => {
    stopReplayTimer();
    goToReplayFrame(nextRoundFrameIndex(replayCursor));
  });
  btnAutoPlay.addEventListener('click', () => togglePlayDirection('forward'));
  btnAutoReverse.addEventListener('click', () => togglePlayDirection('reverse'));

  replayRange.addEventListener('input', () => {
    stopReplayTimer();
    goToReplayFrame(Number(replayRange.value), { fromTimer: true });
  });

  for (const b of [btnGranStage, btnGranRound]) {
    b.addEventListener('click', () => {
      replayGranularity = b.dataset.gran;
      writeStorage(REPLAY_GRANULARITY_KEY, replayGranularity);
      syncModeButtons();
    });
  }
  for (const b of speedBtns) {
    b.addEventListener('click', () => {
      replaySpeedId = b.dataset.speed;
      writeStorage(REPLAY_SPEED_KEY, replaySpeedId);
      syncModeButtons();
      if (replayPlayState !== 'paused') {
        startReplayTimer(replayPlayState);
      }
    });
  }

  replayBackdropBtn.addEventListener('click', () => {
    const idx = BACKDROP_MODES.findIndex(m => m.id === replayBackdropMode);
    replayBackdropMode = BACKDROP_MODES[(idx + 1) % BACKDROP_MODES.length].id;
    writeStorage(VITALS_BACKDROP_KEY, replayBackdropMode);
    syncBackdropUi();
  });

  replayFollowBtn.addEventListener('click', () => {
    replayFollowChat = !replayFollowChat;
    writeStorage(REPLAY_FOLLOW_KEY, String(replayFollowChat));
    syncFollowUi();
  });

  replayMaximizeBtn.addEventListener('click', () => {
    toggleReplayMaximize();
  });

  replayFullscreenBtn.addEventListener('click', () => {
    toggleReplayTrueFullscreen();
  });

  const onBackdropStorage = e => {
    if (e.key === VITALS_BACKDROP_KEY || e.key === null) {
      const nextVal = readStorage(VITALS_BACKDROP_KEY, 'vivid');
      replayBackdropMode = nextVal === 'off' || nextVal === 'soft' ? nextVal : 'vivid';
      syncBackdropUi();
    }
  };
  window.addEventListener('storage', onBackdropStorage);
  if (hostWindow && hostWindow !== window) hostWindow.addEventListener('storage', onBackdropStorage);
  stops.push(() => {
    window.removeEventListener('storage', onBackdropStorage);
    if (hostWindow && hostWindow !== window) hostWindow.removeEventListener('storage', onBackdropStorage);
  });

  function handleReplayEscapeKey() {
    if (replayPanel.hidden) return false;
    if (Date.now() - lastNativeFsExitAt < 180) return true;
    if (isActionPickerOpen()) {
      toggleActionPickerFromReplay(false);
      return true;
    }
    if (!statusMount.hidden) {
      setReplayStatusOpen(false);
      statusToggle.focus({ preventScroll: true });
      return true;
    }
    if (replayTrueFullscreen) {
      toggleReplayTrueFullscreen(false);
      return true;
    }
    if (replayMaximized) {
      toggleReplayMaximize(false);
      return true;
    }
    closeReplay(true);
    return true;
  }

  const onHostEscapeWhileFullscreen = e => {
    if (e.key !== 'Escape' || e.defaultPrevented || replayPanel.hidden) return;
    if (!replayTrueFullscreen && !replayMaximized) return;
    if (isActionPickerOpen()) return;
    const activeTag = hostDocument.activeElement?.tagName || '';
    if (activeTag === 'INPUT' || activeTag === 'TEXTAREA' || activeTag === 'SELECT') return;
    e.preventDefault();
    e.stopPropagation();
    handleReplayEscapeKey();
  };
  hostWindow.addEventListener('keydown', onHostEscapeWhileFullscreen);
  stops.push(() => hostWindow.removeEventListener('keydown', onHostEscapeWhileFullscreen));

  replayPanel.addEventListener('keydown', e => {
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      handleReplayEscapeKey();
      return;
    }
    const tag = e.target?.tagName || '';
    if (tag === 'SELECT' || tag === 'INPUT') return;
    if (e.key === 'ArrowLeft') {
      e.preventDefault();
      stopReplayTimer();
      goToReplayFrame(e.shiftKey ? prevRoundFrameIndex(replayCursor) : replayCursor - 1);
    } else if (e.key === 'ArrowRight') {
      e.preventDefault();
      stopReplayTimer();
      goToReplayFrame(e.shiftKey ? nextRoundFrameIndex(replayCursor) : replayCursor + 1);
    } else if (e.key === ' ' && tag !== 'BUTTON') {
      e.preventDefault();
      togglePlayDirection('forward');
    }
  });
  let contextFreePos=null;
  contextBar.title='按住顶栏可自由拖动详情窗（双击恢复默认停靠）';
  contextBar.addEventListener('dblclick',e=>{if(e.target.closest('button'))return;e.preventDefault();contextFreePos=null;positionContext();});
  contextBar.addEventListener('pointerdown',event=>{
    if(event.button!==0||event.isPrimary===false||contextPanel.hidden||event.target.closest('button'))return;
    event.preventDefault();
    const pid=event.pointerId,sx=event.clientX,sy=event.clientY,sb=contextPanel.getBoundingClientRect();
    let moved=false;
    const mv=e=>{if(e.pointerId!==pid)return;const dx=e.clientX-sx,dy=e.clientY-sy;if(!moved&&Math.hypot(dx,dy)<4)return;moved=true;const vp=replaySafeViewport();contextFreePos={left:Math.max(vp.left,Math.min(sb.left+dx,vp.right-sb.width)),top:Math.max(vp.top,Math.min(sb.top+dy,vp.bottom-sb.height))};positionContext();};
    const up=e=>{if(e&&e.pointerId!==pid)return;hostWindow.removeEventListener('pointermove',mv,true);hostWindow.removeEventListener('pointerup',up,true);hostWindow.removeEventListener('pointercancel',up,true);if(contextBar.hasPointerCapture?.(pid))contextBar.releasePointerCapture(pid);};
    contextBar.setPointerCapture?.(pid);hostWindow.addEventListener('pointermove',mv,true);hostWindow.addEventListener('pointerup',up,true);hostWindow.addEventListener('pointercancel',up,true);
  });
  function contextButton(){return [...shadow.querySelectorAll('.context-toggle')].find(button=>button.dataset.battleKey===contextBattleKey);}
  function closeContext(restoreFocus=false){
    const button=contextButton();contextBattleKey='';contextPanel.hidden=true;
    shadow.querySelectorAll('.context-toggle').forEach(node=>node.setAttribute('aria-expanded','false'));
    if(restoreFocus&&button?.getClientRects().length)button.focus();
  }
  function positionContext(){
    if(contextPanel.hidden||!open)return;
    const margin=12,gap=10,viewportWidth=hostWindow.innerWidth,viewportHeight=hostWindow.innerHeight;
    const bounds=panel.getBoundingClientRect();
    const rightSpace=viewportWidth-margin-bounds.right-gap,leftSpace=bounds.left-gap-margin;
    let width=Math.min(350,Math.max(0,viewportWidth-2*margin));
    let left;
    let side='right';
    if(rightSpace>=Math.min(width,240)){width=Math.min(width,rightSpace);left=bounds.right+gap;}
    else if(leftSpace>=Math.min(width,240)){width=Math.min(width,leftSpace);left=bounds.left-gap-width;side='left';}
    else{left=Math.max(margin,Math.min(bounds.left,viewportWidth-width-margin));side='overlay';}
    contextPanel.style.width=width+'px';contextPanel.style.maxHeight=Math.max(0,viewportHeight-2*margin)+'px';
    const height=contextPanel.getBoundingClientRect().height;
    const button=contextButton();
    const anchor=button?.getClientRects().length?button.getBoundingClientRect():bounds;
    let top=Math.max(bounds.top,Math.min(anchor.top,bounds.bottom-height));
    if(side==='overlay'){
      if(viewportHeight-margin-bounds.bottom-gap>=height)top=bounds.bottom+gap;
      else if(bounds.top-gap-margin>=height)top=bounds.top-gap-height;
    }
    contextPanel.dataset.side=side;
    placeFixedViewportPanel(contextPanel,{left:contextFreePos?contextFreePos.left:left,top:contextFreePos?contextFreePos.top:Math.max(replaySafeViewport().top,top),width,maxHeight:Math.min(580,replaySafeViewport().height)});
  }
  function renderContext(){
    const battle=index.battles.find(item=>item.key===contextBattleKey);
    if(!open||!battle){closeContext();return;}
    contextTitle.textContent=battle.title+' · 战斗详情';
    for(const key of ['time','location','weather'])contextValues[key].textContent=battle.context?.[key]||'未提供';
    combatantsList.replaceChildren();
    for(const [side,label] of [['blue','蓝方'],['red','红方'],[null,'未标明阵营']]){
      const people=(battle.combatants||[]).filter(person=>person.side===side);
      if(!people.length)continue;
      const group=make('div','combatants-group combatants-'+(side||'unknown'));
      group.append(make('div','combatants-side',label));
      const names=make('div','combatants-names');
      for(const person of people){const name=make('span','combatant-name');MCNameBadge.setText(name,person.name);names.append(name);}
      group.append(names);combatantsList.append(group);
    }
    if(!battle.combatants?.length)combatantsList.append(make('div','combatants-empty','未提取到交战单位'));
    contextPanel.hidden=false;
    shadow.querySelectorAll('.context-toggle').forEach(button=>button.setAttribute('aria-expanded',String(button.dataset.battleKey===contextBattleKey)));
    positionContext();
  }
  function clampPosition() {
    if (destroyed) return;
    if (mobileEntry?.isMobile()) { mobileEntry.layout(); panelResizer?.syncLayout(); positionContext(); positionReplay(); return; }
    const bounds=launcher.getBoundingClientRect();
    const box=root.getBoundingClientRect();
    const dx=bounds.left<12 ? 12-bounds.left : bounds.right>hostWindow.innerWidth-12 ? hostWindow.innerWidth-12-bounds.right : 0;
    const dy=bounds.top<12 ? 12-bounds.top : bounds.bottom>hostWindow.innerHeight-12 ? hostWindow.innerHeight-12-bounds.bottom : 0;
    if (dx || dy) {root.style.left=(box.left+dx)+'px';root.style.top=(box.top+dy)+'px';root.style.bottom='auto';}
    mobileEntry?.layoutFloating();
    panelResizer?.syncLayout();
    positionContext();
    positionReplay();
  }
  function setOpen(value) {
    open=value; panel.hidden=!value;
    if(!value){jumpGuard.cancel();closeContext();handleDirectoryOpenStateChange(false);}
    launcher.setAttribute('aria-expanded',String(value));
    launcher.setAttribute('aria-label',value?'收起战斗目录':'打开战斗目录');
    mobileEntry?.syncExpanded(value);
    if (value) { handleDirectoryOpenStateChange(true); Promise.resolve(refresh()).finally(flushPendingAutoOpenReplay); hostWindow.requestAnimationFrame(clampPosition); }
  }
  let ignoreClickUntil=0;
  let activeDrag=null;
  stops.push(()=>activeDrag?.());
  function drag(event) {
    if (mobileEntry?.isMobile() || event.button!==0) return;
    activeDrag?.();
    const pointerId=event.pointerId,grip=event.currentTarget;
    const x=event.clientX,y=event.clientY,box=root.getBoundingClientRect();
    let moved=false;
    const move=e=>{
      if(e.pointerId!==pointerId)return;
      if (!moved && Math.hypot(e.clientX-x,e.clientY-y)<5) return;
      moved=true;ignoreClickUntil=Date.now()+250;
      root.style.left=(box.left+e.clientX-x)+'px';root.style.top=(box.top+e.clientY-y)+'px';root.style.bottom='auto';
      clampPosition();
    };
    const end=e=>{
      if(e&&e.pointerId!==pointerId)return;
      hostWindow.removeEventListener('pointermove',move);hostWindow.removeEventListener('pointerup',end);hostWindow.removeEventListener('pointercancel',end);
      grip.removeEventListener('lostpointercapture',end);
      if(grip.hasPointerCapture(pointerId))grip.releasePointerCapture(pointerId);
      if(activeDrag===end)activeDrag=null;
    };
    activeDrag=end;grip.setPointerCapture(pointerId);grip.addEventListener('lostpointercapture',end);
    hostWindow.addEventListener('pointermove',move);hostWindow.addEventListener('pointerup',end);hostWindow.addEventListener('pointercancel',end);
  }
  launcher.addEventListener('pointerdown',drag);handle.addEventListener('pointerdown',drag);
  launcher.addEventListener('click',()=>{if(Date.now()>ignoreClickUntil)setOpen(!open);});
  closeButton.addEventListener('click',()=>{setOpen(false);mobileEntry?mobileEntry.focus():launcher.focus();});
  contextClose.addEventListener('click',()=>closeContext(true));
  list.addEventListener('scroll',positionContext,{passive:true});
  refreshButton.addEventListener('click',()=>refresh(true));
  shadow.addEventListener('keydown',event=>{if(event.key==='Escape'){if(!replayPanel.hidden)handleReplayEscapeKey();else if(!contextPanel.hidden)closeContext(true);else{setOpen(false);mobileEntry?mobileEntry.focus():launcher.focus();}}});
  hostWindow.addEventListener('resize',clampPosition);stops.push(()=>hostWindow.removeEventListener('resize',clampPosition));

  function render() {
    const top=list.scrollTop;
    list.replaceChildren();
    const rounds=index.battles.flatMap(b=>b.rounds);
    summary.textContent=rounds.length ? `${index.battles.length} 场战斗 · ${rounds.filter(r=>r.kind==='round').length} 个回合` : '当前聊天';
    const renderBattle=battle=>{
      const battleSection=make('div','battle');battleSection.dataset.battleKey=battle.key;
      const battleHead=make('div','battle-head');
      const battleLink=make('button','battle-link');battleLink.type='button';
      battleLink.append(make('span','battle-number',battle.title+(battle.context?.date?': ':'')));
      if(battle.context?.date)battleLink.append(make('span','battle-date',battle.context.date));
      battleLink.dataset.battleKey=battle.key;
      battleLink.setAttribute('aria-current',String(selected===battle.key));
      battleLink.addEventListener('click',()=>jumpGuard.request(battle,battle,{messageStart:true}));
      const contextToggle=make('button','context-toggle');contextToggle.type='button';
      contextToggle.dataset.battleKey=battle.key;contextToggle.title='查看时间、地点、天象与交战双方';
      contextToggle.setAttribute('aria-label','查看'+battle.title+'的战斗详情');
      contextToggle.setAttribute('aria-haspopup','dialog');contextToggle.setAttribute('aria-controls',contextPanel.id);
      contextToggle.setAttribute('aria-expanded',String(contextBattleKey===battle.key));
      contextToggle.innerHTML='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 11v6"/><circle cx="12" cy="7.5" r=".8" fill="currentColor" stroke="none"/></svg>';
      const replayBattleBtn=make('button','replay-battle-btn');replayBattleBtn.type='button';replayBattleBtn.dataset.battleKey=battle.key;replayBattleBtn.title='战况回放：逐步查看该场战斗的站位、资源与状态变化';replayBattleBtn.setAttribute('aria-label','回放'+battle.title);replayBattleBtn.setAttribute('aria-pressed',String(!replayPanel.hidden&&replayBattleKey===battle.key));replayBattleBtn.innerHTML=REPLAY_ICONS.battlePlay;replayBattleBtn.addEventListener('click',()=>{if(!replayPanel.hidden&&replayBattleKey===battle.key)closeReplay(false,{byUser:true});else openReplayForBattle(battle.key);});
      contextToggle.addEventListener('click',()=>{if(contextBattleKey===battle.key)closeContext();else{closeReplay(false,{byUser:true});contextBattleKey=battle.key;renderContext();contextClose.focus();}});
      const battleArrow=make('button','arrow battle-arrow');battleArrow.type='button';battleArrow.append(make('span','','›'));
      const battleRounds=make('div','battle-rounds');
      battleRounds.id='dlc-battle-'+battle.key.replace(/[^a-zA-Z0-9_-]/g,'-');
      const battleExpanded=expandedBattles.has(battle.key);
      battleRounds.hidden=!battleExpanded;
      battleArrow.setAttribute('aria-expanded',String(battleExpanded));
      battleArrow.setAttribute('aria-label',`${battleExpanded?'收起':'展开'}${battle.title}的回合`);
      battleArrow.setAttribute('aria-controls',battleRounds.id);
      battleArrow.addEventListener('click',()=>{expandedBattles.has(battle.key)?expandedBattles.delete(battle.key):expandedBattles.add(battle.key);render();clampPosition();});
      battleHead.append(battleLink,replayBattleBtn,contextToggle,battleArrow);battleSection.append(battleHead,battleRounds);
      for(const round of battle.rounds){
        const section=make('div','round');section.dataset.roundKey=round.key;
        const head=make('div','round-head');
        const link=make('button','round-link',round.title);link.type='button';
        const arrow=make('button','arrow','›');arrow.type='button';
        const isExpanded=expanded.has(round.key);
        const phases=make('ul','phase-list');phases.hidden=!isExpanded;
        phases.id='dlc-nav-'+round.key.replace(/[^a-zA-Z0-9_-]/g,'-');
        arrow.setAttribute('aria-expanded',String(isExpanded));arrow.setAttribute('aria-label',`${isExpanded?'收起':'展开'}${round.title}阶段目录`);arrow.setAttribute('aria-controls',phases.id);
        const toggle=()=>{expanded.has(round.key)?expanded.delete(round.key):expanded.add(round.key);render();clampPosition();};
        arrow.addEventListener('click',toggle);
        link.addEventListener('click',()=>{if(!replayPanel.hidden&&round.stages[0]){stopReplayTimer();if(replayBattleKey!==battle.key)openReplayForBattle(battle.key,round.stages[0].key);else if(replayTimeline?.stageToFrame.has(round.stages[0].key))goToReplayFrame(replayTimeline.stageToFrame.get(round.stages[0].key),{skipChatFollow:true});}jumpGuard.request(battle,round.stages[0],{label:round.title});});
        const stageKeys=new Set(round.stages.map(stage=>stage.key));
        const childrenByParent=new Map();
        for(const stage of round.stages){
          if(stage.parentKey&&stageKeys.has(stage.parentKey)){
            if(!childrenByParent.has(stage.parentKey))childrenByParent.set(stage.parentKey,[]);
            childrenByParent.get(stage.parentKey).push(stage);
          }
        }
        const stageButton=stage=>{
          const button=make('button','phase');button.type='button';
          const label=make('span','phase-label',stage.title);
          MCNameBadge.decorate(label);
          button.append(createStageIcon(stage),label);
          button.dataset.stageKey=stage.key;button.setAttribute('aria-current',String(selected===stage.key));
          button.addEventListener('click',()=>{if(!replayPanel.hidden){stopReplayTimer();if(replayBattleKey!==battle.key)openReplayForBattle(battle.key,stage.key);else if(replayTimeline?.stageToFrame.has(stage.key))goToReplayFrame(replayTimeline.stageToFrame.get(stage.key),{skipChatFollow:true});}jumpGuard.request(battle,stage);});
          return button;
        };
        for(const stage of round.stages){
          if(stage.parentKey&&stageKeys.has(stage.parentKey))continue;
          const item=make('li');
          const children=childrenByParent.get(stage.key)||[];
          if(children.length){
            const row=make('div','phase-row');row.append(stageButton(stage));
            const attackArrow=make('button','arrow attack-arrow','›');attackArrow.type='button';
            const childrenList=make('ul','attack-children');
            childrenList.id='dlc-attack-'+stage.key.replace(/[^a-zA-Z0-9_-]/g,'-');
            const attackExpanded=expandedAttacks.has(stage.key);
            childrenList.hidden=!attackExpanded;
            attackArrow.setAttribute('aria-expanded',String(attackExpanded));
            attackArrow.setAttribute('aria-label',`${attackExpanded?'收起':'展开'}${stage.title}的计算与结算`);
            attackArrow.setAttribute('aria-controls',childrenList.id);
            attackArrow.addEventListener('click',()=>{expandedAttacks.has(stage.key)?expandedAttacks.delete(stage.key):expandedAttacks.add(stage.key);render();clampPosition();});
            for(const child of children){const childItem=make('li');childItem.append(stageButton(child));childrenList.append(childItem);}
            row.append(attackArrow);item.append(row,childrenList);
          }else item.append(stageButton(stage));
          phases.append(item);
        }
        head.append(link,arrow);section.append(head,phases);battleRounds.append(section);
      }
      return battleSection;
    };
    {
      const currentBattle=index.battles.find(battle=>battle.key===index.currentBattleKey);
      const oldBattles=index.battles.filter(battle=>battle!==currentBattle);
      const oldSection=make('section','battle-category old-battles');
      const oldHead=make('div','category-head');
      oldHead.append(make('div','category-title','旧战斗'));
      const historyArrow=make('button','arrow history-arrow','›');historyArrow.type='button';
      historyArrow.disabled=!oldBattles.length;
      historyArrow.setAttribute('aria-expanded',String(historyExpanded&&oldBattles.length>0));
      historyArrow.setAttribute('aria-label',oldBattles.length?`${historyExpanded?'收起':'展开'}旧战斗`:'暂无旧战斗');
      const historyList=make('div','history-battles');historyList.id='dlc-old-battles';
      historyList.hidden=!historyExpanded||!oldBattles.length;
      historyArrow.setAttribute('aria-controls',historyList.id);
      historyArrow.addEventListener('click',()=>{historyExpanded=!historyExpanded;render();clampPosition();});
      oldHead.append(historyArrow);oldBattles.forEach(battle=>historyList.append(renderBattle(battle)));
      oldSection.append(oldHead,historyList);
      const currentSection=make('section','battle-category current-battle');
      currentSection.append(make('div','category-title','当前战斗'));
      currentSection.append(currentBattle?renderBattle(currentBattle):make('div','empty no-current-battle','当前未进行战斗'));
      list.append(oldSection,currentSection);
    }
    list.scrollTop=top;
    renderContext();
  }

  async function refresh(force=false) {
    const token=++revision;
    try {
      if(force){tavernRegexCache.clear();liveProseTemplates=null;clearProseViews();}
      const texts=readLiveChatTexts(hostWindow);
      const reader=typeof getChatMessages==='function' ? getChatMessages : hostWindow.TavernHelper?.getChatMessages;
      if(!texts&&!reader)throw new Error('未找到酒馆助手的聊天读取接口');
      const source=await (texts||reader('0-{{lastMessageId}}',{include_swipes:false}));
      if(destroyed||token!==revision)return;
      const data=texts||source.map(message=>({id:message.message_id,text:message.message,role:message.role}));
      const next=buildBattleIndex(data);
      const latest=next.battles[next.battles.length-1];
      next.currentBattleKey=null;
      if(latest&&!latest.closed){
        const lastPanelId=Math.max(...latest.rounds.flatMap(round=>round.stages.map(stage=>stage.messageId)));
        const idleReplies=data.filter(message=>message.role==='assistant'&&message.id>lastPanelId).length;
        if(idleReplies<2)next.currentBattleKey=latest.key;
      }
      messages=new Map(data.map(message=>[message.id,message.text]));
      const signature=JSON.stringify(next);
      if(force||signature!==lastSignature){
        const rounds=next.battles.flatMap(battle=>battle.rounds);
        for(const [state,keys] of [[expandedBattles,new Set(next.battles.map(b=>b.key))],[expanded,new Set(rounds.map(r=>r.key))],[expandedAttacks,new Set(rounds.flatMap(r=>r.stages.filter(s=>s.baseTitle==='攻击行动').map(s=>s.key)))]] ){
          for(const key of state)if(!keys.has(key))state.delete(key);
        }
        jumpGuard.cancel();index=next;lastSignature=signature;UnitAvatars.refresh();render();syncReplayOnIndexRefresh();if(open)clampPosition();
      }else{syncReplayStreamingProseOnly();}
      if(force)setStatus('目录已更新');
    }catch(error){if(!destroyed&&token===revision)setStatus('目录读取失败：'+error.message);}
  }
  function scheduleRefresh(){if(destroyed)return;clearTimeout(refreshTimer);refreshTimer=setTimeout(()=>refresh(),180);}
  function messageElement(id){return hostDocument.querySelector(`#chat .mes[mesid="${Number(id)}"]`);}
  const normalize=text=>String(text||'').replace(/\r/g,'').trim();
  function panelNodes(doc){return [...doc.querySelectorAll('.action-panel')].filter(node=>node.querySelector('.panel-title'));}
  const actionBlocks=text=>BattleReplayEngine.matchActionBlocks(text);
  const headingCount=text=>[...text.matchAll(/^[\t ]*\{[^{}\r\n]+\}[\t ]*\r?$/gm)].length;
  function savedBlocks(element,text){
    const previous=sourceCache.get(element);
    if(previous?.text===text)return previous.blocks;
    let raw=text;
    if(/<textarea\b/i.test(text)&&text.includes('battle-source')){
      const saved=new hostWindow.DOMParser().parseFromString(text,'text/html');
      raw=saved.querySelector('textarea#battle-source')?.value||'';
    }else if(/<(?:!doctype|html|head|body|script)\b/i.test(text))raw='';
    const blocks=actionBlocks(raw);
    sourceCache.set(element,{text,blocks});
    return blocks;
  }
  function findLocation(message,stage){
    const source=messages.get(stage.messageId)||'';
    const blocks=actionBlocks(source);
    const expected=blocks[stage.blockIndex]?.[0];
    const containers=[];
    const accountedFrames=new Set();
    const knownTitles=new Set(index.battles.flatMap(b=>b.rounds.flatMap(r=>r.stages.map(s=>s.rawTitle||s.baseTitle))));
    const visible=element=>element&&element.getClientRects().length>0;
    const frameData=frame=>{
      try{
        const doc=frame?.contentDocument;
        return {nodes:doc?panelNodes(doc):[],raw:doc?.querySelector('#battle-source')?.value||''};
      }catch(_){return {nodes:[],raw:''};}
    };
    const appendBlocks=(saved,record)=>{
      let sectionOffset=0;
      for(const block of saved){containers.push({...record,raw:block[0],sectionOffset});sectionOffset+=headingCount(block[1]);}
    };
    // TH 4.10 keeps the source in a hidden pre even while a lazy Blob iframe is empty.
    // Include these parent-side sources so identical blocks retain their true DOM order.
    const streamed=[...message.querySelectorAll('.TH-streaming')].some(visible);
    for(const pre of message.querySelectorAll('pre')){
      if(streamed&&!pre.closest('.TH-streaming')&&!visible(pre.closest('.mes_text')))continue;
      const saved=savedBlocks(pre,pre.querySelector('code')?.textContent||pre.textContent||'');
      if(!saved.length)continue;
      const wrapper=pre.closest('.TH-render');
      const frame=wrapper?[...wrapper.children].find(child=>child.tagName==='IFRAME'):null;
      if(frame)accountedFrames.add(frame);
      const anchor=[wrapper,frame,pre].find(visible)||null;
      appendBlocks(saved,{...frameData(frame),frame,anchor,orderNode:pre});
    }
    for(const frame of message.querySelectorAll('iframe')){
      if(accountedFrames.has(frame))continue;
      const {nodes,raw}=frameData(frame);
      const saved=raw?actionBlocks(raw):frame.srcdoc?savedBlocks(frame,frame.srcdoc):[];
      const record={nodes,frame,anchor:visible(frame)?frame:null,orderNode:frame};
      if(saved.length)appendBlocks(saved,record);
      else if(nodes.some(node=>knownTitles.has(node.dataset.section||node.querySelector('.panel-title')?.textContent.trim())))containers.push({...record,raw:'',sectionOffset:0});
    }
    containers.sort((a,b)=>a.orderNode===b.orderNode?0:a.orderNode.compareDocumentPosition(b.orderNode)&2?1:-1);
    const exact=expected ? containers.filter(item=>normalize(item.raw)===normalize(expected)) : [];
    const occurrence=blocks.slice(0,stage.blockIndex).filter(block=>normalize(block[0])===normalize(expected)).length;
    const expectedCount=blocks.filter(block=>normalize(block[0])===normalize(expected)).length;
    // A partial list of loaded frames is not sufficient to disambiguate duplicate sources.
    let record=exact.length===expectedCount?exact[occurrence]:null;
    if(!record&&containers.length===blocks.length&&!containers.some(item=>item.raw))record=containers[stage.blockIndex];
    const target=record?.nodes[(record.sectionOffset||0)+stage.sectionIndex];
    if(target){
      const title=target.dataset.section||target.querySelector('.panel-title')?.textContent.trim();
      if(title===(stage.rawTitle||stage.baseTitle))return {target,frame:record.frame,anchor:record.anchor};
    }
    const direct=panelNodes(message);
    const preceding=blocks.slice(0,stage.blockIndex).reduce((n,block)=>n+headingCount(block[1]),0);
    const directTarget=direct.length===blocks.reduce((n,block)=>n+headingCount(block[1]),0)?direct[preceding+stage.sectionIndex]:null;
    if(directTarget&&(directTarget.dataset.section||directTarget.querySelector('.panel-title')?.textContent.trim())===(stage.rawTitle||stage.baseTitle))return {target:directTarget,frame:null,anchor:directTarget};
    return {target:null,frame:record?.frame||null,anchor:record?.anchor||null};
  }
  function projectedTop(element){
    let top=element.getBoundingClientRect().top;
    let view=element.ownerDocument.defaultView;
    while(view&&view!==hostWindow){
      const frame=view.frameElement;
      if(!frame)break;
      const frameRect=frame.getBoundingClientRect();
      const scale=frame.offsetHeight ? frameRect.height/frame.offsetHeight : 1;
      top=frameRect.top+(top+frame.clientTop)*scale;
      view=frame.ownerDocument.defaultView;
    }
    return top;
  }
  function scrollTarget(element){
    const top=projectedTop(element);
    const message=element.ownerDocument===hostDocument?element:element.ownerDocument.defaultView.frameElement;
    let scroller=message.parentElement;
    while(scroller&&scroller!==hostDocument.body){
      if(/auto|scroll|overlay/.test(hostWindow.getComputedStyle(scroller).overflowY)&&scroller.scrollHeight>scroller.clientHeight+1)break;
      scroller=scroller.parentElement;
    }
    if(!scroller||scroller===hostDocument.body)scroller=hostDocument.scrollingElement;
    const offset=scroller===hostDocument.scrollingElement?0:scroller.getBoundingClientRect().top+scroller.clientTop;
    const scale=scroller===hostDocument.scrollingElement||!scroller.offsetHeight?1:scroller.getBoundingClientRect().height/scroller.offsetHeight;
    scroller.scrollTo({top:Math.max(0,scroller.scrollTop+(top-offset-12)/scale),behavior:'instant'});
  }
  function alignAfterRender(stage,token,initial){
    const timers=new Set();
    let finished=false,queued=false;
    let messageObserver=null,frameObserver=null;
    let watchedMessage=null,watchedFrame=null,watchedDocument=null;
    let unbindFrame=()=>{},unbindInput=()=>{};
    let lastAnchor=initial.anchor||initial.frame;
    let settledTarget=null;
    const later=(callback,delay)=>{
      const id=setTimeout(()=>{timers.delete(id);if(!finished)callback();},delay);
      timers.add(id);
    };
    const cleanup=()=>{
      if(finished)return;
      finished=true;
      for(const id of timers)clearTimeout(id);
      timers.clear();messageObserver?.disconnect();frameObserver?.disconnect();unbindFrame();unbindInput();
      if(stopAlignment===cleanup)stopAlignment=null;
    };
    stopAlignment=cleanup;
    const queue=()=>{if(!finished&&!queued){queued=true;later(()=>{queued=false;check();},32);}};
    const watchFrame=frame=>{
      if(frame!==watchedFrame){
        unbindFrame();frameObserver?.disconnect();unbindInput();watchedDocument=null;watchedFrame=frame;
        if(frame){frame.addEventListener('load',queue);unbindFrame=()=>frame.removeEventListener('load',queue);}
        else unbindFrame=()=>{};
      }
      let doc=null;
      try{doc=frame?.contentDocument;}catch(_){}
      if(doc===watchedDocument)return;
      frameObserver?.disconnect();unbindInput();watchedDocument=doc;
      if(!doc){unbindInput=()=>{};return;}
      frameObserver=new hostWindow.MutationObserver(queue);
      frameObserver.observe(doc,{childList:true,subtree:true});
      const view=doc.defaultView;
      for(const name of ['wheel','touchstart','keydown','pointerdown'])view.addEventListener(name,cancelFollow,{passive:true});
      unbindInput=()=>{for(const name of ['wheel','touchstart','keydown','pointerdown'])view.removeEventListener(name,cancelFollow);};
    };
    const check=()=>{
      if(destroyed||token!==navigation){cleanup();return;}
      const message=messageElement(stage.messageId);
      if(!message)return;
      if(message!==watchedMessage){
        messageObserver?.disconnect();watchedMessage=message;
        messageObserver=new hostWindow.MutationObserver(records=>{
          if(records.some(record=>record.type==='childList'||record.target.tagName==='IFRAME'))queue();
        });
        // TH's height updater writes iframe.style.height after late images/fonts finish.
        // Read these changes only during navigation; never write frontend dimensions.
        messageObserver.observe(message,{childList:true,subtree:true,attributes:true,attributeFilter:['style']});
      }
      const location=findLocation(message,stage);
      watchFrame(location.frame);
      if(location.target){
        scrollTarget(location.target);
        setStatus('已跳转到「'+stage.title+'」');
        if(settledTarget!==location.target){
          settledTarget=location.target;
          for(const delay of [80,250,650])later(check,delay);
        }
      }else{
        const anchor=location.anchor||location.frame;
        if(anchor&&anchor!==lastAnchor){lastAnchor=anchor;scrollTarget(anchor);}
      }
    };
    // Listen only during this navigation. Sparse retries also cover deferred DOM creation.
    check();
    for(const delay of [80,220,650,1200,2500,5000,8000])later(check,delay);
    later(()=>{
      if(!settledTarget)setStatus(lastAnchor?'已定位到对应代码块；面板加载后可再次点击':'已定位到该回复；尚未找到对应面板');
      cleanup();
    },10000);
  }
  async function navigate(stage,{messageStart=false}={}){
    if(!stage)return;
    stopAlignment?.();
    const token=++navigation;
    selected=stage.key;
    shadow.querySelectorAll('.phase,.battle-link').forEach(button=>button.setAttribute('aria-current',String((button.dataset.stageKey||button.dataset.battleKey)===stage.key)));
    if(jumpPromise){try{await jumpPromise;}catch(_){}if(destroyed||token!==navigation)return;}
    let message=messageElement(stage.messageId);
    if(!message){
      setStatus('正在定位较早的回复…');
      try{
        const run=typeof triggerSlash==='function'?triggerSlash:hostWindow.TavernHelper?.triggerSlash;
        if(!run)throw new Error('无法加载较早的回复');
        const job=Promise.resolve(run(`/chat-jump ${Number(stage.messageId)}`));
        jumpPromise=job;
        try{await job;}finally{if(jumpPromise===job)jumpPromise=null;}
        message=messageElement(stage.messageId);
      }catch(error){if(!destroyed&&token===navigation)setStatus('请先在聊天中加载对应回复，再点击目录');return;}
    }
    if(destroyed||token!==navigation)return;
    if(!message){setStatus('尚未加载该回复，请先显示更早的消息');return;}
    if(messageStart){
      scrollTarget(message);
      setStatus('已跳转到「'+stage.title+'」首条消息的开头');
      return;
    }
    const location=findLocation(message,stage);
    scrollTarget(location.target||location.anchor||location.frame||message);
    setStatus(location.target?'已跳转到「'+stage.title+'」':location.anchor||location.frame?'已定位到对应代码块，加载后校准「'+stage.title+'」':'已定位到该回复，加载后校准「'+stage.title+'」');
    alignAfterRender(stage,token,location);
  }
  const onChatChanged=()=>{replayDismissedDuringOpenSession=false;closeReplay(false,{fromDirectoryClose:true});UnitAvatars.refresh();jumpGuard.cancel();revision++;navigation++;stopAlignment?.();expanded.clear();expandedAttacks.clear();expandedBattles.clear();historyExpanded=false;selected='';lastSignature='';index={battles:[]};messages.clear();render();setStatus('点击战斗、回合或阶段可跳转');scheduleRefresh();};
  if(typeof eventOn==='function'&&typeof tavern_events!=='undefined'){
    const names=['MESSAGE_RECEIVED','MESSAGE_SENT','MESSAGE_EDITED','MESSAGE_UPDATED','MESSAGE_SWIPED','MESSAGE_SWIPE_DELETED','MESSAGE_DELETED','GENERATION_ENDED','CHARACTER_MESSAGE_RENDERED','USER_MESSAGE_RENDERED'];
    const listen=(event,handler)=>{eventOn(event,handler);if(typeof eventRemoveListener==='function')stops.push(()=>eventRemoveListener(event,handler));};
    const onMessageDeleted=()=>{closeContext();scheduleRefresh();};
    for(const name of names){if(tavern_events[name])listen(tavern_events[name],name==='MESSAGE_DELETED'?onMessageDeleted:scheduleRefresh);}
    if(tavern_events.CHAT_CHANGED)listen(tavern_events.CHAT_CHANGED,onChatChanged);
  }
  const cancelFollow=event=>{
    if(event.composedPath().includes(root))return;
    if(event.type!=='keydown'||['ArrowUp','ArrowDown','PageUp','PageDown','Home','End',' '].includes(event.key)){navigation++;stopAlignment?.();}
  };
  for(const name of ['wheel','touchstart','keydown','pointerdown']){hostWindow.addEventListener(name,cancelFollow,{passive:true});stops.push(()=>hostWindow.removeEventListener(name,cancelFollow));}
  const instance={version:"1.6.10",scriptId:resolveOwnCombatScriptId(window),dispose(){
    if(destroyed)return;
    destroyed=true;revision++;navigation++;
    runCombatUiCleanup([()=>stopAlignment?.(),()=>clearTimeout(refreshTimer),...stops,()=>root.remove()]);
    if(hostWindow[instanceKey]===instance)delete hostWindow[instanceKey];
  }};
  root.__dlcBattleUiDispose=()=>instance.dispose();
  hostWindow[instanceKey]=instance;
  stops.push(watchCombatFrameDisconnect(window,hostWindow,()=>instance.dispose()));
  mobileEntry = createMobileScriptEntry({
    host:hostWindow,doc:hostDocument,root,panel,launcher,toolbar:bar,name:'战斗目录',avoidComposer:true,
    onToggle:()=>setOpen(!open),onLayout:clampPosition,onModeChange:()=>activeDrag?.(),
  });
  stops.push(()=>mobileEntry.dispose());
  panelResizer=attachCombatPanelResize({host:hostWindow,doc:hostDocument,root,panel,minWidth:240,minHeight:220,onResize:resizing=>{if(!resizing)clampPosition();else{positionContext();positionReplay();}}});
  stops.push(()=>panelResizer.dispose());
  mobileEntry.syncExpanded(open);
  render();refresh();
})();
