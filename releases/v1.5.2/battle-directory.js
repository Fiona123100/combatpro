// 战斗回合与阶段目录 v1.5.2 · 跟随面板主题与字体 · @combatpro-script battle-directory @version 1.5.2
// 用于酒馆助手脚本库；读取当前聊天，目录只显示标题。
(()=>{
  "use strict";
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
    // The regex themes its own message document; the scripts theme a host element.
    const surface = target.ownerDocument && target === target.ownerDocument.documentElement ? 'message' : 'panel', stacks = [];
    for (const kind of ['title', 'body']) {
      const id = readFont(kind), stack = fontStack(id, hostDoc, surface);
      target.setAttribute('data-dlc-font-' + kind, id);
      target.style.setProperty(FONT_VARS[kind], stack);
      stacks.push(stack);
    }
    for (const font of WEB_FONTS) if (stacks.some(font.test)) ensureWebFont(target.ownerDocument || hostDoc, font);
  }
  function apply(target, hostDoc, id = read()) {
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
    win.addEventListener('storage', handler);
    return () => win.removeEventListener('storage', handler);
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
  // 位置轴里单位名称的读法（正文面板、战斗目录、行动选择器共用）：
  // - 同一位置的多个单位用“、”“/”“／”隔开：单位之间的分隔与“—”相同，如“A(位置2, …)/B(位置2, …)”；几个名字共用一个
  //   “(位置X, …)”时拆成几个单位，位置、面向与备注相同，如“【蓝方】艾琳、莉亚(位置2, …)”；没写阵营的名字沿用前一个名字的阵营。
  //   括号里的分隔符不拆，如“(12/12)”“(冰封、眩晕)”。
  // - 阵营写在名字后面或写成其它括号（“艾琳【蓝方】”“艾琳(蓝方)”“[红方]赤牙狼”）时，改成名字前的“【蓝方】”。
  // - 位置括号后面又跟着括号（“(位置2, 面向正向)(重伤)”）时，并入该单位的备注，不再算作下一个单位的名字。
  // expand() 把位置轴改写成每个单位各带一个“(位置X, …)”、以“ — ”相连的标准写法，各处原有的解析照常读取；
  // 不需要改写时原样返回。base() 去掉名字末尾的括号备注（“艾琳(重伤)”→“艾琳”），供完整名字对不上时按名字配对。
  const AxisNames = (() => {
    const position = /[（(]\s*位置\s*[\[【［]?\s*[+-]?\d+\s*[\]】］]?\s*(?=[,，;；)）])/g;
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
    for (const position of text.matchAll(/[（(]\s*位置\s*[\[【［]?\s*[+\-]?\d+\s*[\]】］]?\s*(?=[,，;；)）])/g)) {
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
    const blocks = text.matchAll(/<action_info\b[^>]*>([\s\S]*?)(?:<\/action_info\s*>|(?=<action_info\b)|$)/gi);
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
        stageBodies.set(`m${message.id}:b${blockIndex}:s${sectionIndex}`, body);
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
  return { battles };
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
const directoryCss=":host{--ink-0:#141423;--ink-1:#1e1e32;--ink-2:#11111d;--surface:#252035;--surface-hover:#2f2a42;--raised-a:#393045;--raised-b:#292536;--field:#252035;--well-a:rgba(42, 34, 58, .85);--well-b:rgba(14, 15, 27, .94);--shade-rgb:12 11 20;--accent-rgb:176 142 92;--gold:#dfc080;--gold-rgb:223 192 128;--gold-bright:#ffd700;--gold-soft:#d7bb7c;--gold-dim:#8b7355;--frame-rgb:139 115 85;--glow-rgb:120 100 190;--hairline-rgb:255 215 0;--sheen-rgb:255 240 220;--accent-text:#f0dfb9;--accent-label:#e0cb9d;--selected-bg:#3a3045;--btn-a:#776044;--btn-b:#5b4b3e;--btn-hover-a:#856d4f;--btn-hover-b:#665342;--btn-text:#fff0ca;--btn-line-rgb:209 179 118;--focus:#ffe2a0;--text:#e8d5b7;--text-soft:#d2c3ab;--text-key:#c7b4e2;--text-muted:#c9c0d0;--neutral-rgb:200 188 208;--neutral-text:#ece0cd;--scrollbar:#927753;--panel-bg:linear-gradient(180deg, rgba(30, 30, 50, .95) 0%, rgba(20, 20, 35, .98) 100%);--panel-border:2px solid #8b7355;--topline:linear-gradient(90deg, transparent, #ffd700, transparent);--topline-left:0px;--topline-width:100%;--topline-height:3px;--header-bg:linear-gradient(90deg, #2d2d44 0%, #3d3d5c 50%, #2d2d44 100%);--header-hover:linear-gradient(90deg, #3d3d5c 0%, #4d4d6c 50%, #3d3d5c 100%);--header-line:#8b7355;--title-shadow:0 0 10px rgba(255, 215, 0, .3);--row-bg:rgba(0, 0, 0, .3);--row-border:rgba(139, 115, 85, .3);--row-edge:rgba(139, 115, 85, .3);--heading:#dfc080;--entry-text:#d2cbdc;--entry-current:#f4d98d;--icon-glow:0 0 10px rgba(255, 215, 0, .5);--font-display:\"Noto Serif SC\", \"Source Han Serif SC\", \"Source Han Serif CN\", serif;--font-body:\"Noto Sans SC\", \"Source Han Sans SC\", \"Source Han Sans CN\", \"PingFang SC\", \"Microsoft YaHei\", sans-serif}\n:host([data-dlc-theme=\"amethyst\"]){--ink-0:#141423;--ink-1:#1e1e32;--ink-2:#11111d;--surface:#252035;--surface-hover:#2f2a42;--raised-a:#393045;--raised-b:#292536;--field:#252035;--well-a:rgba(42, 34, 58, .85);--well-b:rgba(14, 15, 27, .94);--shade-rgb:12 11 20;--accent-rgb:176 142 92;--gold:#dfc080;--gold-rgb:223 192 128;--gold-bright:#ffd700;--gold-soft:#d7bb7c;--gold-dim:#8b7355;--frame-rgb:139 115 85;--glow-rgb:120 100 190;--hairline-rgb:255 215 0;--sheen-rgb:255 240 220;--accent-text:#f0dfb9;--accent-label:#e0cb9d;--selected-bg:#3a3045;--btn-a:#776044;--btn-b:#5b4b3e;--btn-hover-a:#856d4f;--btn-hover-b:#665342;--btn-text:#fff0ca;--btn-line-rgb:209 179 118;--focus:#ffe2a0;--text:#e8d5b7;--text-soft:#d2c3ab;--text-key:#c7b4e2;--text-muted:#c9c0d0;--neutral-rgb:200 188 208;--neutral-text:#ece0cd;--scrollbar:#927753;--panel-bg:linear-gradient(180deg, rgba(30, 30, 50, .95) 0%, rgba(20, 20, 35, .98) 100%);--panel-border:2px solid #8b7355;--topline:linear-gradient(90deg, transparent, #ffd700, transparent);--topline-left:0px;--topline-width:100%;--topline-height:3px;--header-bg:linear-gradient(90deg, #2d2d44 0%, #3d3d5c 50%, #2d2d44 100%);--header-hover:linear-gradient(90deg, #3d3d5c 0%, #4d4d6c 50%, #3d3d5c 100%);--header-line:#8b7355;--title-shadow:0 0 10px rgba(255, 215, 0, .3);--row-bg:rgba(0, 0, 0, .3);--row-border:rgba(139, 115, 85, .3);--row-edge:rgba(139, 115, 85, .3);--heading:#dfc080;--entry-text:#d2cbdc;--entry-current:#f4d98d;--icon-glow:0 0 10px rgba(255, 215, 0, .5)}\n:host([data-dlc-theme=\"night-gold\"]){--ink-0:#090c12;--ink-1:#0e121a;--ink-2:#0a0d14;--surface:#151a23;--surface-hover:#1b212c;--raised-a:#1f2531;--raised-b:#161b25;--field:#121721;--well-a:rgba(25, 30, 41, .92);--well-b:rgba(10, 13, 19, .96);--shade-rgb:5 7 11;--accent-rgb:185 149 89;--gold:#c9a463;--gold-rgb:201 164 99;--gold-bright:#e4cb92;--gold-soft:#b99559;--gold-dim:#8f7650;--frame-rgb:157 126 74;--glow-rgb:117 92 51;--hairline-rgb:215 183 121;--sheen-rgb:255 244 218;--accent-text:#f0dfb9;--accent-label:#dcc79f;--selected-bg:#211d16;--btn-a:#6d5732;--btn-b:#4d3d24;--btn-hover-a:#7d653b;--btn-hover-b:#5a482a;--btn-text:#fff0c4;--btn-line-rgb:214 180 112;--focus:#f0d79a;--text:#e4dccb;--text-soft:#c2b9a8;--text-key:#a39985;--text-muted:#948e83;--neutral-rgb:185 174 153;--neutral-text:#e7ddca;--scrollbar:#6b5838;--panel-bg:radial-gradient(120% 150% at 0% 0%, rgba(117, 92, 51, .12), transparent 46%), linear-gradient(160deg, #0e121a 0%, #090c12 60%, #0a0d14 100%);--panel-border:1px solid rgba(157, 126, 74, .36);--topline:linear-gradient(90deg, transparent, rgba(215, 183, 121, .62), transparent);--topline-left:18px;--topline-width:min(34%, 190px);--topline-height:1px;--header-bg:linear-gradient(90deg, rgba(185, 149, 89, .06), transparent 56%);--header-hover:rgba(185, 149, 89, .05);--header-line:rgba(185, 149, 89, .13);--title-shadow:none;--row-bg:rgba(255, 255, 255, .02);--row-border:rgba(185, 149, 89, .13);--row-edge:rgba(185, 149, 89, .16);--heading:#c9a463;--entry-text:#c2b9a8;--entry-current:#e4cb92;--icon-glow:none}\n:host([data-dlc-theme=\"frost-silver\"]){--ink-0:#0a0e14;--ink-1:#111821;--ink-2:#0b1017;--surface:#151c26;--surface-hover:#1c2532;--raised-a:#1d2531;--raised-b:#151c26;--field:#10161f;--well-a:rgba(24, 32, 44, .92);--well-b:rgba(9, 13, 19, .96);--shade-rgb:4 7 11;--accent-rgb:150 166 184;--gold:#b4c3d3;--gold-rgb:180 195 211;--gold-bright:#e2eaf3;--gold-soft:#a2b2c3;--gold-dim:#6d7b8a;--frame-rgb:112 128 146;--glow-rgb:78 104 138;--hairline-rgb:205 220 236;--sheen-rgb:232 240 250;--accent-text:#e6edf5;--accent-label:#bccad8;--selected-bg:#1b2533;--btn-a:#4a5d72;--btn-b:#34465a;--btn-hover-a:#566b82;--btn-hover-b:#3d5167;--btn-text:#f1f6fc;--btn-line-rgb:168 188 210;--focus:#d6e6f7;--text:#e3e8ee;--text-soft:#b8c1cc;--text-key:#8e9aa8;--text-muted:#8a95a2;--neutral-rgb:162 174 188;--neutral-text:#e3e8ef;--scrollbar:#4e5e70;--panel-bg:radial-gradient(120% 150% at 0% 0%, rgba(78, 104, 138, .14), transparent 46%), linear-gradient(160deg, #111821 0%, #0a0e14 60%, #0b1017 100%);--panel-border:1px solid rgba(112, 128, 146, .4);--topline:linear-gradient(90deg, transparent, rgba(205, 220, 236, .62), transparent);--topline-left:18px;--topline-width:min(34%, 190px);--topline-height:1px;--header-bg:linear-gradient(90deg, rgba(150, 166, 184, .08), transparent 56%);--header-hover:rgba(150, 166, 184, .06);--header-line:rgba(150, 166, 184, .16);--title-shadow:none;--row-bg:rgba(255, 255, 255, .022);--row-border:rgba(150, 166, 184, .14);--row-edge:rgba(150, 166, 184, .2);--heading:#b4c3d3;--entry-text:#b8c1cc;--entry-current:#e2eaf3;--icon-glow:none}\n/* 战斗目录：配色全部来自主题变量（由 themes.js 生成，插在本表之前），与正则、行动选择器共用。 */\n:host {\n  --line: rgb(var(--accent-rgb) / .13);\n  --line-mid: rgb(var(--accent-rgb) / .26);\n  --line-strong: rgb(var(--accent-rgb) / .48);\n  font-family: var(--font-body);\n  color: var(--text);\n  font-size: 14px;\n  line-height: 1.5;\n  color-scheme: dark;\n}\n*, *::before, *::after { box-sizing: border-box; }\n[hidden] { display: none !important; }\nbutton { font: inherit; color: inherit; cursor: pointer; }\n/* The host's inline font (set before the theme loads) must not win over the chosen body font. */\n.panel, .launcher, .context-panel { font-family: var(--font-body); }\nbutton:focus-visible { outline: 2px solid var(--focus); outline-offset: 2px; }\n\n/* ---------- 悬浮入口 ---------- */\n.launcher {\n  display: flex;\n  align-items: center;\n  gap: 8px;\n  min-height: 44px;\n  padding: 9px 15px;\n  border: 1px solid rgb(var(--accent-rgb) / .58);\n  border-radius: 24px;\n  background: linear-gradient(160deg, var(--raised-b), var(--ink-2));\n  box-shadow: 0 4px 16px rgba(0, 0, 0, .45), inset 0 1px 0 rgb(var(--sheen-rgb) / .05);\n  color: var(--heading);\n  touch-action: none;\n  user-select: none;\n  transition: border-color .18s ease, background-color .18s ease;\n}\n.launcher:hover { border-color: rgb(var(--gold-rgb) / .8); }\n.launcher[aria-expanded=\"true\"] { background: linear-gradient(160deg, var(--selected-bg), var(--ink-2)); border-color: var(--gold); }\n.launcher svg { width: 21px; height: 21px; color: var(--heading); }\n\n/* ---------- 目录面板 ---------- */\n.panel {\n  position: absolute;\n  left: 0;\n  bottom: 54px;\n  display: flex;\n  flex-direction: column;\n  width: min(320px, calc(100vw - 24px));\n  max-height: min(620px, calc(100vh - 150px));\n  overflow: hidden;\n  isolation: isolate;\n  border: var(--panel-border);\n  border-radius: 11px;\n  background: var(--panel-bg), var(--ink-0);\n  box-shadow: 0 12px 34px rgba(0, 0, 0, .55), inset 0 1px 0 rgb(var(--sheen-rgb) / .04);\n}\n.panel::before {\n  content: \"\";\n  position: absolute;\n  z-index: 1;\n  top: 0;\n  left: var(--topline-left);\n  width: var(--topline-width);\n  height: var(--topline-height);\n  background: var(--topline);\n  pointer-events: none;\n}\n.bar {\n  display: flex;\n  flex: none;\n  align-items: center;\n  gap: 4px;\n  padding: 8px 8px 8px 14px;\n  border-bottom: 1px solid var(--header-line);\n  background: var(--header-bg);\n}\n.handle {\n  flex: 1;\n  min-width: 0;\n  color: var(--gold-bright);\n  font-family: var(--font-display);\n  font-size: 16px;\n  font-weight: 600;\n  letter-spacing: .1em;\n  text-shadow: var(--title-shadow);\n  cursor: move;\n  touch-action: none;\n  user-select: none;\n}\n.icon {\n  width: 30px;\n  height: 30px;\n  padding: 0;\n  border: 1px solid transparent;\n  border-radius: 7px;\n  background: transparent;\n  color: var(--text-soft);\n  font-family: \"Microsoft YaHei\", \"PingFang SC\", sans-serif;\n  font-size: 18px;\n  line-height: 1;\n  transition: color .15s ease, background-color .15s ease, border-color .15s ease;\n}\n.icon:hover { color: var(--gold-bright); background: rgb(var(--accent-rgb) / .09); border-color: rgb(var(--accent-rgb) / .28); }\n.entry-mode-toggle { display: inline-flex; align-items: center; justify-content: center; flex: none; }\n.entry-mode-toggle svg { display: block; width: 19px; height: 19px; }\n/* 标题栏的切换、刷新、关闭三个图标同为 18px 线条图标，居中对齐。 */\n.bar .icon { display: inline-flex; align-items: center; justify-content: center; flex: none; }\n.bar .icon svg { display: block; width: 18px; height: 18px; flex: none; }\n.summary { padding: 9px 14px 3px; color: var(--text-muted); font-size: 12px; letter-spacing: .04em; }\n.list {\n  min-height: 0;\n  padding: 4px 9px 10px;\n  overflow: auto;\n  overscroll-behavior: contain;\n  scrollbar-width: thin;\n  scrollbar-color: var(--scrollbar) transparent;\n}\n.status {\n  padding: 8px 14px;\n  border-top: 1px solid var(--line);\n  color: var(--text-muted);\n  font-size: 12px;\n  overflow-wrap: anywhere;\n}\n.empty { padding: 18px 12px; color: var(--text-muted); font-size: 13px; text-align: center; }\n.battle-name { margin: 7px 5px; color: var(--gold-soft); font-size: 12px; letter-spacing: .1em; }\n\n/* 分类：旧战斗 / 当前战斗 */\n.battle-category + .battle-category { margin-top: 8px; }\n.category-head { display: flex; align-items: center; min-height: 34px; }\n.category-title {\n  display: flex;\n  align-items: center;\n  gap: 8px;\n  flex: 1;\n  padding: 7px 5px;\n  color: var(--gold-soft);\n  font-size: 12px;\n  letter-spacing: .14em;\n}\n.category-title::after { content: \"\"; flex: 1; height: 1px; background: linear-gradient(90deg, var(--line-mid), transparent); }\n\n/* 折叠箭头 */\n.arrow {\n  flex: 0 0 36px;\n  border: 0;\n  border-radius: 0;\n  background: transparent;\n  color: var(--gold-dim);\n  font-family: \"Microsoft YaHei\", \"PingFang SC\", sans-serif;\n  font-size: 17px;\n  transition: transform .14s ease, color .15s ease, background-color .15s ease;\n}\n.arrow[aria-expanded=\"true\"] { transform: rotate(90deg); color: var(--gold); }\n.arrow:hover { color: var(--gold-bright); background: rgb(var(--accent-rgb) / .09); }\n.arrow:disabled { opacity: .3; cursor: default; }\n.arrow:disabled:hover { background: transparent; color: var(--gold-dim); }\n.history-arrow { align-self: stretch; border-radius: 6px; }\n.attack-arrow { border-radius: 4px; }\n.battle-arrow { align-self: flex-start; height: 41px; transition: color .15s ease, background-color .15s ease; }\n.battle-arrow[aria-expanded=\"true\"] { transform: none; }\n.battle-arrow > span { display: inline-block; transition: transform .14s ease; }\n.battle-arrow[aria-expanded=\"true\"] > span { transform: rotate(90deg); }\n\n/* 战斗卡 */\n.battle {\n  margin: 5px 0;\n  overflow: hidden;\n  border: 1px solid var(--line-mid);\n  border-radius: 8px;\n  background: rgba(255, 255, 255, .018);\n}\n.battle-head { display: flex; background: rgb(var(--accent-rgb) / .045); }\n.battle-link {\n  display: flex;\n  flex: 1;\n  flex-wrap: wrap;\n  align-items: baseline;\n  gap: 2px 4px;\n  min-width: 0;\n  padding: 10px 8px 10px 11px;\n  border: 0;\n  background: transparent;\n  color: var(--heading);\n  font-weight: 600;\n  text-align: left;\n  overflow-wrap: anywhere;\n  transition: background-color .15s ease;\n}\n.battle-link:hover { background: rgb(var(--accent-rgb) / .08); }\n.battle-link[aria-current=\"true\"] { background: rgb(var(--gold-rgb) / .13); box-shadow: inset 2px 0 var(--gold); color: var(--accent-text); }\n.battle-number { white-space: nowrap; }\n.battle-date { color: var(--text-soft); font-size: 12px; font-weight: 400; white-space: nowrap; }\n.context-toggle {\n  display: flex;\n  flex: 0 0 30px;\n  align-self: flex-start;\n  align-items: center;\n  justify-content: center;\n  height: 41px;\n  padding: 0;\n  border: 0;\n  background: transparent;\n  color: var(--gold-dim);\n  transition: color .15s ease, background-color .15s ease;\n}\n.context-toggle:hover, .context-toggle[aria-expanded=\"true\"] { color: var(--gold-bright); background: rgb(var(--accent-rgb) / .09); }\n.context-toggle svg { width: 17px; height: 17px; }\n.battle-rounds { padding: 2px 6px 6px; border-top: 1px solid var(--line); }\n\n/* 回合与阶段 */\n.round {\n  margin: 5px 0;\n  overflow: hidden;\n  border: 1px solid var(--line);\n  border-radius: 7px;\n  background: rgba(255, 255, 255, .015);\n}\n.round-head { display: flex; background: rgba(255, 255, 255, .02); }\n.round-link {\n  flex: 1;\n  padding: 9px 11px;\n  border: 0;\n  background: transparent;\n  color: var(--text);\n  font-weight: 600;\n  text-align: left;\n  letter-spacing: .03em;\n  transition: background-color .15s ease, color .15s ease;\n}\n.round-link:hover { background: rgb(var(--accent-rgb) / .08); color: var(--gold-bright); }\n.phase-list { margin: 0; padding: 3px 6px 7px; list-style: none; border-top: 1px solid var(--line); }\n.phase {\n  display: flex;\n  align-items: center;\n  gap: 8px;\n  width: 100%;\n  padding: 6px 10px;\n  border: 0;\n  border-left: 2px solid transparent;\n  border-radius: 4px;\n  background: transparent;\n  color: var(--entry-text);\n  font-size: 13px;\n  text-align: left;\n  overflow-wrap: anywhere;\n  transition: background-color .15s ease, color .15s ease;\n}\n.phase:hover { background: rgb(var(--accent-rgb) / .08); }\n.phase[aria-current=\"true\"] { color: var(--entry-current); background: rgb(var(--gold-rgb) / .13); border-left-color: var(--gold); }\n.phase-label { flex: 1; min-width: 0; }\n.phase-icon { display: block; flex: 0 0 16px; width: 16px; min-width: 16px; max-width: 16px; height: 16px; }\n.phase-row { display: flex; align-items: stretch; }\n.phase-row > .phase { flex: 1; width: auto; min-width: 0; }\n.attack-children { margin: 0 0 4px 19px; padding: 2px 0 2px 6px; list-style: none; border-left: 1px solid var(--line-mid); }\n.attack-children .phase { font-size: 12px; }\n\n/* ---------- 战斗详情窗（沿用思维链美化风格） ---------- */\n.context-panel {\n  position: fixed;\n  z-index: 1;\n  display: flex;\n  flex-direction: column;\n  width: min(350px, calc(100vw - 24px));\n  max-height: calc(100vh - 24px);\n  overflow: hidden;\n  isolation: isolate;\n  color: var(--text);\n  background: var(--panel-bg), var(--ink-0);\n  border: var(--panel-border);\n  border-radius: 10px;\n  box-shadow: 0 10px 28px rgba(0, 0, 0, .5), inset 0 1px 0 rgb(var(--sheen-rgb) / .035);\n  animation: context-open .14s ease-out;\n}\n@keyframes context-open { from { opacity: 0; transform: translateX(-6px); } to { opacity: 1; transform: translateX(0); } }\n.context-panel::before, .context-panel::after { content: \"\"; position: absolute; z-index: 0; pointer-events: none; }\n.context-panel::before { top: 0; left: 18px; width: min(32%, 180px); height: 1px; background: linear-gradient(90deg, transparent, rgb(var(--hairline-rgb) / .58), transparent); }\n.context-panel::after {\n  right: 13px;\n  bottom: 10px;\n  width: 48px;\n  height: 48px;\n  opacity: .055;\n  background: url(\"data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 64 64' fill='none' stroke='%23c5a46a' stroke-width='1.15' stroke-linecap='round' stroke-linejoin='round'><circle cx='32' cy='32' r='22'/><path d='M32 5v10M32 49v10M5 32h10M49 32h10'/><path d='m32 17 5 10 10 5-10 5-5 10-5-10-10-5 10-5 5-10Z'/><circle cx='32' cy='32' r='3'/></svg>\") no-repeat center / contain;\n}\n.context-bar { position: relative; z-index: 1; display: flex; flex: none; align-items: center; gap: 8px; padding: 10px 10px 10px 14px; background: var(--header-bg); border-bottom: 1px solid var(--header-line); }\n.context-title { flex: 1; margin: 0; color: var(--gold-bright); font: 600 16px/1.45 var(--font-display); letter-spacing: .05em; text-shadow: var(--title-shadow); }\n.context-close { color: var(--text-soft); background: rgb(var(--accent-rgb) / .025); border-color: rgb(var(--accent-rgb) / .12); }\n.context-close:hover { color: var(--gold-bright); background: rgb(var(--accent-rgb) / .09); border-color: rgb(var(--accent-rgb) / .3); }\n.context-body { position: relative; z-index: 1; min-height: 0; padding: 12px 13px 14px; overflow: auto; overscroll-behavior: contain; scrollbar-width: thin; scrollbar-color: var(--scrollbar) transparent; }\n.context-fields { display: flex; flex-direction: column; gap: 1px; min-width: 0; margin: 0; padding: 7px 10px 7px 13px; background: rgba(255, 255, 255, .012); border: 1px solid rgb(var(--accent-rgb) / .09); border-left-color: rgb(var(--accent-rgb) / .4); border-radius: 0 6px 6px 0; }\n.context-row { display: grid; grid-template-columns: 4.8em minmax(0, 1fr); align-items: start; gap: 10px; min-width: 0; padding: 2px 0; font: 13px/1.55 var(--font-body); letter-spacing: .025em; }\n.context-label { display: inline-flex; align-items: center; gap: .55em; min-width: 0; padding-top: .02em; color: var(--text-muted); font-size: 12px; letter-spacing: .1em; white-space: nowrap; }\n.context-label svg { width: 12px; height: 12px; flex: none; color: rgb(var(--accent-rgb) / .8); }\n.context-value { min-width: 0; margin: 0; color: var(--text); font: inherit; white-space: normal; overflow-wrap: anywhere; word-break: break-word; }\n.combatants { margin: 13px 0 0; padding: 11px 0 0; border-top: 1px solid rgb(var(--accent-rgb) / .15); }\n.combatants-title { margin: 0 0 9px; color: var(--gold-soft); font: 600 14px/1.5 var(--font-display); letter-spacing: .08em; }\n.combatants-group { display: flex; flex-direction: column; gap: 5px; margin: 8px 0; }\n.combatants-side { color: var(--text-muted); font: 12px/1.5 var(--font-body); letter-spacing: .06em; }\n.combatants-names { display: flex; flex-wrap: wrap; gap: 6px; }\n.combatant-name { display: inline-flex; align-items: center; flex-wrap: wrap; max-width: 100%; padding: 3px 8px; border: 1px solid rgb(var(--accent-rgb) / .24); border-radius: 5px; background: rgb(var(--accent-rgb) / .04); color: var(--text); font: 13px/1.5 var(--font-body); overflow-wrap: anywhere; }\n.combatants-blue .combatants-side { color: #86b8e6; }\n.combatants-blue .combatant-name { color: #bcdaf5; border-color: rgba(111, 163, 216, .36); background: rgba(76, 128, 186, .1); }\n.combatants-red .combatants-side { color: #e0989c; }\n.combatants-red .combatant-name { color: #f1c0c4; border-color: rgba(214, 120, 128, .36); background: rgba(176, 78, 90, .1); }\n.combatants-empty { color: var(--text-muted); font-size: 12px; }\n.combatant-name .mc-badge { font-size: 10px; }\n@media (max-width: 760px) {\n  .context-fields { padding: 6px 8px 6px 11px; }\n  .context-row { grid-template-columns: 4.35em minmax(0, 1fr); column-gap: 8px; }\n}\n@media (max-width: 420px) {\n  .context-body { padding: 11px; }\n  .context-row { grid-template-columns: 4.05em minmax(0, 1fr); column-gap: 7px; }\n}\n\n/* ---------- 移动端跳转确认 ---------- */\n.jump-confirm-layer { position: absolute; inset: 0; z-index: 10; display: flex; align-items: center; justify-content: center; padding: 12px; background: rgb(var(--shade-rgb) / .78); overscroll-behavior: contain; }\n.jump-confirm-layer[hidden] { display: none !important; }\n.jump-confirm-card {\n  width: 100%;\n  max-width: 320px;\n  max-height: 100%;\n  overflow: auto;\n  padding: 18px;\n  border: 1px solid rgb(var(--accent-rgb) / .5);\n  border-radius: 10px;\n  background: linear-gradient(160deg, var(--raised-b), var(--ink-2));\n  box-shadow: 0 10px 28px rgba(0, 0, 0, .55), inset 0 1px 0 rgb(var(--sheen-rgb) / .05);\n  color: var(--text);\n  font: inherit;\n}\n.jump-confirm-title { margin: 0 0 12px; color: var(--gold-bright); font: 600 16px/1.45 var(--font-display); letter-spacing: .06em; }\n.jump-confirm-message { margin: 0 0 18px; color: var(--text-soft); line-height: 1.7; overflow-wrap: anywhere; }\n.jump-confirm-actions { display: flex; justify-content: flex-end; gap: 12px; }\n.jump-confirm-actions button { min-width: 64px; min-height: 44px; padding: 8px 16px; border: 1px solid var(--line-strong); border-radius: 7px; background: rgba(255, 255, 255, .03); color: var(--text); }\n.jump-confirm-actions button:hover { border-color: var(--gold); }\n.jump-confirm-actions .jump-confirm-yes { border-color: rgb(var(--btn-line-rgb) / .7); background: linear-gradient(160deg, var(--btn-a), var(--btn-b)); color: var(--btn-text); }\n\n/* ---------- 底部按钮模式（布局由移动入口模块控制） ---------- */\n:host([data-bottom-entry=\"true\"]) { left: 0 !important; top: 0 !important; right: auto !important; bottom: auto !important; width: 0 !important; height: 0 !important; }\n:host([data-bottom-entry=\"true\"]) .floating-entry { display: none !important; }\n.floating-entry[hidden] { display: none !important; }\n.bottom-entry-panel[data-bottom-entry=\"true\"] { position: fixed !important; left: var(--dlc-mobile-center, 50%) !important; right: auto !important; top: var(--dlc-mobile-top, 12px) !important; bottom: auto !important; width: var(--dlc-mobile-panel-width, calc(100vw - 24px)) !important; transform: translateX(-50%); max-width: none !important; max-height: max(0px, calc(var(--dlc-mobile-max-height, 90vh) - env(safe-area-inset-bottom, 0px) - env(safe-area-inset-top, 0px))) !important; margin: 0 !important; }\n.bottom-entry-panel[data-bottom-entry=\"true\"] .handle { cursor: default; touch-action: pan-y; }\n\n@media (prefers-reduced-motion: reduce) {\n  .launcher, .icon, .arrow, .battle-arrow > span, .battle-link, .round-link, .phase, .context-toggle { transition: none; }\n  .context-panel { animation: none; }\n}\n@media (forced-colors: active) {\n  .panel, .launcher, .context-panel, .context-fields, .context-bar, .context-close, .jump-confirm-card { color: CanvasText; background: Canvas; border-color: CanvasText; box-shadow: none; }\n  .panel::before, .context-panel::before, .context-panel::after { display: none; }\n  .context-title, .context-label, .context-value, .context-label svg { color: CanvasText; }\n}\n.mc-badge{display:inline-block;width:3.5em;height:1.925em;vertical-align:-.48em;margin:0 .12em;line-height:1;white-space:nowrap;flex:none;isolation:isolate}\n.mc-badge svg{display:block;width:100%;height:100%;overflow:visible}\n.mc-orca-body{fill:#15222e;stroke:#bfd4df;stroke-width:1.15;stroke-linejoin:round}\n.mc-orca-white{fill:#f3f6f4;stroke:none}\n.mc-orca-eye{fill:#071018;stroke:none}\n.mc-orca-saddle{fill:#8ca0aa;stroke:none}\n.mc-orca-fin{fill:#15222e;stroke:none}\n.mc-orca-fin-edge{fill:none;stroke:#bfd4df;stroke-width:1.15;stroke-linecap:round;stroke-linejoin:round}\n.mc-orca-number{fill:#fff;stroke:none;font:bold 21px Arial,sans-serif;letter-spacing:0}\n.mc-badge-wide{width:3.9em}\n.mc-badge-wide .mc-orca-number{font-size:19px}\n.mc-select{display:inline-flex;position:relative;min-width:0;max-width:100%;vertical-align:middle;box-sizing:border-box}\n.mc-native-select{position:absolute!important;width:1px!important;height:1px!important;min-width:0!important;max-width:1px!important;opacity:0!important;clip-path:inset(50%)!important;pointer-events:none!important;overflow:hidden!important}\n.mc-select-trigger{display:flex;align-items:center;justify-content:space-between;gap:8px;width:100%;min-width:0;padding:6px 8px;border:1px solid var(--mc-select-border,rgb(var(--accent-rgb) / .42));border-radius:var(--mc-select-radius,5px);background:var(--mc-select-background,var(--field));color:var(--mc-select-color,var(--text));font:inherit;line-height:1.55;text-align:left;cursor:pointer;box-sizing:border-box}\n.mc-select-caption{display:block;min-width:0;overflow-wrap:anywhere}\n.mc-select-arrow{flex:none;color:inherit}\n.mc-select-trigger:disabled{opacity:.5;cursor:not-allowed}\n.mc-select-trigger:focus-visible,.mc-select-option:focus-visible{outline:2px solid var(--focus);outline-offset:1px}\n.mc-select-menu{position:fixed;z-index:2147483647;display:block;overflow:auto;overscroll-behavior:contain;padding:4px;border:1px solid rgb(var(--accent-rgb) / .46);border-radius:8px;background:var(--surface);color:var(--text);box-shadow:0 10px 28px rgba(0,0,0,.5),inset 0 1px 0 rgb(var(--sheen-rgb) / .04);box-sizing:border-box;scrollbar-width:thin;font:inherit;line-height:1.55}\n.mc-select-menu[hidden]{display:none!important}\n.mc-select-option{display:block;width:100%;padding:6px 8px;border:0;border-radius:5px;background:transparent;color:inherit;text-align:left;font:inherit;line-height:1.55;white-space:normal;overflow-wrap:anywhere;cursor:pointer;box-sizing:border-box}\n.mc-select-option[aria-selected=true]{background:rgb(var(--gold-rgb) / .16);color:var(--accent-label)}\n.mc-select-option.mc-option-active,.mc-select-option:hover:not(:disabled){background:rgba(255,255,255,.065)}\n.mc-select-option:disabled{opacity:.5;cursor:not-allowed}";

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
  root.style.cssText = 'all:initial;position:fixed;left:16px;bottom:100px;z-index:2147483000;display:block;font:14px/1.5 "Microsoft YaHei","PingFang SC",sans-serif;color:#e2dac9;color-scheme:dark;';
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
  // The theme is chosen in the action picker's panel settings; the directory follows it.
  stops.push(DLCTheme.follow(hostWindow,root));

  const setStatus = text => { MCNameBadge.setText(status,text); };
  const jumpGuard=createBattleNavigationGuard({host:hostWindow,doc:hostDocument,panel,getIndex:()=>index,onNavigate:navigate,onStatus:setStatus});
  stops.push(()=>jumpGuard.dispose());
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
    contextPanel.style.left=left+'px';
    contextPanel.style.top=Math.max(margin,Math.min(top,viewportHeight-height-margin))+'px';
    contextPanel.dataset.side=side;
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
    if (mobileEntry?.isMobile()) { mobileEntry.layout(); positionContext(); return; }
    const bounds=launcher.getBoundingClientRect();
    const box=root.getBoundingClientRect();
    const dx=bounds.left<12 ? 12-bounds.left : bounds.right>hostWindow.innerWidth-12 ? hostWindow.innerWidth-12-bounds.right : 0;
    const dy=bounds.top<12 ? 12-bounds.top : bounds.bottom>hostWindow.innerHeight-12 ? hostWindow.innerHeight-12-bounds.bottom : 0;
    if (dx || dy) {root.style.left=(box.left+dx)+'px';root.style.top=(box.top+dy)+'px';root.style.bottom='auto';}
    mobileEntry?.layoutFloating();
    positionContext();
  }
  function setOpen(value) {
    open=value; panel.hidden=!value;
    if(!value){jumpGuard.cancel();closeContext();}
    launcher.setAttribute('aria-expanded',String(value));
    launcher.setAttribute('aria-label',value?'收起战斗目录':'打开战斗目录');
    mobileEntry?.syncExpanded(value);
    if (value) { refresh(); hostWindow.requestAnimationFrame(clampPosition); }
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
  shadow.addEventListener('keydown',event=>{if(event.key==='Escape'){if(!contextPanel.hidden)closeContext(true);else{setOpen(false);mobileEntry?mobileEntry.focus():launcher.focus();}}});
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
      contextToggle.addEventListener('click',()=>{if(contextBattleKey===battle.key)closeContext();else{contextBattleKey=battle.key;renderContext();contextClose.focus();}});
      const battleArrow=make('button','arrow battle-arrow');battleArrow.type='button';battleArrow.append(make('span','','›'));
      const battleRounds=make('div','battle-rounds');
      battleRounds.id='dlc-battle-'+battle.key.replace(/[^a-zA-Z0-9_-]/g,'-');
      const battleExpanded=expandedBattles.has(battle.key);
      battleRounds.hidden=!battleExpanded;
      battleArrow.setAttribute('aria-expanded',String(battleExpanded));
      battleArrow.setAttribute('aria-label',`${battleExpanded?'收起':'展开'}${battle.title}的回合`);
      battleArrow.setAttribute('aria-controls',battleRounds.id);
      battleArrow.addEventListener('click',()=>{expandedBattles.has(battle.key)?expandedBattles.delete(battle.key):expandedBattles.add(battle.key);render();clampPosition();});
      battleHead.append(battleLink,contextToggle,battleArrow);battleSection.append(battleHead,battleRounds);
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
        link.addEventListener('click',()=>jumpGuard.request(battle,round.stages[0],{label:round.title}));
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
          button.addEventListener('click',()=>jumpGuard.request(battle,stage));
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
      const texts=ChatTexts.read(hostWindow);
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
        jumpGuard.cancel();index=next;lastSignature=signature;render();if(open)clampPosition();
      }
      if(force)setStatus('目录已更新');
    }catch(error){if(!destroyed&&token===revision)setStatus('目录读取失败：'+error.message);}
  }
  function scheduleRefresh(){if(destroyed)return;clearTimeout(refreshTimer);refreshTimer=setTimeout(()=>refresh(),180);}
  function messageElement(id){return hostDocument.querySelector(`#chat .mes[mesid="${Number(id)}"]`);}
  const normalize=text=>String(text||'').replace(/\r/g,'').trim();
  function panelNodes(doc){return [...doc.querySelectorAll('.action-panel')].filter(node=>node.querySelector('.panel-title'));}
  const actionBlocks=text=>[...String(text||'').matchAll(/<action_info\b[^>]*>([\s\S]*?)(?:<\/action_info\s*>|(?=<action_info\b)|$)/gi)];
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
  const onChatChanged=()=>{jumpGuard.cancel();revision++;navigation++;stopAlignment?.();expanded.clear();expandedAttacks.clear();expandedBattles.clear();historyExpanded=false;selected='';lastSignature='';index={battles:[]};messages.clear();render();setStatus('点击战斗、回合或阶段可跳转');scheduleRefresh();};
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
  const instance={version:"1.5.2",scriptId:resolveOwnCombatScriptId(window),dispose(){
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
  mobileEntry.syncExpanded(open);
  render();refresh();
})();
