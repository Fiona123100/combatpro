// 战斗行动选择器 v1.6.9 · 酒馆助手独立脚本 · @combatpro-script action-picker @version 1.6.9
(()=>{
"use strict";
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
  let expanded=false,floatingDirection=null,nativeConfirmed=false,hasBadge=false;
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
    [data-dlc-native-entry-button="${root.id}"][data-dlc-entry-badge="true"]{position:relative!important}
    [data-dlc-native-entry-button="${root.id}"][data-dlc-entry-badge="true"]::after{content:"";position:absolute;top:3px;right:3px;width:8px;height:8px;border-radius:50%;background:#f25f5c;box-shadow:0 0 0 1.5px rgba(15,15,24,.9);pointer-events:none}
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
    if(styledButton!==next){styledButton?.removeAttribute('data-dlc-native-entry-button');styledButton?.removeAttribute('data-dlc-entry-badge');styledButton=next;}
    if(group&&group.getAttribute('data-dlc-native-entry-group')!==root.id)group.setAttribute('data-dlc-native-entry-group',root.id);
    if(next&&next.getAttribute('data-dlc-native-entry-button')!==root.id)next.setAttribute('data-dlc-native-entry-button',root.id);
    if(next){
      if(hasBadge&&next.getAttribute('data-dlc-entry-badge')!=='true')next.setAttribute('data-dlc-entry-badge','true');
      else if(!hasBadge&&next.hasAttribute('data-dlc-entry-badge'))next.removeAttribute('data-dlc-entry-badge');
    }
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
    const pickerCap=panel.classList.contains('is-2d-split-pref')?1140:800;
    const limit=query.matches?Infinity:panel.classList.contains('picker')?pickerCap:320;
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
    const widthRoom=Math.max(0,right-left);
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
    setBadge(value){
      const next=!!value;
      if(hasBadge===next)return;
      hasBadge=next;
      if(styledButton){
        if(hasBadge)styledButton.setAttribute('data-dlc-entry-badge','true');
        else styledButton.removeAttribute('data-dlc-entry-badge');
      }
    },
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
        ()=>{nativeGroup?.removeAttribute('data-dlc-native-entry-group');styledButton?.removeAttribute('data-dlc-native-entry-button');styledButton?.removeAttribute('data-dlc-entry-badge');entryStyle.remove();},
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
// 战斗协议套件版本检测、本地冲突只读巡检与双脚本原地热更新模块（v1.5.1 加固版）
// 严格遵守边界铁律：对世界书与酒馆正则 100% 只读，仅在用户主动点击时通过 updateScriptTreesWith 原地更新双脚本。
const DLCReleaseConfig = {"version":"1.6.9","minWorldbook":"1.7.1","maxWorldbook":"*","repo":"Fiona123100/combatpro","branch":"main","cdnRoots":["https://testingcf.jsdelivr.net/gh/{repo}@{ref}","https://gcore.jsdelivr.net/gh/{repo}@{ref}","https://fastly.jsdelivr.net/gh/{repo}@{ref}","https://cdn.jsdelivr.net/gh/{repo}@{ref}"],"pickerId":"5529cfb8-3f42-483e-bf04-c9daeea68aa4","directoryId":"62b8584e-e476-4fee-a49a-59b420c57335","note":"登神长阶的要素/权能/法则（及神位/神国）效果内写有[消耗: 动作/攻击/攻击+动作/无: 资源]时自动拆为对应行动卡（底部固定权能/法则大招保留并存）；新增分身与召唤物指挥、自定义序列纯文本自定义行动，并修复宽屏左右分栏需先拉宽才能展开的问题（配套世界书 v1.8.4 范围跨度ΔP计入范围中心）。"};

const SuiteUpdater = (() => {
  const REPO_OVERRIDE_KEY = 'dlc-combatpro-update-repo';
  const PREFERRED_CDN_KEY = 'dlc-combatpro-preferred-cdn';
  const MANIFEST_CACHE_PREFIX = 'dlc-combatpro-manifest-v1:';
  const UPDATED_NOTICE_KEY = 'dlc-combatpro-updated-notice';
  const CACHE_TTL_MS = 10 * 60 * 1000;
  const BASE_CONFLICT_PATTERNS = [
    [/^(?:\[WS\])?\[本体\]\[世界设定\]登神长阶\s*$/, '[本体][世界设定]登神长阶'],
    [/^(?:\[WS\])?\[本体\]\[额外设定\]随机池\s*$|^\[随机池\]\s*$/, '[本体][额外设定]随机池'],
    [/^(?:\[WS\])?\[本体\]\[额外设定\]状态规则\s*$/, '[本体][额外设定]状态规则'],
    [/^(?:\[WS\])?\[本体\]\[额外设定\]品质效果限定\s*$/, '[本体][额外设定]品质效果限定'],
    [/^(?:\[WS\])?\[本体\]\[额外设定\]技能装备道具生成规则\s*$/, '[本体][额外设定]技能装备道具生成规则'],
    [/^(?:\[WS\])?\[本体\]\[额外设定\]战斗协议\s*$/, '[本体][额外设定]战斗协议'],
    [/^(?:\[WS\])?\[本体\]\[额外设定\]战斗生产规则\s*$/, '[本体][额外设定]战斗生产规则'],
    [/^(?:\[WS\])?\[本体\]\[额外设定\]核心数值表\s*$/, '[本体][额外设定]核心数值表'],
    [/^(?:\[WS\])?\[本体\]\[额外设定\]角色辅助指导\s*$/, '[本体][额外设定]角色辅助指导'],
  ];

  function parseVer(raw) {
    const match = /v?(\d+(?:\.\d+){1,3})/i.exec(String(raw || '').trim());
    if (!match) return null;
    const parts = match[1].split('.').map(n => Number(n));
    if (parts.some(n => !Number.isSafeInteger(n) || n < 0)) return null;
    while (parts.length < 3) parts.push(0);
    return { raw: match[1], parts };
  }

  function compareVer(a, b) {
    const va = typeof a === 'object' && a?.parts ? a : parseVer(a);
    const vb = typeof b === 'object' && b?.parts ? b : parseVer(b);
    if (!va || !vb) return 0;
    const len = Math.max(va.parts.length, vb.parts.length);
    for (let i = 0; i < len; i++) {
      const da = va.parts[i] ?? 0, db = vb.parts[i] ?? 0;
      if (da !== db) return da > db ? 1 : -1;
    }
    return 0;
  }

  function withinMin(ver, minBound) {
    if (!minBound || minBound === '*') return true;
    const v = parseVer(ver), m = parseVer(minBound);
    if (!v || !m) return true;
    return compareVer(v, m) >= 0;
  }

  function withinMax(ver, maxBound) {
    if (!maxBound || maxBound === '*') return true;
    const v = parseVer(ver);
    if (!v) return true;
    const text = String(maxBound).trim().replace(/^v/i, '');
    if (/[xX*]/.test(text)) {
      const segs = text.split('.');
      for (let i = 0; i < segs.length; i++) {
        if (/^[xX*]$/.test(segs[i])) return true;
        const limit = Number(segs[i]);
        if (!Number.isSafeInteger(limit)) return true;
        const cur = v.parts[i] ?? 0;
        if (cur < limit) return true;
        if (cur > limit) return false;
      }
      return true;
    }
    const m = parseVer(text);
    return m ? compareVer(v, m) <= 0 : true;
  }

  function withinRange(ver, minBound, maxBound) {
    return withinMin(ver, minBound) && withinMax(ver, maxBound);
  }

  function isImmutableRef(ref) {
    const text = String(ref || '').trim();
    return /^v\d+(?:\.\d+){1,3}$/i.test(text) || /^[0-9a-f]{7,40}$/i.test(text);
  }

  function withTimeout(promise, ms, message) {
    let timer = null;
    const timeout = new Promise((_, reject) => {
      timer = setTimeout(() => reject(new Error(message || '操作超时')), ms);
    });
    return Promise.race([Promise.resolve(promise), timeout]).finally(() => {
      if (timer) clearTimeout(timer);
    });
  }

  function extractCwVersion(content, extra) {
    if (extra && typeof extra.cw_project_version === 'string') {
      const parsed = parseVer(extra.cw_project_version);
      if (parsed) return parsed.raw;
    }
    const block = /<%#\s*poem-workshop-meta:v1-start\s*([\s\S]*?)\s*poem-workshop-meta:v1-end\s*%>/i.exec(String(content || ''));
    if (!block) return null;
    try {
      const meta = JSON.parse(block[1]);
      const ver = parseVer(meta?.cw_project_version);
      return ver ? ver.raw : null;
    } catch { return null; }
  }

  function extractEntryVersion(entry, wbName) {
    const content = String(entry?.content || '');
    const tagMatch = /@version\s+v?(\d+(?:\.\d+){1,3})/i.exec(content);
    if (tagMatch) return tagMatch[1];
    const cwVer = extractCwVersion(content, entry?.extra);
    if (cwVer) return cwVer;
    const wbMatch = /更复杂与全面的战斗协议[^\d]*v?(\d+\.\d+(?:\.\d+){0,2})/i.exec(String(wbName || ''))
      || /v(\d+\.\d+(?:\.\d+){1,2})/i.exec(String(wbName || ''));
    return wbMatch ? wbMatch[1] : null;
  }

  function isCombatProProtocolEntry(entry, name, isBaseEntry) {
    if (/\[更复杂与全面的战斗协议\]\[战斗协议\]\s*$/.test(name)) return true;
    if (isBaseEntry || name.includes('战斗协议概览')) return false;
    const content = String(entry?.content || '');
    if (!content.includes('<战斗协议>') || content.includes('<战斗协议概览>')) return false;
    return /@version\s+v?\d+\.\d+/.test(content) || content.includes('{站位与距离}');
  }

  // 仅从本脚本 iframe 自身读取 scriptId（兜底解析 TH-script--<name>--<id>，绝不从外层父窗口误读）
  function readOwnScriptId(win) {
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

  function identifyScript(script, config, runtimeIds) {
    const content = String(script?.content || ''), head = content.slice(0, 320), name = String(script?.name || '');
    if (runtimeIds?.picker && script?.id === runtimeIds.picker) return 'action-picker';
    if (runtimeIds?.directory && script?.id === runtimeIds.directory) return 'battle-directory';
    const marker = /@combatpro-script\s+(action-picker|battle-directory)\b/.exec(head);
    if (marker) return marker[1];
    if (config.pickerId && script?.id === config.pickerId) return 'action-picker';
    if (config.directoryId && script?.id === config.directoryId) return 'battle-directory';
    if (/^(?:\[[^\]]+\]\s*)*战斗行动选择器(?:\s|$|[-—·vV0-9（(])/.test(name)) return 'action-picker';
    if (/^(?:\[[^\]]+\]\s*)*战斗回合与阶段目录(?:\s|$|[-—·vV0-9（(])/.test(name)) return 'battle-directory';
    return null;
  }

  function extractScriptVersion(script) {
    const head = String(script?.content || '').slice(0, 360);
    const byTag = /@version\s+v?(\d+(?:\.\d+){1,3})/i.exec(head);
    if (byTag) return byTag[1];
    const byComment = /(?:战斗行动选择器|战斗回合与阶段目录)\s+v?(\d+(?:\.\d+){1,3})/i.exec(head);
    if (byComment) return byComment[1];
    return parseVer(script?.name)?.raw || parseVer(script?.info)?.raw || null;
  }

  // 两阶段跨作用域锁定：优先精确锁定运行态 scriptId 所属唯一条目；兜底仅选已启用条目，绝不误改其他作用域里禁用的冷备份
  function selectLockedTargets(candidates, runtimeId) {
    if (!candidates.length) return [];
    if (runtimeId) {
      const exact = candidates.filter(c => c.id === runtimeId);
      if (exact.length) return [exact[0]];
    }
    const enabledOnly = candidates.filter(c => c.enabled);
    if (enabledOnly.length) return [enabledOnly[0]];
    return [candidates[0]];
  }

  function validateScriptPayload(code, expectedKind, expectedVersion, minCurrentVersion) {
    const text = String(code || '');
    if (text.trim().length < 64) throw new Error('下载内容为空或长度异常');
    if (/^\s*<!doctype\s+html/i.test(text) || /^\s*<html/i.test(text)) throw new Error('镜像返回了网页而非脚本源码');
    const head = text.slice(0, 400);
    const marker = /@combatpro-script\s+(action-picker|battle-directory)\b/.exec(head);
    if (!marker || marker[1] !== expectedKind) throw new Error('脚本身份标记不匹配（期望 ' + expectedKind + '）');
    const ver = /@version\s+v?(\d+(?:\.\d+){1,3})/i.exec(head);
    if (!ver || compareVer(ver[1], expectedVersion) !== 0) throw new Error('脚本版本标记不匹配（期望 v' + expectedVersion + '）');
    if (minCurrentVersion && minCurrentVersion !== '1.4.x' && parseVer(minCurrentVersion) && compareVer(ver[1], minCurrentVersion) <= 0) {
      throw new Error('拦截版本回退或重复覆盖（当前已是 v' + minCurrentVersion + '）');
    }
    try { new Function(text); } catch (error) { throw new Error('脚本语法校验未通过：' + error.message); }
    return true;
  }

  function create({ host, doc, win, section, onBadge, onPlace, onFeedback, onBeforeSelfWrite }) {
    const config = {
      version: '1.5.2',
      minWorldbook: '1.7.1',
      maxWorldbook: '*',
      repo: 'Fiona123100/combatpro',
      branch: 'main',
      cdnRoots: [
        'https://testingcf.jsdelivr.net/gh/{repo}@{ref}',
        'https://gcore.jsdelivr.net/gh/{repo}@{ref}',
        'https://fastly.jsdelivr.net/gh/{repo}@{ref}',
        'https://cdn.jsdelivr.net/gh/{repo}@{ref}',
      ],
      pickerId: '',
      directoryId: '',
      ...(DLCReleaseConfig || {}),
    };
    const make = (tag, cls, text) => {
      const node = doc.createElement(tag);
      if (cls) node.className = cls;
      if (text !== undefined) node.textContent = text;
      return node;
    };
    const api = name => {
      for (const owner of [win, win?.TavernHelper, host?.TavernHelper, host]) {
        const fn = owner?.[name];
        if (typeof fn === 'function') return fn.bind(owner);
      }
      return null;
    };
    const storageGet = (storeName, key) => {
      for (const target of [host, win]) {
        try {
          const val = target?.[storeName]?.getItem(key);
          if (val !== null && val !== undefined) return val;
        } catch {}
      }
      return null;
    };
    const storageSet = (storeName, key, val) => {
      for (const target of [host, win]) {
        try { target?.[storeName]?.setItem(key, val); return true; } catch {}
      }
      return false;
    };
    const storageRemove = (storeName, key) => {
      for (const target of [host, win]) {
        try { target?.[storeName]?.removeItem(key); } catch {}
      }
    };

    let disposed = false, checking = false, updating = false, checkRevision = 0, updatePromise = null;
    let manifestCache = null, remoteState = 'idle', remoteError = '', manualNotice = '';
    let decision = null;

    // 读取刚刚完成原地热更的重载成功提示（20 秒内有效）
    try {
      const rawNotice = storageGet('sessionStorage', UPDATED_NOTICE_KEY);
      if (rawNotice) {
        storageRemove('sessionStorage', UPDATED_NOTICE_KEY);
        const parsed = JSON.parse(rawNotice);
        if (parsed?.version && Date.now() - Number(parsed.at || 0) < 20000) {
          manualNotice = '✓ 已成功热更新至 v' + parsed.version;
          onFeedback?.('✓ 脚本已热更新至 v' + parsed.version);
        }
      }
    } catch {}

    function resolveRepo() {
      const custom = storageGet('localStorage', REPO_OVERRIDE_KEY);
      if (custom !== null) return String(custom).trim();
      return String(config.repo || '').trim();
    }

    function runtimeIds() {
      const selfId = readOwnScriptId(win);
      const dirId = host.__DLC_BATTLE_DIRECTORY_V1__?.scriptId || '';
      return { 'action-picker': selfId, 'battle-directory': dirId, picker: selfId, directory: dirId };
    }

    function inspectScripts() {
      const getTrees = api('getScriptTrees');
      const ids = runtimeIds();
      const rawFound = { 'action-picker': [], 'battle-directory': [] };
      const runningDirVer = host.__DLC_BATTLE_DIRECTORY_V1__?.version
        || (doc.getElementById('dlc-battle-directory') ? '1.4.x' : null);

      if (!getTrees) {
        return {
          available: false,
          found: rawFound,
          locked: rawFound,
          pickerInstalledVersion: config.version,
          directoryInstalled: !!runningDirVer,
          directoryVersion: runningDirVer,
        };
      }

      const walkNodes = (nodes, scope, parentEnabled, folderId, visited) => {
        if (!Array.isArray(nodes)) return;
        for (const item of nodes) {
          if (!item || typeof item !== 'object' || visited.has(item)) continue;
          visited.add(item);
          if (item.type === 'folder' && Array.isArray(item.scripts)) {
            walkNodes(item.scripts, scope, parentEnabled && item.enabled !== false, item.id, visited);
          } else if (item.type === 'script' || item.content !== undefined) {
            const kind = identifyScript(item, config, ids);
            if (kind) {
              rawFound[kind].push({
                scope,
                folderId,
                enabled: !!(parentEnabled && item.enabled !== false),
                id: item.id,
                name: item.name,
                version: extractScriptVersion(item),
              });
            }
          }
        }
      };

      for (const scope of ['character', 'preset', 'global']) {
        let trees = null;
        try { trees = getTrees({ type: scope }); } catch { trees = null; }
        if (Array.isArray(trees)) walkNodes(trees, scope, true, null, new WeakSet());
      }

      const locked = {
        'action-picker': selectLockedTargets(rawFound['action-picker'], ids.picker),
        'battle-directory': selectLockedTargets(rawFound['battle-directory'], ids.directory),
      };
      const bestPicker = locked['action-picker'][0] || null;
      const bestDir = locked['battle-directory'][0] || null;
      return {
        available: true,
        found: rawFound,
        locked,
        pickerInstalledVersion: bestPicker?.version || config.version,
        directoryInstalled: locked['battle-directory'].length > 0 || !!runningDirVer,
        directoryVersion: bestDir?.version || runningDirVer || null,
      };
    }

    async function inspectWorldbooks() {
      const getWb = api('getWorldbook');
      const getGlobal = api('getGlobalWorldbookNames');
      const getChar = api('getCharWorldbookNames');
      const getChat = api('getChatWorldbookName');
      const getAllNames = api('getWorldbookNames');
      if (!getWb || (!getGlobal && !getChar && !getChat)) {
        return { available: false, empty: false, version: null, wbName: null, conflicts: [] };
      }

      const activeSet = new Set();
      try { for (const n of getGlobal?.() || []) if (n) activeSet.add(n); } catch {}
      try {
        const charWbs = getChar?.('current');
        if (charWbs?.primary) activeSet.add(charWbs.primary);
        for (const n of charWbs?.additional || []) if (n) activeSet.add(n);
      } catch {}
      try { const chatWb = getChat?.('current'); if (chatWb) activeSet.add(chatWb); } catch {}

      if (getAllNames && activeSet.size) {
        try {
          const valid = new Set(getAllNames() || []);
          for (const n of [...activeSet]) if (!valid.has(n)) activeSet.delete(n);
        } catch {}
      }

      if (!activeSet.size) {
        return { available: true, empty: true, version: null, wbName: null, conflicts: [] };
      }

      const protocolHits = [];
      const baseConflicts = new Set();
      let hasCombatProEntries = false, hasPoemBaseEntries = false;

      for (const wbName of activeSet) {
        let entries = null;
        try { entries = await getWb(wbName); } catch { entries = null; }
        if (!Array.isArray(entries)) continue;
        for (const entry of entries) {
          const name = String(entry?.name || '').trim();
          const isBase = /^(?:\[WS\])?\[本体\]\[/.test(name) || /^\[随机池\]\s*$/.test(name);
          const isProto = isCombatProProtocolEntry(entry, name, isBase);
          if (name.includes('更复杂与全面的战斗协议') || isProto) hasCombatProEntries = true;
          if (isBase) hasPoemBaseEntries = true;
          if (entry?.enabled === false) continue;
          if (isProto) {
            protocolHits.push({ wbName, entryName: name, version: extractEntryVersion(entry, wbName) });
          }
          for (const [re, label] of BASE_CONFLICT_PATTERNS) {
            if (re.test(name)) baseConflicts.add(label);
          }
        }
      }

      const conflicts = [];
      if (protocolHits.length > 1) {
        conflicts.push('同时启用了多份战斗协议条目（' + protocolHits.map(h => h.wbName).join('、') + '），请只保留一份');
      } else if (protocolHits.length === 0 && (hasCombatProEntries || baseConflicts.has('[本体][额外设定]战斗协议'))) {
        conflicts.push('检测到《命定之诗》环境但未启用 [更复杂与全面的战斗协议][战斗协议] 条目');
      }
      if (protocolHits.length >= 1 && baseConflicts.size > 0) {
        conflicts.push('本体同名条目未关闭（与扩展冲突）：' + [...baseConflicts].join('、'));
      }

      const primary = protocolHits[0] || null;
      return {
        available: true,
        empty: !hasCombatProEntries && !hasPoemBaseEntries && !protocolHits.length,
        version: primary?.version || null,
        wbName: primary?.wbName || null,
        conflicts,
      };
    }

    function inspectRegexes() {
      const getRegexes = api('getTavernRegexes');
      if (!getRegexes) return { available: false, conflicts: [] };
      const isCharEnabled = api('isCharacterTavernRegexesEnabled');
      const collected = [];
      let loadedAny = false;
      const scopes = [{ type: 'global' }, { type: 'preset', name: 'in_use' }];
      let charAllowed = true;
      try { if (isCharEnabled && isCharEnabled() === false) charAllowed = false; } catch {}
      if (charAllowed) scopes.push({ type: 'character', name: 'current' });

      for (const opt of scopes) {
        try {
          const list = getRegexes(opt);
          if (Array.isArray(list)) { loadedAny = true; collected.push(...list); }
        } catch {}
      }
      if (!loadedAny) {
        try {
          const fallback = getRegexes({ scope: 'all' });
          if (Array.isArray(fallback)) { loadedAny = true; collected.push(...fallback); }
        } catch {}
      }
      if (!loadedAny) return { available: false, conflicts: [] };

      const seen = new Set();
      const beautifiers = [], statusbars = [];
      for (const r of collected) {
        if (!r || r.enabled === false || r.disabled === true) continue;
        const key = r.id || ((r.script_name || r.scriptName || '') + ':' + (r.find_regex || r.findRegex || ''));
        if (seen.has(key)) continue;
        seen.add(key);
        const destDisplay = r.destination ? r.destination.display !== false : !r.promptOnly;
        if (!destDisplay) continue;
        const name = String(r.script_name ?? r.scriptName ?? '').trim();
        const findStr = String(r.find_regex ?? r.findRegex ?? '');
        const replaceStr = String(r.replace_string ?? r.replaceString ?? '');
        if ((/<action_info>/i.test(findStr) || /战斗\s*[&＆]\s*生产制作美化/.test(name))
          && /(?:<!DOCTYPE|<html|<div|<style|dlc-panel-payload)/i.test(replaceStr)) {
          beautifiers.push(name || '未命名战斗美化正则');
        }
        if (/StatusPlaceHolderImpl/i.test(findStr) && /(?:<!DOCTYPE|<html|<body|<script|<div)/i.test(replaceStr)) {
          statusbars.push(name || '未命名状态栏正则');
        }
      }
      const conflicts = [];
      if (beautifiers.length > 1) {
        conflicts.push('多份战斗美化正则同时启用（' + beautifiers.join('、') + '），请关闭原版或多余副本');
      }
      if (statusbars.length > 1) {
        conflicts.push('多份状态栏正则同时启用（' + statusbars.join('、') + '），请关闭原版状态栏或多余副本');
      }
      return { available: true, conflicts };
    }

    function orderedMirrorsForRef(ref) {
      const configured = Array.isArray(config.cdnRoots) && config.cdnRoots.length
        ? config.cdnRoots
        : ['https://testingcf.jsdelivr.net/gh/{repo}@{ref}', 'https://cdn.jsdelivr.net/gh/{repo}@{ref}'];
      // 避坑：gcore 对可变分支（如 @main）存在陈年脏缓存；testingcf 的 Cloudflare 边缘层对 Purge 存在数分钟延迟。
      // 因此可变分支优先走秒级响应 Purge 的 cdn / fastly，再以 testingcf 兜底（彻底跳过 gcore）；不可变 Tag 四节点全开。
      if (!isImmutableRef(ref)) {
        const noGcore = configured.filter(tpl => !tpl.includes('gcore.jsdelivr.net'));
        const score = tpl => tpl.includes('cdn.jsdelivr.net') ? 0 : tpl.includes('fastly.jsdelivr.net') ? 1 : 2;
        return [...noGcore].sort((a, b) => score(a) - score(b));
      }
      const list = [...configured];
      const preferred = storageGet('localStorage', PREFERRED_CDN_KEY);
      if (preferred && list.includes(preferred)) {
        list.splice(list.indexOf(preferred), 1);
        list.unshift(preferred);
      }
      return list;
    }

    async function fetchFromMirrors(candidates, { asJson = false, bypassCache = false, timeoutMs = 6500 } = {}) {
      const repo = resolveRepo();
      if (!repo) throw new Error('尚未配置远端更新仓库');
      if (!/^[\w.-]+\/[\w.-]+$/.test(repo)) throw new Error('远端仓库格式无效：' + repo);
      const fetchFn = (win?.fetch || host?.fetch)?.bind(win?.fetch ? win : host);
      if (!fetchFn) throw new Error('当前浏览器环境不支持 fetch');

      let lastError = null;
      for (const { ref, path: relPath } of candidates) {
        const roots = orderedMirrorsForRef(ref);
        for (const tpl of roots) {
          const base = tpl.replace('{repo}', repo).replace('{ref}', encodeURIComponent(ref));
          const sep = relPath.includes('?') ? '&' : '?';
          const url = base + '/' + relPath.replace(/^\/+/, '') + (bypassCache ? sep + '_t=' + Date.now() : '');
          const controller = typeof AbortController === 'function' ? new AbortController() : null;
          const timer = controller ? setTimeout(() => controller.abort(), timeoutMs) : null;
          try {
            const res = await fetchFn(url, {
              method: 'GET',
              cache: bypassCache || !isImmutableRef(ref) ? 'no-store' : 'default',
              signal: controller?.signal,
            });
            if (!res.ok) throw new Error('HTTP ' + res.status);
            const payload = asJson ? await res.json() : await res.text();
            storageSet('localStorage', PREFERRED_CDN_KEY, tpl);
            return payload;
          } catch (error) {
            lastError = error;
          } finally {
            if (timer) clearTimeout(timer);
          }
        }
      }
      throw lastError || new Error('所有 CDN 镜像均连接失败');
    }

    async function discoverLatestTag(repo, fetchFn) {
      const probes = [
        {
          url: `https://api.github.com/repos/${repo}/tags?per_page=10`,
          extract: data => Array.isArray(data) ? data.map(t => t?.name) : [],
        },
        {
          url: `https://data.jsdelivr.com/v1/package/gh/${repo}`,
          extract: data => Array.isArray(data?.versions) ? data.versions : [],
        },
        {
          url: `https://data.jsdelivr.com/v1/packages/gh/${repo}`,
          extract: data => Array.isArray(data?.versions) ? data.versions.map(v => typeof v === 'string' ? v : v?.version) : [],
        },
      ];
      const settled = await Promise.allSettled(probes.map(async ({ url, extract }) => {
        const controller = typeof AbortController === 'function' ? new AbortController() : null;
        const timer = controller ? setTimeout(() => controller.abort(), 3800) : null;
        try {
          const res = await fetchFn(url, { method: 'GET', cache: 'no-store', signal: controller?.signal });
          if (!res.ok) return [];
          const body = await res.json();
          return extract(body).filter(v => parseVer(v));
        } catch {
          return [];
        } finally {
          if (timer) clearTimeout(timer);
        }
      }));
      const allVersions = [];
      for (const item of settled) {
        if (item.status === 'fulfilled' && Array.isArray(item.value)) allVersions.push(...item.value);
      }
      if (!allVersions.length) return null;
      allVersions.sort((a, b) => compareVer(b, a));
      return 'v' + parseVer(allVersions[0]).raw;
    }

    function pickNewerManifest(a, b) {
      if (!a) return b;
      if (!b) return a;
      const topA = [...(a.releases || [])].sort((x, y) => compareVer(y.version, x.version))[0]?.version || '0.0.0';
      const topB = [...(b.releases || [])].sort((x, y) => compareVer(y.version, x.version))[0]?.version || '0.0.0';
      const cmpScript = compareVer(topB, topA);
      if (cmpScript !== 0) return cmpScript > 0 ? b : a;
      return compareVer(b.latestWorldbook || '0.0.0', a.latestWorldbook || '0.0.0') > 0 ? b : a;
    }

    async function fetchRawBranchManifest(repo, branch, fetchFn, force) {
      if (!fetchFn) return null;
      const controller = typeof AbortController === 'function' ? new AbortController() : null;
      const timer = controller ? setTimeout(() => controller.abort(), 3500) : null;
      try {
        const url = `https://raw.githubusercontent.com/${repo}/${encodeURIComponent(branch)}/manifest.json` + (force ? '?_t=' + Date.now() : '');
        const res = await fetchFn(url, { method: 'GET', cache: 'no-store', signal: controller?.signal });
        if (!res.ok) return null;
        const m = await res.json();
        return m && Array.isArray(m.releases) ? m : null;
      } catch {
        return null;
      } finally {
        if (timer) clearTimeout(timer);
      }
    }

    async function loadManifest({ force = false } = {}) {
      const repo = resolveRepo();
      if (!repo) {
        remoteState = 'unconfigured';
        remoteError = '';
        return null;
      }
      const branch = config.branch || 'main';
      const cacheKey = MANIFEST_CACHE_PREFIX + repo + '@' + branch;
      if (!force) {
        if (manifestCache && Date.now() - manifestCache.at < CACHE_TTL_MS && manifestCache.key === cacheKey) {
          remoteState = 'ok';
          return manifestCache.data;
        }
        try {
          const cached = JSON.parse(storageGet('sessionStorage', cacheKey) || 'null');
          if (cached?.data && Date.now() - Number(cached.at || 0) < CACHE_TTL_MS) {
            manifestCache = { key: cacheKey, at: cached.at, data: cached.data };
            remoteState = 'ok';
            return cached.data;
          }
        } catch {}
      }
      const fetchFn = (win?.fetch || host?.fetch)?.bind(win?.fetch ? win : host);
      let tagManifest = null, branchManifest = null, rawManifest = null, lastErr = null;
      await Promise.all([
        (async () => {
          if (!fetchFn) return;
          const latestTag = await discoverLatestTag(repo, fetchFn);
          if (latestTag) {
            try {
              const m = await fetchFromMirrors([{ ref: latestTag, path: 'manifest.json' }], { asJson: true, bypassCache: false });
              if (m && Array.isArray(m.releases)) tagManifest = m;
            } catch (e) { lastErr = e; }
          }
        })(),
        (async () => {
          try {
            const m = await fetchFromMirrors([{ ref: branch, path: 'manifest.json' }], { asJson: true, bypassCache: force });
            if (m && Array.isArray(m.releases)) branchManifest = m;
          } catch (e) { lastErr = e; }
        })(),
        (async () => {
          rawManifest = await fetchRawBranchManifest(repo, branch, fetchFn, force);
        })(),
      ]);

      const data = pickNewerManifest(pickNewerManifest(tagManifest, branchManifest), rawManifest);
      if (!data || !Array.isArray(data.releases)) throw lastErr || new Error('manifest.json 格式无效');
      const now = Date.now();
      manifestCache = { key: cacheKey, at: now, data };
      storageSet('sessionStorage', cacheKey, JSON.stringify({ at: now, data }));
      remoteState = 'ok';
      remoteError = '';
      return data;
    }

    function evaluate(local, manifest) {
      const wLocal = local.worldbook.version;
      const pickerVer = local.scripts.pickerInstalledVersion || config.version;
      const dirInstalled = local.scripts.directoryInstalled;
      const dirVer = local.scripts.directoryVersion;
      const conflicts = [...local.worldbook.conflicts, ...local.regexes.conflicts];

      const localMismatch = !!(dirInstalled && dirVer && dirVer !== '1.4.x' && compareVer(pickerVer, dirVer) !== 0)
        || !!(dirInstalled && dirVer === '1.4.x');
      if (localMismatch) {
        conflicts.push('本地双脚本版本不一致：行动选择器 v' + pickerVer + ' / 战斗目录 v' + dirVer);
      }

      const currentReleaseMeta = manifest?.releases?.find(r => parseVer(r?.version) && compareVer(r.version, pickerVer) === 0);
      const effectiveMinWb = currentReleaseMeta?.minWorldbook ?? config.minWorldbook;
      const effectiveMaxWb = currentReleaseMeta?.maxWorldbook ?? config.maxWorldbook;
      const scriptTooOldForWb = !!(wLocal && !withinMax(wLocal, effectiveMaxWb));
      const wbBelowMin = !!(wLocal && !withinMin(wLocal, effectiveMinWb));

      let targetRelease = null, sLatest = null;
      const wLatest = manifest?.latestWorldbook || null;
      if (manifest?.releases?.length) {
        const sorted = [...manifest.releases]
          .filter(r => parseVer(r?.version))
          .sort((a, b) => compareVer(b.version, a.version));
        sLatest = sorted[0]?.version || null;
        let compatible;
        if (wLocal) {
          compatible = sorted.filter(r => withinRange(wLocal, r.minWorldbook, r.maxWorldbook));
        } else {
          const p = parseVer(pickerVer);
          const minSelf = p ? (p.parts[0] + '.' + p.parts[1] + '.0') : '*';
          const maxSelf = p ? (p.parts[0] + '.' + p.parts[1] + '.x') : '*';
          compatible = sorted.filter(r => withinRange(r.version, minSelf, maxSelf));
        }
        targetRelease = compatible[0] || null;
      }

      const sTarget = targetRelease?.version || null;
      const pickerNeedsUpdate = !!(sTarget && compareVer(sTarget, pickerVer) > 0);
      const directoryNeedsUpdate = !!(dirInstalled && sTarget && (!dirVer || dirVer === '1.4.x' || compareVer(sTarget, dirVer) > 0));
      const hasUpdate = pickerNeedsUpdate || directoryNeedsUpdate;

      let workshopHint = '';
      if (!hasUpdate && wLocal && wLatest && compareVer(wLatest, wLocal) > 0) {
        if (sLatest && compareVer(sLatest, pickerVer) > 0) {
          workshopHint = '远端已发布新版世界书 v' + wLatest + ' 与配套脚本 v' + sLatest + '，请先在【创意工坊】更新世界书与美化正则，再回此处同步升级脚本。';
        } else {
          workshopHint = '远端已发布新版世界书 v' + wLatest + '（当前脚本 v' + pickerVer + ' 已兼容），可按需前往【创意工坊】更新世界书。';
        }
      } else if (wbBelowMin) {
        workshopHint = '当前世界书 v' + wLocal + ' 低于本脚本建议下限 v' + effectiveMinWb + '，建议在【创意工坊】检查更新。';
      }

      const hasBadge = hasUpdate || scriptTooOldForWb || conflicts.length > 0;
      let pillText = '✓ 版本匹配', pillTone = 'ok';
      if (hasUpdate) {
        pillText = scriptTooOldForWb ? '● 脚本偏低' : '● 可更新 v' + sTarget;
        pillTone = 'update';
      } else if (scriptTooOldForWb) {
        pillText = '⚠ 脚本偏低';
        pillTone = 'warn';
      } else if (conflicts.length > 0) {
        pillText = '⚠ 发现冲突';
        pillTone = 'warn';
      } else if (workshopHint) {
        pillText = '有新世界书';
        pillTone = 'info';
      } else if (!wLocal) {
        pillText = 'v' + pickerVer;
        pillTone = 'neutral';
      }

      return {
        local,
        wLocal,
        wLatest,
        pickerVer,
        dirInstalled,
        dirVer,
        targetRelease,
        sTarget,
        pickerNeedsUpdate,
        directoryNeedsUpdate,
        hasUpdate,
        scriptTooOldForWb,
        workshopHint,
        conflicts,
        hasBadge,
        pillText,
        pillTone,
      };
    }

    function paint() {
      if (disposed || !section) return;
      section.replaceChildren();

      const headRow = make('div', 'settings-head-row');
      headRow.append(make('div', 'settings-label', '版本与更新'));
      if (decision) {
        const pill = make('span', 'update-pill', decision.pillText);
        pill.dataset.tone = decision.pillTone;
        headRow.append(pill);
      }
      const checkBtn = make('button', 'update-check-btn', checking ? '检查中…' : '检查更新');
      checkBtn.type = 'button';
      checkBtn.disabled = checking || updating;
      checkBtn.addEventListener('click', () => checkNow());
      headRow.append(checkBtn);
      section.append(headRow);

      const card = make('div', 'update-card');
      const wbRow = make('div', 'update-kv');
      wbRow.append(make('span', 'update-k', '扩展世界书'));
      const wbText = !decision
        ? '读取中…'
        : decision.wLocal
          ? 'v' + decision.wLocal
          : !decision.local.worldbook.available
            ? '当前环境未开放读取'
            : decision.local.worldbook.empty
              ? '当前卡片未启用'
              : '已启用（未标版本号）';
      wbRow.append(make('span', 'update-v', wbText));
      card.append(wbRow);

      const scriptRow = make('div', 'update-kv');
      scriptRow.append(make('span', 'update-k', '酒馆脚本'));
      const pVer = decision?.pickerVer || config.version;
      const pendingReload = compareVer(pVer, config.version) > 0 ? '（重载生效）' : '';
      const dText = !decision
        ? ''
        : decision.dirInstalled
          ? ' · 目录 v' + (decision.dirVer || '未知')
          : ' · 目录未安装';
      scriptRow.append(make('span', 'update-v', '选择器 v' + pVer + pendingReload + dText));
      card.append(scriptRow);

      if (decision?.hasUpdate && decision.targetRelease) {
        const msg = decision.scriptTooOldForWb
          ? '世界书已升级至 v' + decision.wLocal + '，当前脚本偏低，请一键同步至 v' + decision.sTarget + '。'
          : '适配当前世界书最新脚本：v' + decision.sTarget + (decision.targetRelease.note ? ' — ' + decision.targetRelease.note : '');
        const note = make('div', 'update-note', msg);
        note.dataset.tone = decision.scriptTooOldForWb ? 'warn' : 'info';
        card.append(note);

        const applyBtn = make('button', 'update-apply-btn', updating ? '正在下载并校验更新…' : '一键更新脚本至 v' + decision.sTarget);
        applyBtn.type = 'button';
        applyBtn.disabled = updating || checking;
        applyBtn.addEventListener('click', () => applyUpdate());
        card.append(applyBtn);
      } else if (decision?.scriptTooOldForWb) {
        const note = make('div', 'update-note', '世界书已升级至 v' + decision.wLocal + '，当前脚本 v' + decision.pickerVer + ' 偏低。' + (resolveRepo() ? '请点击右上角「检查更新」获取新版脚本。' : '尚未配置远端仓库，请导入适配新版世界书的脚本。'));
        note.dataset.tone = 'warn';
        card.append(note);
      } else if (decision?.workshopHint) {
        const note = make('div', 'update-note', decision.workshopHint);
        note.dataset.tone = 'info';
        card.append(note);
      }

      if (manualNotice) {
        const note = make('div', 'update-note', manualNotice);
        note.dataset.tone = manualNotice.startsWith('✓') ? 'ok' : remoteError ? 'warn' : 'info';
        card.append(note);
      }

      if (decision?.conflicts?.length) {
        const list = make('ul', 'update-conflicts');
        for (const item of decision.conflicts) list.append(make('li', '', item));
        card.append(list);
      }

      section.append(card);
      onPlace?.();
    }

    async function refresh({ forceRemote = false, userInitiated = false } = {}) {
      if (disposed) return null;
      const token = ++checkRevision;
      checking = true;
      if (userInitiated) { manualNotice = ''; remoteError = ''; }
      paint();

      try {
        const [worldbook, scripts, regexes] = await Promise.all([
          inspectWorldbooks(),
          Promise.resolve(inspectScripts()),
          Promise.resolve(inspectRegexes()),
        ]);
        let manifest = manifestCache?.data || null;
        const repo = resolveRepo();
        if (repo) {
          try {
            manifest = await loadManifest({ force: forceRemote });
          } catch (error) {
            remoteState = 'error';
            remoteError = error?.message || '连接失败';
            if (userInitiated) manualNotice = '检查远端更新失败：' + remoteError;
          }
        } else {
          remoteState = 'unconfigured';
          manifest = null;
          if (userInitiated) {
            manualNotice = '当前已完成本地版本与冲突自检（远端热更仓库待发布后启用）。';
          }
        }
        if (disposed || token !== checkRevision) return decision;
        decision = evaluate({ worldbook, scripts, regexes }, manifest);
        if (userInitiated && repo && !remoteError && !decision.hasUpdate && !decision.workshopHint) {
          manualNotice = '✓ 当前已是适配世界书的最新脚本（v' + decision.pickerVer + '）';
        }
        onBadge?.(!!decision.hasBadge);
      } finally {
        if (!disposed && token === checkRevision) {
          checking = false;
          paint();
        }
      }
      return decision;
    }

    async function checkNow() {
      return refresh({ forceRemote: true, userInitiated: true });
    }

    async function fetchScriptFile(release, kind, minCurrentVersion) {
      const file = release?.scripts?.[kind] || (kind + '.js');
      const prefix = String(release.pathPrefix || ('releases/v' + release.version)).replace(/^\/+|\/+$/g, '');
      const relPath = prefix + '/' + file;
      const candidates = [];
      if (release.tag) candidates.push({ ref: release.tag, path: relPath });
      candidates.push({ ref: config.branch || 'main', path: relPath });
      const code = await fetchFromMirrors(candidates, { asJson: false, bypassCache: false, timeoutMs: 8000 });
      validateScriptPayload(code, kind, release.version, minCurrentVersion);
      return code;
    }

    function applyUpdate() {
      if (updatePromise) return updatePromise;
      if (disposed || updating || !decision?.hasUpdate || !decision.targetRelease) return Promise.resolve(false);
      updatePromise = (async () => {
        const updateTrees = api('updateScriptTreesWith'), getTrees = api('getScriptTrees');
        if (!updateTrees || !getTrees) {
          manualNotice = '当前酒馆助手不支持 updateScriptTreesWith 接口，请升级酒馆助手或手动导入更新。';
          remoteError = 'unsupported';
          paint();
          return false;
        }

        const release = decision.targetRelease, targetVer = release.version;
        updating = true;
        manualNotice = '';
        remoteError = '';
        paint();

        try {
          const freshScripts = inspectScripts();
          const pickerTargets = freshScripts.locked['action-picker'];
          const dirTargets = freshScripts.locked['battle-directory'];
          if (!pickerTargets.length && !dirTargets.length) {
            throw new Error('在酒馆助手脚本库中未定位到可写回的脚本条目');
          }

          const needPicker = pickerTargets.some(t => !t.version || compareVer(targetVer, t.version) > 0);
          const needDir = dirTargets.some(t => !t.version || compareVer(targetVer, t.version) > 0);
          if (!needPicker && !needDir) {
            manualNotice = '✓ 脚本库中已是 v' + targetVer;
            await refresh({ forceRemote: false });
            return true;
          }

          const downloads = {};
          if (needDir) downloads['battle-directory'] = await fetchScriptFile(release, 'battle-directory', dirTargets[0]?.version);
          if (needPicker) downloads['action-picker'] = await fetchScriptFile(release, 'action-picker', pickerTargets[0]?.version);

          // 异步下载后二次复查 disposed，防止下载期间用户切换聊天或卸载脚本导致幽灵写入
          if (disposed) return false;

          // 构造精确锁定表：仅改写两阶段锁定的唯一目标条目，绝不触碰其他作用域里禁用的冷备份副本
          const lockedMap = new Map();
          const addLocked = (targets, kind) => {
            for (const t of targets) {
              if (!downloads[kind]) continue;
              if (!lockedMap.has(t.scope)) lockedMap.set(t.scope, new Map());
              lockedMap.get(t.scope).set(t.id, kind);
            }
          };
          if (needDir) addLocked(dirTargets, 'battle-directory');
          if (needPicker) addLocked(pickerTargets, 'action-picker');

          const selfScope = pickerTargets[0]?.scope || 'global';
          const orderedScopes = [...lockedMap.keys()].sort((a, b) => (a === selfScope ? 1 : 0) - (b === selfScope ? 1 : 0));

          storageSet('sessionStorage', UPDATED_NOTICE_KEY, JSON.stringify({ version: targetVer, at: Date.now() }));

          const patchNode = (script, kind) => {
            const code = downloads[kind];
            if (!code || script.content === code) return script;
            const baseTitle = (kind === 'action-picker' ? '战斗行动选择器 v' : '战斗回合与阶段目录 v') + targetVer;
            const nextName = kind === 'battle-directory' && /跟随面板设置/.test(script.name || '')
              ? baseTitle + '（跟随面板设置）'
              : baseTitle;
            return { ...script, name: nextName, info: baseTitle, content: code };
          };

          const patchTreeList = (nodes, scopeTargets, visited) => {
            if (!Array.isArray(nodes)) return nodes;
            let changed = false;
            const nextNodes = nodes.map(item => {
              if (!item || typeof item !== 'object' || visited.has(item)) return item;
              visited.add(item);
              if (item.type === 'folder' && Array.isArray(item.scripts)) {
                const nextSub = patchTreeList(item.scripts, scopeTargets, visited);
                if (nextSub !== item.scripts) {
                  changed = true;
                  return { ...item, scripts: nextSub };
                }
                return item;
              }
              const kind = scopeTargets.get(item.id);
              if (!kind) return item;
              const nextItem = patchNode(item, kind);
              if (nextItem !== item) changed = true;
              return nextItem;
            });
            return changed ? nextNodes : nodes;
          };

          for (const scope of orderedScopes) {
            if (disposed) return true;
            if (scope === selfScope && downloads['action-picker']) {
              // 写自身作用域前先保存草稿接力快照并收起悬浮设置卡片，杜绝宿主重载 iframe 时残留弹窗
              try { onBeforeSelfWrite?.(); } catch {}
            }
            const scopeTargets = lockedMap.get(scope);
            await withTimeout(
              updateTrees(trees => patchTreeList(trees, scopeTargets, new WeakSet()), { type: scope }),
              5000,
              '写入酒馆脚本库超时（' + scope + '）',
            );
          }

          if (disposed) return true;
          // 保留 UPDATED_NOTICE_KEY 与草稿接力快照（带 20s 过期时间戳），供宿主异步 nextTick 重建新 iframe 时读取消费
          manualNotice = '✓ 已成功写入 v' + targetVer + '（双脚本原地更新完成）';
          onFeedback?.('✓ 脚本已热更新至 v' + targetVer);
          await refresh({ forceRemote: false });
          return true;
        } catch (error) {
          if (disposed) return true;
          storageRemove('sessionStorage', UPDATED_NOTICE_KEY);
          storageRemove('sessionStorage', 'dlc-combatpro-picker-handoff');
          remoteError = error?.message || '更新失败';
          manualNotice = '热更新未执行：' + remoteError;
          return false;
        } finally {
          if (!disposed) {
            updating = false;
            paint();
          }
        }
      })().finally(() => { updatePromise = null; });
      return updatePromise;
    }

    paint();
    const bootTimer = host.setTimeout(() => { if (!disposed) refresh({ forceRemote: false }); }, 180);

    return {
      refresh,
      checkNow,
      applyUpdate,
      getDecision: () => decision,
      dispose() {
        disposed = true;
        host.clearTimeout(bootTimer);
      },
    };
  }

  return { create, parseVer, compareVer, withinRange, withinMax, isImmutableRef, validateScriptPayload };
})();
// “面板设置”：行动选择器右上角的齿轮按钮与设置面板，包含界面主题、标题字体与正文字体。
// 选择立即作用于行动选择器、战斗目录和所有已渲染的战斗美化面板。
// The sheet lives directly in the shadow root (position: fixed) so a short or
// transformed picker panel can neither clip nor offset it.
function createPanelSettings({ host, doc, win, shadow, bar, before, target, onApply, onBadge, onFeedback, onBeforeSelfWrite }) {
  const make = (tag, cls, text) => { const node = doc.createElement(tag); if (cls) node.className = cls; if (text !== undefined) node.textContent = text; return node; };
  const hostDoc = host.document;
  const button = make('button', 'icon settings-toggle');
  button.type = 'button'; button.title = '面板设置'; button.setAttribute('aria-label', '面板设置');
  button.setAttribute('aria-haspopup', 'dialog'); button.setAttribute('aria-expanded', 'false');
  button.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M10.3 3.4h3.4l.5 2.4a6.8 6.8 0 0 1 1.7 1l2.3-.8 1.7 2.9-1.8 1.6a6.9 6.9 0 0 1 0 2l1.8 1.6-1.7 2.9-2.3-.8a6.8 6.8 0 0 1-1.7 1l-.5 2.4h-3.4l-.5-2.4a6.8 6.8 0 0 1-1.7-1l-2.3.8-1.7-2.9 1.8-1.6a6.9 6.9 0 0 1 0-2L4.1 9.9l1.7-2.9 2.3.8a6.8 6.8 0 0 1 1.7-1Z"/><circle cx="12" cy="12" r="2.7"/></svg>';
  bar.insertBefore(button, before);

  const sheet = make('section', 'settings-panel'); sheet.hidden = true;
  sheet.id = 'dlc-panel-settings'; sheet.setAttribute('role', 'dialog'); sheet.setAttribute('aria-label', '面板设置');
  button.setAttribute('aria-controls', sheet.id);
  const head = make('div', 'settings-head');
  const closeButton = make('button', 'icon settings-close', '×');
  closeButton.type = 'button'; closeButton.title = '关闭设置'; closeButton.setAttribute('aria-label', '关闭设置');
  head.append(make('h2', 'settings-title', '面板设置'), closeButton);
  const body = make('div', 'settings-body');
  const updateSection = typeof SuiteUpdater === 'object' && SuiteUpdater?.create ? make('div', 'settings-section update-section') : null;
  if (updateSection) body.append(updateSection);
  // Every option group behaves as a radio group: arrows move and apply at once.
  const groups = [];
  function group(title, id, className) {
    const section = make('div', 'settings-section');
    const label = make('div', 'settings-label', title); label.id = id;
    const list = make('div', className); list.setAttribute('role', 'radiogroup'); list.setAttribute('aria-labelledby', id);
    section.append(label, list); body.append(section);
    return list;
  }

  const themeGrid = group('界面主题', 'dlc-theme-label', 'theme-grid');
  const cards = DLCTheme.themes.map(theme => {
    const card = make('button', 'theme-card');
    card.type = 'button'; card.dataset.theme = theme.id; card.setAttribute('role', 'radio');
    const mini = make('span', 'theme-preview'); mini.setAttribute('aria-hidden', 'true');
    const band = make('span', 'tp-head'); band.append(make('span', 'tp-title'), make('span', 'tp-chip'));
    mini.append(band, make('span', 'tp-line'), make('span', 'tp-line tp-short'));
    const words = make('span', 'theme-words');
    words.append(make('span', 'theme-name', theme.name), make('span', 'theme-note', theme.note || ''));
    card.append(mini, words, make('span', 'theme-check', '✓'));
    card.addEventListener('click', () => chooseTheme(theme.id));
    themeGrid.append(card);
    return card;
  });
  groups.push({ items: cards, choose: node => chooseTheme(node.dataset.theme) });

  const chips = {};
  for (const [kind, title] of [['title', '标题字体'], ['body', '正文字体']]) {
    const row = group(title, 'dlc-font-' + kind + '-label', 'font-row');
    chips[kind] = DLCTheme.fonts.map(font => {
      const chip = make('button', 'font-chip', font.name);
      chip.type = 'button'; chip.dataset.font = font.id; chip.dataset.kind = kind; chip.title = font.note || font.name;
      chip.setAttribute('role', 'radio');
      chip.addEventListener('click', () => chooseFont(kind, font.id));
      row.append(chip);
      return chip;
    });
    groups.push({ items: chips[kind], choose: node => chooseFont(kind, node.dataset.font) });
  }
  body.append(make('p', 'settings-hint', '战斗美化面板和战斗目录会同步使用这里的设置，保存在本设备的浏览器中。楷体、仿宋在部分手机上未内置，会自动改用宋体。'));
  sheet.append(head, body);
  shadow.append(sheet);
  let disposed = false;

  function paint(id = DLCTheme.read(host)) {
    const defaultName = DLCTheme.themes.find(theme => theme.id === DLCTheme.defaultTheme)?.name || '默认';
    for (const card of cards) {
      const chosen = card.dataset.theme === id, colors = DLCTheme.preview(card.dataset.theme, hostDoc), mini = card.firstChild;
      card.setAttribute('aria-checked', String(chosen)); card.tabIndex = chosen ? 0 : -1;
      mini.classList.toggle('is-auto', !colors);
      for (const [key, value] of Object.entries(colors || {})) mini.style.setProperty('--tp-' + key, value);
      if (card.dataset.theme === 'tavern') card.querySelector('.theme-note').textContent = colors ? '按当前酒馆美化主题配色' : '未读到酒馆主题色，暂用' + defaultName;
    }
    for (const kind of ['title', 'body']) {
      const current = DLCTheme.readFont(kind, host);
      for (const chip of chips[kind]) {
        const chosen = chip.dataset.font === current;
        chip.setAttribute('aria-checked', String(chosen)); chip.tabIndex = chosen ? 0 : -1;
        chip.style.fontFamily = DLCTheme.fontStack(chip.dataset.font, hostDoc);
      }
    }
  }
  function refresh() { const id = DLCTheme.apply(target, hostDoc); paint(id); onApply?.(id); return id; }
  // Below the gear when it fits, else above; when neither fits the sheet scrolls
  // inside the larger side so it never covers the header buttons.
  function place() {
    if (sheet.hidden) return;
    const anchor = button.getBoundingClientRect(), width = Math.min(360, host.innerWidth - 16);
    sheet.style.width = width + 'px';
    sheet.style.maxHeight = 'none';
    const height = sheet.getBoundingClientRect().height;
    const roomBelow = host.innerHeight - 8 - (anchor.bottom + 6), roomAbove = anchor.top - 6 - 8;
    const left = Math.max(8, Math.min(anchor.right - width, host.innerWidth - width - 8));
    let top, limit;
    if (height <= roomBelow) { top = anchor.bottom + 6; limit = roomBelow; }
    else if (height <= roomAbove) { top = anchor.top - 6 - height; limit = roomAbove; }
    else if (Math.max(roomBelow, roomAbove) >= 200) {
      limit = Math.max(roomBelow, roomAbove);
      top = roomBelow >= roomAbove ? anchor.bottom + 6 : 8;
    } else { top = 8; limit = host.innerHeight - 16; }
    sheet.style.maxHeight = limit + 'px';
    sheet.style.left = left + 'px'; sheet.style.top = top + 'px';
  }
  function outside(event) { const path = event.composedPath(); if (!path.includes(sheet) && !path.includes(button)) close(); }
  // Clicks inside message iframes never reach the host document; the host window blurs instead.
  function blurred() { host.setTimeout(() => { if (hostDoc.activeElement?.tagName === 'IFRAME' || !hostDoc.hasFocus()) close(); }, 0); }
  function open() {
    if (disposed) return;
    paint(); sheet.hidden = false; button.setAttribute('aria-expanded', 'true'); place();
    hostDoc.addEventListener('pointerdown', outside, true); host.addEventListener('resize', place); host.addEventListener('blur', blurred);
    (cards.find(card => card.tabIndex === 0) || cards[0]).focus({ preventScroll: true });
    updater?.refresh({ forceRemote: false });
  }
  function close(restore = false) {
    if (sheet.hidden) return;
    sheet.hidden = true; button.setAttribute('aria-expanded', 'false');
    hostDoc.removeEventListener('pointerdown', outside, true); host.removeEventListener('resize', place); host.removeEventListener('blur', blurred);
    if (restore) button.focus({ preventScroll: true });
  }
  // Choosing keeps the sheet open so players can compare on the live UI.
  function chooseTheme(id) {
    DLCTheme.write(id, host); refresh();
    cards.find(card => card.dataset.theme === id)?.focus({ preventScroll: true });
  }
  function chooseFont(kind, id) {
    DLCTheme.writeFont(kind, id, host); refresh(); place();
    chips[kind].find(chip => chip.dataset.font === id)?.focus({ preventScroll: true });
  }
  button.addEventListener('click', () => sheet.hidden ? open() : close());
  closeButton.addEventListener('click', () => close(true));
  sheet.addEventListener('keydown', event => {
    if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); close(true); return; }
    const active = shadow.activeElement, owner = groups.find(item => item.items.includes(active));
    if (!owner) return;
    const index = owner.items.indexOf(active), count = owner.items.length;
    const step = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 }[event.key];
    const next = step ? (index + step + count) % count : event.key === 'Home' ? 0 : event.key === 'End' ? count - 1 : -1;
    if (next >= 0) { event.preventDefault(); owner.choose(owner.items[next]); }
  });
  // Choices from another tab and tavern theme or font edits arrive here as well.
  const stopWatch = DLCTheme.watch(window, target, hostDoc, id => { paint(id); onApply?.(id); });
  const stopTavern = DLCTheme.observeTavern(hostDoc, () => {
    if (!DLCTheme.followsTavern(host)) { if (!sheet.hidden) paint(); return; }
    refresh(); DLCTheme.pulse(host);
  });
  const updater = updateSection ? SuiteUpdater.create({
    host, doc, win, section: updateSection,
    onBadge(flag) {
      if (flag) button.dataset.hasBadge = 'true';
      else delete button.dataset.hasBadge;
      button.title = flag ? '面板设置（有版本更新或冲突提示）' : '面板设置';
      onBadge?.(flag);
    },
    onPlace: place,
    onFeedback,
    onBeforeSelfWrite() {
      close(false);
      onBeforeSelfWrite?.();
    },
  }) : null;
  refresh();
  return {
    button, sheet, open, close, refresh, updater,
    dispose() { disposed = true; close(); updater?.dispose(); stopWatch(); stopTavern(); sheet.remove(); button.remove(); },
  };
}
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
// 技能标签美化：作用对象、范围与形状、有效距离层次、轨迹类型、关联属性、核心功能、威力与八大学派各有图标和颜色。
// 只增加图标与着色，标签文字（textContent）与原文完全一致，读取与发送逻辑不受影响。
const SkillTags = (() => {
  'use strict';
  const TIERS = /(贴身|近程|中程|远程|超视距|超距)(\s*\([^()]*\))?/g;
  const tierName = word => word === '超视距' ? '超距' : word;
  const ATTRIBUTES = { 力量: 'str', 敏捷: 'agi', 体质: 'con', 智力: 'int', 精神: 'spi' };
  const FUNCTIONS = { 伤害: 'red', 治疗: 'teal', 控制: 'violet', 增益: 'amber', 减益: 'plum', 功能: 'slate' };
  const SHAPES = { 圆: 'circle', 扇: 'sector', 锥: 'cone', 线: 'line', 环: 'ring' };
  // 八大学派：塑能（火焰）、防护（盾）、咒法（法阵）、预言（眼）、惑心（心）、幻象（面具）、死灵（骷髅）、变化（炼金三角）。
  const SCHOOLS = { 塑能: 'evocation', 防护: 'abjuration', 咒法: 'conjuration', 预言: 'divination', 惑心: 'enchantment', 幻象: 'illusion', 死灵: 'necromancy', 变化: 'transmutation' };
  const ICONS = {
    distance: '<path d="M4 12h16M8 8l-4 4 4 4M16 8l4 4-4 4"/>',
    trajStraight: '<circle cx="4.5" cy="12" r="1.9"/><path d="M6.5 12h13M15.5 8l4 4-4 4"/>',
    trajFree: '<circle cx="4.5" cy="17" r="1.9"/><path d="M6.3 16.2 11 9.5l4.2 4.2L19.5 7M15.5 7h4v4"/>',
    trajNone: '<circle cx="5" cy="17" r="1.9"/><path d="M9.4 12.6 11 11M17.2 3.8l.9 2.5 2.5.9-2.5.9-.9 2.5-.9-2.5-2.5-.9 2.5-.9Z"/>',
    single: '<circle cx="12" cy="12" r="6.5"/><circle cx="12" cy="12" r="1.6"/><path d="M12 2.5v3.5M12 18v3.5M2.5 12H6M18 12h3.5"/>',
    self: '<circle cx="12" cy="7.5" r="3.5"/><path d="M5 20.5c.8-4.3 3.6-6.5 7-6.5s6.2 2.2 7 6.5"/>',
    point: '<path d="M12 21s-6.5-6.2-6.5-11.2a6.5 6.5 0 0 1 13 0C18.5 14.8 12 21 12 21Z"/><circle cx="12" cy="9.8" r="2.2"/>',
    circle: '<circle cx="12" cy="12" r="8.5"/><circle cx="12" cy="12" r="1.4" fill="currentColor"/>',
    sector: '<path d="M12 20 4.2 8.2a9.5 9.5 0 0 1 15.6 0Z"/>',
    cone: '<path d="M3.5 12 20.5 4.5v15Z"/>',
    line: '<path d="M3 9.5h18v5H3Z"/>',
    ring: '<circle cx="12" cy="12" r="8.5"/><circle cx="12" cy="12" r="4"/>',
    area: '<circle cx="12" cy="12" r="8.5" stroke-dasharray="3 2.4"/>',
    red: '<path d="m12 2.8 2.4 6.1 6.5.4-5 4.2 1.6 6.4L12 16.4l-5.5 3.5 1.6-6.4-5-4.2 6.5-.4Z"/>',
    teal: '<path d="M12 5v14M5 12h14"/>',
    violet: '<rect x="5.5" y="10.5" width="13" height="9.5" rx="1.5"/><path d="M8.5 10.5V8a3.5 3.5 0 0 1 7 0v2.5"/>',
    amber: '<path d="M12 19.5V5M6 11l6-6 6 6"/>',
    plum: '<path d="M12 4.5V19M6 13l6 6 6-6"/>',
    slate: '<path d="M12 3.5 20.5 12 12 20.5 3.5 12Z"/>',
    power: '<path d="M13.5 2.5 5 13.5h6l-1 8 8.5-11h-6Z"/>',
    evocation: '<path d="M12 2.8c.9 3.4 5.6 5.4 5.6 10.4A5.6 5.6 0 0 1 6.4 13.2c0-2.6 1.4-4.2 2.7-5.4.2 1.9.9 3 2.1 3.5-.1-3.4-.4-6 .8-8.5Z"/>',
    abjuration: '<path d="M12 2.8 4.6 5.9v5.6c0 4.6 3.1 8.1 7.4 9.7 4.3-1.6 7.4-5.1 7.4-9.7V5.9Z"/><path d="M12 7v9"/>',
    conjuration: '<circle cx="12" cy="12" r="8.6"/><path d="m12 6.6 1.5 3.9 3.9 1.5-3.9 1.5L12 17.4l-1.5-3.9L6.6 12l3.9-1.5Z"/>',
    divination: '<path d="M2.6 12S6 5.8 12 5.8 21.4 12 21.4 12 18 18.2 12 18.2 2.6 12 2.6 12Z"/><circle cx="12" cy="12" r="2.8"/>',
    enchantment: '<path d="M12 20.2s-7.6-4.6-7.6-10.4A4.3 4.3 0 0 1 12 7.2a4.3 4.3 0 0 1 7.6 2.6c0 5.8-7.6 10.4-7.6 10.4Z"/>',
    illusion: '<path d="M2.8 9.2c3.3-1.6 6.3-1.4 9.2.6 2.9-2 5.9-2.2 9.2-.6-.3 4.8-2.6 7.6-5.2 7.6-1.9 0-3.1-1.6-4-3.1-.9 1.5-2.1 3.1-4 3.1-2.6 0-4.9-2.8-5.2-7.6Z"/><path d="M7 11.6h2M15 11.6h2"/>',
    necromancy: '<path d="M12 3a7.4 7.4 0 0 0-7.4 7.4c0 2.6 1.3 4.5 3 5.6v4h8.8v-4c1.7-1.1 3-3 3-5.6A7.4 7.4 0 0 0 12 3Z"/><circle cx="9.1" cy="11" r="1.5"/><circle cx="14.9" cy="11" r="1.5"/><path d="M12 15.6v2"/>',
    transmutation: '<circle cx="12" cy="12" r="8.6"/><path d="M12 5.6 18 16H6Z"/>',
  };
  const filterTone = text => /敌方|敵方|敌人|enemy/i.test(text) ? 'red' : /友方|盟友|ally/i.test(text) ? 'blue' : /所有|全部|全体|all/i.test(text) ? 'violet' : /环境|環境/.test(text) ? 'teal' : '';

  function classifyTrajPart(rawPart) {
    const p = String(rawPart ?? '').trim();
    if (/^(?:直线|直線)(?:\s*\(\s*\d+\s*\))?$/.test(p)) return { mode: 'straight', tone: 'steel', icon: 'trajStraight' };
    if (/^自由(?:\s*\(\s*\d+\s*\))?$/.test(p)) return { mode: 'free', tone: 'teal', icon: 'trajFree' };
    if (/^(?:无|無)$/.test(p)) return { mode: 'none', tone: 'violet', icon: 'trajNone' };
    return null;
  }

  function splitTopSlash(text) {
    const parts = [];
    let depth = 0, start = 0;
    for (let i = 0; i < text.length; i++) {
      if ('(['.includes(text[i])) depth++;
      else if (')]'.includes(text[i])) depth--;
      if (depth < 0) return null;
      if (!depth && text[i] === '/') { parts.push(text.slice(start, i)); start = i + 1; }
    }
    if (depth) return null;
    parts.push(text.slice(start));
    return parts;
  }

  function makeIcon(doc, name) {
    const icon = doc.createElement('span');
    icon.className = 'tag-icon';
    icon.setAttribute('aria-hidden', 'true');
    icon.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">' + ICONS[name] + '</svg>';
    return icon;
  }

  // Returns the chip kind, colour tone, icon and the tier that colours it.
  function classify(raw) {
    const tag = String(raw ?? '').trim();
    const firstTier = (tag.match(/贴身|近程|中程|远程|超视距|超距/) || [])[0];
    const tier = firstTier ? tierName(firstTier) : '';
    if (/^有效距离\s*:/.test(tag)) return { kind: 'dist', tone: 'sand', icon: 'distance', tier };
    const trajHead = /^(?:轨迹|軌跡)\s*:\s*/.exec(tag);
    if (trajHead) {
      const body = tag.slice(trajHead[0].length);
      const rawParts = splitTopSlash(body);
      if (rawParts && rawParts.length === 1) {
        const one = classifyTrajPart(rawParts[0]);
        if (one) return { kind: 'traj', tone: one.tone, icon: one.icon, trajMode: one.mode };
      } else if (rawParts && rawParts.length > 1) {
        const parsed = rawParts.map(classifyTrajPart);
        if (parsed.every(Boolean)) {
          return { kind: 'traj', tone: 'slate', icon: '', trajParts: rawParts.map((rawPart, idx) => ({ rawPart, ...parsed[idx] })) };
        }
      }
      return { kind: '', tone: '', icon: '' };
    }
    if (/^范围\s*:/.test(tag)) {
      const shape = (tag.match(/\+\s*(圆|扇|锥|线|环)/) || [])[1];
      return { kind: 'area', tone: filterTone(tag) || 'red', icon: SHAPES[shape] || 'area', tier, shape: shape || '' };
    }
    const target = tag.replace(/^目标类型\s*:\s*/, '');
    if (/^单体(?:\([^)]*\))*$/.test(target)) return { kind: 'target', tone: filterTone(target) || 'red', icon: 'single' };
    if (/^自身(?:\([^)]*\))*$/.test(target)) return { kind: 'target', tone: 'blue', icon: 'self' };
    if (/^(?:点位|作用点|坐标点)(?:\([^)]*\))*$/.test(target)) return { kind: 'target', tone: 'slate', icon: 'point' };
    if (/^(?:环境|環境)(?:\([^)]*\))*$/.test(target)) return { kind: 'target', tone: 'teal', icon: 'point' };
    if (/\//.test(target) && /单体|自身|点位|环境|范围\s*:/.test(target)) return { kind: 'target', tone: 'slate', icon: 'single', tier };
    if (/^(?:贴身|近程|中程|远程|超视距|超距)(?:\s*\([^()]*\))*$/.test(tag)) return { kind: 'dist', tone: 'sand', icon: 'distance', tier };
    const school = tag.match(/^(塑能|防护|咒法|预言|惑心|幻象|死灵|变化)(?:系|学派)?$/);
    if (school) return { kind: 'school', tone: SCHOOLS[school[1]], icon: SCHOOLS[school[1]] };
    if (ATTRIBUTES[tag]) return { kind: 'attr', tone: ATTRIBUTES[tag], icon: '' };
    if (FUNCTIONS[tag]) return { kind: 'func', tone: FUNCTIONS[tag], icon: FUNCTIONS[tag] };
    if (/^威力\s*:/.test(tag)) return { kind: 'power', tone: 'amber', icon: 'power' };
    return { kind: '', tone: '', icon: '' };
  }

  function appendTrajValue(doc, parent, text) {
    const cap = /(\s*\(\s*\d+\s*\))/.exec(text);
    if (!cap) { parent.append(doc.createTextNode(text)); return; }
    if (cap.index > 0) parent.append(doc.createTextNode(text.slice(0, cap.index)));
    const span = doc.createElement('span');
    span.className = 'traj-cap';
    span.textContent = cap[0];
    parent.append(span);
    if (cap.index + cap[0].length < text.length) parent.append(doc.createTextNode(text.slice(cap.index + cap[0].length)));
  }

  // The tag text is appended piece by piece so tiers and keys can be coloured.
  function appendText(doc, node, tag, info) {
    let rest = tag;
    const key = /^(\s*(?:有效距离|范围|目标类型|轨迹|軌跡|威力)\s*:\s*)/.exec(rest);
    if (key) {
      const label = doc.createElement('span'); label.className = 'tag-key'; label.textContent = key[0];
      node.append(label); rest = rest.slice(key[0].length);
    }
    if (info.kind === 'traj') {
      if (info.trajParts) {
        const rawParts = splitTopSlash(rest);
        if (rawParts && rawParts.length === info.trajParts.length) {
          rawParts.forEach((rawPart, idx) => {
            if (idx > 0) {
              const sep = doc.createElement('span'); sep.className = 'dlc-separator'; sep.textContent = '/';
              node.append(sep);
            }
            const item = info.trajParts[idx];
            const part = doc.createElement('span');
            part.className = 'dlc-traj-part';
            part.dataset.tone = item.tone;
            if (item.icon && ICONS[item.icon]) part.append(makeIcon(doc, item.icon));
            appendTrajValue(doc, part, rawPart);
            node.append(part);
          });
          return;
        }
      }
      appendTrajValue(doc, node, rest);
      return;
    }
    if (!info.tier) { node.append(doc.createTextNode(rest)); return; }
    let at = 0;
    for (const match of rest.matchAll(TIERS)) {
      if (match.index > at) node.append(doc.createTextNode(rest.slice(at, match.index)));
      const tier = doc.createElement('span'); tier.className = 'tier'; tier.dataset.tier = tierName(match[1]); tier.textContent = match[0];
      node.append(tier); at = match.index + match[0].length;
    }
    if (at < rest.length) node.append(doc.createTextNode(rest.slice(at)));
  }

  function chip(doc, raw) {
    const tag = String(raw ?? '');
    const info = classify(tag), node = doc.createElement('span');
    node.className = 'tag' + (info.kind ? ' tag-' + info.kind : '');
    if (info.tone) node.dataset.tone = info.tone;
    if (info.tier) node.dataset.tier = info.tier;
    if (info.trajMode) node.dataset.trajMode = info.trajMode;
    if (info.icon && ICONS[info.icon]) node.append(makeIcon(doc, info.icon));
    if (info.kind) appendText(doc, node, tag, info); else node.textContent = tag;
    return node;
  }
  return { classify, chip };
})();
// 标题栏按钮图标：刷新与关闭改为与齿轮、底部按钮切换相同尺寸的线条图标，四个按钮对齐。
const HeaderIcons={refresh:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M19.4 12.6A7.5 7.5 0 1 1 17.3 6.7"/><path d="M19.6 3.8v4.6H15"/></svg>',close:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" aria-hidden="true"><path d="m6.5 6.5 11 11M17.5 6.5l-11 11"/></svg>'};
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
/* Font Awesome Free 6.5.1 by @fontawesome - https://fontawesome.com License - https://fontawesome.com/license/free (Icons: CC BY 4.0, Fonts: SIL OFL 1.1, Code: MIT License) Copyright 2023 Fonticons, Inc. */
const categoryIcons={"action":{"viewBox":"0 0 448 512","paths":["M96 48L82.7 61.3C70.7 73.3 64 89.5 64 106.5V238.9c0 10.7 5.3 20.7 14.2 26.6l10.6 7c14.3 9.6 32.7 10.7 48.1 3l3.2-1.6c2.6-1.3 5-2.8 7.3-4.5l49.4-37c6.6-5 15.7-5 22.3 0c10.2 7.7 9.9 23.1-.7 30.3L90.4 350C73.9 361.3 64 380 64 400H384l28.9-159c2.1-11.3 3.1-22.8 3.1-34.3V192C416 86 330 0 224 0H83.8C72.9 0 64 8.9 64 19.8c0 7.5 4.2 14.3 10.9 17.7L96 48zm24 68a20 20 0 1 1 40 0 20 20 0 1 1 -40 0zM22.6 473.4c-4.2 4.2-6.6 10-6.6 16C16 501.9 26.1 512 38.6 512H409.4c12.5 0 22.6-10.1 22.6-22.6c0-6-2.4-11.8-6.6-16L384 432H64L22.6 473.4z"],"color":"#9f7aea"},"attack":{"viewBox":"0 0 512 512","paths":["M256 0c17.7 0 32 14.3 32 32V42.4c93.7 13.9 167.7 88 181.6 181.6H480c17.7 0 32 14.3 32 32s-14.3 32-32 32H469.6c-13.9 93.7-88 167.7-181.6 181.6V480c0 17.7-14.3 32-32 32s-32-14.3-32-32V469.6C130.3 455.7 56.3 381.7 42.4 288H32c-17.7 0-32-14.3-32-32s14.3-32 32-32H42.4C56.3 130.3 130.3 56.3 224 42.4V32c0-17.7 14.3-32 32-32zM107.4 288c12.5 58.3 58.4 104.1 116.6 116.6V384c0-17.7 14.3-32 32-32s32 14.3 32 32v20.6c58.3-12.5 104.1-58.4 116.6-116.6H384c-17.7 0-32-14.3-32-32s14.3-32 32-32h20.6C392.1 165.7 346.3 119.9 288 107.4V128c0 17.7-14.3 32-32 32s-32-14.3-32-32V107.4C165.7 119.9 119.9 165.7 107.4 224H128c17.7 0 32 14.3 32 32s-14.3 32-32 32H107.4zM256 224a32 32 0 1 1 0 64 32 32 0 1 1 0-64z"],"color":"#fc8181"},"free":{"viewBox":"0 0 512 512","paths":["M224 96Q240 272 416 288Q240 304 224 480Q208 304 32 288Q208 272 224 96Z","M416 16Q424 88 496 96Q424 104 416 176Q408 104 336 96Q408 88 416 16Z"],"color":"#4fd1c5"}};
/* Pure projections of the DLC 1.5.0 target, range and one-dimensional area rules. */
const ActionRules = (() => {
  const pairs = { '[': ']', '(': ')', '{': '}' };
  const canonical = value => String(value ?? '').replace(/（/g, '(').replace(/）/g, ')').replace(/【/g, '[').replace(/】/g, ']').replace(/［/g, '[').replace(/］/g, ']').replace(/：/g, ':').replace(/／/g, '/').replace(/＋/g, '+').trim();
  const number = value => value !== null && value !== undefined && String(value).trim() !== '' && Number.isFinite(Number(value)) ? Number(value) : null;

  function stripOuter(text, characters = '[(') {
    let value = canonical(text);
    while (value.length > 1 && characters.includes(value[0]) && pairs[value[0]] === value.at(-1)) {
      const stack = [];
      let enclosesAll = true;
      for (let i = 0; i < value.length; i++) {
        if (pairs[value[i]]) stack.push(pairs[value[i]]);
        else if (stack.at(-1) === value[i]) stack.pop();
        if (!stack.length && i < value.length - 1) { enclosesAll = false; break; }
      }
      if (!enclosesAll || stack.length) break;
      value = value.slice(1, -1).trim();
    }
    return value;
  }

  function splitTop(text, separators) {
    const result = [];
    const stack = [];
    let start = 0;
    for (let i = 0; i < text.length; i++) {
      const char = text[i];
      if (pairs[char]) stack.push(pairs[char]);
      else if (stack.at(-1) === char) stack.pop();
      else if (!stack.length && separators.includes(char)) {
        if (text.slice(start, i).trim()) result.push(text.slice(start, i).trim());
        start = i + 1;
      }
    }
    if (text.slice(start).trim()) result.push(text.slice(start).trim());
    return result;
  }

  function normalizeTags(input) {
    if (Array.isArray(input)) return input.flatMap(normalizeTags);
    if (input === null || input === undefined) return [];
    if (typeof input !== 'string') return [];
    const source = canonical(input);
    if (!source) return [];
    if (/^\[\s*["']/.test(source)) {
      try { const array = JSON.parse(source); if (Array.isArray(array)) return normalizeTags(array); } catch (_) { /* Treat malformed JSON as ordinary tag text. */ }
    }
    const tags = [];
    let at = 0;
    while (at < source.length) {
      if (source[at] === '[') {
        let depth = 1, end = at + 1;
        while (end < source.length && depth) { if (source[end] === '[') depth++; if (source[end] === ']') depth--; end++; }
        if (!depth) {
          tags.push(...splitTop(stripOuter(source.slice(at, end), '['), ',，;；\n|'));
          at = end;
          continue;
        }
      }
      const next = source.indexOf('[', at + 1);
      const end = next < 0 ? source.length : next;
      tags.push(...splitTop(source.slice(at, end), ',，;；\n|'));
      at = end;
    }
    return tags.map(text => text.trim()).filter(Boolean);
  }

  function parseDistance(text) {
    const value = stripOuter(text);
    const simple = number(value);
    if (simple !== null) return simple >= 0 ? simple : null;
    const match = value.match(/\(\s*(\d+(?:\.\d+)?)\s*\)/);
    return match ? Number(match[1]) : null;
  }

  function targetFilter(text) {
    if (/(?:\(|^)(?:敌方|敵方|敌人|enemy)(?:\)|$)/i.test(text)) return 'enemy';
    if (/(?:\(|^)(?:友方|盟友|ally)(?:\)|$)/i.test(text)) return 'ally';
    if (/(?:\(|^)(?:所有|全部|全体|all)(?:\)|$)/i.test(text)) return 'all';
    if (/(?:\(|^)(?:环境|環境|environment)(?:\)|$)/i.test(text)) return 'environment';
    return null;
  }

  function parseTargetPart(text) {
    const value = stripOuter(text);
    const base = { kind: 'manual', range: null, radius: null, shape: null, filter: null, label: value, notes: [] };
    // Targets may carry several trailing notes in parentheses, e.g. “单体(敌方)(近战)” or “自身(施法)”.
    if (/^单体(?:\([^)]*\))*$/.test(value)) return { ...base, kind: 'single', filter: targetFilter(value.slice(2)) };
    if (/^自身(?:\([^)]*\))*$/.test(value)) return { ...base, kind: 'self', range: 0, filter: 'ally' };
    if (/^(?:环境|環境|点位|作用点|坐标点)(?:\([^)]*\))*$/.test(value)) return { ...base, kind: 'point', filter: /环境|環境/.test(value) ? 'environment' : null };
    if (/^范围\s*:/.test(value)) {
      const body = value.replace(/^范围\s*:\s*/, '').replace(/[\[\]]/g, '');
      const shape = body.match(/\+\s*(圆|扇|锥|线|环)(?:形)?/);
      const radius = parseDistance(body);
      const filter = targetFilter(body) || 'enemy';
      const notes = [];
      if (radius === null) notes.push('范围大小待补充');
      if (!shape) notes.push('范围形状待补充');
      return { ...base, kind: 'area', radius, shape: shape?.[1] || null, filter, notes };
    }
    return null;
  }

  function targetParts(tag) {
    const value = stripOuter(tag).replace(/^目标类型\s*:\s*/, '');
    const parts = splitTop(value, '/');
    const parsed = parts.map(parseTargetPart);
    if (!parsed.some(Boolean)) return [];
    return parts.map((part, i) => parsed[i] || { kind: 'manual', range: null, radius: null, shape: null, filter: null, label: stripOuter(part), notes: ['目标类型未识别，请自行说明'] });
  }

  // These are effect groups, not nested prose leaves or movement segments.
  // Movement parsing uses the same groups so a nested effect cannot shift targets.
  function effectEntries(effects) {
    const namedLine = line => String(line).trim().match(/^([^:：\n\[\]【】［］]{1,40})[:：]\s*(.*)$/);
    const labelOf = value => value && typeof value === 'object' && !Array.isArray(value)
      ? Object.keys(value).filter(key => !key.startsWith('_')).join('、')
      : typeof value === 'string' ? namedLine(value.split(/\r?\n/)[0])?.[1]?.trim() || '' : '';
    if (Array.isArray(effects)) return effects.filter(value => value !== null && value !== undefined && value !== '').map(value => ({ label: labelOf(value), value }));
    if (effects && typeof effects === 'object') return Object.entries(effects).filter(([key]) => !key.startsWith('_')).map(([label, value]) => ({ label, value }));
    if (typeof effects !== 'string' || !effects.trim()) return [];
    const entries = [];
    for (const line of effects.split(/\r?\n/)) {
      if (!line.trim()) continue;
      const named = namedLine(line);
      if (named) entries.push({ label: named[1].trim(), value: named[2] });
      else if (entries.length) entries[entries.length - 1].value += '\n' + line;
      else entries.push({ label: '', value: line });
    }
    return entries;
  }

  function effectTargetMapping(targetCount, effectCount, manualBindings = {}) {
    const targets = targetCount === null || targetCount === undefined || targetCount === 0 ? 1 : Number(targetCount);
    const effects = effectCount === null || effectCount === undefined ? 0 : Number(effectCount);
    const validCounts = Number.isSafeInteger(targets) && targets > 0 && Number.isSafeInteger(effects) && effects >= 0;
    const fail = error => ({ reliable: false, error, indexes: Array.from({ length: validCounts ? effects : 0 }, () => null), domains: Array.from({ length: validCounts ? effects : 0 }, () => []), complete: false });
    if (!validCounts) return fail('目标项数或效果条数无效，请核对数据。');
    if (targets > 1 && targets > effects) return fail(`目标项数（${targets}）多于效果条数（${effects}），请核对目标标签与效果；不同独立目标须分条描述。`);
    const fixed = Array(effects).fill(null);
    if (manualBindings === null || manualBindings === undefined) manualBindings = {};
    if (typeof manualBindings !== 'object') return fail('效果配对数据无效，请重新选择。');
    for (const [key, value] of Object.entries(manualBindings)) {
      if (value === null || value === undefined || value === '') continue;
      const index = Number(key), target = typeof value === 'string' && /^\d+$/.test(value) ? Number(value) : value;
      if (!/^\d+$/.test(key) || !Number.isSafeInteger(index) || index < 0 || index >= effects ||
          !Number.isSafeInteger(target) || target < 0 || target >= targets) return fail('效果配对中的效果或目标项不存在，请重新选择。');
      if (fixed[index] !== null && fixed[index] !== target) return fail('同一效果包含相互冲突的目标配对，请重新选择。');
      fixed[index] = target;
    }
    const reliable = targets === 1 || targets === effects;
    // An absent effect description is allowed for a single manually described target.
    if (!effects) return { reliable, error: '', indexes: [], domains: [], complete: true };

    // State k means targets 0..k-1 have appeared. An effect may reuse any of them
    // or introduce exactly target k. Requiring the final state to be targets
    // makes every declared target appear, in its declared first-occurrence order.
    // Forward/backward reachability is O(effects * targets), without enumerating
    // the exponentially many possible full assignments.
    const forward = Array.from({ length: effects + 1 }, () => new Uint8Array(targets + 1));
    const backward = Array.from({ length: effects + 1 }, () => new Uint8Array(targets + 1));
    forward[0][0] = 1;
    for (let i = 0; i < effects; i++) {
      for (let k = 0; k <= targets; k++) {
        if (!forward[i][k]) continue;
        if (fixed[i] === null) {
          if (k) forward[i + 1][k] = 1;
          if (k < targets) forward[i + 1][k + 1] = 1;
        } else if (fixed[i] < k) forward[i + 1][k] = 1;
        else if (fixed[i] === k && k < targets) forward[i + 1][k + 1] = 1;
      }
    }
    if (!forward[effects][targets]) return fail('已选效果配对相互冲突：目标须按首次出现顺序对应，且每个目标项至少对应一条效果。请调整或撤销配对。');
    backward[effects][targets] = 1;
    for (let i = effects - 1; i >= 0; i--) {
      for (let k = 0; k <= targets; k++) {
        if (fixed[i] === null) backward[i][k] = (k > 0 && backward[i + 1][k]) || (k < targets && backward[i + 1][k + 1]) ? 1 : 0;
        else if (fixed[i] < k) backward[i][k] = backward[i + 1][k];
        else if (fixed[i] === k && k < targets) backward[i][k] = backward[i + 1][k + 1];
      }
    }
    const domains = fixed.map((binding, i) => {
      if (binding !== null) return [binding];
      const possible = new Uint8Array(targets);
      let sharedEnd = -1;
      for (let k = 0; k <= targets; k++) {
        if (!forward[i][k]) continue;
        if (k > 0 && backward[i + 1][k]) sharedEnd = Math.max(sharedEnd, k - 1);
        if (k < targets && backward[i + 1][k + 1]) possible[k] = 1;
      }
      for (let target = 0; target <= sharedEnd; target++) possible[target] = 1;
      return Array.from(possible).flatMap((allowed, target) => allowed ? [target] : []);
    });
    const indexes = domains.map(domain => domain.length === 1 ? domain[0] : null);
    return { reliable, error: '', indexes, domains, complete: indexes.every(index => index !== null) };
  }

  // Eligibility (slots) is independent of how many slots one use consumes.
  // Read a recognized category before ':' so resource/prose slashes stay literal.
  function parseCost(value) {
    const cost = canonical(value).replace(/動作/g, '动作').replace(/攻擊/g, '攻击').replace(/無/g, '无').replace(/｜/g, '|').replace(/＆/g, '&');
    const colonIdx = cost.indexOf(':');
    const hasColon = colonIdx !== -1;
    const head = stripOuter(hasColon ? cost.slice(0, colonIdx) : cost);
    const tail = hasColon ? cost.slice(colonIdx + 1).trim() : '';
    const actTok = '(?:[1-9]\\d*\\s*(?:个|次|点)?\\s*)?(?:\\[\\s*(?:战术)?动作(?:行动)?\\s*\\]|(?:战术)?动作(?:行动)?)';
    const atkTok = '(?:[1-9]\\d*\\s*(?:个|次|点)?\\s*)?(?:\\[\\s*攻击(?:行动)?\\s*\\]|攻击(?:行动)?)';
    const slotTok = '(?:' + actTok + '|' + atkTok + ')';
    const joinTok = '(?:\\s*(?:\\/|\\||或|\\+|&|、|,|，|和|与|及|并)\\s*|\\s+)';
    const seqPat = slotTok + '(?:' + joinTok + slotTok + ')*';
    const declared = new RegExp('^' + seqPat + '$').test(head);
    const additional = [...tail.matchAll(new RegExp('[;；,，+&\\n|]\\s*(' + seqPat + ')\\s*:', 'g'))].map(match => match[1]);
    if (/^(?:无|无消耗)$/.test(head) && !additional.length) {
      const validFree = !hasColon || tail.length > 0;
      return { slots: [], costMode: 'all', free: validFree, declared: validFree };
    }
    const category = declared ? [head, ...additional].join(';') : cost;
    const slots = [];
    if (/动作/.test(category)) slots.push('action');
    if (/攻击/.test(category)) slots.push('attack');
    const choice = declared && new RegExp('^(?:' + atkTok + '\\s*(?:\\/|\\||或)\\s*' + actTok + '|' + actTok + '\\s*(?:\\/|\\||或)\\s*' + atkTok + ')$').test(head);
    return { slots, costMode: slots.length > 1 && choice && !additional.length ? 'choice' : 'all', free: false, declared };
  }

  function isFreeCost(value) {
    return parseCost(value).free === true;
  }

  function occupiesBoth(skill) {
    return !!skill && skill.slots.length > 1 && skill.costMode !== 'choice';
  }

  // 严格显式轨迹解析（禁止模糊语义推断）：识别 直线 / 自由 / 自由(Y) / 无，并容错兼容 直线(Y)。
  function parseTrajectoryPart(text) {
    const value = stripOuter(text);
    if (!value) return null;
    const straightM = /^(?:直线|直線)(?:\s*\(\s*(\d+)\s*\))?$/.exec(value);
    if (straightM) {
      const cap = straightM[1] !== undefined ? Number(straightM[1]) : null;
      return { mode: 'straight', cap: Number.isSafeInteger(cap) ? cap : null, explicit: true, raw: value, error: '' };
    }
    if (/^(?:无|無)$/.test(value)) return { mode: 'none', cap: null, explicit: true, raw: value, error: '' };
    const freeM = /^自由(?:\s*\(\s*(\d+)\s*\))?$/.exec(value);
    if (freeM) {
      const cap = freeM[1] !== undefined ? Number(freeM[1]) : null;
      return { mode: 'free', cap: Number.isSafeInteger(cap) ? cap : null, explicit: true, raw: value, error: '' };
    }
    if (/^(?:无|無)\s*\(/.test(value)) {
      return { mode: 'invalid', cap: null, explicit: true, raw: value, error: '“无”轨迹不含长度上限 (Y)' };
    }
    return { mode: 'invalid', cap: null, explicit: true, raw: value, error: '轨迹写法未识别（仅支持 直线/自由/自由(Y)/无）' };
  }

  function defaultTrajCap(range) {
    const x = number(range);
    if (x === null || x < 0) return null;
    const xi = Math.floor(x);
    return isqrt(2 * xi * xi);
  }

  function parseSkill(skill) {
    const tags = normalizeTags(skill.tags);
    let { slots, costMode } = parseCost(skill.cost);
    if (skill.itemKind) {
      slots = ['action', 'attack'].filter(slot => Array.isArray(skill.itemSlots) && skill.itemSlots.includes(slot));
      costMode = skill.itemCostMode || 'all';
    } else if (skill.skillSubEffect) {
      slots = ['action', 'attack'].filter(slot => Array.isArray(skill.subSlots) && skill.subSlots.includes(slot));
      costMode = skill.subCostMode || 'all';
    }
    const targets = tags.flatMap(targetParts);
    const ranges = tags.filter(tag => /^有效距离\s*:/.test(stripOuter(tag))).flatMap(tag => splitTop(stripOuter(tag).replace(/^有效距离\s*:\s*/, ''), '/').map(parseDistance));
    const trajs = tags.filter(tag => /^(?:轨迹|軌跡)\s*:/.test(stripOuter(tag))).flatMap(tag => splitTop(stripOuter(tag).replace(/^(?:轨迹|軌跡)\s*:\s*/, ''), '/').map(parseTrajectoryPart));
    const effects = effectEntries(skill.effects);
    const count = Math.max(targets.length, 1);
    const effectCount = effects.length;
    const mapping = effectTargetMapping(count, effectCount, skill.effectBindings);
    const effectMappingReliable = mapping.reliable;
    const result = [];
    for (let i = 0; i < count; i++) {
      const parsed = targets[i];
      const target = parsed ? { ...parsed, notes: [...parsed.notes] } : { kind: 'manual', range: null, radius: null, shape: null, filter: null, label: '自定目标', notes: ['目标类型待补充，请自行说明'] };
      target.index = i;
      target.effectLabel = effects.filter((_, index) => mapping.indexes[index] === i).map(entry => entry.label).filter(Boolean).join('、');
      target.range = target.kind === 'self' ? 0 : (ranges.length === 1 ? ranges[0] : ranges[i] ?? null);
      if (target.range === null) target.notes.push('有效距离待补充');
      if (ranges.length > 1 && ranges.length !== count) target.notes.push('有效距离项数与目标项数不一致，请核对标签');
      const trajEntry = trajs.length === 1 && count === 1 ? trajs[0] : (trajs[i] ?? null);
      if (trajs.length > 1 && trajs.length !== count) target.notes.push('轨迹项数与目标项数不一致，请核对标签');
      if (trajEntry?.error) target.notes.push(trajEntry.error);
      const defaultMode = (target.kind === 'self' || target.range === 0) ? 'none' : 'straight';
      target.trajMode = trajEntry && trajEntry.mode !== 'invalid' ? trajEntry.mode : defaultMode;
      target.trajExplicit = !!(trajEntry && trajEntry.explicit && trajEntry.mode !== 'invalid');
      target.trajExplicitCap = (target.trajMode === 'free' || target.trajMode === 'straight') ? (trajEntry?.cap ?? null) : null;
      const defCap = target.range != null ? defaultTrajCap(target.range) : null;
      target.trajCap = target.trajMode === 'free'
        ? (target.trajExplicitCap ?? defCap)
        : (target.trajMode === 'straight' ? target.trajExplicitCap : null);
      if (target.trajMode === 'free' && target.trajExplicitCap !== null && defCap !== null && target.trajExplicitCap < defCap) {
        target.notes.push('自由轨迹上限 Y(' + target.trajExplicitCap + ') 小于默认轨迹上限 ' + defCap);
      }
      result.push(target);
    }
    const targetEffectError = skill.ascensionActive && count > effectCount ? '' : mapping.error;
    return { ...skill, tags, slots, costMode, targets: result, effectCount, effectMappingReliable, effectMapping: mapping, targetEffectError };
  }

  function isqrt(s) {
    if (!(s > 0)) return 0;
    let d = Math.floor(Math.sqrt(s));
    while ((d + 1) * (d + 1) <= s) d++;
    while (d * d > s) d--;
    return d;
  }

  // 二维站位距离：S = ΔX² + ΔY²；S = 0 时 D = 0，否则取满足 (D-1)² < S ≤ D² 的整数 D（向上取整 ceil(√S)），
  // 因此 D ≤ R 当且仅当 S ≤ R²（真实欧氏距离 √S ≤ R）。
  function distS(s) {
    if (!(s > 0)) return 0;
    const d = isqrt(s);
    return d * d === s ? d : d + 1;
  }

  function parseCoord2D(value) {
    if (value && typeof value === 'object' && !Array.isArray(value)) {
      const x = number(value.x), y = number(value.y);
      return Number.isSafeInteger(x) && Number.isSafeInteger(y) ? { x, y } : null;
    }
    if (typeof value !== 'string') return null;
    const m = /^\s*[（(\[【［]?\s*([+-]?\d+)\s*[,，]\s*([+-]?\d+)\s*[)）\]】］]?\s*$/.exec(value);
    if (!m) return null;
    const x = Number(m[1]), y = Number(m[2]);
    return Number.isSafeInteger(x) && Number.isSafeInteger(y) ? { x, y } : null;
  }

  function key2D(x, y) { return `${x},${y}`; }

  function is2DBounds(bounds) {
    return !!(bounds && typeof bounds === 'object' && !Array.isArray(bounds) && (bounds.is2D || (bounds.minX !== undefined && bounds.minY !== undefined)));
  }

  function bounds2D(bounds) {
    if (!is2DBounds(bounds)) return null;
    const x1 = number(bounds.minX), x2 = number(bounds.maxX), y1 = number(bounds.minY), y2 = number(bounds.maxY);
    if (x1 === null || x2 === null || y1 === null || y2 === null) return { minX: -Infinity, maxX: Infinity, minY: -Infinity, maxY: Infinity };
    return { minX: Math.min(x1, x2), maxX: Math.max(x1, x2), minY: Math.min(y1, y2), maxY: Math.max(y1, y2) };
  }

  function dist2D(a, b) {
    const ca = parseCoord2D(a), cb = parseCoord2D(b);
    if (!ca || !cb) return null;
    const dx = Math.abs(ca.x - cb.x), dy = Math.abs(ca.y - cb.y);
    return distS(dx * dx + dy * dy);
  }

  function distanceBetween(a, b) {
    const d2 = dist2D(a, b);
    if (d2 !== null) return d2;
    const p1 = number(a), p2 = number(b);
    return p1 !== null && p2 !== null ? Math.abs(p1 - p2) : null;
  }

  function facing2D(value) {
    if (value === null || value === undefined || value === '') return null;
    const s = String(value).trim().replace(/^(?:面向|方向|朝向)\s*[:：]?\s*/, '').replace(/^[\[【(（]\s*|\s*[\]】)）]$/g, '');
    if (/^(?:东|東|E|\+X|→|正向|正|右|\+1|1)$/i.test(s)) return 'E';
    if (/^(?:西|W|-X|←|负向|負向|负|負|左|-1)$/i.test(s)) return 'W';
    if (/^(?:北|N|\+Y|↑|上)$/i.test(s)) return 'N';
    if (/^(?:南|S|-Y|↓|下)$/i.test(s)) return 'S';
    return null;
  }

  function aoeDirOptions2D(from, to, fallbackFacing) {
    const a = parseCoord2D(from), b = parseCoord2D(to);
    const fb = facing2D(fallbackFacing);
    if (!a || !b) return { isTie: false, options: fb ? [fb] : [], defaultDir: fb || null };
    const dx = b.x - a.x, dy = b.y - a.y;
    if (dx === 0 && dy === 0) return { isTie: false, options: fb ? [fb] : [], defaultDir: fb || null };
    const ax = Math.abs(dx), ay = Math.abs(dy);
    const dirX = dx > 0 ? 'E' : 'W', dirY = dy > 0 ? 'N' : 'S';
    if (ax > ay) return { isTie: false, options: [dirX], defaultDir: dirX };
    if (ay > ax) return { isTie: false, options: [dirY], defaultDir: dirY };
    const defaultDir = (fb === dirX || fb === dirY) ? fb : dirX;
    return { isTie: true, options: [dirX, dirY], defaultDir };
  }

  function mainDir2D(from, to, fallbackFacing, dirOverride = null) {
    const info = aoeDirOptions2D(from, to, fallbackFacing);
    const ov = facing2D(dirOverride);
    if (ov && info.isTie && info.options.includes(ov)) return ov;
    return info.defaultDir;
  }

  // 二维奇数倍离散直线途经格（与世界书 v1.8.2 完全一致，严格对称）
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
        corners.push({
          from: { x, y },
          to: { x: x + sx, y: y + sy },
          sideA: { x: x + sx, y },
          sideB: { x, y: y + sy },
        });
        x += sx; y += sy; ih++; iv++;
        cells.push({ x, y });
      }
    }
    return { cells, intermediate: cells.slice(1, -1), corners, length: ax + ay };
  }

  function trajLen2D(points) {
    const coords = (points || []).map(parseCoord2D).filter(Boolean);
    if (coords.length < 2) return { total: 0, segments: [] };
    const segments = [];
    let total = 0;
    for (let i = 1; i < coords.length; i++) {
      const seg = Math.abs(coords[i].x - coords[i - 1].x) + Math.abs(coords[i].y - coords[i - 1].y);
      segments.push(seg);
      total += seg;
    }
    return { total, segments };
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

  function project2D(center, target, dir) {
    const dx = target.x - center.x, dy = target.y - center.y;
    if (dir === 'E') return { f: dx, s: Math.abs(dy) };
    if (dir === 'W') return { f: -dx, s: Math.abs(dy) };
    if (dir === 'N') return { f: dy, s: Math.abs(dx) };
    if (dir === 'S') return { f: -dy, s: Math.abs(dx) };
    return { f: 0, s: 0 };
  }

  function rangeAllows(actorPos, targetPos, spec) {
    const cOrigin = parseCoord2D(actorPos), cPoint = parseCoord2D(targetPos);
    if (cOrigin && cPoint) {
      if (spec.kind === 'self') return cOrigin.x === cPoint.x && cOrigin.y === cPoint.y;
      if (spec.kind === 'area' && cOrigin.x === cPoint.x && cOrigin.y === cPoint.y) return true;
      const range = number(spec.range);
      if (range === null || range < 0) return null;
      if (dist2D(cOrigin, cPoint) > range) return false;
      const cap = number(spec.trajCap);
      if (cap !== null && cap >= 0 && (spec.trajMode === 'straight' || spec.trajMode === 'free')) {
        if (Math.abs(cOrigin.x - cPoint.x) + Math.abs(cOrigin.y - cPoint.y) > cap) return false;
      }
      return true;
    }
    const origin = number(actorPos), point = number(targetPos);
    if (origin === null || point === null) return null;
    if (spec.kind === 'self') return origin === point;
    if (spec.kind === 'area' && origin === point) return true;
    const range = number(spec.range);
    return range === null || range < 0 ? null : Math.abs(point - origin) <= range;
  }

  function boundsPair(bounds) {
    const lower = number(Array.isArray(bounds) ? bounds[0] : bounds?.min ?? bounds?.start);
    const upper = number(Array.isArray(bounds) ? bounds[1] : bounds?.max ?? bounds?.end);
    return lower !== null && upper !== null ? [Math.min(lower, upper), Math.max(lower, upper)] : [-Infinity, Infinity];
  }

  function facingSign(value) {
    if (value === 1 || value === '+1' || /^(?:面向)?(?:正向|正|右)$/.test(String(value))) return 1;
    if (value === -1 || value === '-1' || /^(?:面向)?(?:负向|負向|负|負|左)$/.test(String(value))) return -1;
    return 0;
  }

  function coverage(spec, center, origin, facing, bounds, dirOverride = null) {
    if (is2DBounds(bounds) || parseCoord2D(center) || parseCoord2D(origin)) {
      const cCenter = parseCoord2D(center), cOrigin = parseCoord2D(origin), radius = number(spec.radius);
      const answer = { is2D: true, points: [], pointSet: new Set(), intervals: [], direction: 0, direction2D: null, needsFacing: false, incomplete: false, notes: [] };
      if (!cCenter) return { ...answer, incomplete: true, notes: ['请选择中心点'] };
      if (spec.kind === 'manual') return { ...answer, incomplete: true, notes: ['目标类型待补充'] };
      const b2 = bounds2D(bounds);
      if (spec.kind !== 'area') {
        if (!b2 || (cCenter.x >= b2.minX && cCenter.x <= b2.maxX && cCenter.y >= b2.minY && cCenter.y <= b2.maxY)) {
          const k = key2D(cCenter.x, cCenter.y);
          answer.points.push(k);
          answer.pointSet.add(k);
        }
        return answer;
      }
      if (radius === null || radius < 0) return { ...answer, incomplete: true, notes: ['范围大小待补充'] };
      if (!['圆', '扇', '锥', '线', '环'].includes(spec.shape)) return { ...answer, incomplete: true, notes: ['范围形状待补充'] };
      let dir = null;
      if (!['圆', '环'].includes(spec.shape)) {
        dir = cOrigin ? mainDir2D(cOrigin, cCenter, facing, dirOverride) : null;
        answer.direction2D = dir;
        if (!dir) return { ...answer, needsFacing: true, incomplete: true, notes: ['展开方向待确认'] };
      }
      const rInt = Math.floor(radius);
      const minX = Math.max(cCenter.x - rInt, b2 && Number.isFinite(b2.minX) ? Math.ceil(b2.minX) : cCenter.x - rInt);
      const maxX = Math.min(cCenter.x + rInt, b2 && Number.isFinite(b2.maxX) ? Math.floor(b2.maxX) : cCenter.x + rInt);
      const minY = Math.max(cCenter.y - rInt, b2 && Number.isFinite(b2.minY) ? Math.ceil(b2.minY) : cCenter.y - rInt);
      const maxY = Math.min(cCenter.y + rInt, b2 && Number.isFinite(b2.maxY) ? Math.floor(b2.maxY) : cCenter.y + rInt);
      for (let x = minX; x <= maxX; x++) {
        for (let y = minY; y <= maxY; y++) {
          const d = distS((x - cCenter.x) * (x - cCenter.x) + (y - cCenter.y) * (y - cCenter.y));
          if (d > radius) continue;
          let hit = false;
          if (spec.shape === '圆') hit = true;
          else if (spec.shape === '环') hit = d >= 1;
          else {
            const { f, s } = project2D(cCenter, { x, y }, dir);
            if (spec.shape === '扇') hit = f >= 0;
            else if (spec.shape === '锥') hit = f >= s;
            else if (spec.shape === '线') hit = f >= 0 && f <= radius && s === 0;
          }
          if (hit) {
            if (answer.points.length >= 10000) { answer.truncated = true; break; }
            const k = key2D(x, y);
            answer.points.push(k);
            answer.pointSet.add(k);
          }
        }
        if (answer.truncated) break;
      }
      return answer;
    }
    const point = number(center), source = number(origin), radius = number(spec.radius);
    const answer = { points: [], intervals: [], direction: 0, needsFacing: false, incomplete: false, notes: [] };
    if (point === null) return { ...answer, incomplete: true, notes: ['请选择中心点'] };
    if (spec.kind === 'manual') return { ...answer, incomplete: true, notes: ['目标类型待补充'] };
    const limits = boundsPair(bounds);
    let intervals = [[point, point]];
    if (spec.kind === 'area') {
      if (radius === null || radius < 0) return { ...answer, incomplete: true, notes: ['范围大小待补充'] };
      if (!['圆', '扇', '锥', '线', '环'].includes(spec.shape)) return { ...answer, incomplete: true, notes: ['范围形状待补充'] };
      if (spec.shape === '圆') intervals = [[point - radius, point + radius]];
      else if (spec.shape === '环') intervals = [[point - radius, point - 1], [point + 1, point + radius]];
      else {
        const direction = source === null ? 0 : point === source ? facingSign(facing) : Math.sign(point - source);
        answer.direction = direction;
        if (!direction) return { ...answer, needsFacing: true, incomplete: true, notes: ['展开方向待确认'] };
        intervals = direction > 0 ? [[point, point + radius]] : [[point - radius, point]];
      }
    }
    answer.intervals = intervals.map(([lower, upper]) => [Math.max(Math.ceil(lower), Math.ceil(limits[0])), Math.min(Math.floor(upper), Math.floor(limits[1]))]).filter(([lower, upper]) => lower <= upper);
    for (const [lower, upper] of answer.intervals) {
      for (let p = lower; p <= upper; p++) {
        if (answer.points.length >= 10000) { answer.truncated = true; break; }
        answer.points.push(p);
      }
      if (answer.truncated) break;
    }
    return answer;
  }

  function unitPosition(unit) { return number(unit?.position ?? unit?.pos ?? unit?.coordinate); }
  function sameUnit(first, second) {
    if (!first || !second) return false;
    if (first === second) return true;
    if (first.id !== undefined && second.id !== undefined) return String(first.id) === String(second.id);
    return !!first.name && !!second.name && first.name === second.name;
  }
  function faction(unit) {
    const value = canonical(unit?.faction ?? unit?.side ?? unit?.team).replace(/[\[\]]/g, '').toLowerCase();
    if (/^(?:蓝方|蓝|藍方|藍|blue)$/.test(value)) return 'blue';
    if (/^(?:红方|红|紅方|紅|red)$/.test(value)) return 'red';
    return value || null;
  }
  function relationTo(unit, actor) {
    if (sameUnit(unit, actor)) return 'ally';
    const own = faction(actor), other = faction(unit);
    if (!own || !other) return 'unknown';
    if (own === other) return 'ally';
    if (['red', 'blue'].includes(own) && ['red', 'blue'].includes(other)) return 'enemy';
    return 'unknown';
  }
  function affectedUnits(units, actor, spec, area) {
    if (spec.filter === 'environment' || area.incomplete || area.needsFacing) return [];
    return units.flatMap(unit => {
      if (area.is2D) {
        const c = parseCoord2D(unit?.position ?? unit?.pos ?? unit?.coordinate);
        if (!c) return [];
        const k = key2D(c.x, c.y);
        if (!(area.pointSet ? area.pointSet.has(k) : area.points.includes(k))) return [];
      } else {
        const point = unitPosition(unit);
        if (point === null || !area.intervals.some(([lower, upper]) => point >= lower && point <= upper)) return [];
      }
      if (spec.kind === 'self' && !sameUnit(unit, actor)) return [];
      const relation = relationTo(unit, actor);
      if (!spec.filter || spec.filter === 'all') return [{ ...unit, relation, eligibility: 'yes' }];
      if (relation === spec.filter) return [{ ...unit, relation, eligibility: 'yes' }];
      if (relation === 'unknown') return [{ ...unit, relation, eligibility: 'unknown' }];
      return [];
    });
  }

  return { normalizeTags, parseCost, isFreeCost, occupiesBoth, parseSkill, parseTrajectoryPart, defaultTrajCap, effectEntries, effectTargetMapping, rangeAllows, coverage, affectedUnits, relationTo, facingSign, isqrt, distS, parseCoord2D, key2D, is2DBounds, bounds2D, dist2D, distanceBetween, facing2D, aoeDirOptions2D, mainDir2D, project2D, traceLineCells2D, trajLen2D, tracePath2D };
})();

/* Movement destinations are separate from the tag-defined choice of affected targets. */
const ActionMovement = (() => {
  const numeric = value => value !== null && value !== undefined && String(value).trim() !== '' && Number.isFinite(Number(value)) ? Number(value) : null;

  function flatten(value, label = '') {
    if (typeof value === 'string') return [{ label, text: value }];
    if (Array.isArray(value)) return value.flatMap(item => flatten(item, label));
    if (value && typeof value === 'object') return Object.entries(value).filter(([key]) => !key.startsWith('_')).flatMap(([key, item]) => flatten(item, label ? label + ' / ' + key : key));
    return [];
  }

  /* Only complete declarations in effect values establish movement. Names, tags,
     descriptions and surrounding prose never supply distance, subject or timing. */
  function parseEffects(skill) {
    if (!skill || typeof skill !== 'object') return [];
    const ruleHelpers = typeof ActionRules !== 'undefined' ? ActionRules : require('./rules.js');
    const targets = Array.isArray(skill.targets) && skill.targets.length ? skill.targets : [{ kind: 'manual' }];
    const groups = ruleHelpers.effectEntries(skill.effects);
    const mapping = ruleHelpers.effectTargetMapping(targets.length, groups.length, skill.effectBindings);
    const ascMultiTargetSingleEffect = !!(skill.ascensionActive && targets.length > 1 && groups.length === 1);
    if (mapping.error && !ascMultiTargetSingleEffect) return [];
    const result = groups.flatMap(({ value, label }, effectIndex) => {
      const entries = flatten(value, label);
      const indexes = ascMultiTargetSingleEffect ? [null] : [mapping.indexes[effectIndex]];
      return indexes.flatMap(targetIndex => entries.flatMap((entry, leafIndex) => {
        const text = entry.text.replace(/[【［]/g, '[').replace(/[】］]/g, ']').replace(/：/g, ':');
        return [...text.matchAll(/\[\s*位移\s*:\s*(\d+)\s*\]/g)].flatMap((match, markerIndex) => {
          const distance = Number(match[1]);
          if (!Number.isSafeInteger(distance)) return [];
          const after = text.slice(match.index + match[0].length);
          const adjTraj = /^\s*\[\s*(?:轨迹|軌跡)\s*:\s*([^\]]+)\]/.exec(after);
          let trajMode = 'straight', trajExplicit = false, trajExplicitCap = null;
          let teleport = false;
          if (adjTraj && ruleHelpers.parseTrajectoryPart) {
            const tp = ruleHelpers.parseTrajectoryPart(adjTraj[1]);
            if (tp && tp.mode !== 'invalid') {
              trajMode = tp.mode;
              trajExplicit = true;
              trajExplicitCap = (tp.mode === 'free' || tp.mode === 'straight') ? tp.cap : null;
              if (tp.mode === 'none') teleport = true;
            }
          } else if (/瞬移|传送|傳送/.test(text)) {
            // 世界书 v1.8.2 明确规定：写明瞬移/传送的位移按 [轨迹: 无] 结算
            trajMode = 'none';
            teleport = true;
          }
          return [{
            id: 'effect:' + effectIndex + ':part:' + leafIndex + ':marker:' + markerIndex,
            effectIndex, effectLabel: label, targetIndex, subject: 'target',
            declared: true, distance, mode: 'maximum', direction: null,
            relativeDirection: null, requiresDirection: false, referenceDirection: null,
            timing: null, timingExplicit: false, teleport,
            trajMode, trajExplicit, trajExplicitCap,
            needsBinding: targetIndex === null, needsTiming: targets.length > 1 || targets[0].kind === 'manual', needsConfirmation: false,
            source: (entry.label ? entry.label + ': ' : '') + entry.text
          }];
        });
      }));
    });
    const counts = new Map(), offsets = new Map();
    const keyOf = part => part.effectIndex;
    for (const part of result) { const key = keyOf(part); counts.set(key, (counts.get(key) || 0) + 1); }
    return result.map(part => {
      const key = keyOf(part), segmentIndex = offsets.get(key) || 0;
      offsets.set(key, segmentIndex + 1);
      return { ...part, segmentIndex, segmentCount: counts.get(key) };
    });
  }

  // Compatibility entry point; it must not restore the former prose fallbacks.
  function parse(skill) {
    const parts = parseEffects(skill);
    return parts.length === 1 ? parts[0] : null;
  }

  function destinations(spec, origin, bounds) {
    if (spec?.relativeDirection != null || spec?.requiresDirection) return [];
    const distance = numeric(spec?.distance);
    if (distance === null || !Number.isSafeInteger(distance) || distance < 0) return [];
    const ruleHelpers = typeof ActionRules !== 'undefined' ? ActionRules : require('./rules.js');
    const cOrigin = ruleHelpers.parseCoord2D ? ruleHelpers.parseCoord2D(origin) : null;
    if (cOrigin) {
      const b2 = ruleHelpers.bounds2D ? ruleHelpers.bounds2D(bounds) : null;
      let minX = b2 && Number.isFinite(b2.minX) ? Math.ceil(b2.minX) : cOrigin.x - distance;
      let maxX = b2 && Number.isFinite(b2.maxX) ? Math.floor(b2.maxX) : cOrigin.x + distance;
      let minY = b2 && Number.isFinite(b2.minY) ? Math.ceil(b2.minY) : cOrigin.y - distance;
      let maxY = b2 && Number.isFinite(b2.maxY) ? Math.floor(b2.maxY) : cOrigin.y + distance;
      if (minX > maxX || minY > maxY) return [];
      const dir2D = typeof spec.direction === 'string' ? ruleHelpers.facing2D(spec.direction) : null;
      const sx = Math.max(minX, cOrigin.x - distance), ex = Math.min(maxX, cOrigin.x + distance);
      const sy = Math.max(minY, cOrigin.y - distance), ey = Math.min(maxY, cOrigin.y + distance);
      const trajCap = numeric(spec?.trajExplicitCap);
      const enforceTrajCap = trajCap !== null && trajCap >= 0 && (spec.trajMode === 'straight' || spec.trajMode === 'free');
      const result = [];
      for (let x = sx; x <= ex; x++) {
        for (let y = sy; y <= ey && result.length < 10000; y++) {
          if (dir2D && ruleHelpers.project2D(cOrigin, { x, y }, dir2D).f < 0) continue;
          if (enforceTrajCap && Math.abs(x - cOrigin.x) + Math.abs(y - cOrigin.y) > trajCap) continue;
          const d = (ruleHelpers.distS || ruleHelpers.isqrt)((x - cOrigin.x) * (x - cOrigin.x) + (y - cOrigin.y) * (y - cOrigin.y));
          if (spec.mode === 'maximum') {
            if (d <= distance) result.push(ruleHelpers.key2D(x, y));
          } else {
            const clampedX = (x === minX && cOrigin.x - distance < minX) || (x === maxX && cOrigin.x + distance > maxX);
            const clampedY = (y === minY && cOrigin.y - distance < minY) || (y === maxY && cOrigin.y + distance > maxY);
            if (d === distance || (d < distance && (clampedX || clampedY))) result.push(ruleHelpers.key2D(x, y));
          }
        }
      }
      return result;
    }
    const source = numeric(origin);
    if (source === null || !Number.isSafeInteger(source)) return [];
    let lower = numeric(Array.isArray(bounds) ? bounds[0] : bounds?.min ?? bounds?.start);
    let upper = numeric(Array.isArray(bounds) ? bounds[1] : bounds?.max ?? bounds?.end);
    if (lower === null || upper === null) { lower = source - distance; upper = source + distance; }
    if (lower > upper) [lower, upper] = [upper, lower];
    lower = Math.ceil(lower); upper = Math.floor(upper);
    if (lower > upper || !Number.isSafeInteger(lower) || !Number.isSafeInteger(upper)) return [];
    const direction = spec.direction === 1 || spec.direction === -1 ? spec.direction : null;
    const clamp = value => Math.max(lower, Math.min(upper, value));
    if (spec.mode !== 'maximum') return [...new Set((direction ? [direction] : [-1, 1]).map(sign => clamp(source + sign * distance)))].sort((a, b) => a - b);
    const start = Math.max(lower, direction === 1 ? source : source - distance);
    const end = Math.min(upper, direction === -1 ? source : source + distance);
    const result = [];
    for (let point = start; point <= end && result.length < 10000; point++) result.push(point);
    return result;
  }

  return { parse, parseEffects, destinations };
})();

const ActionData = (() => {
  'use strict';
  const object = value => value && typeof value === 'object' && !Array.isArray(value) ? value : {};
  const text = value => typeof value === 'string' || typeof value === 'number' ? String(value).trim() : '';
  const number = value => value != null && String(value).trim() !== '' && Number.isFinite(Number(value)) ? Number(value) : null;
  const clean = value => {
    const result = text(value);
    return /^[\[【][^\[\]【】]+[\]】]$/.test(result) ? result.slice(1, -1).trim() : result;
  };
  const canonicalName = value => clean(text(value).replace(/^【\s*(?:蓝方|藍方|红方|紅方)\s*】\s*/, ''))
    .replace(/[（(]\s*MC\s*[=＝]\s*\d+(?:\.\d+)?\s*[)）]/ig, '')
    .replace(/[（(]\s*\d+\s*\/\s*\d+\s*[)）]/g, '').trim();
  const isHidden = value => value && (value._隐藏 === true || value._隐藏 === 'true');
  function ascensionTier(value) {
    const source = text(value).replace(/[０-９]/g, char => String.fromCharCode(char.charCodeAt(0) - 65248));
    const token = source.match(/第?\s*([0-9一二三四五六七八九十]+)\s*(?:层级|層級|层|層|阶|階)/)?.[1] || (/^\d+$/.test(source) ? source : '');
    if (!token) return null;
    const digits = '零一二三四五六七八九';
    const valueOf = part => part ? digits.indexOf(part) : 0;
    const result = /^\d+$/.test(token) ? Number(token) : token.includes('十')
      ? ((valueOf(token.split('十')[0]) || 1) * 10 + valueOf(token.split('十')[1])) : valueOf(token);
    return Number.isSafeInteger(result) && result > 0 ? result : null;
  }
  function ascensionItems(collection, prefix, label, meta = {}) {
    const nameKeys = ['名称', '名字', '能力名称', '要素名称', '权能名称', '法则名称', '神位名称', '神国名称', 'name'];
    const absentText = value => !text(value) || /^(?:无|暂无|没有|未获得|未拥有|尚未获得|尚未拥有)(?:要素|权能|法则|神位|神国|登神能力)?$|^(?:null|undefined|none|n\/?a|[-—–]+|\{\}|\[\])$/i.test(text(value));
    const itemName = value => nameKeys.map(key => text(object(value)[key])).find(Boolean) || '';
    const details = (value, omitNameFields = false) => {
      if (isHidden(value)) return '';
      if (Array.isArray(value)) return value.map(detail => details(detail)).filter(Boolean).join('；');
      if (value && typeof value === 'object') return Object.entries(value)
        .filter(([key]) => !key.startsWith('_') && !(omitNameFields && nameKeys.includes(key)))
        .map(([key, detail]) => { const content = details(detail); return content ? `${key}: ${content}` : ''; }).filter(Boolean).join('\n');
      return typeof value === 'boolean' ? String(value) : text(value);
    };
    const result = [];
    const add = (key, value, fallbackName, useOuterName = false, rawSource = value) => {
      if (value == null || isHidden(value) || isHidden(rawSource)) return;
      const name = useOuterName ? text(fallbackName) : itemName(value) || text(fallbackName);
      if (absentText(name) || typeof value === 'string' && absentText(value)) return;
      result.push({
        id: `${prefix}:${key}`,
        name,
        description: details(value, !useOuterName),
        raw: rawSource === undefined ? null : JSON.parse(JSON.stringify(rawSource)),
        useOuterName: !!useOuterName,
        ...meta
      });
    };
    if (Array.isArray(collection)) {
      collection.forEach((value, index) => {
        if (typeof value === 'string') add(index, {}, text(value), false, value);
        else if (value && typeof value === 'object' && !Array.isArray(value)) {
          const entries = Object.entries(value).filter(([key]) => !key.startsWith('_'));
          if (!entries.length) return;
          if (!itemName(value) && entries.length === 1 && entries[0][1] && (typeof entries[0][1] === 'object' || typeof entries[0][1] === 'string')) {
            if (!isHidden(value)) add(index, entries[0][1], entries[0][0], true, entries[0][1]);
          } else if (itemName(value)) add(index, value, itemName(value), false, value);
        }
      });
    } else if (typeof collection === 'string') {
      if (!absentText(collection)) add(text(collection), {}, text(collection), false, collection);
    } else if (collection && typeof collection === 'object' && !isHidden(collection)) {
      if (itemName(collection)) add(itemName(collection), collection, label, false, collection);
      else for (const [name, value] of Object.entries(collection)) {
        if (!name.startsWith('_') && value != null && typeof value !== 'boolean') add(name, value, name, true, value);
      }
    }
    return result;
  }
  function normalizeState(raw) {
    const root = object(raw), data = object(root.stat_data || root);
    const items = (collection, prefix) => Object.entries(object(collection)).filter(([, item]) =>
      item && typeof item === 'object' && !Array.isArray(item) && item._隐藏 !== true && item._隐藏 !== 'true' &&
      (number(item.数量) === null || number(item.数量) > 0)
    ).map(([name, item]) => ({
      id: `${prefix}:${name}`, name, type: text(item.类型), cost: text(item.消耗),
      // Preserve source order and duplicate target/range entries. Rules.normalizeTags
      // handles separators with nested brackets, so strings must reach it intact.
      tags: (Array.isArray(item.标签) ? item.标签 : typeof item.标签 === 'string' ? [item.标签] : []).map(text).filter(Boolean),
      // Equipment effects may contain structured active skills; preserve them without
      // mutating MVU or flattening away their own cost, range and target fields.
      effects: item.效果 && typeof item.效果 === 'object' ? JSON.parse(JSON.stringify(item.效果)) : text(item.效果),
      description: text(item.描述), quality: text(item.品质), position: text(item.位置),
      quantity: number(item.数量), raw: JSON.parse(JSON.stringify(item))
    }));
    const normalizeActor = (source, key, name, isPlayer) => {
      const actor = object(source), resources = {};
      for (const [resourceKey, field] of [['HP', '生命值'], ['MP', '法力值'], ['SP', '体力值']]) {
        const resource = object(actor[field]), ceiling = object(resource.上限);
        const base = number(ceiling._基础), extra = number(ceiling.额外);
        resources[resourceKey] = {current: number(resource.当前), max: typeof resource.上限 === 'number' ? resource.上限 : base === null && extra === null ? null : Math.max(0, (base || 0) + (extra || 0))};
      }
      const attributes = Object.fromEntries(['力量', '敏捷', '体质', '智力', '精神'].map(attribute => [attribute, number(object(actor.属性)[attribute])]));
      const ownerPrefix = isPlayer ? '' : `${key}:`;
      const tier = ascensionTier(actor.生命层级), ascension = object(actor.登神长阶);
      return {
        key, name, isPlayer,
        skills: items(actor.技能, `${ownerPrefix}skill`).filter(item => /主动|主動/.test(item.type) || !/被动|被動/.test(item.type)),
        equipment: items(actor.装备, `${ownerPrefix}equipment`), inventory: items(actor.背包, `${ownerPrefix}inventory`), resources, attributes,
        available: !!(source && typeof source === 'object' && !Array.isArray(source)),
        hidden: !isPlayer && (actor._隐藏 === true || actor._隐藏 === 'true'),
        inScene: isPlayer ? true : actor.在场 === false || actor.在场 === 'false' ? false : actor.在场 === true || actor.在场 === 'true' ? true : null,
        level: number(actor.等级), tier: text(actor.生命层级),
        ascension: {tier,
          authority: tier >= 5 ? ascensionItems(ascension.权能, `${ownerPrefix}authority`, '权能') : [],
          law: tier >= 6 ? ascensionItems(ascension.法则, `${ownerPrefix}law`, '法则') : [],
          entries: [
            ...ascensionItems(ascension.要素, `${ownerPrefix}element`, '要素', {ascensionKind: 'element', ascensionLabel: '要素', quality: '史诗'}),
            ...ascensionItems(ascension.权能, `${ownerPrefix}authority`, '权能', {ascensionKind: 'authority', ascensionLabel: '权能', quality: '传说'}),
            ...ascensionItems(ascension.法则, `${ownerPrefix}law`, '法则', {ascensionKind: 'law', ascensionLabel: '法则', quality: '神话'}),
            ...ascensionItems(ascension.神位, `${ownerPrefix}godhood`, '神位', {ascensionKind: 'godhood', ascensionLabel: '神位', quality: '神话'}),
            ...ascensionItems(ascension.神国, `${ownerPrefix}kingdom`, '神国', {ascensionKind: 'kingdom', ascensionLabel: '神国', quality: '神话'})
          ]}
      };
    };
    const protagonist = object(data.主角);
    const player = normalizeActor(data.主角, 'player', text(protagonist.姓名 || protagonist.名称), true);
    const relations = Object.entries(object(data.关系列表)).filter(([, value]) => value && typeof value === 'object' && !Array.isArray(value))
      .map(([name, value]) => normalizeActor(value, `relation:${name}`, name, false));
    return {
      actorName: player.name, skills: player.skills, equipment: player.equipment, inventory: player.inventory,
      resources: player.resources, attributes: player.attributes,
      available: player.available, level: player.level, tier: player.tier, ascension: player.ascension,
      actors: [player, ...relations]
    };
  }
// bindings: {actorKey: {unitId, name}}, chosen in “校正站位” when the names in MVU and
  // the battle text differ. Explicit bindings are claimed first; everyone else is matched
  // by canonical name exactly as before.
  function eligibleActors(state, battleUnits, bindings) {
    const source = object(state), actors = Array.isArray(source.actors) ? source.actors : [];
    const storedPlayer = actors.find(actor => actor?.isPlayer || actor?.key === 'player');
    const player = storedPlayer || {key: 'player', name: text(source.actorName), isPlayer: true,
      skills: source.skills || [], equipment: source.equipment || [], inventory: source.inventory || [], resources: source.resources || {}, attributes: source.attributes || {},
      ascension: source.ascension || {tier: null, authority: [], law: [], entries: []},
      available: source.available === true, hidden: false, inScene: true};
    const units = Array.isArray(battleUnits) ? battleUnits : [];
    const uniqueUnit = name => {
      const identity = canonicalName(name);
      if (!identity) return null;
      const matches = units.filter(unit => canonicalName(unit.fullName || unit.name) === identity);
      if (matches.length) return matches.length === 1 ? matches[0] : null;
      // 艾琳 in MVU, 艾琳(重伤) on the axis: compare without trailing bracket notes, only when that is unambiguous.
      const loose = units.filter(unit => AxisNames.base(canonicalName(unit.fullName || unit.name)) === AxisNames.base(identity));
      return loose.length === 1 ? loose[0] : null;
    };
    const knownFaction = unit => {
      const value = text(unit?.faction).replace(/^[\[【]|[\]】]$/g, '').toLowerCase();
      return /^(?:blue|蓝方|藍方|蓝|藍)$/.test(value) ? 'blue' : /^(?:red|红方|紅方|红|紅)$/.test(value) ? 'red' : null;
    };
    const others = actors.filter(actor => actor && actor !== storedPlayer && !actor.isPlayer && actor.key !== 'player' && !actor.hidden && actor.inScene !== false);
    const chosen = object(bindings), explicit = new Map(), claimed = new Set();
    for (const key of ['player', ...others.map(actor => actor.key)]) {
      const binding = object(chosen[key]);
      const unit = units.find(entry => binding.unitId && entry.id === binding.unitId) || (binding.name ? uniqueUnit(binding.name) : null);
      if (unit && !claimed.has(unit.id)) { claimed.add(unit.id); explicit.set(key, unit); }
    }
    const name = text(player.name || source.actorName);
    let playerUnit = explicit.get('player') || null;
    if (!playerUnit) { const auto = uniqueUnit(name); if (auto && !claimed.has(auto.id)) playerUnit = auto; }
    if (playerUnit) claimed.add(playerUnit.id);
    const ownFaction = knownFaction(playerUnit) || 'blue';
    const eligible = [{...player, key: 'player', name: name || '<user>', isPlayer: true, unitId: playerUnit?.id ?? null, bound: explicit.has('player')}];
    for (const actor of others) {
      const fixed = explicit.get(actor.key);
      if (fixed) { eligible.push({...actor, unitId: fixed.id, bound: true}); continue; }
      const unit = uniqueUnit(actor.name);
      if (!unit || claimed.has(unit.id)) continue;
      const faction = knownFaction(unit);
      if (faction && faction !== ownFaction) continue;
      claimed.add(unit.id);
      eligible.push({...actor, unitId: unit.id});
    }
    return eligible;
  }
  // Everyone who may be bound to a unit: the player and every visible, present relation.
  function bindableActors(state) {
    const source = object(state), actors = Array.isArray(source.actors) ? source.actors : [];
    const storedPlayer = actors.find(actor => actor?.isPlayer || actor?.key === 'player');
    const name = text(storedPlayer?.name || source.actorName);
    return [{key: 'player', name: name || '<user>', isPlayer: true},
      ...actors.filter(actor => actor && actor !== storedPlayer && !actor.isPlayer && actor.key !== 'player' && !actor.hidden && actor.inScene !== false)
        .map(actor => ({key: actor.key, name: actor.name, isPlayer: false}))];
  }
  async function readState(hostWindow, localWindow) {
    const scopes = [...new Set([localWindow, hostWindow, localWindow?.TavernHelper, hostWindow?.TavernHelper].filter(Boolean))];
    const method = name => {
      for (const scope of scopes) if (typeof scope[name] === 'function') return scope[name].bind(scope);
      return null;
    };
    const readers = [];
    for (const scope of scopes) if (scope.Mvu && typeof scope.Mvu.getMvuData === 'function' && !readers.some(reader => reader.owner === scope.Mvu)) {
      readers.push({name: 'Mvu.getMvuData', owner: scope.Mvu, read: scope.Mvu.getMvuData.bind(scope.Mvu)});
    }
    const variables = method('getVariables');
    if (variables) readers.push({name: 'getVariables', read: variables});
    let fallbackName = '';
    for (const scope of scopes) {
      try {
        const context = scope.SillyTavern?.getContext?.();
        if (context?.name1) { fallbackName = text(context.name1); break; }
      } catch (_) { /* A detached or cross-origin frame does not supply an actor name. */ }
    }
    const fillPlayerName = state => {
      const actorName = state.actorName || fallbackName;
      return {...state, actorName, actors: state.actors.map(actor => actor.isPlayer ? {...actor, name: actor.name || actorName} : actor)};
    };
    const tryRead = async (messageId, warning = '') => {
      for (const reader of readers) {
        try {
          const raw = await reader.read({type: 'message', message_id: messageId});
          const state = normalizeState(raw);
          if (state.available || state.actors.some(actor => actor.available)) return {...fillPlayerName(state), source: reader.name, messageId, warning};
        } catch (_) { /* The latest user message may not have MVU data yet. */ }
      }
      return null;
    };
    let result = await tryRead(-1);
    if (result) return result;
    const messages = method('getChatMessages');
    if (messages) {
      try {
        const history = await messages('0-{{lastMessageId}}', {role: 'assistant', include_swipes: false});
        for (const item of [...(history || [])].filter(item => item.role === 'assistant').reverse().slice(0, 20)) {
          result = await tryRead(item.message_id, '最新消息尚无角色变量，当前显示最近一次可读取的角色数据。');
          if (result) return result;
        }
      } catch (_) { /* The caller can retry after MVU or the chat finishes loading. */ }
    }
    return {...fillPlayerName(normalizeState({})), source: '', messageId: null,
      warning: readers.length ? '尚未读取到主角的角色变量，请等待 MVU 更新后刷新。' : '角色变量接口尚未就绪，请等待酒馆助手与 MVU 加载后刷新。'};
  }
  function parseCoordToken(raw) {
    const s = text(raw);
    if (!s) return null;
    const m2 = /^\s*[（(\[【［]\s*([+-]?\d+)\s*[,，]\s*([+-]?\d+)\s*[)）\]】］]\s*$/.exec(s) || /^\s*([+-]?\d+)\s*[,，]\s*([+-]?\d+)\s*$/.exec(s);
    if (m2) {
      const x = Number(m2[1]), y = Number(m2[2]);
      return Number.isSafeInteger(x) && Number.isSafeInteger(y) ? { is2D: true, value: `${x},${y}`, x, y } : null;
    }
    const m1 = /^\s*[\[【［]?\s*([+-]?\d+)\s*[\]】］]?\s*$/.exec(s);
    if (m1) {
      const p = Number(m1[1]);
      return Number.isSafeInteger(p) ? { is2D: false, value: p } : null;
    }
    return null;
  }
  function parseFacing2DToken(raw) {
    const s = text(raw).replace(/^面向\s*[:：]?\s*/, '').replace(/^[\[【［(（]\s*|\s*[\]】］)）]$/g, '');
    if (/^(?:东|東|E|\+X|→|正向|正)$/i.test(s)) return 'E';
    if (/^(?:西|W|-X|←|负向|負向|负|負)$/i.test(s)) return 'W';
    if (/^(?:北|N|\+Y|↑)$/i.test(s)) return 'N';
    if (/^(?:南|S|-Y|↓)$/i.test(s)) return 'S';
    return null;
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

  function parseLocalSpatial(source) {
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
    for (const line of String(source || '').split(/\r?\n/)) {
      const envMatch = line.match(/(?:^|[|｜])\s*[环環]境\s*[:：]\s*([^|｜\r\n]*)/);
      if (!envMatch) continue;
      const envText = envMatch[1];
      for (const gm of envText.matchAll(groupRe)) {
        const name = clean(gm[1]).replace(/^[\[【]+|[\]】]+$/g, '').trim();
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

  function parseLocalTerrains(source) {
    return parseLocalSpatial(source).terrains;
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
  function parseAxisUnits(row) {
    const field = text(row).match(/位置[轴軸]\s*[:：]\s*([^|\n]*)/);
    if (!field) return [];
    const source = AxisNames.expand(field[1]), units = [];
    const pattern = /[（(]\s*位置\s*[:：]?\s*(?:[（(\[【［]\s*([+-]?\d+)\s*[,，]\s*([+-]?\d+)\s*[)）\]】］]|[\[【［]?\s*([+-]?\d+)\s*[\]】］]?)\s*(?=[,，;；)）])/g;
    let end = 0;
    for (const match of source.matchAll(pattern)) {
      if (match.index < end) continue;
      let depth = 1, close = match.index + match[0].length;
      for (; close < source.length; close++) {
        if (/[（(]/.test(source[close])) depth++;
        else if (/[)）]/.test(source[close]) && --depth === 0) break;
      }
      if (depth !== 0) continue;
      const markedName = clean(source.slice(end, match.index).replace(/^\s*(?:[—–]+|->|→|[,，;；])?\s*/, ''));
      const details = source.slice(match.index + match[0].length, close);
      end = close + 1;
      const factionMatch = markedName.match(/^【\s*(蓝方|藍方|红方|紅方)\s*】\s*/);
      const faction = factionMatch ? (/^[蓝藍]/.test(factionMatch[1]) ? 'blue' : 'red') : null;
      const fullName = clean(factionMatch ? markedName.slice(factionMatch[0].length) : markedName);
      const is2D = match[1] !== undefined && match[2] !== undefined;
      if (!fullName) continue;
      if (is2D && (!Number.isSafeInteger(Number(match[1])) || !Number.isSafeInteger(Number(match[2])))) continue;
      if (!is2D && !Number.isSafeInteger(Number(match[3]))) continue;
      const parts = [];
      let start = 0, nesting = 0;
      for (let i = 0; i <= details.length; i++) {
        const ch = details[i];
        if (ch && /[（(\[【]/.test(ch)) nesting++;
        else if (ch && /[)）\]】]/.test(ch)) nesting = Math.max(0, nesting - 1);
        if (i === details.length || (nesting === 0 && /[,，;；]/.test(ch))) {
          const part = details.slice(start, i).trim();
          if (part) parts.push(part);
          start = i + 1;
        }
      }
      let direction = null;
      const notes = [];
      for (const part of parts) {
        if (is2D) {
          const f2 = /^面向\s*[:：]?\s*[\[【［(（]?\s*(东|東|西|南|北|\+X|-X|\+Y|-Y|E|W|N|S|→|←|↑|↓|正向|负向|負向)\s*[\]】］)）]?\s*$/i.exec(part);
          if (f2) { direction = parseFacing2DToken(f2[1]); continue; }
        }
        const facing = /^面向\s*[:：]?\s*[\[【]?\s*(正向|负向|負向|正|负|負|→|←|\+|-)\s*[\]】]?\s*$/.exec(part);
        if (facing) direction = is2D ? (/^(负|負|←|-)/.test(facing[1]) ? 'W' : 'E') : (/^(负|負|←|-)/.test(facing[1]) ? -1 : 1);
        else notes.push(part);
      }
      const name = canonicalName(fullName);
      const repeated = units.filter(unit => unit.name === name && unit.faction === faction).length;
      if (is2D) {
        const x = Number(match[1]), y = Number(match[2]);
        units.push({id: `${faction || 'unit'}:${name}:${repeated}`, name: name || fullName, fullName, faction,
          position: `${x},${y}`, is2D: true, direction, notes});
      } else {
        units.push({id: `${faction || 'unit'}:${name}:${repeated}`, name: name || fullName, fullName, faction,
          position: Number(match[3]), direction, notes});
      }
    }
    return units;
  }
  function parseBounds(source) {
    const str = String(source);
    const fields = [...str.matchAll(/坐[标標][范範][围圍]\s*[:：]\s*([^|\r\n]*)/g)];
    for (let i = fields.length - 1; i >= 0; i--) {
      const seg = fields[i][1];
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
        if (Number.isSafeInteger(min) && Number.isSafeInteger(max) && min <= max) return [min, max];
      }
    }
    return null;
  }
  const traditional = '戰鬥資總結況覽動順與離範圍參術擊傷準計單狀態維護經驗';
  const simplified = '战斗资总结况览动顺与离范围参术击伤准计单状态维护经验';
  const normalizeTitle = value => value.replace(/[戰鬥資總結況覽動順與離範圍參術擊傷準計單狀態維護經驗]/g, char => simplified[traditional.indexOf(char)]).replace(/^战斗总览/, '战况总览');
  function sectionsOf(message) {
    const result = [];
    let blockIndex = 0;
    for (const block of String(message.text || '').matchAll(/<action_info\b[^>]*>([\s\S]*?)(?:<\/action_info\s*>|(?=<action_info\b)|$)/gi)) {
      const headings = [...block[1].matchAll(/^[\t ]*\{([^{}\r\n]{1,100})\}[\t ]*\r?$/gm)];
      for (let i = 0; i < headings.length; i++) {
        const title = normalizeTitle(headings[i][1].trim());
        if (!/^(?:战前资源推演|资源总结|回合结算|战况总览|行动顺序|站位与距离|范围参考|战术动作(?:\s*[-—–－]\s*[^()（）]+)?|攻击行动|伤害基准计算|结算清单|状态维护|回合结束|战意判定|战斗结算|经验结算)(?:\s*[（(](?:存在时显示|可选|条件触发|战斗结束时)[)）])?$/.test(title)) continue;
        const body = block[1].slice(headings[i].index + headings[i][0].length, headings[i + 1]?.index);
        result.push({title, body, messageId: message.id, blockIndex, rows: body.split(/\r?\n/).map(row => row.trim()).filter(row => /^\|.*\|$/.test(row))});
      }
      blockIndex++;
    }
    return result;
  }
// 参战单位资源（HP/MP/SP）与五维属性（力/敏/体/智/精）解析器（data-vitals.js）
  // 在 parseBattle 扫描 <action_info> 时同步提取各阶段快照与回合内增量变更，只读不改写任何聊天或变量。
  const ATTR_SPECS = [
    ['力量', /(?:^|[\s|｜,，;；/／\[【(（])(?:力量|力)\s*[:：=]?\s*[\[【]?\s*(\d+(?:\.\d+)?)\s*[\]】]?/],
    ['敏捷', /(?:^|[\s|｜,，;；/／\[【(（])(?:敏捷|敏)\s*[:：=]?\s*[\[【]?\s*(\d+(?:\.\d+)?)\s*[\]】]?/],
    ['体质', /(?:^|[\s|｜,，;；/／\[【(（])(?:体质|體質|体|體)\s*[:：=]?\s*[\[【]?\s*(\d+(?:\.\d+)?)\s*[\]】]?/],
    ['智力', /(?:^|[\s|｜,，;；/／\[【(（])(?:智力|智)\s*[:：=]?\s*[\[【]?\s*(\d+(?:\.\d+)?)\s*[\]】]?/],
    ['精神', /(?:^|[\s|｜,，;；/／\[【(（])(?:精神|精)\s*[:：=]?\s*[\[【]?\s*(\d+(?:\.\d+)?)\s*[\]】]?/],
  ];
  const NON_UNIT_HEADERS = /^(?:当前回合|回合|类型|類型|环境|環境|坐标范围|坐標範圍|位置轴|位置軸|常驻|常駐|状态|狀態|序列|持续性区域|持續性區域|结果|結果|战果|戰果|演算|消耗|变更|變更|效果|其它效果|其他效果|状态施加|狀態施加|状态效果|狀態效果|最终伤害|最終傷害|条件触发|條件觸發|触发|觸發|判定|守方|攻方|单位|單位|行动者|行動者|范围中心|範圍中心|范围目标判定|範圍目標判定|受影响目标|受影響目標|受影响单位(?:\/集群)?|范围攻击覆盖区域|范围动作覆盖区域|范围消耗计算|ΔP计算|范围攻击中心|范围动作中心|范围攻击覆盖区间|范围动作覆盖区间|实际有效距离|最高优先级有效距离|初始伤害|掷骰|命中加值|闪避减值|检定结果|意图|意图判定|伤害修正|固伤修正|DR修正|集群减员|是否存活|对抗|检定|位移前|距离变化|奖励|EXP合计|经验明细)(?:\s*[（(].*[)）])?$/i;

  function splitTopColon(cell) {
    let depth = 0;
    for (let i = 0; i < cell.length; i++) {
      const ch = cell[i];
      if (/[（(\[【]/.test(ch)) depth++;
      else if (/[)）\]】]/.test(ch)) depth = Math.max(0, depth - 1);
      else if (depth === 0 && (ch === ':' || ch === '：')) {
        return [cell.slice(0, i).trim(), cell.slice(i + 1).trim()];
      }
    }
    return null;
  }

  function createBattleVitalsTracker() {
    const map = new Map();
    let lastDeductionKey = '';

    const resolveKey = rawName => {
      const cleaned = clean(rawName);
      if (!cleaned || NON_UNIT_HEADERS.test(cleaned)) return '';
      const key = canonicalName(cleaned);
      if (!key || NON_UNIT_HEADERS.test(key)) return '';
      if (map.has(key)) return key;
      const base = AxisNames.base(key);
      for (const existing of map.keys()) {
        if (AxisNames.base(existing) === base) return existing;
      }
      return key;
    };

    const ensure = (rawName, messageId) => {
      const key = resolveKey(rawName);
      if (!key) return null;
      if (!map.has(key)) {
        map.set(key, {
          key,
          resources: { HP: null, MP: null, SP: null },
          attributes: null,
          clusterCount: null,
          mc: null,
          defeated: false,
          messageId: messageId ?? null,
        });
      }
      const entry = map.get(key);
      if (messageId != null) entry.messageId = messageId;
      const clusterMatch = String(rawName).match(/[（(]\s*(\d+)\s*\/\s*(\d+)\s*[)）]/);
      if (clusterMatch) entry.clusterCount = { current: Number(clusterMatch[1]), max: Number(clusterMatch[2]) };
      const mcMatch = String(rawName).match(/[（(]\s*MC\s*[=＝:：]\s*(\d+(?:\.\d+)?)\s*[)）]/i);
      if (mcMatch) entry.mc = Number(mcMatch[1]);
      return entry;
    };

    const setResource = (entry, rKey, cur, max) => {
      if (!entry || !Number.isFinite(cur)) return;
      const prev = entry.resources[rKey];
      const resolvedMax = Number.isFinite(max) ? max : (prev?.max ?? null);
      const clampedCur = Math.max(0, cur);
      entry.resources[rKey] = { current: clampedCur, max: resolvedMax };
      if (rKey === 'HP') entry.defeated = clampedCur <= 0 && (resolvedMax === null || resolvedMax > 0);
    };

    const applyRemainingClause = (entry, clause, fallbackType = '') => {
      if (!entry || !clause) return;
      let matched = false;
      const re = /\b(HP|MP|SP)\s*[:：=]?\s*[\[【]?\s*(-?\d+(?:\.\d+)?)(?:\s*\/\s*[\[【]?\s*(-?\d+(?:\.\d+)?)\s*[\]】]?)?/gi;
      for (const m of clause.matchAll(re)) {
        setResource(entry, m[1].toUpperCase(), Number(m[2]), m[3] != null ? Number(m[3]) : null);
        matched = true;
      }
      if (!matched && fallbackType) {
        const single = clause.match(/^\s*[\[【]?\s*(-?\d+(?:\.\d+)?)\s*[\]】]?\s*$/);
        if (single) setResource(entry, fallbackType.toUpperCase(), Number(single[1]), null);
      }
    };

    const ingestSection = (section, sectionActor) => {
      const { title, rows, messageId } = section;
      let currentDefender = '';
      if (!/^战前资源推演/.test(title)) lastDeductionKey = '';

      for (const row of rows) {
        const inner = row.replace(/^\|\s*|\s*\|$/g, '');
        const cells = inner.split('|').map(c => c.trim()).filter(Boolean);
        if (!cells.length) continue;

        // 追踪攻击/结算面板中的当前守方单位
        for (const cell of cells) {
          const defMatch = cell.match(/^守方\s*[:：]\s*(.+)$/);
          if (defMatch) currentDefender = clean(defMatch[1]);
        }

        // 战前资源推演中的演算总值行：| 演算: HP = ... = 30570 |
        if (/^战前资源推演/.test(title) && lastDeductionKey && /^演算\s*[:：]/.test(cells[0])) {
          const calcMatch = cells[0].match(/^演算\s*[:：]\s*(HP|MP|SP)\s*=\s*.*=\s*[\[【]?\s*(\d+(?:\.\d+)?)\s*[\]】]?\s*$/i);
          if (calcMatch && map.has(lastDeductionKey)) {
            const total = Number(calcMatch[2]);
            setResource(map.get(lastDeductionKey), calcMatch[1].toUpperCase(), total, total);
          }
          continue;
        }

        // 1. 阶段快照行（战况总览 / 资源总结 / 回合结束 / 战前资源推演首行）
        const headSplit = splitTopColon(cells[0]);
        if (headSplit && !NON_UNIT_HEADERS.test(clean(headSplit[0]))) {
          const [rawUnitLabel, firstRest] = headSplit;
          const tailText = [firstRest, ...cells.slice(1)].join(' | ');

          // 检查是否为回合结算中的状态伤害/恢复行：| 单位: 受 X 影响 -> HP -100 (剩余: HP 900) | 或 伤势过重 -> 死亡
          if (/->|→|=>|⇒/.test(firstRest) && !/\b(?:HP|MP|SP)\s*[:：=]?\s*[\[【]?\s*\d+(?:\.\d+)?\s*\//i.test(firstRest)) {
            const entry = ensure(rawUnitLabel, messageId);
            if (entry) {
              const rem = tailText.match(/[（(]\s*(?:剩余|剩餘)\s*[:：]\s*([^)）]+)[)）]/);
              const resHint = tailText.match(/\b(HP|MP|SP)\b/i)?.[1] || '';
              if (rem) applyRemainingClause(entry, rem[1], resHint);
              if (/(?:死亡|无法战斗|無法戰鬥|毁坏|毀壞)/.test(tailText) && !/(?:未死|存活)/.test(tailText)) {
                entry.defeated = true;
                if (entry.resources.HP) entry.resources.HP.current = 0;
              }
            }
            continue;
          }

          const resMatches = [...tailText.matchAll(/\b(HP|MP|SP)\s*[:：=]?\s*[\[【]?\s*(-?\d+(?:\.\d+)?)\s*(?:\/\s*[\[【]?\s*(-?\d+(?:\.\d+)?)\s*[\]】]?)?\s*(?:[（(]\s*(-?\d+(?:\.\d+)?)\s*%\s*[)）])?\s*[\]】]?/gi)];
          const foundAttrs = {};
          let attrCount = 0;
          for (const [attrName, attrRe] of ATTR_SPECS) {
            const m = tailText.match(attrRe);
            if (m) { foundAttrs[attrName] = Number(m[1]); attrCount++; }
          }
          if (resMatches.length > 0 || attrCount >= 3) {
            const entry = ensure(rawUnitLabel, messageId);
            if (entry) {
              for (const m of resMatches) {
                setResource(entry, m[1].toUpperCase(), Number(m[2]), m[3] != null ? Number(m[3]) : null);
              }
              if (attrCount >= 2) {
                entry.attributes = { ...(entry.attributes || { 力量: null, 敏捷: null, 体质: null, 智力: null, 精神: null }), ...foundAttrs };
              }
              if (/^战前资源推演/.test(title)) lastDeductionKey = entry.key;
            }
            continue;
          }
        }

        // 2. 回合内增量行：消耗 / 变更 / 效果 / 其它效果 / 集群减员 / 是否存活
        for (const cell of cells) {
          // | 消耗: MP 2400 (剩余: MP 4800) |
          if (/^消耗\s*[:：]/.test(cell) && sectionActor) {
            const rem = cell.match(/[（(]\s*(?:剩余|剩餘)\s*[:：]\s*([^)）]+)[)）]/);
            if (rem) {
              const entry = ensure(sectionActor, messageId);
              const costType = cell.replace(/^消耗\s*[:：]\s*/, '').match(/^(HP|MP|SP)\b/i)?.[1] || '';
              applyRemainingClause(entry, rem[1], costType);
            }
          }
          // | 变更: 赤牙狼 HP 3000 -> 2320(77%) (-680) |
          const chg = cell.match(/^变更\s*[:：]\s*([^|]*?)\s*(HP|MP|SP)\s*[\[【]?\s*-?\d+(?:\.\d+)?(?:\s*\/\s*\d+(?:\.\d+)?)?\s*[\]】]?\s*(?:->|→|=>|⇒)\s*[\[【]?\s*(-?\d+(?:\.\d+)?)/i);
          if (chg) {
            const targetName = clean(chg[1]) || currentDefender;
            const entry = ensure(targetName, messageId);
            if (entry) setResource(entry, chg[2].toUpperCase(), Number(chg[3]), null);
          }
          // | 集群减员: 9/15 (按HP百分比折算存活个体) |
          if (/^集群减员\s*[:：]/.test(cell) && currentDefender) {
            const cm = cell.match(/(\d+)\s*\/\s*(\d+)/);
            const entry = ensure(currentDefender, messageId);
            if (cm && entry) entry.clusterCount = { current: Number(cm[1]), max: Number(cm[2]) };
          }
          // | 效果: 莉亚改变HP(+400)(剩余: HP 800) | 或 | 其它效果: ... |
          if (/^(?:效果|其它效果|其他效果)\s*[:：]/.test(cell)) {
            const bodyText = cell.replace(/^(?:效果|其它效果|其他效果)\s*[:：]\s*/, '');
            const effRe = /(?:^|[；;]|(?<=[)）])\s*\/\s*)\s*([^/；;()（）]+?)(?:改变|改變|恢复|恢復|扣除)\s*(HP|MP|SP)[^；;]*?[（(]\s*(?:剩余|剩餘)\s*[:：]\s*([^)）]+)[)）]/gi;
            for (const eff of bodyText.matchAll(effRe)) {
              const entry = ensure(eff[1], messageId);
              applyRemainingClause(entry, eff[3], eff[2]);
            }
          }
          // | 是否存活: 0 ≤ 0 -> 死亡 |
          if (/^是否存活\s*[:：]/.test(cell) && currentDefender && /(?:死亡|毁坏|毀壞|无法战斗)/.test(cell) && !/(?:未死|存活)/.test(cell)) {
            const entry = ensure(currentDefender, messageId);
            if (entry) {
              entry.defeated = true;
              if (entry.resources.HP) entry.resources.HP.current = 0;
            }
          }
        }
      }
    };

    const attachToUnits = units => {
      for (const unit of units || []) {
        const direct = map.get(unit.name) || map.get(canonicalName(unit.fullName || unit.name));
        if (direct) { unit.vitals = direct; continue; }
        const base = AxisNames.base(unit.name);
        for (const [k, v] of map.entries()) {
          if (AxisNames.base(k) === base) { unit.vitals = v; break; }
        }
      }
      return Object.fromEntries(map);
    };

    return { ingestSection, attachToUnits };
  }
  function parseBattle(messages) {
    const history = [...(messages || [])].filter(message => message.role === 'assistant').sort((a, b) => a.id - b.id);
    let battle = null, vitalsTracker = null;
    const fresh = section => ({units: [], bounds: null, is2D: false, terrains: [], edges: [], messageId: null, firstMessageId: section.messageId,
      lastPanelId: section.messageId, round: null, ended: false, inferredBounds: false, stale: false,
      preparation: false, preparationMessageId: null, preparationBlockIndex: null, sourcePhase: null,
      snapshotRound: null, snapshotMessageId: null, warnings: [], unresolvedMovement: false});
    const phase = () => battle.preparation ? 'preparation' : battle.round !== null ? 'round' : 'unknown';
    const update = (rawName, rawCoord, section) => {
      const parsed = typeof rawCoord === 'number'
        ? (Number.isSafeInteger(rawCoord) ? { is2D: false, value: rawCoord } : null)
        : parseCoordToken(rawCoord);
      const name = canonicalName(rawName), candidates = battle.units.filter(unit => unit.name === name || unit.fullName === clean(rawName));
      if (!parsed || candidates.length !== 1) return false;
      candidates[0].position = parsed.value;
      if (parsed.is2D) { candidates[0].is2D = true; battle.is2D = true; }
      battle.messageId = section.messageId;
      battle.sourcePhase = phase();
      return true;
    };
    const updateFacing = (rawName, rawFacing) => {
      const name = canonicalName(rawName), candidates = battle.units.filter(unit => unit.name === name || unit.fullName === clean(rawName));
      if (candidates.length !== 1) return;
      const u = candidates[0];
      if (u.is2D || battle.is2D) {
        const m2 = String(rawFacing || '').match(/(?:面向\s*[:：]?\s*)?[\[【［(（]?\s*(东|東|西|南|北|\+X|-X|\+Y|-Y)\s*[\]】］)）]?/i);
        if (m2) { const d = parseFacing2DToken(m2[1]); if (d) u.direction = d; }
      } else {
        if (/负向|負向|←/.test(rawFacing)) u.direction = -1;
        else if (/正向|→/.test(rawFacing)) u.direction = 1;
      }
    };
    const coordTok = '(?:[（(\\[【［]\\s*[+-]?\\d+\\s*[,，]\\s*[+-]?\\d+\\s*[)）\\]】］]|[\\[【［]?\\s*[+-]?\\d+\\s*[\\]】］]?)';
    const moveAfterRe = new RegExp('(?:移动后|位移后)\\s*[:：]\\s*(?:位置\\s*)?(' + coordTok + ')');
    const displaceRe = new RegExp('(?:^|[|；;]|(?<=[)）\\]】])\\s*\\/\\s*)\\s*(?:(?:其它|其他)?效果\\s*[:：]\\s*)?([^/|；;]*?)\\s*位移\\s*[:：]\\s*位置\\s*' + coordTok + '\\s*(?:→|->|=>|⇒|至)\\s*位置\\s*(' + coordTok + ')', 'g');
    const positionedRe = new RegExp('(?:^|[|；;]|(?<=[)）\\]】])\\s*\\/\\s*)\\s*(?:(?:其它|其他)?效果\\s*[:：]\\s*)?([^/|；;]*?)\\s*(?:更新后(?:的)?位置|位移后(?:的)?位置|最新位置)\\s*[:：]\\s*(?:位置\\s*)?(' + coordTok + ')', 'g');
    for (const message of history) {
      for (const section of sectionsOf(message)) {
        const {title, rows, body} = section;
        const preparation = /^(?:战前资源推演|资源总结)$/.test(title);
        const roundMatch = /^战况总览/.test(title) ? body.match(/(?:^|[|｜\n])\s*(?:当前)?回合\s*[:：]\s*[\[【［]?\s*([0-9０-９]+)/m) : null;
        const roundNumber = roundMatch ? Number(roundMatch[1].replace(/[０-９]/g, char => String.fromCharCode(char.charCodeAt(0) - 65248))) : null;
        const joinedRows = rows.join('\n');
        const bounds = parseBounds(joinedRows);
        const dimChanged = Boolean(bounds && battle?.bounds && Boolean(bounds.is2D) !== Boolean(battle.is2D));
        if (!battle || (battle.ended && title !== '经验结算') || (preparation && !battle.preparation) ||
          (roundNumber !== null && battle.round !== null && roundNumber < battle.round) || dimChanged) { battle = fresh(section); vitalsTracker = createBattleVitalsTracker(); }
        if (title === '经验结算' && battle.ended) continue;
        battle.lastPanelId = message.id;
        if (roundNumber !== null) battle.round = roundNumber;
        if (preparation) {
          battle.preparation = true;
          battle.preparationMessageId = section.messageId;
          battle.preparationBlockIndex = section.blockIndex;
        } else if (!(battle.preparation && section.messageId === battle.preparationMessageId &&
          section.blockIndex === battle.preparationBlockIndex && /^(?:站位与距离|范围参考)$/.test(title))) {
          battle.preparation = false;
        }
        if (bounds) {
          battle.bounds = bounds;
          battle.is2D = Boolean(bounds.is2D);
        }
        if (/^战况总览/.test(title)) {
          const spatial = parseLocalSpatial(joinedRows);
          if (spatial.terrains.length || spatial.edges.length) {
            battle.terrains = spatial.terrains;
            battle.edges = spatial.edges;
          } else if (/环境\s*[:：]/.test(joinedRows)) {
            battle.terrains = [];
            battle.edges = [];
          }
        }
        const actor = clean((body.match(/(?:^|[|｜])\s*(?:单位|單位|行动者|攻方)\s*[:：]\s*([^|\n]*)/m) || [])[1]);
        vitalsTracker?.ingestSection(section, actor);
        let currentDefender = '';
        for (const row of rows) {
          const defMatch = /^(?:结算清单|攻击行动)/.test(title) ? row.match(/(?:^|[|｜])\s*(?:守方|结算目标|結算目標)\s*[:：]\s*([^|｜\n]+)/) : null;
          if (defMatch) currentDefender = clean(defMatch[1]);
          // Apply events in output order: a later full axis supersedes earlier movements.
          if (/位置[轴軸]\s*[:：]/.test(row)) {
            const units = parseAxisUnits(row);
            if (units.length) {
              battle.units = units;
              battle.is2D = units.some(u => u.is2D) || Boolean(battle.bounds?.is2D);
              battle.messageId = message.id;
              battle.sourcePhase = phase();
              battle.snapshotMessageId = message.id;
              battle.snapshotRound = battle.round;
              battle.unresolvedMovement = false;
              battle.warnings = [];
              if ([...row.matchAll(/[（(]\s*位置/g)].length > units.length) {
                battle.unresolvedMovement = true;
                battle.warnings.push('位置轴中有单位的位置未能读取，请手动补充。');
              }
            } else {
              battle.unresolvedMovement = true;
              battle.warnings.push('最新位置轴未能读取，请核对或手动补充站位。');
            }
          }
          if (actor && /(?:^|[|｜])\s*方向\s*[:：]/.test(row)) {
            const dirSeg = row.match(/(?:^|[|｜])\s*方向\s*[:：]\s*([^|｜\n]*)/);
            if (dirSeg) updateFacing(actor, dirSeg[1]);
          }
          let found = 0, failed = false;
          const movement = row.match(moveAfterRe);
          if (movement) { found++; failed = !update(actor, movement[1], section) || failed; }
          // The protocol names the displaced target, so it must not be assigned to the attacker.
          for (const match of row.matchAll(displaceRe)) { found++; failed = !update(clean(match[1]) || currentDefender, match[2], section) || failed; }
          for (const match of row.matchAll(positionedRe)) { found++; failed = !update(match[1], match[2], section) || failed; }
          const markers = [...row.matchAll(/(?:移动后|位移后)\s*[:：]|位移\s*[:：]|更新后(?:的)?位置\s*[:：]|位移后(?:的)?位置\s*[:：]|最新位置\s*[:：]/g)].length;
          if (failed || markers > found) {
            battle.unresolvedMovement = true;
            battle.warnings.push('存在无法对应到单位的位置更新，请先核对站位。');
          }
        }
        if (/^战斗结算/.test(title)) battle.ended = true;
      }
    }
    if (!battle) return {units: [], bounds: null, is2D: false, terrains: [], edges: [], messageId: null, round: null, ended: false,
      inferredBounds: false, stale: true, warning: '尚未找到助手回复中的战斗站位，请手动补充。'};
    if (!battle.units.length) battle.warnings.push('本场战斗尚未提供位置轴，请手动补充。');
    const is2D = !!(battle.is2D || battle.bounds?.is2D || battle.units.some(u => u.is2D || typeof u.position === 'string'));
    battle.is2D = is2D;
    if (battle.units.length && !battle.bounds) {
      if (is2D) {
        const coords = battle.units.map(unit => parseCoordToken(unit.position)).filter(c => c?.is2D);
        if (coords.length) {
          battle.bounds = {
            is2D: true,
            minX: Math.min(...coords.map(c => c.x)),
            maxX: Math.max(...coords.map(c => c.x)),
            minY: Math.min(...coords.map(c => c.y)),
            maxY: Math.max(...coords.map(c => c.y)),
          };
        }
      } else {
        battle.bounds = [Math.min(...battle.units.map(unit => unit.position)), Math.max(...battle.units.map(unit => unit.position))];
      }
      battle.inferredBounds = true;
      battle.warnings.push('尚未声明坐标范围，当前仅显示单位所在区间，可手动补全战场边界。');
    }
    if (battle.snapshotRound !== null && battle.round !== null && battle.snapshotRound !== battle.round) {
      battle.stale = true;
      battle.warnings.push('新回合尚未给出完整站位，当前沿用上一回合的位置，请核对。');
    }
    if (battle.unresolvedMovement || !battle.units.length) battle.stale = true;
    const idleReplies = history.filter(message => message.id > battle.lastPanelId).length;
    if (idleReplies >= 2) {
      battle.stale = true;
      battle.warnings.push('连续两条助手回复未出现战斗面板，当前为最近一场战斗的历史站位。');
    }
    if (battle.ended) battle.warnings.push('本场战斗已有战斗结算，当前为结束时的历史站位。');
    if (battle.bounds) {
      const outOfBounds = battle.bounds.is2D
        ? battle.units.some(unit => {
          const c = parseCoordToken(unit.position);
          return !c || !c.is2D || c.x < battle.bounds.minX || c.x > battle.bounds.maxX || c.y < battle.bounds.minY || c.y > battle.bounds.maxY;
        })
        : Array.isArray(battle.bounds) && battle.units.some(unit => unit.position < battle.bounds[0] || unit.position > battle.bounds[1]);
      if (outOfBounds) {
        battle.stale = true;
        battle.warnings.push('有单位超出声明的坐标范围，请核对边界。');
      }
    }
    const vitals = vitalsTracker ? vitalsTracker.attachToUnits(battle.units) : {};
    const {warnings, preparation, preparationMessageId, preparationBlockIndex, snapshotRound, unresolvedMovement, ...result} = battle;
    return {...result, vitals, phase: phase(), warning: [...new Set(warnings)].join(' ')};
  }
  return {normalizeState, readState, eligibleActors, bindableActors, parseAxisUnits, parseBounds, parseBattle, canonicalName, parseCoordToken, parseLocalTerrains, parseLocalSpatial};
})();

/* Read-only projections of equipped weapons and explicitly usable item effects. */
const ActionItems = (() => {
  const R = typeof ActionRules !== 'undefined' ? ActionRules : require('./rules.js');
  const obj = value => value && typeof value === 'object' && !Array.isArray(value) ? value : {};
  const text = value => typeof value === 'string' || typeof value === 'number' ? String(value).trim() : '';
  const canon = value => text(value).replace(/：/g, ':').replace(/（/g, '(').replace(/）/g, ')').replace(/[【［]/g, '[').replace(/[】］]/g, ']').replace(/／/g,'/').replace(/＋/g,'+');
  const hidden = value => value?._隐藏 === true || value?._隐藏 === 'true';
  const available = value => value && !hidden(value) && !hidden(value.raw) && (value.quantity == null || Number(value.quantity) > 0);
  const names = ['名称', '名字', 'name'];
  const metadata = new Set([...names, '消耗', '类型', '标签', '有效距离', '目标类型', '范围', '轨迹', '描述', '品质']);
  const flatten = value => {
    if (hidden(value)) return '';
    if (Array.isArray(value)) return value.map(flatten).filter(Boolean).join('；');
    if (value && typeof value === 'object') return Object.entries(value).filter(([key]) => !key.startsWith('_')).map(([key, detail]) => `${key}: ${flatten(detail)}`).join('；');
    return text(value);
  };
  function splitTop(value, separator = '/') {
    const parts = []; let start = 0, stack = [];
    const close = {'[':']', '(':')', '{':'}'};
    for (let i = 0; i < value.length; i++) {
      if (close[value[i]]) stack.push(close[value[i]]);
      else if (value[i] === stack.at(-1)) stack.pop();
      else if (!stack.length && separator.includes(value[i])) {parts.push(value.slice(start, i).trim()); start = i + 1;}
    }
    parts.push(value.slice(start).trim()); return parts.filter(Boolean);
  }
  function weaponTags(input) {
    if(Array.isArray(input))return input.flatMap(weaponTags);
    if(typeof input!=='string')return [];
    const source=canon(input);if(!source)return [];
    if(/^\[\s*["']/.test(source)){
      try{const tags=JSON.parse(source);if(Array.isArray(tags))return weaponTags(tags);}catch(_){return [];}
    }
    // MVU array entries may omit brackets. Keep each complete tag atomic so
    // commas or nested attack fields inside a description never create tags.
    if(!source.startsWith('['))return [source];
    const tags=[];let at=0;
    while(at<source.length){
      if(/[\s,，;；|]/.test(source[at])){at++;continue;}
      if(source[at]!=='[')return [];
      let depth=1,end=at+1;
      while(end<source.length&&depth){if(source[end]==='[')depth++;else if(source[end]===']')depth--;end++;}
      if(depth)return [];
      tags.push(source.slice(at+1,end-1).trim());at=end;
    }
    return tags;
  }
  const weaponType = /^(?:武器|近战武器|近程武器|远程武器|长柄武器|魔法武器|法器|魔导器|(?:单手|双手|重型|轻型|短|长|巨|大|细|刺|阔|弯|直|魔法|魔导|机械|复合|反曲|连发|燧发|火|冰|雷|战|手|猎|狙击|自动|半自动|投掷)*(?:剑|刀|砍刀|太刀|枪|弓|弩|斧|锤|杖|矛|戈|戟|棍|鞭|链刃|镰刀|匕首|拳套|指虎|飞镖|投枪|投矛)|法杖|权杖|魔杖)$/;
  function isWeapon(item) {
    const tags=weaponTags(item?.tags),types=splitTop(canon(item?.type), '/,，;；|');
    // Only an explicit attack-value tag counts, never prose, effects or an attack field.
    if(tags.some(tag=>/^攻击\s*:\s*\S[\s\S]*$/.test(tag)))return true;
    if(types.includes('武器'))return true;
    if(tags.includes('武器'))return true;
    if(types.some(type=>weaponType.test(type)))return true;
    return tags.some(tag=>weaponType.test(tag)||/^(?:类型|武器类型|装备类型)\s*:/.test(tag)&&weaponType.test(tag.replace(/^[^:]+:\s*/,'')));
  }
  const weapons = profile => (profile?.equipment || []).filter(item => available(item) && isWeapon(item));
  function costMarkers(value) {
    // Only literal markers inside effect values count. Neither object keys nor
    // the item's cost/description/tags can synthesize an active-item declaration.
    if (hidden(value)) return [];
    if (Array.isArray(value)) return value.flatMap(costMarkers);
    if (value && typeof value === 'object') return Object.entries(value)
      .filter(([key]) => !key.startsWith('_')).flatMap(([,detail]) => costMarkers(detail));
    if (typeof value !== 'string') return [];
    const source = canon(value), result = [], pattern = /\[\s*消耗\s*:\s*/g;
    let match;
    while ((match = pattern.exec(source))) {
      let depth = 1, end = pattern.lastIndex;
      for (; end < source.length; end++) {
        if (source[end] === '[') depth++;
        else if (source[end] === ']' && --depth === 0) break;
      }
      if (depth) continue;
      result.push(source.slice(pattern.lastIndex,end).trim());
      pattern.lastIndex = end + 1;
    }
    return result;
  }
  function activeState(value) {
    const markers = costMarkers(value);
    const parsed = markers.map(cost => R.parseCost(cost));
    const allDeclared = markers.length > 0 && parsed.every(p => p.declared);
    const free = allDeclared && parsed.every(p => p.free);
    const slots = allDeclared && !free
      ? ['action', 'attack'].filter(slot => parsed.some(p => p.slots.includes(slot))) : [];
    const nonFree = parsed.filter(p => !p.free);
    const costMode = slots.length > 1 && nonFree.length > 0 && nonFree.every(p => p.costMode === 'choice') ? 'choice' : 'all';
    return { cost: markers.join('；'), slots, free, active: markers.length > 0, costMode, markers };
  }
  function effectsOf(item) {
    const effects = item.effects;
    if (typeof effects === 'string') return [{key:'effect', name:'使用效果', value:effects}];
    if (Array.isArray(effects)) return effects.flatMap((value,index) => hidden(value) ? [] : [{key:String(index), name:names.map(key=>text(obj(value)[key])).find(Boolean)||`效果${index+1}`, value}]);
    return Object.entries(obj(effects)).filter(([key,value])=>!key.startsWith('_')&&!hidden(value)).map(([key,value])=>({key,name:key,value}));
  }
  function targetingTags(value) {
    const source = canon(value), result = [];
    // A field runs to punctuation/newline, while slash-separated targets and nested
    // parentheses remain intact. Other tags are retained via the ordinary tag reader.
    const field = /(?:目标类型|有效距离|范围|轨迹|軌跡)\s*:\s*/g;
    for (const match of source.matchAll(field)) {
      // 紧随 [位移: X] 之后的 [轨迹: ...] 属于位移修饰，不覆盖主动效果的施法/投射轨迹标签
      if (/^(?:轨迹|軌跡)/.test(match[0]) && /\[\s*位移\s*:\s*\d+\s*\]\s*\[?\s*$/.test(source.slice(0, match.index))) continue;
      const start = match.index + match[0].length; let end = start, nesting = 0;
      for (; end < source.length; end++) {
        const char = source[end];
        if (char === '(' || char === '[') nesting++;
        else if (char === ')' || char === ']') {if (!nesting) break; nesting--;}
        if (!nesting && /[；;，,。\n]/.test(char)) break;
        if (!nesting && end > start && /^(?:有效距离|目标类型|范围|轨迹|軌跡)\s*:/.test(source.slice(end))) break;
      }
      let body = source.slice(start,end).trim().replace(/\s+$/, '');
      // Stop prose after a complete distance, range or trajectory value without consuming it as a tag.
      if (/^有效距离/.test(match[0])) {
        const m = body.match(/^((?:[^/\s()[\]]*\s*\(\s*\d+(?:\.\d+)?\s*\)|\d+)(?:\s*\/\s*(?:[^/\s()[\]]*\s*\(\s*\d+(?:\.\d+)?\s*\)|\d+))*)/);
        if (m) body = m[1];
      } else if (/^范围/.test(match[0])) {
        const m = body.match(/^((?:[^\s()[\]]*\s*\(\s*\d+(?:\.\d+)?\s*\d*\s*\)|\d+(?:\.\d+)?)\s*\+\s*[圆扇锥线环](?:形)?(?:\s*\([^)]*\))?)/);
        if (m) body = m[1];
      } else if (/^(?:轨迹|軌跡)/.test(match[0])) {
        const m = body.match(/^((?:(?:直线|直線|自由)(?:\s*\(\s*\d+\s*\))?|无|無)(?:\s*\/\s*(?:(?:直线|直線|自由)(?:\s*\(\s*\d+\s*\))?|无|無))*)/);
        if (m) body = m[1];
      }
      if (body) result.push(match[0].trim()+body);
    }
    const bracketed = [...source.matchAll(/\[([^\[\]]+)\]/g)].map(match=>match[1]);
    for (const tag of bracketed) if (/^(?:单体|自身|点位|环境)(?:\([^)]*\))*(?:\/(?:单体|自身|点位|环境)(?:\([^)]*\))*)*$/.test(tag.trim())) result.push(tag.trim());
    if (!result.some(tag=>targetTags(tag))) {
      const plain = source.match(/(?:^|[；;，,。\n])\s*((?:单体|自身|点位|环境)(?:\([^)]*\))*)\s*(?=[；;，,。\n]|$)/);
      if (plain) result.push(plain[1]);
    }
    return result;
  }
  function targetTags(tag) {return /^目标类型\s*:/.test(canon(tag)) || R.parseSkill({tags:[tag],cost:''}).targets.some(target=>target.kind!=='manual');}
  const isRange = tag => /^有效距离\s*:/.test(canon(tag));
  const isTraj = tag => /^(?:轨迹|軌跡)\s*:/.test(canon(tag));
  function mergeTags(base, override) {
    const own = R.normalizeTags(override), hasTarget = own.some(targetTags), hasRange = own.some(isRange), hasTraj = own.some(isTraj);
    return [...R.normalizeTags(base).filter(tag=>!(hasTarget&&targetTags(tag))&&!(hasRange&&isRange(tag))&&!(hasTraj&&isTraj(tag))),...own];
  }
  function unbox(value) {
    let result = canon(value);
    while (result[0]==='(' && result.at(-1)===')' || result[0]==='[' && result.at(-1)===']') {
      const open=result[0],close=result.at(-1);let depth=0,enclosed=true;
      for(let i=0;i<result.length;i++) {
        if(result[i]===open)depth++;
        else if(result[i]===close)depth--;
        if(depth===0&&i<result.length-1){enclosed=false;break;}
      }
      if(!enclosed||depth)break;
      result=result.slice(1,-1).trim();
    }
    return result;
  }
  function targetPool(tags) {
    const source=R.normalizeTags(tags),targets=source.filter(targetTags)
      .flatMap(tag=>splitTop(unbox(canon(tag).replace(/^目标类型\s*:\s*/,''))).map(unbox));
    const ranges=source.filter(isRange).flatMap(tag=>splitTop(unbox(canon(tag).replace(/^有效距离\s*:\s*/,''))).map(unbox));
    const trajs=source.filter(isTraj).flatMap(tag=>splitTop(unbox(canon(tag).replace(/^(?:轨迹|軌跡)\s*:\s*/,''))).map(unbox));
    const base=source.filter(tag=>!targetTags(tag)&&!isRange(tag)&&!isTraj(tag));
    const error=ranges.length>1&&!targets.length || targets.length&&ranges.length&&targets.length!==ranges.length
      ? '目标类型与有效距离项数不一致，请修正物品标签。'
      : trajs.length>1&&targets.length&&trajs.length!==targets.length
        ? '目标类型与轨迹项数不一致，请修正物品标签。' : '';
    return {base,targets,ranges,trajs,error};
  }
  function poolTags(pool,index) {
    const trajVal = pool.trajs?.length === 1 && pool.targets.length <= 1 ? pool.trajs[0] : pool.trajs?.[index];
    return [...pool.base,...(pool.targets[index]?[pool.targets[index]]:[]),...(pool.ranges[index]?['有效距离: '+pool.ranges[index]]:[]),...(trajVal?['轨迹: '+trajVal]:[])];
  }
  function localTargetTags(entry) {
    const value = obj(entry.value), explicit = R.normalizeTags(value.标签 || []);
    for (const field of ['目标类型','有效距离','范围','轨迹']) if (text(value[field])) explicit.push(`${field}: ${value[field]}`);
    return mergeTags(targetingTags(flatten(entry.value)),explicit);
  }
  function candidateTags(item,entry,activeIndex,activeCount) {
    const pool=targetPool(item.tags),local=localTargetTags(entry),localPool=targetPool(local);
    const offset=isWeapon(item)?1:0,indices=pool.targets.map((_,index)=>index).slice(offset);
    const bare=[...pool.base,...localPool.base];
    const error=pool.error||localPool.error||(localPool.targets.length>1||localPool.ranges.length>1
      ? '单条装备或道具效果只能对应一个独立目标项，请将不同目标的效果分条描述。' : '')||
      (indices.length>activeCount?'主动目标项多于主动效果条数，请修正物品标签与效果。':'');
    if(error)return {tags:bare,itemTargetError:error};
    const project=index=>mergeTags(poolTags(pool,index),local);
    const reliableIndex=indices.length===1?indices[0]:indices.length===activeCount?indices[activeIndex]
      : indices.length>1&&activeIndex===0?indices[0]:null;
    if(reliableIndex!=null)return {tags:project(reliableIndex),itemTargetIndex:reliableIndex};
    // Explicit legacy declarations inside an effect remain usable without
    // pretending that they occupied a particular top-level target slot.
    if(localPool.targets.length===1 && (localPool.ranges.length===1 || /^(?:自身)(?:\([^)]*\))?$/.test(localPool.targets[0]))) {
      return {tags:mergeTags(pool.base,local)};
    }
    if(indices.length>1)return {tags:bare,itemTargetChoices:indices.map(index=>({index,
      label:`目标项 ${index+1} · ${pool.targets[index]} · 有效距离: ${pool.ranges[index]||'待补充'}`,
      tags:project(index)}))};
    // Missing active tags are left for the existing manual controls. A weapon's
    // lone legacy range belongs to normal attacks and is never reused here.
    const missingTargetBase=!offset&&!pool.targets.length&&pool.ranges.length===1
      ? [...pool.base,'有效距离: '+pool.ranges[0]] : pool.base;
    return {tags:mergeTags(missingTargetBase,local)};
  }
  function scan(profile) {
    const skills = [];
    for (const [kind, collection] of [['equipment',profile?.equipment],['inventory',profile?.inventory]]) for (const item of collection||[]) {
      if (!available(item)) continue;
      // Unknown cost categories still count as declared active effects, while
      // passive/unmarked entries must not shift the target correspondence.
      const entries = effectsOf(item).map(entry=>({...entry,state:activeState(entry.value)})).filter(entry=>entry.state.active);
      const pool=targetPool(item.tags),offset=isWeapon(item)?1:0,targetIndices=pool.targets.map((_,index)=>index).slice(offset);
      // Shared-pool constraints describe all declared active effects, even when
      // only one is being used. Legacy per-effect target/range overrides retain
      // their existing projection and must not constrain the common pool.
      const sharedMapping=!pool.error&&targetIndices.length>1&&targetIndices.length<entries.length&&
        entries.every(entry=>{const local=targetPool(localTargetTags(entry));return !local.error&&!local.targets.length&&!local.ranges.length;});
      const mappingSourceSignature=sharedMapping?JSON.stringify(entries.map(entry=>[entry.key,entry.value])):null;
      const sourceNote = (kind==='equipment'?'装备':'背包')+'：'+item.name+(kind==='inventory'&&item.quantity!=null?' ×'+item.quantity:'');
      entries.forEach((entry,index) => {
        const state = entry.state;
        const label = item.name+' · '+entry.name;
        const record = obj(entry.value), actual = record.效果 ?? Object.fromEntries(Object.entries(record).filter(([key])=>!metadata.has(key)&&!key.startsWith('_')));
        const effects = typeof entry.value==='string' ? {[entry.name]:entry.value} : Object.keys(obj(actual)).length || Array.isArray(actual) || typeof actual==='string' ? actual : {[entry.name]:flatten(entry.value)};
        const targetInfo = candidateTags(item,entry,index,entries.length);
        if(sharedMapping)targetInfo.itemEffectMapping={itemId:item.id,effectIndex:index,sourceSignature:mappingSourceSignature,
          effectKeys:entries.map(effect=>effect.key),effectLabels:entries.map(effect=>effect.name),targetIndices,
          targetChoices:targetIndices.map(targetIndex=>({index:targetIndex,
            label:`目标项 ${targetIndex+1} · ${pool.targets[targetIndex]} · 有效距离: ${pool.ranges[targetIndex]||'待补充'}`,
            tags:mergeTags(poolTags(pool,targetIndex),localTargetTags(entry))}))};
        skills.push({id:item.id+':active:'+encodeURIComponent(entry.key), name:label,displayName:label,type:'主动',cost:state.cost,...targetInfo,effects,itemSlots:state.slots,itemCostMode:state.costMode,itemCostMarkers:state.markers,itemEffectName:entry.name,
          description:[item.description,text(record.描述)].filter(Boolean).join('\n'),quality:text(record.品质)||item.quality,
          itemId:item.id,itemSource:item.name,itemKind:kind,quantity:item.quantity,sourceNote});
      });
    }
    skills.push(...scanAscension(profile));
    return skills;
  }
  const ascMeta = new Set([...names, '能力名称', '要素名称', '权能名称', '法则名称', '神位名称', '神国名称', '消耗', '类型', '标签', '有效距离', '目标类型', '范围', '轨迹', '描述', '品质']);
  function stateFromMarkers(markers) {
    const parsed = markers.map(cost => R.parseCost(cost));
    const allDeclared = markers.length > 0 && parsed.every(p => p.declared);
    const free = allDeclared && parsed.every(p => p.free);
    const slots = allDeclared && !free
      ? ['action', 'attack'].filter(slot => parsed.some(p => p.slots.includes(slot))) : [];
    const nonFree = parsed.filter(p => !p.free);
    const costMode = slots.length > 1 && nonFree.length > 0 && nonFree.every(p => p.costMode === 'choice') ? 'choice' : 'all';
    return { cost: markers.join('；'), slots, free, active: markers.length > 0, costMode, markers };
  }
  function splitAscensionStringLines(rawText) {
    const lines = String(rawText || '').split(/\r?\n/);
    const entries = [];
    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed) continue;
      const named = trimmed.match(/^(\[(?:主动|被动|主動|被動)[^\[\]\n]{0,36}\]|【(?:主动|被动|主動|被動)[^【】\n]{0,36}】|[^:：\n\[\]【】［］]{1,40})[:：]\s*(.*)$/);
      if (named) entries.push({ label: named[1].trim(), value: named[2] });
      else if (entries.length) entries[entries.length - 1].value += '\n' + line;
      else entries.push({ label: '', value: line });
    }
    return entries;
  }
  function scanCostSpans(rawText) {
    const trimmed = text(rawText);
    const src = trimmed.replace(/：/g, ':').replace(/（/g, '(').replace(/）/g, ')').replace(/[【［]/g, '[').replace(/[】］]/g, ']').replace(/／/g, '/').replace(/＋/g, '+');
    const spans = [], primaryDelims = [], commaDelims = [];
    let paren = 0, bracket = 0;
    for (let i = 0; i < src.length; i++) {
      const ch = src[i];
      if (ch === '(') { paren++; continue; }
      if (ch === ')') { paren = Math.max(0, paren - 1); continue; }
      if (ch === '[') {
        if (bracket === 0) {
          const head = src.slice(i).match(/^\[\s*消耗\s*:\s*/);
          if (head) {
            let depth = 1, end = i + head[0].length;
            for (; end < src.length; end++) {
              if (src[end] === '[') depth++;
              else if (src[end] === ']' && --depth === 0) break;
            }
            if (depth === 0) {
              spans.push({ start: i, end: end + 1, cost: src.slice(i + head[0].length, end).trim(), parenDepth: paren });
              i = end;
              continue;
            }
          }
        }
        bracket++;
        continue;
      }
      if (ch === ']') { bracket = Math.max(0, bracket - 1); continue; }
      if (paren === 0 && bracket === 0) {
        if (ch === '\n' || ch === '；' || ch === ';' || ch === '。') primaryDelims.push(i);
        else if (ch === '，' || ch === ',') commaDelims.push(i);
      }
    }
    return { trimmed, src, spans, primaryDelims, commaDelims };
  }
  function matchClauseHeadPrefix(prefix) {
    if (/^[\s\-*•·①-⑩0-9.、)]*$/.test(prefix)) return { isHead: true, subTitle: '' };
    const m = prefix.match(/^[\s\-*•·①-⑩0-9.、)]*(?:\[([^\[\]\n]{1,28})\]\s*:?|([^:;\n\[\]()，,。]{1,28})\s*:)\s*$/);
    if (m) return { isHead: true, subTitle: (m[1] || m[2] || '').trim() };
    return { isHead: false, subTitle: '' };
  }
  function expandAscensionEntry(entry, abilityName) {
    if (hidden(entry.value)) return [];
    if (typeof entry.value !== 'string') {
      const st = activeState(entry.value);
      if (!st.active || (!st.free && !st.slots.length)) return [];
      const record = obj(entry.value);
      const actual = record.效果 ?? Object.fromEntries(Object.entries(record).filter(([k]) => !ascMeta.has(k) && !k.startsWith('_')));
      const effName = entry.name || '效果';
      const effects = Object.keys(obj(actual)).length || Array.isArray(actual) || typeof actual === 'string' ? actual : { [effName]: flatten(entry.value) };
      return [{ key: entry.key, name: entry.name, value: entry.value, effects, state: st, desc: text(record.描述), quality: text(record.品质) }];
    }
    const { trimmed, src, spans, primaryDelims, commaDelims } = scanCostSpans(entry.value);
    const topSpans = spans.filter(s => s.parenDepth === 0);
    const useSpans = topSpans.length ? topSpans : spans;
    if (!useSpans.length) return [];
    const annotated = useSpans.map((span, idx) => {
      const minBound = idx === 0 ? 0 : useSpans[idx - 1].end;
      let clauseStart = minBound;
      for (const d of primaryDelims) if (d >= minBound && d < span.start) clauseStart = d + 1;
      let headInfo = matchClauseHeadPrefix(src.slice(clauseStart, span.start));
      if (!headInfo.isHead && idx === 0) {
        let commaStart = -1;
        for (const c of commaDelims) if (c >= minBound && c < span.start) commaStart = c + 1;
        if (commaStart >= 0) {
          const alt = matchClauseHeadPrefix(src.slice(commaStart, span.start));
          if (alt.isHead) { clauseStart = commaStart; headInfo = alt; }
        }
      }
      return { span, clauseStart, ...headInfo };
    });
    const heads = annotated.filter(item => item.isHead);
    if (heads.length >= 2) {
      const out = [];
      heads.forEach((h, idx) => {
        const st = stateFromMarkers([h.span.cost]);
        if (!st.active || (!st.free && !st.slots.length)) return;
        const endPos = idx + 1 < heads.length ? heads[idx + 1].clauseStart : trimmed.length;
        const segText = trimmed.slice(h.clauseStart, endPos).replace(/^[\s；;。，,]+|[\s；;。]+$/g, '').trim();
        const baseName = entry.name && entry.name !== 'effect' && entry.name !== '使用效果' && entry.name !== abilityName ? entry.name : '';
        const segName = h.subTitle
          ? (baseName && baseName !== h.subTitle ? `${baseName} · ${h.subTitle}` : h.subTitle)
          : (baseName ? `${baseName}（用法${idx + 1}）` : `用法${idx + 1}`);
        out.push({ key: `${entry.key}#${idx}`, name: segName, value: segText, effects: { [segName]: segText }, state: st, desc: '', quality: '' });
      });
      return out;
    }
    const chosenCost = heads.length === 1 ? [heads[0].span.cost] : [useSpans[0].cost];
    const st = stateFromMarkers(chosenCost);
    if (!st.active || (!st.free && !st.slots.length)) return [];
    return [{ key: entry.key, name: entry.name, value: trimmed, effects: null, state: st, desc: '', quality: '' }];
  }
  function ascensionBaseEntries(raw) {
    if (typeof raw === 'string') {
      return splitAscensionStringLines(raw).map((e, idx) => ({ key: e.label || String(idx), name: e.label, value: e.value }));
    }
    if (Array.isArray(raw)) {
      return raw.flatMap((v, idx) => hidden(v) ? [] : typeof v === 'string'
        ? splitAscensionStringLines(v).map((e, j) => ({ key: `${idx}.${j}`, name: e.label, value: e.value }))
        : [{ key: String(idx), name: names.map(k => text(obj(v)[k])).find(Boolean) || '', value: v }]);
    }
    if (raw && typeof raw === 'object') {
      if (raw.效果 !== undefined) {
        if (typeof raw.效果 === 'string') {
          return splitAscensionStringLines(raw.效果).map((e, idx) => ({ key: e.label || String(idx), name: e.label, value: e.value }));
        }
        return effectsOf({ effects: raw.效果 }).map(e => ({ ...e, name: e.key === 'effect' ? '' : e.name }));
      }
      const list = [];
      for (const [k, v] of Object.entries(raw)) {
        if (k.startsWith('_') || ascMeta.has(k) || hidden(v)) continue;
        if (v && typeof v === 'object' && !Array.isArray(v) && v.效果 === undefined && v.消耗 === undefined &&
            Object.entries(v).some(([sk, sv]) => !sk.startsWith('_') && !ascMeta.has(sk) && costMarkers(sv).length > 0)) {
          for (const [sk, sv] of Object.entries(v)) {
            if (!sk.startsWith('_') && !ascMeta.has(sk) && !hidden(sv)) list.push({ key: `${k}:${sk}`, name: sk, value: sv });
          }
        } else {
          list.push({ key: k, name: k, value: v });
        }
      }
      return list;
    }
    return [];
  }
  function scanAscension(profile) {
    const entries = profile?.ascension?.entries;
    if (!Array.isArray(entries) || !entries.length) return [];
    const skills = [];
    for (const ability of entries) {
      if (!ability || hidden(ability) || hidden(ability.raw)) continue;
      let abilityName = text(ability.name), raw = ability.raw;
      if (!ability.useOuterName && typeof raw === 'string') {
        const lead = raw.match(/^([^:：\n\[\]【】]{1,32})\s*[:：]\s*([\s\S]+)$/);
        if (lead && /\[\s*消耗\s*:/.test(canon(lead[2]))) {
          abilityName = lead[1].trim();
          raw = lead[2].trim();
        }
      }
      if (!abilityName) continue;
      const record = obj(raw);
      const abilityDesc = text(record.描述);
      const abilityTags = R.normalizeTags(record.标签 || []);
      const abilityQuality = text(record.品质) || text(ability.quality) || '史诗';
      const ascLabel = text(ability.ascensionLabel) || '登神';
      const ascKind = text(ability.ascensionKind) || 'element';
      const baseList = ascensionBaseEntries(raw);
      const segments = baseList.flatMap(entry => expandAscensionEntry(entry, abilityName));
      segments.forEach(seg => {
        const hasDistinctName = !!(seg.name && seg.name !== 'effect' && seg.name !== '使用效果' && seg.name !== abilityName);
        const label = hasDistinctName ? `${abilityName} · ${seg.name}` : abilityName;
        const effKey = hasDistinctName ? seg.name : ascLabel;
        const localTags = mergeTags(abilityTags, localTargetTags({ name: effKey, value: seg.value }));
        const localPool = targetPool(localTags);
        const targetInfo = localPool.error ? { tags: localPool.base, itemTargetError: localPool.error } : { tags: localTags };
        skills.push({
          id: `${ability.id}:active:${encodeURIComponent(seg.key)}`,
          name: label,
          displayName: label,
          type: '主动',
          cost: seg.state.cost,
          ...targetInfo,
          effects: seg.effects || { [effKey]: seg.value },
          itemSlots: seg.state.slots,
          itemCostMode: seg.state.costMode,
          itemCostMarkers: seg.state.markers,
          itemEffectName: effKey,
          description: [abilityDesc, seg.desc].filter(Boolean).join('\n'),
          quality: seg.quality || abilityQuality,
          qualityBadge: ascLabel,
          itemId: ability.id,
          itemSource: abilityName,
          itemKind: 'ascension',
          ascensionActive: true,
          ascensionKind: ascKind,
          ascensionLabel: ascLabel,
          sourceNote: `${ascLabel}：${abilityName}`
        });
      });
    }
    return skills;
  }
  function normalAttackTags(item) {
    const base = R.normalizeTags(item?.tags), source = obj(item?.raw);
    const declared = source.普通攻击 ?? obj(item?.effects).普通攻击;
    const explicit = declared == null ? [] : mergeTags(targetingTags(flatten(declared)),R.normalizeTags(obj(declared).标签||[]));
    let tags = explicit.length ? mergeTags(base,explicit) : base;
    const defaults=(values,allowMeleeFallback=true)=>{
      // 普通攻击的单体目标不限阵营：敌方可攻击，友方/自身也可选（治疗杖、增益武器等）。
      // 仅武器显式写明“单体(友方)”时保留友方限定；“单体(敌方)”的阵营注记会被去掉，其余注记（如“(近战)”）保留。
      const result=values.map(tag=>{const plain=unbox(tag);if(!/^单体(?:\([^)]*\))*$/.test(plain))return tag;const open=plain.replace(/\((?:敌方|敵方|敌人|enemy)\)/gi,'');return open===plain?tag:open;});
      if(!result.some(targetTags))result.push('单体');
      if(allowMeleeFallback&&!result.some(isRange)&&/^(?:单手|双手|重型|轻型|短|长|巨|大|细|刺|阔|弯|直|战)*(?:剑|刀|斧|锤|矛|戟|棍|鞭|匕首|拳套|指虎)$/.test(canon(item?.type))) result.push('有效距离: 贴身(0)');
      return result;
    };
    if(effectsOf(item).some(entry=>activeState(entry.value).active)) {
      const pool=targetPool(tags);
      return defaults(poolTags(pool,0));
    }
    if (explicit.some(isRange) && !explicit.some(targetTags) && R.parseSkill({tags:base,cost:''}).targets.length>1) tags = [...tags.filter(tag=>!targetTags(tag)), '单体'];
    const ranges = tags.filter(isRange).flatMap(tag=>splitTop(canon(tag).replace(/^有效距离\s*:\s*/, '')));
    const targets = R.parseSkill({tags,cost:''}).targets;
    if (ranges.length>1 || targets.length>1) return defaults([...tags.filter(tag=>!isRange(tag)&&!targetTags(tag)),'单体'],false);
    return defaults(tags);
  }
  const activeSkills = profile => scan(profile);
  // A weapon whose tags list several separate “有效距离” tags (each a single value, usually with a note such as
  // “有效距离: 贴身(0)(近战)” and “有效距离: 远程(10)(施法)”) has one normal-attack mode per tag. Weapons with an explicit
  // 普通攻击 field, with active [消耗: …] effects (whose first slash item is the normal attack) or with several target
  // tags keep the single normal attack. Returns [] when there is at most one mode.
  function normalAttackModes(item) {
    const source = obj(item?.raw);
    if ((source.普通攻击 ?? obj(item?.effects).普通攻击) != null) return [];
    if (effectsOf(item).some(entry=>activeState(entry.value).active)) return [];
    const base = R.normalizeTags(item?.tags), rangeTags = base.filter(isRange);
    if (rangeTags.length < 2) return [];
    const bodyOf = tag => canon(tag).replace(/^有效距离\s*:\s*/, '').trim();
    if (rangeTags.some(tag=>splitTop(bodyOf(tag)).length !== 1)) return [];
    const others = base.filter(tag=>!isRange(tag));
    if (R.parseSkill({tags:others,cost:''}).targets.length > 1) return [];
    return rangeTags.map((tag,index)=>{
      const body = bodyOf(tag), tier = body.match(/(?:贴身|近程|中程|远程|超视距|超距)?\s*\(\s*\d+(?:\.\d+)?\s*\)/);
      const rest = tier ? body.slice(0, tier.index) + body.slice(tier.index + tier[0].length) : body;
      const notes = [...rest.matchAll(/\(([^()]*)\)/g)].map(match=>match[1].trim()).filter(Boolean);
      const label = notes.join('·') || (tier ? tier[0].replace(/\s+/g, '') : body);
      const tags = normalAttackTags({...item, tags:[...others, tag]});
      return {index, label, tags};
    }).filter(mode=>mode.tags.some(isRange));
  }
  function diagnostics(profile) {
    return [...weapons(profile).filter(weapon=>!normalAttackTags(weapon).some(isRange)&&normalAttackModes(weapon).length<2).map(weapon=>`${weapon.name}：普通攻击有效距离未明确或有多项歧义，请补充普通攻击距离。`)];
  }
  return {weapons,isWeapon,activeSkills,diagnostics,normalAttackTags,normalAttackModes,costMarkers,localTargetTags,mergeTags};
})();

// Use the real composer route: SP's capture listener records send intent before
// SillyTavern emits GENERATION_AFTER_COMMANDS and awaits SP's planning/injection.
// No message creation, slash command, or generation API is called here.
const ActionSender = (() => {
  'use strict';
  const states = new WeakMap();
  const drafts = new WeakMap();
  const cooldownMs = 1200;

  function result(status, message, extra = {}) {
    return { status, message, submittedToComposer: false, nativeClickRequested: false, ...extra };
  }

  function contextFor(host) {
    try { return host.SillyTavern?.getContext?.() || {}; }
    catch (_) { return {}; }
  }

  function chatIdentity(context) {
    // Scope pending state to the selected chat without touching its data.
    let id = context.chatId;
    if (id == null) {
      try { id = context.getCurrentChatId?.(); } catch (_) { /* old hosts */ }
    }
    return [context.characterId ?? '', context.groupId ?? '', id ?? ''].join('\u0000');
  }

  function visible(element, host) {
    if (!element || !element.isConnected || element.hidden) return false;
    const style = host.getComputedStyle(element);
    return style.display !== 'none' && style.visibility !== 'hidden'
      && Array.from(element.getClientRects()).some(rect => rect.width > 0 && rect.height > 0);
  }

  function disabled(element, host) {
    return !element || element.disabled || element.readOnly
      || element.hasAttribute('disabled') || element.getAttribute('aria-disabled') === 'true'
      || !!element.closest('[inert], [aria-disabled="true"]')
      || element.classList.contains('disabled')
      || host.getComputedStyle(element).pointerEvents === 'none';
  }

  function blockedReason(host, textarea, button, context) {
    const doc = host.document;
    if (doc.body?.dataset.generating === 'true' || visible(doc.querySelector('#mes_stop'), host)) {
      return result('busy', '酒馆正在生成，请等待完成后再发送。');
    }
    if (context.onlineStatus === 'no_connection') {
      return result('notConnected', '酒馆尚未连接 API，请先连接后再发送。');
    }
    if (!textarea || !button || typeof button.click !== 'function') {
      return result('composerUnavailable', '未找到酒馆输入框或发送按钮，请先打开聊天。');
    }
    if (!visible(textarea, host) || !visible(button, host) || disabled(textarea, host) || disabled(button, host)) {
      return result('composerDisabled', '酒馆输入框或发送按钮暂不可用，请先处理当前操作。');
    }
    return null;
  }

  function draftRecords(host) {
    if (!drafts.has(host)) drafts.set(host, new Map());
    return drafts.get(host);
  }

  function compose(content, textarea, host, chatKey) {
    const draft = textarea.value;
    const records = draftRecords(host);
    if (!draft.trim()) records.delete(chatKey);
    const messages = contextFor(host).chat;
    let lastUserIndex = -1;
    if (Array.isArray(messages)) {
      for (let index = messages.length - 1; index >= 0; index--) {
        if (messages[index]?.is_user) { lastUserIndex = index; break; }
      }
    }
    // Also expire a filled plan after the player sent it using the host's own
    // button/keyboard and has since started writing a new draft.
    if (records.get(chatKey)?.lastUserIndex !== lastUserIndex) records.delete(chatKey);
    const previous = records.get(chatKey);
    if (previous) {
      // A player may edit the inserted text freely. Sending the same plan uses
      // that edited composer text, rather than appending the old plan again.
      if (previous.content === content) return { combined: draft, record: previous, draftPreserved: previous.draftPreserved };
      const start = draft.indexOf(previous.content);
      if (start >= 0 && draft.indexOf(previous.content, start + previous.content.length) < 0) {
        const combined = draft.slice(0, start) + content + draft.slice(start + previous.content.length);
        return { combined, record: { content, lastUserIndex, draftPreserved: previous.draftPreserved }, draftPreserved: previous.draftPreserved };
      }
      return { error: result('draftEdited', '输入框中的行动已被手动修改，且面板选择已改变；已保留你的草稿。可用酒馆原发送按钮发送，或清空输入框后重新填入。', { draftPreserved: true }) };
    }
    const combined = draft ? draft + (/\n\s*\n$/.test(draft) ? '' : /\n$/.test(draft) ? '\n' : '\n\n') + content : content;
    return { combined, record: { content, lastUserIndex, draftPreserved: !!draft }, draftPreserved: !!draft };
  }

  function writeComposer(textarea, combined, host, onWritten) {
    if (textarea.value === combined) { onWritten(); return; }
    const owner = textarea.ownerDocument.defaultView || host;
    const setter = Object.getOwnPropertyDescriptor(owner.HTMLTextAreaElement.prototype, 'value')?.set;
    if (!setter) throw new Error('Native textarea setter unavailable');
    setter.call(textarea, combined);
    onWritten();
    textarea.dispatchEvent(new owner.Event('input', { bubbles: true }));
    textarea.dispatchEvent(new owner.Event('change', { bubbles: true }));
  }

  function pendingReason(previous, textarea, chatKey) {
    if (!previous || previous.chatKey !== chatKey) return null;
    if (previous.phase === 'preparing') return result('pending', '正在处理行动，请勿重复点击。', { hasPendingRequest: true });
    if ((previous.phase === 'requested' || previous.phase === 'staged') && textarea?.value !== '') {
      return result('pending', '上一条行动仍在酒馆发送流程或输入框中，请先等待、处理或清空它，避免重复提交。', { hasPendingRequest: true });
    }
    return null;
  }

  async function fill(text, hostWindow) {
    const content = String(text ?? '').trim();
    if (!content) return result('empty', '请先选择行动或填写其它行动。');
    const host = hostWindow || (typeof window !== 'undefined' ? window.parent : null);
    let doc;
    try { doc = host?.document; } catch (_) { /* host inaccessible */ }
    if (!doc) return result('composerUnavailable', '无法访问酒馆输入框。');
    let textarea = doc.querySelector('#send_textarea');
    const chatKey = chatIdentity(contextFor(host));
    const pending = pendingReason(states.get(host), textarea, chatKey);
    if (pending) return pending;
    // Filling is also useful offline or while a reply is streaming. Only the
    // actual editable composer is required; no send/generation route is used.
    if (!textarea) return result('composerUnavailable', '未找到酒馆输入框，请先打开聊天。');
    if (!visible(textarea, host) || disabled(textarea, host)) return result('composerDisabled', '酒馆输入框暂不可编辑，请先处理当前操作。');
    const composed = compose(content, textarea, host, chatKey);
    if (composed.error) return composed.error;
    const state = { phase: 'preparing', chatKey, startedAt: 0 };
    states.set(host, state);
    try {
      writeComposer(textarea, composed.combined, host, () => draftRecords(host).set(chatKey, composed.record));
      state.phase = 'filled';
      if (chatIdentity(contextFor(host)) !== chatKey) {
        return result('chatChanged', '填写时切换了聊天，请检查当前输入框；未触发发送。');
      }
      textarea = doc.querySelector('#send_textarea');
      textarea?.focus({ preventScroll: true });
      return result('filled', '已填入酒馆输入框，可继续修改后再发送。', { submittedToComposer: true, draftPreserved: composed.draftPreserved });
    } catch (_) {
      state.phase = 'failed';
      return result('failed', '未能完成填写，请检查酒馆输入框；未触发发送。');
    }
  }

  async function send(text, hostWindow) {
    const content = String(text ?? '').trim();
    if (!content) return result('empty', '请先选择行动或填写其它行动。');
    const host = hostWindow || (typeof window !== 'undefined' ? window.parent : null);
    let doc;
    try { doc = host?.document; } catch (_) { /* host inaccessible */ }
    if (!doc) return result('composerUnavailable', '无法访问酒馆输入框。');
    let textarea = doc.querySelector('#send_textarea');
    let button = doc.querySelector('#send_but');
    const context = contextFor(host);
    const chatKey = chatIdentity(context);
    const now = Date.now();
    const previous = states.get(host);
    const pending = pendingReason(previous, textarea, chatKey);
    if (pending) return pending;
    if (previous && previous.chatKey === chatKey && previous.phase !== 'filled' && now - previous.startedAt < cooldownMs) return result('cooldown', '已交给酒馆发送流程，请勿连续点击。');
    const blocked = blockedReason(host, textarea, button, context);
    if (blocked) return blocked;

    const composed = compose(content, textarea, host, chatKey);
    if (composed.error) return composed.error;
    const state = { phase: 'preparing', chatKey, startedAt: now };
    states.set(host, state);
    let written = false;
    let requested = false;
    try {
      writeComposer(textarea, composed.combined, host, () => {
        written = true;
        draftRecords(host).set(chatKey, composed.record);
      });
      // Input handlers may replace or disable the send element. Use the current
      // button with all the host/extension listeners intact, never a cached copy.
      textarea = doc.querySelector('#send_textarea');
      button = doc.querySelector('#send_but');
      const afterContext = contextFor(host);
      const afterInput = blockedReason(host, textarea, button, afterContext);
      if (afterInput || chatIdentity(afterContext) !== chatKey || !textarea?.value.trim()) {
        state.phase = 'staged';
        return result('submittedToComposer', '行动已填写到酒馆输入框；发送暂不可用，请在酒馆处理后使用原发送按钮。', { submittedToComposer: true, draftPreserved: composed.draftPreserved });
      }
      state.phase = 'requested';
      requested = true;
      button.click(); // Exactly one native click, including SP's capture listener.
      return result('nativeClickRequested', '已交给酒馆发送流程，数据库会按原流程处理。', {
        submittedToComposer: true, nativeClickRequested: true, draftPreserved: composed.draftPreserved,
        composerStillContainsText: !!textarea.value,
      });
    } catch (_) {
      state.phase = requested ? 'requested' : written ? 'staged' : 'failed';
      return result(written ? 'submittedToComposer' : 'failed', written
        ? '行动已保留在酒馆发送流程或输入框中，但未能确认后续处理；请查看酒馆，脚本不会自动重试。'
        : '未能填写酒馆输入框，请稍后重试。', {
        submittedToComposer: written, nativeClickRequested: requested, draftPreserved: composed.draftPreserved,
      });
    }
  }

  return Object.freeze({ send, fill });
})();

// 格式修正（纯逻辑）：收集 MVU 中主角与关系列表角色的技能、装备、道具；按行动选择器自己的解析规则（ActionRules、
// ActionItems）找出读不出来或不合规范的格式；生成发给 AI 的提示词（可由玩家编辑的条目）；解析 AI 的回答，只接受格式字段的修改，
// 并标出数值、效果名或效果文字被改动的地方，供玩家确认后再写入。
// 只有战斗中主动使用的条目按战斗格式检查；被动技能、非战斗技能、防具饰品与普通道具只检查通用的存储格式。
const CombatFormat = (() => {
  'use strict';
  const R = typeof ActionRules !== 'undefined' ? ActionRules : require('../action-picker/rules.js');
  const I = typeof ActionItems !== 'undefined' ? ActionItems : require('../action-picker/items.js');
  const obj = value => value && typeof value === 'object' && !Array.isArray(value) ? value : null;
  const text = value => typeof value === 'string' || typeof value === 'number' ? String(value).trim() : '';
  const clone = value => value === undefined ? undefined : JSON.parse(JSON.stringify(value));
  const canon = value => text(value).replace(/：/g, ':').replace(/（/g, '(').replace(/）/g, ')').replace(/[【［]/g, '[').replace(/[】］]/g, ']').replace(/／/g, '/').replace(/＋/g, '+');
  const flatten = value => typeof value === 'string' ? value : Array.isArray(value) ? value.map(flatten).join('\n')
    : obj(value) ? Object.entries(value).filter(([key]) => !key.startsWith('_')).map(([key, item]) => key + ': ' + flatten(item)).join('\n') : text(value);
  const ATTRIBUTES = ['力量', '敏捷', '体质', '智力', '精神'];
  const FUNCTIONS = ['伤害', '治疗', '控制', '增益', '减益', '功能'];
  const TIERS = { 贴身: [0, 0], 近程: [1, 2], 中程: [3, 5], 远程: [6, 10], 超距: [11, Infinity], 超视距: [11, Infinity] };
  // 技能 → 技能；装备 → 装备；背包 → 道具。
  const FIELDS = [['技能', '技能'], ['装备', '装备'], ['背包', '道具']];
  // The only fields an AI answer may change, per MVU collection.
  const EDITABLE = { 技能: ['类型', '消耗', '标签', '效果'], 装备: ['标签', '效果'], 背包: ['标签', '效果'] };
  const MOVEMENT_WORDS = /瞬移|传送|闪现|冲锋|突进|击退|击飞|拉近|拉拽|牵引|后撤|后跃|跃至|跳至|移动至|移动到|位移/;
  const UNMARKED_COST = /(?:攻击|动作)\s*:\s*\d+(?:\.\d+)?\s*[%％]?\s*(?:最大|当前)?\s*(?:HP|MP|SP)|消耗\s*:?\s*\d+(?:\.\d+)?\s*[%％]?\s*(?:点)?\s*(?:最大|当前)?\s*(?:HP|MP|SP)/i;
  const COMBAT_WORDS = /伤害|命中|攻击|猛击|打击|敌方|敌人|战斗中|回合|先手|格挡|闪避|护盾|减伤|眩晕|击退|击飞|DC/;
  // Special actions (picker “特殊行动”): zero-slot costs ("无", "无消耗", "无: 资源"), or sub-effects whose every [消耗: …] marker is zero-slot.
  // Sub-effects may also declare independent slot costs ([消耗: 动作/攻击/攻击+动作: 资源]), routed to the matching action/attack categories.
  const isZeroSlotCost = value => R.isFreeCost(canon(value));
  const freeItemEffect = skill => { const markers = skill.itemCostMarkers || String(skill.cost || '').split('；'); return markers.length > 0 && markers.every(isZeroSlotCost); };
  const markerValues = value => I.costMarkers(value);
  function checkSkillEffectCosts(value, texts, add) {
    const names = effectNames(value.效果), free = [], slotted = [], invalid = [], badRes = [];
    let unmarkedCount = 0;
    texts.forEach((textStr, index) => {
      const markers = markerValues(textStr);
      if (!markers.length) { unmarkedCount++; return; }
      const label = names[index] ? '“' + names[index] + '”' : '第' + (index + 1) + '条效果';
      const parsed = markers.map(m => R.parseCost(m));
      if (markers.some(m => /HP|MP|SP/i.test(m.replace(AMOUNT, '')))) badRes.push(label);
      if (parsed.every(p => p.free)) free.push(label);
      else if (parsed.every(p => p.declared) && parsed.some(p => p.slots.length > 0)) slotted.push(label);
      else invalid.push(label);
    });
    if (free.length && !(texts.length === 1 && isZeroSlotCost(value.消耗))) {
      add('skill-effect-free', free.join('') + '可作为特殊行动单独使用，不占用动作或攻击', 'info');
    }
    if (slotted.length) {
      add('skill-effect-slotted', slotted.join('') + '带有独立 [消耗: …]，可在行动选择器的对应动作/攻击栏单独使用', 'info');
    }
    if (invalid.length) {
      add('skill-effect-cost', invalid.join('') + '中的 [消耗: …] 没有写明“攻击”“动作”或“无”（如 [消耗: 动作: 300MP] 或 [消耗: 无: 200MP]）');
    }
    if (badRes.length) {
      add('skill-effect-resource', badRes.join('') + '中的资源消耗应写成“数字+HP/MP/SP”（如“120MP”“100MP&SP”“5%当前HP”）');
    }
    return { hasValidSubCosts: (free.length + slotted.length) > 0 && !invalid.length, unmarkedCount };
  }
  const noop = () => {};

  // Multi-value writing allowed by the rules: 主动/被动, 力量/敏捷, 伤害、控制, MP&SP, MP与SP.
  // Commas are not among them: "伤害，控制" in one tag is two tags packed together.
  const SEPARATOR = /\s*(?:[\/、&＆+]|与|和|及|或)\s*/;
  const words = value => canon(value).split(SEPARATOR).map(part => part.trim()).filter(Boolean);
  const FIELD_NAME = /^(?:关联属性|核心功能)\s*:\s*/;
  const tagWords = tag => words(canon(tag).replace(FIELD_NAME, ''));
  const allOf = (tag, list) => { const parts = tagWords(tag); return parts.length > 0 && parts.every(part => list.includes(part)); };
  // 类型 may combine 主动 and 被动 ("主动/被动"); the picker lists any type containing 主动, or not containing 被动, as active.
  function typeInfo(value) {
    const type = text(value), parts = type.split(/\s*(?:[\/／、,，&＆+|]|与|和|及)\s*/).filter(Boolean);
    return { valid: parts.length > 0 && parts.every(part => /^(?:主动|被动|主動|被動)$/.test(part)), active: /主动|主動/.test(type) || !/被动|被動/.test(type) };
  }
  // A resource amount: a number first, then one or more of HP/MP/SP ("120MP", "25%最大MP与SP", "100MP&SP").
  const AMOUNT = /\d+(?:\.\d+)?\s*[%％]?\s*(?:(?:最大|当前)\s*)?(?:HP|MP|SP)(?:\s*(?:[&＆、\/+]|与|和|及|或)\s*(?:(?:最大|当前)\s*)?(?:HP|MP|SP))*(?![A-Za-z])/gi;

  // Every skill, equipment piece and inventory item of the protagonist and of each relation-list character.
  function collect(stat) {
    const root = obj(stat) || {}, owners = [], result = [];
    if (obj(root.主角)) owners.push({ key: 'player', name: text(root.主角.姓名 || root.主角.名称) || '主角', path: ['主角'], isPlayer: true, inScene: true, source: root.主角 });
    for (const [name, value] of Object.entries(obj(root.关系列表) || {})) {
      if (obj(value)) owners.push({ key: 'relation:' + name, name, path: ['关系列表', name], isPlayer: false, inScene: value.在场 === true || value.在场 === 'true', source: value });
    }
    for (const owner of owners) for (const [field, category] of FIELDS) {
      for (const [name, value] of Object.entries(obj(owner.source[field]) || {})) {
        if (name.startsWith('_') || !obj(value)) continue;
        result.push({ id: owner.key + '|' + field + '|' + name, owner: owner.key, ownerName: owner.name, isPlayer: owner.isPlayer, inScene: owner.inScene,
          field, category, name, path: [...owner.path, field, name], value: clone(value), signature: JSON.stringify(value) });
      }
    }
    return result;
  }

  const combatTag = tag => {
    const value = canon(tag);
    return allOf(value, ATTRIBUTES) || allOf(value, FUNCTIONS) || /^(?:有效距离|范围|目标类型|轨迹|軌跡|威力|攻击|防御)\s*:/.test(value)
      || /^(?:单体|自身|点位|作用点|坐标点|环境)(?:\([^)]*\))*$/.test(value) || /^(?:贴身|近程|中程|远程|超视距|超距)\s*\(\s*\d+\s*\)(?:\s*\([^()]*\))*$/.test(value);
  };
  function tagList(raw, add) {
    if (raw == null) return [];
    if (typeof raw === 'string') { add('tags-string', '标签应为逐项列出的数组，而不是一整段文字'); return R.normalizeTags(raw); }
    if (!Array.isArray(raw)) { add('tags-type', '标签应为数组'); return []; }
    for (const tag of raw) {
      if (typeof tag !== 'string') { add('tags-type', '标签中有不是文字的项'); continue; }
      const parts = R.normalizeTags(tag);
      // "[智力][单体]" or "智力，单体" in one item; prose such as an inscription with a comma is left alone.
      if (/^\s*[\[【［]/.test(tag) || parts.length > 1 && parts.every(combatTag)) add('tags-packed', '标签应每项一个、不带方括号（如“有效距离: 中程(3)”）');
      if (combatTag(tag) && /[：（）／＋]/.test(tag)) add('tags-fullwidth', '战斗标签中有全角冒号或括号，应改为半角（如“有效距离: 中程(3)”）', 'warn');
    }
    return R.normalizeTags(raw);
  }
  function effectTexts(raw, add) {
    if (raw == null || obj(raw) && !Object.keys(raw).length) return [];
    if (typeof raw === 'string') { if (raw.trim()) add('effects-string', '效果应为“效果名: 效果”的键值对，而不是一整段文字'); return raw.trim() ? [raw] : []; }
    if (Array.isArray(raw)) { add('effects-array', '效果应为“效果名: 效果”的键值对，而不是列表'); return raw.map(flatten); }
    if (!obj(raw)) { add('effects-type', '效果应为“效果名: 效果”的键值对'); return []; }
    const texts = [];
    for (const [key, value] of Object.entries(raw)) {
      if (key.startsWith('_')) continue;
      if (typeof value !== 'string') add('effects-nested', '每条效果的内容应为一段文字，不要再嵌套');
      texts.push(flatten(value));
    }
    return texts;
  }
  // Effect names in the same order as effectTexts (empty when the effects are not keyed).
  const effectNames = raw => obj(raw) ? Object.keys(raw).filter(key => !key.startsWith('_')) : effectTexts(raw, noop).map(() => '');
  // A malformed [位移] marker is always reported. A missing one only when no effect of the entry declares movement:
  // other effects often just mention the declared movement ("冲锋途中免疫恐惧"). checked(i) limits it to combat texts.
  function checkMovement(texts, names, add, checked) {
    let declared = false;
    for (const value of texts) {
      const source = canon(value), markers = source.match(/\[\s*位移\s*:[^\]]*\]/g) || [];
      if (markers.some(marker => !/^\[\s*位移\s*:\s*\d+\s*\]$/.test(marker)) || !markers.length && /\(\s*位移\s*:/.test(source)) add('move-malformed', '位移标记应写成 [位移: X]，X 为整数');
      const trajMarkers = source.match(/\[\s*(?:轨迹|軌跡)\s*:[^\]]*\]/g) || [];
      for (const tm of trajMarkers) {
        const inner = tm.replace(/^\[\s*(?:轨迹|軌跡)\s*:\s*|\s*\]$/g, '');
        const parsed = R.parseTrajectoryPart ? R.parseTrajectoryPart(inner) : null;
        if (parsed && parsed.mode === 'invalid') add('traj-inline-malformed', '效果内轨迹标记格式有误：' + tm + '（仅支持 [轨迹: 自由]、[轨迹: 自由(Y)]、[轨迹: 无] 或 [轨迹: 直线]）');
      }
      if (markers.length) declared = true;
    }
    if (declared) return;
    const suspects = texts.map((value, index) => checked(index) && MOVEMENT_WORDS.test(canon(value)) ? names[index] ?? '' : null).filter(name => name !== null);
    const named = suspects.filter(Boolean);
    if (suspects.length) add('move-missing', (named.length ? '“' + named.join('”“') + '”' : '') + '疑似位移效果，但整个条目都没有写 [位移: X]', 'warn');
  }
  // Target, range and area problems exactly as the picker reports them when the skill is chosen.
  function checkTargets(tags, effects, cost, add, label = '') {
    const parsed = R.parseSkill({ tags, cost: text(cost), effects });
    for (const target of parsed.targets) for (const note of target.notes) {
      if (/目标类型待补充/.test(note)) add('target-missing', label + '缺少目标类型（单体/自身/范围: …）');
      else if (/目标类型未识别/.test(note)) add('target-unknown', label + '目标类型无法识别：“' + target.label + '”');
      else if (/项数/.test(note)) add('count-mismatch', label + '目标类型与有效距离的项数不一致');
      else if (/有效距离待补充/.test(note)) add('range-missing', label + '缺少有效距离（如“有效距离: 中程(3)”）');
      else if (/范围大小/.test(note)) add('area-size', label + '范围缺少大小（如“范围: 近程(2)+圆(敌方)”）');
      else if (/范围形状/.test(note)) add('area-shape', label + '范围缺少形状（圆/扇/锥/线/环）');
      else if (/轨迹写法未识别|不含长度上限/.test(note)) add('traj-invalid', label + note);
      else if (/轨迹项数/.test(note)) add('traj-count-mismatch', label + note);
      else if (/自由轨迹上限/.test(note)) add('traj-cap-small', label + note, 'warn');
    }
    if (parsed.targetEffectError) add('mapping', label + parsed.targetEffectError);
  }
  function checkTiers(tags, add) {
    for (const tag of tags) {
      const source = canon(tag);
      for (const match of source.matchAll(/(贴身|近程|中程|远程|超视距|超距)\s*\(\s*(\d+)\s*\)/g)) {
        const [low, high] = TIERS[match[1]], value = Number(match[2]);
        if (value < low || value > high) add('tier-mismatch', '“' + match[0] + '”的层次与数值不符（' + match[1] + '为 ' + (high === Infinity ? low + ' 以上' : low === high ? low : low + '～' + high) + '）', 'warn');
      }
      if (/^有效距离\s*:/.test(source) && source.replace(/^有效距离\s*:\s*/, '').split('/').some(part => /^\s*\d+(?:\.\d+)?\s*$/.test(part))) add('range-format', '有效距离应写成“层次(X)”（如“中程(3)”）', 'warn');
    }
  }
  const projected = (item, value) => ({ id: item.id, name: item.name, type: text(value.类型), cost: text(value.消耗),
    tags: Array.isArray(value.标签) ? value.标签.map(text).filter(Boolean) : typeof value.标签 === 'string' ? [value.标签] : [],
    effects: obj(value.效果) ? clone(value.效果) : text(value.效果), description: text(value.描述), quality: text(value.品质),
    quantity: value.数量 == null || value.数量 === '' ? null : Number(value.数量), raw: clone(value) });

  const isTargetTag = tag => /^目标类型\s*:/.test(canon(tag)) || R.parseSkill({ tags: [tag], cost: '' }).targets.some(target => target.kind !== 'manual');
  // Combat use shows in the entry itself: target, range or power tags, a combat function, an attack cost,
  // [位移]/[消耗] markers, or a weapon. Armour, rings and other passive bonuses need no combat format.
  function combatSignal(item, value, tags, texts) {
    if (tags.some(tag => isTargetTag(tag) || /^(?:有效距离|威力)\s*:/.test(canon(tag)))) return true;
    if (tags.some(tag => allOf(tag, FUNCTIONS) && tagWords(tag).some(word => word !== '功能'))) return true;
    if (texts.some(value => /\[\s*(?:位移|消耗)\s*:/.test(canon(value)))) return true;
    if (item.field === '技能') return /攻击|攻擊/.test(canon(value.消耗));
    return I.isWeapon(projected(item, value));
  }
  // Whether the combat format applies. mode: 'combat' or 'plain' when the player chose; otherwise decided from the entry.
  // A purely passive skill never needs it (the picker does not list passive skills).
  function usage(item, value = item.value, mode) {
    if (item.field === '技能' && !typeInfo(value.类型).active) return { combat: false, auto: false, forced: false, passive: true };
    const auto = combatSignal(item, value, tagList(value.标签, noop), effectTexts(value.效果, noop));
    const forced = mode === 'combat' || mode === 'plain';
    return { combat: forced ? mode === 'combat' : auto, auto, forced, passive: false };
  }

  // Returns [{code, text, level}] where level is 'error' (the picker cannot read it), 'warn' (worth a look)
  // or 'info' (a note that is not a problem).
  function inspect(item, value = item.value, mode) {
    const issues = [];
    const add = (code, message, level = 'error') => { if (!issues.some(issue => issue.code === code)) issues.push({ code, text: message, level }); };
    const tags = tagList(value.标签, add), texts = effectTexts(value.效果, add), { combat } = usage(item, value, mode);
    if (item.field === '技能') {
      const type = typeInfo(value.类型);
      if (!type.valid) add('type', '类型应为“主动”“被动”或“主动/被动”', 'warn');
      checkMovement(texts, effectNames(value.效果), add, () => combat);
      const subCostInfo = type.active ? checkSkillEffectCosts(value, texts, add) : { hasValidSubCosts: false, unmarkedCount: texts.length };
      if (combat && type.active) {
        const cost = canon(value.消耗);
        const subCoversActive = subCostInfo.hasValidSubCosts && (subCostInfo.unmarkedCount === 0 || /被动|被動/.test(text(value.类型)));
        if (!cost) {
          if (!subCoversActive) add('cost-missing', '主动技能缺少消耗（如“动作: 120MP”）');
        } else if (isZeroSlotCost(cost)) {
          if (/HP|MP|SP/i.test(cost.replace(AMOUNT, ''))) add('cost-resource', '资源消耗应写成“数字+HP/MP/SP”（如“120MP”“100MP&SP”“5%当前HP”）');
          if (!subCoversActive) add('cost-free', '不占用动作与攻击槽位：在行动选择器的“特殊行动”中使用', 'info');
        } else {
          if (!R.parseCost(cost).slots.length) add('cost-slot', '消耗没有写明“攻击”“动作”或“无”');
          if (/HP|MP|SP/i.test(cost.replace(AMOUNT, ''))) add('cost-resource', '资源消耗应写成“数字+HP/MP/SP”（如“120MP”“100MP&SP”“5%当前HP”）');
        }
        checkTargets(tags, value.效果, value.消耗, add);
        if (!tags.some(tag => allOf(tag, ATTRIBUTES))) add('attr-missing', '缺少关联属性标签（力量/敏捷/体质/智力/精神）');
        if (!tags.some(tag => allOf(tag, FUNCTIONS))) add('func-missing', '缺少核心功能标签（伤害/治疗/控制/增益/减益/功能）');
        if (tags.some(tag => allOf(tag, FUNCTIONS) && tagWords(tag).includes('伤害')) && !tags.some(tag => /^威力\s*:/.test(canon(tag)))) add('power-missing', '伤害技能缺少威力标签（如“威力: 300”）');
      } else if (!combat && type.active && !mode && COMBAT_WORDS.test(texts.join('\n') + text(value.描述))) {
        add('maybe-combat', '没有目标类型、有效距离等战斗标签，按非战斗技能只检查通用格式；如要在战斗中使用，可在“补充说明”里勾选“按战斗格式检查”', 'info');
      }
      checkTiers(tags, add);
    } else {
      const entry = projected(item, value), profile = item.field === '装备' ? { equipment: [entry], inventory: [] } : { equipment: [], inventory: [entry] };
      // Only effects used actively in combat ([消耗: …]) need [位移: X].
      checkMovement(texts, effectNames(value.效果), add, index => combat && /\[\s*消耗\s*:/.test(canon(texts[index])));
      if (combat) {
        if (item.field === '装备' && I.diagnostics(profile).length) add('weapon-range', '武器缺少普通攻击的有效距离（如“有效距离: 贴身(0)”）');
        const skills = I.activeSkills(profile);
        for (const skill of skills) {
          const label = '“' + skill.itemEffectName + '”';
          // [消耗: 无] effects are special actions: no slot, and no target tags required (the DLC asks for them only for attack/action effects).
          if (freeItemEffect(skill)) {
            if ((skill.itemCostMarkers || []).some(m => /HP|MP|SP/i.test(canon(m).replace(AMOUNT, '')))) add('item-cost-resource', label + '中的资源消耗应写成“数字+HP/MP/SP”');
            add('item-cost-free', label + '不占用动作或攻击槽位，在行动选择器的“特殊行动”中使用', 'info');
            continue;
          }
          if (!skill.itemSlots.length) add('item-cost-slot', label + '的 [消耗: …] 没有写明“攻击”“动作”或“无”');
          if (skill.itemTargetError) add('item-target', label + '：' + skill.itemTargetError);
          else if (!skill.itemTargetChoices && !skill.itemEffectMapping) checkTargets(skill.tags, skill.effects, skill.cost, add, label);
        }
        if (mode === 'combat' && !skills.length && !I.isWeapon(entry)) add('item-active-missing', '已设为按战斗格式检查，但效果里没有战斗中主动使用的标记 [消耗: 攻击/动作: …]');
      }
      if (mode !== 'plain' && texts.some(value => !/\[\s*消耗\s*:/.test(canon(value)) && UNMARKED_COST.test(canon(value)))) add('item-cost-unmarked', '疑似战斗中主动使用的效果；若是，消耗应写成 [消耗: 攻击/动作: …]', 'warn');
      checkTiers(tags, add);
    }
    return issues;
  }
  const hasErrors = issues => issues.some(issue => issue.level === 'error');
  const hasProblems = issues => issues.some(issue => issue.level !== 'info');

  const RULES = `【存储格式（所有条目）】
- 标签：字符串数组，每项一个标签，不带方括号；冒号、括号、斜杠、加号一律用半角。例：["智力","单体","有效距离: 中程(3)","伤害","威力: 300"]、["范围: 中程(4)+扇(敌方)"]。
- 效果：对象 {"效果名": "效果文字", …}，每条效果一个键，值为一段文字。
- 技能类型：主动、被动，或兼具两者的“主动/被动”。

【战斗与非战斗】
- 只有战斗中主动使用的条目（战斗技能、武器、效果里带 [消耗: …] 的装备与道具）才需要下面的战斗格式。被动技能、防具与饰品的被动加成、照明/清洁/变形/侦察等非战斗技能、日常用品与材料只需符合存储格式，不要给它们补目标类型、有效距离、消耗、威力等战斗标签。被动技能（类型只有“被动”）也不需要关联属性，原文没写时不要补。
- 多重写法是合规的，保持原样：类型“主动/被动”；关联属性“力量/敏捷”；核心功能“伤害/控制”；消耗“攻击/动作: …”“100MP&SP”“25%最大MP与SP”；多目标“单体/范围: …”与“有效距离: 中程(3)/远程(6)”。
- 消耗类别中的“攻击/动作”“攻击或动作”表示任选其中一类；“攻击+动作”“攻击&动作”“攻击和动作”“攻击与动作”表示同时消耗两类。攻击与动作的顺序交换含义相同，保持原文的二选一或同时消耗语义，禁止在这两种含义之间转换。冒号后的 MP/SP、MP&SP 等资源写法不改变行动类别的消耗方式。
- 不占用攻击与动作槽位的特殊行动：技能消耗可写“无”“无: 无”或“无: 资源”（如“无: 1600MP”），技能、装备与道具的效果里可写 [消耗: 无]、[消耗: 无: 无] 或 [消耗: 无: 资源]。这是合规写法，保持原样，不要改成“攻击/动作: …”。
- 技能中可独立主动触发的子效果，可在该效果文字内写 [消耗: 无]、[消耗: 无: 资源] 或 [消耗: 攻击/动作/攻击+动作: 资源]，保持原样；若主动消耗均已在各子效果内单独标明，技能顶层“消耗”写“无”或“无消耗”均合规。

【战斗技能】
- 含主动效果的技能（类型为主动或主动/被动）必须标明消耗（写在顶层“消耗”字段或各主动子效果的 [消耗: …] 内），写成“攻击: 资源”“动作: 资源”“攻击/动作: 资源”“攻击+动作: 资源”或“无: 资源”（完全无消耗写“无”），资源为数字在前的 HP/MP/SP（及可选附加状态层数等），可用“+”“&”“与”组合。例：“动作: 120MP”“攻击: 30SP”“动作: 200MP+50SP”“攻击+动作: 4800MP+3层[命运乱流]状态”“无: 1600MP”。原文已合规标明的，保持原样。
- 标签：关联属性(必选：力量/敏捷/体质/智力/精神)；目标类型(必选：单体、自身、范围: 层次(X)+形状(目标筛选))；有效距离(通常必选：有效距离: 层次(X)；只有一个目标且目标类型为自身时可不写，原文没写时不要补)；核心功能(必选：伤害/治疗/控制/增益/减益/功能)；威力(伤害技能必选：威力: 数值)；特性与可选机制照原样保留。
- 范围：形状为 圆/扇/线/环/锥；目标筛选为 敌方(默认)/友方/环境/所有。例：“范围: 中程(4)+扇(敌方)”。以自身为中心释放的范围技能，有效距离为“贴身(0)”。
- 单体可带筛选，如“单体(敌方)”“单体(友方)”。
- 召唤效果的目标类型一般写“单体”，只表示生效点（召唤物出现的位置），不必纠结召唤物本身算不算目标。
- 效果内的特殊标记用半角方括号：[位移: X]、[消耗: 攻击/动作: …]。

【位移效果】
- 位移效果的文字内必须含 [位移: X]，X 为非负整数，表示该效果允许每个生效单位移动的最大距离，例：“突进: [位移: 3] 向目标方向冲锋……”。
- 同一技能有多条位移效果时，每条分别写 [位移: X]。X 只能取原文写明的距离；原文没写距离时不要编造。

【战斗用装备与道具】
- 武器必须有“有效距离: 层次(X)”标签（普通攻击的射程）；“范围: …”仅当武器本身能范围攻击时才加。
- 装备/道具有需要在战斗中主动使用的攻击或动作效果时：标签中写目标类型与有效距离，并在该效果的文字内写明 [消耗: 攻击/动作: 资源]（如 [消耗: 动作: 300MP]）。没有主动效果时不要添加这些。

【多效果的目标与有效距离】
- 针对不同独立目标的效果分条描述；目标类型与有效距离按独立目标首次出现的顺序同步列项，记为“目标类型1/目标类型2”和“有效距离: 层次A(X)/层次B(Y)”，逐项对应；不同目标即使类型、距离相同也不得合并。
- 武器有额外主动效果时，第一项对应普通攻击（无范围写单体），后续项对应效果中的独立目标。

【轨迹标签（仅二维战场可选）】
- 仅需要非直线轨迹时书写“轨迹: 自由”、“轨迹: 自由(Y)”或“轨迹: 无”；省略默认按直线结算（自身/贴身(0)默认无轨迹）。
- 多目标存在非直线项时按目标顺序写“轨迹: 直线/自由(6)/无”，与目标类型、有效距离逐项对应。
- 仅允许自由轨迹的位移在效果文字的 [位移: X] 后紧邻写 [轨迹: 自由] 或 [轨迹: 自由(Y)]（Y 为不小于 ⌊√2·X⌋ 的整数）。

【距离层次】贴身(0)；近程(1～2)；中程(3～5)；远程(6～10)；超距/超视距(11 以上)。层次文字必须与括号中的数值一致。`;

  // The prompt is a list of entries, like preset prompts: the player can switch, edit, reorder, add, import and export them.
  // {{条目}} is replaced by the entries to fix; without it the entries go last as a user message.
  // An entry's mode limits it to one fix mode: 'strict' (only what the entry states) or 'lenient' (missing parts may be guessed).
  const PLACEHOLDER = '{{条目}}';
  const ROLES = ['system', 'user', 'assistant'];
  const FIX_MODES = ['strict', 'lenient'];
  const PROMPTS = [
    { id: 'role', name: '身份与任务', role: 'system', enabled: true, content: '你是《命定之诗与黄昏之歌》“更复杂与全面的战斗协议”的数据格式校对员，负责把技能、装备、道具的 MVU 变量改成规范格式，让战斗系统与状态栏能正确读取。' },
    { id: 'limits', name: '修改原则', role: 'system', enabled: true, content: `【只改格式，不改内容】
1. 只允许修改：技能的“类型”“消耗”“标签”“效果”；装备与道具的“标签”“效果”。名称、品质、描述、数量、位置一律不改，也不要输出。
2. 不得改变原文已写明的数值、效果含义、作用对象与机制；不得新增效果或机制；效果名保持原样，只有需要把针对不同目标的效果分条时才可拆分。
3. 已经符合规范的条目，status 设为 "unchanged"，不输出 entry。
4. 条目的“格式要求”为“仅存储格式”时，只整理存储格式，不要为它补充目标类型、有效距离、消耗、威力、[位移]、[消耗] 等战斗标签或标记。
5. 条目带有“玩家说明”时，先据此理解玩家遇到的问题与预期结果；玩家明确要求的修改可以照做，但仍只能改可修改的字段，并在 notes 写明依据玩家说明改了什么。` },
    { id: 'strict', name: '严格模式', role: 'system', enabled: true, mode: 'strict', content: `【严格模式】缺少的必填项只能依据该条目自身写明的效果、描述与类型推断（例如效果写明“近身挥砍”可推断“有效距离: 贴身(0)”），不得新增原文没有的数值；推断不出时不要编造，相应部分保持原样，status 设为 "uncertain"，并在 notes 写明缺什么。` },
    { id: 'lenient', name: '宽容模式', role: 'system', enabled: true, mode: 'lenient', content: `【宽容模式】缺少的必填项（目标类型、有效距离、范围大小与形状、关联属性、核心功能、威力、位移距离、消耗的攻击/动作类别等）原文没写明时，根据效果描述、名称、类型与同类技能的常见设定，推测最合理的值补全，不要因为信息不足而放弃；只有完全无法判断时才把 status 设为 "uncertain"。
- 推测补全的每一项都要在 notes 中写明，格式为“推测：有效距离: 中程(4)（依据：……）”。
- 原文已写明的数值、效果含义与机制仍不得改动；“仅存储格式”的条目仍不补战斗标签。` },
    { id: 'rules', name: '格式规则', role: 'system', enabled: true, content: RULES },
    { id: 'output', name: '输出格式', role: 'system', enabled: true, content: `【输出】只输出一个 JSON 对象，不要输出解释、思考过程或代码块标记：
{"results":[{"id":"原样返回的 id","status":"fixed 或 unchanged 或 uncertain","entry":{"只放需要修改的字段":"该字段修改后的完整值"},"notes":"一句话说明改了什么或还缺什么"}]}` },
    { id: 'entries', name: '待修正条目', role: 'user', enabled: true, content: '请按规则修正以下条目的格式，只输出 JSON。“格式要求”说明条目是否按战斗格式处理，“检查发现的问题”是本地检查的结果，“玩家说明”是玩家补充的问题描述（可能没有）：\n' + PLACEHOLDER },
  ];
  const defaultPrompts = () => clone(PROMPTS);

  // Accepts an exported prompt file ({entries: […]}), a bare list, or a list under "prompts".
  function readPrompts(value) {
    const list = Array.isArray(value) ? value : Array.isArray(value?.entries) ? value.entries : Array.isArray(value?.prompts) ? value.prompts : null;
    if (!list) throw new Error('文件里没有提示词条目');
    if (!list.length) throw new Error('文件里的提示词条目是空的');
    if (list.length > 60) throw new Error('提示词条目过多（最多 60 条）');
    const roleOf = role => ({ 系统: 'system', 用户: 'user', 助手: 'assistant', AI: 'assistant' })[role] || (ROLES.includes(role) ? role : 'system');
    const ids = new Set();
    return list.map((entry, index) => {
      if (!obj(entry)) throw new Error('第 ' + (index + 1) + ' 个条目格式不对');
      const content = typeof entry.content === 'string' ? entry.content : typeof entry.内容 === 'string' ? entry.内容 : null;
      if (content === null) throw new Error('第 ' + (index + 1) + ' 个条目没有内容（content）');
      let id = text(entry.id || entry.identifier) || 'custom-' + (index + 1);
      while (ids.has(id)) id += '-' + (index + 1);
      ids.add(id);
      const mode = ({ 严格: 'strict', 严格模式: 'strict', 仅严格模式: 'strict', 宽容: 'lenient', 宽容模式: 'lenient', 仅宽容模式: 'lenient' })[text(entry.mode || entry.模式)] || text(entry.mode);
      const result = { id, name: text(entry.name || entry.名称) || '条目 ' + (index + 1), role: roleOf(text(entry.role || entry.角色)), enabled: entry.enabled !== false && entry.启用 !== false, content: content.slice(0, 100000) };
      return FIX_MODES.includes(mode) ? { ...result, mode } : result;
    });
  }

  function issueTexts(item, mode) { return inspect(item, item.value, mode).filter(issue => issue.level !== 'info').map(issue => issue.text); }
  // The data sent for each entry: its current fields, how it is used, the local findings and the player's own notes.
  function payload(items, { notes = {}, modes = {} } = {}) {
    return items.map(item => {
      const value = item.value, current = {}, mode = modes[item.id], use = usage(item, value, mode), note = obj(notes[item.id]) || {};
      for (const key of ['品质', '类型', '消耗', '标签', '效果', '描述']) if (value[key] !== undefined && (key !== '消耗' || item.field === '技能')) current[key] = value[key];
      const entry = { id: item.id, 类别: item.category, 名称: item.name, 格式要求: (use.combat ? '战斗格式' : '仅存储格式') + (use.forced ? '（玩家指定）' : ''),
        可修改字段: EDITABLE[item.field], 当前数据: current, 检查发现的问题: issueTexts(item, mode) };
      const said = {};
      for (const [key, label] of [['problem', '遇到的问题'], ['expected', '预期结果'], ['actual', '实际结果']]) if (text(note[key])) said[label] = text(note[key]);
      if (Object.keys(said).length) entry.玩家说明 = said;
      return entry;
    });
  }
  // Whether a prompt entry goes out in the given fix mode.
  const sentIn = (entry, fixMode) => !FIX_MODES.includes(entry?.mode) || entry.mode === fixMode;
  // Enabled prompt entries of the fix mode in order, {{条目}} filled in; neighbouring entries of the same role go out as one message.
  function buildMessages(items, { prompts = PROMPTS, notes, modes, fixMode = 'strict' } = {}) {
    const data = JSON.stringify(payload(items, { notes, modes }), null, 1);
    const enabled = prompts.filter(entry => entry && entry.enabled !== false && typeof entry.content === 'string' && sentIn(entry, fixMode));
    const list = enabled.map(entry => ({ role: ROLES.includes(entry.role) ? entry.role : 'system', content: entry.content.split(PLACEHOLDER).join(data) }));
    if (!enabled.some(entry => entry.content.includes(PLACEHOLDER))) list.push({ role: 'user', content: data });
    const messages = [];
    for (const message of list) {
      if (!message.content.trim()) continue;
      const last = messages.at(-1);
      if (last && last.role === message.role) last.content += '\n\n' + message.content; else messages.push({ ...message });
    }
    return messages;
  }

  // Accepts a bare JSON object, one wrapped in a code fence, or one surrounded by other text.
  function parseResponse(content) {
    const source = String(content || '').replace(/```(?:json)?/gi, '').trim();
    const start = source.indexOf('{'), end = source.lastIndexOf('}');
    if (start < 0 || end <= start) throw new Error('AI 没有返回 JSON');
    const body = source.slice(start, end + 1);
    let parsed;
    try { parsed = JSON.parse(body); } catch (_) {
      try { parsed = JSON.parse(body.replace(/,\s*([}\]])/g, '$1')); } catch (error) { throw new Error('AI 返回的 JSON 无法解析：' + error.message); }
    }
    const results = Array.isArray(parsed.results) ? parsed.results : Array.isArray(parsed) ? parsed : [];
    return results.filter(result => obj(result) && typeof result.id === 'string');
  }

  const textsOf = value => typeof value === 'string' ? [value] : Array.isArray(value) ? value.flatMap(textsOf) : obj(value) ? Object.values(value).flatMap(textsOf) : [];
  const numbers = value => new Set(textsOf(value).join('\n').match(/\d+(?:\.\d+)?/g) || []);
  const plain = value => canon(value).replace(/\[\s*(?:位移|消耗)\s*:[^\]]*\]/g, '').replace(/[\s\p{P}\p{S}]/gu, '');
  // Share of the original effect text (markers and punctuation aside) that survives, in order.
  function kept(before, after) {
    const a = plain(before), b = plain(after);
    if (!a) return 1;
    if (a.length * b.length > 400000) return b.includes(a) ? 1 : 0;
    let previous = new Array(b.length + 1).fill(0);
    for (let i = 1; i <= a.length; i++) {
      const row = [0];
      for (let j = 1; j <= b.length; j++) row[j] = a[i - 1] === b[j - 1] ? previous[j - 1] + 1 : Math.max(previous[j], row[j - 1]);
      previous = row;
    }
    return previous[b.length] / a.length;
  }
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

  // Applies an AI answer to one entry. Only the editable fields of that collection change; everything else is copied.
  // A lenient answer may contain guesses, so it is never ticked for writing by itself ("fine" says it passed every check).
  function review(item, result, mode, { lenient = false } = {}) {
    const before = item.value, after = clone(before), warnings = [], ignored = [];
    const status = !result ? 'missing' : ['fixed', 'unchanged', 'uncertain'].includes(result.status) ? result.status : 'fixed';
    const entry = obj(result?.entry) || {};
    for (const [field, value] of Object.entries(entry)) {
      if (!EDITABLE[item.field].includes(field)) { ignored.push(field); continue; }
      if (field === '类型') {
        if (typeof value === 'string' && typeInfo(value).valid) after.类型 = value.trim(); else warnings.push('类型只能是“主动”“被动”或“主动/被动”，已保持原样');
      } else if (field === '消耗') {
        if (typeof value === 'string') after.消耗 = value.trim(); else warnings.push('消耗不是文字，已保持原样');
      } else if (field === '标签') {
        if (Array.isArray(value) && value.every(tag => typeof tag === 'string')) after.标签 = [...new Set(value.map(tag => tag.trim()).filter(Boolean))];
        else warnings.push('标签不是文字数组，已保持原样');
      } else if (field === '效果') {
        if (obj(value) && Object.values(value).every(detail => typeof detail === 'string') && Object.keys(value).length) after.效果 = Object.fromEntries(Object.entries(value).map(([key, detail]) => [key.trim(), detail.trim()]));
        else warnings.push('效果不是“效果名: 效果”的键值对，已保持原样');
      }
    }
    if (ignored.length) warnings.push('已忽略 AI 对“' + ignored.join('、') + '”的修改（只允许修改格式字段）');
    const changes = EDITABLE[item.field].filter(field => !same(before[field], after[field])).map(field => ({ field, before: before[field], after: after[field] }));
    if (changes.length) {
      const fields = EDITABLE[item.field], oldNumbers = numbers(fields.map(field => before[field])), newNumbers = numbers(fields.map(field => after[field]));
      const added = [...newNumbers].filter(value => !oldNumbers.has(value)), removed = [...oldNumbers].filter(value => !newNumbers.has(value));
      if (added.length) warnings.push('出现了原文没有的数值：' + added.join('、') + '，请核对');
      if (removed.length) warnings.push('原有数值不见了：' + removed.join('、') + '，请核对');
      const oldEffects = obj(before.效果), newEffects = obj(after.效果);
      if (oldEffects && newEffects && !same(oldEffects, newEffects)) {
        const dropped = Object.keys(oldEffects).filter(key => !key.startsWith('_') && !(key in newEffects));
        const created = Object.keys(newEffects).filter(key => !(key in oldEffects));
        if (dropped.length) warnings.push('删除或改名了效果：' + dropped.join('、'));
        if (created.length) warnings.push('新增或改名了效果：' + created.join('、'));
        const rewritten = Object.keys(oldEffects).filter(key => key in newEffects && kept(oldEffects[key], newEffects[key]) < .85);
        if (rewritten.length) warnings.push('效果文字改动较大：' + rewritten.join('、'));
      } else if (typeof before.效果 === 'string' && newEffects && kept(before.效果, flatten(newEffects)) < .85) warnings.push('效果文字改动较大');
      if (typeInfo(before.类型).valid && !same(before.类型, after.类型)) warnings.push('类型由“' + text(before.类型) + '”改成了“' + text(after.类型) + '”，请核对');
      if (!mode && !usage(item, before).combat && usage(item, after).combat) warnings.push('AI 给无需战斗格式的条目加上了战斗标签或标记，请确认这个条目确实要在战斗中主动使用');
      // A passive skill needs no 关联属性, 目标类型 or 有效距离 (world book: required for active skills only).
      if (usage(item, before).passive && usage(item, after).passive) {
        const had = new Set(tagList(before.标签, noop).map(canon));
        const added = tagList(after.标签, noop).filter(tag => !had.has(canon(tag)) && (allOf(tag, ATTRIBUTES) || isTargetTag(tag) || /^有效距离\s*:/.test(canon(tag))));
        if (added.length) warnings.push('被动技能不需要关联属性、目标类型与有效距离，AI 加上了：' + added.join('、') + '，请核对');
      }
    }
    const remaining = inspect(item, after, mode);
    const fine = changes.length > 0 && !warnings.length && status !== 'uncertain' && !hasErrors(remaining);
    return { id: item.id, status, notes: text(result?.notes), after, changes, warnings, remaining, fine, lenient, accept: fine && !lenient };
  }

  return { collect, inspect, usage, hasErrors, hasProblems, payload, buildMessages, sentIn, readPrompts, defaultPrompts, parseResponse, review, EDITABLE, RULES, PLACEHOLDER, FIX_MODES };
})();
// 行动选择器“格式修正”：标题栏扳手按钮与修正面板（可拖动标题栏移动，双击复位）。
// 检查技能、装备、道具的格式 → 选中的条目交给 AI 修正 → 逐条对比修改前后 → 玩家确认后写入当前楼层的 MVU 变量；
// 写入前保留原值，可撤销上次写入。战斗中使用的条目按战斗格式检查，非战斗条目只检查通用的存储格式。
// 列表按角色分组（可折叠），可按技能/装备/道具分栏、搜索；每个条目有默认折叠的“补充说明”，填写的问题与预期会一并发给 AI。
// 发给 AI 的提示词由可编辑的条目组成（开关、编辑、排序、新建、导入、导出），发送前可预览，修正后可查看原始回复。
// 修正分两种模式：严格模式（默认）只按条目写明的内容整理；宽容模式让 AI 按效果推测补全缺少的标签，结果不自动勾选。
// AI 有两种请求方式：
// - 外部 AI 接口：OpenAI 兼容的自定义地址、密钥与模型，经酒馆后端转发（与“工作流助手”相同）；
// - 酒馆当前 API：用酒馆助手的 generateRaw 走酒馆正在连接的 API 与模型，只发送提示词条目与所选条目。
// 请求方式、接口、提示词、补充说明与面板位置只保存在本设备浏览器（localStorage），不写进脚本数据，不会随脚本导出。
function createFormatFixer({ host, doc, shadow, bar, before, getMessageId, onWritten, onOpen }) {
  const make = (tag, cls, text) => { const node = doc.createElement(tag); if (cls) node.className = cls; if (text !== undefined) node.textContent = text; return node; };
  const API_KEY = 'dlc-format-fixer-api', UNDO_KEY = 'dlc-format-fixer-undo', NOTES_KEY = 'dlc-format-fixer-notes', PROMPTS_KEY = 'dlc-format-fixer-prompts', POSITION_KEY = 'dlc-format-fixer-position', BATCH = 5;
  const PLACEHOLDER = CombatFormat.PLACEHOLDER, ROLE_LABEL = { system: '系统', user: '用户', assistant: 'AI' };
  const FIX_LABEL = { strict: '严格模式', lenient: '宽容模式' }, SEND_LABEL = { all: '两种模式都发送', strict: '仅严格模式', lenient: '仅宽容模式' };
  const clone = value => value === undefined ? undefined : JSON.parse(JSON.stringify(value));
  const storage = (() => { try { return host.localStorage; } catch (_) { return null; } })();
  const load = (key, fallback) => { try { const value = JSON.parse(storage?.getItem(key) || 'null'); return value ?? fallback; } catch (_) { return fallback; } };
  const save = (key, value) => { try { if (value == null) storage?.removeItem(key); else storage?.setItem(key, JSON.stringify(value)); } catch (_) { /* private mode */ } };
  const scopes = () => [window, host, window.TavernHelper, host.TavernHelper].filter(Boolean);
  const method = name => { for (const scope of scopes()) { try { if (typeof scope[name] === 'function') return scope[name].bind(scope); } catch (_) { /* cross-origin */ } } return null; };
  const mvu = () => { for (const scope of [window, host]) { try { if (scope.Mvu && typeof scope.Mvu.getMvuData === 'function') return scope.Mvu; } catch (_) { /* cross-origin */ } } return null; };
  const context = () => { try { return host.SillyTavern?.getContext?.() || null; } catch (_) { return null; } };
  const chatId = () => { const ctx = context(); try { return String(ctx?.getCurrentChatId?.() ?? ctx?.chatId ?? ''); } catch (_) { return ''; } };
  function lastMessageId() {
    const get = method('getLastMessageId');
    try { const id = get?.(); if (Number.isInteger(id)) return id; } catch (_) { /* fall back to the chat array */ }
    const chat = context()?.chat;
    return Array.isArray(chat) ? chat.length - 1 : null;
  }
  const getPath = (root, path) => path.reduce((node, key) => node && typeof node === 'object' ? node[key] : undefined, root);
  const setPath = (root, path, value) => { const parent = getPath(root, path.slice(0, -1)); if (parent && typeof parent === 'object') parent[path.at(-1)] = value; };
  const plainButton = (cls, text, label) => { const node = make('button', cls, text); node.type = 'button'; if (label) { node.title = label; node.setAttribute('aria-label', label); } return node; };
  const checkbox = (label, key) => { const node = make('input'); node.type = 'checkbox'; if (label) node.setAttribute('aria-label', label); if (key) node.dataset.focus = key; return node; };
  // Two clicks: the first asks, the second (within 4 s) acts.
  function confirmAction(node, confirmLabel, action) {
    const label = node.textContent; let timer = null;
    const revert = () => { clearTimeout(timer); timer = null; node.textContent = label; node.classList.remove('is-confirm'); };
    node.addEventListener('click', () => { if (!timer) { node.textContent = confirmLabel; node.classList.add('is-confirm'); timer = setTimeout(revert, 4000); return; } revert(); action(); });
    node.addEventListener('blur', revert);
  }

  // ---- 界面 ----
  const button = make('button', 'icon format-toggle');
  button.type = 'button'; button.title = '格式修正'; button.setAttribute('aria-label', '格式修正');
  button.setAttribute('aria-haspopup', 'dialog'); button.setAttribute('aria-expanded', 'false');
  button.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M14.6 6.1a4.2 4.2 0 0 0-5.3 5.4l-5.6 5.6a1.9 1.9 0 0 0 2.7 2.7l5.6-5.6a4.2 4.2 0 0 0 5.4-5.3l-2.7 2.7-2.5-.6-.6-2.5Z"/></svg>';
  bar.insertBefore(button, before);

  const sheet = make('section', 'format-panel'); sheet.hidden = true;
  sheet.id = 'dlc-format-fixer'; sheet.setAttribute('role', 'dialog'); sheet.setAttribute('aria-label', '格式修正');
  button.setAttribute('aria-controls', sheet.id);
  const head = make('div', 'format-head'), closeButton = plainButton('icon format-close', '×', '关闭格式修正');
  head.title = '拖动标题栏可移动面板，双击复位';
  const grip = make('span', 'format-grip'); grip.setAttribute('aria-hidden', 'true');
  grip.innerHTML = '<svg viewBox="0 0 12 18" fill="currentColor"><circle cx="3" cy="3" r="1.4"/><circle cx="9" cy="3" r="1.4"/><circle cx="3" cy="9" r="1.4"/><circle cx="9" cy="9" r="1.4"/><circle cx="3" cy="15" r="1.4"/><circle cx="9" cy="15" r="1.4"/></svg>';
  head.append(grip, make('h2', 'format-title', '格式修正'), closeButton);
  const body = make('div', 'format-body');
  body.append(make('p', 'format-intro', '检查技能、装备、道具的格式。只有战斗中主动使用的条目（战斗技能、武器、带 [消耗] 的装备道具）需要战斗格式（目标类型、有效距离、消耗等）；被动技能、照明清洁等非战斗技能、防具饰品与普通道具只检查通用的存储格式，不需要战斗标签。有问题的条目可交给 AI 修正，逐条确认后写入当前楼层的 MVU 变量；只改格式字段，名称、品质、描述、数量不变。'));

  // AI 接口
  const api = make('details', 'format-api format-section'), apiSummary = make('summary', '', 'AI 接口'), apiState = make('span', 'format-section-state');
  apiSummary.append(apiState);
  // Request source: a custom OpenAI-compatible endpoint, or whatever API the tavern is connected to.
  const sourceGroup = make('div', 'format-source'); sourceGroup.setAttribute('role', 'radiogroup'); sourceGroup.setAttribute('aria-label', '请求方式');
  const sourceRadios = [['custom', '外部 AI 接口', '自行填写地址、密钥与模型（OpenAI 兼容）'], ['tavern', '酒馆当前 API', '使用酒馆正在连接的 API 与模型，无需另填']].map(([value, label, note]) => {
    const option = make('label', 'format-source-option'), radio = make('input'), words = make('span', 'format-source-words');
    radio.type = 'radio'; radio.name = 'dlc-format-source'; radio.value = value;
    words.append(make('span', 'format-source-name', label), make('span', 'format-source-note', note));
    option.append(radio, words); sourceGroup.append(option);
    radio.addEventListener('change', () => { if (radio.checked) saveConfig(); });
    return radio;
  });
  const field = (label, input) => { const row = make('label', 'format-field-row'); row.append(make('span', 'format-field-label', label), input); return row; };
  const urlInput = make('input', 'format-input'); urlInput.type = 'url'; urlInput.placeholder = 'https://…/v1'; urlInput.spellcheck = false; urlInput.autocomplete = 'off';
  const keyInput = make('input', 'format-input'); keyInput.type = 'password'; keyInput.placeholder = 'sk-…'; keyInput.autocomplete = 'new-password'; keyInput.spellcheck = false;
  const modelInput = make('input', 'format-input'); modelInput.placeholder = '模型名（可手动填写）'; modelInput.spellcheck = false; modelInput.autocomplete = 'off';
  const modelButton = plainButton('format-small', '获取模型');
  const modelRow = make('div', 'format-model'); modelRow.append(modelInput, modelButton);
  // The fetched models go in their own list: a datalist would hide every model not matching what is already typed.
  const modelSelect = make('select', 'format-select format-model-list'), modelPick = field('模型列表', modelSelect); modelPick.hidden = true;
  let models = [];
  const customFields = make('div', 'format-custom');
  customFields.append(field('接口地址', urlInput), field('API 密钥', keyInput), field('模型', modelRow), modelPick,
    make('p', 'format-hint', '兼容 OpenAI 格式；请求经酒馆后端转发（与“工作流助手”相同）。地址、密钥与模型只保存在本设备浏览器中，不会随脚本导出。'));
  const tavernHint = make('p', 'format-hint format-tavern-hint', '使用酒馆当前连接的 API 与模型发送请求，会消耗该 API 的额度；只发送下方“提示词”中的条目与所选条目，不带聊天记录、角色卡、世界书与预设提示词。');
  api.append(apiSummary, sourceGroup, customFields, tavernHint);

  // 提示词
  const promptBox = make('details', 'format-prompts format-section'), promptSummary = make('summary', '', '提示词'), promptState = make('span', 'format-section-state');
  promptSummary.append(promptState);
  const promptHint = make('p', 'format-hint', '发给 AI 的内容由下列条目按顺序拼成，可以像预设条目一样开关、编辑、调整顺序、新建、导入与导出；相邻的同角色条目会合并成一条消息。条目里的 ' + PLACEHOLDER + ' 会替换为所选条目的数据、检查结果与补充说明（没有任何条目含 ' + PLACEHOLDER + ' 时，数据附在最后）。修改只保存在本设备浏览器。');
  const promptList = make('ol', 'format-prompt-list');
  const promptActions = make('div', 'format-actions');
  const addPrompt = plainButton('format-small', '新建条目'), importPrompt = plainButton('format-small', '导入'), exportPrompt = plainButton('format-small', '导出');
  const resetPrompts = plainButton('format-small', '恢复默认'), previewButton = plainButton('format-small', '预览发送内容');
  previewButton.setAttribute('aria-expanded', 'false');
  const importInput = make('input'); importInput.type = 'file'; importInput.accept = '.json,application/json'; importInput.hidden = true;
  promptActions.append(addPrompt, importPrompt, exportPrompt, resetPrompts, previewButton, importInput);
  const promptStatus = make('p', 'format-status format-prompt-status'); promptStatus.setAttribute('role', 'status');
  const preview = make('div', 'format-preview'); preview.hidden = true;
  promptBox.append(promptSummary, promptHint, promptList, promptActions, promptStatus, preview);

  const controls = make('div', 'format-controls');
  const scope = make('select', 'format-select'); scope.setAttribute('aria-label', '检查范围');
  for (const [value, label] of [['present', '主角与在场同伴'], ['player', '只检查主角'], ['all', '全部角色']]) { const option = make('option', '', label); option.value = value; scope.append(option); }
  const checkButton = plainButton('format-button', '检查格式');
  controls.append(scope, checkButton);
  const status = make('p', 'format-status'); status.setAttribute('role', 'status'); status.setAttribute('aria-live', 'polite');

  // 分栏、搜索与全选
  const filters = make('div', 'format-filters'); filters.hidden = true;
  const tabBar = make('div', 'format-tabs'); tabBar.setAttribute('role', 'group'); tabBar.setAttribute('aria-label', '按类别筛选');
  const tabs = [['all', '全部'], ['技能', '技能'], ['装备', '装备'], ['道具', '道具']].map(([key, label]) => {
    const tab = plainButton('format-tab'), count = make('span', 'format-tab-count'), badge = make('span', 'format-tab-badge');
    tab.append(make('span', 'format-tab-label', label), count, badge); tab.dataset.focus = 'tab:' + key;
    tab.addEventListener('click', () => { state.tab = key; renderList(); });
    tabBar.append(tab);
    return { key, tab, count, badge };
  });
  const searchInput = make('input', 'format-input format-search'); searchInput.type = 'search'; searchInput.placeholder = '搜索名称、标签、效果名或角色';
  searchInput.setAttribute('aria-label', '搜索条目'); searchInput.spellcheck = false; searchInput.autocomplete = 'off';
  const pickRow = make('label', 'format-pick'), pickAll = checkbox('', 'pick-all'), pickInfo = make('span', 'format-pick-info');
  pickRow.append(pickAll, make('span', '', '全选当前列表'), pickInfo);
  filters.append(tabBar, searchInput, pickRow);
  const list = make('div', 'format-list');
  // Strict (default) fixes only what the entry states; lenient lets the AI guess what is missing.
  const fixModes = make('div', 'format-source format-fix-mode'); fixModes.setAttribute('role', 'radiogroup'); fixModes.setAttribute('aria-label', '修正模式');
  const fixRadios = [['strict', '严格模式', '只按条目里写明的内容整理格式；推断不出的标为“AI 无法确定”，不编造'], ['lenient', '宽容模式', '缺少的标签由 AI 根据效果推测补全；推测的结果不自动勾选，需逐条核对']].map(([value, label, note]) => {
    const option = make('label', 'format-source-option'), radio = make('input'), words = make('span', 'format-source-words');
    radio.type = 'radio'; radio.name = 'dlc-format-fix-mode'; radio.value = value; radio.checked = value === 'strict'; radio.dataset.focus = 'fix-mode:' + value;
    words.append(make('span', 'format-source-name', label), make('span', 'format-source-note', note));
    option.append(radio, words); fixModes.append(option);
    radio.addEventListener('change', () => { if (radio.checked) { fixMode = value; renderPrompts(); paintButtons(); refreshPreview(); } });
    return radio;
  });
  const fixRow = make('div', 'format-actions');
  const fixButton = plainButton('format-button format-primary', '用 AI 修正所选');
  const stopButton = plainButton('format-button', '停止'); stopButton.hidden = true;
  fixRow.append(fixButton, stopButton);
  const reviewBox = make('div', 'format-review');
  const writeRow = make('div', 'format-actions');
  const writeButton = plainButton('format-button format-primary', '写入所选');
  const undoButton = plainButton('format-button', '撤销上次写入');
  const tickAll = plainButton('format-button', '勾选全部修正');
  writeRow.append(writeButton, tickAll, undoButton);
  body.append(api, promptBox, controls, status, filters, list, fixModes, fixRow, reviewBox, writeRow);
  sheet.append(head, body);
  shadow.append(sheet);

  // ---- 状态 ----
  const state = { items: [], issues: new Map(), selected: new Set(), showClean: false, reviews: new Map(), raw: new Map(), errors: new Map(), accepted: new Set(),
    messageId: null, lastId: null, chat: '', notes: {}, tab: 'all', collapsed: new Map(), openNotes: new Set(), exchanges: [], logOpen: false };
  let fixMode = 'strict', running = null, writing = false, disposed = false, prompts = loadPrompts(), position = load(POSITION_KEY, null), stopDrag = null;
  const openPrompts = new Set(), groupPicks = new Map();
  const setStatus = message => { status.textContent = message; };
  const busy = () => !!running || writing;
  function readConfig() {
    const value = load(API_KEY, {});
    return { source: value.source === 'tavern' ? 'tavern' : 'custom', url: String(value.url || '').trim(), key: String(value.key || '').trim(), model: String(value.model || '').trim() };
  }
  function saveConfig() {
    save(API_KEY, { source: sourceRadios.find(radio => radio.checked)?.value || 'custom', url: urlInput.value.trim(), key: keyInput.value.trim(), model: modelInput.value.trim() });
    paintApi();
  }
  const apiReady = config => config.source === 'tavern' || !!(config.url && config.model);
  function paintApi() {
    const config = readConfig(), tavern = config.source === 'tavern';
    for (const radio of sourceRadios) radio.checked = radio.value === config.source;
    customFields.hidden = tavern; tavernHint.hidden = !tavern;
    apiState.textContent = tavern ? '酒馆当前 API' : apiReady(config) ? '外部接口 · ' + config.model : '未设置';
    apiState.classList.toggle('is-missing', !apiReady(config));
  }
  for (const input of [urlInput, keyInput, modelInput]) input.addEventListener('change', saveConfig);
  const undoRecord = () => load(UNDO_KEY, {})[chatId()] || null;
  // Per-chat records keep only the newest ten chats.
  function storePerChat(key, chat, value) {
    const all = load(key, {});
    if (value) all[chat] = value; else delete all[chat];
    const stamp = record => record?.at || Math.max(0, ...Object.values(record || {}).map(entry => entry?.at || 0));
    const kept = Object.entries(all).sort((a, b) => stamp(b[1]) - stamp(a[1])).slice(0, 10);
    save(key, kept.length ? Object.fromEntries(kept) : null);
  }
  const storeUndo = record => storePerChat(UNDO_KEY, chatId(), record);

  // ---- 补充说明 ----
  const NOTE_FIELDS = [['problem', '遇到的问题', '例如：选择器里这个技能显示“有效距离待补充”，选不了目标'], ['expected', '预期结果', '例如：对中程(4)以内的敌方单体造成伤害'], ['actual', '实际结果', '例如：只能选到自己，消耗也没有显示']];
  const loadNotes = () => { const value = load(NOTES_KEY, {})[chatId()]; return value && typeof value === 'object' ? value : {}; };
  const hasNote = id => NOTE_FIELDS.some(([key]) => String(state.notes[id]?.[key] || '').trim());
  const modeOf = id => state.notes[id]?.mode;
  function setNote(id, patch) {
    const next = { ...(state.notes[id] || {}), ...patch };
    delete next.at;
    for (const key of Object.keys(next)) if (next[key] === undefined || next[key] === '') delete next[key];
    if (Object.keys(next).length) state.notes[id] = { ...next, at: Date.now() }; else delete state.notes[id];
    storePerChat(NOTES_KEY, chatId(), Object.keys(state.notes).length ? state.notes : null);
  }
  const modes = () => Object.fromEntries(Object.entries(state.notes).filter(([, note]) => note?.mode).map(([id, note]) => [id, note.mode]));
  const requestOptions = () => ({ prompts, notes: state.notes, modes: modes(), fixMode });

  // ---- 提示词 ----
  function loadPrompts() {
    const stored = load(PROMPTS_KEY, null);
    try { return stored ? CombatFormat.readPrompts(stored) : CombatFormat.defaultPrompts(); } catch (_) { return CombatFormat.defaultPrompts(); }
  }
  const isDefaultPrompts = () => JSON.stringify(prompts) === JSON.stringify(CombatFormat.defaultPrompts());
  function savePrompts() {
    save(PROMPTS_KEY, isDefaultPrompts() ? null : { type: 'dlc-format-fixer-prompts', version: 1, entries: prompts });
    paintPromptState(); refreshPreview();
  }
  function paintPromptState() {
    promptState.textContent = (isDefaultPrompts() ? '默认' : '已自定义') + ' · 启用 ' + prompts.filter(entry => entry.enabled).length + '/' + prompts.length + ' 条';
    promptState.classList.toggle('is-missing', !prompts.some(entry => entry.enabled));
  }
  const setPromptStatus = message => { promptStatus.textContent = message; };
  function promptFlags(entry, holder) {
    const base = CombatFormat.defaultPrompts().find(item => item.id === entry.id), flags = [];
    if (!base) flags.push(make('span', 'format-flag', '自建'));
    else if (base.content !== entry.content || base.role !== entry.role || base.name !== entry.name) flags.push(make('span', 'format-flag', '已修改'));
    else if (base.mode !== entry.mode) flags.push(make('span', 'format-flag', '已修改'));
    if (CombatFormat.FIX_MODES.includes(entry.mode)) flags.push(make('span', 'format-flag is-mode', SEND_LABEL[entry.mode]));
    if (entry.content.includes(PLACEHOLDER)) flags.push(make('span', 'format-flag is-data', '含条目数据'));
    holder.replaceChildren(...flags);
  }
  function renderPrompts() {
    const focus = rememberFocus(), defaults = CombatFormat.defaultPrompts();
    promptList.replaceChildren(...prompts.map((entry, index) => {
      const item = make('li', 'format-prompt' + (entry.enabled ? '' : ' is-off') + (CombatFormat.sentIn(entry, fixMode) ? '' : ' is-other-mode')), top = make('div', 'format-prompt-head');
      if (!CombatFormat.sentIn(entry, fixMode)) item.title = '当前是' + FIX_LABEL[fixMode] + '，这个条目不发送';
      const toggle = checkbox('启用“' + entry.name + '”', 'prompt-on:' + entry.id); toggle.checked = entry.enabled;
      toggle.addEventListener('change', () => { entry.enabled = toggle.checked; item.classList.toggle('is-off', !entry.enabled); savePrompts(); });
      const open = openPrompts.has(entry.id), name = plainButton('format-prompt-name');
      name.dataset.focus = 'prompt-name:' + entry.id; name.setAttribute('aria-expanded', String(open));
      const title = make('span', 'format-prompt-title', entry.name), flags = make('span', 'format-flags');
      name.append(make('span', 'format-chevron'), title, make('span', 'format-role', ROLE_LABEL[entry.role]), flags);
      promptFlags(entry, flags);
      name.addEventListener('click', () => { if (open) openPrompts.delete(entry.id); else openPrompts.add(entry.id); renderPrompts(); });
      const move = (step, label, key) => {
        const node = plainButton('format-icon-button', step < 0 ? '↑' : '↓', label + '“' + entry.name + '”'); node.dataset.focus = key + ':' + entry.id;
        node.disabled = step < 0 ? index === 0 : index === prompts.length - 1;
        node.addEventListener('click', () => { prompts.splice(index, 1); prompts.splice(index + step, 0, entry); savePrompts(); renderPrompts(); });
        return node;
      };
      const remove = plainButton('format-icon-button format-remove', '删除'); remove.title = '删除“' + entry.name + '”（再点一次确认）';
      confirmAction(remove, '确认删除', () => { prompts.splice(index, 1); openPrompts.delete(entry.id); savePrompts(); renderPrompts(); setPromptStatus('已删除“' + entry.name + '”。'); });
      top.append(toggle, name, move(-1, '上移', 'prompt-up'), move(1, '下移', 'prompt-down'), remove);
      item.append(top);
      if (open) {
        const editor = make('div', 'format-prompt-editor');
        const nameInput = make('input', 'format-input'); nameInput.value = entry.name; nameInput.maxLength = 60; nameInput.dataset.focus = 'prompt-title:' + entry.id;
        nameInput.addEventListener('input', () => { entry.name = nameInput.value.trim() || '未命名条目'; title.textContent = entry.name; promptFlags(entry, flags); savePrompts(); });
        const role = make('select', 'format-select'); role.dataset.focus = 'prompt-role:' + entry.id;
        for (const [value, label] of Object.entries(ROLE_LABEL)) { const option = make('option', '', label); option.value = value; role.append(option); }
        role.value = entry.role;
        role.addEventListener('change', () => { entry.role = role.value; name.querySelector('.format-role').textContent = ROLE_LABEL[entry.role]; promptFlags(entry, flags); savePrompts(); });
        const content = make('textarea', 'format-input format-textarea format-prompt-content'); content.value = entry.content; content.rows = 9; content.spellcheck = false;
        content.dataset.focus = 'prompt-content:' + entry.id; content.setAttribute('aria-label', '“' + entry.name + '”的内容');
        content.addEventListener('input', () => { entry.content = content.value; promptFlags(entry, flags); savePrompts(); });
        const send = make('select', 'format-select'); send.dataset.focus = 'prompt-mode:' + entry.id;
        for (const [value, label] of Object.entries(SEND_LABEL)) { const option = make('option', '', label); option.value = value; send.append(option); }
        send.value = CombatFormat.FIX_MODES.includes(entry.mode) ? entry.mode : 'all';
        send.addEventListener('change', () => { if (send.value === 'all') delete entry.mode; else entry.mode = send.value; savePrompts(); renderPrompts(); });
        editor.append(field('名称', nameInput), field('角色', role), field('发送模式', send), content);
        const base = defaults.find(item => item.id === entry.id);
        if (base) {
          const restore = plainButton('format-small', '恢复此条默认');
          confirmAction(restore, '确认恢复此条', () => { Object.assign(entry, { name: base.name, role: base.role, content: base.content }); if (base.mode) entry.mode = base.mode; else delete entry.mode; savePrompts(); renderPrompts(); });
          const row = make('div', 'format-actions'); row.append(restore); editor.append(row);
        }
        item.append(editor);
      }
      return item;
    }));
    paintPromptState();
    restoreFocus(focus);
  }
  addPrompt.addEventListener('click', () => {
    const entry = { id: 'custom-' + Date.now().toString(36), name: '新条目', role: 'system', enabled: true, content: '' };
    // New entries go before the one that carries the data, so they stay part of the instructions.
    const at = prompts.findIndex(item => item.content.includes(PLACEHOLDER));
    prompts.splice(at < 0 ? prompts.length : at, 0, entry); openPrompts.add(entry.id);
    savePrompts(); renderPrompts();
    promptList.querySelector('[data-focus="prompt-title:' + entry.id + '"]')?.select();
    promptList.querySelector('[data-focus="prompt-title:' + entry.id + '"]')?.focus();
  });
  importPrompt.addEventListener('click', () => importInput.click());
  importInput.addEventListener('change', async () => {
    const file = importInput.files?.[0]; importInput.value = '';
    if (!file) return;
    try {
      if (file.size > 2 * 1024 * 1024) throw new Error('文件过大');
      prompts = CombatFormat.readPrompts(JSON.parse(await file.text()));
      openPrompts.clear(); savePrompts(); renderPrompts();
      setPromptStatus('已导入“' + file.name + '”中的 ' + prompts.length + ' 个条目，原有条目已替换。');
    } catch (error) { setPromptStatus('导入失败：' + (error?.message || error) + '。原有条目没有改动。'); }
  });
  exportPrompt.addEventListener('click', () => {
    const data = JSON.stringify({ type: 'dlc-format-fixer-prompts', version: 1, name: '格式修正提示词', exported: new Date().toISOString(), entries: prompts }, null, 2);
    const scope = host.URL && host.Blob ? host : window, url = scope.URL.createObjectURL(new scope.Blob([data], { type: 'application/json' }));
    const link = make('a'); link.href = url; link.download = '格式修正提示词.json'; link.hidden = true;
    (doc.body || shadow).append(link); link.click(); link.remove();
    setTimeout(() => scope.URL.revokeObjectURL(url), 1000);
    setPromptStatus('已导出 ' + prompts.length + ' 个条目（格式修正提示词.json）。');
  });
  confirmAction(resetPrompts, '确认恢复默认', () => { prompts = CombatFormat.defaultPrompts(); openPrompts.clear(); savePrompts(); renderPrompts(); setPromptStatus('已恢复默认提示词。'); });

  function messageViews(messages) {
    return messages.map(message => {
      const box = make('div', 'format-message');
      box.append(make('div', 'format-message-role', (ROLE_LABEL[message.role] || message.role) + ' · ' + message.content.length + ' 字'), make('pre', 'format-pre', message.content));
      return box;
    });
  }
  // Exactly what the first batch of the current selection would send.
  function renderPreview() {
    const targets = state.items.filter(item => state.selected.has(item.id)), batch = targets.slice(0, BATCH);
    const messages = CombatFormat.buildMessages(batch, requestOptions());
    const lead = FIX_LABEL[fixMode] + ' · ' + (!batch.length ? '还没有勾选条目，' + PLACEHOLDER + ' 处现在是空列表 []。'
      : '第 1 批' + (targets.length > BATCH ? '（共 ' + Math.ceil(targets.length / BATCH) + ' 批，每批最多 ' + BATCH + ' 条）' : '') + '实际发送的 ' + messages.length + ' 条消息：' + batch.map(item => item.name).join('、'));
    preview.replaceChildren(make('p', 'format-hint', lead), ...messageViews(messages));
  }
  const refreshPreview = () => { if (!preview.hidden) renderPreview(); };
  previewButton.addEventListener('click', () => {
    preview.hidden = !preview.hidden; previewButton.setAttribute('aria-expanded', String(!preview.hidden));
    previewButton.textContent = preview.hidden ? '预览发送内容' : '收起预览';
    refreshPreview();
  });

  // ---- MVU 读写 ----
  function resolveMessage() {
    const id = getMessageId();
    if (!Number.isInteger(id)) return null;
    if (id >= 0) return id;
    const last = lastMessageId();
    return Number.isInteger(last) ? last + 1 + id : null;
  }
  async function readMvu(id) {
    const source = mvu();
    if (source) {
      const data = await source.getMvuData({ type: 'message', message_id: id });
      if (data && data.stat_data && typeof data.stat_data === 'object') return { data: clone(data), via: 'mvu' };
    }
    const getVariables = method('getVariables');
    const data = getVariables ? await getVariables({ type: 'message', message_id: id }) : null;
    return data && data.stat_data && typeof data.stat_data === 'object' ? { data: clone(data), via: 'variables' } : null;
  }
  async function writeMvu(id, data, via) {
    const source = mvu();
    if (via === 'mvu' && source && typeof source.replaceMvuData === 'function') return source.replaceMvuData(data, { type: 'message', message_id: id });
    const replace = method('replaceVariables');
    if (!replace) throw new Error('找不到写入变量的接口');
    return replace(data, { type: 'message', message_id: id });
  }
  const sameSource = () => chatId() === state.chat && lastMessageId() === state.lastId;

  // ---- AI 请求 ----
  // Only the given prompts are sent: no chat history, character card, world info or preset prompts.
  const OVERRIDES = { world_info_before: '', world_info_after: '', persona_description: '', char_description: '', char_personality: '', scenario: '', dialogue_examples: '', chat_history: { with_depth_entries: false, prompts: [] } };
  function contentOf(response) {
    if (typeof response === 'string') return response;
    if (!response || typeof response !== 'object') return '';
    if (typeof response.content === 'string') return response.content;
    if (typeof response.text === 'string') return response.text;
    const choice = response.choices?.[0];
    return typeof choice?.message?.content === 'string' ? choice.message.content : typeof choice?.text === 'string' ? choice.text : '';
  }
  async function callApi(config, messages, signal) {
    const service = context()?.ChatCompletionService, generate = method('generateRaw');
    if (config.source === 'tavern') {
      if (!generate) throw new Error('当前酒馆助手没有 generateRaw，无法使用酒馆当前 API');
      return contentOf(await generate({ ordered_prompts: messages, should_silence: true, max_chat_history: 0, overrides: OVERRIDES }));
    }
    let firstError = null;
    if (service && typeof service.processRequest === 'function') {
      try {
        const response = await service.processRequest({
          messages, model: config.model.replace(/^models\//, ''), max_tokens: 8000, temperature: 0.2, top_p: 1, stream: false,
          chat_completion_source: 'custom', include_reasoning: false, reasoning_effort: 'medium', enable_web_search: false, request_images: false,
          custom_prompt_post_processing: 'none', reverse_proxy: config.url, proxy_password: '', custom_url: config.url,
          custom_include_headers: config.key ? 'Authorization: Bearer ' + config.key : '', custom_include_body: '', custom_exclude_body: '',
        }, {}, true, signal);
        return contentOf(response);
      } catch (error) {
        if (signal?.aborted || error?.name === 'AbortError') throw error;
        firstError = error;
      }
    }
    if (!generate) throw firstError || new Error('酒馆的对话补全接口不可用');
    try {
      return contentOf(await generate({
        ordered_prompts: messages, should_silence: true, max_chat_history: 0,
        custom_api: { apiurl: config.url, key: config.key || undefined, model: config.model, source: 'openai' },
        overrides: OVERRIDES,
      }));
    } catch (error) { throw firstError || error; }
  }
  async function loadModels() {
    saveConfig();
    const config = readConfig(), getModels = method('getModelList');
    if (!config.url) { setStatus('请先填写接口地址。'); return; }
    if (!getModels) { setStatus('当前酒馆助手不支持获取模型列表，请手动填写模型名。'); return; }
    modelButton.disabled = true; setStatus('正在获取模型列表…');
    try {
      models = [...new Set((await getModels({ apiurl: config.url, key: config.key || undefined }) || []).map(item => typeof item === 'string' ? item : item?.id).filter(Boolean))];
      const option = (value, label) => { const node = make('option', '', label); node.value = value; return node; };
      modelSelect.replaceChildren(option('', '从 ' + models.length + ' 个模型中选择…'), ...models.map(name => option(name, name)));
      syncModelSelect();
      modelPick.hidden = !models.length;
      setStatus(models.length ? '获取到 ' + models.length + ' 个模型，请在“模型列表”中选择' + (modelInput.value ? '（当前：' + modelInput.value + '）' : '') + '。' : '没有获取到模型，请手动填写模型名。');
      if (models.length) modelSelect.focus({ preventScroll: true });
    } catch (error) { setStatus('获取模型失败：' + (error?.message || error)); }
    finally { modelButton.disabled = false; }
  }
  // The list shows the typed model when it is one of the fetched ones.
  const syncModelSelect = () => { modelSelect.value = models.includes(modelInput.value.trim()) ? modelInput.value.trim() : ''; };
  modelSelect.addEventListener('change', () => { if (modelSelect.value) { modelInput.value = modelSelect.value; saveConfig(); } });
  modelInput.addEventListener('input', syncModelSelect);

  // ---- 检查 ----
  const errorOf = item => CombatFormat.hasErrors(state.issues.get(item.id) || []);
  const problemOf = item => CombatFormat.hasProblems(state.issues.get(item.id) || []);
  // keep: re-reading on opening keeps the ticks of unchanged entries; changed or new ones, and a new check, start from the defaults.
  async function check(quiet = false, keep = false) {
    if (busy()) return;
    const id = resolveMessage();
    if (id === null) { setStatus('尚未读取到角色变量，请等待 MVU 更新后刷新行动选择器。'); return; }
    let read = null;
    try { read = await readMvu(id); } catch (error) { setStatus('读取变量失败：' + (error?.message || error)); return; }
    if (!read) { setStatus('第 ' + id + ' 条消息没有可读取的 MVU 变量。'); return; }
    const range = scope.value, all = CombatFormat.collect(read.data.stat_data);
    const before = keep && state.chat === chatId() ? { signatures: new Map(state.items.map(item => [item.id, item.signature])), selected: state.selected } : null;
    state.notes = loadNotes();
    state.items = all.filter(item => range === 'all' || item.isPlayer || range === 'present' && item.inScene);
    state.issues = new Map(state.items.map(item => [item.id, CombatFormat.inspect(item, item.value, modeOf(item.id))]));
    state.selected = new Set(state.items.filter(item => before?.signatures.get(item.id) === item.signature ? before.selected.has(item.id) : errorOf(item) || hasNote(item.id)).map(item => item.id));
    state.reviews.clear(); state.raw.clear(); state.errors.clear(); state.accepted.clear(); state.exchanges = [];
    // Several characters: those without problems start folded.
    const owners = [...new Set(state.items.map(item => item.owner))];
    for (const owner of owners) if (!state.collapsed.has(owner)) state.collapsed.set(owner, owners.length > 1 && !state.items.some(item => item.owner === owner && (problemOf(item) || hasNote(item.id))));
    Object.assign(state, { messageId: id, lastId: lastMessageId(), chat: chatId() });
    render();
    if (quiet) return;
    const errors = state.items.filter(errorOf).length, warns = state.items.filter(item => !errorOf(item) && problemOf(item)).length;
    const plain = state.items.filter(item => !CombatFormat.usage(item, item.value, modeOf(item.id)).combat).length;
    setStatus('第 ' + id + ' 条消息 · 共 ' + state.items.length + ' 条：' + errors + ' 条格式有误（已勾选），' + warns + ' 条有提示，' + (state.items.length - errors - warns) + ' 条正常。'
      + (plain ? '其中 ' + plain + ' 条无需战斗格式（被动技能、非战斗技能、防具饰品、普通道具等），只检查通用格式。' : ''));
  }

  // ---- 修正 ----
  async function fix() {
    if (busy()) return;
    const config = readConfig();
    if (!apiReady(config)) { api.open = true; setStatus('请先在“AI 接口”中填写外部接口的地址与模型，或改用“酒馆当前 API”。'); urlInput.focus(); return; }
    if (!prompts.some(entry => entry.enabled && CombatFormat.sentIn(entry, fixMode))) { promptBox.open = true; setStatus('“提示词”里没有' + FIX_LABEL[fixMode] + '会发送的启用条目，请至少启用一条或恢复默认。'); return; }
    // Prompts saved by an older version have no lenient entry; lenient would then send exactly the strict instructions.
    if (fixMode === 'lenient' && !prompts.some(entry => entry.enabled && entry.mode === 'lenient')) { promptBox.open = true; setStatus('“提示词”里没有启用的“仅宽容模式”条目（旧版本保存的提示词没有），宽容模式会和严格模式发送相同的内容。请在“提示词”中点“恢复默认”，或新建条目并把发送模式设为“仅宽容模式”。'); return; }
    const targets = state.items.filter(item => state.selected.has(item.id));
    if (!targets.length) { setStatus('请先勾选要修正的条目。'); return; }
    if (!sameSource()) { setStatus('聊天已有新的楼层或已切换聊天，请重新检查。'); return; }
    running = new AbortController(); const signal = running.signal, lenient = fixMode === 'lenient', label = FIX_LABEL[fixMode];
    for (const item of targets) { state.reviews.delete(item.id); state.raw.delete(item.id); state.errors.delete(item.id); state.accepted.delete(item.id); }
    state.exchanges = [];
    render();
    let done = 0;
    try {
      for (let at = 0; at < targets.length && !signal.aborted; at += BATCH) {
        const batch = targets.slice(at, at + BATCH), messages = CombatFormat.buildMessages(batch, requestOptions());
        const exchange = { names: batch.map(item => item.name), mode: label, messages, reply: '', error: '' };
        state.exchanges.push(exchange);
        setStatus('正在请求 AI 修正（' + label + ' · ' + (config.source === 'tavern' ? '酒馆当前 API' : '外部接口') + '）… ' + done + ' / ' + targets.length);
        try {
          exchange.reply = await callApi(config, messages, signal);
          const results = CombatFormat.parseResponse(exchange.reply);
          for (const item of batch) {
            const raw = results.find(entry => entry.id === item.id), result = CombatFormat.review(item, raw, modeOf(item.id), { lenient });
            state.raw.set(item.id, { result: raw, lenient }); state.reviews.set(item.id, result);
            if (result.accept) state.accepted.add(item.id);
          }
        } catch (error) {
          if (signal.aborted || error?.name === 'AbortError') { exchange.error = '已停止'; break; }
          exchange.error = error?.message || String(error);
          for (const item of batch) state.errors.set(item.id, exchange.error);
        }
        // The results sit below the check list; bring them into view once the first batch is back.
        if (!done) { renderReview(); sheet.scrollTop = Math.max(0, reviewBox.offsetTop - head.offsetHeight - 8); }
        done += batch.length;
        renderReview();
      }
    } finally {
      running = null;
      render();
    }
    const reviews = targets.map(item => state.reviews.get(item.id)).filter(Boolean);
    const ready = reviews.filter(item => item.accept).length, guessed = reviews.filter(item => item.lenient && item.fine).length;
    const pending = reviews.filter(item => item.changes.length && !item.accept && !(item.lenient && item.fine)).length;
    const failed = targets.filter(item => state.errors.has(item.id)).length;
    setStatus((signal.aborted ? '已停止。' : '修正完成（' + label + '）。') + (lenient ? guessed + ' 条为推测补全（未勾选，请逐条核对），' : ready + ' 条可直接写入（已勾选），') + pending + ' 条需要核对，' + (reviews.length - ready - guessed - pending) + ' 条未修改' + (failed ? '，' + failed + ' 条请求失败' : '') + '。确认后点“写入所选”。');
  }

  // ---- 写入与撤销 ----
  async function write() {
    if (busy()) return;
    const targets = state.items.filter(item => state.accepted.has(item.id) && state.reviews.get(item.id)?.changes.length);
    if (!targets.length) { setStatus('没有勾选要写入的修正。'); return; }
    if (!sameSource()) { setStatus('聊天已有新的楼层或已切换聊天，为免写错楼层，请重新检查后再修正。'); return; }
    writing = true; render();
    try {
      const read = await readMvu(state.messageId);
      if (!read) throw new Error('无法读取第 ' + state.messageId + ' 条消息的变量');
      const written = [], stale = [];
      for (const item of targets) {
        if (JSON.stringify(getPath(read.data.stat_data, item.path)) !== item.signature) { stale.push(item.name); continue; }
        const after = clone(state.reviews.get(item.id).after);
        setPath(read.data.stat_data, item.path, after);
        written.push({ path: item.path, name: item.name, before: item.value, after });
      }
      if (written.length) {
        await writeMvu(state.messageId, read.data, read.via);
        storeUndo({ at: Date.now(), messageId: state.messageId, lastId: state.lastId, items: written });
      }
      writing = false;
      await onWritten?.();
      await check(true);
      setStatus('已写入 ' + written.length + ' 条修正' + (stale.length ? '；' + stale.length + ' 条在检查后已被改动，已跳过（' + stale.join('、') + '）' : '') + '。' + (written.length ? '如需恢复，可点“撤销上次写入”。' : ''));
    } catch (error) {
      setStatus('写入失败：' + (error?.message || error) + '。变量没有改动。');
    } finally { writing = false; render(); }
  }
  async function undo() {
    if (busy()) return;
    const record = undoRecord();
    if (!record) { setStatus('没有可撤销的写入。'); return; }
    if (lastMessageId() !== record.lastId) { setStatus('写入之后聊天已有新的楼层，无法撤销（新楼层已沿用修正后的变量）。'); return; }
    writing = true; render();
    try {
      const read = await readMvu(record.messageId);
      if (!read) throw new Error('无法读取第 ' + record.messageId + ' 条消息的变量');
      const restored = [], skipped = [];
      for (const item of record.items) {
        if (JSON.stringify(getPath(read.data.stat_data, item.path)) !== JSON.stringify(item.after)) { skipped.push(item.name); continue; }
        setPath(read.data.stat_data, item.path, clone(item.before)); restored.push(item.name);
      }
      if (restored.length) await writeMvu(record.messageId, read.data, read.via);
      storeUndo(null);
      writing = false;
      await onWritten?.();
      await check(true);
      setStatus('已撤销 ' + restored.length + ' 条' + (skipped.length ? '；' + skipped.length + ' 条之后又被改动，未撤销（' + skipped.join('、') + '）' : '') + '。');
    } catch (error) {
      setStatus('撤销失败：' + (error?.message || error) + '。');
    } finally { writing = false; render(); }
  }

  // ---- 渲染 ----
  // Re-rendering replaces nodes; the focused control is found again by its data-focus key.
  const rememberFocus = () => shadow.activeElement?.dataset?.focus || null;
  const restoreFocus = key => { if (key) [...sheet.querySelectorAll('[data-focus]')].find(node => node.dataset.focus === key)?.focus({ preventScroll: true }); };
  const ownerLabel = item => item.isPlayer ? item.ownerName + '（主角）' : item.ownerName + (item.inScene ? '' : '（不在场）');
  function issueList(issues, cls = 'format-issues') {
    const ul = make('ul', cls);
    for (const issue of issues) ul.append(make('li', 'format-issue is-' + (issue.level || 'warn'), issue.text));
    return ul;
  }
  const queryText = () => searchInput.value.trim().toLowerCase();
  function haystack(item) {
    const value = item.value, tags = Array.isArray(value.标签) ? value.标签 : [value.标签];
    const effects = value.效果 && typeof value.效果 === 'object' && !Array.isArray(value.效果) ? Object.keys(value.效果) : [];
    return [item.name, item.ownerName, ...tags, ...effects].filter(part => typeof part === 'string').join('\n').toLowerCase();
  }
  const matches = (item, query) => !query || query.split(/\s+/).every(word => haystack(item).includes(word));
  // Entries with problems, notes or a tick are always listed; clean ones when asked for or when searching.
  const shown = (item, query) => matches(item, query) && (problemOf(item) || state.showClean || !!query || hasNote(item.id) || state.selected.has(item.id));
  const inTab = (item, tab = state.tab) => tab === 'all' || item.category === tab;
  const visibleItems = () => { const query = queryText(); return state.items.filter(item => inTab(item) && shown(item, query)); };
  function paintTabs() {
    const query = queryText();
    for (const { key, tab, count, badge } of tabs) {
      const items = state.items.filter(item => inTab(item, key) && shown(item, query)), errors = items.filter(errorOf).length;
      tab.setAttribute('aria-pressed', String(state.tab === key)); tab.classList.toggle('is-active', state.tab === key);
      count.textContent = items.length; badge.textContent = errors; badge.hidden = !errors;
      tab.title = (key === 'all' ? '全部类别' : key) + '：列出 ' + items.length + ' 条' + (errors ? '，' + errors + ' 条格式有误' : '');
    }
  }
  function paintPick() {
    const items = visibleItems(), picked = items.filter(item => state.selected.has(item.id)).length;
    pickAll.checked = items.length > 0 && picked === items.length; pickAll.indeterminate = picked > 0 && picked < items.length; pickAll.disabled = busy() || !items.length;
    const outside = state.items.filter(item => state.selected.has(item.id) && !items.includes(item)).length;
    pickInfo.textContent = '已选 ' + state.items.filter(item => state.selected.has(item.id)).length + ' 条' + (outside ? '（' + outside + ' 条不在当前列表中）' : '');
    for (const { node, members } of groupPicks.values()) {
      const count = members.filter(item => state.selected.has(item.id)).length;
      node.checked = count === members.length; node.indeterminate = count > 0 && count < members.length; node.disabled = busy();
    }
  }
  function select(item, on) { if (on) state.selected.add(item.id); else state.selected.delete(item.id); }
  function noteBox(item, use, pick) {
    const note = state.notes[item.id] || {}, box = make('details', 'format-extra'), summary = make('summary'), stateText = make('span', 'format-extra-state');
    box.open = state.openNotes.has(item.id); summary.dataset.focus = 'note:' + item.id;
    summary.append(make('span', 'format-chevron'), make('span', 'format-extra-title', '补充说明'), stateText);
    const paint = () => { const filled = hasNote(item.id); stateText.textContent = filled ? '已填写 · 会一并发给 AI' : '可选'; box.classList.toggle('is-filled', filled); };
    box.addEventListener('toggle', () => { if (box.open) state.openNotes.add(item.id); else state.openNotes.delete(item.id); });
    const content = make('div', 'format-extra-body');
    content.append(make('p', 'format-hint', '写下遇到的问题、预期与实际的差异，修正时会和这个条目一起发给 AI。填写后自动勾选这个条目。'));
    for (const [key, label, placeholder] of NOTE_FIELDS) {
      const area = make('textarea', 'format-input format-textarea'); area.rows = 2; area.maxLength = 2000; area.placeholder = placeholder;
      area.value = note[key] || ''; area.dataset.focus = 'note-' + key + ':' + item.id;
      area.addEventListener('input', () => {
        const before = hasNote(item.id);
        setNote(item.id, { [key]: area.value });
        paint();
        if (!before && hasNote(item.id) && !state.selected.has(item.id) && !busy()) { select(item, true); pick.checked = true; paintButtons(); }
        refreshPreview();
      });
      content.append(field(label, area));
    }
    // The player decides whether the combat format applies (not offered for passive skills, which never need it).
    const modeRow = make('label', 'format-extra-mode'), modeBox = checkbox('', 'mode:' + item.id); modeBox.checked = use.combat;
    modeRow.append(modeBox, make('span', 'format-extra-mode-name', '按战斗格式检查'),
      make('span', 'format-extra-mode-note', use.forced ? '已手动指定' : use.auto ? '根据战斗标签自动判断' : '没有战斗标签，默认只检查通用格式'));
    modeRow.hidden = use.passive;
    modeBox.addEventListener('change', () => {
      const auto = CombatFormat.usage(item, item.value).auto;
      setNote(item.id, { mode: modeBox.checked === auto ? undefined : modeBox.checked ? 'combat' : 'plain' });
      state.issues.set(item.id, CombatFormat.inspect(item, item.value, modeOf(item.id)));
      if (state.raw.has(item.id)) {
        const { result: raw, lenient } = state.raw.get(item.id), result = CombatFormat.review(item, raw, modeOf(item.id), { lenient });
        state.reviews.set(item.id, result); if (result.accept) state.accepted.add(item.id); else state.accepted.delete(item.id);
      }
      render(); refreshPreview();
    });
    const clear = plainButton('format-small', '清空说明'); clear.dataset.focus = 'note-clear:' + item.id;
    clear.addEventListener('click', () => { setNote(item.id, { problem: undefined, expected: undefined, actual: undefined }); renderList(); refreshPreview(); });
    const actions = make('div', 'format-actions'); actions.append(clear);
    content.append(modeRow, actions);
    box.append(summary, content);
    paint();
    return box;
  }
  function rowFor(item) {
    const issues = state.issues.get(item.id), use = CombatFormat.usage(item, item.value, modeOf(item.id));
    const row = make('div', 'format-row' + (errorOf(item) ? ' has-error' : problemOf(item) ? ' has-warn' : ''));
    const top = make('label', 'format-row-top'), pick = checkbox('', 'pick:' + item.id);
    pick.checked = state.selected.has(item.id); pick.disabled = busy();
    pick.addEventListener('change', () => { select(item, pick.checked); paintButtons(); refreshPreview(); });
    const main = make('span', 'format-row-main'), title = make('span', 'format-row-title');
    title.append(make('span', 'format-cat', item.category), make('span', 'format-name', item.name));
    if (!use.combat) {
      const chip = make('span', 'format-chip', use.forced ? '无需战斗格式 · 已指定' : '无需战斗格式');
      chip.title = use.passive ? '被动技能不在行动选择器中使用，只检查通用的存储格式。'
        : '没有目标类型、有效距离、[消耗] 等战斗标记，只检查通用的存储格式；要在战斗中主动使用时，可在“补充说明”里勾选“按战斗格式检查”。';
      title.append(chip);
    } else if (use.forced) title.append(make('span', 'format-chip is-combat', '按战斗格式 · 已指定'));
    main.append(title, issues.length ? issueList(issues) : make('span', 'format-ok', use.combat ? '格式正常' : '通用格式正常'));
    top.append(pick, main);
    row.append(top, noteBox(item, use, pick));
    return row;
  }
  function renderList() {
    const focus = rememberFocus(), query = queryText(), items = visibleItems(), rows = [];
    groupPicks.clear();
    const owners = [...new Map(state.items.map(item => [item.owner, item])).values()];
    for (const first of owners) {
      const members = items.filter(item => item.owner === first.owner);
      if (!members.length) continue;
      const collapsed = state.collapsed.get(first.owner) === true, group = make('section', 'format-group' + (collapsed ? ' is-collapsed' : ''));
      const header = make('div', 'format-owner'), pick = checkbox('全选“' + first.ownerName + '”列出的条目', 'group-pick:' + first.owner);
      pick.addEventListener('change', () => { for (const item of members) select(item, pick.checked); renderList(); paintButtons(); refreshPreview(); });
      groupPicks.set(first.owner, { node: pick, members });
      const toggle = plainButton('format-owner-toggle'); toggle.dataset.focus = 'group:' + first.owner; toggle.setAttribute('aria-expanded', String(!collapsed));
      const errors = members.filter(errorOf).length, warns = members.filter(item => !errorOf(item) && problemOf(item)).length;
      const counts = make('span', 'format-owner-counts');
      if (errors) counts.append(make('span', 'format-count is-error', errors + ' 有误'));
      if (warns) counts.append(make('span', 'format-count is-warn', warns + ' 提示'));
      counts.append(make('span', 'format-count', '列出 ' + members.length));
      toggle.append(make('span', 'format-chevron'), make('span', 'format-owner-name', ownerLabel(first)), counts);
      toggle.addEventListener('click', () => { state.collapsed.set(first.owner, !collapsed); renderList(); });
      header.append(pick, toggle);
      group.append(header);
      if (!collapsed) { const content = make('div', 'format-group-body'); content.append(...members.map(rowFor)); group.append(content); }
      rows.push(group);
    }
    if (state.items.length && !items.length) rows.push(make('p', 'format-empty', query ? '没有找到“' + searchInput.value.trim() + '”。' : state.tab === 'all' ? '没有格式有问题的条目。' : '“' + state.tab + '”里没有格式有问题的条目。'));
    if (!query && state.items.length) {
      const clean =state.items.filter(item => inTab(item) && !problemOf(item) && !hasNote(item.id) && !state.selected.has(item.id)).length;
      if (clean || state.showClean) {
        const toggle = make('button', 'format-link', (state.showClean ? '隐藏' : '显示') + '格式正常的条目' + (state.showClean ? '' : '（' + clean + '）')); toggle.type = 'button'; toggle.dataset.focus = 'show-clean';
        toggle.addEventListener('click', () => { state.showClean = !state.showClean; renderList(); });
        rows.push(toggle);
      }
    }
    list.replaceChildren(...rows);
    filters.hidden = !state.items.length;
    paintTabs(); paintPick();
    restoreFocus(focus);
  }
  searchInput.addEventListener('input', () => {
    const query = queryText();
    // Characters holding a match open up so the match is visible.
    if (query) for (const item of state.items) if (matches(item, query) && inTab(item)) state.collapsed.set(item.owner, false);
    renderList();
  });
  pickAll.addEventListener('change', () => { for (const item of visibleItems()) select(item, pickAll.checked); renderList(); paintButtons(); refreshPreview(); });

  // Character-level difference, used to show exactly what the AI inserted or removed.
  function diffNodes(before, after) {
    const a = [...String(before ?? '')], b = [...String(after ?? '')], wrap = (tag, value) => make(tag, '', value);
    if (a.length * b.length > 250000) return [wrap('del', a.join('')), doc.createTextNode(' → '), wrap('ins', b.join(''))];
    const table = Array.from({ length: a.length + 1 }, () => new Uint16Array(b.length + 1));
    for (let i = a.length - 1; i >= 0; i--) for (let j = b.length - 1; j >= 0; j--) table[i][j] = a[i] === b[j] ? table[i + 1][j + 1] + 1 : Math.max(table[i + 1][j], table[i][j + 1]);
    const parts = [], push = (kind, char) => { const last = parts.at(-1); if (last && last.kind === kind) last.text += char; else parts.push({ kind, text: char }); };
    let i = 0, j = 0;
    while (i < a.length || j < b.length) {
      if (i < a.length && j < b.length && a[i] === b[j]) { push('same', a[i]); i++; j++; }
      else if (j < b.length && (i >= a.length || table[i][j + 1] >= table[i + 1][j])) push('ins', b[j++]);
      else push('del', a[i++]);
    }
    return parts.map(part => part.kind === 'same' ? doc.createTextNode(part.text) : wrap(part.kind, part.text));
  }
  const show = value => typeof value === 'string' ? value : value === undefined ? '（无）' : JSON.stringify(value);
  // Effects read as "效果名: 效果" lines whether they were stored as one string or as an object.
  const effectText = value => typeof value === 'string' ? value : value && typeof value === 'object' && !Array.isArray(value)
    ? Object.entries(value).filter(([key]) => !key.startsWith('_')).map(([key, detail]) => key + ': ' + show(detail)).join('\n') : show(value);
  function changeView(change) {
    const box = make('div', 'format-change'), label = make('div', 'format-change-label', change.field), content = make('div', 'format-change-body');
    if (change.field === '类型' || change.field === '消耗') {
      // Short values read best as a whole old → new replacement.
      if (change.before !== undefined && change.before !== '') content.append(make('del', '', show(change.before)), doc.createTextNode(' → '));
      content.append(make('ins', '', show(change.after)));
    } else if (change.field === '标签' && Array.isArray(change.before) && Array.isArray(change.after)) {
      const old = new Set(change.before), now = new Set(change.after);
      for (const tag of change.before) if (!now.has(tag)) content.append(make('del', 'format-tag', tag));
      for (const tag of change.after) content.append(make(old.has(tag) ? 'span' : 'ins', 'format-tag', tag));
    } else if (change.field === '效果' && change.before && typeof change.before === 'object' && !Array.isArray(change.before) && change.after && typeof change.after === 'object') {
      const keys = [...new Set([...Object.keys(change.before), ...Object.keys(change.after)])].filter(key => !key.startsWith('_'));
      for (const key of keys) {
        if (JSON.stringify(change.before[key]) === JSON.stringify(change.after[key])) continue;
        const line = make('div', 'format-effect');
        if (!(key in change.after)) line.append(make('del', '', key + ': ' + show(change.before[key])));
        else if (!(key in change.before)) line.append(make('ins', '', key + ': ' + show(change.after[key])));
        else line.append(make('span', 'format-effect-key', key + ': '), ...diffNodes(show(change.before[key]), show(change.after[key])));
        content.append(line);
      }
    } else if (change.field === '效果') {
      content.append(...diffNodes(effectText(change.before), effectText(change.after)));
    } else {
      content.append(...diffNodes(show(change.before), show(change.after)));
    }
    box.append(label, content);
    return box;
  }
  // What each batch sent and what the AI answered, verbatim.
  function exchangeLog() {
    const log = make('details', 'format-log'), summary = make('summary', '', '本次发送内容与 AI 原始回复（' + state.exchanges.length + ' 批）');
    log.open = state.logOpen; log.addEventListener('toggle', () => { state.logOpen = log.open; });
    log.append(summary);
    state.exchanges.forEach((exchange, index) => {
      const block = make('div', 'format-log-batch');
      block.append(make('div', 'format-log-title', '第 ' + (index + 1) + ' 批（' + exchange.mode + '）：' + exchange.names.join('、')));
      const sent = make('details', 'format-log-part'); sent.append(make('summary', '', '发送内容（' + exchange.messages.length + ' 条消息）'), ...messageViews(exchange.messages));
      const got = make('details', 'format-log-part');
      got.append(make('summary', '', exchange.error ? '请求失败：' + exchange.error : exchange.reply ? 'AI 原始回复（' + exchange.reply.length + ' 字）' : '等待回复…'));
      if (exchange.reply) got.append(make('pre', 'format-pre', exchange.reply));
      block.append(sent, got);
      log.append(block);
    });
    return log;
  }
  function renderReview() {
    const cards = [];
    if (state.exchanges.length) cards.push(exchangeLog());
    for (const item of state.items) {
      const result = state.reviews.get(item.id), error = state.errors.get(item.id);
      if (!result && !error) continue;
      const card = make('article', 'format-card'), top = make('div', 'format-card-head');
      const name = make('span', 'format-row-title');
      name.append(make('span', 'format-cat', item.category), make('span', 'format-name', item.name), make('span', 'format-owner-inline', ownerLabel(item)));
      let badge;
      if (error) { badge = ['failed', '请求失败']; card.append(top, make('p', 'format-note', error)); }
      else {
        badge = !result.changes.length ? [result.status === 'missing' ? 'failed' : 'same', result.status === 'missing' ? 'AI 未返回' : result.status === 'uncertain' ? 'AI 无法确定' : '无需修改']
          : result.accept ? ['ready', '可写入'] : result.lenient && result.fine ? ['guess', '推测补全 · 请核对'] : ['check', '需要核对'];
        if (result.changes.length) {
          const box = checkbox('写入“' + item.name + '”的修正', 'accept:' + item.id); box.checked = state.accepted.has(item.id); box.disabled = busy();
          box.addEventListener('change', () => { if (box.checked) state.accepted.add(item.id); else state.accepted.delete(item.id); paintButtons(); });
          top.append(box);
        }
        card.append(top);
        if (result.notes) card.append(make('p', 'format-note', result.notes));
        if (result.warnings.length) card.append(issueList(result.warnings.map(text => ({ text, level: 'warn' })), 'format-issues format-warnings'));
        if (result.changes.length && result.remaining.length) card.append(make('p', 'format-note', '修正后仍有提示：'), issueList(result.remaining));
        for (const change of result.changes) card.append(changeView(change));
      }
      card.dataset.state = badge[0];
      top.append(name, make('span', 'format-badge is-' + badge[0], badge[1]));
      cards.push(card);
    }
    reviewBox.replaceChildren(...cards);
    paintButtons();
  }
  function paintButtons() {
    const selected = state.items.filter(item => state.selected.has(item.id)).length;
    const accepted = state.items.filter(item => state.accepted.has(item.id) && state.reviews.get(item.id)?.changes.length).length;
    checkButton.disabled = busy();
    fixButton.textContent = '用 AI 修正所选（' + selected + '）'; fixButton.disabled = busy() || !selected;
    fixButton.hidden = !state.items.length; stopButton.hidden = !running; fixModes.hidden = !state.items.length;
    for (const radio of fixRadios) radio.disabled = busy();
    const changed = state.items.filter(item => state.reviews.get(item.id)?.changes.length), allTicked = changed.length > 0 && changed.every(item => state.accepted.has(item.id));
    tickAll.textContent = allTicked ? '取消全部勾选' : '勾选全部修正（' + changed.length + '）'; tickAll.hidden = changed.length < 2; tickAll.disabled = busy();
    writeButton.textContent = '写入所选（' + accepted + '）'; writeButton.disabled = busy() || !accepted;
    writeButton.hidden = !state.reviews.size;
    undoButton.disabled = busy() || !undoRecord();
    scope.disabled = busy();
    paintPick();
  }
  function render() { renderList(); renderReview(); }

  // ---- 位置与拖动 ----
  const widthNow = () => Math.min(680, host.innerWidth - 16);
  // At least part of the title bar stays on screen, so the panel can always be dragged back.
  function clampPosition(left, top, width) {
    const visible = Math.min(160, width);
    return { left: Math.min(Math.max(left, visible - width), host.innerWidth - visible), top: Math.min(Math.max(top, 0), Math.max(0, host.innerHeight - 48)) };
  }
  function apply({ left, top }) {
    sheet.style.left = left + 'px'; sheet.style.top = top + 'px';
    sheet.style.maxHeight = Math.max(200, host.innerHeight - top - 8) + 'px';
  }
  function place() {
    if (sheet.hidden) return;
    const width = widthNow();
    sheet.style.width = width + 'px';
    if (position && Number.isFinite(position.left) && Number.isFinite(position.top)) apply(clampPosition(position.left, position.top, width));
    else apply({ left: Math.max(8, (host.innerWidth - width) / 2), top: host.innerHeight > 720 ? 40 : 8 });
  }
  head.addEventListener('pointerdown', event => {
    if (event.button !== 0 || event.target.closest('button')) return;
    stopDrag?.();
    const pointer = event.pointerId, x = event.clientX, y = event.clientY, box = sheet.getBoundingClientRect();
    let moved = false;
    try { head.setPointerCapture(pointer); } catch (_) { /* synthetic event */ }
    const move = e => {
      if (e.pointerId !== pointer) return;
      if (!moved && Math.hypot(e.clientX - x, e.clientY - y) < 4) return;
      moved = true; sheet.classList.add('is-dragging');
      position = clampPosition(box.left + e.clientX - x, box.top + e.clientY - y, box.width); apply(position);
    };
    const end = e => {
      if (e && e.pointerId !== pointer) return;
      head.removeEventListener('pointermove', move); head.removeEventListener('pointerup', end); head.removeEventListener('pointercancel', end);
      try { if (head.hasPointerCapture(pointer)) head.releasePointerCapture(pointer); } catch (_) { /* already released */ }
      sheet.classList.remove('is-dragging');
      if (moved) save(POSITION_KEY, position);
      stopDrag = null;
    };
    head.addEventListener('pointermove', move); head.addEventListener('pointerup', end); head.addEventListener('pointercancel', end);
    stopDrag = end;
    event.preventDefault();
  });
  head.addEventListener('dblclick', event => { if (event.target.closest('button')) return; position = null; save(POSITION_KEY, null); place(); });

  // ---- 打开与关闭 ----
  function open() {
    if (disposed) return;
    const config = readConfig();
    urlInput.value = config.url; keyInput.value = config.key; modelInput.value = config.model; syncModelSelect(); paintApi();
    api.open = !apiReady(config);
    sheet.hidden = false; button.setAttribute('aria-expanded', 'true'); place();
    host.addEventListener('resize', place);
    onOpen?.();
    renderPrompts(); render();
    // Re-read on every opening so edits made elsewhere (status bar, new floors) show up; AI results waiting for review are kept.
    if (!busy() && !state.reviews.size && !state.errors.size) check(false, true);
    (api.open ? urlInput : checkButton).focus({ preventScroll: true });
  }
  function close(restore = false) {
    if (sheet.hidden) return;
    stopDrag?.();
    sheet.hidden = true; button.setAttribute('aria-expanded', 'false');
    host.removeEventListener('resize', place);
    if (restore) button.focus({ preventScroll: true });
  }
  // A new chat starts from a clean slate; a running request is abandoned.
  function reset() {
    running?.abort(); running = null;
    Object.assign(state, { items: [], selected: new Set(), reviews: new Map(), raw: new Map(), errors: new Map(), accepted: new Set(), issues: new Map(),
      messageId: null, lastId: null, chat: '', notes: {}, collapsed: new Map(), openNotes: new Set(), exchanges: [], tab: 'all' });
    searchInput.value = ''; setStatus(''); render(); refreshPreview();
  }
  button.addEventListener('click', () => sheet.hidden ? open() : close());
  closeButton.addEventListener('click', () => close(true));
  sheet.addEventListener('keydown', event => { if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); close(true); } });
  checkButton.addEventListener('click', () => check());
  scope.addEventListener('change', () => check());
  fixButton.addEventListener('click', fix);
  stopButton.addEventListener('click', () => running?.abort());
  writeButton.addEventListener('click', write);
  undoButton.addEventListener('click', undo);
  tickAll.addEventListener('click', () => {
    const changed = state.items.filter(item => state.reviews.get(item.id)?.changes.length), allTicked = changed.every(item => state.accepted.has(item.id));
    for (const item of changed) if (allTicked) state.accepted.delete(item.id); else state.accepted.add(item.id);
    renderReview();
  });
  modelButton.addEventListener('click', loadModels);
  paintApi(); renderPrompts(); render();
  return {
    button, sheet, open, close, reset, check,
    dispose() { disposed = true; running?.abort(); close(); sheet.remove(); button.remove(); },
  };
}
const pickerCss=":host{--ink-0:#141423;--ink-1:#1e1e32;--ink-2:#11111d;--surface:#252035;--surface-hover:#2f2a42;--raised-a:#393045;--raised-b:#292536;--field:#252035;--well-a:rgba(42, 34, 58, .85);--well-b:rgba(14, 15, 27, .94);--shade-rgb:12 11 20;--accent-rgb:176 142 92;--gold:#dfc080;--gold-rgb:223 192 128;--gold-bright:#ffd700;--gold-soft:#d7bb7c;--gold-dim:#8b7355;--frame-rgb:139 115 85;--glow-rgb:120 100 190;--hairline-rgb:255 215 0;--sheen-rgb:255 240 220;--accent-text:#f0dfb9;--accent-label:#e0cb9d;--selected-bg:#3a3045;--btn-a:#776044;--btn-b:#5b4b3e;--btn-hover-a:#856d4f;--btn-hover-b:#665342;--btn-text:#fff0ca;--btn-line-rgb:209 179 118;--focus:#ffe2a0;--text:#e8d5b7;--text-soft:#d2c3ab;--text-key:#c7b4e2;--text-muted:#c9c0d0;--neutral-rgb:200 188 208;--neutral-text:#ece0cd;--scrollbar:#927753;--panel-bg:linear-gradient(180deg, rgba(30, 30, 50, .95) 0%, rgba(20, 20, 35, .98) 100%);--panel-border:2px solid #8b7355;--topline:linear-gradient(90deg, transparent, #ffd700, transparent);--topline-left:0px;--topline-width:100%;--topline-height:3px;--header-bg:linear-gradient(90deg, #2d2d44 0%, #3d3d5c 50%, #2d2d44 100%);--header-hover:linear-gradient(90deg, #3d3d5c 0%, #4d4d6c 50%, #3d3d5c 100%);--header-line:#8b7355;--title-shadow:0 0 10px rgba(255, 215, 0, .3);--row-bg:rgba(0, 0, 0, .3);--row-border:rgba(139, 115, 85, .3);--row-edge:rgba(139, 115, 85, .3);--heading:#dfc080;--entry-text:#d2cbdc;--entry-current:#f4d98d;--icon-glow:0 0 10px rgba(255, 215, 0, .5);--font-display:\"Noto Serif SC\", \"Source Han Serif SC\", \"Source Han Serif CN\", serif;--font-body:\"Noto Sans SC\", \"Source Han Sans SC\", \"Source Han Sans CN\", \"PingFang SC\", \"Microsoft YaHei\", sans-serif}\n:host([data-dlc-theme=\"amethyst\"]){--ink-0:#141423;--ink-1:#1e1e32;--ink-2:#11111d;--surface:#252035;--surface-hover:#2f2a42;--raised-a:#393045;--raised-b:#292536;--field:#252035;--well-a:rgba(42, 34, 58, .85);--well-b:rgba(14, 15, 27, .94);--shade-rgb:12 11 20;--accent-rgb:176 142 92;--gold:#dfc080;--gold-rgb:223 192 128;--gold-bright:#ffd700;--gold-soft:#d7bb7c;--gold-dim:#8b7355;--frame-rgb:139 115 85;--glow-rgb:120 100 190;--hairline-rgb:255 215 0;--sheen-rgb:255 240 220;--accent-text:#f0dfb9;--accent-label:#e0cb9d;--selected-bg:#3a3045;--btn-a:#776044;--btn-b:#5b4b3e;--btn-hover-a:#856d4f;--btn-hover-b:#665342;--btn-text:#fff0ca;--btn-line-rgb:209 179 118;--focus:#ffe2a0;--text:#e8d5b7;--text-soft:#d2c3ab;--text-key:#c7b4e2;--text-muted:#c9c0d0;--neutral-rgb:200 188 208;--neutral-text:#ece0cd;--scrollbar:#927753;--panel-bg:linear-gradient(180deg, rgba(30, 30, 50, .95) 0%, rgba(20, 20, 35, .98) 100%);--panel-border:2px solid #8b7355;--topline:linear-gradient(90deg, transparent, #ffd700, transparent);--topline-left:0px;--topline-width:100%;--topline-height:3px;--header-bg:linear-gradient(90deg, #2d2d44 0%, #3d3d5c 50%, #2d2d44 100%);--header-hover:linear-gradient(90deg, #3d3d5c 0%, #4d4d6c 50%, #3d3d5c 100%);--header-line:#8b7355;--title-shadow:0 0 10px rgba(255, 215, 0, .3);--row-bg:rgba(0, 0, 0, .3);--row-border:rgba(139, 115, 85, .3);--row-edge:rgba(139, 115, 85, .3);--heading:#dfc080;--entry-text:#d2cbdc;--entry-current:#f4d98d;--icon-glow:0 0 10px rgba(255, 215, 0, .5)}\n:host([data-dlc-theme=\"night-gold\"]){--ink-0:#090c12;--ink-1:#0e121a;--ink-2:#0a0d14;--surface:#151a23;--surface-hover:#1b212c;--raised-a:#1f2531;--raised-b:#161b25;--field:#121721;--well-a:rgba(25, 30, 41, .92);--well-b:rgba(10, 13, 19, .96);--shade-rgb:5 7 11;--accent-rgb:185 149 89;--gold:#c9a463;--gold-rgb:201 164 99;--gold-bright:#e4cb92;--gold-soft:#b99559;--gold-dim:#8f7650;--frame-rgb:157 126 74;--glow-rgb:117 92 51;--hairline-rgb:215 183 121;--sheen-rgb:255 244 218;--accent-text:#f0dfb9;--accent-label:#dcc79f;--selected-bg:#211d16;--btn-a:#6d5732;--btn-b:#4d3d24;--btn-hover-a:#7d653b;--btn-hover-b:#5a482a;--btn-text:#fff0c4;--btn-line-rgb:214 180 112;--focus:#f0d79a;--text:#e4dccb;--text-soft:#c2b9a8;--text-key:#a39985;--text-muted:#948e83;--neutral-rgb:185 174 153;--neutral-text:#e7ddca;--scrollbar:#6b5838;--panel-bg:radial-gradient(120% 150% at 0% 0%, rgba(117, 92, 51, .12), transparent 46%), linear-gradient(160deg, #0e121a 0%, #090c12 60%, #0a0d14 100%);--panel-border:1px solid rgba(157, 126, 74, .36);--topline:linear-gradient(90deg, transparent, rgba(215, 183, 121, .62), transparent);--topline-left:18px;--topline-width:min(34%, 190px);--topline-height:1px;--header-bg:linear-gradient(90deg, rgba(185, 149, 89, .06), transparent 56%);--header-hover:rgba(185, 149, 89, .05);--header-line:rgba(185, 149, 89, .13);--title-shadow:none;--row-bg:rgba(255, 255, 255, .02);--row-border:rgba(185, 149, 89, .13);--row-edge:rgba(185, 149, 89, .16);--heading:#c9a463;--entry-text:#c2b9a8;--entry-current:#e4cb92;--icon-glow:none}\n:host([data-dlc-theme=\"frost-silver\"]){--ink-0:#0a0e14;--ink-1:#111821;--ink-2:#0b1017;--surface:#151c26;--surface-hover:#1c2532;--raised-a:#1d2531;--raised-b:#151c26;--field:#10161f;--well-a:rgba(24, 32, 44, .92);--well-b:rgba(9, 13, 19, .96);--shade-rgb:4 7 11;--accent-rgb:150 166 184;--gold:#b4c3d3;--gold-rgb:180 195 211;--gold-bright:#e2eaf3;--gold-soft:#a2b2c3;--gold-dim:#6d7b8a;--frame-rgb:112 128 146;--glow-rgb:78 104 138;--hairline-rgb:205 220 236;--sheen-rgb:232 240 250;--accent-text:#e6edf5;--accent-label:#bccad8;--selected-bg:#1b2533;--btn-a:#4a5d72;--btn-b:#34465a;--btn-hover-a:#566b82;--btn-hover-b:#3d5167;--btn-text:#f1f6fc;--btn-line-rgb:168 188 210;--focus:#d6e6f7;--text:#e3e8ee;--text-soft:#b8c1cc;--text-key:#8e9aa8;--text-muted:#8a95a2;--neutral-rgb:162 174 188;--neutral-text:#e3e8ef;--scrollbar:#4e5e70;--panel-bg:radial-gradient(120% 150% at 0% 0%, rgba(78, 104, 138, .14), transparent 46%), linear-gradient(160deg, #111821 0%, #0a0e14 60%, #0b1017 100%);--panel-border:1px solid rgba(112, 128, 146, .4);--topline:linear-gradient(90deg, transparent, rgba(205, 220, 236, .62), transparent);--topline-left:18px;--topline-width:min(34%, 190px);--topline-height:1px;--header-bg:linear-gradient(90deg, rgba(150, 166, 184, .08), transparent 56%);--header-hover:rgba(150, 166, 184, .06);--header-line:rgba(150, 166, 184, .16);--title-shadow:none;--row-bg:rgba(255, 255, 255, .022);--row-border:rgba(150, 166, 184, .14);--row-edge:rgba(150, 166, 184, .2);--heading:#b4c3d3;--entry-text:#b8c1cc;--entry-current:#e2eaf3;--icon-glow:none}\n/* 战斗行动选择器：配色来自主题变量（由 themes.js 生成，插在本表之前）。\n   只有“战斗行动”大标题使用亮金（gold-bright）；小标题用 heading（正文面板“回合初站位”的颜色），图标用各自的语义色。\n   蓝色＝正在编辑、绿色＝已完成为固定色，不随主题变化。 */\n:host{--card:var(--surface);--card-hover:var(--surface-hover);--card-line:rgb(var(--accent-rgb) / .2);--field-line:rgb(var(--accent-rgb) / .32);--line:rgb(var(--accent-rgb) / .13);--line-mid:rgb(var(--accent-rgb) / .26);--line-strong:rgb(var(--accent-rgb) / .48);--active:#6fb2f0;--active-bg:#1c2f45;--active-text:#c6e3fc;--ready:#6cc79a;--ready-bg:#1b3a2f;--ready-text:#c6f0d8;--violet-line:rgba(170,140,230,.32);font:14px/1.55 var(--font-body);color:var(--text);color-scheme:dark}\n*,*::before,*::after{box-sizing:border-box}[hidden]{display:none!important}button,input,select,textarea{font:inherit;color:inherit}button{cursor:pointer}button:disabled{cursor:not-allowed;opacity:.45}button:focus-visible,input:focus-visible,select:focus-visible,textarea:focus-visible{outline:2px solid var(--focus);outline-offset:2px}\n\n/* 入口与面板 */\n.launch{font:400 14px/1.5 var(--font-body);display:flex;align-items:center;gap:8px;min-height:44px;padding:9px 15px;border:1px solid rgb(var(--accent-rgb) / .58);border-radius:24px;background:linear-gradient(160deg,var(--raised-b),var(--ink-2));color:var(--heading);box-shadow:0 4px 16px rgba(0,0,0,.45),inset 0 1px 0 rgb(var(--sheen-rgb) / .05);touch-action:none;user-select:none;transition:border-color .18s ease}\n.launch:hover{border-color:rgb(var(--gold-rgb) / .8)}.launch[aria-expanded=\"true\"]{background:linear-gradient(160deg,var(--selected-bg),var(--ink-2));border-color:var(--gold)}.launch svg{width:21px;height:21px;color:var(--heading)}.launch:focus-visible{outline-color:var(--focus)}\n.picker{position:absolute;right:0;bottom:54px;width:min(800px,calc(100vw - 24px));max-height:min(88vh,960px);display:flex;flex-direction:column;overflow:hidden;isolation:isolate;border:var(--panel-border);border-radius:12px;background:var(--panel-bg),var(--ink-0);box-shadow:0 14px 44px rgba(0,0,0,.6),inset 0 1px 0 rgb(var(--sheen-rgb) / .04)}\n/* The host carries all:initial inline, so the chosen body font is set on the panel itself. */\n.picker{font-family:var(--font-body)}\n.picker::before{content:\"\";position:absolute;z-index:1;top:0;left:var(--topline-left);width:var(--topline-width);height:var(--topline-height);background:var(--topline);pointer-events:none}\n.bar{display:flex;align-items:center;gap:6px;padding:10px 14px;border-bottom:1px solid var(--header-line);background:var(--header-bg)}.handle{flex:1;font-family:var(--font-display);font-size:17px;font-weight:600;letter-spacing:2px;color:var(--gold-bright);text-shadow:var(--title-shadow);cursor:move;user-select:none;touch-action:none}.icon{border:1px solid transparent;background:transparent;border-radius:7px;min-width:32px;height:32px;padding:2px 7px;color:var(--text-soft);transition:color .15s ease,background-color .15s ease,border-color .15s ease}.icon:hover{color:var(--accent-text);background:rgb(var(--accent-rgb) / .09);border-color:rgb(var(--accent-rgb) / .28)}.body{min-height:0;overflow:auto;overscroll-behavior:contain;padding:14px;scrollbar-width:thin;scrollbar-color:var(--scrollbar) transparent}\n\n/* 基础控件 */\n.source{font-size:12px;color:var(--text-muted);margin:0 0 10px}.warning{font-size:12px;color:#ecc58a;margin:8px 0;white-space:pre-wrap}.tools{display:flex;align-items:center;flex-wrap:wrap;gap:7px;margin:8px 0}.tools label{display:flex;align-items:center;gap:6px;font-size:12px;color:var(--text-soft)}.tools select{max-width:230px}.tools input[type=number]{width:80px}\nselect,input[type=number],input[type=text],textarea{border:1px solid var(--field-line);border-radius:6px;background:var(--field);padding:6px 8px;min-width:0;transition:border-color .15s ease}select:hover,input[type=number]:hover,input[type=text]:hover,textarea:hover{border-color:var(--line-strong)}select{max-width:100%}select option{background:var(--surface);color:var(--text)}input::placeholder,textarea::placeholder{color:var(--text-muted);opacity:1}\n.small{font-size:12px}.muted{color:var(--text-muted)}.text-button{background:rgba(255,255,255,.03);border:1px solid var(--line-mid);border-radius:6px;padding:5px 9px;color:var(--accent-label);transition:border-color .15s ease,background-color .15s ease}.text-button:hover{background:rgb(var(--accent-rgb) / .09);border-color:var(--line-strong);color:var(--accent-text)}\n.actor-description{margin:5px 0 10px;padding:7px 10px;border-left:2px solid rgba(181,154,232,.55);border-radius:0 5px 5px 0;background:rgb(var(--accent-rgb) / .05);color:var(--text-soft);font-size:12px}\n\n/* 资源：与战斗美化正则相同的色块和 2px 比例轨道 */\n.resource-line{display:flex;flex-wrap:wrap;align-items:center;gap:6px 8px;max-width:100%;margin:5px 0 8px;color:var(--text-soft);font-size:12px}\n.resource-tag{position:relative;display:inline-flex;align-items:center;gap:5px;min-width:0;max-width:100%;padding:2px 8px 5px;border:0;border-radius:4px;color:#fff;font-size:13px;font-weight:600;line-height:1.55;vertical-align:middle;white-space:normal;overflow-wrap:anywhere;text-shadow:0 1px 0 rgba(0,0,0,.25)}\n.resource-icon{display:inline-flex;align-items:center;justify-content:center;flex:0 0 13px;width:13px;height:15px;color:inherit}.resource-icon svg{display:block;width:13px;height:13px;fill:currentColor}.resource-text{display:block;min-width:0;max-width:100%;white-space:normal;overflow-wrap:anywhere;font-variant-numeric:tabular-nums}\n.resource-hp{background:linear-gradient(135deg,#b03a35,#852a27)}.resource-hp.resource-low,.resource-hp.resource-empty{background:linear-gradient(135deg,#c46a27,#8d4419)}.resource-mp{background:linear-gradient(135deg,#2f66a3,#234c7e)}.resource-mp.resource-low,.resource-mp.resource-empty{background:linear-gradient(135deg,#1b7b70,#135a53)}.resource-sp{background:linear-gradient(135deg,#358657,#25633f)}.resource-sp.resource-low,.resource-sp.resource-empty{background:linear-gradient(135deg,#ad8024,#805e1a)}\n.resource-meter{position:absolute;bottom:1px;left:3px;right:3px;height:2px;border-radius:2px;overflow:hidden;background:rgba(0,0,0,.3);pointer-events:none}.resource-meter-fill{display:block;width:0;max-width:100%;height:100%;border-radius:2px;background:currentColor;opacity:.85}.resource-tag.resource-neutral{padding-bottom:2px;background:#2b3039;color:#b8bdc6;text-shadow:none}.resource-tag.resource-unknown{padding-bottom:2px}.resource-neutral .resource-meter,.resource-unknown .resource-meter{display:none}\n\n/* 坐标轴 */\n.axis-box{margin-bottom:14px;border:1px solid var(--line-mid);border-radius:9px;overflow:hidden;background:linear-gradient(165deg,var(--well-a),var(--well-b))}.axis-caption{display:flex;align-items:center;flex-wrap:wrap;gap:8px;padding:9px 11px;border-bottom:1px solid var(--line);font-size:12px;color:var(--text-muted)}.axis-caption strong{font-family:var(--font-display);color:var(--heading);font-size:14px;letter-spacing:.06em}.axis-scroll{overflow-x:auto;overflow-y:hidden;overscroll-behavior-x:contain;overscroll-behavior-y:auto;scrollbar-width:thin;scrollbar-color:var(--scrollbar) transparent}\n.axis{display:flex;align-items:stretch;min-width:100%;padding:8px 6px 0;gap:3px}.axis-cell{position:relative;display:flex;flex:1 0 80px;flex-direction:column;justify-content:flex-end;min-height:90px;max-width:180px;border:1px solid transparent;border-radius:5px 5px 0 0;background:rgba(255,255,255,.012);padding:3px 3px 0}.axis-cell.in-range{background:rgba(110,170,230,.1);border-color:rgba(110,170,230,.4)}.axis-cell.covered{background:rgb(var(--gold-rgb) / .15);border-color:rgb(var(--gold-rgb) / .52)}.axis-cell.is-center{box-shadow:inset 0 0 0 1px var(--gold)}.axis-cell.is-origin .position{color:#e6dcf6;border-top-color:#b9a2e0}.axis-cell.is-planned::before{content:\"移动后\";color:#cdb8f2;text-align:center;font-size:11px}\n.position{display:block;width:100%;padding:6px 2px;margin-top:5px;border:0;border-top:2px solid rgb(var(--accent-rgb) / .62);background:transparent;color:var(--accent-label);font-size:12px;font-variant-numeric:tabular-nums}.position:disabled{opacity:.6}.position:not(:disabled):hover{background:rgb(var(--gold-rgb) / .16)}\n.unit{display:block;width:100%;padding:5px 4px;margin:2px 0;text-align:center;overflow-wrap:anywhere;border:1px solid rgb(var(--neutral-rgb) / .32);border-radius:5px;background:linear-gradient(160deg,var(--raised-a),var(--raised-b));font-size:11px;color:var(--text)}.unit.blue{color:#cfe3f7;border-color:#5f93c8;background:linear-gradient(160deg,#1e3753,#152740)}.unit.red{color:#f6d3d6;border-color:#c0727a;background:linear-gradient(160deg,#4d252c,#351a20)}.unit.chosen{box-shadow:inset 0 0 0 1px var(--gold),0 0 10px rgba(238,208,117,.2)}.unit.affected{border-style:solid;border-color:var(--gold)}.unit:not(:disabled):hover{filter:brightness(1.18)}.unit small{display:block;font-size:10px;opacity:.75}\n.axis-legend{padding:7px 11px;display:flex;gap:12px;flex-wrap:wrap;font-size:11px;color:var(--text-muted)}.legend-dot{display:inline-block;width:9px;height:9px;margin-right:4px;border-radius:2px}.range-dot{background:#7cb9e0}.cover-dot{background:var(--gold)}.origin-dot{background:#b39be6}.axis-detail{padding:0 11px 9px;font-size:12px;overflow-wrap:anywhere;color:var(--accent-label)}\n.axis-cell.is-target{box-shadow:inset 0 0 0 1px var(--gold)}.target-choice-box,.movement-entry{cursor:pointer}.target-choice-box:focus-visible,.movement-entry:focus-visible{outline:2px solid #b5dfff;outline-offset:2px}\n.axis-cell:has(.position:not(:disabled)){cursor:pointer}.position:not(:disabled)::before{content:\"\";position:absolute;inset:0;border-radius:5px 5px 0 0}.axis-cell .unit{position:relative;z-index:1}.axis-cell:has(.position:not(:disabled):hover){box-shadow:inset 0 0 0 1px #97c6ed}.axis-cell:has(.position:focus-visible){outline:2px solid #b5dfff;outline-offset:-2px}\n\n/* 分区与技能卡 */\n.section{margin:14px 0;border:1px solid var(--line-mid);border-radius:9px;background:rgba(255,255,255,.015);overflow:hidden}.section-title{display:flex;align-items:center;gap:8px;margin:0;padding:10px 12px;font-family:var(--font-display);font-size:15px;letter-spacing:.04em;color:var(--heading);background:var(--header-bg);border-bottom:1px solid var(--header-line)}.section-title small{margin-left:auto;font-family:var(--font-body);font-size:11px;letter-spacing:0;color:var(--text-muted);font-weight:400}\n.group-title{display:flex;align-items:center;gap:7px;margin:0;padding:10px 11px 0;font-size:12px;line-height:1.5;font-weight:600;color:var(--accent-label);letter-spacing:.5px}.group-title svg{flex:none;width:15px;height:15px}.builtin-group{background:linear-gradient(120deg,rgb(var(--accent-rgb) / .07),transparent 70%);border-bottom:1px solid var(--line)}.builtin-group .group-title,.skills-group .group-title{color:#c9bde0}\n.builtin-list{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:7px;padding:9px 10px 11px}.attack-section .builtin-list{grid-template-columns:repeat(2,minmax(0,1fr))}\n.skill-list{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:7px;padding:10px;max-height:340px;overflow:auto;scrollbar-width:thin;scrollbar-color:var(--scrollbar) transparent}\n.skill{display:flex;flex-direction:column;align-items:stretch;gap:6px;text-align:left;width:100%;min-width:0;padding:9px 10px;border:1px solid var(--card-line);border-radius:7px;background:var(--card);color:var(--text);transition:background-color .12s,border-color .12s}.skill:hover{border-color:var(--line-strong);background:var(--card-hover)}.skill.selected{border-color:var(--gold);background:var(--selected-bg);box-shadow:inset 3px 0 var(--gold)}\n.skill-heading{display:flex;align-items:center;gap:7px;min-width:0;flex-wrap:wrap}.skill-heading .skill-name{flex:1;min-width:50px}.skill-name{font-weight:600;color:var(--accent-text);overflow-wrap:anywhere;line-height:1.45}.skill-name small{float:none;display:inline-block;margin-left:6px;font-size:10px;font-weight:400;color:var(--text-muted)}\n.skill-icon{display:inline-flex;align-items:center;justify-content:center;flex:0 0 28px;width:28px;height:28px;border:1px solid rgba(181,154,232,.32);border-radius:7px;background:rgba(150,118,214,.1);color:#c9b2ef}.skill-icon svg{display:block;width:17px;height:17px;flex:none}\n.skill-status{flex:none;font-size:10px;line-height:1.6;white-space:nowrap;border:1px solid transparent;border-radius:4px;padding:1px 4px;color:var(--text-muted)}.skill-status:empty{display:none}\n.cost{font-size:12px;color:var(--accent-label)}.tags{display:flex;flex-wrap:wrap;gap:3px}.tag{--tone:var(--text-muted);--tone-text:var(--accent-label);--tone-bg:rgb(var(--accent-rgb) / .05);--tone-line:rgb(var(--accent-rgb) / .3);display:inline-block;border:1px solid var(--tone-line);border-radius:4px;padding:1px 5px;font-size:11px;color:var(--tone-text);background:var(--tone-bg);overflow-wrap:anywhere}.empty{padding:14px;color:var(--text-muted);font-size:12px}\n.builtin-card{position:relative;padding:9px 8px;border-color:rgba(170,140,230,.24);border-top-color:rgba(181,154,232,.55);background:linear-gradient(160deg,var(--raised-a),var(--surface));border-top-width:2px}.builtin-card:hover{border-color:rgba(181,154,232,.5);background:linear-gradient(160deg,var(--surface-hover),var(--raised-a))}.builtin-card .skill-name{color:var(--accent-text);font-size:13px}.builtin-card .skill-heading{gap:6px}.builtin-card .cost{font-size:11px;color:var(--accent-label)}.builtin-card .tags{gap:3px}.builtin-card .tag{font-size:10px;padding:1px 4px}\n.skill.is-configuring{border-color:var(--active);background:var(--active-bg);box-shadow:inset 3px 0 var(--active)}.skill.is-configuring .skill-icon{color:#a6d3fb;background:rgba(111,178,240,.14);border-color:rgba(134,196,255,.6)}.skill.is-configuring .skill-status{color:var(--active-text);background:rgba(105,181,243,.13);border-color:rgba(134,196,255,.45)}\n.skill.is-ready{border-color:var(--ready);background:var(--ready-bg);box-shadow:inset 3px 0 var(--ready)}.skill.is-ready .skill-icon{color:#9fe3bd;background:rgba(108,199,154,.13);border-color:rgba(133,215,169,.6)}.skill.is-ready .skill-status{color:var(--ready-text);background:rgba(119,217,158,.12);border-color:rgba(133,215,169,.45)}\n\n/* 品质色属于名称与标签；蓝绿图标保留选择状态含义 */\n[data-quality=\"唯一\"]{--quality-color:#50e0dc}[data-quality=\"神话\"]{--quality-color:#ff8585}[data-quality=\"传说\"]{--quality-color:#ffb35c}[data-quality=\"史诗\"]{--quality-color:#ce9cff}[data-quality=\"稀有\"]{--quality-color:#8bbbff}[data-quality=\"优良\"]{--quality-color:#8bddaa}[data-quality=\"普通\"]{--quality-color:#ece8df}\n.ascension-name[data-quality]{color:var(--quality-color)}.ascension-symbol{margin-left:.35em}.ascension-symbol,.ascension-icon{font-family:\"Segoe UI Historic\",\"Noto Sans Egyptian Hieroglyphs\",sans-serif;font-weight:400}.ascension-icon{line-height:1}\n.skill[data-quality] .skill-name,.skill[data-quality] .quality-label,.chosen-heading>[data-quality],.category-selected-skill[data-quality]{color:var(--quality-color)}.skill[data-quality] .quality-label{border:1px solid currentColor;border-radius:3px;padding:0 4px;line-height:1.55}\n\n/* 已选技能、目标与位移 */\n.chosen-detail{border-top:1px solid var(--line);padding:10px 12px;background:rgba(0,0,0,.18)}.chosen-heading{display:flex;justify-content:space-between;align-items:center;gap:5px;margin-bottom:7px;color:var(--accent-text);font-size:13px}.detail-text{font-size:12px;white-space:pre-wrap;color:var(--text-soft);margin:5px 0}details{font-size:12px;margin:7px 0;color:var(--text-soft)}summary{cursor:pointer;color:var(--accent-label)}\n.target{padding:8px 9px;margin:6px 0;border:1px solid var(--card-line);border-radius:7px;background:var(--card)}.target.active{border-color:var(--active);background:var(--active-bg)}.target-head{display:flex;align-items:center;flex-wrap:wrap;gap:5px;margin-bottom:5px}.target-tab{border:0;background:transparent;padding:0;text-align:left;color:var(--accent-text);font-weight:600;font-size:12px}.target-type{font-size:11px;color:var(--text-muted)}\n.target-controls{display:flex;align-items:center;flex-wrap:wrap;gap:6px;font-size:13px}.target-controls select{flex:1;max-width:100%;min-width:140px}.target-controls input[type=number]{width:86px}.target-controls input[type=text]{width:100%}.target-state{margin-top:5px;font-size:12px;color:#a9dcbc}.target-help{font-size:11px;color:var(--text-muted);margin-top:4px}\n.manual-range{display:flex;align-items:center;gap:6px;margin-bottom:6px;color:#ecc58a;font-size:11px}.manual-range input{width:76px!important}.editor-row{display:flex;align-items:center;gap:7px;margin:6px 0}.editor-row .unit-name{flex:1;overflow-wrap:anywhere}.editor-row input{width:78px}.editor-row select{width:80px}\n.settings{padding:0 10px 10px}.other{padding:10px 12px}.other textarea{display:block;width:100%;min-height:76px;resize:vertical;line-height:1.6}.preview{white-space:pre-wrap;overflow-wrap:anywhere;color:var(--text-soft);padding:7px;font-size:12px;max-height:180px;overflow:auto}\n.item-target-binding{margin:9px 0;padding:9px;border:1px solid rgba(111,178,240,.45);border-radius:7px;background:#15243a}.item-target-label{display:flex;flex-direction:column;gap:6px;font-size:12px;color:var(--accent-label)}.item-target-choice{width:100%;min-height:36px}.item-target-binding .target-help{margin-bottom:0}\n\n/* 页脚 */\n.footer{flex:none;display:flex;align-items:center;gap:10px;padding:11px 14px;border-top:1px solid var(--header-line);background:var(--header-bg)}.feedback{flex:1;font-size:12px;color:var(--text-soft);white-space:pre-wrap}\n.confirm{min-width:92px;min-height:38px;border:1px solid rgb(var(--btn-line-rgb) / .75);border-radius:7px;background:linear-gradient(160deg,var(--btn-a),var(--btn-b));color:var(--btn-text);font-weight:600;letter-spacing:.08em;box-shadow:inset 0 1px 0 rgb(var(--sheen-rgb) / .12)}.confirm:hover{background:linear-gradient(160deg,var(--btn-hover-a),var(--btn-hover-b))}.confirm:disabled{opacity:.5}\n.fill-composer{min-width:66px;min-height:38px;padding:7px 12px;border:1px solid var(--line-strong);border-radius:7px;background:rgba(255,255,255,.03);color:var(--text);font-weight:600;letter-spacing:.08em}.fill-composer:hover{background:rgb(var(--accent-rgb) / .1)}.fill-composer:disabled{opacity:.5}.footer .confirm{white-space:nowrap}.footer .feedback{min-width:0}\n@media(max-width:560px){.picker{max-height:calc(100dvh - 85px)}.body{padding:9px}.skill-list{grid-template-columns:minmax(0,1fr);max-height:320px}.tools select{max-width:190px}.axis-cell{flex-basis:74px}.section-title{font-size:14px}.footer{padding:9px}.bar{padding:9px 11px}.handle{font-size:16px}.target-controls select{min-width:110px}}\n@media(max-width:700px){.builtin-list{grid-template-columns:repeat(2,minmax(0,1fr))}}\n@media(max-width:560px){.section-title small{max-width:48%;text-align:right}.builtin-list{gap:6px;padding:9px 8px}.builtin-card .skill-heading{gap:5px}.builtin-card .skill-name{min-width:40px;font-size:12px}.builtin-card .skill-icon{flex-basis:24px;width:24px;height:24px}.skill-icon svg{width:16px;height:16px}.actor-description{font-size:11px}.attack-section .builtin-list{grid-template-columns:minmax(0,1fr)}}\n\n/* 队友行动计划 */\n.plans-section .section-title small{color:var(--text-soft)}.plans-list{display:flex;flex-direction:column;gap:7px;padding:10px}\n.plan-row{display:grid;grid-template-columns:minmax(0,1fr) auto auto;align-items:center;gap:9px;padding:9px 10px;border:1px solid var(--card-line);border-radius:7px;background:var(--card)}.plan-row.current{border-color:var(--gold);background:var(--selected-bg);box-shadow:inset 3px 0 var(--gold)}\n.plan-main{display:flex;flex-direction:column;align-items:stretch;gap:4px;min-width:0;padding:2px 4px;border:0;border-radius:4px;background:transparent;text-align:left;color:var(--text)}.plan-main:hover{background:rgba(255,255,255,.03)}.plan-name{font-size:13px;font-weight:600;line-height:1.5;overflow-wrap:anywhere;color:var(--accent-text)}.plan-summary{font-size:12px;line-height:1.55;white-space:pre-line;overflow-wrap:anywhere;color:var(--text-soft)}\n.plan-status{display:inline-flex;align-items:center;justify-content:center;flex:none;max-width:100%;padding:2px 6px;border:1px solid rgb(var(--accent-rgb) / .3);border-radius:4px;font-size:11px;line-height:1.65;white-space:nowrap;color:var(--text-soft);background:rgb(var(--accent-rgb) / .06)}.plan-status.ready{color:var(--ready-text);border-color:rgba(133,215,169,.45);background:rgba(119,217,158,.12)}.plan-status.configuring{color:var(--active-text);border-color:rgba(134,196,255,.45);background:rgba(105,181,243,.13)}.plan-status.unavailable{color:#f2cfac;border-color:rgba(227,183,123,.5);background:rgba(214,166,109,.11)}\n.plan-remove{display:inline-flex;align-items:center;justify-content:center;flex:none;min-width:34px;min-height:34px;padding:4px 7px;border:1px solid rgba(214,140,150,.3);border-radius:6px;background:rgba(0,0,0,.2);color:#e6c3c9;line-height:1.4}.plan-remove:hover{border-color:rgba(224,140,152,.55);background:rgba(189,125,140,.14);color:#ffdae1}.plan-remove svg{width:15px;height:15px;flex:none}.plans-empty{padding:14px 12px;font-size:12px;line-height:1.65;color:var(--text-muted)}\n@media(max-width:560px){.plans-list{padding:8px;gap:6px}.plan-row{grid-template-columns:minmax(0,1fr) auto;gap:5px 8px;padding:8px}.plan-main{grid-column:1;grid-row:1}.plan-name{font-size:12px}.plan-summary{font-size:11px}.plan-status{grid-column:1;grid-row:2;justify-self:start;margin-left:4px}.plan-remove{grid-column:2;grid-row:1 / 3;min-width:40px;min-height:40px}.plans-empty{padding:12px 10px}}\n\n/* 可折叠的行动类别，标题行保留已选目标摘要 */\n.section-title.category-heading{display:block;padding:0}.category-toggle{display:grid;grid-template-columns:auto minmax(0,1fr) 20px;align-items:start;gap:8px 12px;width:100%;min-width:0;min-height:44px;padding:11px 12px;border:0;border-radius:0;background:transparent;color:inherit;text-align:left;font-weight:inherit}.category-toggle:hover{background:var(--header-hover)}.category-toggle:focus-visible{outline-offset:-3px}\n.category-title{display:inline-flex;align-items:center;gap:8px;min-width:0;font-size:15px;line-height:1.55;color:var(--heading);white-space:nowrap}.category-summary{min-width:0;align-self:center;font-family:var(--font-body);font-size:12px;line-height:1.7;font-weight:400;letter-spacing:0;white-space:pre-wrap;overflow-wrap:anywhere;word-break:normal;color:var(--text-soft)}.category-summary.is-configuring{color:#b6dcff}.category-summary.is-ready{color:#bfeacb}\n.category-chevron{display:inline-flex;align-items:center;justify-content:center;align-self:center;width:20px;height:22px;font-size:0;color:var(--gold-dim)}.category-chevron::before{content:\"\";display:block;width:8px;height:8px;border-right:2px solid currentColor;border-bottom:2px solid currentColor;transform:rotate(45deg);transform-origin:center;transition:transform .18s ease}.category-toggle[aria-expanded=\"false\"] .category-chevron::before{transform:rotate(-45deg)}.category-content{min-width:0}\n.builtin-note{font-size:12px;line-height:1.65;overflow-wrap:anywhere}@media(max-width:560px){.builtin-note{font-size:11px}}\n@media(max-width:560px){.category-toggle{grid-template-columns:minmax(0,1fr) 20px;gap:5px 8px;padding:10px}.category-title{grid-column:1;grid-row:1;font-size:14px;white-space:normal}.category-summary{grid-column:1;grid-row:2;font-size:11px;line-height:1.7}.category-chevron{grid-column:2;grid-row:1 / 3}.category-summary:empty{display:none}}\n\n/* 位移安排 */\n.movement-panel{margin:10px 0 0;padding:10px;background:var(--surface);border-color:rgba(160,140,200,.3);min-width:0}.movement-title{display:block;color:var(--accent-text);font-size:13px;margin-bottom:6px}.movement-entry{margin-top:8px;padding:8px;border:1px solid rgba(160,140,200,.26);border-radius:6px;min-width:0;background:var(--field)}.movement-entry.active{border-color:var(--active);background:var(--active-bg)}.movement-entry .target-tab{white-space:normal;overflow-wrap:anywhere;text-align:left}\n.movement-panel .manual-range{flex-wrap:wrap;min-width:0}.movement-panel .target-help{overflow-wrap:anywhere}.movement-panel label.small{display:flex;align-items:center;gap:5px;white-space:normal}.add-movement{margin-top:6px;font-size:11px;color:var(--text-muted)}\n@media(max-width:560px){.movement-panel{padding:8px}.movement-entry{padding:7px}.movement-title{font-size:12px}}\n\n/* 升格（权能 / 法则） */\n.ascension-heading{display:list-item;cursor:pointer;list-style-position:inside}.ascension-summary{display:inline;font-size:12px;color:var(--text-soft);font-weight:400;margin-left:12px;overflow-wrap:anywhere}.ascension-content{padding:12px}\n.ascension-card{margin-top:10px;border:1px solid var(--violet-line);border-radius:8px;background:var(--raised-b);overflow:hidden}.ascension-select{display:flex;align-items:center;gap:9px;width:100%;border:0;padding:10px 12px;background:transparent;text-align:left;color:var(--text)}.ascension-name{flex:1;font-weight:600}.ascension-icon{display:inline-flex;align-items:center;justify-content:center;flex:none;width:28px;height:28px;border:1px solid rgba(181,154,232,.42);border-radius:7px;color:#d4bdf7;background:rgba(150,118,214,.14);font-size:20px}.ascension-status{font-size:11px}\n.ascension-card.is-configuring{background:var(--active-bg);border-color:var(--active)}.ascension-card.is-configuring .ascension-icon{color:#a6d3fb;border-color:rgba(143,205,240,.7);background:rgba(82,150,194,.2)}.ascension-card.is-ready{background:var(--ready-bg);border-color:var(--ready)}.ascension-card.is-ready .ascension-icon{color:#a4e8c8;border-color:rgba(123,203,166,.7);background:rgba(81,168,129,.2)}.ascension-card.is-ready .ascension-status{color:#b5e3ce}\n.ascension-description{margin:0 12px 9px;color:var(--text-soft);font-size:12px}.ascension-description summary{cursor:pointer}.ascension-description>div{padding-top:7px;white-space:pre-wrap;overflow-wrap:anywhere;max-height:180px;overflow:auto}\n.ascension-usage,.ascension-custom-name{display:block;box-sizing:border-box;width:calc(100% - 24px);margin:0 12px 12px;padding:9px;border:1px solid rgba(181,154,232,.36);border-radius:6px;background:var(--field);color:var(--text);font:inherit;font-size:13px}.ascension-usage{min-height:84px;resize:vertical}.ascension-usage::placeholder,.ascension-custom-name::placeholder{color:var(--text-muted)}\n@media(max-width:560px){.footer{gap:7px;flex-wrap:wrap}.footer .feedback{flex-basis:100%}.fill-composer{margin-left:auto}.ascension-content{padding:9px}.ascension-summary{display:block;margin-left:18px;margin-top:5px}}\n.section-title .ascension-summary{margin-left:12px;max-width:none;text-align:left}.section-title .ascension-summary:empty{display:none}@media(max-width:560px){.section-title .ascension-summary{margin-left:18px}}\n.ascension-cost{padding:0 12px 9px}\n\n/* 效果与目标配对、选择顺序 */\n.movement-binding{display:flex;flex-wrap:wrap;gap:8px}.movement-binding>.movement-title,.movement-binding>.target-help,.movement-binding>.warning{width:100%}.movement-binding label{display:flex;align-items:center;flex-wrap:wrap;gap:6px;max-width:100%}.movement-binding select{max-width:100%;min-width:0}\n.effect-bindings{margin:8px 0;min-width:0;font-size:12px;line-height:1.45}.effect-bindings>.target-help{margin:4px 0 6px}.effect-binding{display:grid;grid-template-columns:minmax(0,1fr) minmax(180px,1.25fr);align-items:center;gap:6px;min-width:0;padding:5px 7px;margin:4px 0}.effect-binding-heading{display:flex;align-items:center;flex-wrap:wrap;gap:3px 7px;min-width:0}.effect-name{color:var(--accent-text);font-size:12px;overflow-wrap:anywhere}.effect-binding-status{font-size:10px;white-space:nowrap;color:#a9dcbc}\n.effect-binding .target-controls{display:flex;flex-wrap:wrap;gap:5px;margin:0;min-width:0}.effect-binding .target-controls .effect-target-binding{flex:1;min-width:0;max-width:100%;font-size:12px;line-height:1.4;min-height:32px;padding:4px 7px}.effect-bindings .text-button{white-space:normal;font-size:11px;line-height:1.4;min-height:30px;padding:4px 7px}.effect-target-binding:disabled{opacity:1;color:#b6dcc8}\n@media(max-width:560px){.effect-binding{grid-template-columns:minmax(0,1fr);gap:4px}.effect-binding .target-controls .effect-target-binding{min-width:110px}}\n.selection-sequence{margin-top:9px;min-width:0}.sequence-heading{font-size:12px;line-height:1.5;color:var(--heading)}.selection-sequence>.target{margin:7px 0}.selection-sequence>.movement-panel{border-left:3px solid #9f86c4;background:var(--surface)}.selection-sequence .movement-title{font-size:12px;line-height:1.55;overflow-wrap:anywhere}.movement-pending-list{margin-top:10px}.movement-unplaced .target-help{margin-bottom:2px}\n[data-choice-kind].is-ready,.movement-panel.is-ready,.selection-sequence>.movement-panel.is-ready{border-color:var(--ready);background:var(--ready-bg)}\n[data-choice-kind].active{border-color:var(--active);background:var(--active-bg)}\n@media(prefers-reduced-motion:reduce){.skill,.launch,.icon,.text-button,.category-chevron::before{transition:none}}\n\n/* 行动类别图标：与正文战斗面板、战斗目录同一图标和颜色（战术动作＝骑士，攻击行动＝准星） */\n.category-icon{display:inline-flex;flex:none;width:17px;height:17px}.category-icon svg{display:block;width:100%;height:100%}.category-name{min-width:0}\n@media(max-width:560px){.category-icon{width:16px;height:16px}}\n\n/* 校正站位：单位增删改、恢复消息站位、绑定行动者 */\n.fix-flag{display:inline-block;margin-left:8px;padding:0 6px;border:1px solid rgba(236,197,138,.38);border-radius:4px;color:#ecc58a;font-size:11px;line-height:1.6}\n.fix-range{margin:10px 0 2px}.fix-range input[type=number]{width:72px}\n.fix-group{margin-top:10px;padding-top:9px;border-top:1px solid var(--line)}\n.fix-heading{margin:0 0 6px;color:var(--text-key);font-size:12px;font-weight:600;letter-spacing:.08em}\n.fix-help{margin:0 0 6px;color:var(--text-muted);font-size:11px;line-height:1.6}\n.fix-unit .unit-name{color:var(--text)}\n.fix-remove{display:inline-flex;align-items:center;justify-content:center;flex:none;width:32px;height:32px;padding:0;border:1px solid rgba(214,140,150,.3);border-radius:6px;background:rgba(0,0,0,.2);color:#e6c3c9;transition:border-color .15s ease,background-color .15s ease}.fix-remove:hover{border-color:rgba(224,140,152,.55);background:rgba(189,125,140,.14);color:#ffdae1}.fix-remove svg{display:block;width:16px;height:16px}\n.fix-add input[type=text]{flex:1;width:auto;min-width:0}\n.bind-row{display:grid;grid-template-columns:minmax(72px,max-content) minmax(0,1fr);align-items:center;gap:8px;margin:6px 0}\n.bind-name{color:var(--text);overflow-wrap:anywhere}.bind-select{width:100%;min-width:0}\n.fix-actions{display:flex;align-items:center;flex-wrap:wrap;gap:8px 12px;margin-top:12px;padding-top:10px;border-top:1px solid var(--line)}.fix-actions .fix-help{flex:1;min-width:180px;margin:0}\n@media(max-width:560px){.bind-row{grid-template-columns:minmax(0,1fr);gap:4px}.fix-remove{width:36px;height:36px}}\n\n/* 技能标签：作用对象、范围与形状、有效距离层次、关联属性、核心功能 */\n.tag-icon{display:inline-block;width:11px;height:11px;margin-right:3px;vertical-align:-1px;color:var(--tone)}.tag-icon svg{display:block;width:100%;height:100%}\n.tag-dist .tag-icon{color:var(--tier-color,var(--tone))}.tag-key{color:var(--text-muted)}.tier{font-weight:600;color:var(--tier-color)}\n[data-tier=\"贴身\"]{--tier-color:#ef8f8a}[data-tier=\"近程\"]{--tier-color:#e9a866}[data-tier=\"中程\"]{--tier-color:#d9c66e}[data-tier=\"远程\"]{--tier-color:#86b8e6}[data-tier=\"超距\"]{--tier-color:#bda3f0}\n.tag[data-tone=\"red\"]{--tone:#e78886;--tone-text:#f4cfce;--tone-bg:rgba(196,84,82,.12);--tone-line:rgba(214,112,110,.42)}\n.tag[data-tone=\"blue\"]{--tone:#86b8e6;--tone-text:#d2e5f7;--tone-bg:rgba(84,136,196,.12);--tone-line:rgba(110,160,214,.4)}\n.tag[data-tone=\"violet\"]{--tone:#b8a0ea;--tone-text:#e2d7f8;--tone-bg:rgba(150,118,214,.12);--tone-line:rgba(170,140,230,.38)}\n.tag[data-tone=\"teal\"]{--tone:#72c8bc;--tone-text:#cdeee9;--tone-bg:rgba(72,170,158,.11);--tone-line:rgba(96,186,174,.38)}\n.tag[data-tone=\"amber\"]{--tone:#e5a866;--tone-text:#f5dabb;--tone-bg:rgba(212,140,72,.12);--tone-line:rgba(222,156,92,.4)}\n.tag[data-tone=\"plum\"]{--tone:#c99ad8;--tone-text:#ecd6f2;--tone-bg:rgba(160,96,180,.12);--tone-line:rgba(180,120,200,.38)}\n.tag[data-tone=\"slate\"]{--tone:#9eabbd;--tone-text:#dbe1ea;--tone-bg:rgba(140,156,180,.08);--tone-line:rgba(140,156,180,.3)}\n.tag[data-tone=\"steel\"]{--tone:#9fb7d6;--tone-text:#d6e2f1;--tone-bg:rgba(130,160,200,.1);--tone-line:rgba(150,178,214,.4)}\n.tag-traj .dlc-traj-part{color:var(--tone-text)}.tag-traj .dlc-traj-part .tag-icon{color:var(--tone)}.tag-traj .dlc-separator{margin:0 .22em;color:var(--text-muted)}.tag-traj .traj-cap{font-weight:700}\n.dlc-traj-part[data-tone=\"steel\"]{--tone:#9fb7d6;--tone-text:#d6e2f1}.dlc-traj-part[data-tone=\"teal\"]{--tone:#72c8bc;--tone-text:#cdeee9}.dlc-traj-part[data-tone=\"violet\"]{--tone:#b8a0ea;--tone-text:#e2d7f8}\n.axis-cell-2d.is-traj-cell{box-shadow:inset 0 0 0 1px rgba(114,200,188,.48);background:rgba(72,170,158,.12)}.axis-cell-2d.is-traj-waypoint{box-shadow:inset 0 0 0 1.5px rgba(114,200,188,.85);background:rgba(72,170,158,.24)}.axis-cell-2d.is-traj-over{box-shadow:inset 0 0 0 1.5px rgba(235,120,120,.8);background:rgba(206,84,84,.16)}\n\n.traj-path-preview{font-variant-numeric:tabular-nums;color:var(--text);word-break:break-all}.traj-cap-pill{padding:1px 6px;border-radius:999px;border:1px solid rgba(114,200,188,.45);background:rgba(72,170,158,.16);color:#d0f4ee;font-variant-numeric:tabular-nums;font-weight:600}.traj-cap-pill.is-over{border-color:rgba(235,120,120,.65);background:rgba(196,84,82,.22);color:#ffd0ce}\n.traj-btn{appearance:none;padding:3px 9px;border:1px solid rgba(114,200,188,.45);border-radius:5px;background:rgba(72,170,158,.12);color:#d0f4ee;font:inherit;font-size:12px;cursor:pointer}.traj-btn:hover{border-color:rgba(114,200,188,.8);background:rgba(72,170,158,.22)}.traj-btn:disabled{opacity:.45;cursor:not-allowed}\n.aoe-dir-tie{display:flex;flex-wrap:wrap;align-items:center;gap:6px;margin-top:6px;padding:5px 8px;border:1px solid rgb(var(--gold-rgb) / .35);border-radius:6px;background:rgb(var(--gold-rgb) / .08);font-size:12px}.aoe-dir-btn{appearance:none;padding:2px 9px;border:1px solid rgb(var(--gold-rgb) / .4);border-radius:5px;background:rgba(0,0,0,.18);color:var(--text);font:inherit;font-size:12px;cursor:pointer}.aoe-dir-btn.is-active{border-color:var(--gold-bright);background:rgb(var(--gold-rgb) / .24);color:var(--gold-bright);font-weight:600}\n\n.axis-cell-2d.is-void-terrain{background:repeating-linear-gradient(-45deg,rgba(10,10,18,.56) 0 4px,rgba(255,255,255,.018) 4px 8px);border-style:dashed;opacity:.64}\n.axis-edge-bar{position:absolute;z-index:4;pointer-events:none;border-radius:2px}\n.axis-edge-bar.is-n{top:-3px;left:-2px;right:-2px;height:3px}.axis-edge-bar.is-s{bottom:-3px;left:-2px;right:-2px;height:3px}.axis-edge-bar.is-e{right:-3px;top:-2px;bottom:-2px;width:3px}.axis-edge-bar.is-w{left:-3px;top:-2px;bottom:-2px;width:3px}\n.axis-edge-bar.is-wall{background:#e09f67;box-shadow:0 0 4px rgba(224,159,103,.45)}\n.axis-edge-bar.is-door.is-n,.axis-edge-bar.is-door.is-s{background:linear-gradient(90deg,#c9793b 0 22%,#ffe09a 22% 78%,#c9793b 78% 100%);box-shadow:0 0 4px rgba(255,214,130,.45)}\n.axis-edge-bar.is-door.is-e,.axis-edge-bar.is-door.is-w{background:linear-gradient(180deg,#c9793b 0 22%,#ffe09a 22% 78%,#c9793b 78% 100%);box-shadow:0 0 4px rgba(255,214,130,.45)}\n.axis-edge-bar.is-open.is-n,.axis-edge-bar.is-open.is-s{background:linear-gradient(90deg,rgba(126,220,164,.92) 0 22%,rgba(126,220,164,.12) 22% 78%,rgba(126,220,164,.92) 78% 100%)}\n.axis-edge-bar.is-open.is-e,.axis-edge-bar.is-open.is-w{background:linear-gradient(180deg,rgba(126,220,164,.92) 0 22%,rgba(126,220,164,.12) 22% 78%,rgba(126,220,164,.92) 78% 100%)}\n.axis-edge-bar.is-window.is-n,.axis-edge-bar.is-window.is-s{background:repeating-linear-gradient(90deg,#7ed6f7 0 5px,rgba(126,214,247,.16) 5px 8px);box-shadow:0 0 3px rgba(126,214,247,.38)}\n.axis-edge-bar.is-window.is-e,.axis-edge-bar.is-window.is-w{background:repeating-linear-gradient(180deg,#7ed6f7 0 5px,rgba(126,214,247,.16) 5px 8px);box-shadow:0 0 3px rgba(126,214,247,.38)}\n.legend-dot.edge-dot{width:12px;height:3px;border-radius:2px;background:#e09f67;border:none;box-shadow:0 0 3px rgba(224,159,103,.5)}\n.tag[data-tone=\"str\"]{--tone:#ee948e;--tone-text:#ee948e;--tone-bg:rgba(238,148,142,.1);--tone-line:rgba(238,148,142,.45)}\n.tag[data-tone=\"agi\"]{--tone:#83d3a0;--tone-text:#83d3a0;--tone-bg:rgba(131,211,160,.1);--tone-line:rgba(131,211,160,.45)}\n.tag[data-tone=\"con\"]{--tone:#eeb06a;--tone-text:#eeb06a;--tone-bg:rgba(238,176,106,.1);--tone-line:rgba(238,176,106,.45)}\n.tag[data-tone=\"int\"]{--tone:#7dbaec;--tone-text:#7dbaec;--tone-bg:rgba(125,186,236,.1);--tone-line:rgba(125,186,236,.45)}\n.tag[data-tone=\"spi\"]{--tone:#bda3f0;--tone-text:#bda3f0;--tone-bg:rgba(189,163,240,.1);--tone-line:rgba(189,163,240,.45)}\n.tag-attr{font-weight:600}\n@media(prefers-reduced-motion:reduce){.fix-remove{transition:none}}\n@media(forced-colors:active){.tag,.tier,.tag-key{color:CanvasText;border-color:CanvasText}}\n.bar .icon{display:inline-flex;align-items:center;justify-content:center;flex:none;width:32px;min-width:32px;height:32px;padding:0}.bar .icon svg{display:block;width:18px;height:18px;flex:none}\n\n/* 位移标识：只标记效果中带 [位移: X] 的技能与效果（技能卡右上角、效果名称之后） */\n.skill{position:relative}.skill.has-move .skill-heading{padding-right:26px}\n.move-mark{display:inline-flex;align-items:center;justify-content:center;flex:none;color:#bba5ea}.move-mark svg{display:block;width:100%;height:100%}\n.card-move{position:absolute;top:8px;right:8px;width:22px;height:22px;padding:3px;border:1px solid rgba(187,165,234,.45);border-radius:6px;background:rgba(150,118,214,.14)}\n.inline-move{width:16px;height:16px;margin:0 3px 0 5px;padding:1px;vertical-align:-3px;border-radius:4px;background:rgba(150,118,214,.16)}\n.skill.is-configuring .card-move{border-color:rgba(134,196,255,.55);background:rgba(105,181,243,.12);color:#b9dcfc}.skill.is-ready .card-move{border-color:rgba(133,215,169,.55);background:rgba(119,217,158,.12);color:#b4ecc9}\n\n/* 有效距离：淡黄色底框，距离层次仍按层次着色 */\n.tag[data-tone=\"sand\"]{--tone:#e3d18a;--tone-text:#efe4b8;--tone-bg:rgba(227,209,138,.1);--tone-line:rgba(227,209,138,.45)}\n/* 八大学派 */\n.tag-school{font-weight:600}\n.tag[data-tone=\"evocation\"]{--tone:#f0896b;--tone-text:#f8c6b6;--tone-bg:rgba(240,137,107,.11);--tone-line:rgba(240,137,107,.45)}\n.tag[data-tone=\"abjuration\"]{--tone:#7fb3e6;--tone-text:#c8def4;--tone-bg:rgba(127,179,230,.11);--tone-line:rgba(127,179,230,.45)}\n.tag[data-tone=\"conjuration\"]{--tone:#e9b46a;--tone-text:#f5dcb6;--tone-bg:rgba(233,180,106,.11);--tone-line:rgba(233,180,106,.45)}\n.tag[data-tone=\"divination\"]{--tone:#6fcfd9;--tone-text:#c1ebef;--tone-bg:rgba(111,207,217,.1);--tone-line:rgba(111,207,217,.42)}\n.tag[data-tone=\"enchantment\"]{--tone:#ee95c6;--tone-text:#f7d0e5;--tone-bg:rgba(238,149,198,.11);--tone-line:rgba(238,149,198,.45)}\n.tag[data-tone=\"illusion\"]{--tone:#b39be6;--tone-text:#ddd2f5;--tone-bg:rgba(179,155,230,.12);--tone-line:rgba(179,155,230,.45)}\n.tag[data-tone=\"necromancy\"]{--tone:#9cc77d;--tone-text:#d3e6c4;--tone-bg:rgba(156,199,125,.1);--tone-line:rgba(156,199,125,.42)}\n.tag[data-tone=\"transmutation\"]{--tone:#8fd6b6;--tone-text:#caeedd;--tone-bg:rgba(143,214,182,.1);--tone-line:rgba(143,214,182,.42)}\n@media(forced-colors:active){.move-mark{color:CanvasText}}\n\n/* 消耗行：动作 / 攻击 前加类别图标；XXXHP / XXXMP / XXXSP 用资源栏同款色块（数字在前） */\n.cost{line-height:1.95}\n.cost-slot{white-space:nowrap}.cost-icon{display:inline-block;width:12px;height:12px;margin:0 2px 0 1px;vertical-align:-1px}.cost-icon svg{display:block;width:100%;height:100%}\n.cost .cost-resource{gap:3px;margin:0 1px;padding:0 6px;border-radius:4px;font-size:11px;line-height:1.7;vertical-align:1px;white-space:nowrap}\n.cost .cost-resource .resource-icon{flex-basis:11px;width:11px;height:13px}.cost .cost-resource .resource-icon svg{width:11px;height:11px}\n.builtin-card .cost-icon{width:11px;height:11px}\n\n/* 站位轴单位框：面向只显示箭头；有状态栏头像的角色显示头像 */\n.unit small.facing{font-size:13px;line-height:1.15;opacity:.85}\n/* 头像框与状态栏相同：竖长图显示上部（脸部），横宽图居中 */\n.unit .unit-avatar{display:flex;align-items:center;justify-content:center;margin:0 0 3px}\n.unit .unit-avatar-frame{position:relative;display:grid;place-items:center;flex:none;align-self:center;box-sizing:border-box;width:30px;height:30px;overflow:hidden;border:1.5px solid rgb(var(--neutral-rgb) / .5);border-radius:999px;background:rgb(0 0 0 / .25)}\n.unit .unit-avatar-frame img{display:block;width:100%;height:100%;object-fit:cover}\n.unit.blue .unit-avatar-frame{border-color:#5f93c8}.unit.red .unit-avatar-frame{border-color:#c0727a}\n/* 行动者：贴着上边框的紫色顶条，与格子底部“施放位置”的紫线同色；内容下移 1px（总高度不变），顶条不碰头像 */\n.axis-cell .unit.is-actor{overflow:hidden;padding:6px 4px 4px}\n.axis-cell .unit.is-actor::before{content:\"\";position:absolute;left:0;right:0;top:0;height:3px;background:#b9a2e0;pointer-events:none}\n.mc-badge{display:inline-block;width:3.5em;height:1.925em;vertical-align:-.48em;margin:0 .12em;line-height:1;white-space:nowrap;flex:none;isolation:isolate}\n.mc-badge svg{display:block;width:100%;height:100%;overflow:visible}\n.mc-orca-body{fill:#15222e;stroke:#bfd4df;stroke-width:1.15;stroke-linejoin:round}\n.mc-orca-white{fill:#f3f6f4;stroke:none}\n.mc-orca-eye{fill:#071018;stroke:none}\n.mc-orca-saddle{fill:#8ca0aa;stroke:none}\n.mc-orca-fin{fill:#15222e;stroke:none}\n.mc-orca-fin-edge{fill:none;stroke:#bfd4df;stroke-width:1.15;stroke-linecap:round;stroke-linejoin:round}\n.mc-orca-number{fill:#fff;stroke:none;font:bold 21px Arial,sans-serif;letter-spacing:0}\n.mc-badge-wide{width:3.9em}\n.mc-badge-wide .mc-orca-number{font-size:19px}\n.mc-select{display:inline-flex;position:relative;min-width:0;max-width:100%;vertical-align:middle;box-sizing:border-box}\n.mc-native-select{position:absolute!important;width:1px!important;height:1px!important;min-width:0!important;max-width:1px!important;opacity:0!important;clip-path:inset(50%)!important;pointer-events:none!important;overflow:hidden!important}\n.mc-select-trigger{display:flex;align-items:center;justify-content:space-between;gap:8px;width:100%;min-width:0;padding:6px 8px;border:1px solid var(--mc-select-border,rgb(var(--accent-rgb) / .42));border-radius:var(--mc-select-radius,5px);background:var(--mc-select-background,var(--field));color:var(--mc-select-color,var(--text));font:inherit;line-height:1.55;text-align:left;cursor:pointer;box-sizing:border-box}\n.mc-select-caption{display:block;min-width:0;overflow-wrap:anywhere}\n.mc-select-arrow{flex:none;color:inherit}\n.mc-select-trigger:disabled{opacity:.5;cursor:not-allowed}\n.mc-select-trigger:focus-visible,.mc-select-option:focus-visible{outline:2px solid var(--focus);outline-offset:1px}\n.mc-select-menu{position:fixed;z-index:2147483647;display:block;overflow:auto;overscroll-behavior:contain;padding:4px;border:1px solid rgb(var(--accent-rgb) / .46);border-radius:8px;background:var(--surface);color:var(--text);box-shadow:0 10px 28px rgba(0,0,0,.5),inset 0 1px 0 rgb(var(--sheen-rgb) / .04);box-sizing:border-box;scrollbar-width:thin;font:inherit;line-height:1.55}\n.mc-select-menu[hidden]{display:none!important}\n.mc-select-option{display:block;width:100%;padding:6px 8px;border:0;border-radius:5px;background:transparent;color:inherit;text-align:left;font:inherit;line-height:1.55;white-space:normal;overflow-wrap:anywhere;cursor:pointer;box-sizing:border-box}\n.mc-select-option[aria-selected=true]{background:rgb(var(--gold-rgb) / .16);color:var(--accent-label)}\n.mc-select-option.mc-option-active,.mc-select-option:hover:not(:disabled){background:rgba(255,255,255,.065)}\n.mc-select-option:disabled{opacity:.5;cursor:not-allowed}\n.entry-mode-toggle{display:inline-flex;align-items:center;justify-content:center;flex:none}\n.entry-mode-toggle svg{display:block;width:19px;height:19px}\n:host([data-bottom-entry=\"true\"]){left:0!important;top:0!important;right:auto!important;bottom:auto!important;width:0!important;height:0!important}\n:host([data-bottom-entry=\"true\"]) .floating-entry{display:none!important}\n.floating-entry[hidden]{display:none!important}\n.bottom-entry-panel[data-bottom-entry=\"true\"]{position:fixed!important;left:var(--dlc-mobile-center,50%)!important;right:auto!important;top:var(--dlc-mobile-top,12px)!important;bottom:auto!important;width:var(--dlc-mobile-panel-width,calc(100vw - 24px))!important;transform:translateX(-50%);max-width:none!important;max-height:max(0px,calc(var(--dlc-mobile-max-height,90vh) - env(safe-area-inset-bottom,0px) - env(safe-area-inset-top,0px)))!important;margin:0!important}\n.bottom-entry-panel[data-bottom-entry=\"true\"] .handle{cursor:default;touch-action:pan-y}\n/* 行动选择器“面板设置” */\n.settings-toggle{display:inline-flex;align-items:center;justify-content:center;flex:none}\n.settings-toggle svg{display:block;width:19px;height:19px;transition:transform .3s ease}\n.settings-toggle[aria-expanded=\"true\"]{color:var(--accent-text);background:rgb(var(--accent-rgb) / .14);border-color:rgb(var(--accent-rgb) / .38)}\n.settings-toggle[aria-expanded=\"true\"] svg{transform:rotate(60deg)}\n.settings-panel{position:fixed;z-index:30;display:flex;flex-direction:column;overflow:auto;overscroll-behavior:contain;border:var(--panel-border);border-radius:12px;background:var(--panel-bg),var(--ink-0);box-shadow:0 14px 40px rgb(0 0 0 / .6),inset 0 1px 0 rgb(var(--sheen-rgb) / .05);color:var(--text);font:13px/1.5 var(--font-body);box-sizing:border-box}\n.settings-panel[hidden]{display:none!important}\n.settings-panel::before{content:\"\";position:absolute;z-index:1;top:0;left:var(--topline-left);width:var(--topline-width);height:var(--topline-height);background:var(--topline);pointer-events:none}\n.settings-head{flex:none;display:flex;align-items:center;gap:6px;padding:9px 8px 9px 14px;border-bottom:1px solid var(--header-line);background:var(--header-bg)}\n.settings-title{flex:1;margin:0;color:var(--heading);font:600 15px/1.45 var(--font-display);letter-spacing:.1em}\n.settings-body{padding:4px 12px 12px}\n.settings-section{padding-top:9px}\n.settings-section+.settings-section{margin-top:4px;border-top:1px solid rgb(var(--accent-rgb) / .14)}\n.settings-label{margin:0 2px 8px;color:var(--accent-label);font-size:12px;font-weight:600;letter-spacing:.12em}\n.theme-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px}\n.theme-card{position:relative;display:flex;flex-direction:column;gap:6px;min-width:0;padding:7px 7px 8px;border:1px solid rgb(var(--accent-rgb) / .22);border-radius:9px;background:var(--surface);color:inherit;font:inherit;text-align:left;cursor:pointer;transition:border-color .15s ease,background-color .15s ease}\n.theme-card:hover{border-color:rgb(var(--accent-rgb) / .5);background:var(--surface-hover)}\n.theme-card:focus-visible,.font-chip:focus-visible{outline:2px solid var(--focus);outline-offset:2px}\n.theme-card[aria-checked=\"true\"]{border-color:var(--gold);box-shadow:0 0 0 1px var(--gold),0 0 14px rgb(var(--gold-rgb) / .22)}\n.theme-preview{position:relative;display:block;height:56px;overflow:hidden;border-radius:6px;border:1px solid var(--tp-line,rgb(255 255 255 / .12));background:var(--tp-bg,#222)}\n.tp-head{position:absolute;left:0;right:0;top:0;height:18px;background:var(--tp-head,transparent);border-bottom:1px solid var(--tp-line,transparent)}\n.tp-title{position:absolute;left:8px;top:6px;width:44%;height:6px;border-radius:3px;background:var(--tp-title,#ddd)}\n.tp-chip{position:absolute;right:8px;top:5px;width:16px;height:8px;border-radius:3px;background:var(--tp-accent,#999)}\n.tp-line{position:absolute;left:8px;top:24px;right:8px;height:12px;border-radius:3px;background:var(--tp-card,#333);border-left:2px solid var(--tp-accent,#999)}\n.tp-line::after{content:\"\";position:absolute;left:6px;top:4px;width:46%;height:3px;border-radius:2px;background:var(--tp-text,#eee);opacity:.85}\n.tp-short{top:39px;right:38%}\n.tp-short::after{background:var(--tp-muted,#aaa)}\n.theme-preview.is-auto{background:conic-gradient(from 210deg,#3a3352,#1c2433,#2b1c1c,#3a3352);border-color:rgb(255 255 255 / .16)}\n.theme-preview.is-auto .tp-head{background:rgb(255 255 255 / .06)}\n.theme-preview.is-auto .tp-title,.theme-preview.is-auto .tp-chip{background:rgb(255 255 255 / .55)}\n.theme-preview.is-auto .tp-line{background:rgb(255 255 255 / .1);border-left-color:rgb(255 255 255 / .5)}\n.theme-words{display:flex;flex-direction:column;min-width:0;padding:0 2px}\n.theme-name{color:var(--text);font-weight:600}\n.theme-note{color:var(--text-muted);font-size:11px;line-height:1.45;overflow-wrap:anywhere}\n.theme-check{position:absolute;top:28px;right:13px;display:none;align-items:center;justify-content:center;width:18px;height:18px;border-radius:50%;background:var(--gold);color:var(--ink-0);font:700 11px/1 \"Microsoft YaHei\",sans-serif;box-shadow:0 1px 4px rgb(0 0 0 / .4)}\n.theme-card[aria-checked=\"true\"] .theme-check{display:flex}\n.font-row{display:flex;flex-wrap:wrap;gap:6px}\n.font-chip{min-width:58px;min-height:38px;padding:5px 12px;border:1px solid rgb(var(--accent-rgb) / .26);border-radius:7px;background:var(--surface);color:var(--text);font-size:15px;line-height:1.4;cursor:pointer;transition:border-color .15s ease,background-color .15s ease}\n.font-chip:hover{border-color:rgb(var(--accent-rgb) / .52);background:var(--surface-hover)}\n.font-chip[aria-checked=\"true\"]{border-color:var(--gold);background:var(--selected-bg);color:var(--accent-text);box-shadow:inset 0 0 0 1px var(--gold)}\n.settings-hint{margin:12px 2px 0;color:var(--text-muted);font-size:11px;line-height:1.6}\n@media(max-width:380px){.theme-grid{gap:6px}.theme-preview{height:48px}.tp-line{top:22px}.tp-short{top:35px}.font-chip{min-width:52px;padding:5px 9px}}\n@media(prefers-reduced-motion:reduce){.settings-toggle svg,.theme-card,.font-chip{transition:none}}\n@media(forced-colors:active){.settings-panel{border-color:CanvasText;background:Canvas}.theme-card[aria-checked=\"true\"],.font-chip[aria-checked=\"true\"]{outline:2px solid Highlight}}\n/* 行动选择器“面板设置 → 版本与更新”及入口小红点 */\n.launch[data-has-badge=\"true\"]{position:relative}\n.launch[data-has-badge=\"true\"]::after,.settings-toggle[data-has-badge=\"true\"]::after{content:\"\";position:absolute;border-radius:50%;background:#f25f5c;pointer-events:none}\n.launch[data-has-badge=\"true\"]::after{top:4px;right:6px;width:9px;height:9px;box-shadow:0 0 0 2px var(--ink-2,#11111d),0 0 8px rgba(242,95,92,.55)}\n.settings-toggle{position:relative}\n.settings-toggle[data-has-badge=\"true\"]::after{top:3px;right:3px;width:8px;height:8px;box-shadow:0 0 0 2px var(--ink-1,#1e1e32),0 0 7px rgba(242,95,92,.5)}\n.update-section .settings-head-row{display:flex;align-items:center;gap:6px;margin:0 2px 7px;min-width:0}\n.update-section .settings-label{margin:0;flex:0 0 auto}\n.update-pill{display:inline-flex;align-items:center;gap:4px;padding:1px 7px;border-radius:999px;border:1px solid rgb(var(--accent-rgb) / .28);background:rgb(var(--accent-rgb) / .08);color:var(--text-soft);font-size:11px;line-height:1.45;white-space:nowrap}\n.update-pill[data-tone=\"ok\"]{border-color:rgba(108,199,154,.45);background:rgba(108,199,154,.12);color:#b7eed1}\n.update-pill[data-tone=\"update\"]{border-color:rgba(242,95,92,.55);background:rgba(242,95,92,.14);color:#ffb8b6}\n.update-pill[data-tone=\"warn\"]{border-color:rgba(236,197,138,.52);background:rgba(236,197,138,.13);color:#f5d9a6}\n.update-pill[data-tone=\"info\"]{border-color:rgba(111,178,240,.48);background:rgba(111,178,240,.13);color:#c6e3fc}\n.update-check-btn{margin-left:auto;flex:0 0 auto;padding:3px 8px;border:1px solid rgb(var(--accent-rgb) / .28);border-radius:6px;background:var(--surface);color:var(--accent-label);font-size:11px;line-height:1.45;cursor:pointer;transition:border-color .15s ease,background-color .15s ease}\n.update-check-btn:hover:not(:disabled){border-color:rgb(var(--accent-rgb) / .52);background:var(--surface-hover);color:var(--accent-text)}\n.update-card{display:flex;flex-direction:column;gap:5px;padding:8px 10px;border:1px solid rgb(var(--accent-rgb) / .2);border-radius:9px;background:var(--surface);min-width:0}\n.update-kv{display:flex;align-items:baseline;justify-content:space-between;gap:8px;font-size:12px;line-height:1.45;min-width:0}\n.update-k{flex:0 0 auto;color:var(--text-muted)}\n.update-v{min-width:0;text-align:right;color:var(--text);font-variant-numeric:tabular-nums;overflow-wrap:anywhere}\n.update-note{margin-top:2px;padding:6px 8px;border-radius:6px;border-left:2px solid rgb(var(--gold-rgb) / .65);background:rgb(var(--accent-rgb) / .07);color:var(--text-soft);font-size:11.5px;line-height:1.5;overflow-wrap:anywhere}\n.update-note[data-tone=\"warn\"]{border-left-color:#ecc58a;background:rgba(236,197,138,.09);color:#f3d8a3}\n.update-note[data-tone=\"info\"]{border-left-color:#6fb2f0;background:rgba(111,178,240,.1);color:#cbe4fb}\n.update-note[data-tone=\"ok\"]{border-left-color:#6cc79a;background:rgba(108,199,154,.1);color:#c3f0d8}\n.update-conflicts{margin:2px 0 0;padding:6px 8px 6px 20px;border-radius:6px;border:1px solid rgba(236,197,138,.34);background:rgba(236,197,138,.08);color:#f2d7a1;font-size:11.5px;line-height:1.5;overflow-wrap:anywhere}\n.update-conflicts li+li{margin-top:3px}\n.update-apply-btn{margin-top:4px;width:100%;min-height:34px;padding:6px 10px;border:1px solid rgb(var(--btn-line-rgb,209 179 118) / .75);border-radius:7px;background:linear-gradient(160deg,var(--btn-a,#776044),var(--btn-b,#5b4b3e));color:var(--btn-text,#fff0ca);font-size:12.5px;font-weight:600;letter-spacing:.04em;cursor:pointer;box-shadow:inset 0 1px 0 rgb(var(--sheen-rgb,255 240 220) / .12);transition:filter .15s ease}\n.update-apply-btn:hover:not(:disabled){filter:brightness(1.1)}\n@media(max-width:380px){.update-kv{flex-wrap:wrap}.update-v{text-align:left}}\n/* 行动选择器“格式修正”面板：与“面板设置”同一套主题变量 */\n.format-toggle[aria-expanded=\"true\"]{color:var(--accent-text);background:rgb(var(--accent-rgb) / .14);border-color:rgb(var(--accent-rgb) / .38)}\n.format-panel{position:fixed;z-index:31;display:flex;flex-direction:column;overflow:auto;overscroll-behavior:contain;border:var(--panel-border);border-radius:12px;background:var(--panel-bg),var(--ink-0);box-shadow:0 14px 40px rgb(0 0 0 / .6),inset 0 1px 0 rgb(var(--sheen-rgb) / .05);color:var(--text);font:13px/1.55 var(--font-body);box-sizing:border-box}\n.format-panel[hidden]{display:none!important}\n.format-panel.is-dragging{box-shadow:0 20px 52px rgb(0 0 0 / .7),inset 0 1px 0 rgb(var(--sheen-rgb) / .05);user-select:none}\n.format-panel *,.format-panel *::before,.format-panel *::after{box-sizing:border-box}\n.format-panel [hidden]{display:none!important}\n.format-panel::before{content:\"\";position:absolute;z-index:1;top:0;left:var(--topline-left);width:var(--topline-width);height:var(--topline-height);background:var(--topline);pointer-events:none}\n.format-head{position:sticky;top:0;z-index:2;flex:none;display:flex;align-items:center;gap:6px;padding:9px 8px 9px 10px;border-bottom:1px solid var(--header-line);background:var(--header-bg),var(--ink-1);cursor:move;touch-action:none;user-select:none}\n.format-head button{cursor:pointer}\n.format-grip{flex:none;display:inline-flex;width:10px;color:var(--text-muted);opacity:.7}\n.format-grip svg{width:8px;height:12px}\n.format-title{flex:1;margin:0;color:var(--heading);font:600 15px/1.45 var(--font-display);letter-spacing:.1em}\n.format-body{display:flex;flex-direction:column;gap:10px;padding:10px 14px 14px}\n.format-intro,.format-hint{margin:0;color:var(--text-muted);font-size:12px}\n/* AI 接口与提示词两个可折叠分区 */\n.format-section{border:1px solid rgb(var(--accent-rgb) / .22);border-radius:9px;background:rgb(var(--shade-rgb) / .35)}\n.format-section>summary{display:flex;align-items:center;gap:8px;padding:8px 10px;color:var(--accent-label);font-weight:600;letter-spacing:.06em;cursor:pointer}\n.format-section[open]>summary{border-bottom:1px solid rgb(var(--accent-rgb) / .16)}\n.format-section-state{margin-left:auto;color:#8fd0a6;font-size:12px;font-weight:400;letter-spacing:0;overflow-wrap:anywhere;text-align:right}\n.format-section-state.is-missing{color:#ecc58a}\n.format-section>:not(summary){margin:8px 10px}\n.format-source{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px}\n.format-source-option{display:flex;align-items:flex-start;gap:7px;min-width:0;padding:7px 9px;border:1px solid rgb(var(--accent-rgb) / .22);border-radius:8px;background:var(--surface);cursor:pointer}\n.format-source-option:has(input:checked){border-color:var(--gold);box-shadow:0 0 0 1px rgb(var(--gold-rgb) / .55)}\n.format-source-option input{flex:none;margin:3px 0 0;accent-color:#c9a463}\n.format-source-option input:focus-visible{outline:2px solid var(--focus);outline-offset:2px}\n.format-source-words{display:flex;flex-direction:column;min-width:0}\n.format-source-name{font-weight:600}\n.format-source-note{color:var(--text-muted);font-size:11.5px;overflow-wrap:anywhere}\n.format-custom{display:flex;flex-direction:column;gap:8px}\n.format-field-row{display:grid;grid-template-columns:72px minmax(0,1fr);align-items:center;gap:8px}\n.format-field-label{color:var(--text-soft);font-size:12px}\n.format-input,.format-select{width:100%;min-width:0;min-height:34px;padding:6px 9px;border:1px solid rgb(var(--accent-rgb) / .32);border-radius:6px;background:var(--field);color:var(--text);font:inherit;color-scheme:dark}\n.format-textarea{display:block;min-height:0;resize:vertical;line-height:1.5}\n.format-panel input[type=\"checkbox\"]{flex:none;width:16px;height:16px;margin:2px 0 0;accent-color:#c9a463}\n.format-panel :is(.format-input,.format-select,.format-button,.format-small,.format-link,.format-tab,.format-owner-toggle,.format-prompt-name,.format-icon-button,input[type=\"checkbox\"],summary):focus-visible{outline:2px solid var(--focus);outline-offset:1px}\n.format-model{display:flex;gap:6px;min-width:0}\n.format-model .format-input{flex:1}\n.format-small,.format-button,.format-icon-button{flex:none;min-height:34px;padding:5px 12px;border:1px solid rgb(var(--accent-rgb) / .38);border-radius:7px;background:rgb(255 255 255 / .03);color:var(--text);font:inherit;font-weight:600;cursor:pointer;white-space:nowrap}\n.format-small:hover,.format-button:hover,.format-icon-button:hover{background:rgb(var(--accent-rgb) / .1)}\n.format-small:disabled,.format-button:disabled,.format-icon-button:disabled{opacity:.45;cursor:not-allowed}\n.format-small{min-height:30px;padding:3px 10px;font-size:12px}\n.format-icon-button{min-width:30px;min-height:30px;padding:2px 7px;font-size:12px}\n.format-panel .is-confirm{border-color:#d9827f;background:rgba(217,130,127,.16);color:#f3b9b6}\n.format-primary{border-color:rgb(var(--btn-line-rgb) / .75);background:linear-gradient(160deg,var(--btn-a),var(--btn-b));color:var(--btn-text)}\n.format-primary:hover{background:linear-gradient(160deg,var(--btn-hover-a),var(--btn-hover-b))}\n.format-controls,.format-actions{display:flex;flex-wrap:wrap;align-items:center;gap:8px}\n.format-controls .format-select{flex:1 1 180px;width:auto}\n.format-actions:not(:has(> :not([hidden]))){display:none}\n.format-status{margin:0;min-height:1.55em;color:var(--accent-label);font-size:12px;overflow-wrap:anywhere}\n.format-status:empty{display:none}\n.format-chevron{flex:none;width:0;height:0;border-left:5px solid currentColor;border-top:4px solid transparent;border-bottom:4px solid transparent;opacity:.75;transition:transform .15s}\n[aria-expanded=\"true\"]>.format-chevron,details[open]>summary>.format-chevron{transform:rotate(90deg)}\n/* 提示词条目 */\n.format-prompt-list{display:flex;flex-direction:column;gap:6px;margin:8px 10px;padding:0;list-style:none}\n.format-prompt{border:1px solid rgb(var(--neutral-rgb) / .22);border-radius:8px;background:var(--surface)}\n.format-prompt.is-off .format-prompt-title,.format-prompt.is-off .format-role{opacity:.5}\n.format-prompt.is-off .format-prompt-title{text-decoration:line-through;text-decoration-color:rgb(var(--neutral-rgb) / .5)}\n.format-prompt-head{display:flex;align-items:center;gap:6px;padding:5px 6px 5px 9px}\n.format-prompt-head input[type=\"checkbox\"]{margin:0}\n.format-prompt-name{display:flex;flex:1;flex-wrap:wrap;align-items:center;gap:6px;min-width:0;min-height:30px;padding:2px 4px;border:0;border-radius:5px;background:none;color:var(--text);font:inherit;text-align:left;cursor:pointer}\n.format-prompt-name:hover{background:rgb(var(--accent-rgb) / .08)}\n.format-prompt-title{font-weight:600;overflow-wrap:anywhere}\n.format-role{flex:none;padding:0 6px;border:1px solid rgb(var(--accent-rgb) / .35);border-radius:4px;color:var(--accent-label);font-size:11px}\n.format-flags{display:inline-flex;flex-wrap:wrap;gap:4px}\n.format-flag{padding:0 6px;border-radius:999px;background:rgb(var(--neutral-rgb) / .16);color:var(--text-soft);font-size:11px;line-height:1.7}\n.format-flag.is-data{background:rgba(110,160,210,.18);color:#b9d6f2}\n.format-flag.is-mode{background:rgba(201,164,99,.16);color:#ecd29f}\n.format-prompt.is-other-mode .format-prompt-title,.format-prompt.is-other-mode .format-role{opacity:.45}\n.format-prompt-editor{display:flex;flex-direction:column;gap:7px;padding:8px 9px 9px;border-top:1px dashed rgb(var(--accent-rgb) / .18)}\n.format-prompt-content{font:12px/1.55 var(--font-body)}\n.format-preview{display:flex;flex-direction:column;gap:7px}\n.format-message{border:1px solid rgb(var(--neutral-rgb) / .22);border-radius:7px;background:rgb(var(--shade-rgb) / .4);overflow:hidden}\n.format-message-role{padding:3px 9px;border-bottom:1px solid rgb(var(--neutral-rgb) / .18);color:var(--accent-label);font-size:11.5px;font-weight:600}\n.format-pre{max-height:280px;margin:0;padding:7px 9px;overflow:auto;color:var(--text-soft);font:11.5px/1.5 ui-monospace,SFMono-Regular,Consolas,\"Microsoft YaHei\",monospace;white-space:pre-wrap;overflow-wrap:anywhere}\n/* 分栏、搜索与全选 */\n.format-filters{display:flex;flex-direction:column;gap:7px}\n.format-tabs{display:flex;gap:2px;border-bottom:1px solid rgb(var(--accent-rgb) / .2);overflow-x:auto;scrollbar-width:none}\n.format-tab{position:relative;display:inline-flex;flex:1 0 auto;align-items:center;justify-content:center;gap:5px;min-height:34px;padding:4px 10px;border:0;border-radius:6px 6px 0 0;background:none;color:var(--text-soft);font:inherit;cursor:pointer}\n.format-tab:hover{background:rgb(var(--accent-rgb) / .08);color:var(--text)}\n.format-tab::after{content:\"\";position:absolute;left:8px;right:8px;bottom:-1px;height:2px;border-radius:2px;background:var(--gold);opacity:0;transition:opacity .15s}\n.format-tab.is-active{color:var(--heading);font-weight:600}\n.format-tab.is-active::after{opacity:1}\n.format-tab-count{color:var(--text-muted);font-size:11.5px;font-weight:400}\n.format-tab-badge{display:inline-flex;align-items:center;justify-content:center;min-width:18px;height:18px;padding:0 5px;border-radius:999px;background:#c4493d;color:#fff;font-size:10px;font-weight:700;line-height:1}\n.format-search{min-height:32px}\n.format-pick{display:flex;flex-wrap:wrap;align-items:center;gap:7px;color:var(--text-soft);font-size:12px;cursor:pointer}\n.format-pick input[type=\"checkbox\"]{margin:0}\n.format-pick-info{margin-left:auto;color:var(--text-muted)}\n/* 按角色分组的条目 */\n.format-list,.format-review{display:flex;flex-direction:column;gap:6px}\n.format-list:empty,.format-review:empty{display:none}\n.format-group{display:flex;flex-direction:column;gap:6px}\n.format-owner{display:flex;align-items:center;gap:7px;margin-top:2px;padding:0 0 0 9px;border:1px solid rgb(var(--accent-rgb) / .2);border-radius:7px;background:rgb(var(--shade-rgb) / .45)}\n.format-owner input[type=\"checkbox\"]{margin:0}\n.format-owner-toggle{display:flex;flex:1;flex-wrap:wrap;align-items:center;gap:7px;min-width:0;min-height:34px;padding:4px 9px 4px 2px;border:0;background:none;color:var(--heading);font:inherit;font-size:12.5px;font-weight:600;letter-spacing:.06em;text-align:left;cursor:pointer}\n.format-owner-name{overflow-wrap:anywhere}\n.format-owner-counts{display:inline-flex;flex-wrap:wrap;gap:5px;margin-left:auto;letter-spacing:0}\n.format-count{padding:0 7px;border-radius:999px;background:rgb(var(--neutral-rgb) / .14);color:var(--text-soft);font-size:11px;font-weight:400;line-height:1.7}\n.format-count.is-error{background:rgba(217,130,127,.18);color:#f3b9b6}\n.format-count.is-warn{background:rgba(217,176,100,.18);color:#f0d29a}\n.format-group-body{display:flex;flex-direction:column;gap:6px;padding-left:10px;border-left:1px solid rgb(var(--accent-rgb) / .14);margin-left:6px}\n.format-empty{margin:0;padding:10px;border:1px dashed rgb(var(--neutral-rgb) / .3);border-radius:7px;color:var(--text-muted);font-size:12px;text-align:center}\n.format-row{display:flex;flex-direction:column;gap:2px;padding:7px 9px;border:1px solid rgb(var(--neutral-rgb) / .2);border-left:3px solid rgb(var(--neutral-rgb) / .35);border-radius:7px;background:var(--surface)}\n.format-row.has-error{border-left-color:#d9827f}\n.format-row.has-warn{border-left-color:#d9b064}\n.format-row-top{display:flex;align-items:flex-start;gap:8px;cursor:pointer}\n.format-row-main{display:flex;flex-direction:column;gap:3px;min-width:0;flex:1}\n.format-row-title{display:flex;flex-wrap:wrap;align-items:baseline;gap:6px;min-width:0}\n.format-cat{flex:none;padding:0 6px;border:1px solid rgb(var(--accent-rgb) / .35);border-radius:4px;color:var(--accent-label);font-size:11px}\n.format-name{font-weight:600;overflow-wrap:anywhere}\n.format-chip{flex:none;padding:0 6px;border-radius:999px;background:rgba(120,160,190,.16);color:#b8d0e2;font-size:11px;line-height:1.7}\n.format-chip.is-combat{background:rgba(201,164,99,.18);color:#ecd29f}\n.format-owner-inline{color:var(--text-muted);font-size:12px}\n.format-ok{color:#8fd0a6;font-size:12px}\n.format-issues{margin:0;padding:0;list-style:none;display:flex;flex-direction:column;gap:2px}\n.format-issue{position:relative;padding-left:14px;font-size:12px;color:var(--text-soft);overflow-wrap:anywhere}\n.format-issue::before{content:\"\";position:absolute;left:3px;top:.62em;width:6px;height:6px;border-radius:50%;background:#e08884}\n.format-issue.is-warn::before{background:#ddb36a}\n.format-issue.is-info{color:var(--text-muted)}\n.format-issue.is-info::before{background:#86a9c4}\n/* 补充说明 */\n.format-extra{margin-left:24px}\n.format-extra>summary{display:flex;align-items:center;gap:6px;width:fit-content;max-width:100%;padding:2px 4px;border-radius:5px;color:var(--text-muted);font-size:12px;list-style:none;cursor:pointer}\n.format-extra>summary::-webkit-details-marker{display:none}\n.format-extra>summary:hover{color:var(--text-soft);background:rgb(var(--accent-rgb) / .08)}\n.format-extra.is-filled>summary{color:var(--accent-label)}\n.format-extra-title{font-weight:600}\n.format-extra-state{color:var(--text-muted);font-size:11.5px}\n.format-extra.is-filled .format-extra-state{color:#8fd0a6}\n.format-extra-body{display:flex;flex-direction:column;gap:7px;margin-top:5px;padding:8px 9px;border:1px dashed rgb(var(--accent-rgb) / .22);border-radius:7px;background:rgb(var(--shade-rgb) / .3)}\n.format-extra-body .format-field-row{align-items:start}\n.format-extra-body .format-field-label{padding-top:6px}\n.format-extra-mode{display:flex;flex-wrap:wrap;align-items:center;gap:7px;cursor:pointer}\n.format-extra-mode input[type=\"checkbox\"]{margin:0}\n.format-extra-mode-name{font-size:12.5px;font-weight:600}\n.format-extra-mode-note{color:var(--text-muted);font-size:11.5px}\n.format-link{align-self:flex-start;padding:2px 0;border:0;background:none;color:var(--accent-label);font:inherit;font-size:12px;text-decoration:underline;text-underline-offset:3px;cursor:pointer}\n/* 修正结果 */\n.format-log{border:1px solid rgb(var(--neutral-rgb) / .22);border-radius:8px;background:rgb(var(--shade-rgb) / .35)}\n.format-log>summary{padding:7px 10px;color:var(--accent-label);font-size:12.5px;font-weight:600;cursor:pointer}\n.format-log-batch{display:flex;flex-direction:column;gap:5px;margin:0 10px 9px;padding-top:7px;border-top:1px dashed rgb(var(--accent-rgb) / .16)}\n.format-log-title{color:var(--text-soft);font-size:12px;font-weight:600;overflow-wrap:anywhere}\n.format-log-part>summary{color:var(--text-muted);font-size:12px;cursor:pointer}\n.format-log-part[open]{display:flex;flex-direction:column;gap:5px}\n.format-card{display:flex;flex-direction:column;gap:6px;padding:9px 10px;border:1px solid rgb(var(--neutral-rgb) / .22);border-left:3px solid rgb(var(--neutral-rgb) / .35);border-radius:8px;background:var(--surface)}\n.format-card[data-state=\"ready\"]{border-left-color:#7cc596}\n.format-card[data-state=\"check\"]{border-left-color:#d9b064}\n.format-card[data-state=\"failed\"]{border-left-color:#d9827f}\n.format-card[data-state=\"guess\"]{border-left-color:#86a9c4}\n.format-card-head{display:flex;align-items:flex-start;gap:8px}\n.format-card-head .format-row-title{flex:1}\n.format-badge{flex:none;padding:0 7px;border-radius:999px;font-size:11px;line-height:1.7;background:rgb(var(--neutral-rgb) / .14);color:var(--text-soft)}\n.format-badge.is-ready{background:rgba(110,190,138,.18);color:#a9e3bd}\n.format-badge.is-check{background:rgba(217,176,100,.18);color:#f0d29a}\n.format-badge.is-failed{background:rgba(217,130,127,.18);color:#f3b9b6}\n.format-badge.is-guess{background:rgba(120,160,190,.2);color:#c4dcef}\n.format-note{margin:0;color:var(--text-soft);font-size:12px;overflow-wrap:anywhere}\n.format-change{display:grid;grid-template-columns:44px minmax(0,1fr);gap:8px;padding-top:6px;border-top:1px dashed rgb(var(--accent-rgb) / .16)}\n.format-change-label{color:var(--accent-label);font-size:12px;font-weight:600}\n.format-change-body{display:flex;flex-wrap:wrap;align-items:baseline;gap:4px;min-width:0;font-size:12.5px;overflow-wrap:anywhere;white-space:pre-wrap}\n.format-effect{flex:0 0 100%;min-width:0}\n.format-effect-key{color:var(--text-soft)}\n.format-tag{display:inline-block;padding:0 6px;border:1px solid rgb(var(--neutral-rgb) / .28);border-radius:4px;white-space:normal}\n.format-change ins,.format-change del{text-decoration:none;border-radius:3px}\n.format-change ins{background:rgba(110,190,138,.24);color:#c6f0d3}\n.format-change del{background:rgba(217,110,106,.22);color:#f5c4c1;text-decoration:line-through;text-decoration-color:rgba(245,196,193,.7)}\n.format-tag:is(ins,del){border-color:transparent}\n@media(max-width:560px){.format-body{padding:9px 10px 12px}.format-source{grid-template-columns:minmax(0,1fr)}.format-field-row{grid-template-columns:minmax(0,1fr)}.format-extra-body .format-field-label{padding-top:0}.format-change{grid-template-columns:minmax(0,1fr);gap:2px}.format-extra{margin-left:0}.format-group-body{padding-left:6px;margin-left:2px}.format-tab{padding:4px 7px}}\n@media(prefers-reduced-motion:reduce){.format-chevron,.format-tab::after{transition:none}}\n@media(forced-colors:active){.format-panel{border-color:CanvasText;background:Canvas}.format-change ins,.format-change del{border:1px solid CanvasText}.format-tab.is-active{outline:1px solid CanvasText}}\n/* 特殊行动：消耗为“无”的主动技能与物品效果，可多选 */\n.free-help{margin:0;padding:10px 12px 0;font-size:12px;line-height:1.65;color:var(--text-muted)}\n.free-card .skill-icon{color:#8fe0d6;border-color:rgba(122,214,201,.38);background:rgba(79,209,197,.1)}\n.free-card.is-unavailable{border-style:dashed;border-color:rgba(214,120,120,.55);background:var(--card);box-shadow:none;opacity:.85}.free-card.is-unavailable .skill-status{color:#f0b4b4;border-color:rgba(214,120,120,.45)}\n.free-detail{display:grid;gap:10px}.free-chosen+.free-chosen{padding-top:10px;border-top:1px solid var(--line)}.free-chosen details{margin:4px 0 7px}\n.free-usage{display:block;width:100%;min-height:58px;resize:vertical;line-height:1.6;font-size:13px}.free-usage::placeholder{color:var(--text-muted)}\n@media(max-width:560px){.free-help{padding:9px 10px 0;font-size:11px}}\n/* 特殊动作（picker-builtins.js）：六项在宽屏排成三列；标题右侧的箭头折叠这一栏，样式与类别标题的箭头相同。 */\n.action-section .builtin-list{grid-template-columns:repeat(3,minmax(0,1fr))}\n@media(max-width:700px){.action-section .builtin-list{grid-template-columns:repeat(2,minmax(0,1fr))}}\n.builtin-list[hidden]{display:none}\n.group-title.group-heading{display:block;padding:0}\n.group-toggle{display:flex;align-items:center;gap:8px;width:100%;min-width:0;min-height:34px;padding:8px 12px 2px 11px;border:0;border-radius:0;background:transparent;color:inherit;font:inherit;letter-spacing:inherit;text-align:left;cursor:pointer}\n.group-toggle:hover{background:var(--header-hover)}.group-toggle:focus-visible{outline-offset:-3px}\n.group-name{flex:none}\n.group-summary{flex:1 1 auto;min-width:0;font-family:var(--font-body);font-weight:400;letter-spacing:0;color:var(--text-soft);overflow-wrap:anywhere}\n.group-toggle .category-chevron{flex:none;margin-left:auto;height:18px}\n.group-toggle[aria-expanded=\"false\"] .category-chevron::before{transform:rotate(-45deg)}\n.builtin-group.is-collapsed .group-toggle{padding-bottom:8px}\n@media(max-width:560px){.group-toggle{padding:8px 10px 2px 8px}.group-summary{font-size:11px}}\n/* 参战单位状态展示（picker-unit-vitals.css）：\n   轴上微缩三色条、悬停浮窗、坐标轴下可折叠总览区与左外侧独立悬浮侧边栏。\n   严格不使用 --gold-bright（仅标题栏 .handle 使用）。 */\n\n/* 顶部栏“参战单位状态”图标按钮 */\n.vitals-bar-toggle[aria-pressed=\"true\"]{color:var(--accent-text);background:rgb(var(--accent-rgb) / .14);border-color:rgb(var(--accent-rgb) / .38)}\n\n/* 坐标轴单位卡片底部微缩 HP/MP/SP 进度条 */\n.axis .unit.is-defeated{opacity:.52;border-style:dashed}\n.unit-mini-bars{display:flex;flex-direction:column;gap:2px;width:100%;margin-top:3px;pointer-events:none}\n.mini-bar-pair{display:grid;grid-template-columns:1fr 1fr;gap:2px;width:100%}\n.mini-bar{display:block;width:100%;height:3px;border-radius:999px;background:rgba(0,0,0,.45);overflow:hidden;box-shadow:inset 0 0 0 1px rgba(255,255,255,.06)}\n.mini-bar-pair .mini-bar{height:2.5px}\n.mini-bar-fill{display:block;height:100%;border-radius:999px;transition:width .18s ease}\n.mini-hp .mini-bar-fill{background:linear-gradient(90deg,#c94a56,#eb7580)}\n.mini-hp.is-low .mini-bar-fill{background:linear-gradient(90deg,#d97b38,#f0a45d)}\n.mini-hp.is-critical .mini-bar-fill{background:linear-gradient(90deg,#dc2f42,#ff6b7a)}\n.mini-mp .mini-bar-fill{background:linear-gradient(90deg,#3b7fc4,#68b2f8)}\n.mini-sp .mini-bar-fill{background:linear-gradient(90deg,#389e68,#64d096)}\n.mini-bar.is-empty .mini-bar-fill,.mini-bar.is-neutral .mini-bar-fill,.mini-bar.is-unknown .mini-bar-fill{width:0!important}\n\n/* 坐标轴悬停详情浮窗（挂在 shadow 下 position:fixed，不被滚动条裁切） */\n.unit-vitals-popover{position:fixed;z-index:65;width:248px;max-width:calc(100vw - 16px);padding:8px 10px;border:var(--panel-border);border-radius:8px;background:var(--panel-bg),var(--ink-0);box-shadow:0 10px 28px rgba(0,0,0,.68),inset 0 1px 0 rgb(var(--sheen-rgb) / .06);color:var(--text);font-family:var(--font-body);pointer-events:none}\n.unit-vitals-popover[hidden]{display:none!important}\n.vitals-pop-head{display:flex;align-items:center;flex-wrap:wrap;gap:4px 6px;margin-bottom:6px;padding-bottom:5px;border-bottom:1px solid var(--line)}\n.vitals-pop-name{font-size:12.5px;color:var(--accent-text);overflow-wrap:anywhere}\n.vitals-pop-pos{margin-left:auto;font-size:11px;color:var(--text-muted);white-space:nowrap}\n.vitals-pop-meta{font-size:11px;color:var(--text-soft);margin-bottom:5px}\n.vitals-faction-pill{display:inline-flex;align-items:center;padding:0 5px;border-radius:4px;font-size:10px;font-weight:600;line-height:1.55}\n.vitals-faction-pill.is-blue{color:#b7d9ff;background:rgba(74,144,226,.2);border:1px solid rgba(111,178,240,.42)}\n.vitals-faction-pill.is-red{color:#ffc2c8;background:rgba(214,78,92,.2);border:1px solid rgba(235,120,132,.42)}\n.vitals-defeated-tag{display:inline-flex;align-items:center;padding:0 5px;border-radius:4px;font-size:10px;line-height:1.5;color:#ffd0d5;background:rgba(165,48,60,.35);border:1px solid rgba(235,120,132,.45)}\n\n/* 资源进度条行与五维属性条（浮窗、内嵌总览与左侧外展栏共用） */\n.vitals-res-list{display:flex;flex-direction:column;gap:4px}\n.vitals-no-data{font-size:11px;color:var(--text-muted);padding:2px 0}\n.vitals-res-row{display:grid;grid-template-columns:36px 1fr auto;align-items:center;gap:6px;font-size:11px;line-height:1.35;font-variant-numeric:tabular-nums}\n.vitals-res-key{display:inline-flex;align-items:center;gap:3px;font-weight:600;font-size:10.5px;color:var(--text-soft)}\n.vitals-res-icon{display:inline-flex;width:11px;height:11px;flex:none}\n.vitals-res-icon svg{width:11px;height:11px}\n.res-hp .vitals-res-icon{color:#eb7580}\n.res-mp .vitals-res-icon{color:#68b2f8}\n.res-sp .vitals-res-icon{color:#64d096}\n.vitals-res-track{display:block;height:5px;border-radius:999px;background:rgba(0,0,0,.42);border:1px solid rgba(255,255,255,.07);overflow:hidden}\n.vitals-res-fill{display:block;height:100%;border-radius:999px;transition:width .2s ease}\n.res-hp .vitals-res-fill{background:linear-gradient(90deg,#be424e,#eb7580)}\n.res-hp.is-low .vitals-res-fill{background:linear-gradient(90deg,#cf7432,#eea35a)}\n.res-hp.is-critical .vitals-res-fill{background:linear-gradient(90deg,#d82c3f,#ff6b7a)}\n.res-mp .vitals-res-fill{background:linear-gradient(90deg,#3777ba,#68b2f8)}\n.res-sp .vitals-res-fill{background:linear-gradient(90deg,#339460,#64d096)}\n.vitals-res-val{color:var(--text);font-size:11px;white-space:nowrap}\n.vitals-res-row.is-critical .vitals-res-val{color:#ffb4bc;font-weight:600}\n.vitals-res-row.is-empty .vitals-res-val{color:var(--text-muted)}\n\n.vitals-attr-strip{display:grid;grid-template-columns:repeat(5,minmax(0,1fr));gap:3px;margin-top:6px;padding-top:5px;border-top:1px dashed var(--line)}\n.vitals-attr-chip{display:flex;align-items:center;justify-content:center;gap:2px;padding:1px 3px;border:1px solid var(--line);border-radius:4px;background:rgba(255,255,255,.025);font-size:10.5px;line-height:1.45;font-variant-numeric:tabular-nums;white-space:nowrap}\n.vitals-attr-chip b{font-weight:600;color:var(--accent-label)}\n.vitals-attr-chip i{font-style:normal;color:var(--text)}\n.vitals-attr-chip.is-empty{opacity:.48}\n\n/* 坐标轴下方可折叠“参战单位状态”内嵌总览区 */\n.unit-vitals-section{margin:0 10px 8px;border:1px solid var(--line-mid);border-radius:8px;background:linear-gradient(165deg,var(--well-a),var(--well-b));overflow:hidden}\n.vitals-section-summary{display:flex;align-items:center;justify-content:space-between;gap:8px;padding:7px 10px;cursor:pointer;user-select:none;color:var(--accent-label);font-size:12px}\n.vitals-section-summary:hover{background:rgba(255,255,255,.025)}\n.vitals-summary-left{display:inline-flex;align-items:center;flex-wrap:wrap;gap:6px 8px;min-width:0}\n.vitals-summary-title{font-family:var(--font-display);font-size:13px;color:var(--heading);letter-spacing:.03em}\n.vitals-summary-counts{font-size:11px;color:var(--text-muted)}\n.vitals-pin-btn{min-height:24px;padding:2px 8px;font-size:11px;flex:none}\n.vitals-pin-btn.is-active{border-color:var(--active);background:rgba(111,178,240,.18);color:var(--active-text)}\n.vitals-inline-body{padding:8px 10px 10px;border-top:1px solid var(--line)}\n\n/* 分阵营卡片布局 */\n.vitals-groups{display:grid;grid-template-columns:repeat(auto-fit,minmax(240px,1fr));gap:9px}\n.vitals-groups.is-dock-layout{grid-template-columns:1fr;gap:8px}\n.vitals-group{display:flex;flex-direction:column;gap:6px;min-width:0}\n.vitals-group-head{display:flex;align-items:center;gap:6px;font-size:11.5px;color:var(--text-soft);padding:0 2px}\n.vitals-group-head small{margin-left:auto;color:var(--text-muted);font-size:11px}\n.vitals-faction-dot{width:7px;height:7px;border-radius:999px;background:var(--line-strong);flex:none}\n.vitals-faction-dot.is-blue{background:#68b2f8;box-shadow:0 0 6px rgba(104,178,248,.5)}\n.vitals-faction-dot.is-red{background:#eb7580;box-shadow:0 0 6px rgba(235,117,128,.5)}\n\n.vitals-card-list{display:flex;flex-direction:column;gap:6px}\n.vitals-unit-card{position:relative;overflow:hidden;padding:7px 9px;border:1px solid var(--card-line);border-left:2px solid var(--line-strong);border-radius:6px;background:var(--card);min-width:0}\n.vitals-unit-card.is-blue{border-left-color:rgba(104,178,248,.7)}\n.vitals-unit-card.is-red{border-left-color:rgba(235,117,128,.7)}\n.vitals-unit-card.is-current-actor{border-color:rgba(167,139,250,.55);box-shadow:inset 2px 0 #a78bfa}\n.vitals-unit-card.is-defeated{opacity:.58;border-style:dashed}\n.vitals-card-head{display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:4px 6px;margin-bottom:6px}\n.vitals-card-title{display:inline-flex;align-items:center;flex-wrap:wrap;gap:4px 6px;min-width:0}\n.vitals-avatar-slot{display:inline-flex;align-items:center;flex:none}\n.vitals-avatar-slot:empty{display:none}\n.vitals-avatar-slot .unit-avatar{display:inline-flex;align-items:center;justify-content:center;width:22px;height:22px;margin:0;overflow:hidden;flex:none}\n.vitals-avatar-slot .unit-avatar-frame{position:relative;display:grid;place-items:center;flex:none;box-sizing:border-box;width:22px;height:22px;overflow:hidden;border:1.5px solid rgb(var(--neutral-rgb) / .5);border-radius:999px;background:rgb(0 0 0 / .25)}\n.vitals-avatar-slot .unit-avatar-frame img{display:block;width:100%;height:100%;max-width:100%;max-height:100%;object-fit:cover}\n.vitals-unit-card.is-blue .vitals-avatar-slot .unit-avatar-frame{border-color:#5f93c8}\n.vitals-unit-card.is-red .vitals-avatar-slot .unit-avatar-frame{border-color:#c0727a}\n.vitals-unit-name{font-size:12.5px;color:var(--accent-text);overflow-wrap:anywhere}\n.vitals-unit-pos,.vitals-cluster-badge{font-size:10.5px;padding:0 5px;border:1px solid var(--line);border-radius:4px;color:var(--text-muted);background:rgba(255,255,255,.03);white-space:nowrap}\n.vitals-card-actions{display:inline-flex;align-items:center;gap:4px;margin-left:auto}\n.vitals-actor-tag{font-size:10px;padding:1px 5px;border-radius:4px;color:#dfd2ff;background:rgba(159,122,234,.18);border:1px solid rgba(159,122,234,.4);white-space:nowrap}\n.vitals-mini-btn{min-height:22px;padding:1px 6px;font-size:10.5px}\n.vitals-target-btn.is-chosen{border-color:var(--ready);background:rgba(108,199,154,.18);color:#c7f5dc}\n\n/* 左外侧悬浮“参战单位状态”侧边栏（直接挂在 shadow 下 position:fixed，主面板保持不动） */\n.vitals-dock{position:fixed;z-index:26;margin:0;border:var(--panel-border);border-radius:10px;background:var(--panel-bg),var(--ink-0);box-shadow:0 12px 34px rgba(0,0,0,.6),inset 0 1px 0 rgb(var(--sheen-rgb) / .05);display:flex;flex-direction:column;min-width:0;overflow:hidden;font-family:var(--font-body);color:var(--text)}\n.vitals-dock[hidden]{display:none!important}\n@keyframes dlcVitalsSlideLeft{from{opacity:.4;transform:translateX(8px)}to{opacity:1;transform:translateX(0)}}\n.vitals-dock[data-stage=\"1\"]{border-right:0;border-radius:8px 0 0 8px}\n.vitals-dock.is-narrow-flyout[data-stage=\"1\"]{border:var(--panel-border);border-radius:0 0 8px 8px}\n.vitals-dock[data-stage=\"2\"]{animation:dlcVitalsSlideLeft .16s ease-out}\n.vitals-dock[data-stage=\"1\"] .vitals-dock-head{border-bottom:0}\n.vitals-dock-head{padding:0;display:block;flex:none}\n.vitals-dock-toggle{display:flex;align-items:center;gap:8px;width:100%;min-height:36px;padding:6px 11px;border:0;background:transparent;color:var(--heading);font:inherit;letter-spacing:inherit;text-align:left;white-space:nowrap}\n.vitals-dock-toggle:hover{background:var(--header-hover)}\n.vitals-dock-title{font-family:var(--font-display);font-size:14px;color:var(--heading)}\n.vitals-dock-count{margin-left:auto;font-family:var(--font-body);font-size:11px;font-weight:400;letter-spacing:0;color:var(--text-soft)}\n.vitals-flyout-arrow{display:inline-flex;align-items:center;justify-content:center;width:18px;height:18px;color:var(--gold-dim)}\n.vitals-flyout-arrow::before{content:\"\";display:block;width:7px;height:7px;border-left:2px solid currentColor;border-bottom:2px solid currentColor;transform:rotate(45deg);transition:transform .16s ease}\n.vitals-dock[data-stage=\"2\"] .vitals-flyout-arrow::before{transform:rotate(-135deg)}\n.vitals-dock-body{flex:1 1 auto;min-height:0;overflow-y:auto;overflow-x:hidden;overscroll-behavior:contain;scrollbar-width:thin;scrollbar-color:var(--scrollbar) transparent;padding:9px}\n.vitals-empty{margin:0;padding:10px 12px;font-size:12px;color:var(--text-muted)}\n\n@media(max-width:560px){\n  .unit-vitals-section{margin:0 8px 8px}\n  .vitals-groups{grid-template-columns:1fr}\n  .vitals-res-row{grid-template-columns:34px 1fr auto;gap:4px;font-size:10.5px}\n}\n/* 自定义序列、意图与用法、右上角三段式外展“本次行动安排”及长按拖动调序/拖入移除（picker-sequence.css）\n   注意：严格不使用 --gold-bright（仅标题栏 .handle 使用），统一使用主题语义色与状态色。 */\n\n/* 顶部栏“切换为底部按钮”左侧的新增行动安排图标 */\n.plans-bar-toggle{position:relative}\n.plans-bar-toggle[aria-pressed=\"true\"]{color:var(--accent-text);background:rgb(var(--accent-rgb) / .14);border-color:rgb(var(--accent-rgb) / .38)}\n.plans-bar-count{position:absolute;top:1px;right:1px;min-width:14px;height:14px;padding:0 3px;border-radius:999px;background:rgb(var(--accent-rgb) / .85);color:#fff;font-family:var(--font-body);font-size:10px;font-weight:700;line-height:14px;text-align:center;pointer-events:none;font-variant-numeric:tabular-nums}\n\n/* 三段式悬浮侧边栏（直接挂在 shadow 下 position:fixed，主面板绝不移动或变形） */\n.plans-dock{position:fixed;z-index:26;margin:0;border:var(--panel-border);border-radius:10px;background:var(--panel-bg),var(--ink-0);box-shadow:0 12px 34px rgba(0,0,0,.6),inset 0 1px 0 rgb(var(--sheen-rgb) / .05);display:flex;flex-direction:column;min-width:0;overflow:hidden;font-family:var(--font-body);color:var(--text)}\n.plans-dock[hidden]{display:none!important}\n@keyframes dlcPlansDropDown{from{opacity:0;transform:translateY(-6px)}to{opacity:1;transform:translateY(0)}}\n@keyframes dlcPlansSlideRight{from{opacity:.4;transform:translateX(-8px)}to{opacity:1;transform:translateX(0)}}\n.plans-dock[data-stage=\"1\"]{border-left:0;border-radius:0 8px 8px 0;animation:dlcPlansDropDown .15s ease-out}\n.plans-dock.is-narrow-flyout[data-stage=\"1\"]{border:var(--panel-border);border-radius:0 0 8px 8px}\n.plans-dock[data-stage=\"2\"]{animation:dlcPlansSlideRight .16s ease-out}\n.plans-dock[data-stage=\"1\"] .plans-dock-head{border-bottom:0}\n\n.plans-dock-head{padding:0;display:block;flex:none}\n.plans-dock-toggle{display:flex;align-items:center;gap:8px;width:100%;min-height:36px;padding:6px 11px;border:0;background:transparent;color:var(--heading);font:inherit;letter-spacing:inherit;text-align:left;white-space:nowrap}\n.plans-dock-toggle:hover{background:var(--header-hover)}\n.plans-dock-toggle:focus-visible{outline-offset:-2px}\n.plans-dock-title{font-family:var(--font-display);font-size:14px;color:var(--heading)}\n.plans-dock-count{margin-left:auto;font-family:var(--font-body);font-size:11px;font-weight:400;letter-spacing:0;color:var(--text-soft)}\n.plans-flyout-arrow{display:inline-flex;align-items:center;justify-content:center;width:18px;height:18px;color:var(--gold-dim)}\n.plans-flyout-arrow::before{content:\"\";display:block;width:7px;height:7px;border-right:2px solid currentColor;border-bottom:2px solid currentColor;transform:rotate(-45deg);transition:transform .16s ease}\n.plans-dock[data-stage=\"2\"] .plans-flyout-arrow::before{transform:rotate(135deg)}\n\n.plans-dock-body{flex:1 1 auto;min-height:0;display:flex;flex-direction:column;overflow:hidden}\n.plans-dock .plans-list{flex:1 1 auto;min-height:0;overflow-y:auto;overflow-x:hidden;overscroll-behavior:contain;scrollbar-width:thin;scrollbar-color:var(--scrollbar) transparent;display:flex;flex-direction:column;gap:8px;padding:9px}\n.plans-dock .plan-row{display:flex;flex-direction:column;align-items:stretch;gap:6px;padding:8px 9px;min-width:0}\n.plans-dock .plans-empty{padding:11px 12px;font-size:12px;line-height:1.55}\n\n.plan-top{display:flex;align-items:center;gap:6px;min-width:0}\n.plan-top .plan-main{position:relative;flex:1 1 auto;min-width:0;padding:1px 3px}\n.plan-top .plan-name{font-size:12px;line-height:1.45}\n.plan-top-actions{position:relative;display:inline-flex;align-items:center;gap:5px;flex:none}\n.plan-top .plan-status{font-size:10px;padding:1px 5px;line-height:1.55}\n.plan-top .plan-remove{min-width:0;min-height:25px;padding:2px 7px;font-size:11px}\n.sr-only{position:absolute;width:1px;height:1px;padding:0;margin:-1px;overflow:hidden;clip:rect(0,0,0,0);white-space:nowrap;border:0}\n\n/* 长按拖动某项行动时：右上角覆盖切换为“移除该行动”，拖入时高亮变红放大 */\n.plan-step-drop-delete{position:absolute;right:0;top:-3px;bottom:-3px;min-width:110px;padding:0 9px;display:inline-flex;align-items:center;justify-content:center;gap:5px;border:1px solid rgba(235,120,132,.62);border-radius:6px;background:linear-gradient(135deg,rgba(155,48,58,.95),rgba(108,28,38,.97));color:#ffe2e6;font-size:11px;font-weight:600;white-space:nowrap;opacity:0;pointer-events:none;transform:scale(.94);transition:opacity .14s ease,transform .14s ease,background .14s ease,border-color .14s ease,box-shadow .14s ease;z-index:3}\n.plan-step-drop-delete svg{width:13px;height:13px;flex:none}\n.plan-row.is-dragging-step .plan-top-actions>.plan-status,\n.plan-row.is-dragging-step .plan-top-actions>.plan-remove{visibility:hidden}\n.plan-row.is-dragging-step .plan-step-drop-delete{opacity:1;transform:scale(1)}\n.plan-row.is-dragging-step .plan-step-drop-delete.is-hot{background:linear-gradient(135deg,#e5394b,#b51c2c);border-color:#ffa8b2;color:#fff;transform:scale(1.08);box-shadow:0 0 16px rgba(255,82,99,.62)}\n\n/* 步骤列表与拖拽浮层 */\n.plans-dock .plan-steps{display:flex;flex-direction:column;gap:4px}\n.plan-step-item{display:flex;align-items:center;gap:3px;min-width:0;user-select:none;-webkit-user-select:none}\n.plan-step-item.is-drag-placeholder{opacity:.38}\n.plan-step-item.is-drag-placeholder .plan-step-btn{border-style:dashed;border-color:var(--active)}\n.plan-drag-ghost{position:fixed;z-index:80;pointer-events:none;opacity:.95;transform:scale(1.03);box-shadow:0 10px 26px rgba(0,0,0,.62);border-radius:5px;background:var(--ink-1);transition:transform .12s ease,opacity .12s ease}\n.plan-drag-ghost .plan-step-tools{display:none}\n.plan-drag-ghost.is-over-delete{transform:translateY(24px) scale(.86);opacity:.52}\n.plan-drag-ghost.is-over-delete .plan-step-btn{border-color:#ff8a97;background:rgba(190,45,60,.28)}\n\n/* 步骤右侧紧凑工具组：前插(+↑) / 后插(+↓) / 前移(↑) / 后移(↓) + 待插入占位槽 */\n.plan-step-tools{flex:none;display:inline-flex;align-items:stretch;border:1px solid var(--card-line);border-radius:5px;background:rgba(0,0,0,.18);overflow:hidden}\n.plan-step-mini{min-width:19px;height:25px;padding:0 2px;border:0;border-right:1px solid var(--line);background:transparent;color:var(--text-soft);font-family:var(--font-body);font-size:11px;line-height:1;display:inline-flex;align-items:center;justify-content:center;white-space:nowrap}\n.plan-step-mini.step-ins-before,.plan-step-mini.step-ins-after{min-width:21px;font-size:10px;letter-spacing:-.04em;color:var(--accent-label)}\n.plan-step-mini.step-ins-after{border-right-color:var(--line-mid)}\n.plan-step-mini:last-child{border-right:0}\n.plan-step-mini:disabled{opacity:.28;cursor:default}\n.plan-step-mini:not(:disabled):hover{background:rgb(var(--accent-rgb) / .15);color:var(--accent-text)}\n.plan-step-mini.is-active,.seq-btn.is-active,.text-button.step-insert-before.is-active,.text-button.step-insert-after.is-active{background:rgba(111,178,240,.22);border-color:var(--active);color:var(--active-text)}\n.plan-insert-slot{display:flex;align-items:center;justify-content:space-between;gap:6px;padding:4px 7px;border:1px dashed var(--active);border-radius:5px;background:rgba(111,178,240,.11);color:var(--active-text);font-size:11px;line-height:1.4}\n.plan-insert-text{min-width:0;overflow-wrap:anywhere}\n.plan-insert-cancel{min-height:20px;padding:1px 6px;font-size:10.5px;flex:none}\n\n.plan-step-btn{flex:1 1 auto;min-width:0;display:flex;align-items:center;flex-wrap:wrap;gap:3px 5px;padding:4px 7px;border:1px solid var(--card-line);border-left:2px solid var(--line-strong);border-radius:5px;background:rgba(255,255,255,.025);color:var(--text);font-size:12px;line-height:1.42;text-align:left;transition:border-color .14s ease,background-color .14s ease}\n.plan-step-btn:not(:disabled):hover{border-color:var(--line-strong);background:rgb(var(--accent-rgb) / .11)}\n.plan-step-item.is-ready .plan-step-btn{border-left-color:var(--ready)}\n.plan-step-item.is-configuring .plan-step-btn{border-left-color:var(--active);background:rgba(111,178,240,.08)}\n.plan-step-item.is-unavailable .plan-step-btn{border-style:dashed;border-color:rgba(227,183,123,.52)}\n.plan-step-item.is-current-step .plan-step-btn{border-color:var(--active);border-left-width:3px;background:var(--active-bg)}\n.plan-step-badge,.seq-kind{flex:none;display:inline-flex;align-items:center;padding:0 5px;border:1px solid var(--line-mid);border-radius:4px;font-size:10px;line-height:1.55;white-space:nowrap;color:var(--accent-label);background:rgba(255,255,255,.04)}\n.kind-action{color:#d3bff5;border-color:rgba(159,122,234,.45);background:rgba(159,122,234,.14)}\n.kind-attack{color:#f6bebe;border-color:rgba(252,129,129,.45);background:rgba(252,129,129,.13)}\n.kind-authority{color:#f5cfa0;border-color:rgba(235,175,100,.45);background:rgba(235,175,100,.13)}\n.kind-law{color:#f7b4b4;border-color:rgba(240,120,120,.45);background:rgba(240,120,120,.13)}\n.kind-free{color:#a5ece3;border-color:rgba(79,209,197,.42);background:rgba(79,209,197,.12)}\n.plan-step-name,.seq-name{font-weight:600;color:var(--accent-text);overflow-wrap:anywhere}\n.plan-step-name[data-quality],.seq-name[data-quality]{color:var(--quality-color)}\n.plan-step-brief,.seq-brief{font-size:11px;color:var(--text-muted);overflow-wrap:anywhere}\n\n/* 顶部“自定义序列”编辑条 */\n.custom-sequence-bar{margin:8px 0 10px;padding:9px 11px;border:1px solid var(--line-mid);border-radius:8px;background:linear-gradient(165deg,var(--well-a),var(--well-b))}\n.seq-bar-head{display:flex;align-items:center;flex-wrap:wrap;gap:6px 10px;margin-bottom:7px}\n.seq-bar-title{font-family:var(--font-display);font-size:13px;color:var(--heading);letter-spacing:.04em}\n.seq-bar-sub{font-size:11px;color:var(--text-muted);flex:1 1 auto;min-width:140px}\n.seq-clear-btn{font-size:11px;padding:2px 8px}\n.seq-bar-empty{margin:0;font-size:12px;line-height:1.55;color:var(--text-soft)}\n.seq-chip-list{display:flex;align-items:center;flex-wrap:wrap;gap:6px}\n.seq-arrow{color:var(--text-muted);font-size:12px;user-select:none}\n.seq-chip{display:inline-flex;align-items:stretch;max-width:100%;border:1px solid var(--card-line);border-radius:6px;background:var(--card);overflow:hidden}\n.seq-chip.is-ready{border-color:rgba(108,199,154,.5)}\n.seq-chip.is-configuring{border-color:rgba(111,178,240,.5)}\n.seq-chip.is-active{border-color:var(--active);background:var(--active-bg);box-shadow:inset 2px 0 var(--active)}\n.seq-chip-jump{display:inline-flex;align-items:center;flex-wrap:wrap;gap:4px 5px;min-width:0;padding:5px 8px;border:0;background:transparent;color:var(--text);font-size:12px;line-height:1.4;text-align:left}\n.seq-chip-jump:hover{background:rgba(255,255,255,.04)}\n.seq-num{display:inline-flex;align-items:center;justify-content:center;min-width:17px;height:17px;padding:0 4px;border-radius:999px;background:rgb(var(--accent-rgb) / .18);color:var(--accent-text);font-size:11px;font-weight:600;font-variant-numeric:tabular-nums}\n.seq-actions{display:inline-flex;align-items:center;border-left:1px solid var(--line);background:rgba(0,0,0,.14)}\n.seq-btn{width:23px;min-height:28px;padding:0;border:0;border-right:1px solid var(--line);background:transparent;color:var(--text-soft);font-size:11px;line-height:1}\n.seq-btn.seq-ins-before,.seq-btn.seq-ins-after{width:25px;font-size:10px;letter-spacing:-.04em;color:var(--accent-label)}\n.seq-btn:last-child{border-right:0;font-size:14px;color:#e6c3c9}\n.seq-btn:not(:disabled):hover{background:rgb(var(--accent-rgb) / .14);color:var(--accent-text)}\n.seq-btn:last-child:not(:disabled):hover{background:rgba(189,125,140,.18);color:#ffdae1}\n.seq-insert-indicator{display:inline-flex;align-items:center;gap:5px;padding:4px 7px;border:1px dashed var(--active);border-radius:6px;background:rgba(111,178,240,.12);color:var(--active-text);font-size:11px;line-height:1.4}\n.seq-ins-cancel{width:18px;height:18px;padding:0;border:1px solid rgba(111,178,240,.4);border-radius:4px;background:rgba(0,0,0,.2);color:var(--active-text);font-size:12px;line-height:1}\n.seq-ins-cancel:hover{background:rgba(189,125,140,.24);border-color:rgba(235,120,132,.55);color:#ffdae1}\n\n/* “意图与用法（选填）”与多步详情框 */\n.usage-details{margin:6px 0 8px}\n.usage-details>summary{font-size:12px;color:var(--accent-label);cursor:pointer;user-select:none}\n.skill-usage,.usage-details .free-usage{display:block;width:100%;margin-top:6px;min-height:56px;resize:vertical;line-height:1.55;font-size:13px}\n.free-steps-wrap{border-top:1px solid var(--line)}\n.chosen-detail+.chosen-detail{border-top:2px solid var(--line-mid)}\n.chosen-detail.is-focused-step{box-shadow:inset 3px 0 var(--active);background:rgba(28,47,69,.28)}\n.chosen-title-group{display:flex;align-items:center;flex-wrap:wrap;gap:6px;min-width:0}\n.chosen-title-group>[data-quality]{color:var(--quality-color)}\n.chosen-actions{display:flex;align-items:center;flex-wrap:wrap;gap:5px;margin-left:auto}\n.step-order-pill{display:inline-flex;align-items:center;padding:1px 7px;border:1px solid rgba(111,178,240,.45);border-radius:999px;background:rgba(111,178,240,.12);color:var(--active-text);font-size:11px;font-weight:600;white-space:nowrap}\n.ascension-step-box{margin-top:6px;border-top:1px solid var(--line);padding-top:8px}\n.ascension-step-head{padding:0 12px;margin-bottom:6px}\n@keyframes dlcJumpFlash{0%{box-shadow:inset 0 0 0 2px var(--active),0 0 14px rgba(111,178,240,.35)}100%{box-shadow:inset 0 0 0 0 transparent}}\n.jump-flash{animation:dlcJumpFlash .85s ease-out}\n@media(max-width:560px){\n  .chosen-heading{flex-wrap:wrap}\n  .chosen-actions .text-button{padding:4px 7px;font-size:11px}\n  .custom-sequence-bar{padding:8px 9px}\n}\n/* 面板八方向边框与四角拖拽放缩手柄（panel-resize.css） */\n.picker>.body{flex:1 1 auto}\n.dlc-resize-handle{position:absolute;z-index:14;touch-action:none;user-select:none}\n.dlc-resize-n{top:0;left:10px;right:10px;height:5px;cursor:ns-resize}\n.dlc-resize-s{bottom:0;left:10px;right:10px;height:6px;cursor:ns-resize}\n.dlc-resize-w{left:0;top:10px;bottom:10px;width:6px;cursor:ew-resize}\n.dlc-resize-e{right:0;top:10px;bottom:10px;width:6px;cursor:ew-resize}\n.dlc-resize-nw{top:0;left:0;width:10px;height:10px;cursor:nwse-resize;z-index:15}\n.dlc-resize-ne{top:0;right:0;width:10px;height:10px;cursor:nesw-resize;z-index:15}\n.dlc-resize-sw{bottom:0;left:0;width:12px;height:12px;cursor:nesw-resize;z-index:15}\n.dlc-resize-se{bottom:0;right:0;width:13px;height:13px;cursor:nwse-resize;z-index:15}\n.dlc-resize-se::after{content:\"\";position:absolute;right:3px;bottom:3px;width:7px;height:7px;border-right:1.5px solid rgb(var(--accent-rgb) / .38);border-bottom:1.5px solid rgb(var(--accent-rgb) / .38);border-radius:0 0 2px 0;pointer-events:none}\n.is-resizing{user-select:none!important;transition:none!important}\n/* 参战单位状态卡“双层同源环境光染底 + 宽卡上限取景 + 战况总览同款五维彩色图标 + 主题暖淡金/暖米白配色”（picker-vitals-backdrop.css · 试用版）\n   严格不使用 --gold-bright（仅标题栏 .handle 使用）。 */\n\n/* 修正：dumbbell 图标左手柄小孔 path 勘误保持对称，且 HP=0（is-defeated）整卡保持 opacity: 1 绝不压暗 */\n.vitals-unit-card.is-defeated {\n  opacity: 1;\n}\n\n.vitals-unit-card > :not(.vitals-card-backdrop) {\n  position: relative;\n  z-index: 1;\n}\n\n/* 与 {战况总览} 完全同款的五维图标与五色语义着色（含悬停浮窗与状态卡） */\n.vitals-attr-chip {\n  gap: 2.5px;\n  padding: 2px 3px;\n}\n.vitals-attr-icon {\n  display: inline-flex;\n  align-items: center;\n  justify-content: center;\n  width: 10.5px;\n  height: 10.5px;\n  flex: none;\n  color: var(--attr-color, var(--accent-label));\n}\n.vitals-attr-icon svg {\n  width: 100%;\n  height: 100%;\n}\n.vitals-attr-chip[data-attr-tone=\"str\"] { --attr-color: #fc8181; border-color: rgba(252,129,129,.34); background: rgba(252,129,129,.08); }\n.vitals-attr-chip[data-attr-tone=\"agi\"] { --attr-color: #68d391; border-color: rgba(104,211,145,.34); background: rgba(104,211,145,.08); }\n.vitals-attr-chip[data-attr-tone=\"con\"] { --attr-color: #f6ad55; border-color: rgba(246,173,85,.34); background: rgba(246,173,85,.08); }\n.vitals-attr-chip[data-attr-tone=\"int\"] { --attr-color: #63b3ed; border-color: rgba(99,179,237,.34); background: rgba(99,179,237,.08); }\n.vitals-attr-chip[data-attr-tone=\"spi\"] { --attr-color: #b794f4; border-color: rgba(183,148,244,.34); background: rgba(183,148,244,.08); }\n.vitals-attr-chip[data-attr-tone] b {\n  color: var(--attr-color);\n}\n.vitals-attr-chip[data-attr-tone] i {\n  color: var(--accent-text);\n  font-weight: 600;\n}\n\n/* 可点击切换指挥 / 选目标的战况卡片悬停反馈 */\n.vitals-unit-card.is-commandable-card,\n.vitals-unit-card.is-targetable-card {\n  cursor: pointer;\n  transition: border-color .15s ease, box-shadow .15s ease, background-color .15s ease;\n}\n.vitals-unit-card.is-commandable-card:hover {\n  border-color: rgba(182, 160, 248, .68);\n  box-shadow: 0 2px 10px rgba(0, 0, 0, .28), inset 0 1px 0 rgba(255, 255, 255, .1);\n}\n.vitals-unit-card.is-commandable-card.is-current-actor:hover {\n  border-color: rgba(196, 178, 255, .82);\n  box-shadow: inset 2px 0 #b79cf8, 0 2px 10px rgba(0, 0, 0, .28);\n}\n.vitals-unit-card.is-targetable-card:hover {\n  border-color: var(--active);\n}\n.vitals-unit-card.has-backdrop {\n  box-shadow: inset 0 1px 0 rgba(255, 255, 255, .08);\n}\n\n/* 外层容器覆盖整张卡，承载“底层全卡同源柔焦环境光 + 上层右半幅限宽S曲线羽化立绘” */\n.vitals-card-backdrop {\n  position: absolute;\n  inset: 0;\n  z-index: 0;\n  pointer-events: none;\n  overflow: hidden;\n  border-radius: inherit;\n}\n\n/* 第 1 层：全卡同源柔焦环境光（进一步提亮左半幅色彩漫射，让整卡底色更通透鲜活） */\n.vitals-backdrop-wash {\n  position: absolute;\n  inset: -16px;\n  width: calc(100% + 32px);\n  height: calc(100% + 32px);\n  object-fit: cover;\n  object-position: var(--vb-pos, 50% 20%);\n  filter: blur(20px) saturate(1.42) brightness(1.06);\n  opacity: .45;\n  transform: scale(1.1);\n  transition: opacity .2s ease;\n  -webkit-mask-image: linear-gradient(to right, rgba(0,0,0,.88) 0%, rgba(0,0,0,.66) 48%, rgba(0,0,0,.22) 88%, transparent 100%);\n  mask-image: linear-gradient(to right, rgba(0,0,0,.88) 0%, rgba(0,0,0,.66) 48%, rgba(0,0,0,.22) 88%, transparent 100%);\n}\n\n/* 第 2 层：右半幅清晰立绘 —— 提亮至 .88 不透明度与 1.07 明度，角色色彩清澈明亮 */\n.vitals-backdrop-img {\n  position: absolute;\n  top: 0;\n  right: 0;\n  bottom: 0;\n  width: min(var(--vb-width, 68%), var(--vb-max-px, 194px));\n  height: 100%;\n  object-fit: cover;\n  object-position: var(--vb-pos, 54% 16%);\n  opacity: .88;\n  filter: saturate(1.12) contrast(1.02) brightness(1.07);\n  transform: scale(1.02);\n  transition: opacity .2s ease, transform .25s ease;\n  -webkit-mask-image: linear-gradient(\n    to left,\n    rgba(0,0,0,1) 0%,\n    rgba(0,0,0,.96) 24%,\n    rgba(0,0,0,.82) 42%,\n    rgba(0,0,0,.55) 59%,\n    rgba(0,0,0,.25) 76%,\n    rgba(0,0,0,.07) 90%,\n    transparent 100%\n  );\n  mask-image: linear-gradient(\n    to left,\n    rgba(0,0,0,1) 0%,\n    rgba(0,0,0,.96) 24%,\n    rgba(0,0,0,.82) 42%,\n    rgba(0,0,0,.55) 59%,\n    rgba(0,0,0,.25) 76%,\n    rgba(0,0,0,.07) 90%,\n    transparent 100%\n  );\n}\n\n.vitals-unit-card.has-backdrop:hover .vitals-backdrop-wash {\n  opacity: .52;\n}\n.vitals-unit-card.has-backdrop:hover .vitals-backdrop-img {\n  opacity: .95;\n  transform: scale(1.045);\n}\n.vitals-unit-card.is-defeated .vitals-backdrop-img {\n  opacity: .84;\n}\n\n/* 文本颜色：统一采用主题暖淡金（--accent-text），配合紧贴字形的高密度暗晕保证提亮背景后依然锐利 */\n.vitals-unit-card.has-backdrop .vitals-res-val,\n.vitals-unit-card.has-backdrop .vitals-res-row.is-empty .vitals-res-val {\n  background: transparent;\n  padding: 0;\n  color: var(--accent-text);\n  font-weight: 600;\n  text-shadow:\n    0 1px 2px rgba(5,6,12,.98),\n    0 0 4px rgba(5,6,12,.95),\n    0 0 10px rgba(5,6,12,.72);\n}\n.vitals-unit-card.has-backdrop .vitals-res-row.is-critical .vitals-res-val {\n  color: #ffc6cd;\n}\n.vitals-unit-card.has-backdrop .vitals-unit-name {\n  color: var(--accent-text);\n  text-shadow: 0 1px 3px rgba(6,7,14,.9);\n}\n.vitals-unit-card.has-backdrop .vitals-res-key {\n  color: var(--text-soft);\n  text-shadow: 0 1px 3px rgba(6,7,14,.88);\n}\n.vitals-unit-card.has-backdrop .vitals-res-track {\n  background: rgba(8,9,16,.52);\n  border-color: rgba(255,255,255,.12);\n}\n\n/* 位置标签与底部五维芯片采用轻薄通透毛玻璃，保留五维各自语义微彩边框 */\n.vitals-unit-card.has-backdrop .vitals-unit-pos,\n.vitals-unit-card.has-backdrop .vitals-cluster-badge {\n  background: rgba(12,14,24,.36);\n  border-color: rgba(255,255,255,.16);\n  color: var(--accent-text);\n  text-shadow: 0 1px 2px rgba(6,7,14,.9);\n  backdrop-filter: blur(3px);\n}\n.vitals-unit-card.has-backdrop .vitals-attr-strip {\n  border-top-color: rgba(255,255,255,.1);\n}\n.vitals-unit-card.has-backdrop .vitals-attr-chip {\n  background: rgba(12,14,24,.44);\n  text-shadow: 0 1px 2px rgba(6,7,14,.92);\n  backdrop-filter: blur(3px);\n}\n.vitals-unit-card.has-backdrop .vitals-mini-btn,\n.vitals-unit-card.has-backdrop .vitals-actor-tag {\n  background-color: rgba(14,16,28,.56);\n  border-color: rgba(255,255,255,.2);\n  text-shadow: 0 1px 2px rgba(6,7,14,.9);\n  backdrop-filter: blur(3px);\n}\n.vitals-unit-card.has-backdrop .vitals-target-btn.is-chosen {\n  background-color: rgba(22,60,44,.76);\n}\n\n/* “柔和底纹”档位（同步适度提亮） */\n.vitals-backdrop-soft .vitals-backdrop-wash {\n  opacity: .28;\n}\n.vitals-backdrop-soft .vitals-backdrop-img,\n.vitals-backdrop-soft .vitals-unit-card.is-defeated .vitals-backdrop-img {\n  opacity: .64;\n}\n.vitals-backdrop-soft .vitals-unit-card.has-backdrop:hover .vitals-backdrop-img {\n  opacity: .74;\n}\n\n/* 面板设置中关闭“立绘底纹”时即时隐藏，恢复常规纯色卡片 */\n.vitals-backdrop-off .vitals-card-backdrop {\n  display: none !important;\n}\n.vitals-backdrop-off .vitals-unit-card.has-backdrop .vitals-res-val {\n  color: var(--text);\n  font-weight: 400;\n  text-shadow: none;\n}\n.vitals-backdrop-off .vitals-unit-card.has-backdrop .vitals-unit-name,\n.vitals-backdrop-off .vitals-unit-card.has-backdrop .vitals-res-key {\n  text-shadow: none;\n}\n\n/* 面板设置内的开关样式 */\n.backdrop-toggle-row .backdrop-chip {\n  font-size: 13px;\n  min-height: 34px;\n  padding: 4px 12px;\n}\n.backdrop-setting-note {\n  margin: 7px 2px 0;\n  font-size: 11px;\n  line-height: 1.5;\n  color: var(--text-muted);\n}\n\n/* 技能选择列表与下方已选步骤配置区的明确分界线 + 每个步骤独立圆角边框卡片 */\n.skills-group:has(+ .chosen-detail),\n.builtin-group:has(+ .chosen-detail),\n.free-section .free-list:has(+ .free-steps-wrap),\n.free-section .free-list:has(+ .free-detail) {\n  border-bottom: 1.5px solid var(--line-mid);\n  box-shadow: 0 4px 10px rgba(0, 0, 0, .24);\n}\n.category-content > .chosen-detail,\n.free-steps-wrap > .chosen-detail,\n.free-detail > .free-chosen {\n  margin: 10px;\n  padding: 10px 12px;\n  border: 1px solid var(--line-mid);\n  border-left: 3px solid var(--line-strong);\n  border-radius: 8px;\n  background: linear-gradient(165deg, rgba(16, 15, 28, .62), rgba(10, 10, 18, .76));\n  box-shadow: 0 3px 12px rgba(0, 0, 0, .26), inset 0 1px 0 rgb(var(--sheen-rgb) / .04);\n}\n.category-content > .chosen-detail + .chosen-detail,\n.free-steps-wrap > .chosen-detail + .chosen-detail,\n.free-detail > .free-chosen + .free-chosen {\n  margin-top: 9px;\n  border-top: 1px solid var(--line-mid);\n}\n.category-content > .chosen-detail.is-focused-step,\n.free-steps-wrap > .chosen-detail.is-focused-step {\n  border-color: rgba(111, 178, 240, .58);\n  border-left: 3px solid var(--active);\n  background: linear-gradient(165deg, rgba(28, 47, 72, .44), rgba(14, 22, 36, .7));\n  box-shadow: 0 4px 14px rgba(0, 0, 0, .32), inset 0 1px 0 rgba(160, 210, 255, .08);\n}\n.free-steps-wrap {\n  border-top: 0;\n  padding: 1px 0 2px;\n}\n.free-section .free-detail {\n  gap: 0;\n  padding: 1px 0 2px;\n}\n@media(max-width:560px) {\n  .category-content > .chosen-detail,\n  .free-steps-wrap > .chosen-detail,\n  .free-detail > .free-chosen {\n    margin: 8px;\n    padding: 9px 10px;\n  }\n}\n/* 二维战术网格与面板设置“战场坐标维度”样式（picker-2d.css） */\n.coord-mode-setting .backdrop-setting-note {\n  margin-top: 6px;\n}\n.coord-mode-status {\n  display: inline-block;\n  margin-left: 6px;\n  padding: 0 6px;\n  border: 1px solid rgb(var(--gold-rgb, 214 180 118) / .38);\n  border-radius: 4px;\n  color: var(--accent-text, #efd8ad);\n  font-size: 10.5px;\n  font-weight: 500;\n  line-height: 1.5;\n  vertical-align: 1px;\n}\n\n.axis-caption-head {\n  display: flex;\n  align-items: center;\n  flex-wrap: wrap;\n  gap: 6px 10px;\n}\n.axis-compass-pill {\n  display: inline-flex;\n  align-items: center;\n  gap: 5px;\n  padding: 1px 7px;\n  border: 1px solid var(--line);\n  border-radius: 999px;\n  background: rgba(0, 0, 0, .2);\n  color: var(--text-muted);\n  font-size: 10.5px;\n  font-variant-numeric: tabular-nums;\n}\n\n.axis-2d-pager {\n  display: flex;\n  align-items: center;\n  flex-wrap: wrap;\n  gap: 5px 8px;\n  margin-bottom: 6px;\n}\n\n.axis-2d-measure-toolbar {\n  display: grid;\n  grid-template-columns: repeat(2, minmax(0, 1fr));\n  align-items: end;\n  gap: 8px;\n  padding: 6px 11px 0;\n  min-width: 0;\n}\n@media (max-width: 520px) {\n  .axis-2d-measure-toolbar {\n    grid-template-columns: 1fr;\n  }\n}\n.axis-2d-measure-toolbar label {\n  display: flex;\n  flex-direction: column;\n  gap: 3px;\n  min-width: 0;\n  color: var(--text-muted);\n  font-size: 11px;\n}\n.axis-2d-measure-toolbar .axis-select {\n  display: block;\n  width: 100%;\n  min-width: 0;\n  max-width: 100%;\n  min-height: 30px;\n  padding: 4px 22px 4px 8px;\n  border: 1px solid var(--line-mid);\n  border-radius: 6px;\n  background: var(--field, rgba(14, 16, 24, .75));\n  color: var(--text);\n  font: inherit;\n  font-size: 12px;\n  text-overflow: ellipsis;\n  color-scheme: dark;\n  cursor: pointer;\n}\n.axis-2d-measure-toolbar .axis-select[data-faction=\"blue\"] {\n  border-color: #5f93c8;\n  color: #cfe3f7;\n}\n.axis-2d-measure-toolbar .axis-select[data-faction=\"red\"] {\n  border-color: #c0727a;\n  color: #f6d3d6;\n}\n.picker-readout-row {\n  display: flex;\n  align-items: center;\n  justify-content: space-between;\n  flex-wrap: wrap;\n  gap: 5px 10px;\n  padding: 5px 11px 2px;\n}\n.picker-axis-readout {\n  flex: 1 1 220px;\n  min-width: 0;\n  color: var(--text-soft, var(--text));\n  font-size: 11.8px;\n  line-height: 1.45;\n  overflow-wrap: anywhere;\n}\n.picker-axis-readout .axis-readout-unit[data-faction=\"blue\"] {\n  color: #a9d0f5;\n  font-weight: 600;\n}\n.picker-axis-readout .axis-readout-unit[data-faction=\"red\"] {\n  color: #f2b3b9;\n  font-weight: 600;\n}\n.picker-axis-readout .picker-command-hint {\n  margin-left: 6px;\n  padding: 0 5px;\n  border-radius: 4px;\n  border: 1px solid rgba(185, 162, 224, .42);\n  background: rgba(150, 118, 214, .14);\n  color: #e2d4fb;\n  font-size: 10.5px;\n  white-space: nowrap;\n}\n.axis-measure-actions {\n  display: inline-flex;\n  align-items: center;\n  gap: 5px;\n  flex: none;\n}\n.axis-measure-btn {\n  appearance: none;\n  display: inline-flex;\n  align-items: center;\n  gap: 3px;\n  height: 22px;\n  padding: 0 7.5px;\n  border: 1px solid var(--line-strong);\n  border-radius: 5px;\n  background: rgba(16, 18, 26, .62);\n  color: var(--text-soft, var(--text));\n  font: inherit;\n  font-size: 10.8px;\n  line-height: 1;\n  white-space: nowrap;\n  cursor: pointer;\n  transition: border-color .14s ease, background-color .14s ease, color .14s ease;\n}\n.axis-measure-btn:hover {\n  border-color: var(--gold);\n  color: var(--accent-text);\n  background: rgb(var(--gold-rgb, 214 180 118) / .14);\n}\n.axis-measure-btn[aria-pressed=\"true\"] {\n  border-color: rgba(216, 198, 246, .78);\n  background: rgba(150, 118, 214, .24);\n  color: #efe6ff;\n}\n.axis-2d-headbar {\n  display: flex;\n  align-items: center;\n  justify-content: space-between;\n  flex-wrap: wrap;\n  gap: 6px 8px;\n  padding: 2px 11px 0;\n}\n.axis-2d-headbar .axis-scroll-hint {\n  color: var(--text-muted);\n  font-size: 10.8px;\n  line-height: 1.35;\n}\n\n.axis-scroll.is-2d-scroll.axis-2d-viewport {\n  position: relative;\n  display: grid;\n  grid-template-columns: 28px minmax(0, 1fr);\n  grid-template-rows: var(--axis-2d-stage-h, 420px) 22px;\n  overflow: hidden;\n  max-height: none;\n  margin: 5px 8px 0;\n  padding: 0;\n  border: 1px solid var(--line-mid);\n  border-radius: 8px;\n  background: radial-gradient(120% 120% at 50% 0%, rgb(var(--accent-rgb) / .07), transparent 65%), rgba(0, 0, 0, .24);\n  user-select: none;\n  -webkit-user-select: none;\n  overflow: clip;\n  overscroll-behavior: auto;\n}\n.axis-scroll.is-2d-scroll.axis-2d-viewport.is-wheel-active {\n  border-color: rgb(var(--gold-rgb, 214 180 118) / .48);\n  box-shadow: inset 0 0 0 1px rgb(var(--gold-rgb, 214 180 118) / .16);\n}\n.axis-scroll.is-2d-scroll.axis-2d-viewport.is-panning {\n  border-color: rgb(var(--gold-rgb, 214 180 118) / .62);\n  box-shadow: inset 0 0 0 1px rgb(var(--gold-rgb, 214 180 118) / .24);\n}\n.axis-2d-stage {\n  grid-column: 2;\n  grid-row: 1;\n  position: relative;\n  overflow: hidden; overflow: clip;\n  width: 100%;\n  height: 100%;\n  cursor: grab;\n  touch-action: none;\n}\n.axis-2d-viewport.is-panning .axis-2d-stage,\n.axis-2d-viewport.is-panning .axis-2d-stage * {\n  cursor: grabbing !important;\n}\n\n.axis-grid-2d {\n  position: absolute;\n  top: 0;\n  left: 0;\n  display: grid;\n  gap: 2px;\n  width: calc(var(--axis-2d-cols, 8) * var(--axis-2d-base-cell, 48px) + (var(--axis-2d-cols, 8) - 1) * 2px + 6px);\n  max-width: none;\n  min-width: 0;\n  margin: 0;\n  padding: 3px;\n  box-sizing: border-box;\n  transform-origin: 0 0;\n}\n.axis-grid-2d img {\n  -webkit-user-drag: none;\n  user-select: none;\n}\n\n.axis-grid-2d .axis-2d-vector {\n  position: absolute;\n  inset: 0;\n  width: 100%;\n  height: 100%;\n  pointer-events: none;\n  z-index: 1;\n  overflow: visible;\n}\n\n.axis-2d-yruler-box {\n  grid-column: 1;\n  grid-row: 1;\n  position: relative;\n  overflow: hidden;\n  background: var(--surface, rgba(20, 22, 28, .95));\n  border-right: 1px solid var(--line);\n  z-index: 8;\n}\n.axis-2d-yruler-track {\n  position: absolute;\n  top: 0;\n  left: 0;\n  right: 0;\n  display: grid;\n  box-sizing: border-box;\n  will-change: transform;\n}\n.axis-2d-xruler-box {\n  grid-column: 2;\n  grid-row: 2;\n  position: relative;\n  overflow: hidden;\n  background: var(--surface, rgba(20, 22, 28, .95));\n  border-top: 1px solid var(--line);\n  z-index: 8;\n}\n.axis-2d-xruler-track {\n  position: absolute;\n  top: 0;\n  bottom: 0;\n  left: 0;\n  display: grid;\n  box-sizing: border-box;\n  will-change: transform;\n}\n.axis-2d-ruler-y,\n.axis-2d-ruler-x,\n.axis-2d-corner {\n  display: flex;\n  align-items: center;\n  justify-content: center;\n  color: var(--text-muted);\n  font-size: 10.5px;\n  font-weight: 600;\n  font-variant-numeric: tabular-nums;\n  user-select: none;\n  min-width: 0;\n  min-height: 0;\n  overflow: hidden;\n}\n.axis-2d-corner {\n  grid-column: 1;\n  grid-row: 2;\n  z-index: 9;\n  font-size: 9px;\n  background: var(--surface, rgba(20, 22, 28, .98));\n  border-top: 1px solid var(--line);\n  border-right: 1px solid var(--line);\n}\n\n.axis-2d-map-hud {\n  display: inline-flex;\n  align-items: center;\n  flex: none;\n  margin-left: auto;\n  border: 1px solid var(--line-strong);\n  border-radius: 6px;\n  background: rgba(16, 18, 26, .68);\n  overflow: hidden;\n}\n.axis-2d-map-hud:hover {\n  border-color: var(--gold);\n}\n.axis-2d-hud-btn,\n.axis-2d-hud-reset {\n  appearance: none;\n  border: 0;\n  background: transparent;\n  color: var(--text);\n  font: inherit;\n  font-size: 11px;\n  font-weight: 600;\n  line-height: 1;\n  height: 22px;\n  padding: 0 7px;\n  cursor: pointer;\n  font-variant-numeric: tabular-nums;\n  transition: background-color .12s ease, color .12s ease;\n}\n.axis-2d-hud-reset {\n  min-width: 42px;\n  padding: 0 5px;\n  font-size: 10px;\n  color: var(--accent-label);\n  border-left: 1px solid var(--line);\n  border-right: 1px solid var(--line);\n}\n.axis-2d-hud-btn:hover,\n.axis-2d-hud-reset:hover {\n  background: rgb(var(--gold-rgb, 214 180 118) / .18);\n  color: var(--accent-text);\n}\n\n/* 严格 1:1 等大正方形棋盘格：子元素全部脱离文档流，任何单位数与地形均不改变格宽高 */\n.axis-grid-2d .axis-cell-2d {\n  position: relative;\n  display: block;\n  flex: none;\n  aspect-ratio: 1 / 1;\n  width: 100%;\n  min-width: 0;\n  max-width: none;\n  min-height: 0;\n  padding: 0;\n  border: 1px solid var(--line);\n  border-radius: 5px;\n  background: rgba(255, 255, 255, .016);\n  box-sizing: border-box;\n  overflow: visible;\n  transition: border-color .12s ease, background-color .12s ease, box-shadow .12s ease;\n}\n.axis-grid-2d .axis-cell-2d.is-alt {\n  background: rgb(var(--accent-rgb) / .03);\n}\n.axis-grid-2d .axis-cell-2d.is-clickable-cell {\n  cursor: pointer;\n}\n.axis-grid-2d .axis-cell-2d.is-clickable-cell:hover {\n  border-color: rgb(var(--gold-rgb, 214 180 118) / .65);\n}\n.axis-grid-2d .axis-cell-2d.has-terrain {\n  background-image: repeating-linear-gradient(\n    -45deg,\n    rgba(218, 178, 108, .085) 0,\n    rgba(218, 178, 108, .085) 4px,\n    transparent 4px,\n    transparent 9px\n  );\n  border-color: rgba(218, 178, 108, .36);\n}\n.axis-grid-2d .axis-cell-2d.in-range {\n  border-color: rgba(116, 189, 242, .58);\n  background-color: rgba(88, 162, 224, .12);\n}\n.axis-grid-2d .axis-cell-2d.covered {\n  border-color: rgba(235, 183, 98, .68);\n  background-color: rgba(224, 158, 72, .17);\n  box-shadow: inset 0 0 0 1px rgba(235, 183, 98, .3);\n}\n.axis-grid-2d .axis-cell-2d.is-center {\n  border-color: var(--active, #86c4ff);\n  box-shadow: 0 0 0 1.5px var(--active, #86c4ff), inset 0 0 10px rgba(134, 196, 255, .18);\n}\n.axis-grid-2d .axis-cell-2d.is-origin {\n  border-color: rgba(196, 172, 238, .66);\n  box-shadow: inset 0 -2.5px 0 #b9a2e0;\n}\n.axis-grid-2d .axis-cell-2d.in-range.is-origin {\n  border-color: rgba(116, 189, 242, .72);\n  box-shadow: inset 0 -2.5px 0 #b9a2e0, inset 0 0 0 1px rgba(116, 189, 242, .32);\n}\n.axis-grid-2d .axis-cell-2d.is-center.is-origin {\n  box-shadow: 0 0 0 1.5px var(--active, #86c4ff), inset 0 -2.5px 0 #b9a2e0;\n}\n.axis-grid-2d .axis-cell-2d.is-planned {\n  box-shadow: inset 0 -2.5px 0 rgba(185, 162, 224, .65);\n}\n.axis-grid-2d .axis-cell-2d.is-planned::before {\n  position: absolute;\n  top: 1px;\n  left: 2px;\n  content: \"移后\";\n  color: #d6c2f7;\n  font-size: 7.8px;\n  line-height: 1.1;\n  pointer-events: none;\n  z-index: 3;\n}\n\n.axis-2d-terrains {\n  position: absolute;\n  inset: 2px;\n  display: flex;\n  flex-wrap: wrap;\n  align-content: center;\n  justify-content: center;\n  gap: 1.5px;\n  pointer-events: none;\n  z-index: 1;\n}\n.axis-grid-2d .axis-cell-2d.has-unit .axis-2d-terrains {\n  opacity: .22;\n  align-content: flex-start;\n}\n.axis-terrain-chip {\n  display: inline-block;\n  max-width: 100%;\n  padding: 0 3px;\n  border: 1px solid rgba(226, 189, 122, .4);\n  border-radius: 3px;\n  background: rgba(196, 152, 76, .2);\n  color: #efd7a8;\n  font-size: 8.2px;\n  line-height: 1.25;\n  overflow: hidden;\n  text-overflow: ellipsis;\n  white-space: nowrap;\n}\n\n/* 同格多单位按 k×k (1×1 / 2×2 / 3×3 / 4×4) 平方宫格等比缩放 */\n.axis-2d-units {\n  position: absolute;\n  inset: 1.5px;\n  display: grid;\n  grid-template-columns: repeat(var(--sub-k, 1), minmax(0, 1fr));\n  grid-template-rows: repeat(var(--sub-k, 1), minmax(0, 1fr));\n  gap: 1.5px;\n  width: auto;\n  height: auto;\n  min-width: 0;\n  min-height: 0;\n  pointer-events: none;\n  z-index: 2;\n}\n.axis-2d-units.is-dense {\n  inset: 1.5px;\n  gap: 1px;\n}\n\n/* 纯图标战术棋子（无下方姓名文本，1/1、1/4、1/9 全尺寸统一保留 HP + MP/SP 双行微缩条；角标与朝向用 12px+scale 规避移动端最小字号放大） */\n.axis-grid-2d .axis-cell-2d .unit {\n  position: relative;\n  z-index: 2;\n  pointer-events: auto;\n  display: flex;\n  flex-direction: column;\n  align-items: center;\n  justify-content: space-between;\n  gap: 1px;\n  width: 100%;\n  height: 100%;\n  min-width: 0;\n  min-height: 0;\n  margin: 0;\n  padding: 1.5px 1.5px 1.5px;\n  border-radius: 4.5px;\n  overflow: hidden;\n  -webkit-text-size-adjust: 100%;\n  text-size-adjust: 100%;\n}\n.axis-grid-2d .axis-cell-2d .unit.is-peer-hover {\n  border-color: var(--gold);\n  box-shadow: 0 0 0 1.5px var(--gold), 0 0 10px rgba(238, 208, 117, .28);\n}\n.axis-grid-2d .axis-cell-2d .axis-2d-units[data-subgrid=\"2\"] .unit {\n  padding: 1.5px 1.2px 1px;\n  border-radius: 3.5px;\n  gap: .5px;\n}\n.axis-grid-2d .axis-cell-2d .axis-2d-units.is-dense .unit {\n  padding: 1px 1px .8px;\n  border-radius: 2.5px;\n  gap: .5px;\n}\n.axis-grid-2d .axis-cell-2d .unit.is-actor {\n  padding-top: 3.5px;\n}\n.axis-grid-2d .axis-cell-2d .axis-2d-units[data-subgrid=\"2\"] .unit.is-actor,\n.axis-grid-2d .axis-cell-2d .axis-2d-units.is-dense .unit.is-actor {\n  padding-top: 2.2px;\n}\n.axis-grid-2d .axis-cell-2d .unit.is-actor::before {\n  height: 2px;\n}\n.axis-grid-2d .axis-cell-2d .unit:disabled,\n.axis-grid-2d .axis-cell-2d .unit.is-skill-muted {\n  opacity: 1;\n  filter: saturate(.76) brightness(.86);\n}\n.axis-grid-2d .axis-cell-2d .unit.is-actor:disabled,\n.axis-grid-2d .axis-cell-2d .unit.is-actor.is-skill-muted,\n.axis-grid-2d .axis-cell-2d .unit.is-measure-origin,\n.axis-grid-2d .axis-cell-2d .unit.is-measure-target {\n  filter: none;\n}\n.axis-grid-2d .axis-cell-2d .unit.is-measure-origin {\n  outline: 1px dashed rgba(226, 216, 238, .8);\n  outline-offset: 1px;\n}\n.axis-grid-2d .axis-cell-2d .unit.is-measure-target:not(.chosen) {\n  border-color: rgb(var(--gold-rgb, 214 180 118) / .78);\n  box-shadow: 0 0 0 1px rgb(var(--gold-rgb, 214 180 118) / .45);\n}\n.axis-grid-2d .axis-cell-2d.is-measure-origin-cell:not(.is-origin) {\n  border-color: rgba(212, 194, 246, .58);\n}\n.axis-grid-2d .axis-cell-2d.is-measure-target-cell:not(.is-center) {\n  border-color: rgb(var(--gold-rgb, 214 180 118) / .62);\n}\n.axis-grid-2d .axis-cell-2d .unit .axis-2d-measure-badge {\n  position: absolute;\n  top: 0.5px;\n  left: 0.5px;\n  padding: 0 3px;\n  border: 1px solid currentColor;\n  border-radius: 3.5px;\n  background: rgba(12, 14, 22, .84);\n  font-size: 12px;\n  line-height: 1.18;\n  transform: scale(0.56);\n  transform-origin: top left;\n  pointer-events: none;\n  z-index: 4;\n}\n.axis-grid-2d .axis-cell-2d .unit .axis-2d-measure-badge::before {\n  content: attr(data-marker);\n}\n.axis-grid-2d .axis-cell-2d .unit .axis-2d-measure-badge.is-orig {\n  color: #e4dcee;\n  border-style: dashed;\n}\n.axis-grid-2d .axis-cell-2d .unit .axis-2d-measure-badge.is-targ {\n  color: var(--gold, #ebd089);\n}\n.axis-grid-2d .axis-cell-2d .axis-2d-units[data-subgrid=\"2\"] .axis-2d-measure-badge,\n.axis-grid-2d .axis-cell-2d .axis-2d-units.is-dense .axis-2d-measure-badge {\n  display: none;\n}\n.axis-grid-2d .axis-cell-2d .unit .unit-avatar {\n  position: relative;\n  display: flex;\n  align-items: center;\n  justify-content: center;\n  flex: 1 1 0%;\n  width: 100%;\n  min-width: 0;\n  min-height: 0;\n  margin: 0;\n  overflow: hidden;\n}\n.axis-grid-2d .axis-cell-2d .unit .unit-avatar-frame {\n  height: 100%;\n  width: auto;\n  aspect-ratio: 1 / 1;\n  min-width: 0;\n  min-height: 0;\n  max-width: 100%;\n  max-height: 32px;\n  border-width: 1.2px;\n}\n.axis-grid-2d .axis-cell-2d .axis-2d-units[data-subgrid=\"2\"] .unit .unit-avatar-frame,\n.axis-grid-2d .axis-cell-2d .axis-2d-units.is-dense .unit .unit-avatar-frame {\n  border-width: 1px;\n}\n.axis-grid-2d .axis-cell-2d .unit .axis-2d-monogram {\n  display: grid;\n  place-items: center;\n  margin: auto;\n  width: auto;\n  height: 92%;\n  aspect-ratio: 1 / 1;\n  min-width: 0;\n  min-height: 0;\n  max-width: 100%;\n  max-height: 30px;\n  border-radius: 999px;\n  border: 1.2px solid rgb(var(--neutral-rgb) / .48);\n  background: rgba(0, 0, 0, .32);\n  color: inherit;\n  font-size: 12px;\n  font-weight: 700;\n  line-height: 1;\n  overflow: hidden;\n  flex: 1 1 0%;\n}\n.axis-grid-2d .axis-cell-2d .unit .axis-2d-monogram::before {\n  content: attr(data-monogram);\n  display: inline-block;\n  font-size: 12px;\n  line-height: 1;\n  white-space: nowrap;\n  transform: scale(0.84);\n  transform-origin: center;\n}\n.axis-grid-2d .axis-cell-2d .unit .axis-2d-monogram[data-len=\"2\"]::before {\n  letter-spacing: -.05em;\n  transform: scale(0.62);\n}\n.axis-grid-2d .axis-cell-2d .axis-2d-units[data-subgrid=\"2\"] .unit .axis-2d-monogram {\n  border-width: 1px;\n}\n.axis-grid-2d .axis-cell-2d .axis-2d-units[data-subgrid=\"2\"] .unit .axis-2d-monogram::before {\n  transform: scale(0.56);\n}\n.axis-grid-2d .axis-cell-2d .axis-2d-units[data-subgrid=\"2\"] .unit .axis-2d-monogram[data-len=\"2\"]::before {\n  transform: scale(0.45);\n}\n.axis-grid-2d .axis-cell-2d .axis-2d-units.is-dense .unit .axis-2d-monogram {\n  border-width: .8px;\n}\n.axis-grid-2d .axis-cell-2d .axis-2d-units.is-dense .unit .axis-2d-monogram::before {\n  transform: scale(0.44);\n}\n.axis-grid-2d .axis-cell-2d .axis-2d-units.is-dense .unit .axis-2d-monogram[data-len=\"2\"]::before {\n  transform: scale(0.34);\n}\n.axis-grid-2d .axis-cell-2d .unit.blue .axis-2d-monogram {\n  border-color: #5f93c8;\n}\n.axis-grid-2d .axis-cell-2d .unit.red .axis-2d-monogram {\n  border-color: #c0727a;\n}\n.axis-grid-2d .axis-cell-2d .unit:has(.unit-avatar) .axis-2d-monogram {\n  display: none;\n}\n.axis-grid-2d .axis-cell-2d .unit .unit-2d-name {\n  position: absolute;\n  width: 1px;\n  height: 1px;\n  padding: 0;\n  margin: -1px;\n  overflow: hidden;\n  clip: rect(0, 0, 0, 0);\n  white-space: nowrap;\n  border: 0;\n}\n.axis-grid-2d .axis-cell-2d .unit small.facing {\n  position: absolute;\n  top: 0.5px;\n  right: 1px;\n  font-size: 12px;\n  line-height: 1;\n  opacity: .92;\n  transform: scale(0.66);\n  transform-origin: top right;\n  text-shadow: 0 1px 2px rgba(0, 0, 0, .88);\n  pointer-events: none;\n  z-index: 4;\n}\n.axis-grid-2d .axis-cell-2d .axis-2d-units[data-subgrid=\"2\"] .unit small.facing {\n  top: 0;\n  right: .5px;\n  transform: scale(0.48);\n}\n.axis-grid-2d .axis-cell-2d .axis-2d-units.is-dense .unit small.facing {\n  top: 0;\n  right: .5px;\n  transform: scale(0.38);\n}\n.axis-grid-2d .axis-cell-2d .unit .unit-mini-bars {\n  flex: none;\n  width: 100%;\n  margin-top: auto;\n  gap: 1.3px;\n}\n.axis-grid-2d .axis-cell-2d .unit .mini-bar {\n  height: 2.3px;\n}\n.axis-grid-2d .axis-cell-2d .unit .mini-bar-pair .mini-bar {\n  height: 1.9px;\n}\n.axis-grid-2d .axis-cell-2d .axis-2d-units[data-subgrid=\"2\"] .unit .unit-mini-bars {\n  gap: 1px;\n}\n.axis-grid-2d .axis-cell-2d .axis-2d-units[data-subgrid=\"2\"] .unit .mini-bar-pair {\n  gap: 1px;\n}\n.axis-grid-2d .axis-cell-2d .axis-2d-units[data-subgrid=\"2\"] .unit .mini-bar {\n  height: 1.6px;\n}\n.axis-grid-2d .axis-cell-2d .axis-2d-units[data-subgrid=\"2\"] .unit .mini-bar-pair .mini-bar {\n  height: 1.4px;\n}\n.axis-grid-2d .axis-cell-2d .axis-2d-units.is-dense .unit .unit-mini-bars {\n  gap: .8px;\n}\n.axis-grid-2d .axis-cell-2d .axis-2d-units.is-dense .unit .mini-bar-pair {\n  gap: .8px;\n}\n.axis-grid-2d .axis-cell-2d .axis-2d-units.is-dense .unit .mini-bar {\n  height: 1.3px;\n}\n.axis-grid-2d .axis-cell-2d .axis-2d-units.is-dense .unit .mini-bar-pair .mini-bar {\n  height: 1.1px;\n}\n\n/* 去除格内坐标文本，保留 .position 为全格透明点击热区与无障碍焦点层 */\n.axis-grid-2d .axis-cell-2d .position {\n  position: absolute;\n  inset: 0;\n  display: block;\n  width: 100%;\n  height: 100%;\n  min-height: 0;\n  margin: 0;\n  padding: 0;\n  border: 0;\n  border-top: 0;\n  border-radius: 5px;\n  background: transparent;\n  color: transparent;\n  font-size: 0;\n  line-height: 0;\n  opacity: 1;\n  z-index: 1;\n}\n.axis-grid-2d .axis-cell-2d .position:disabled {\n  pointer-events: none;\n}\n.axis-grid-2d .axis-cell-2d .position::before {\n  content: none !important;\n  display: none !important;\n}\n.axis-grid-2d .axis-cell-2d .position:not(:disabled):hover {\n  background: rgb(var(--gold-rgb, 214 180 118) / .1);\n}\n\n/* 棋盘下方参战单位完整名册条（显示完整不截断名称、MC 鲸鱼徽标、坐标与面向，可快捷点选目标） */\n.axis-2d-roster {\n  display: flex;\n  flex-wrap: wrap;\n  gap: 5px;\n  padding: 7px 11px 2px;\n}\n.axis-2d-roster-chip {\n  appearance: none;\n  display: inline-flex;\n  align-items: center;\n  flex-wrap: wrap;\n  gap: 4px;\n  min-width: 0;\n  max-width: 100%;\n  padding: 3px 8px;\n  border: 1px solid rgb(var(--neutral-rgb) / .28);\n  border-radius: 6px;\n  background: linear-gradient(160deg, var(--raised-a), var(--raised-b));\n  color: var(--text);\n  font: inherit;\n  font-size: 11px;\n  line-height: 1.38;\n  transition: border-color .14s ease, box-shadow .14s ease;\n}\n.axis-2d-roster-chip.blue,\n.axis-2d-chooser-list .axis-2d-chooser-unit.blue {\n  color: #cfe3f7;\n  border-color: #5f93c8;\n  background: linear-gradient(160deg, rgba(30, 55, 83, .82), rgba(21, 39, 64, .88));\n}\n.axis-2d-roster-chip.red,\n.axis-2d-chooser-list .axis-2d-chooser-unit.red {\n  color: #f6d3d6;\n  border-color: #c0727a;\n  background: linear-gradient(160deg, rgba(77, 37, 44, .82), rgba(53, 26, 32, .88));\n}\n.axis-2d-roster-chip.is-actor {\n  box-shadow: inset 0 2px 0 #b9a2e0;\n}\n/* 同格选择菜单独立于战场的 transform 和触摸平移层。 */\n.axis-2d-chooser {\n  position: fixed;\n  inset: 0 auto auto 0;\n  z-index: 70;\n  display: flex;\n  flex-direction: column;\n  width: 276px;\n  overflow: hidden;\n  background: var(--panel-bg), var(--ink-0);\n  border: 1px solid var(--header-line);\n  border-radius: 10px;\n  box-shadow: 0 8px 26px rgba(0, 0, 0, .55);\n  color: var(--text);\n  font: 400 13px/1.4 var(--font-body);\n}\n.axis-2d-chooser-head {\n  display: flex;\n  align-items: center;\n  gap: 8px;\n  background: var(--header-bg);\n  padding-left: 12px;\n  color: var(--gold);\n}\n.axis-2d-chooser-head span { color: var(--text-muted); font-variant-numeric: tabular-nums; }\n.axis-2d-chooser-close {\n  margin-left: auto;\n  width: 40px;\n  height: 38px;\n  background: transparent;\n  border: none;\n  font-size: 20px;\n}\n.axis-2d-chooser-list {\n  padding: 7px;\n  display: grid;\n  gap: 5px;\n  overflow-y: auto;\n  overscroll-behavior: contain;\n  scrollbar-width: thin;\n  scrollbar-color: var(--scrollbar) transparent;\n}\n.axis-2d-chooser-list button {\n  display: flex;\n  align-items: center;\n  gap: 8px;\n  min-height: 44px;\n  padding: 7px 10px;\n  text-align: left;\n  border: 1px solid var(--line-mid);\n  border-radius: 6px;\n  background: var(--surface);\n}\n.axis-2d-chooser-list button:hover,\n.axis-2d-chooser-list button[aria-pressed=\"true\"] { border-color: var(--gold); }\n.axis-2d-chooser-name { flex: 1; overflow-wrap: anywhere; }\n.axis-2d-chooser-unit small { font-size: 11px; opacity: .86; }\n.axis-2d-chooser-point { justify-content: center; color: var(--text-soft); }\n.axis-2d-roster-chip.chosen {\n  border-color: var(--gold);\n  box-shadow: 0 0 0 1.5px var(--gold);\n}\n.axis-2d-roster-chip.affected {\n  border-color: var(--gold);\n}\n.axis-2d-roster-chip.is-measure-origin {\n  outline: 1px dashed rgba(226, 216, 238, .8);\n  outline-offset: 1px;\n}\n.axis-2d-roster-chip.is-measure-target:not(.chosen) {\n  border-color: var(--gold);\n  box-shadow: 0 0 0 1px rgb(var(--gold-rgb, 214 180 118) / .58);\n}\n.axis-2d-roster-chip.is-skill-muted:not(.is-actor):not(.is-measure-origin):not(.is-measure-target) {\n  opacity: .84;\n}\n.axis-2d-roster-chip:disabled {\n  opacity: .76;\n  cursor: default;\n}\n.axis-2d-roster-chip:not(:disabled) {\n  cursor: pointer;\n}\n.axis-2d-roster-chip:not(:disabled):hover,\n.axis-2d-roster-chip.is-peer-hover {\n  border-color: var(--gold);\n  box-shadow: 0 0 0 1px var(--gold);\n  filter: brightness(1.12);\n}\n.axis-2d-roster-pos {\n  opacity: .84;\n  font-size: 10.2px;\n  font-variant-numeric: tabular-nums;\n}\n.axis-2d-roster-note {\n  padding: 0 4px;\n  border: 1px solid rgba(170, 140, 230, .35);\n  border-radius: 4px;\n  background: rgba(150, 118, 214, .12);\n  color: #e6dbfb;\n  font-size: 9.8px;\n}\n\n.legend-dot.terrain-dot {\n  background: rgba(218, 178, 108, .55);\n  border: 1px solid rgba(226, 189, 122, .8);\n}\n\n.coord-2d-inputs {\n  display: inline-flex;\n  align-items: center;\n  gap: 3px;\n  vertical-align: middle;\n}\n.coord-2d-inputs input[type=number] {\n  width: 56px;\n  min-width: 48px;\n  text-align: center;\n}\n.coord-2d-sep {\n  color: var(--text-muted);\n  font-size: 12px;\n  user-select: none;\n}\n\n.fix-range-2d {\n  display: flex;\n  align-items: center;\n  flex-wrap: wrap;\n  gap: 6px 10px;\n}\n.fix-range-axis {\n  display: inline-flex;\n  align-items: center;\n  gap: 4px;\n}\n.fix-range-2d input[type=number] {\n  width: 60px;\n}\n.fix-unit-2d .coord-2d-inputs input[type=number] {\n  width: 52px;\n}\n.fix-facing-select {\n  min-width: 74px;\n}\n\n/* 测距虚线中点的距离胶囊（真实欧氏距离 √S，保留 1 位小数；JS 按 1/zoom 反向缩放，屏幕字号恒定） */\n.axis-2d-vector.axis-2d-vector-labels {\n  z-index: 6;\n}\n.axis-2d-vector-labels .axis-2d-dist-label rect {\n  fill: rgba(14, 13, 22, .86);\n  stroke: rgba(246, 208, 122, .66);\n  stroke-width: 1;\n}\n.axis-2d-vector-labels .axis-2d-dist-label text {\n  fill: #f6d07a;\n  font-family: var(--font-body);\n  font-size: 10.5px;\n  font-weight: 700;\n  letter-spacing: .02em;\n  font-variant-numeric: tabular-nums;\n}\n.axis-2d-vector-labels .axis-2d-dist-label.is-move rect {\n  stroke: rgba(130, 198, 255, .72);\n}\n.axis-2d-vector-labels .axis-2d-dist-label.is-move text {\n  fill: #b5dcff;\n}\n.axis-2d-vector-labels .axis-2d-dist-label.is-cast rect {\n  stroke: rgba(242, 204, 120, .5);\n}\n\n/* 坐标格作为测距端点时的“起 / 标”角标（12px+scale 防移动端最小字号放大） */\n.axis-cell.is-measure-cell-origin::after,\n.axis-cell.is-measure-cell-target::after {\n  position: absolute;\n  top: 1px;\n  left: 1px;\n  z-index: 3;\n  padding: 0 3px;\n  border: 1px solid currentColor;\n  border-radius: 3.5px;\n  background: rgba(12, 14, 22, .84);\n  font-size: 12px;\n  line-height: 1.18;\n  transform: scale(0.6);\n  transform-origin: top left;\n  pointer-events: none;\n}\n.axis-cell.is-measure-cell-origin::after {\n  content: '起';\n  color: #e4dcee;\n  border-style: dashed;\n}\n.axis-cell.is-measure-cell-target::after {\n  content: '标';\n  color: #ebd089;\n}\n.axis-cell.is-measure-cell-origin {\n  position: relative;\n  box-shadow: inset 0 0 0 1px rgba(226, 216, 238, .55);\n}\n.axis-cell.is-measure-cell-target {\n  position: relative;\n  box-shadow: inset 0 0 0 1px rgba(235, 208, 137, .7);\n  background-color: rgba(235, 208, 137, .07);\n}\n.axis-readout.is-armed {\n  color: var(--gold-bright, #f1d998);\n}\n.axis-readout .axis-readout-unit.is-cell {\n  font-variant-numeric: tabular-nums;\n  color: #ebd089;\n}\n\n/* 二维战场左右分栏：左侧地图粘性常驻，右侧行动与技能选择随面板滚动；中间可拖拽调宽 */\n.picker.is-2d-split-pref {\n  width: min(1140px, calc(100vw - 24px));\n}\n.body.is-split {\n  display: flex;\n  align-items: flex-start;\n  gap: 0;\n}\n.body.is-split > .split-left {\n  position: sticky;\n  top: 0;\n  flex: 0 0 var(--split-left, 50%);\n  width: var(--split-left, 50%);\n  min-width: 0;\n  max-height: var(--split-pane-h, 70vh);\n  overflow-x: hidden;\n  overflow-y: auto;\n  overscroll-behavior: auto;\n  scrollbar-width: thin;\n  scrollbar-color: var(--scrollbar) transparent;\n  z-index: 2;\n}\n.body.is-split > .split-left > .axis-box {\n  margin-bottom: 0;\n}\n.body.is-split > .split-right {\n  flex: 1 1 0;\n  min-width: 0;\n}\n.body.is-split > .split-right > :first-child {\n  margin-top: 0;\n}\n.body.is-split > .split-grip {\n  position: sticky;\n  top: 0;\n  flex: 0 0 14px;\n  align-self: stretch;\n  max-height: var(--split-pane-h, 70vh);\n  cursor: col-resize;\n  touch-action: none;\n  z-index: 3;\n}\n.body.is-split > .split-grip::before {\n  content: '';\n  position: absolute;\n  top: 8px;\n  bottom: 8px;\n  left: 50%;\n  width: 2px;\n  transform: translateX(-50%);\n  border-radius: 2px;\n  background: rgb(var(--accent-rgb) / .16);\n  transition: background-color .15s ease, width .15s ease;\n}\n.body.is-split > .split-grip::after {\n  content: '⋮';\n  position: absolute;\n  top: 50%;\n  left: 50%;\n  transform: translate(-50%, -50%);\n  padding: 6px 0;\n  border-radius: 6px;\n  background: var(--ink-1, rgba(20, 18, 30, .92));\n  color: var(--text-muted);\n  font-size: 12px;\n  line-height: 1;\n}\n.body.is-split > .split-grip:hover::before,\n.body.is-split > .split-grip.is-dragging::before {\n  width: 3px;\n  background: rgb(var(--gold-rgb, 214 180 118) / .58);\n}\n.axis-caption .axis-split-toggle {\n  margin-left: auto;\n  flex: none;\n}\n\n/* 一维坐标轴：禁用点位按钮让出点击给位置格测距；单位卡非技能可选时淡化而非 disabled 锁死，支持自由测距与切人 */\n.axis .position:disabled {\n  pointer-events: none;\n}\n.axis .axis-cell {\n  cursor: pointer;\n}\n.axis .unit.is-skill-muted {\n  opacity: .56;\n}\n.axis .unit.is-measure-origin {\n  outline: 1px dashed rgba(226, 216, 238, .82);\n  outline-offset: 1px;\n}\n.axis .unit.is-measure-target:not(.chosen) {\n  border-color: rgb(var(--gold-rgb, 214 180 118) / .78);\n  box-shadow: 0 0 0 1px rgb(var(--gold-rgb, 214 180 118) / .42);\n}\n.axis .axis-cell.is-measure-origin-cell:not(.is-origin) {\n  border-color: rgba(212, 194, 246, .45);\n}\n.axis .axis-cell.is-measure-target-cell:not(.is-center) {\n  border-color: rgb(var(--gold-rgb, 214 180 118) / .52);\n}\n.axis .unit .axis-1d-measure-badge {\n  position: absolute;\n  top: 4px;\n  left: 3px;\n  padding: 0 2.5px;\n  border: 1px solid currentColor;\n  border-radius: 3px;\n  background: rgba(12, 14, 22, .86);\n  font-size: 9px;\n  line-height: 1.2;\n  pointer-events: none;\n  z-index: 2;\n}\n.axis .unit:not(:has(> .unit-avatar)):has(> .facing) .axis-1d-measure-badge {\n  top: auto;\n  bottom: 11px;\n  left: 3px;\n}\n.axis .unit .axis-1d-measure-badge::before {\n  content: attr(data-marker);\n}\n.axis .unit .axis-1d-measure-badge.is-orig {\n  color: #e4dcee;\n  border-style: dashed;\n}\n.axis .unit .axis-1d-measure-badge.is-targ {\n  color: var(--gold, #ebd089);\n}\n\n/* 左右分栏时（一维与二维通用）：参战单位状态紧贴在战场地图 / 位置轴正下方 */\n.body.is-split > .split-left > .unit-vitals-section {\n  margin: 10px 0 0;\n}\n.body.is-split > .split-left .vitals-groups {\n  grid-template-columns: repeat(auto-fit, minmax(340px, 1fr));\n}\n\n/* 位移落点「保持原地」快捷胶囊（独立类名，不与 .text-button 轴跳转选择器冲突） */\n.stay-origin-btn {\n  background: rgba(255, 255, 255, .03);\n  border: 1px solid var(--line-mid);\n  border-radius: 6px;\n  padding: 5px 9px;\n  color: var(--accent-label);\n  transition: border-color .15s ease, background-color .15s ease, color .15s ease;\n}\n.stay-origin-btn:not(:disabled):hover {\n  background: rgb(var(--accent-rgb) / .09);\n  border-color: var(--line-strong);\n  color: var(--accent-text);\n}\n.stay-origin-btn.is-active {\n  background: rgba(111, 178, 240, .2);\n  border-color: var(--active, #6fb2f0);\n  color: var(--active-text, #c6e3fc);\n}";
const host=resolveCombatHostWindow(window),doc=host.document,instanceKey='__DLC_ACTION_PICKER_V1__';
  disposePreviousCombatUi(host,doc,instanceKey,'dlc-action-picker');
  let disposed=false,open=false,loading=false,loadRevision=0,refreshTimer=null,sending=false,chatEpoch=0,pendingSubmission=null;
  let data={skills:[],equipment:[],resources:{},available:false},battle={units:[],bounds:null},battleSignature='';
  let actorKey='player',actorId='',actorName='',facingOverride=null,axisStart=null,manualEdits=false;
  let selection={action:null,attack:null},focusTarget={slot:'action',index:0},custom='',planOrder='action-first',categoryCollapsed={action:false,attack:false};
  let choiceFocus=null;
  let ascensionSelection={authority:{},law:{}};
  let freeSelection={};
  let customSequence=[],nextStepSeq=1,plansDockStage=0,vitalsDockStage=0,vitalsInlineOpen=false,globalCustomAll=false,panelResizer=null;
  let itemPairings={};
  const actorPlans=new Map();
  let cachedProfile=null,cachedSkills=[],skillById=new Map();
  const movementCache=new WeakMap();
  const itemTargetCache=new WeakMap();
  const effectTargetCache=new WeakMap(),itemMappingCache=new WeakMap();
  const stops=[];
  let mobileEntry=null;
  let panelSettings=null,formatFixer=null;
  let actorBindings={},cloneBindings=[],nextCloneSeq=1,cloneProfileCache=new Map(),clonePanelOpen=false,fixPanelOpen=false;
  const root=doc.createElement('div');root.id='dlc-action-picker';
  root.style.cssText='all:initial;position:fixed;right:16px;bottom:100px;z-index:2147482999;display:block;color-scheme:dark;';
  const shadow=root.attachShadow({mode:'open'}),style=doc.createElement('style');
  style.textContent=pickerCss+`
  .traj-toolbar{--traj-height:26px;container:trajbar / inline-size;display:flex;flex-wrap:wrap;align-items:center;gap:3px 7px;padding:5px 9px 3px;font-size:11.5px;line-height:1.4;color:var(--text)}
  .traj-toolbar [hidden],.traj-handle[hidden]{display:none!important}
  .traj-toolbar .traj-title{font-weight:600;color:var(--accent-text)}
  .traj-toolbar .traj-length{font-variant-numeric:tabular-nums;white-space:nowrap}
  .traj-foot{display:flex;align-items:center;justify-content:space-between;gap:6px;flex:1 1 100%;min-width:0}
  .traj-toolbar .traj-status{overflow-wrap:anywhere;color:var(--text-soft);min-width:0;font-size:11px}
  .traj-manual{flex:none;white-space:nowrap;border:none;background:transparent;color:var(--accent-text);font-size:inherit;padding:2px 5px;min-height:var(--traj-height);cursor:pointer;text-decoration:underline;text-underline-offset:3px}
  .traj-coord-editor{display:flex;flex:1 1 100%;min-width:0;gap:5px 10px;flex-wrap:wrap;align-items:center;padding:5px 0 2px;border-top:1px solid var(--line-mid)}
  .traj-coord-editor select,.traj-coord-fields{width:min(100%,228px);min-width:0;box-sizing:border-box}
  .traj-coord-editor select,.traj-coord-editor input[type=text]{font:inherit;font-size:12px;min-height:var(--traj-height);padding:3px 6px;box-sizing:border-box}
  .traj-coord-fields{display:flex;align-items:center;gap:8px}
  .traj-coord-editor label{display:flex;flex:1 1 0;align-items:center;gap:4px;min-width:0}
  .traj-coord-editor input[type=text]{width:100%;min-width:0;text-align:center}
  .traj-coord-editor input::placeholder{color:var(--text-muted);opacity:.76;font-weight:400}
  .traj-coord-editor .traj-input-status{flex:1 1 140px;overflow-wrap:anywhere;color:var(--text-soft);font-size:11px}
  @container trajbar (min-width:540px){
    .traj-foot{display:contents}
    .traj-toolbar .traj-status{flex:1 1 76px}
    .traj-toolbar .traj-actions{order:1}
    .traj-manual{order:2}
    .traj-coord-editor{order:3}
  }
  .traj-coord-editor .traj-input-status.is-error{color:#ffaaa4}
  .traj-coord-editor input[aria-invalid=true]{border-color:#ffaaa4}
  .traj-toolbar .traj-status.is-over{color:#ffaaa4;font-weight:600}
  .traj-toolbar .traj-actions{display:flex;flex-wrap:wrap;gap:5px;margin-left:auto;align-items:center}
  .traj-toolbar .traj-btn{min-height:var(--traj-height);padding:3px 8px;white-space:nowrap;font-size:inherit}
  .traj-toolbar .traj-switch,.traj-toolbar .traj-segments{max-width:100%;min-width:0;width:auto;padding:3px 6px;min-height:var(--traj-height);font-size:inherit}
  .traj-toolbar .traj-segments{max-width:9em}
  .traj-toolbar .traj-add-short{min-width:52px}
  .traj-toolbar .traj-switch{max-width:min(100%,16em)}
  .traj-route-note{display:flex;align-items:center;flex-wrap:wrap;gap:5px;font-size:12px;color:var(--text-soft);margin-top:5px}
  .traj-handles{position:absolute;inset:0;pointer-events:none;z-index:24;overflow:visible}
  .traj-handles .traj-handle{position:absolute;display:grid;place-items:center;width:36px;height:36px;margin:0;padding:0;border:0!important;border-radius:50%;color:#b6f5eb;background:transparent!important;box-shadow:none!important;appearance:none;pointer-events:auto;cursor:grab;transform:translate(-50%,-50%) scale(var(--route-inverse,1));transform-origin:center;touch-action:none;-webkit-touch-callout:none;user-select:none;-webkit-user-select:none;-webkit-tap-highlight-color:transparent}
  .traj-handle>span{pointer-events:none;display:grid;place-items:center;width:24px;height:24px;box-sizing:border-box;background:#163a3b;border:1.5px solid #81e2d4;border-radius:50%;box-shadow:0 1px 5px #081213b3,0 0 0 3px #72d4c631;font:600 19px/1 var(--font-body)}
  .traj-handle.is-point>span{font-size:13px;color:#0a3130;background:#97ecdd;border-color:#163a3b}
  .traj-handle:focus-visible>span,.traj-handle:hover>span{outline:2px solid var(--focus);outline-offset:1px}
  .axis-2d-stage.is-traj-drag{cursor:grabbing}
  .traj-drag-readout{position:absolute;top:0;left:0;z-index:29;pointer-events:none;white-space:nowrap;font:600 12px/1.4 var(--font-body);font-variant-numeric:tabular-nums;max-width:calc(100% - 8px);overflow:hidden;text-overflow:ellipsis;color:#caf9f1;background:#103334;border:1px solid #80d3c7;box-shadow:0 2px 7px #0006;padding:3px 8px;border-radius:7px}
  .traj-drag-readout.is-over{background:#562729;border-color:#ff9b97;color:#ffe2df}
  .axis-2d-stage:is(.is-traj-drag,.is-traj-pick) .traj-handles{opacity:0}
  .axis-2d-stage:is(.is-traj-drag,.is-traj-pick) .traj-handle,.axis-2d-stage.is-traj-pick .axis-cell-2d>*{pointer-events:none!important}
  .axis-2d-stage.is-traj-pick .axis-cell-2d{cursor:crosshair}
  .axis-grid-2d .axis-cell-2d.is-traj-aim:after{content:"";position:absolute;inset:-2px;z-index:23;border:2px solid #91f1dd;border-radius:6px;box-shadow:inset 0 0 9px #70d6c6aa;pointer-events:none}
  .axis-grid-2d .axis-cell-2d.is-traj-aim.is-traj-over:after{border-color:#ff958e;box-shadow:inset 0 0 9px #ff6d63aa}
  .kind-other{color:#e9d6a3;border-color:rgba(223,192,128,.45);background:rgba(223,192,128,.13)}
  .seq-add-custom-btn{font-size:11px;padding:2px 9px}
  .seq-ins-custom-btn{padding:1px 7px;border:1px solid rgba(134,196,255,.5);border-radius:4px;background:rgba(111,178,240,.16);color:var(--active-text);font-size:11px;line-height:1.4}
  .seq-ins-custom-btn:hover{background:rgba(111,178,240,.28);border-color:rgba(166,216,255,.78);color:#fff}
  .plan-insert-slot{display:flex;align-items:center;flex-wrap:wrap;gap:5px}
  .plan-insert-custom{font-size:11px;padding:2px 7px}
  .other-heading{justify-content:space-between;flex-wrap:wrap}
  .other-head-main{display:inline-flex;align-items:center;flex-wrap:wrap;gap:8px;min-width:0}
  .other-head-summary{font-family:var(--font-body);font-size:12px;font-weight:400;letter-spacing:0;color:var(--text-soft)}
  .other-add-step-btn{margin-left:auto;font-family:var(--font-body);font-size:11.5px;font-weight:500;letter-spacing:0;padding:3px 9px}
  .other-add-step-btn.is-inserting{border-color:rgba(134,196,255,.55);background:rgba(111,178,240,.15);color:var(--active-text)}
  .custom-steps-wrap{border-bottom:1px solid var(--line)}
  .custom-step-box .custom-step-input{display:block;width:100%;min-height:66px;resize:vertical;line-height:1.58;font-size:13px}
  .other-dual-hint{margin:0 0 7px;line-height:1.5}
  .clone-drawer{margin:5px 0 8px;padding:7px 10px;border:1px solid var(--line-mid);border-radius:7px;background:linear-gradient(165deg,var(--well-a),var(--well-b));font-size:11.5px;line-height:1.45}
  .clone-drawer-head{display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:4px 8px;margin-bottom:4px}
  .clone-drawer-title{font-family:var(--font-display);font-size:12.5px;color:var(--heading);letter-spacing:.04em}
  .clone-drawer-help{margin:0 0 6px;font-size:11px;line-height:1.45;color:var(--text-muted)}
  .clone-bind-row{display:flex;flex-direction:column;gap:5px;margin:4px 0;padding:5px 7px;border:1px solid var(--card-line);border-radius:6px;background:rgba(255,255,255,.02)}
  .clone-bind-top{display:flex;align-items:center;flex-wrap:wrap;gap:5px}
  .clone-bind-btns{display:inline-flex;align-items:center;gap:5px;margin-left:auto}
  .clone-bind-selects{display:flex;align-items:center;flex-wrap:wrap;gap:5px}
  .clone-bind-name{font-size:11.5px;font-weight:600;color:var(--accent-text);overflow-wrap:anywhere}
  .clone-state-pill{display:inline-flex;align-items:center;padding:0 5px;border-radius:999px;font-size:10.5px;line-height:1.5;border:1px solid rgba(133,215,169,.45);background:rgba(119,217,158,.12);color:var(--ready-text);white-space:nowrap}
  .clone-state-pill.is-off{border-color:rgba(227,183,123,.4);background:rgba(214,166,109,.1);color:#ecc58a}
  .clone-drawer select,.clone-drawer input[type=text],.clone-drawer input[type=number]{font-size:11.5px;line-height:1.3;height:24px;min-height:24px;padding:2px 6px;border-radius:5px}
  .clone-bind-selects select{flex:1 1 150px;min-width:110px}
  .clone-action-row select{flex:1 1 118px;min-width:96px}
  .clone-action-row{display:flex;align-items:center;flex-wrap:wrap;gap:5px;margin:4px 0}
  .clone-action-row input[type=text].clone-new-name{flex:1 1 116px;min-width:96px}
  .clone-drawer .coord-2d-inputs{gap:2px}
  .clone-drawer .coord-2d-inputs input[type=number]{width:36px;min-width:32px;padding:2px 3px;text-align:center}
  .clone-drawer .coord-2d-sep{font-size:11px}
  .clone-action-row>input[type=number]{width:46px;text-align:center}
  .clone-drawer .text-button{font-size:11px;line-height:1.3;height:24px;min-height:24px;padding:2px 8px;border-radius:5px;white-space:nowrap}
  .clone-drawer .clone-drawer-close{height:22px;min-height:22px;padding:1px 7px;font-size:10.5px}
  .clone-drawer .fix-remove{width:24px;height:24px;min-height:24px;border-radius:5px}
  .clone-drawer .fix-remove svg{width:12.5px;height:12.5px}
  .clone-sub-label{margin:6px 0 3px;font-size:11px;color:var(--accent-label);font-weight:600}
  .axis-2d-headbar .traj-hint{flex:1 1 145px;color:var(--text-soft);font-size:12px;line-height:1.45}
  @media(any-pointer:coarse),(max-width:600px){
    .picker:has(.axis-grid-2d)>.bar{padding:7px 8px;gap:3px}
    .picker:has(.axis-grid-2d)>.bar .handle{font-size:15px;letter-spacing:0;white-space:nowrap}
    .axis-2d-headbar .traj-hint{min-height:2.9em;display:flex;align-items:center}
    .traj-handles .traj-handle{width:44px;height:44px}
    .traj-handle>span{width:27px;height:27px}
    .traj-toolbar{--traj-height:30px;row-gap:6px}
    .traj-toolbar .traj-actions{gap:6px}
    .traj-toolbar .traj-btn,.traj-manual{position:relative;min-width:42px}
    .traj-toolbar .traj-btn::after,.traj-manual::after{content:"";position:absolute;inset:-4px -2px}
    .traj-coord-editor{row-gap:7px}
    .traj-coord-editor .traj-coord-apply{min-width:46px}
  }
  @media(max-width:360px){
    .picker:has(.axis-grid-2d)>.bar{padding-inline:5px;gap:2px}
    .picker:has(.axis-grid-2d)>.bar .handle{font-size:13px}
    .picker:has(.axis-grid-2d)>.bar .icon{min-width:30px;width:30px}
    .traj-toolbar{column-gap:4px;padding:4px 6px 1px}
    .traj-toolbar .traj-btn{padding:4px 7px}
    .traj-toolbar .traj-actions{gap:4px}
  }`;
  const make=(tag,cls,text)=>{const n=doc.createElement(tag);if(cls)n.className=cls;if(text!==undefined)n.textContent=text;return n;};
  const button=(text,cls,fn)=>{const b=make('button',cls,text);b.type='button';if(fn)b.addEventListener('click',fn);return b;};
  const panel=make('section','picker');panel.hidden=true;panel.setAttribute('aria-label','战斗行动选择器');
  const bar=make('div','bar'),handle=make('div','handle','战斗行动');
  const refreshButton=button('','icon',()=>refresh(true));refreshButton.innerHTML=HeaderIcons.refresh;refreshButton.title='刷新技能与站位';refreshButton.setAttribute('aria-label',refreshButton.title);
  const closeButton=button('','icon',()=>setOpen(false));closeButton.innerHTML=HeaderIcons.close;closeButton.title='收起行动选项';closeButton.setAttribute('aria-label',closeButton.title);
  bar.append(handle,refreshButton,closeButton);
  const body=make('div','body'),footer=make('div','footer'),feedback=make('div','feedback','选好后可填入草稿，或直接发送。');
  feedback.setAttribute('role','status');feedback.setAttribute('aria-live','polite');
  const fill=button('填入','fill-composer',fillComposer),confirm=button('发送','confirm',submit);footer.append(feedback,fill,confirm);panel.append(bar,body,footer);
  const launch=button('','launch',()=>{if(Date.now()>ignoreClickUntil)setOpen(!open);});
  launch.innerHTML='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><g transform="translate(12 12) rotate(-45)"><path d="M0-11 2.1-8.5V4.5h-4.2v-13Z"/><path d="M-4 5h8M0 5v5M-1.5 10.5h3"/></g><g transform="translate(12 12) rotate(45)"><path d="M0-11 2.1-8.5V4.5h-4.2v-13Z"/><path d="M-4 5h8M0 5v5M-1.5 10.5h3"/></g></svg><span>行动选项</span>';
  launch.setAttribute('aria-expanded','false');const vitalsDock=make('aside','section vitals-section vitals-dock');vitalsDock.hidden=true;vitalsDock.setAttribute('aria-label','参战单位状态');const plansDock=make('aside','section plans-section plans-dock');plansDock.hidden=true;plansDock.setAttribute('aria-label','本次行动安排');shadow.append(style,panel,vitalsDock,plansDock,launch);doc.body.append(root);
  const handoffStoreKey='dlc-combatpro-picker-handoff';
  let handoffChecked=false;
  function saveHotUpdateHandoff(){try{savePlan();const payload={at:Date.now(),chat:chatKey(),open,actorKey,plans:[...actorPlans.entries()]};host.sessionStorage.setItem(handoffStoreKey,JSON.stringify(payload));}catch{}}
  function restoreHotUpdateHandoff(){if(handoffChecked)return;handoffChecked=true;try{const raw=host.sessionStorage.getItem(handoffStoreKey);if(!raw)return;host.sessionStorage.removeItem(handoffStoreKey);const saved=JSON.parse(raw);if(!saved||Date.now()-Number(saved.at||0)>25000||saved.chat!==chatKey())return;if(Array.isArray(saved.plans)){actorPlans.clear();for(const [k,p] of saved.plans)if(k&&p&&typeof p==='object')actorPlans.set(k,p);}if(saved.actorKey)actorKey=saved.actorKey;const plan=actorPlans.get(actorKey);if(plan)loadPlan(plan);if(saved.open&&!open)setOpen(true,false);}catch{}}
  // Settings (gear) in the header: the regex panels and battle directory follow the theme chosen here.
  panelSettings=createPanelSettings({host,doc,win:window,shadow,bar,before:refreshButton,target:root,onBadge:flag=>{if(flag)launch.dataset.hasBadge='true';else delete launch.dataset.hasBadge;mobileEntry?.setBadge(flag);},onFeedback:msg=>setFeedback(msg),onBeforeSelfWrite:saveHotUpdateHandoff});stops.push(()=>panelSettings.dispose());
  // 格式修正（format-fixer.js）：扳手按钮在齿轮左侧，写入后刷新技能与站位；设置面板与修正面板不同时打开。
  formatFixer=createFormatFixer({host,doc,shadow,bar,before:panelSettings.button,getMessageId:()=>data.messageId??null,onWritten:()=>refresh(true),onOpen:()=>panelSettings.close()});
  panelSettings.button.addEventListener('click',()=>formatFixer.close());stops.push(()=>formatFixer.dispose());
  const num=value=>value!==null&&value!==undefined&&String(value).trim()!==''&&Number.isFinite(Number(value))?Number(value):null;
  const cleanName=value=>String(value||'').replace(/^【(?:蓝方|红方)】/,'').replace(/[（(](?:MC\s*=\s*[\d.]+|\d+\s*\/\s*\d+)[)）]/gi,'').replace(/[\s\[\]]/g,'');
  const inBounds=p=>checkPointInBounds(p);
  const actor=()=>battle.units.find(unit=>unit.id===actorId)||null;
  function cloneTemplateOptions(){
    const actors=Array.isArray(data.actors)?data.actors:[];
    const storedPlayer=actors.find(a=>a?.isPlayer||a?.key==='player');
    const pName=String(storedPlayer?.name||data.actorName||'<user>').trim()||'<user>';
    const opts=[{key:'player',name:pName,label:'复用：你 · '+pName,actor:storedPlayer||data}];
    for(const rel of actors){
      if(!rel||rel===storedPlayer||rel.isPlayer||rel.key==='player'||rel.hidden)continue;
      opts.push({key:rel.key,name:rel.name,label:'复用：'+rel.name+(rel.inScene===false?'（场外模板）':''),actor:rel});
    }
    opts.push({key:'basic',name:'基础动作与普攻',label:'仅基础动作与普攻（普通召唤物/部队）',actor:null});
    return opts;
  }
  function resolveCloneUnit(entry,units,claimedIds){
    if(!entry||!Array.isArray(units)||!units.length)return null;
    const entryCanon=ActionData.canonicalName(entry.name||'');
    if(entry.unitId){
      const byId=units.find(u=>u&&u.id===entry.unitId&&!claimedIds.has(u.id));
      if(byId){
        const uCanon=ActionData.canonicalName(byId.fullName||byId.name);
        if(!entryCanon||uCanon===entryCanon||String(entry.unitId).startsWith('manual:'))return byId;
      }
    }
    if(!entryCanon)return null;
    const exact=units.filter(u=>u&&!claimedIds.has(u.id)&&ActionData.canonicalName(u.fullName||u.name)===entryCanon);
    if(exact.length>=1)return exact[0];
    const baseKey=entryCanon.replace(/[（(][^（）()]*[)）]$/,'').trim();
    if(!baseKey)return null;
    const loose=units.filter(u=>u&&!claimedIds.has(u.id)&&ActionData.canonicalName(u.fullName||u.name).replace(/[（(][^（）()]*[)）]$/,'').trim()===baseKey);
    return loose.length===1?loose[0]:null;
  }
  function buildCloneActorProfile(entry,unit){
    const tplList=cloneTemplateOptions();
    const tpl=tplList.find(t=>t.key===entry.sourceKey)||tplList[0];
    const src=tpl.actor;
    const panelVitals=unit?.vitals||battle.vitals?.[unit?.name]||null;
    const sig=JSON.stringify({
      id:entry.id,
      uId:unit?.id||'',
      uName:unit?.name||entry.name||'',
      srcKey:tpl.key,
      pRes:panelVitals?.resources||null,
      pAttr:panelVitals?.attributes||null,
    });
    const cached=cloneProfileCache.get(entry.id);
    if(cached&&cached.dataRef===data&&cached.srcRef===src&&cached.sig===sig){
      return cached.actor;
    }
    const resources={};
    for(const k of ['HP','MP','SP']){
      const pr=panelVitals?.resources?.[k];
      if(pr&&(num(pr.current)!=null||num(pr.max)!=null)){
        resources[k]={current:num(pr.current),max:num(pr.max)};
      }
    }
    const attributes={};
    for(const attrKey of ['力量','敏捷','体质','智力','精神']){
      const pv=num(panelVitals?.attributes?.[attrKey]);
      const sv=src?num(src.attributes?.[attrKey]):null;
      attributes[attrKey]=pv??sv??null;
    }
    const cloneActor={
      key:entry.id,
      name:unit?.name||entry.name||'复制体',
      isPlayer:false,
      isClone:true,
      sourceKey:tpl.key,
      sourceName:tpl.name,
      unitId:unit?.id??null,
      bound:true,
      skills:src?(src.skills||[]):[],
      equipment:src?(src.equipment||[]):[],
      inventory:src?(src.inventory||[]):[],
      resources,
      attributes,
      available:src?src.available!==false:true,
      hidden:false,
      inScene:true,
      level:src?.level??null,
      tier:src?.tier||'',
      ascension:src?.ascension||{tier:null,authority:[],law:[],entries:[]},
    };
    cloneProfileCache.set(entry.id,{dataRef:data,srcRef:src,sig,actor:cloneActor});
    return cloneActor;
  }
  function roster(){
    const base=ActionData.eligibleActors(data,battle.units,actorBindings);
    if(!cloneBindings.length)return base;
    const units=Array.isArray(battle.units)?battle.units:[];
    const claimed=new Set(base.map(p=>p.unitId).filter(Boolean));
    const result=[...base];
    for(const entry of cloneBindings){
      if(!entry||!entry.id)continue;
      const unit=resolveCloneUnit(entry,units,claimed);
      if(!unit)continue;
      claimed.add(unit.id);
      result.push(buildCloneActorProfile(entry,unit));
    }
    return result;
  }
  // Resolve MC annotations only for display; plan keys and outgoing names stay untouched.
  function actorDisplayName(key,name){const unitId=roster().find(person=>person.key===key)?.unitId||actorPlans.get(key)?.unitId,unit=battle.units.find(entry=>entry.id===unitId);return MCNameBadge.has(unit?.fullName)?unit.fullName:name;}
  function setFeedback(text){MCNameBadge.setText(feedback,text);}
  const profile=()=>{
    if(String(actorKey||'').startsWith('clone:')){
      const activeClone=roster().find(person=>person.key===actorKey);
      if(activeClone)return activeClone;
      const savedEntry=cloneBindings.find(entry=>entry.id===actorKey);
      if(savedEntry)return buildCloneActorProfile(savedEntry,null);
    }
    return data.actors?.find(person=>person.key===actorKey)||data;
  };
  function newPlan(){return {selection:{action:null,attack:null},customSequence:[],nextStepSeq:1,ascensionSelection:{authority:{},law:{}},freeSelection:{},itemPairings:{},focusTarget:{slot:'action',index:0},choiceFocus:null,custom:'',planOrder:globalCustomAll?'custom':'action-first',facingOverride:null,axisStart:null,categoryCollapsed:{action:false,attack:false}};}
  function currentPlan(){return {name:actorName,unitId:actorId,selection,customSequence,nextStepSeq,ascensionSelection,freeSelection,itemPairings,focusTarget,choiceFocus,custom,planOrder,facingOverride,axisStart,categoryCollapsed};}
  function loadPlan(plan){selection=plan.selection||(plan.selection={action:null,attack:null});customSequence=Array.isArray(plan.customSequence)?plan.customSequence:(plan.customSequence=[]);nextStepSeq=Number.isInteger(plan.nextStepSeq)&&plan.nextStepSeq>0?plan.nextStepSeq:(plan.nextStepSeq=customSequence.length+1);ascensionSelection=plan.ascensionSelection||(plan.ascensionSelection={authority:{},law:{}});itemPairings=plan.itemPairings||(plan.itemPairings={});freeSelection=plan.freeSelection||(plan.freeSelection={});focusTarget=plan.focusTarget;choiceFocus=plan.choiceFocus||null;custom=plan.custom;planOrder=plan.planOrder;facingOverride=plan.facingOverride;axisStart=plan.axisStart;categoryCollapsed=plan.categoryCollapsed||(plan.categoryCollapsed={action:false,attack:false});}
  // Visual focus follows the user's last edited step, independently of the
  // coordinate axis automatically advancing from a target to its landing.
  function setTargetFocus(next,visual){focusTarget=next;choiceFocus=visual||{slot:next.slot,kind:next.moveKey?'movement':'target',key:String(next.moveKey??next.index)};}
  function choiceStep(node,slot,kind,key){node.dataset.choiceSlot=slot;node.dataset.choiceKind=kind;node.dataset.choiceKey=String(key);return node;}
  let choiceGesture=null;
  function choiceIntent(event){
    const path=event.composedPath(),node=path.find(item=>item?.matches?.('[data-choice-kind]')&&body.contains(item));
    if(node){
      const inner=path.slice(0,path.indexOf(node)),control=inner.find(item=>item?.matches?.('button,input,select,textarea,label,a,summary,details,[role="button"],[contenteditable]'));
      const activate=(!control||control.matches('.target-tab'))&&!(node.dataset.choiceKind==='target'&&inner.some(item=>item?.matches?.('.movement-panel')));
      return {focus:{slot:node.dataset.choiceSlot,kind:node.dataset.choiceKind,key:node.dataset.choiceKey},activate};
    }
    // Axis units, points and paging still operate on the current selection.
    const cell=path.find(item=>item?.matches?.('.axis-cell')&&body.contains(item));
    if(cell){
      if(path.some(item=>item?.classList?.contains('is-traj-pick')))return {axis:true};
      const control=path.find(item=>item?.matches?.('.unit,.position'));
      return {axis:true,axisAction:control&&!control.disabled&&control.dataset.skillAllowed!=='false'?{point:parseAxisDatasetPos(cell.dataset.position),unitId:control.dataset.unitId||null,inGrid2D:cell.classList.contains('axis-cell-2d')}:null};
    }
    if(path.some(item=>item?.matches?.('.axis-box')&&body.contains(item)))return {axis:true};
    return {focus:null};
  }
  function applyChoiceIntent(intent){
    if(disposed||!open||intent.axis)return;
    choiceFocus=intent.focus;updateChoiceIndicators();
  }
  function choicePointerDown(event){
    if(disposed||!open||event.button!==0||event.isPrimary===false)return;
    // Save identity before an input's blur/change handler can rebuild the body.
    // Touching a scrollable area is not yet a request to change its colour.
    choiceGesture={id:event.pointerId,x:event.clientX,y:event.clientY,node:event.composedPath()[0],intent:choiceIntent(event),active:true,moved:false,endedAt:0};
  }
  function choicePointerMove(event){if(choiceGesture?.active&&choiceGesture.id===event.pointerId&&Math.hypot(event.clientX-choiceGesture.x,event.clientY-choiceGesture.y)>8)choiceGesture.moved=true;}
  function choicePointerEnd(event){
    if(!choiceGesture?.active||choiceGesture.id!==event.pointerId)return;
    choicePointerMove(event);choiceGesture.active=false;choiceGesture.endedAt=Date.now();
    if(event.type==='pointercancel')choiceGesture.moved=true;
    if(!choiceGesture.moved){
      const {intent,node}=choiceGesture;
      applyChoiceIntent(intent);
      // A number input may rebuild the target card during blur, before its
      // intended click arrives. Restore only that card's original edit action.
      if(!node?.isConnected&&intent.activate&&selection[intent.focus?.slot]){
        const {slot,kind,key}=intent.focus;
        if(kind==='target')editTarget(slot,Number(key));
        else if(kind==='movement')editMovement(slot,key);
      }else if(!node?.isConnected&&intent.axisAction){
        const {point,unitId,inGrid2D}=intent.axisAction,now=active();
        if(!unitId||(now?.entry&&inGrid2D))axisPointClick(point);
        else if(now){const sp=specFor(now.slot,now.index),st=stateTarget(now.slot,now.index),u=battle.units.find(x=>x.id===unitId),unitTargetOk=sp&&!['self','manual'].includes(sp.kind)&&(sp.kind==='single'?(st?.mode==='unit'&&st.unitId===unitId)||(u&&canPoint(now.slot,now.index,positionsForTarget(now.slot,now.index).get(unitId))&&eligibleUnit(u,sp)):canPoint(now.slot,now.index,point));if(now.entry&&!unitTargetOk)axisPointClick(point);else if(sp.kind==='single')chooseUnit(now.slot,now.index,unitId,true);else choosePoint(now.slot,now.index,point,true);}
      }
    }
  }
  function choiceClick(event){
    if(event.button!==0)return;
    const gesture=event.detail>0&&choiceGesture&&Date.now()-choiceGesture.endedAt<1000?choiceGesture:null;
    if(gesture?.moved)return;
    applyChoiceIntent(gesture?.intent||choiceIntent(event));
  }
  function choiceFocusIn(event){if(!choiceGesture?.active&&!choiceGesture?.moved)applyChoiceIntent(choiceIntent(event));}
  function choiceKeyboard(event){
    choiceGesture=null;
    if(event.key==='Escape'&&cancelRouteGesture?.()){event.preventDefault();event.stopPropagation();}
  }
  for(const [name,handler] of [['pointerdown',choicePointerDown],['pointermove',choicePointerMove],['pointerup',choicePointerEnd],['pointercancel',choicePointerEnd],['click',choiceClick],['focusin',choiceFocusIn],['keydown',choiceKeyboard]]){
    doc.addEventListener(name,handler,true);stops.push(()=>doc.removeEventListener(name,handler,true));
  }
  // Focus changes wholly within one shadow root need not reach document.
  shadow.addEventListener('focusin',choiceFocusIn,true);stops.push(()=>shadow.removeEventListener('focusin',choiceFocusIn,true));
  function savePlan(){actorPlans.set(actorKey,currentPlan());}
  function hasPlan(plan){return !!(plan&&((plan.planOrder==='custom'?(plan.customSequence?.length>0):Object.values(plan.selection||{}).some(Boolean))||plan.custom.trim()||Object.values(plan.ascensionSelection||{}).some(items=>Object.keys(items).length)||Object.keys(plan.freeSelection||{}).length));}
  function syncActor(){const choices=roster(),current=choices.find(person=>person.key===actorKey)||choices[0];if(current?.key!==actorKey){savePlan();actorKey=current?.key||'player';loadPlan(actorPlans.get(actorKey)||newPlan());}actorId=current?.unitId||'';actorName=current?.name||data.actorName||'<user>';}
  function switchActor(key){const person=roster().find(entry=>entry.key===key);if(!person)return;clonePanelOpen=false;cancelRouteGesture?.();savePlan();actorKey=person.key;actorId=person.unitId||'';actorName=person.name;loadPlan(actorPlans.get(actorKey)||newPlan());setFeedback((person.isPlayer?'已切换到你的行动。':'已切换为指挥'+actorDisplayName(person.key,person.name)+'。')+'其他角色的安排已保留。');render();}
  function withPlan(key,plan,person,fn){const previous={key:actorKey,id:actorId,name:actorName,plan:currentPlan(),cachedProfile,cachedSkills,skillById};actorKey=key;actorId=person?.unitId||'';actorName=person?.name||plan.name||key;loadPlan(plan);try{return fn();}finally{actorKey=previous.key;actorId=previous.id;actorName=previous.name;loadPlan(previous.plan);cachedProfile=previous.cachedProfile;cachedSkills=previous.cachedSkills;skillById=previous.skillById;}}
  const facing=()=>effectiveFacing();
  const effectText=value=>typeof value==='string'?value:Array.isArray(value)?value.map(effectText).join('\n'):value&&typeof value==='object'?Object.entries(value).filter(([key])=>!key.startsWith('_')).map(([key,text])=>key+': '+effectText(text)).join('\n'):'';
  const qualityNames=new Set(['唯一','神话','传说','史诗','稀有','优良','普通']);
  const qualityName=skill=>String(skill.quality||'').trim().replace(/^[\[【（(]\s*|\s*[\]】）)]$/g,'');
  function applyQuality(node,skill){const name=qualityName(skill);if(qualityNames.has(name))node.dataset.quality=name;return node;}
  const builtin=(id,name,tags,description,cost='动作: 1[动作]')=>ActionRules.parseSkill({id:'builtin:'+id,name,type:'主动',cost,tags,effects:{说明:description},description,builtin:id});
  const builtins=[builtin('move','移动',['点位','有效距离:近程(1)'],'消耗1动作，向正向或负向移动1个位置。经过敌方位置时由AI进行阻挡检定。'),builtin('sprint','疾跑',['点位','有效距离:近程(2)'],'消耗1动作+1攻击，向正向或负向移动2个位置；本回合被作为攻击目标时距离修正+50%。经过敌方位置时由AI进行阻挡检定。','动作+攻击: 1[动作]+1[攻击]'),builtin('charge','蓄力',['自身'],'消耗1动作，本回合近战攻击、可蓄力法术/弓箭增伤(10+层级×5)%。'),builtin('aim','定位',['自身'],'消耗1动作，本回合法术或射击获得独立命中修正+层级，可与常规命中加值叠加。'),builtin('scout','探察',['自身'],'消耗1动作，获得3层[弱点识别]，每层使意图DC-2；每回合结束时层数-1。'),builtin('escape','逃跑',['自身'],'消耗1动作，与敌方进行敏捷对抗；成功与否由AI判定。')];
  function weapons(){return ActionItems.weapons(profile());}
  function normalAttack(weapon=null,mode=null){
    // 普通攻击默认不限阵营（单体），敌方、友方与自身均可点选；武器显式写“单体(友方)”时才限定友方。
    let tags=weapon?(mode?[...mode.tags]:ActionItems.normalAttackTags(weapon)):['单体','有效距离:贴身(0)'];
    if(!ActionRules.parseSkill({tags,cost:''}).targets.some(target=>target.kind!=='manual'))tags.unshift('单体');
    // Weapons with several normal-attack modes (see ActionItems.normalAttackModes) get one card per mode.
    const suffix=mode?.label?'（'+mode.label+'）':'',weaponName=(weapon?.name||'徒手')+suffix;
    return ActionRules.parseSkill({id:'builtin:attack:'+(weapon?.id||'unarmed')+(mode?':mode'+mode.index:''),name:'普通攻击',displayName:'普通攻击 · '+weaponName,quality:weapon?.quality||'',type:'主动',cost:'攻击: 1[攻击]',tags,effects:{攻击:weapon?'使用'+weaponName+'进行普通攻击':'徒手普通攻击'},description:'按这件武器的有效距离和范围进行预览。',builtin:'attack',weaponName});
  }
  function weaponAttacks(weapon){const modes=ActionItems.normalAttackModes(weapon);return modes.length>1?modes.map(mode=>normalAttack(weapon,mode)):[normalAttack(weapon)];}
  function allSkills(){const current=profile();if(cachedProfile!==current){cachedProfile=current;const equipped=weapons();cachedSkills=[...builtins,...(equipped.length?equipped.flatMap(weaponAttacks):[normalAttack()]),...(current.skills||[]).map(withoutFreeEffects).filter(Boolean).map(skill=>ActionRules.parseSkill(skill)),...(current.skills||[]).flatMap(skill=>skillFreeEffects(skill).map(entry=>ActionRules.parseSkill(entry))),...ActionItems.activeSkills(current).map(skill=>ActionRules.parseSkill(skill))];skillById=new Map(cachedSkills.map(skill=>[skill.id,skill]));}return cachedSkills;}
  function resolveItemTarget(skill,state){
    if(skill?.itemEffectMapping&&state){
      const info=effectBindingInfo(skill,state),ordinal=info.mapping.indexes[info.currentEffect],index=info.targetIndices[ordinal];
      const choice=skill.itemEffectMapping.targetChoices.find(entry=>entry.index===index);
      if(!choice)return skill;
      const cached=itemTargetCache.get(state);if(cached?.source===skill&&cached.index===choice.index)return cached.skill;
      const resolved=ActionRules.parseSkill({...skill,tags:choice.tags,itemTargetIndex:choice.index});
      itemTargetCache.set(state,{source:skill,index:choice.index,skill:resolved});return resolved;
    }
    if(!skill?.itemTargetChoices?.length||!state)return skill;
    const choice=skill.itemTargetChoices.find(entry=>entry.index===state.itemTargetChoice);if(!choice)return skill;
    const cached=itemTargetCache.get(state);if(cached?.source===skill&&cached.index===choice.index)return cached.skill;
    const resolved=ActionRules.parseSkill({...skill,tags:choice.tags,itemTargetIndex:choice.index});
    itemTargetCache.set(state,{source:skill,index:choice.index,skill:resolved});return resolved;
  }
  function itemTargetIssue(skill,state){
    if(skill?.targetEffectError)return skill.name+'：'+skill.targetEffectError;
    if(skill?.itemTargetError)return skill.name+'：'+skill.itemTargetError;
    if(skill?.itemEffectMapping){const info=effectBindingInfo(skill,state);return info.mapping.error?skill.name+'：'+info.mapping.error:info.mapping.indexes[info.currentEffect]==null?skill.name+'：请在效果与目标配对中确定本次效果对应的目标项。':'';}
    if(skill?.itemTargetChoices?.length&&!skill.itemTargetChoices.some(choice=>choice.index===state?.itemTargetChoice))return skill.name+'：请先选择本次效果适用的目标项。';
    return '';
  }
  function selectedSkill(slot){
    allSkills();const state=selection[slot],source=state?.snapshot||skillById.get(state?.id)||null;if(!source||!state)return source;
    if(source.itemKind)return resolveItemTarget(source,state);
    const bindings=state.effectBindings;if(!bindings||!Object.keys(bindings).length)return source;
    const cached=effectTargetCache.get(state);if(cached?.source===source&&cached.bindings===bindings)return cached.skill;
    const skill=ActionRules.parseSkill({...source,effectBindings:bindings});effectTargetCache.set(state,{source,bindings,skill});return skill;
  }
  function effectBindingInfo(skill,state){
    if(!skill||!state||skill.builtin)return null;
    const meta=skill.itemEffectMapping;
    if(meta){
      const signature=JSON.stringify([meta.sourceSignature,meta.effectKeys,meta.effectLabels,meta.targetIndices,meta.targetChoices.map(choice=>choice.label)]);
      let entry=itemPairings[meta.itemId];if(!entry||entry.signature!==signature)entry=itemPairings[meta.itemId]={signature,bindings:{}};
      let mapping=itemMappingCache.get(entry);if(!mapping){mapping=ActionRules.effectTargetMapping(meta.targetIndices.length,meta.effectLabels.length,entry.bindings);itemMappingCache.set(entry,mapping);}
      return {itemId:meta.itemId,signature,bindings:entry.bindings,mapping,labels:meta.effectLabels,targetIndices:meta.targetIndices,targetLabels:meta.targetChoices.map(choice=>choice.label),currentEffect:meta.effectIndex};
    }
    if(skill.itemKind||skill.targets.length<2||skill.effectCount<=skill.targets.length)return null;
    return {bindings:state.effectBindings||{},mapping:skill.effectMapping,labels:ActionRules.effectEntries(skill.effects).map((entry,i)=>entry.label||'效果'+(i+1)),targetIndices:skill.targets.map((_,i)=>i),targetLabels:skill.targets.map((spec,i)=>'目标'+(i+1)+' · '+spec.label)};
  }
  function effectBindingIssue(slot){
    const info=effectBindingInfo(selectedSkill(slot),selection[slot]);if(!info)return '';
    if(info.mapping.error)return info.mapping.error;
    return !info.itemId&&!info.mapping.complete?'请完成效果与目标配对；仍有多种可能的效果需要选择目标项。':'';
  }
  function chooseEffectBinding(slot,index,value){
    const state=selection[slot],skill=selectedSkill(slot),info=effectBindingInfo(skill,state);if(!info)return;
    const bindings={...info.bindings};if(index===null){for(const key of Object.keys(bindings))delete bindings[key];}else if(value===null)delete bindings[index];else bindings[index]=value;
    const mapping=ActionRules.effectTargetMapping(info.targetIndices.length,info.labels.length,bindings);
    if(mapping.error){setFeedback(mapping.error);return;}
    const previous=new Map(executionSlots().filter(key=>selection[key]).map(key=>[key,{skill:selectedSkill(key),movements:movementChoiceSnapshot(key)}]));
    if(info.itemId)itemPairings[info.itemId]={signature:info.signature,bindings};else state.effectBindings=bindings;
    for(const [key,draft] of Object.entries(selection)){
      if(!draft||key!==slot&&(!info.itemId||draft.snapshot?.itemId!==info.itemId))continue;
      effectTargetCache.delete(draft);itemTargetCache.delete(draft);draft.editing=false;
      if(info.itemId&&previous.get(key).skill.itemTargetIndex!==selectedSkill(key).itemTargetIndex){draft.targets=newTargetStates(selectedSkill(key));draft.movementChoices={};draft.manualMovements={};}
    }
    for(const key of executionSlots())if(previous.has(key))preserveMovementChoices(key,previous.get(key).movements);
    setTargetFocus({slot,index:0},index===null?undefined:{slot,kind:'effect',key:String(index)});setFeedback(index===null?'已撤销手动配对，重新计算可选项。':value===null?'已撤销此项手选，自动配对已重新计算。':'已更新配对，唯一的对应项已自动补全。');render();
  }
  function selectionIssue(slot){const state=selection[slot];if(!state)return '';allSkills();const live=skillById.get(state.id);if(!live)return (state.snapshot?.displayName||state.snapshot?.name||'所选技能')+'已不在当前角色的可用技能、装备、道具或登神能力中，请重新选择或移除。';if(state.signature!==skillSignature(live))return (live.displayName||live.name)+'的目标规则已变化，请重新选择。';state.snapshot=live;return '';}
  // Item-wide names, tags and descriptions may describe another active effect.
  function parsedMovement(skill){if(!movementCache.has(skill))movementCache.set(skill,skill.builtin?[]:ActionMovement.parseEffects(skill.itemKind?{...skill,name:skill.itemEffectName||'',description:'',tags:[]}:skill));return movementCache.get(skill);}
  function stateTarget(slot,index){return selection[slot]?.targets[index]||null;}
  function specFor(slot,index){const spec=selectedSkill(slot)?.targets[index],state=stateTarget(slot,index);if(!spec)return null;const eff=giantSpec(selectedSkill(slot),{...spec,range:state?.rangeOverride??spec.range,radius:state?.radiusOverride??spec.radius,shape:state?.shapeOverride??spec.shape});const defCap=eff.range!=null?ActionRules.defaultTrajCap(eff.range):null;const trajCap=eff.trajMode==='free'?(eff.trajExplicitCap??defCap):(eff.trajMode==='straight'?(eff.trajExplicitCap??null):null);return {...eff,trajCap};}
  const isCustomOrder=()=>planOrder==='custom';
  const slotCategory=slot=>slot==='action'||slot==='attack'||slot==='free'?slot:(slot?.startsWith?.('free:')?'free':(selection[slot]?.category||customSequence.find(s=>s.id===slot)?.category||'action'));
  function categoryOrder(){return planOrder==='attack-first'?['attack','action']:['action','attack'];}
  function stepOrder(){return isCustomOrder()?customSequence.filter(s=>s.type==='skill').map(s=>s.id):[...categoryOrder(),...Object.keys(freeSelection||{}).map(id=>'free:'+id).filter(k=>selection[k])];}
  const slotLabel=slot=>{const c=slotCategory(slot);return c==='free'?'特殊行动':c==='action'?'动作':'攻击';};
  function executionSlots(){return stepOrder();}
  function rawMovementBases(slot){
    const skill=selectedSkill(slot),state=selection[slot];if(!skill||skill.builtin||!state||itemTargetIssue(skill,state))return [];
    const manual=Object.keys(state.manualMovements||{}).map(index=>({id:'manual:'+index,targetIndex:Number(index),subject:'target',distance:null,mode:'fixed',direction:null,relativeDirection:null,requiresDirection:false,timing:null,needsTiming:skill.targets.length>1,source:'按技能效果补充位移距离',needsConfirmation:true}));
    return [...parsedMovement(skill),...manual];
  }
  function movementBases(slot){
    const skill=selectedSkill(slot);
    const resolved=rawMovementBases(slot).map(base=>{
      if(!base.needsBinding&&!base.needsTiming)return base;
      if(managedMovement(skill,base)&&base.needsBinding)return {...base,unbound:true};
      const settings=moveSettings(slot,base),binding=managedMovement(skill,base)?String(base.targetIndex):settings.bindingTarget,phase=settings.bindingPhase||(base.timingExplicit&&base.timing==='after'?'after':'');
      const bound=movementBindingTarget(selectedSkill(slot),binding),targetIndex=bound.targetIndex,stage=/^(before|after):(\d+)$/.exec(phase),stageIndex=stage?Number(stage[2]):null;
      const validTarget=bound.valid;
      const validStage=phase==='after'||stage&&stageIndex<selectedSkill(slot).targets.length&&(bound.self||stage[1]==='after'&&stageIndex>=targetIndex);
      const validTiming=!(base.timingExplicit&&base.timing==='after')||phase==='after';
      if(!validTarget||!validStage||!validTiming)return {...base,targetIndex:null,unbound:true};
      return {...base,targetIndex,stageIndex:stageIndex??targetIndex,subject:bound.self?'self':'target',sourceTiming:base.timing,timing:phase==='after'?'after':'before',beforeTarget:stage?.[1]==='before',bindingPhase:phase,unbound:false};
    });
    const groups=new Map();
    for(const base of resolved){
      if(!(base.needsBinding||base.needsTiming)||moveSettings(slot,base).skip)continue;
      const key=base.effectIndex??base.id;if(!groups.has(key))groups.set(key,[]);groups.get(key).push(base);
    }
    for(const group of groups.values()){
      let rank=-1,reversed=false;
      for(const base of group){
        if(base.unbound)continue;
        const next=movementPhaseRank(base.bindingPhase,selectedSkill(slot).targets.length);
        if(next<rank)reversed=true;rank=next;
      }
      if(reversed){for(const base of group){base.unbound=true;base.orderInvalid=true;}continue;}
      let waiting=false;
      for(const base of group){if(base.unbound)waiting=true;else if(waiting){base.unbound=true;base.sequencePending=true;}}
    }
    return resolved;
  }
  function movementPhaseRank(phase,targetCount){if(phase==='after')return targetCount*2;const stage=/^(before|after):(\d+)$/.exec(phase);return stage?Number(stage[2])*2+(stage[1]==='after'?1:0):-1;}
  function movementPhaseLabel(phase,targetCount){
    if(phase==='after')return '技能末尾';
    const stage=/^(before|after):(\d+)$/.exec(phase||'');if(!stage)return '';
    const target=Number(stage[2])+1;
    return stage[1]==='before'?'首次选定目标'+target+'前':'首次选定目标'+target+'后'+(target<targetCount?'、选定目标'+(target+1)+'前':'、末尾位移前');
  }
  function movementBindingTarget(skill,binding){
    const targets=skill.targets;
    // The tag-defined self target keeps its own index and supports early movement.
    // A separate caster fallback is only needed when no target type was recognized.
    if(binding==='self'){const valid=targets.length>0&&targets.every(spec=>spec.kind==='manual');return {targetIndex:valid?0:null,valid,self:valid};}
    const targetIndex=num(binding),valid=Number.isInteger(targetIndex)&&targetIndex>=0&&targetIndex<targets.length;
    return {targetIndex,valid,self:valid&&targets[targetIndex].kind==='self'};
  }
  function moveSettings(slot,base){
    const all=selection[slot].movementSettings,settings=all[base.id]||(all[base.id]={});
    if(base.needsTiming&&!base.needsBinding&&Number.isInteger(base.targetIndex)){
      const skill=selectedSkill(slot);
      if(managedMovement(skill,base)||settings.bindingTarget===undefined)settings.bindingTarget=String(base.targetIndex);
      if(!settings.phaseExplicit&&skill.targets[base.targetIndex]?.kind!=='manual')settings.bindingPhase=defaultMovementPhase(skill,base);
    }
    return settings;
  }
  function managedMovement(skill,base){return Number.isInteger(base.effectIndex)&&!skill.targets.every(target=>target.kind==='manual');}
  function defaultMovementPhase(skill,base){
    if(!skill.itemKind&&Number.isInteger(base.effectIndex)){
      const prefix=skill.effectMapping.indexes.slice(0,base.effectIndex+1);
      // Returning to an earlier target must not move this effect before effects
      // already encountered on later targets (for example target order 1,2,1).
      if(prefix.some(index=>index===null))return '';
      return 'after:'+Math.max(...prefix);
    }
    return 'after:'+base.targetIndex;
  }
  // 历史只关联当前草稿对象，不写入行动数据或热更新接力。
  const routeHistory=new WeakMap();
  let cancelRouteGesture=null, resumeRoutePick=null;
  function clearRoute(holder){
    if(!holder)return;
    routeHistory.delete(holder);
    if(holder.waypoints?.length)holder.waypoints=[];
  }
  function wpKeyForTarget(slot,index){return 't:'+slot+':'+index;}
  function wpKeyForMove(slot,key){return 'm:'+slot+':'+key;}
  function moveState(slot,key){const st=selection[slot].movementChoices[key]||(selection[slot].movementChoices[key]={point:null,directionOverride:null,waypoints:[]});if(!Array.isArray(st.waypoints))st.waypoints=[];return st;}
  function targetPointAt(slot,index,positions){
    const spec=specFor(slot,index),state=stateTarget(slot,index);if(!spec||!state)return null;
    if(spec.kind==='self'||(spec.kind==='area'&&spec.range===0))return positions.get(actorId)??null;
    return state.mode==='unit'?positions.get(state.unitId)??null:state.point;
  }
  function eligibleUnit(unit,spec){const relation=ActionRules.relationTo(unit,actor());return !((spec.filter==='enemy'&&relation==='ally')||(spec.filter==='ally'&&relation==='enemy'));}
  function targetReadyAt(slot,index,positions){
    const spec=specFor(slot,index),state=stateTarget(slot,index),point=targetPointAt(slot,index,positions),from=positions.get(actorId);
    if(!spec||!inBounds(from)||!inBounds(point)||ActionRules.rangeAllows(from,point,spec)!==true)return false;
    if(state.mode==='unit'){const unit=battle.units.find(u=>u.id===state.unitId);if(!unit||!eligibleUnit(unit,spec))return false;}
    if(spec.kind==='area'){const area=ActionRules.coverage(spec,point,from,facing(),battle.bounds,state?.aoeDirOverride||null);return !area.incomplete&&!area.needsFacing;}
    return spec.kind!=='manual';
  }
  function trajInfoForTarget(slot,index){
    if(!is2DBattle())return null;
    const spec=specFor(slot,index),state=stateTarget(slot,index);if(!spec||!state)return null;
    const mode=spec.trajMode||'straight';
    const from=origin(slot,index),to=choicePoint(slot,index);
    const waypoints=Array.isArray(state.waypoints)?state.waypoints.filter(p=>inBounds(p)):[];
    const cap=mode==='free'
      ?(spec.trajCap??(spec.range!=null?ActionRules.defaultTrajCap(spec.range):null))
      :(mode==='straight'?(spec.trajCap??null):null);
    const points=[];
    if(from&&ActionRules.parseCoord2D(from))points.push(from);
    if(mode==='free')for(const wp of waypoints)if(ActionRules.parseCoord2D(wp))points.push(wp);
    if(to&&ActionRules.parseCoord2D(to)&&to!==points[points.length-1])points.push(to);
    const trace=mode==='none'?{points,cells:[],intermediate:[],corners:[],totalLength:0,segments:[]}:ActionRules.tracePath2D(points);
    const over=(mode==='free'||mode==='straight')&&cap!=null&&trace.totalLength>cap;
    return {mode,cap,from,to,waypoints,points,trace,over,wpKey:wpKeyForTarget(slot,index)};
  }
  function trajInfoForEntry(slot,entry){
    if(!is2DBattle()||!entry)return null;
    const mode=entry.spec?.trajMode||'straight';
    const from=entry.origin,to=entry.state?.point;
    const waypoints=Array.isArray(entry.state?.waypoints)?entry.state.waypoints.filter(p=>inBounds(p)):[];
    const cap=mode==='free'
      ?(entry.spec?.trajExplicitCap??(entry.spec?.distance!=null?ActionRules.defaultTrajCap(entry.spec.distance):null))
      :(mode==='straight'?(entry.spec?.trajExplicitCap??null):null);
    const points=[];
    if(from&&ActionRules.parseCoord2D(from))points.push(from);
    if(mode==='free')for(const wp of waypoints)if(ActionRules.parseCoord2D(wp))points.push(wp);
    if(to&&ActionRules.parseCoord2D(to)&&to!==points[points.length-1])points.push(to);
    const trace=mode==='none'?{points,cells:[],intermediate:[],corners:[],totalLength:0,segments:[]}:ActionRules.tracePath2D(points);
    const over=(mode==='free'||mode==='straight')&&cap!=null&&trace.totalLength>cap;
    return {mode,cap,from,to,waypoints,points,trace,over,wpKey:wpKeyForMove(slot,entry.key)};
  }
  function routeForMap(a){
    if(!a)return null;
    const {slot,index,entry}=a, primary=trajInfoForTarget(slot,index);
    const targetState=stateTarget(slot,index),spec=specFor(slot,index);
    const canCast=primary?.mode==='free'&&!a.skill.builtin&&!['self','manual'].includes(spec?.kind);
    const movement=entry?trajInfoForEntry(slot,entry):null;
    // 未选位移落点时仍可调整已选的投送路线。普通点格仍由原来的焦点接收。
    const showCast=canCast&&(!entry||!movement?.to);
    const info=showCast?primary:movement||primary;
    const holder=showCast?targetState:a.state;
    const editable=info?.mode==='free'&&(showCast?!targetBlocked(slot,index):!!entry?.ready)
      &&inBounds(info.from)&&inBounds(info.to)&&(info.from!==info.to||info.waypoints.length>0);
    const related=(canCast||entry?.spec?.trajMode==='free'||movementBases(slot).some(b=>b.trajMode==='free'))
      ?movementEntries(slot).filter(m=>m.targetIndex===index&&m.ready):[];
    const hasCast=!['self','manual'].includes(spec?.kind)&&!(spec?.kind==='area'&&spec.range===0);
    const switchable=(hasCast?related.length>0:related.length>1)
      &&(canCast||related.some(m=>m.spec.trajMode==='free'));
    return {info,holder,editable,showCast,switchable,related,hasCast};
  }

  function routeHistoryFor(holder,info){
    const key=JSON.stringify([actorKey,info.wpKey,info.from,info.to,holder.unitId,info.cap,battle.bounds]);
    let history=routeHistory.get(holder);
    if(!history||history.key!==key){
      history={key,steps:[]};
      routeHistory.set(holder,history);
    }
    return history.steps;
  }
  function entriesAt(slot,positions,phase,bases=movementBases(slot),targetPositions=positions,blocked=false){
    const entries=[];
    for(const base of bases){
      const settings=moveSettings(slot,base);if(settings.skip||(base.timing==='after'?'after':'before')!==phase)continue;
      const target=specFor(slot,base.targetIndex),state=stateTarget(slot,base.targetIndex);if(!target||!state)continue;
      const point=targetPointAt(slot,base.targetIndex,targetPositions),ready=!blocked&&(base.subject==='self'?inBounds(positions.get(actorId)):targetReadyAt(slot,base.targetIndex,targetPositions));
      let recipients=[];
      if(base.subject==='self'||target.kind==='self'){if(actor())recipients=[actor()];}
      else if(target.kind==='area'&&ready){
        const units=battle.units.map(unit=>({...unit,position:targetPositions.get(unit.id)})),area=ActionRules.coverage(target,point,targetPositions.get(actorId),facing(),battle.bounds);
        recipients=ActionRules.affectedUnits(units,actor(),target,area);
      }else if(state.mode==='unit'){const unit=battle.units.find(u=>u.id===state.unitId);if(unit)recipients=[unit];}
      else if(point!=null&&target.kind!=='manual')recipients=[{id:null,name:'目标'+(base.targetIndex+1)+'的作用点',position:point}];
      for(const unit of recipients){
        const key=base.id+'|'+(unit.id??'point'),choice=moveState(slot,key),unitFacing=unit.id===actorId?facing():unit.direction;
        const direction=choice.directionOverride??base.direction??(base.relativeDirection&&unitFacing?base.relativeDirection*unitFacing:null);
        const spec={...base,distance:settings.distance??base.distance,mode:settings.mode??base.mode,direction,relativeDirection:null,requiresDirection:!!(base.requiresDirection||base.relativeDirection)&&direction==null};
        const projectionId=unit.id??'@point:'+slot+':'+base.targetIndex;
        entries.push({key,base,spec,targetIndex:base.targetIndex,unitId:unit.id,projectionId,label:unit.fullName||unit.name,origin:positions.get(projectionId)??point,ready,state:choice,positions});
      }
    }
    return entries;
  }
  function landingAllowed(entry,point){return !!entry&&entry.ready&&inBounds(entry.origin)&&inBounds(point)&&ActionMovement.destinations(entry.spec,entry.origin,battle.bounds).includes(point);}
  function applyEntries(positions,entries){
    const next=new Map(positions),destinations=new Map();
    for(const entry of entries)if(landingAllowed(entry,entry.state.point)){const id=entry.projectionId;if(!destinations.has(id))destinations.set(id,new Set());destinations.get(id).add(entry.state.point);}
    // A compound skill need not resolve effects in their display order. Do not pick
    // an arbitrary final position when the same unit has conflicting destinations.
    for(const [id,points] of destinations)if(points.size===1)next.set(id,[...points][0]);
    return next;
  }
  // Target selection uses the position before its own displacement. Completed
  // segments advance the preview for later effects, never for earlier targets.
  function projectionBarrier(slot,base){
    const skill=selectedSkill(slot),settings=moveSettings(slot,base);
    let phase=settings.bindingPhase,stage=/^(before|after):(\d+)$/.exec(phase||'');
    if(phase!=='after'&&!(stage&&Number(stage[2])<skill.targets.length)){
      if(Number.isInteger(base.effectIndex)&&!skill.itemKind){
        const domains=skill.effectMapping.domains.slice(0,base.effectIndex+1);
        const earliest=domains.map(domain=>domain.length?Math.min(...domain):0);
        phase='after:'+Math.max(0,...earliest);
      }else phase='after:'+(Number.isInteger(base.targetIndex)?base.targetIndex:0);
      stage=/^(before|after):(\d+)$/.exec(phase);
    }
    return {...base,barrier:true,stageIndex:stage?Number(stage[2]):skill.targets.length-1,beforeTarget:stage?.[1]==='before',timing:phase==='after'?'after':'before'};
  }
  function projectSkill(slot,start,initialBlocked=false){
    const skill=selectedSkill(slot),targets=[],blockedTargets=[],entries=[],steps=[],contexts=[],timeline=[];
    let positions=new Map(start),blocked=initialBlocked;
    if(!skill)return {targets,blockedTargets,entries,steps,contexts,timeline,end:positions,pending:blocked};
    // An item cannot expose movement controls until its target is resolved,
    // but its explicit displacement still makes later origins uncertain.
    if(itemTargetIssue(skill,selection[slot])&&parsedMovement(skill).length)blocked=true;
    const bases=movementBases(slot).filter(base=>!moveSettings(slot,base).skip).map(base=>base.unbound?projectionBarrier(slot,base):base);
    function advance(base,targetPositions){
      if(base.barrier){contexts.push({id:base.id,blocked:true,entries:[],complete:false,recipientsKnown:false,pending:true});blocked=true;return;}
      steps.push(base.id);
      timeline.push({kind:'movement',id:base.id,targetIndex:base.targetIndex});
      const phase=base.timing==='after'?'after':'before',group=entriesAt(slot,positions,phase,[base],targetPositions,blocked);
      const recipientsKnown=!blocked&&(base.subject==='self'?inBounds(positions.get(actorId)):targetReadyAt(slot,base.targetIndex,targetPositions));
      const complete=!blocked&&(group.length?group.every(entry=>landingAllowed(entry,entry.state.point)):specFor(slot,base.targetIndex)?.kind==='area'&&targetReadyAt(slot,base.targetIndex,targetPositions));
      contexts.push({id:base.id,blocked,entries:group,complete,recipientsKnown});
      entries.push(...group);
      if(complete)positions=applyEntries(positions,group);else blocked=true;
    }
    for(let index=0;index<skill.targets.length;index++){
      const own=bases.filter(base=>(base.stageIndex??base.targetIndex)===index&&base.timing!=='after');
      const movingTarget=own.some(base=>base.subject!=='self');
      const isBefore=base=>base.beforeTarget===true||base.beforeTarget==null&&base.subject==='self'&&!movingTarget;
      for(const base of own.filter(isBefore))advance(base,targets[base.targetIndex]||positions);
      timeline.push({kind:'target',targetIndex:index});
      targets[index]=new Map(positions);blockedTargets[index]=blocked;
      // A later movement step follows the intervening target choices even when
      // those targets have no movement of their own. Keep their drafts pending.
      if(bases.length&&skill.targets[index].kind!=='manual'&&!targetReadyAt(slot,index,targets[index]))blocked=true;
      // The recipient remains the selected unit, even when an earlier segment
      // has moved it out of the distance at which it was originally selected.
      for(const base of own.filter(base=>!isBefore(base)))advance(base,targets[base.targetIndex]||targets[index]);
    }
    // Movement placed after all targets cannot extend their selection ranges.
    for(const base of bases.filter(base=>base.timing==='after'))advance(base,targets[base.targetIndex]);
    if(skill.builtin==='move'){
      const point=stateTarget(slot,0)?.point,from=start.get(actorId);
      if(!blocked&&moveAllows(from,point))positions.set(actorId,point);else blocked=true;
    }
    if(skill.builtin==='sprint'){
      const point=stateTarget(slot,0)?.point,from=start.get(actorId);
      if(!blocked&&sprintAllows(from,point))positions.set(actorId,point);else blocked=true;
    }
    return {targets,blockedTargets,entries,steps,contexts,timeline,end:positions,pending:blocked};
  }
  function movementChoiceSnapshot(slot){
    const skill=selectedSkill(slot);
    return new Map(rawMovementBases(slot).map(base=>{
      const bound=managedMovement(skill,base)||!base.needsBinding&&!base.needsTiming?movementBindingTarget(skill,String(base.targetIndex??'')):movementBindingTarget(skill,moveSettings(slot,base).bindingTarget);
      const target=stateTarget(slot,bound.targetIndex),identity=JSON.stringify([skill.itemTargetIndex??null,bound.self?'self':target?.mode,bound.self?actorId:target?.mode==='unit'?target.unitId:target?.point]);
      return [base.id,{targetIndex:bound.targetIndex,subject:bound.self?'self':'target',unbound:!bound.valid,identity}];
    }));
  }
  function preserveMovementChoices(slot,previous){
    const current=movementChoiceSnapshot(slot),choices=selection[slot].movementChoices;
    for(const key of Object.keys(choices)){
      const id=key.split('|')[0],before=previous.get(id),after=current.get(id);
      if(!before||!after||before.unbound||after.unbound||before.targetIndex!==after.targetIndex||before.subject!==after.subject||before.identity!==after.identity)delete choices[key];
    }
    revalidateMovementChoices(slot);
  }
  function revalidateMovementChoices(slot){
    if(!selection[slot])return;
    for(const previous of executionSlots()){
      if(previous===slot)break;
      if(movementBases(previous).some(base=>base.unbound&&!moveSettings(previous,base).skip)||targetProjection(previous).contexts.some(context=>!context.complete))return;
      if(selectedSkill(previous)?.builtin==='move'){const point=stateTarget(previous,0)?.point;if(!moveAllows(stagePositions(previous).get(actorId),point))return;}
      if(selectedSkill(previous)?.builtin==='sprint'&&!sprintAllows(stagePositions(previous).get(actorId),stateTarget(previous,0)?.point))return;
    }
    // An unresolved movement may precede any evaluated step. Its absence from
    // the preview is not evidence that a saved later destination is impossible.
    if(movementBases(slot).some(base=>base.unbound&&!moveSettings(slot,base).skip))return;
    const choices=selection[slot].movementChoices;
    // An unfinished predecessor leaves later origins unknown. Keep those drafts
    // pending; only an evaluated segment can invalidate a recipient or landing.
    for(const context of targetProjection(slot).contexts){
      if(context.blocked||!context.recipientsKnown)continue;
      const keys=new Set(context.entries.map(entry=>entry.key));
      for(const key of Object.keys(choices))if(key.startsWith(context.id+'|')&&!keys.has(key))delete choices[key];
      for(const entry of context.entries)if(entry.state.point!==null&&!landingAllowed(entry,entry.state.point)){entry.state.point=null;clearRoute(entry.state);}
    }
  }
  function stageProjection(slot){let positions=new Map(battle.units.map(unit=>[unit.id,unit.position])),blocked=false;for(const previous of executionSlots()){if(previous===slot)break;const result=projectSkill(previous,positions,blocked);positions=result.end;blocked=result.pending;}return {positions,blocked};}
  function stagePositions(slot){return stageProjection(slot).positions;}
  function targetProjection(slot){const stage=stageProjection(slot);return projectSkill(slot,stage.positions,stage.blocked);}
  function positionsForTarget(slot,index){return targetProjection(slot).targets[index]||stagePositions(slot);}
  function targetBlocked(slot,index){return !!targetProjection(slot).blockedTargets[index];}
  function movementEntries(slot){return targetProjection(slot).entries;}
  function segmentLabel(base){return base.segmentCount>1?' · 本效果第'+(base.segmentIndex+1)+'/'+base.segmentCount+'段':'';}
  function origin(slot,index=0){return positionsForTarget(slot,index).get(actorId)??null;}
  function choicePoint(slot,index){return targetPointAt(slot,index,positionsForTarget(slot,index));}
  function canPoint(slot,index,point){const spec=specFor(slot,index);if(!spec||!actor()||!inBounds(actor().position)||!inBounds(point)||targetBlocked(slot,index))return false;if(selectedSkill(slot)?.builtin==='move'&&point===origin(slot,index))return false;if(selectedSkill(slot)?.builtin==='sprint')return sprintAllows(origin(slot,index),point);return ActionRules.rangeAllows(origin(slot,index),point,spec)===true;}
  function active(){
    const {slot,index,moveKey}=focusTarget,skill=selectedSkill(slot);if(!skill||itemTargetIssue(skill,selection[slot]))return null;
    if(moveKey){const entry=movementEntries(slot).find(item=>item.key===moveKey);return entry?{slot,index,skill,entry,spec:{kind:'point',range:entry.spec.distance,filter:'environment'},state:entry.state,positions:entry.positions}:null;}
    const spec=specFor(slot,index);return spec?{slot,index,spec,state:stateTarget(slot,index),skill,positions:positionsForTarget(slot,index)}:null;
  }
  function areaFor(slot,index){const spec=specFor(slot,index),st=stateTarget(slot,index);return spec?ActionRules.coverage(spec,choicePoint(slot,index),origin(slot,index),facing(),battle.bounds,st?.aoeDirOverride||null):null;}
  function clearTargetMovement(slot,index){
    const ids=movementBases(slot).filter(base=>base.targetIndex===index&&base.subject!=='self').map(base=>base.id);
    for(const key of Object.keys(selection[slot].movementChoices))if(ids.some(id=>key.startsWith(id+'|')))delete selection[slot].movementChoices[key];
  }
  function clearTarget(slot,index){
    const state=stateTarget(slot,index);if(!state)return;
    clearTargetMovement(slot,index);clearRoute(state);state.unitId='';state.point=null;state.text='';state.aoeDirOverride=null;selection[slot].editing=true;setTargetFocus({slot,index});
    for(const key of executionSlots())revalidateMovementChoices(key);
    setFeedback('已撤销目标'+(index+1)+'，可重新选择。');render();
  }
  function focusAfterTarget(slot,index){const entry=movementEntries(slot).find(item=>item.targetIndex===index&&item.ready&&item.state.point==null);setTargetFocus(entry?{slot,index,moveKey:entry.key}:{slot,index},{slot,kind:'target',key:String(index)});}
  function targetFeedback(index){setFeedback('已选择目标'+(index+1)+(focusTarget.moveKey?'，请继续选择位移落点。':'。'));}
  function choosePoint(slot,index,point,toggle=false){
    const state=stateTarget(slot,index);if(!state)return;
    if(state.mode==='point'&&state.point===point){if(toggle)clearTarget(slot,index);return;}
    if(!canPoint(slot,index,point)){setFeedback('该位置超出有效距离，或站位与射程尚未确认。');render();return;}
    clearRoute(state);
    if(specFor(slot,index).kind!=='area')clearTargetMovement(slot,index);state.mode='point';state.point=point;state.unitId='';state.aoeDirOverride=null;selection[slot].editing=false;
    for(const key of executionSlots())revalidateMovementChoices(key);focusAfterTarget(slot,index);targetFeedback(index);render();
  }
  function chooseUnit(slot,index,id,toggle=false){
    const state=stateTarget(slot,index);if(!state)return;
    if(state.mode==='unit'&&state.unitId===id){if(toggle)clearTarget(slot,index);return;}
    const unit=battle.units.find(u=>u.id===id),spec=specFor(slot,index);if(!unit||!eligibleUnit(unit,spec)||!canPoint(slot,index,positionsForTarget(slot,index).get(id)))return;
    clearRoute(state);
    clearTargetMovement(slot,index);state.mode='unit';state.unitId=id;state.point=null;state.aoeDirOverride=null;selection[slot].editing=false;
    for(const key of executionSlots())revalidateMovementChoices(key);focusAfterTarget(slot,index);targetFeedback(index);render();
  }
  function editMovement(slot,key){const entry=movementEntries(slot).find(item=>item.key===key);if(!entry)return;selection[slot].editing=true;setTargetFocus({slot,index:entry.targetIndex,moveKey:key});render(()=>Array.from(findChosenDetail(slot)?.querySelectorAll('.movement-entry')||[]).find(row=>row.dataset.moveKey===key));}
  function setLandingPoint(slot,entry,point){if(entry.state.point!==point)clearRoute(entry.state);entry.state.point=point;for(const key of executionSlots())revalidateMovementChoices(key);}
  function chooseLanding(slot,key,point,toggle=false){
    const entry=movementEntries(slot).find(item=>item.key===key);if(!entry)return;
    if(toggle&&entry.state.point===point){setLandingPoint(slot,entry,null);selection[slot].editing=true;setTargetFocus({slot,index:entry.targetIndex,moveKey:key});setFeedback('已撤销该段位移落点，可重新选择。');render();return;}
    if(!landingAllowed(entry,point)){setFeedback('请先选择有效目标，再按效果中的位移距离与方向选择落点。');return;}
    setLandingPoint(slot,entry,point);selection[slot].editing=false;setTargetFocus({slot,index:entry.targetIndex,moveKey:key});setFeedback('已选择位移落点：'+fmtPos(point)+'。');render();
  }
  function axisPointClick(point){
    const now=active();if(!now)return;
    if(now.entry){
      chooseLanding(now.slot,now.entry.key,point,true);
    }else choosePoint(now.slot,now.index,point,true);
  }
  function bindSelectionBox(node,label,activate){
    node.tabIndex=0;node.setAttribute('role','group');node.setAttribute('aria-label',label);
    node.addEventListener('click',event=>{
      if(event.target.closest('button,input,select,textarea,label,a,summary,details,[role="button"],[contenteditable]')||node.classList.contains('target-choice-box')&&event.target.closest('.movement-panel'))return;
      event.stopPropagation();activate();
    });
    node.addEventListener('keydown',event=>{if(event.target===node&&(event.key==='Enter'||event.key===' ')){event.preventDefault();event.stopPropagation();activate();}});
  }
  function beginCategory(slot){const cat=slotCategory(slot);categoryCollapsed[cat]=false;if(!isCustomOrder()&&(cat==='action'||cat==='attack')){const first=categoryOrder()[0];if(cat!==first)categoryCollapsed[first]=true;}}
  function editTarget(slot,index){if(!selection[slot])return;selection[slot].editing=true;setTargetFocus({slot,index});render(()=>findChosenDetail(slot)?.querySelector('.target[data-index="'+index+'"]'));}
  function newTargetStates(skill){return skill.targets.map(spec=>({mode:spec.kind==='single'?'unit':'point',unitId:'',point:null,text:'',rangeOverride:null,radiusOverride:null,shapeOverride:null,waypoints:[],aoeDirOverride:null}));}
  function chooseItemTarget(slot,index){
    const state=selection[slot];if(!state)return;
    const source=state.snapshot||skillById.get(state.id);if(index!==null&&!source?.itemTargetChoices?.some(choice=>choice.index===index))return;
    state.itemTargetChoice=index;itemTargetCache.delete(state);
    const skill=selectedSkill(slot);state.targets=newTargetStates(skill);state.movementChoices={};state.movementSettings={};state.manualMovements={};state.editing=false;
    const entry=movementEntries(slot).find(item=>item.ready);setTargetFocus(entry?{slot,index:entry.targetIndex,moveKey:entry.key}:{slot,index:0},{slot,kind:'item',key:''});render();
  }
  function selectSkill(slot,skill){selectSkillForMode(slot,skill);}
  function skillSignature(skill){return JSON.stringify({targets:skill.targets,movement:parsedMovement(skill),slots:skill.slots,costMode:skill.costMode,itemTargetChoices:skill.itemTargetChoices,itemTargetIndex:skill.itemTargetIndex,itemEffectMapping:skill.itemEffectMapping,itemTargetError:skill.itemTargetError,targetEffectError:skill.targetEffectError,effects:skill.effects});}
  function resetPlan(){actorPlans.clear();loadPlan(newPlan());pendingSubmission=null;}
  // A transient degenerate viewport (e.g. a 1×1 window reported while a download starts or a webview is backgrounded) must not pin the entry to a corner.
  function clamp(){if(disposed)return;if(host.innerWidth<120||host.innerHeight<120)return;if(mobileEntry?.isMobile()){mobileEntry.layout();panelResizer?.syncLayout();positionPlansDock();positionVitalsDock();return;}const box=launch.getBoundingClientRect(),r=root.getBoundingClientRect();let dx=box.left<12?12-box.left:box.right>host.innerWidth-12?host.innerWidth-12-box.right:0,dy=box.top<12?12-box.top:box.bottom>host.innerHeight-12?host.innerHeight-12-box.bottom:0;if(dx||dy){root.style.left=r.left+dx+'px';root.style.top=r.top+dy+'px';root.style.right='auto';root.style.bottom='auto';}mobileEntry?.layoutFloating();panelResizer?.syncLayout();positionPlansDock();positionVitalsDock();}
  function setOpen(value,focusLauncher=true){root.style.zIndex=value?'2147483005':'2147482999';if(!value){cancelRouteGesture?.();panelSettings?.close();formatFixer?.close();if(plansDock)plansDock.hidden=true;if(vitalsDock)vitalsDock.hidden=true;if(typeof hideVitalsPopover==='function')hideVitalsPopover();}else{panelSettings?.updater?.refresh({forceRemote:false});}open=value;panel.hidden=!value;launch.setAttribute('aria-expanded',String(value));mobileEntry?.syncExpanded(value);if(value){render();refresh();host.requestAnimationFrame(clamp);}else if(focusLauncher)mobileEntry?mobileEntry.focus():launch.focus();}
  let ignoreClickUntil=0,stopDrag=null;
  function drag(event){if(mobileEntry?.isMobile()||event.button!==0)return;stopDrag?.();const target=event.currentTarget,pointer=event.pointerId,x=event.clientX,y=event.clientY,box=root.getBoundingClientRect();let moved=false;target.setPointerCapture(pointer);const move=e=>{if(e.pointerId!==pointer)return;if(!moved&&Math.hypot(e.clientX-x,e.clientY-y)<5)return;moved=true;ignoreClickUntil=Date.now()+250;root.style.left=box.left+e.clientX-x+'px';root.style.top=box.top+e.clientY-y+'px';root.style.right='auto';root.style.bottom='auto';clamp();};const end=e=>{if(e&&e.pointerId!==pointer)return;host.removeEventListener('pointermove',move);host.removeEventListener('pointerup',end);host.removeEventListener('pointercancel',end);if(target.hasPointerCapture(pointer))target.releasePointerCapture(pointer);stopDrag=null;};host.addEventListener('pointermove',move);host.addEventListener('pointerup',end);host.addEventListener('pointercancel',end);stopDrag=end;}
  launch.addEventListener('pointerdown',drag);handle.addEventListener('pointerdown',drag);host.addEventListener('resize',clamp);stops.push(()=>host.removeEventListener('resize',clamp));
  shadow.addEventListener('keydown',event=>{if(event.key==='Escape')setOpen(false);});
  function option(select,value,label,disabled=false){const n=make('option','',label);n.value=value;n.disabled=disabled;select.append(n);return n;}
  function numberInput(value,change,cls){const input=make('input',cls);input.type='number';input.step='1';input.value=value??'';input.addEventListener('change',()=>change(num(input.value)));return input;}
  function resourceNumber(value){
    const text=String(value);if(!/[eE]/.test(text))return text;
    const negative=text.startsWith('-'),[mantissa,exponent]=text.replace(/^-/,'').split(/[eE]/),parts=mantissa.split('.'),digits=parts.join(''),point=parts[0].length+Number(exponent);
    return (negative?'-':'')+(point<=0?'0.'+'0'.repeat(-point)+digits:point>=digits.length?digits+'0'.repeat(point-digits.length):digits.slice(0,point)+'.'+digits.slice(point));
  }
  function resourceBadge(key,value){
    const current=num(value?.current),maximum=num(value?.max);if(current==null)return null;
    const rawPercent=maximum>0?current/maximum*100:null,percent=rawPercent!=null&&Number.isFinite(rawPercent)?rawPercent:null,neutral=maximum!=null&&maximum<=0,low=percent!=null&&percent<=({HP:50,MP:35,SP:35})[key];
    const tag=make('span','resource-tag resource-'+key.toLowerCase()+(neutral?' resource-neutral':maximum==null?' resource-unknown':low?' resource-low':'')+(current===0&&maximum>0?' resource-empty':'')),icon=make('span','resource-icon');icon.setAttribute('aria-hidden','true');
    const paths=resourceIconPaths;icon.innerHTML='<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">'+paths[key]+'</svg>';
    const percentText=percent!=null?resourceNumber(Math.round(percent))+'%':'',label=key+' '+resourceNumber(current)+(maximum!=null?'/'+resourceNumber(maximum):'')+(percentText?'('+percentText+')':'');tag.append(icon,make('span','resource-text',label));
    if(percent!=null){const meter=make('span','resource-meter'),fill=make('span','resource-meter-fill'),ratio=Math.max(0,Math.min(100,percent));meter.setAttribute('role','progressbar');meter.setAttribute('aria-label',key+'资源比例');meter.setAttribute('aria-valuemin','0');meter.setAttribute('aria-valuemax','100');meter.setAttribute('aria-valuenow',String(ratio));meter.setAttribute('aria-valuetext',percentText);fill.style.width=ratio+'%';meter.append(fill);tag.append(meter);}
    return tag;
  }
  function sourceInfo(){
    const current=profile(),phaseText=battle.sourcePhase==='preparation'?' · 战前准备'+(battle.round===1?'（第1回合沿用）':''):battle.round!=null?' · 第'+battle.round+'回合':'';
    const block=make('div','source');block.textContent=loading?'正在读取技能与站位…':`技能：${actorDisplayName(actorKey,actorName)}；${battle.messageId!=null?'站位来自第 '+battle.messageId+' 条消息'+phaseText:'尚无战场站位'}`+(manualEdits?' · 已手动校正':'');body.append(block);
    const resource=make('div','resource-line');for(const key of ['HP','MP','SP']){const badge=resourceBadge(key,current.resources?.[key]);if(badge)resource.append(badge);}body.append(resource);
    const warnings=[data.warning,battle.warning,battle.ended?'最近一场战斗已结束，当前显示其最后站位。':null];if(warnings.some(Boolean))body.append(make('div','warning',warnings.filter(Boolean).join('\n')));
    const rosterList=roster();
    const activePerson=rosterList.find(p=>p.key===actorKey)||null;
    const actorOptionLabel=person=>{
      const baseName=actorDisplayName(person.key,person.name||'<user>');
      if(person.isPlayer)return baseName+'（你）';
      if(person.isClone)return baseName+(person.sourceKey==='basic'?'（召唤/友军）':'（复用：'+person.sourceName+'）');
      return baseName;
    };
    const tools=make('div','tools'),label=make('label','','行动者'),select=make('select','actor-select');select.setAttribute('aria-label','行动者');
    for(const person of rosterList)option(select,person.key,actorOptionLabel(person));
    const manageOptLabel=clonePanelOpen
      ?'▴ 收起分身与召唤物管理'
      :(cloneBindings.length?'⚙ 管理分身与召唤物（'+cloneBindings.length+'）…':'＋ 添加 / 管理分身与召唤物…');
    option(select,'__manage_clones__',manageOptLabel);
    select.value=actorKey;
    select.addEventListener('change',()=>{
      if(select.value==='__manage_clones__'){
        select.value=actorKey;
        MCNameBadge.syncSelect?.(select);
        clonePanelOpen=!clonePanelOpen;
        render();
        return;
      }
      switchActor(select.value);
    });
    label.append(select);tools.append(label);
    const facingLabel=make('label','','面向'),direction=make('select','facing-select');direction.setAttribute('aria-label','面向');option(direction,'','未标明');if(is2DBattle()){for(const [fv,ft] of [['E','东 (+X →)'],['W','西 (-X ←)'],['N','北 (+Y ↑)'],['S','南 (-Y ↓)']])option(direction,fv,ft);direction.value=facing()||'';direction.addEventListener('change',()=>{facingOverride=direction.value||null;render();});}else{option(direction,'1','正向 →');option(direction,'-1','负向 ←');direction.value=facing()==null?'':String(facing());direction.addEventListener('change',()=>{facingOverride=num(direction.value);render();});}facingLabel.append(direction);tools.append(facingLabel);
    const orderLabel=make('label','','执行顺序'),order=make('select','order-select');order.setAttribute('aria-label','执行顺序');option(order,'action-first','动作 → 攻击');option(order,'attack-first','攻击 → 动作');option(order,'custom','自定义序列');option(order,'custom-all','自定义序列（全体）');order.value=globalCustomAll&&planOrder==='custom'?'custom-all':planOrder;order.addEventListener('change',()=>switchPlanOrder(order.value));orderLabel.append(order);tools.append(orderLabel);body.append(tools);
    renderCloneDrawer();
    renderCustomSequenceBar();
    const actorDescText=actorKey==='player'
      ?'安排你的行动'
      :activePerson?.isClone
        ?(activePerson.sourceKey==='basic'
          ?`指挥 ${actorDisplayName(actorKey,actorName)}（基础动作与普攻） · 是否响应由正文AI判断`
          :`指挥 ${actorDisplayName(actorKey,actorName)}（复用 ${activePerson.sourceName} 的技能面板） · 是否响应由正文AI判断`)
        :`指挥 ${actorDisplayName(actorKey,actorName)} · 是否响应由正文AI判断`;
    body.append(make('div','actor-description',actorDescText));
    if(!actorId)body.append(make('p','warning','尚未找到你的站位：可在“校正站位”中把你绑定到轴上的单位，或新增单位。'));
  }
  function renderAxis(){
    const twoD=is2DBattle(),box=make('div','axis-box'),caption=make('div','axis-caption');
    if(twoD){const headWrap=make('span','axis-caption-head');headWrap.append(make('strong','','二维战场网格'));if(ActionRules.is2DBounds(battle.bounds))headWrap.append(make('span','axis-compass-pill',`[${battle.bounds.minX}~${battle.bounds.maxX}, ${battle.bounds.minY}~${battle.bounds.maxY}] · ↑北(+Y) →东(+X)`));caption.append(headWrap);}else{caption.append(make('strong','','坐标轴与站位'));}
    const a=active();caption.append(make('span','muted',a?`${slotStepPrefix(a.slot)}${slotLabel(a.slot)} · ${a.skill.name} · 目标${a.index+1}${a.entry?'移动落点':''}`:(twoD?'选择技能后可在网格上点击单位或坐标格':'选择技能后可在轴上指定目标或点位')));box.append(caption);
    if(!battle.bounds||!battle.units.length)box.append(make('div','empty','尚未读取到位置轴。可在下面“校正站位”中补充。'));
    else if(twoD){renderAxis2D(box,a);}
    else{renderAxis1D(box,a);}
    body.append(box);
  }
  const COORD_MODE_KEY = 'dlc-combatpro:coord-mode';
  const COORD_MODE_VAR = '战斗坐标维度';
  let axisStart2D = null;
  let pickerCamera2D = null;
  let pickerWheelActive2D = false;
  let pickerOutsideWheelCleanup2D = null;
  let pickerMeasureOriginId = '';
  let pickerMeasureTargetId = '';
  let pickerMeasurePickMode = 'target';
  let pickerMeasureArmed = ''; // '' 正常测距 | 'origin' 已取消、下次点击设起点 | 'target' 已设起点、下次点击设目标
  let pickerLastObjectUnit = '';
  let pickerLastSyncedActorId = '';
  let pickerMeasureOrigin1D = '';
  let pickerMeasureTarget1D = '';
  let pickerMeasurePickMode1D = 'target';
  let pickerMeasureArmed1D = '';
  let pickerLastObjectUnit1D = '';
  let pickerLastSyncedActor1D = '';
  let pickerAxisResizeObserver2D = null;
  let wb2DSwitchState = { checked: false, found: false, enabled: false };
  stops.push(() => { pickerOutsideWheelCleanup2D?.(); pickerAxisResizeObserver2D?.disconnect(); });

  function is2DBattle(b = battle) {
    return !!(b && (b.is2D || ActionRules.is2DBounds(b.bounds) || (Array.isArray(b.units) && b.units.some(u => u?.is2D || ActionRules.parseCoord2D(u?.position)))));
  }

  // 二维战场左右分栏：左侧二维地图（粘性常驻，不随技能列表滚动），右侧行动与技能选择（随面板滚动）。
  // 面板宽度不足 PICKER_SPLIT_MIN_W 时自动回退上下单栏；偏好与分栏比例只写入 localStorage。
  const PICKER_SPLIT_KEY = 'dlc-combatpro:picker-split';
  const PICKER_SPLIT_RATIO_KEY = 'dlc-combatpro:picker-split-ratio';
  const PICKER_SPLIT_MIN_W = 860;
  let pickerSplitObserver = null;
  let pickerSplitLastWide = null;
  let pickerSplitRaf = 0;
  stops.push(() => { pickerSplitObserver?.disconnect(); pickerSplitObserver = null; });
  function readPickerSplitPref() {
    try { return host.localStorage?.getItem(PICKER_SPLIT_KEY) !== 'off'; } catch { return true; }
  }
  function writePickerSplitPref(on) {
    try { host.localStorage?.setItem(PICKER_SPLIT_KEY, on ? 'on' : 'off'); } catch {}
  }
  function readPickerSplitRatio() {
    try {
      const v = Number(host.localStorage?.getItem(PICKER_SPLIT_RATIO_KEY));
      return Number.isFinite(v) && v >= 0.3 && v <= 0.7 ? v : 0.5;
    } catch { return 0.5; }
  }
  function pickerSplitWanted() {
    return !!(battle.bounds && battle.units?.length && readPickerSplitPref());
  }
  function syncPickerSplitPaneHeight() {
    if (!body.classList.contains('is-split')) return;
    const cs = (body.ownerDocument?.defaultView || window).getComputedStyle(body);
    const padY = (parseFloat(cs.paddingTop) || 0) + (parseFloat(cs.paddingBottom) || 0);
    body.style.setProperty('--split-pane-h', Math.max(200, body.clientHeight - padY) + 'px');
  }
  function ensurePickerSplitObserver() {
    if (pickerSplitObserver) return;
    const RO = host.ResizeObserver || window.ResizeObserver;
    if (typeof RO !== 'function') return;
    pickerSplitObserver = new RO(() => {
      syncPickerSplitPaneHeight();
      if (panel.hidden || !pickerSplitWanted()) return;
      const wide = panel.getBoundingClientRect().width >= PICKER_SPLIT_MIN_W;
      if (wide === pickerSplitLastWide) return;
      (host.cancelAnimationFrame || window.cancelAnimationFrame)?.(pickerSplitRaf);
      pickerSplitRaf = (host.requestAnimationFrame || window.requestAnimationFrame)(() => render());
    });
    pickerSplitObserver.observe(panel);
    pickerSplitObserver.observe(body);
  }
  function syncPanelGeometryForSplit() {
    if (disposed || !open || panel.hidden) return;
    if (mobileEntry?.isMobile()) mobileEntry.layout();
    else mobileEntry?.layoutFloating();
    panelResizer?.syncLayout();
  }
  function applyPickerSplitLayout(oldSplitLeftTop = 0) {
    const want = pickerSplitWanted();
    const hadPref = panel.classList.contains('is-2d-split-pref');
    panel.classList.toggle('is-2d-split-pref', want);
    if (want !== hadPref) syncPanelGeometryForSplit();
    const box = body.querySelector(':scope > .axis-box');
    const vitals = body.querySelector(':scope > .unit-vitals-section');
    let width = panel.hidden ? 0 : panel.getBoundingClientRect().width;
    if (want && width > 0 && width < PICKER_SPLIT_MIN_W && !panel.__dlcCustomRect && !panel.__dlcCustomSize) {
      syncPanelGeometryForSplit();
      width = panel.getBoundingClientRect().width;
    }
    const wide = width >= PICKER_SPLIT_MIN_W;
    if (width) pickerSplitLastWide = wide;
    const on = !!(want && box && wide);
    panel.classList.toggle('is-2d-split', on);
    body.classList.toggle('is-split', on);
    ensurePickerSplitObserver();
    if (!on) { body.style.removeProperty('--split-left'); return; }
    const left = make('div', 'split-left');
    const grip = make('div', 'split-grip');
    const right = make('div', 'split-right');
    grip.setAttribute('role', 'separator');
    grip.setAttribute('aria-orientation', 'vertical');
    grip.setAttribute('aria-label', '拖动调整地图与行动选择的宽度');
    grip.title = '拖动调整左右宽度（双击恢复 1:1）';
    const kids = [...body.children];
    left.append(box);
    if (vitals) left.append(vitals);
    right.append(...kids.filter(k => k !== box && k !== vitals));
    body.replaceChildren(left, grip, right);
    body.style.setProperty('--split-left', (readPickerSplitRatio() * 100).toFixed(2) + '%');
    syncPickerSplitPaneHeight();
    if (oldSplitLeftTop > 0) left.scrollTop = oldSplitLeftTop;
    grip.addEventListener('pointerdown', ev => {
      if (ev.button !== 0) return;
      ev.preventDefault();
      const rect = body.getBoundingClientRect();
      grip.setPointerCapture?.(ev.pointerId);
      grip.classList.add('is-dragging');
      let ratio = readPickerSplitRatio();
      const move = mv => {
        ratio = Math.max(0.3, Math.min(0.7, (mv.clientX - rect.left) / Math.max(1, rect.width)));
        body.style.setProperty('--split-left', (ratio * 100).toFixed(2) + '%');
      };
      const up = () => {
        grip.classList.remove('is-dragging');
        grip.removeEventListener('pointermove', move);
        grip.removeEventListener('pointerup', up);
        grip.removeEventListener('pointercancel', up);
        try { host.localStorage?.setItem(PICKER_SPLIT_RATIO_KEY, ratio.toFixed(3)); } catch {}
      };
      grip.addEventListener('pointermove', move);
      grip.addEventListener('pointerup', up);
      grip.addEventListener('pointercancel', up);
    });
    grip.addEventListener('dblclick', () => {
      body.style.setProperty('--split-left', '50%');
      try { host.localStorage?.setItem(PICKER_SPLIT_RATIO_KEY, '0.5'); } catch {}
    });
  }
  function pickerSplitToggleButton() {
    const on = readPickerSplitPref();
    const btn = button(on ? '⊟ 上下单栏' : '◫ 左右分栏', 'text-button axis-split-toggle', () => {
      const nextOn = !readPickerSplitPref();
      writePickerSplitPref(nextOn);
      const view = host.visualViewport;
      const vpRoom = Math.max(0, (view?.width || host.innerWidth) - 24);
      if (nextOn && vpRoom >= PICKER_SPLIT_MIN_W) {
        const targetW = Math.min(1140, vpRoom);
        if (panel.__dlcCustomRect && panel.__dlcCustomRect.width < PICKER_SPLIT_MIN_W) {
          panel.__dlcPreSplitWidth = panel.__dlcCustomRect.width;
          panel.__dlcCustomRect.width = targetW;
        }
        if (panel.__dlcCustomSize && panel.__dlcCustomSize.width < PICKER_SPLIT_MIN_W) {
          panel.__dlcPreSplitBottomWidth = panel.__dlcCustomSize.width;
          panel.__dlcCustomSize.width = targetW;
        }
      } else if (!nextOn) {
        if (panel.__dlcCustomRect && panel.__dlcPreSplitWidth) {
          panel.__dlcCustomRect.width = panel.__dlcPreSplitWidth;
          delete panel.__dlcPreSplitWidth;
        }
        if (panel.__dlcCustomSize && panel.__dlcPreSplitBottomWidth) {
          panel.__dlcCustomSize.width = panel.__dlcPreSplitBottomWidth;
          delete panel.__dlcPreSplitBottomWidth;
        }
      }
      panel.classList.toggle('is-2d-split-pref', nextOn && !!(battle.bounds && battle.units?.length));
      syncPanelGeometryForSplit();
      render();
    });
    btn.setAttribute('aria-pressed', String(on));
    btn.title = on
      ? '切换为上下单栏（地图在上、行动选择在下）'
      : '切换为左右分栏：左侧地图常驻，右侧选择行动（面板宽度不足时自动上下排列）';
    return btn;
  }

  function parseAxisDatasetPos(raw) {
    if (raw === null || raw === undefined || raw === '') return null;
    const c = ActionRules.parseCoord2D(String(raw));
    if (c) return ActionRules.key2D(c.x, c.y);
    const n = Number(raw);
    return Number.isSafeInteger(n) ? n : null;
  }

  function checkPointInBounds(p, b = battle) {
    if (is2DBattle(b)) {
      const c = ActionRules.parseCoord2D(p);
      return !!(c && ActionRules.is2DBounds(b?.bounds)
        && c.x >= b.bounds.minX && c.x <= b.bounds.maxX
        && c.y >= b.bounds.minY && c.y <= b.bounds.maxY);
    }
    return Number.isSafeInteger(p) && Array.isArray(b?.bounds) && p >= b.bounds[0] && p <= b.bounds[1];
  }

  function fmtCoord(p) {
    if (p === null || p === undefined) return '未选';
    const c = ActionRules.parseCoord2D(p);
    return c ? `(${c.x}, ${c.y})` : String(p);
  }

  function fmtPos(p, prefix = '位置') {
    if (p === null || p === undefined) {
      return prefix ? (is2DBattle() ? `${prefix}未选` : `${prefix} 未选`) : '未选';
    }
    const c = ActionRules.parseCoord2D(p);
    if (c) return `${prefix}(${c.x}, ${c.y})`;
    return `${prefix ? prefix + ' ' : ''}${p}`;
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

  function effectiveFacing() {
    const raw = facingOverride ?? actor()?.direction ?? null;
    if (is2DBattle()) return ActionRules.facing2D(raw);
    if (raw === 1 || raw === -1) return raw;
    const s = ActionRules.facingSign(raw);
    return s || null;
  }

  function moveAllows(from, point) {
    if (!checkPointInBounds(from) || !checkPointInBounds(point)) return false;
    if (is2DBattle()) return point !== from && ActionRules.dist2D(from, point) === 1;
    return Number.isSafeInteger(from) && Math.abs(point - from) === 1;
  }

  function coord2DInputGroup(currentPoint, boundsObj, onCommit, ariaPrefix, disabled = false) {
    const parsed = ActionRules.parseCoord2D(currentPoint);
    const wrap = make('span', 'coord-2d-inputs');
    const xInput = make('input', 'coord-2d-x');
    xInput.type = 'number';
    xInput.step = '1';
    xInput.placeholder = 'X';
    xInput.value = parsed ? String(parsed.x) : '';
    xInput.disabled = disabled;
    xInput.setAttribute('aria-label', ariaPrefix + ' X坐标');
    const yInput = make('input', 'coord-2d-y');
    yInput.type = 'number';
    yInput.step = '1';
    yInput.placeholder = 'Y';
    yInput.value = parsed ? String(parsed.y) : '';
    yInput.disabled = disabled;
    yInput.setAttribute('aria-label', ariaPrefix + ' Y坐标');
    if (ActionRules.is2DBounds(boundsObj)) {
      xInput.min = String(boundsObj.minX);
      xInput.max = String(boundsObj.maxX);
      yInput.min = String(boundsObj.minY);
      yInput.max = String(boundsObj.maxY);
    }
    const commit = () => {
      const rx = xInput.value.trim(), ry = yInput.value.trim();
      if (rx === '' && ry === '') { onCommit(null); return; }
      const nx = num(rx), ny = num(ry);
      if (Number.isSafeInteger(nx) && Number.isSafeInteger(ny)) {
        onCommit(ActionRules.key2D(nx, ny));
      }
    };
    xInput.addEventListener('change', commit);
    yInput.addEventListener('change', commit);
    wrap.append(
      make('span', 'coord-2d-sep', '('),
      xInput,
      make('span', 'coord-2d-sep', ','),
      yInput,
      make('span', 'coord-2d-sep', ')')
    );
    return { wrap, xInput, yInput };
  }

  function terrainsAt2D(x, y) {
    const list = Array.isArray(battle?.terrains) ? battle.terrains : [];
    return list.filter(t => x >= t.minX && x <= t.maxX && y >= t.minY && y <= t.maxY);
  }
  function edgeBetween2D(a, b) {
    const list = Array.isArray(battle?.edges) ? battle.edges : [];
    if (!list.length || !a || !b || Math.abs(a.x - b.x) + Math.abs(a.y - b.y) !== 1) return null;
    const key = a.x === b.x ? ('H:' + a.x + ',' + Math.min(a.y, b.y)) : ('V:' + Math.min(a.x, b.x) + ',' + a.y);
    return list.find(e => e.key === key) || null;
  }

  function routeLengthText(info){
    return 'L='+info.trace.totalLength+(info.cap!=null?' / '+info.cap:'');
  }
  // 与下方详情共用穿格、格边和对角提示，仅展示途经结构，不推断地形效果。
  function routeStructures(activeTraj){
    const hitTerrainNames = [];
    const seenT = new Set();
    for (const c of activeTraj.trace.intermediate) {
      for (const t of terrainsAt2D(c.x, c.y)) {
        const k = `${t.name}(${c.x},${c.y})`;
        if (!seenT.has(k)) { seenT.add(k); hitTerrainNames.push(k); }
      }
    }
    const tCells = activeTraj.trace.cells || [];
    for (let ci = 1; ci < tCells.length; ci++) {
      const pA = tCells[ci - 1], pB = tCells[ci];
      if (Math.abs(pA.x - pB.x) + Math.abs(pA.y - pB.y) === 1) {
        const ed = edgeBetween2D(pA, pB);
        if (ed && ed.kind !== 'open') {
          const k = `${ed.name}(${pA.x},${pA.y})↔(${pB.x},${pB.y})`;
          if (!seenT.has(k)) { seenT.add(k); hitTerrainNames.push(k); }
        }
      }
    }
    for (const cr of activeTraj.trace.corners) {
      const blockA = terrainsAt2D(cr.sideA.x, cr.sideA.y).length > 0
        || (edgeBetween2D(cr.from, cr.sideA)?.kind && edgeBetween2D(cr.from, cr.sideA).kind !== 'open')
        || (edgeBetween2D(cr.sideA, cr.to)?.kind && edgeBetween2D(cr.sideA, cr.to).kind !== 'open');
      const blockB = terrainsAt2D(cr.sideB.x, cr.sideB.y).length > 0
        || (edgeBetween2D(cr.from, cr.sideB)?.kind && edgeBetween2D(cr.from, cr.sideB).kind !== 'open')
        || (edgeBetween2D(cr.sideB, cr.to)?.kind && edgeBetween2D(cr.sideB, cr.to).kind !== 'open');
      if (blockA && blockB) {
        const k = `斜角双侧受阻(${cr.from.x},${cr.from.y})↗(${cr.to.x},${cr.to.y})`;
        if (!seenT.has(k)) { seenT.add(k); hitTerrainNames.push(k); }
      }
    }
    return hitTerrainNames;
  }

  function renderAxis1D(box, a) {
    box.querySelector('.axis-caption')?.append(pickerSplitToggleButton());
    const [lower, upper] = battle.bounds;
    let start = lower, end = upper;
    if (upper - lower > 40) {
      start = Math.max(lower, Math.min(axisStart ?? (actor()?.position ?? lower) - 10, upper - 40));
      end = start + 40;
      const pager = make('div', 'tools');
      pager.append(
        button('‹', 'text-button', () => { axisStart = start - 35; render(); }),
        make('span', 'small', `显示 ${start}～${end} / ${lower}～${upper}`),
        button('›', 'text-button', () => { axisStart = start + 35; render(); })
      );
      box.append(pager);
    }

    const selectedPoint = a ? (a.entry ? a.entry.state.point : choicePoint(a.slot, a.index)) : null;
    const sourcePoint = a ? (a.entry ? a.entry.origin : origin(a.slot, a.index)) : null;
    const objectState = a ? stateTarget(a.slot, a.index) : null;
    const objectSpec = a ? specFor(a.slot, a.index) : null;
    const objectPositions = a ? positionsForTarget(a.slot, a.index) : null;
    const objectUnit = objectState?.mode === 'unit' ? objectState.unitId : objectSpec?.kind === 'self' ? actorId : null;
    const objectPoint = a ? (objectUnit ? a.positions.get(objectUnit) : choicePoint(a.slot, a.index)) : null;
    const cancellablePoint = point => objectState?.mode === 'point' && objectState.point === point && !(objectSpec?.kind === 'area' && objectSpec.range === 0);
    const allowed = point => a && (a.entry ? landingAllowed(a.entry, point) : canPoint(a.slot, a.index, point));
    const area = a
      ? (a.entry ? { intervals: selectedPoint == null ? [] : [[selectedPoint, selectedPoint]] } : areaFor(a.slot, a.index))
      : null;
    const covered = point => area?.intervals.some(([lo, hi]) => point >= lo && point <= hi);
    const who = actor();
    const modeled = battle.units.map(unit => a ? { ...unit, position: a.positions.get(unit.id) ?? unit.position } : unit);
    const objectArea = objectSpec?.kind === 'area' ? areaFor(a.slot, a.index) : null;
    const affected = objectArea
      ? ActionRules.affectedUnits(battle.units.map(unit => ({ ...unit, position: objectPositions.get(unit.id) })), who, objectSpec, objectArea)
      : a && area
        ? ActionRules.affectedUnits(modeled, who, a.spec, area)
        : [];
    const affectedIds = new Set(affected.map(u => u.id));
    const hasActiveSkillTarget = Boolean(a && objectSpec && !['self', 'manual'].includes(objectSpec.kind));
    const hasActiveLanding = Boolean(a?.entry);
    const canLandAt = point => Boolean(hasActiveLanding && (allowed(point) || a.entry.state.point === point));

    // 一维测距栏：实时采用已规划位移终态坐标，支持 单位/位置格 自由组合 + 再点取消 + 可控单位自动跳转指挥
    const endProjected = stageProjection(null).positions;
    const measurePosOf = u => endProjected.get(u.id) ?? u.position;
    const measureUnits = modeled
      .map(u => ({ ...u, measurePosition: measurePosOf(u) }))
      .filter(u => Number.isSafeInteger(u.measurePosition));
    const controllableByUnitId = new Map(roster().filter(p => p.unitId).map(p => [p.unitId, p]));
    const isCellRef = ref => typeof ref === 'string' && /^@[+-]?\d+$/.test(ref);
    const cellRefOf = p => '@' + p;
    const parseCellPos = ref => { const n = Number(ref.slice(1)); return Number.isSafeInteger(n) ? n : null; };
    const unitOfRef = ref => (ref && !isCellRef(ref) ? measureUnits.find(u => u.id === ref) : null) || null;
    const refValid = ref => !!ref && (isCellRef(ref)
      ? checkPointInBounds(parseCellPos(ref))
      : measureUnits.some(u => u.id === ref));
    const refPos = ref => isCellRef(ref) ? parseCellPos(ref) : (unitOfRef(ref)?.measurePosition ?? null);

    if (actorId && actorId !== pickerLastSyncedActor1D) {
      pickerLastSyncedActor1D = actorId;
      if (measureUnits.some(u => u.id === actorId)) {
        pickerMeasureOrigin1D = actorId;
        if (pickerMeasureTarget1D === actorId) pickerMeasureTarget1D = '';
        pickerMeasureArmed1D = '';
      }
    }
    if (!refValid(pickerMeasureOrigin1D)) {
      pickerMeasureOrigin1D = (actorId && measureUnits.some(u => u.id === actorId))
        ? actorId
        : (measureUnits[0]?.id || '');
    }
    if ((objectUnit || '') !== pickerLastObjectUnit1D) {
      pickerLastObjectUnit1D = objectUnit || '';
      if (objectUnit && objectUnit !== pickerMeasureOrigin1D && measureUnits.some(u => u.id === objectUnit)) {
        pickerMeasureTarget1D = objectUnit;
        pickerMeasureArmed1D = '';
      }
    }
    if (!pickerMeasureArmed1D && (!refValid(pickerMeasureTarget1D) || (measureUnits.length > 1 && pickerMeasureTarget1D === pickerMeasureOrigin1D))) {
      const origFaction = unitOfRef(pickerMeasureOrigin1D)?.faction || who?.faction || null;
      const enemyCand = measureUnits.find(u => u.id !== pickerMeasureOrigin1D && origFaction && u.faction && u.faction !== origFaction);
      const otherCand = measureUnits.find(u => u.id !== pickerMeasureOrigin1D);
      pickerMeasureTarget1D = (enemyCand || otherCand || measureUnits[measureUnits.length - 1])?.id || '';
    }
    if (pickerMeasureArmed1D === 'target' && refValid(pickerMeasureTarget1D) && pickerMeasureTarget1D !== pickerMeasureOrigin1D) {
      pickerMeasureArmed1D = '';
    }

    const measureToolbar = make('div', 'axis-2d-measure-toolbar axis-1d-measure-toolbar');
    const measureSelectors = [];
    const unitOptionText1D = (u, idx) => {
      const movedTag = u.measurePosition !== u.position ? '移后 ' : '位置 ';
      const ctrlTag = idx === 0 && controllableByUnitId.has(u.id) ? ' · 可指挥' : '';
      return `${u.fullName || u.name}（${movedTag}${u.measurePosition}${ctrlTag}）`;
    };
    const syncMeasureSelect1D = idx => {
      const sel = measureSelectors[idx];
      if (!sel) return;
      const ref = idx === 0 ? pickerMeasureOrigin1D : pickerMeasureTarget1D;
      const blank = idx === 0 ? pickerMeasureArmed1D === 'origin' : !!pickerMeasureArmed1D;
      sel.replaceChildren();
      if (blank) {
        const ph = make('option', '', idx === 0 ? '— 点击坐标轴任意单位或位置格设为起点 —' : '— 点击坐标轴任意单位或位置格设为目标 —');
        ph.value = '';
        sel.append(ph);
      }
      if (!blank && isCellRef(ref) && refValid(ref)) {
        const opt = make('option', '', `位置格 ${parseCellPos(ref)}`);
        opt.value = ref;
        opt.dataset.cell = 'true';
        sel.append(opt);
      }
      for (const u of measureUnits) {
        const opt = make('option', '', unitOptionText1D(u, idx));
        opt.value = u.id;
        if (u.faction) opt.dataset.faction = u.faction;
        sel.append(opt);
      }
      sel.value = blank ? '' : ref;
    };
    for (const [idx, title] of [[0, '测距起点'], [1, '测距目标']]) {
      const lbl = make('label', '', title);
      const sel = make('select', 'axis-select ' + (idx === 0 ? 'picker-measure-origin' : 'picker-measure-target'));
      sel.setAttribute('aria-label', `选择${title}（单位或位置格）`);
      lbl.append(sel);
      measureSelectors.push(sel);
      measureToolbar.append(lbl);
      syncMeasureSelect1D(idx);
    }
    if (measureUnits.length) box.append(measureToolbar);

    const readoutRow = make('div', 'axis-readout-row picker-readout-row');
    const readout = make('div', 'axis-readout picker-axis-readout');
    readout.setAttribute('aria-live', 'polite');
    const measureActions = make('div', 'axis-measure-actions');
    const btnPickMode = button('', 'axis-measure-btn axis-measure-mode', () => {
      pickerMeasurePickMode1D = pickerMeasurePickMode1D === 'origin' ? 'target' : 'origin';
      syncPickMode1DUi();
    });
    btnPickMode.title = '切换左键/触屏点击单位或位置格时的作用（右键点击始终直接设为测距起点，可控单位自动切换指挥）';
    const syncPickMode1DUi = () => {
      const isOrig = pickerMeasurePickMode1D === 'origin';
      btnPickMode.dataset.pickMode = pickerMeasurePickMode1D;
      btnPickMode.setAttribute('aria-pressed', String(isOrig));
      btnPickMode.textContent = isOrig ? '点选：设起点' : '点选：设目标';
    };
    syncPickMode1DUi();

    const scroll = make('div', 'axis-scroll');
    const axis = make('div', 'axis');
    scroll.append(axis);
    const cellByPos = new Map();
    const btnByUnitId = new Map();

    const applyOrigin1D = nextOriginId => {
      if (!refValid(nextOriginId)) return false;
      const prevOrigin = pickerMeasureOrigin1D;
      pickerMeasureOrigin1D = nextOriginId;
      if (pickerMeasureArmed1D === 'origin') pickerMeasureTarget1D = '';
      else if (pickerMeasureTarget1D === nextOriginId) pickerMeasureTarget1D = prevOrigin !== nextOriginId && refValid(prevOrigin) ? prevOrigin : '';
      pickerMeasureArmed1D = refValid(pickerMeasureTarget1D) ? '' : 'target';
      const person = isCellRef(nextOriginId) ? null : controllableByUnitId.get(nextOriginId);
      if (person && person.key !== actorKey) {
        pickerLastSyncedActor1D = nextOriginId;
        switchActor(person.key);
        return true;
      }
      updatePickerMeasureUi1D(false);
      return false;
    };
    const cancelMeasure1D = () => {
      pickerMeasureTarget1D = '';
      pickerMeasureArmed1D = 'origin';
      updatePickerMeasureUi1D(false);
    };
    const applyTarget1D = nextTargetId => {
      if (!refValid(nextTargetId)) return;
      if (nextTargetId === pickerMeasureOrigin1D) { cancelMeasure1D(); return; }
      pickerMeasureTarget1D = nextTargetId;
      pickerMeasureArmed1D = '';
      updatePickerMeasureUi1D(true);
    };
    const measureTap1D = (ref, forceOrigin = false) => {
      if (!refValid(ref)) return false;
      if (forceOrigin || pickerMeasurePickMode1D === 'origin' || pickerMeasureArmed1D === 'origin') return applyOrigin1D(ref);
      if (ref === pickerMeasureOrigin1D || (!pickerMeasureArmed1D && ref === pickerMeasureTarget1D)) {
        cancelMeasure1D();
        return false;
      }
      applyTarget1D(ref);
      return false;
    };

    const btnSwapMeasure = button('⇄ 互换', 'axis-measure-btn axis-measure-swap', () => {
      if (pickerMeasureArmed1D) return;
      const prevOrig = pickerMeasureOrigin1D;
      const nextOrig = pickerMeasureTarget1D;
      pickerMeasureTarget1D = prevOrig;
      pickerMeasureOrigin1D = nextOrig;
      pickerMeasureArmed1D = '';
      const person = isCellRef(nextOrig) ? null : controllableByUnitId.get(nextOrig);
      if (person && person.key !== actorKey) {
        pickerLastSyncedActor1D = nextOrig;
        switchActor(person.key);
        return;
      }
      updatePickerMeasureUi1D(true);
    });
    btnSwapMeasure.title = '一键互换测距起点与测距目标（若新起点为可操控角色，将自动切换指挥该角色）';
    btnSwapMeasure.setAttribute('aria-label', '互换测距起点与测距目标');
    measureActions.append(btnPickMode, btnSwapMeasure);
    readoutRow.append(readout, measureActions);
    if (measureUnits.length) box.append(readoutRow);

    const onUnitPick1D = (unit, p) => {
      const now = active();
      if (!now) return;
      const spec = specFor(now.slot, now.index);
      if (spec.kind === 'single') chooseUnit(now.slot, now.index, unit.id, true);
      else choosePoint(now.slot, now.index, p, true);
    };
    const handleUnitClick1D = (event, unit, p, targetAllowed) => {
      event.stopPropagation();
      if (event.shiftKey || pickerMeasurePickMode1D === 'origin') {
        measureTap1D(unit.id, true);
        return;
      }
      if (hasActiveSkillTarget && targetAllowed) {
        if (unit.id !== pickerMeasureOrigin1D) {
          pickerMeasureTarget1D = unit.id;
          pickerMeasureArmed1D = '';
        }
        onUnitPick1D(unit, p);
        return;
      }
      if (hasActiveLanding && canLandAt(p)) {
        axisPointClick(p);
        return;
      }
      measureTap1D(unit.id);
      if (hasActiveLanding) {
        setFeedback('该位置超出当前位移范围或不符合位移距离（已用于测距）。');
      } else if (hasActiveSkillTarget) {
        const eligible = objectSpec.kind !== 'single' || eligibleUnit(unit, objectSpec);
        setFeedback(eligible
          ? '该位置超出当前技能有效距离（已用于测距）。'
          : '该单位不符合当前技能的目标筛选条件（已用于测距）。');
      }
    };
    const handleUnitContextMenu1D = (event, unit) => {
      event.preventDefault();
      event.stopPropagation();
      measureTap1D(unit.id, true);
    };

    for (let p = start; p <= end; p++) {
      const cell = make('div', 'axis-cell');
      cell.dataset.position = String(p);
      cellByPos.set(p, cell);
      if (allowed(p)) cell.classList.add('in-range');
      if (covered(p)) cell.classList.add('covered');
      if (selectedPoint === p) cell.classList.add('is-center');
      if (a?.entry && objectPoint === p && objectSpec?.kind !== 'self') cell.classList.add('is-target');
      if (sourcePoint === p) cell.classList.add('is-origin');
      if (a && !a.entry && sourcePoint !== who?.position && sourcePoint === p) cell.classList.add('is-planned');
      const stayOrigin1D = hasActiveLanding && p === sourcePoint && allowed(p);

      for (const unit of modeled.filter(unit => unit.position === p)) {
        const displayLabel = unit.fullName || unit.name;
        const chosen = objectUnit === unit.id || a?.entry?.unitId === unit.id;
        const cancelUnit = objectState?.mode === 'unit' && objectState.unitId === unit.id;
        const targetAllowed = Boolean(hasActiveSkillTarget && (
          objectSpec.kind === 'single'
            ? cancelUnit || (canPoint(a.slot, a.index, objectPositions.get(unit.id)) && eligibleUnit(unit, objectSpec))
            : cancellablePoint(p) || canPoint(a.slot, a.index, p)
        ));
        const unitInteractive = targetAllowed || canLandAt(p);
        const unitButton = button(displayLabel, 'unit ' + (unit.faction || ''), event => handleUnitClick1D(event, unit, p, targetAllowed));
        unitButton.addEventListener('contextmenu', event => handleUnitContextMenu1D(event, unit));
        unitButton.dataset.unitId = unit.id;
        unitButton.dataset.skillAllowed = String(unitInteractive);
        unitButton.dataset.avatarName = displayLabel;
        unitButton.title = displayLabel + ' · 位置 ' + p + (unit.direction ? ' · ' + (unit.direction > 0 ? '正向' : '负向') : '') + (unit.notes?.length ? ' · ' + unit.notes.join('、') : '');
        if (unit.id === actorId) {
          unitButton.classList.add('is-actor');
          unitButton.title += ' · 行动者';
        }
        if (stayOrigin1D && !targetAllowed) {
          unitButton.title += ' · 点击可保持原地不位移';
        }
        if (unit.direction) {
          const facingEl = make('small', 'facing', unit.direction > 0 ? '→' : '←');
          facingEl.setAttribute('aria-hidden', 'true');
          unitButton.append(facingEl);
        }
        const origBadge = make('span', 'axis-1d-measure-badge is-orig');
        origBadge.dataset.marker = '起';
        origBadge.setAttribute('aria-hidden', 'true');
        origBadge.hidden = true;
        const targBadge = make('span', 'axis-1d-measure-badge is-targ');
        targBadge.dataset.marker = '标';
        targBadge.setAttribute('aria-hidden', 'true');
        targBadge.hidden = true;
        unitButton.append(origBadge, targBadge);
        appendUnitMiniBars(unitButton, unit);
        if ((hasActiveLanding || hasActiveSkillTarget) && !unitInteractive) unitButton.classList.add('is-skill-muted');
        unitButton.setAttribute('aria-pressed', String(chosen));
        if (chosen) unitButton.classList.add('chosen');
        if (affectedIds.has(unit.id)) unitButton.classList.add('affected');
        btnByUnitId.set(unit.id, unitButton);
        cell.append(unitButton);
      }

      const posDisabled = !a || ['self', 'manual'].includes(a.spec.kind) || !(allowed(p) || cancellablePoint(p) || a.entry?.state.point === p);
      const pos = button(String(p), 'position', event => {
        event.stopPropagation();
        if (event.shiftKey || pickerMeasurePickMode1D === 'origin') { measureTap1D(cellRefOf(p), true); return; }
        axisPointClick(p);
      });
      pos.setAttribute('aria-label', '选择位置 ' + p);
      if (stayOrigin1D) pos.title = '选择当前位置 ' + p + '（保持原地不位移）';
      pos.setAttribute('aria-pressed', String(selectedPoint === p));
      pos.disabled = posDisabled;
      cell.addEventListener('click', event => {
        if (event.target.closest('button')) return;
        if (!posDisabled && !(event.shiftKey || pickerMeasurePickMode1D === 'origin')) { axisPointClick(p); return; }
        measureTap1D(cellRefOf(p), event.shiftKey);
      });
      cell.addEventListener('contextmenu', event => {
        if (event.target.closest('.unit')) return;
        event.preventDefault();
        event.stopPropagation();
        measureTap1D(cellRefOf(p), true);
      });
      cell.append(pos);
      axis.append(cell);
    }

    box.append(scroll);
    UnitAvatars.attach(scroll, [window, host]);
    attachAxisVitalsHover(scroll, modeled);

    const distanceTierName1D = d => d === 0 ? '贴身' : d <= 2 ? '近程' : d <= 5 ? '中程' : d <= 10 ? '远程' : '超距';
    function revealTarget1D(posB) {
      if (posB === null || !scroll.clientWidth) return;
      const targetEl = (!isCellRef(pickerMeasureTarget1D) ? btnByUnitId.get(pickerMeasureTarget1D) : null) || cellByPos.get(posB);
      if (!targetEl) return;
      const vp = scroll.getBoundingClientRect();
      const cr = targetEl.getBoundingClientRect();
      const pad = 8;
      if (cr.left < vp.left + pad) scroll.scrollLeft += cr.left - vp.left - pad;
      else if (cr.right > vp.right - pad) scroll.scrollLeft += cr.right - vp.right + pad;
    }

    function updatePickerMeasureUi1D(reveal = false) {
      if (!measureUnits.length) return;
      if (!refValid(pickerMeasureOrigin1D)) pickerMeasureOrigin1D = measureUnits[0].id;
      const originShown = pickerMeasureArmed1D !== 'origin';
      const hasTarget = !pickerMeasureArmed1D && refValid(pickerMeasureTarget1D) && (measureUnits.length <= 1 || pickerMeasureTarget1D !== pickerMeasureOrigin1D);
      const uOrig = originShown ? unitOfRef(pickerMeasureOrigin1D) : null;
      const uTarg = hasTarget ? unitOfRef(pickerMeasureTarget1D) : null;
      const posA = originShown ? refPos(pickerMeasureOrigin1D) : null;
      const posB = hasTarget ? refPos(pickerMeasureTarget1D) : null;
      const mkEndSpan = (u, p) => {
        if (!u) return make('span', 'axis-readout-unit is-cell', `位置格 ${p}`);
        const sp = make('span', 'axis-readout-unit', u.fullName || u.name);
        if (u.faction) sp.dataset.faction = u.faction;
        MCNameBadge.decorate(sp);
        return sp;
      };
      readout.classList.toggle('is-armed', !!pickerMeasureArmed1D);
      if (posA !== null && posB !== null) {
        const dist = Math.abs(posA - posB);
        readout.replaceChildren(
          mkEndSpan(uOrig, posA),
          doc.createTextNode(' → '),
          mkEndSpan(uTarg, posB),
          doc.createTextNode(`：距离 ${dist}（${distanceTierName1D(dist)}）`)
        );
      } else if (posA !== null) {
        readout.replaceChildren(
          doc.createTextNode('起点已设为 '),
          mkEndSpan(uOrig, posA),
          doc.createTextNode(' · 请点击目标单位或位置格测距（再点起点可取消）')
        );
      } else {
        readout.replaceChildren(doc.createTextNode('已取消测距 · 请点击任意单位或位置格设为新测距起点'));
      }
      if (actorId && originShown && pickerMeasureOrigin1D !== actorId) {
        const cmdHint = make('span', 'picker-command-hint', `当前指挥：${actorDisplayName(actorKey, actorName)}`);
        MCNameBadge.decorate(cmdHint);
        readout.append(cmdHint);
      }
      syncMeasureSelect1D(0);
      syncMeasureSelect1D(1);
      measureSelectors.forEach((sel, idx) => {
        const f = (idx === 0 ? uOrig : uTarg)?.faction;
        if (f) sel.dataset.faction = f;
        else delete sel.dataset.faction;
        MCNameBadge.syncSelect?.(sel);
      });
      const origIsCell = originShown && isCellRef(pickerMeasureOrigin1D);
      const targIsCell = hasTarget && isCellRef(pickerMeasureTarget1D);
      for (const [p, cEl] of cellByPos.entries()) {
        cEl.classList.toggle('is-measure-origin-cell', posA !== null && p === posA);
        cEl.classList.toggle('is-measure-target-cell', posB !== null && p === posB);
        cEl.classList.toggle('is-measure-cell-origin', origIsCell && p === posA);
        cEl.classList.toggle('is-measure-cell-target', targIsCell && p === posB);
      }
      const origUnitId = uOrig ? uOrig.id : '';
      const targUnitId = uTarg ? uTarg.id : '';
      for (const [uid, bEl] of btnByUnitId.entries()) {
        const isO = uid === origUnitId, isT = uid === targUnitId;
        bEl.classList.toggle('is-measure-origin', isO);
        bEl.classList.toggle('is-measure-target', isT);
        const ob = bEl.querySelector('.axis-1d-measure-badge.is-orig');
        const tb = bEl.querySelector('.axis-1d-measure-badge.is-targ');
        if (ob) ob.hidden = !isO;
        if (tb) tb.hidden = !(isT && !isO);
      }
      if (reveal && posB !== null) revealTarget1D(posB);
    }

    if (measureSelectors[0]) {
      measureSelectors[0].addEventListener('change', () => {
        const v = measureSelectors[0].value;
        if (v) applyOrigin1D(v);
      });
    }
    if (measureSelectors[1]) {
      measureSelectors[1].addEventListener('change', () => {
        const v = measureSelectors[1].value;
        if (v) applyTarget1D(v);
      });
    }
    measureSelectors.forEach(sel => MCNameBadge.enhanceSelect?.(sel));
    updatePickerMeasureUi1D(false);

    const legend = make('div', 'axis-legend');
    for (const [cls, txt] of [
      ['range-dot', '可选目标 / 落点'],
      ['cover-dot', '形状覆盖区域'],
      ['origin-dot', (a?.entry ? '位移起点' : '施放位置') + (axis.querySelector('.unit.is-actor') ? ' / 行动者' : '')],
    ]) {
      const span = make('span', '');
      span.append(make('i', 'legend-dot ' + cls), doc.createTextNode(txt));
      legend.append(span);
    }
    box.append(legend);

    if (a) {
      let detail = '';
      if (a.entry) {
        const entry = a.entry;
        const stayHint = landingAllowed(entry, entry.origin) ? '（含当前位置保持原地）' : '';
        detail = entry.label + '：从位置 ' + entry.origin + ' ' + (entry.spec.mode === 'maximum' ? '最多' : '固定') + '移动 ' + (entry.spec.distance ?? '待补充') + ' 格。点击高亮点位' + stayHint + '选择落点。';
      } else if (a.spec.kind === 'area' && area && !area.incomplete) {
        detail = `${a.spec.shape}形覆盖：` + (area.intervals.map(([lo, hi]) => lo === hi ? String(lo) : lo + '～' + hi).join(' ∪ ') || '无');
        detail += a.spec.filter === 'environment'
          ? '；作用于环境'
          : '；受影响单位：' + (affected.map(u => (u.fullName || u.name) + (u.eligibility === 'unknown' ? '（阵营待确认）' : '')).join('、') || '无');
      } else if (area?.notes?.length) {
        detail = area.notes.join('；');
      } else {
        detail = '从施放位置 ' + origin(a.slot, a.index) + ' 检查有效距离' + (a.spec.range != null ? ' ' + a.spec.range + giantNote(a.spec) : '（未注明）');
      }
      if (a.entry || origin(a.slot, a.index) !== who?.position) {
        detail += ' 按所选顺序预览，实际位移与行动结果由AI判定。';
      }
      box.append(make('div', 'axis-detail', detail));
    }
  }

  function renderAxis2D(box, a) {
    box.querySelector('.axis-caption')?.append(pickerSplitToggleButton());
    const b2 = battle.bounds;
    const minX = b2.minX, maxX = b2.maxX, minY = b2.minY, maxY = b2.maxY;
    const totalW = maxX - minX + 1, totalH = maxY - minY + 1;
    const MAX_SPAN = 35;
    let viewMinX = minX, viewMaxX = maxX, viewMinY = minY, viewMaxY = maxY;
    const actorCoord = ActionRules.parseCoord2D(actor()?.position);
    if (totalW > MAX_SPAN || totalH > MAX_SPAN) {
      const defX = actorCoord ? actorCoord.x - Math.floor(MAX_SPAN / 2) : minX;
      const defY = actorCoord ? actorCoord.y - Math.floor(MAX_SPAN / 2) : minY;
      const sx = axisStart2D?.x ?? defX;
      const sy = axisStart2D?.y ?? defY;
      if (totalW > MAX_SPAN) {
        viewMinX = Math.max(minX, Math.min(sx, maxX - MAX_SPAN + 1));
        viewMaxX = viewMinX + MAX_SPAN - 1;
      }
      if (totalH > MAX_SPAN) {
        viewMinY = Math.max(minY, Math.min(sy, maxY - MAX_SPAN + 1));
        viewMaxY = viewMinY + MAX_SPAN - 1;
      }
      const pager = make('div', 'tools axis-2d-pager');
      const pan = (dx, dy) => {
        axisStart2D = { x: viewMinX + dx, y: viewMinY + dy };
        if(routePick)resumeRoutePick={holder:route.holder,op:routePick};
        try{render();}finally{resumeRoutePick=null;}
      };
      if (totalW > MAX_SPAN) {
        pager.append(
          button('◀ 西', 'text-button', () => pan(-15, 0)),
          button('东 ▶', 'text-button', () => pan(15, 0))
        );
      }
      if (totalH > MAX_SPAN) {
        pager.append(
          button('▲ 北', 'text-button', () => pan(0, 15)),
          button('南 ▼', 'text-button', () => pan(0, -15))
        );
      }
      pager.append(make('span', 'small', `视窗 [${viewMinX}~${viewMaxX}, ${viewMinY}~${viewMaxY}] / 全场 [${minX}~${maxX}, ${minY}~${maxY}]`));
      box.append(pager);
    }

    const selectedPoint = a ? (a.entry ? a.entry.state.point : choicePoint(a.slot, a.index)) : null;
    const sourcePoint = a ? (a.entry ? a.entry.origin : origin(a.slot, a.index)) : null;
    const objectState = a ? stateTarget(a.slot, a.index) : null;
    const objectSpec = a ? specFor(a.slot, a.index) : null;
    const objectPositions = a ? positionsForTarget(a.slot, a.index) : null;
    const objectUnit = objectState?.mode === 'unit' ? objectState.unitId : objectSpec?.kind === 'self' ? actorId : null;
    const objectPoint = a ? (objectUnit ? a.positions.get(objectUnit) : choicePoint(a.slot, a.index)) : null;
    const cancellablePoint = point => objectState?.mode === 'point' && objectState.point === point && !(objectSpec?.kind === 'area' && objectSpec.range === 0);
    const allowed = point => a && (a.entry ? landingAllowed(a.entry, point) : canPoint(a.slot, a.index, point));
    const area = a
      ? (a.entry
        ? { is2D: true, points: selectedPoint == null ? [] : [selectedPoint], pointSet: new Set(selectedPoint == null ? [] : [selectedPoint]) }
        : areaFor(a.slot, a.index))
      : null;
    const covered = point => !!(area && (area.pointSet ? area.pointSet.has(point) : area.points?.includes(point)));
    const who = actor();
    const modeled = battle.units.map(unit => a ? { ...unit, position: a.positions.get(unit.id) ?? unit.position } : unit);
    const objectArea = objectSpec?.kind === 'area' ? areaFor(a.slot, a.index) : null;
    const affected = objectArea
      ? ActionRules.affectedUnits(battle.units.map(unit => ({ ...unit, position: objectPositions.get(unit.id) })), who, objectSpec, objectArea)
      : a && area
        ? ActionRules.affectedUnits(modeled, who, a.spec, area)
        : [];
    const affectedIds = new Set(affected.map(u => u.id));

    const unitsByCell = new Map();
    for (const u of modeled) {
      const c = ActionRules.parseCoord2D(u.position);
      if (!c) continue;
      const k = ActionRules.key2D(c.x, c.y);
      if (!unitsByCell.has(k)) unitsByCell.set(k, []);
      unitsByCell.get(k).push(u);
    }

    // 测距起点 / 测距目标状态同步（始终采用已规划位移后的实时推演终态坐标，选好 [移动]/[疾跑] 落点即刻看到新距离）
    const endProjected = stageProjection(null).positions;
    const measurePosOf = u => endProjected.get(u.id) ?? u.position;
    const measureUnits = modeled
      .map(u => ({ ...u, measurePosition: measurePosOf(u) }))
      .filter(u => ActionRules.parseCoord2D(u.measurePosition));
    const controllableByUnitId = new Map(roster().filter(p => p.unitId).map(p => [p.unitId, p]));

    // 测距端点既可是单位（值为单位 id），也可是任意坐标格（值为 '@x,y'）
    const isCellRef = ref => typeof ref === 'string' && ref.startsWith('@');
    const cellRefOf = key => '@' + key;
    const unitOfRef = ref => (ref && !isCellRef(ref) ? measureUnits.find(u => u.id === ref) : null) || null;
    const refValid = ref => !!ref && (isCellRef(ref)
      ? !!ActionRules.parseCoord2D(ref.slice(1)) && checkPointInBounds(ref.slice(1))
      : measureUnits.some(u => u.id === ref));
    const refPos = ref => (isCellRef(ref) ? ref.slice(1) : unitOfRef(ref)?.measurePosition ?? null);

    if (actorId && actorId !== pickerLastSyncedActorId) {
      pickerLastSyncedActorId = actorId;
      if (measureUnits.some(u => u.id === actorId)) {
        pickerMeasureOriginId = actorId;
        if (pickerMeasureTargetId === actorId) pickerMeasureTargetId = '';
        pickerMeasureArmed = '';
      }
    }
    if (!refValid(pickerMeasureOriginId)) {
      pickerMeasureOriginId = (actorId && measureUnits.some(u => u.id === actorId))
        ? actorId
        : (measureUnits[0]?.id || '');
    }
    // 仅在技能目标单位“发生变化”时同步为测距目标，避免覆盖玩家手动取消/改选的测距
    if ((objectUnit || '') !== pickerLastObjectUnit) {
      pickerLastObjectUnit = objectUnit || '';
      if (objectUnit && objectUnit !== pickerMeasureOriginId && measureUnits.some(u => u.id === objectUnit)) {
        pickerMeasureTargetId = objectUnit;
        pickerMeasureArmed = '';
      }
    }
    if (!pickerMeasureArmed && (!refValid(pickerMeasureTargetId) || (measureUnits.length > 1 && pickerMeasureTargetId === pickerMeasureOriginId))) {
      const origFaction = unitOfRef(pickerMeasureOriginId)?.faction || who?.faction || null;
      const enemyCand = measureUnits.find(u => u.id !== pickerMeasureOriginId && origFaction && u.faction && u.faction !== origFaction);
      const otherCand = measureUnits.find(u => u.id !== pickerMeasureOriginId);
      pickerMeasureTargetId = (enemyCand || otherCand || measureUnits[measureUnits.length - 1])?.id || '';
    }
    if (pickerMeasureArmed === 'target' && refValid(pickerMeasureTargetId) && pickerMeasureTargetId !== pickerMeasureOriginId) pickerMeasureArmed = '';

    const measureToolbar = make('div', 'axis-2d-measure-toolbar');
    const measureSelectors = [];
    const unitOptionText = (u, idx) => {
      const mc = ActionRules.parseCoord2D(u.measurePosition);
      const movedTag = u.measurePosition !== u.position ? '移后' : '位置';
      const ctrlTag = idx === 0 && controllableByUnitId.has(u.id) ? ' · 可指挥' : '';
      return `${u.fullName || u.name}（${mc ? `${movedTag}(${mc.x}, ${mc.y})` : u.measurePosition}${ctrlTag}）`;
    };
    // 依据当前状态重建下拉：单位选项 + 当前选中的坐标格（若有）+ 待选占位
    const syncMeasureSelect = idx => {
      const sel = measureSelectors[idx];
      if (!sel) return;
      const ref = idx === 0 ? pickerMeasureOriginId : pickerMeasureTargetId;
      const blank = idx === 0 ? pickerMeasureArmed === 'origin' : !!pickerMeasureArmed;
      sel.replaceChildren();
      if (blank) {
        const ph = make('option', '', idx === 0 ? '— 点击地图任意单位或坐标格设为起点 —' : '— 点击地图任意单位或坐标格设为目标 —');
        ph.value = '';
        sel.append(ph);
      }
      if (!blank && isCellRef(ref) && refValid(ref)) {
        const opt = make('option', '', `坐标格${fmtCoord(ref.slice(1))}`);
        opt.value = ref;
        opt.dataset.cell = 'true';
        sel.append(opt);
      }
      for (const u of measureUnits) {
        const opt = make('option', '', unitOptionText(u, idx));
        opt.value = u.id;
        if (u.faction) opt.dataset.faction = u.faction;
        sel.append(opt);
      }
      sel.value = blank ? '' : ref;
    };
    for (const [idx, title] of [[0, '测距起点'], [1, '测距目标']]) {
      const lbl = make('label', '', title);
      const sel = make('select', 'axis-select ' + (idx === 0 ? 'picker-measure-origin' : 'picker-measure-target'));
      sel.setAttribute('aria-label', `选择${title}（单位或坐标格）`);
      lbl.append(sel);
      measureSelectors.push(sel);
      measureToolbar.append(lbl);
      syncMeasureSelect(idx);
    }
    if (measureUnits.length) box.append(measureToolbar);

    const readoutRow = make('div', 'axis-readout-row picker-readout-row');
    const readout = make('div', 'axis-readout picker-axis-readout');
    readout.setAttribute('aria-live', 'polite');
    const measureActions = make('div', 'axis-measure-actions');
    const btnPickMode = button('', 'axis-measure-btn axis-measure-mode', () => {
      pickerMeasurePickMode = pickerMeasurePickMode === 'origin' ? 'target' : 'origin';
      syncPickerPickModeUi();
    });
    btnPickMode.title = '切换左键/触屏点击棋子、坐标格或名册时的作用（右键点击任意单位或坐标格始终直接设为测距起点，可控单位自动切换指挥）';
    const syncPickerPickModeUi = () => {
      const isOrig = pickerMeasurePickMode === 'origin';
      btnPickMode.dataset.pickMode = pickerMeasurePickMode;
      btnPickMode.setAttribute('aria-pressed', String(isOrig));
      btnPickMode.textContent = isOrig ? '点选：设起点' : '点选：设目标';
    };
    syncPickerPickModeUi();

    // 设起点：若新起点恰为当前目标则与旧起点互换；取消测距后设起点则等待下一次点击设目标；可控单位自动切换指挥
    const applyPickerMeasureOrigin = nextOriginId => {
      if (!refValid(nextOriginId)) return false;
      const prevOrigin = pickerMeasureOriginId;
      pickerMeasureOriginId = nextOriginId;
      if (pickerMeasureArmed === 'origin') pickerMeasureTargetId = '';
      else if (pickerMeasureTargetId === nextOriginId) pickerMeasureTargetId = prevOrigin !== nextOriginId && refValid(prevOrigin) ? prevOrigin : '';
      pickerMeasureArmed = refValid(pickerMeasureTargetId) ? '' : 'target';
      const person = isCellRef(nextOriginId) ? null : controllableByUnitId.get(nextOriginId);
      if (person && person.key !== actorKey) {
        pickerLastSyncedActorId = nextOriginId;
        switchActor(person.key);
        return true;
      }
      updatePickerMeasureUi();
      return false;
    };
    const applyPickerMeasureTarget = nextTargetId => {
      if (!refValid(nextTargetId)) return;
      if (nextTargetId === pickerMeasureOriginId) { cancelPickerMeasure(); return; }
      pickerMeasureTargetId = nextTargetId;
      pickerMeasureArmed = '';
      updatePickerMeasureUi(true);
    };
    // 取消测距（不测无意义的 0 距离），下一次点击设为新起点
    const cancelPickerMeasure = () => {
      pickerMeasureTargetId = '';
      pickerMeasureArmed = 'origin';
      updatePickerMeasureUi();
    };
    // 单指闭环：点新位置 = 改目标；再点当前目标/起点（含双击）= 取消测距；取消后下一次点击 = 设起点，再下一次 = 设目标
    const measureTap = (ref, forceOrigin = false) => {
      if (!refValid(ref)) return false;
      if (forceOrigin || pickerMeasurePickMode === 'origin' || pickerMeasureArmed === 'origin') return applyPickerMeasureOrigin(ref);
      if (ref === pickerMeasureOriginId || (!pickerMeasureArmed && ref === pickerMeasureTargetId)) {
        cancelPickerMeasure();
        return false;
      }
      applyPickerMeasureTarget(ref);
      return false;
    };

    const btnSwapMeasure = button('⇄ 互换', 'axis-measure-btn axis-measure-swap', () => {
      if (pickerMeasureArmed) return;
      const prevOrig = pickerMeasureOriginId;
      const nextOrig = pickerMeasureTargetId;
      pickerMeasureTargetId = prevOrig;
      pickerMeasureOriginId = nextOrig;
      pickerMeasureArmed = '';
      const person = isCellRef(nextOrig) ? null : controllableByUnitId.get(nextOrig);
      if (person && person.key !== actorKey) {
        pickerLastSyncedActorId = nextOrig;
        switchActor(person.key);
        return;
      }
      updatePickerMeasureUi(true);
    });
    btnSwapMeasure.title = '一键互换测距起点与测距目标（若新起点为可操控角色，将自动切换指挥该角色）';
    btnSwapMeasure.setAttribute('aria-label', '互换测距起点与测距目标');
    measureActions.append(btnPickMode, btnSwapMeasure);
    readoutRow.append(readout, measureActions);
    if (measureUnits.length) box.append(readoutRow);

    const headBar = make('div', 'axis-2d-headbar');
    const HINT_INACTIVE = '点击地图激活滚轮缩放（或 Ctrl+滚轮）· 按住拖动 · 右键设起点/切人';
    const HINT_ACTIVE = '滚轮缩放已激活（移出地图恢复翻页）· 按住拖动 · 右键设起点/切人';
    const scrollHint = make('div', 'axis-scroll-hint', pickerWheelActive2D ? HINT_ACTIVE : HINT_INACTIVE);
    headBar.append(scrollHint);

    const cols = viewMaxX - viewMinX + 1;
    const rows = Math.max(1, viewMaxY - viewMinY + 1);
    const scroll = make('div', 'axis-scroll is-2d-scroll axis-2d-viewport' + (pickerWheelActive2D ? ' is-wheel-active' : ''));
    scroll.dataset.wheelActive = String(pickerWheelActive2D);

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
    const setPickerWheelActive = flag => {
      const next = Boolean(flag);
      pickerWheelActive2D = next;
      scroll.classList.toggle('is-wheel-active', next);
      scroll.dataset.wheelActive = String(next);
      scrollHint.textContent = next ? HINT_ACTIVE : HINT_INACTIVE;
    };
    const btnZoomIn = button('+', 'axis-2d-hud-btn', () => { setPickerWheelActive(true); zoomAt(zoom * 1.22, stageW / 2, stageH / 2); });
    btnZoomIn.dataset.zoomAct = 'in';
    btnZoomIn.title = '放大战场地图';
    btnZoomIn.setAttribute('aria-label', '放大战场地图');
    const btnZoomReset = button('100%', 'axis-2d-hud-reset', () => { setPickerWheelActive(true); resetCamera(); });
    btnZoomReset.dataset.zoomAct = 'reset';
    btnZoomReset.title = '复位地图缩放与居中视角';
    btnZoomReset.setAttribute('aria-label', '复位地图缩放与居中视角');
    const btnZoomOut = button('−', 'axis-2d-hud-btn', () => { setPickerWheelActive(true); zoomAt(zoom / 1.22, stageW / 2, stageH / 2); });
    btnZoomOut.dataset.zoomAct = 'out';
    btnZoomOut.title = '缩小战场地图';
    btnZoomOut.setAttribute('aria-label', '缩小战场地图');
    hud.append(btnZoomIn, btnZoomReset, btnZoomOut);
    headBar.append(hud);

    const monogramById = (() => {
      const charsList = modeled.map(u => Array.from(String(u.name || u.fullName || '?').replace(/[（(][^）)]*[）)]/g, '').trim()));
      const byFirst = new Map();
      charsList.forEach((arr, idx) => {
        const c0 = arr[0] || '?';
        if (!byFirst.has(c0)) byFirst.set(c0, []);
        byFirst.get(c0).push({ arr, idx });
      });
      const map = new Map();
      for (const [c0, group] of byFirst.entries()) {
        if (group.length === 1) { map.set(modeled[group[0].idx].id, c0); continue; }
        group.forEach((item, gi) => {
          let diff = '';
          for (let pos = item.arr.length - 1; pos >= 1; pos--) {
            const ch = item.arr[pos];
            if (/[·・\-_\s]/.test(ch)) continue;
            if (group.every((other, oi) => oi === gi || other.arr[pos] !== ch)) { diff = ch; break; }
          }
          map.set(modeled[item.idx].id, c0 + (diff || String(gi + 1)));
        });
      }
      return map;
    })();

    const svgNS = 'http://www.w3.org/2000/svg';
    const vectorSvg = doc.createElementNS(svgNS, 'svg');
    vectorSvg.setAttribute('class', 'axis-2d-vector');
    vectorSvg.setAttribute('aria-hidden', 'true');
    grid.append(vectorSvg);
    // 距离胶囊单独置于顶层 SVG，避免被棋子遮挡
    const labelSvg = doc.createElementNS(svgNS, 'svg');
    labelSvg.setAttribute('class', 'axis-2d-vector axis-2d-vector-labels');
    labelSvg.setAttribute('aria-hidden', 'true');
    grid.append(labelSvg);

    const cellByKey = new Map();
    const btnByUnitId = new Map();
    const rosterChips = [];
    let suppressClickUntil = 0;
    const route=routeForMap(a),activeTraj=route?.info;
    const editingRoute=!!route?.editable;
    let ignoreHandleClick=false;
    let routeDrag=null, routePick=null, routeAim=null, routePreview=null;
    const trajCellSet = new Set((activeTraj?.trace?.intermediate || []).map(c => ActionRules.key2D(c.x, c.y)));
    const trajWpSet = new Set(activeTraj?.mode === 'free' ? (activeTraj.waypoints || []) : []);
    const hasActiveSkillTarget = Boolean(a && objectSpec && !['self', 'manual'].includes(objectSpec.kind));
    const hasActiveLanding = Boolean(a?.entry);
    const canLandAt = key => Boolean(hasActiveLanding && (allowed(key) || a.entry.state.point === key));
    const canPickUnit = (unit, key) => Boolean(hasActiveSkillTarget && (
      objectSpec.kind === 'single'
        ? objectUnit === unit.id || (canPoint(a.slot, a.index, objectPositions.get(unit.id)) && eligibleUnit(unit, objectSpec))
        : cancellablePoint(key) || canPoint(a.slot, a.index, key)
    ));
    const onUnitPick = (unit, key) => {
      const now = active();
      if (!now) return;
      const spec = specFor(now.slot, now.index);
      if (spec.kind === 'single') chooseUnit(now.slot, now.index, unit.id, true);
      else choosePoint(now.slot, now.index, key, true);
    };
    const handleUnitClick2D = (event, unit, key, targetAllowed, fromGrid = true) => {
      event.stopPropagation();
      if (Date.now() < suppressClickUntil) return;
      if (event.shiftKey || pickerMeasurePickMode === 'origin') {
        measureTap(unit.id, true);
        return;
      }
      // 正在选位移落点时，点击二维棋盘上的任意落点格（含行动者自身所在格与有单位占据的格）直接选为该格落点
      if (fromGrid && hasActiveLanding) {
        if (canLandAt(key)) {
          axisPointClick(key);
          return;
        }
        measureTap(unit.id);
        setFeedback('该位置超出当前位移范围或不符合位移距离（已用于测距）。');
        return;
      }
      // 正在为技能选目标且该单位可选：技能选点优先（同步把测距目标设为该单位）
      if (hasActiveSkillTarget && targetAllowed) {
        if (unit.id !== pickerMeasureOriginId) {
          pickerMeasureTargetId = unit.id;
          pickerMeasureArmed = '';
        }
        onUnitPick(unit, key);
        return;
      }
      if (hasActiveLanding && canLandAt(key)) {
        axisPointClick(key);
        return;
      }
      measureTap(unit.id);
      if (hasActiveLanding) {
        setFeedback('该位置超出当前位移范围或不符合位移距离（已用于测距）。');
      } else if (hasActiveSkillTarget) {
        const eligible = objectSpec.kind !== 'single' || eligibleUnit(unit, objectSpec);
        setFeedback(eligible
          ? '该位置超出当前技能有效距离（已用于测距）。'
          : '该单位不符合当前技能的目标筛选条件（已用于测距）。');
      }
    };
    const handleUnitContextMenu2D = (event, unit) => {
      event.preventDefault();
      event.stopPropagation();
      if (Date.now() < suppressClickUntil) return;
      measureTap(unit.id, true);
    };

    // Y 从上到下递减（上方为北 +Y，右侧为东 +X）
    for (let y = viewMaxY; y >= viewMinY; y--) {
      const yLabel = make('div', 'axis-2d-ruler-y', String(y));
      yLabel.title = `Y = ${y}`;
      yRulerTrack.append(yLabel);

      for (let x = viewMinX; x <= viewMaxX; x++) {
        const key = ActionRules.key2D(x, y);
        const cellUnits = unitsByCell.get(key) || [];
        const cell = make('div', 'axis-cell axis-cell-2d' + (((x + y) & 1) ? ' is-alt' : ''));
        cell.dataset.position = key;
        if (cellUnits.length) cell.classList.add('has-unit');
        const terrains = terrainsAt2D(x, y);
        if (terrains.length) {
          cell.classList.add('has-terrain');
          if (terrains.some(t => /(?:界外|空缺|去掉)/.test(t.name))) cell.classList.add('is-void-terrain');
        }
        if (allowed(key)) cell.classList.add('in-range');
        if (covered(key)) cell.classList.add('covered');
        if (trajCellSet.has(key)) cell.classList.add(activeTraj?.over ? 'is-traj-over' : 'is-traj-cell');
        if (trajWpSet.has(key)) cell.classList.add(activeTraj?.over ? 'is-traj-over' : 'is-traj-waypoint');
        if (selectedPoint === key) cell.classList.add('is-center');
        if (a?.entry && objectPoint === key && objectSpec?.kind !== 'self') cell.classList.add('is-target');
        if (sourcePoint === key) cell.classList.add('is-origin');
        if (a && !a.entry && sourcePoint !== who?.position && sourcePoint === key) cell.classList.add('is-planned');
        const stayOrigin2D = hasActiveLanding && key === sourcePoint && allowed(key);
        const cellTip = `位置(${x}, ${y})` + (terrains.length ? ' · ' + terrains.map(t => t.effect ? `${t.name}：${t.effect}` : t.name).join('；') : '') + (stayOrigin2D ? ' · 点击可保持原地不位移' : '');
        cell.title = cellTip;
        cellByKey.set(key, cell);

        if (terrains.length) {
          const tWrap = make('div', 'axis-2d-terrains');
          for (const t of terrains) {
            const tChip = make('span', 'axis-terrain-chip', t.name);
            tChip.title = t.effect ? `${t.name}：${t.effect}` : t.name;
            tWrap.append(tChip);
          }
          cell.append(tWrap);
        }

        if (cellUnits.length) {
          const stack = make('div', 'axis-2d-units');
          const subK = Math.ceil(Math.sqrt(cellUnits.length));
          stack.dataset.subgrid = String(subK);
          if (subK >= 3) stack.classList.add('is-dense');
          stack.style.setProperty('--sub-k', String(subK));
          const cellLandable = canLandAt(key);
          for (const unit of cellUnits) {
            const displayLabel = unit.fullName || unit.name;
            const chosen = objectUnit === unit.id || a?.entry?.unitId === unit.id;
            const targetAllowed = canPickUnit(unit, key);
            const gridUnitAllowed = hasActiveLanding ? cellLandable : targetAllowed;
            const unitButton = button('', 'unit ' + (unit.faction || ''), event => handleUnitClick2D(event, unit, key, targetAllowed, true));
            unitButton.addEventListener('contextmenu', event => handleUnitContextMenu2D(event, unit));
            unitButton.dataset.unitId = unit.id;
            unitButton.dataset.skillAllowed = String(gridUnitAllowed);
            unitButton.dataset.avatarName = displayLabel;
            unitButton.dataset.avatarBefore = '.unit-2d-name';
            unitButton.setAttribute('aria-label', displayLabel);

            const origBadge = make('span', 'axis-2d-measure-badge is-orig');
            origBadge.dataset.marker = '起';
            origBadge.setAttribute('aria-hidden', 'true');
            origBadge.hidden = true;
            const targBadge = make('span', 'axis-2d-measure-badge is-targ');
            targBadge.dataset.marker = '标';
            targBadge.setAttribute('aria-hidden', 'true');
            targBadge.hidden = true;
            unitButton.append(origBadge, targBadge);

            const monogramText = monogramById.get(unit.id) || '?';
            const monogram = make('span', 'axis-2d-monogram');
            monogram.dataset.monogram = monogramText;
            if (Array.from(monogramText).length >= 2) monogram.dataset.len = '2';
            monogram.setAttribute('aria-hidden', 'true');
            unitButton.append(monogram);

            const nameEl = make('span', 'unit-2d-name', displayLabel);
            unitButton.append(nameEl);

            const fWord = fmtFacingWord(unit.direction);
            unitButton.title = `${displayLabel} · 位置(${x}, ${y})${fWord ? ' · 面向' + fWord : ''}${unit.notes?.length ? ' · ' + unit.notes.join('、') : ''}`;
            if (unit.id === actorId) {
              unitButton.classList.add('is-actor');
              unitButton.title += ' · 行动者';
            }
            if (stayOrigin2D) {
              unitButton.title += ' · 点击可保持原地不位移';
            }
            const arrow = fmtFacingArrow(unit.direction);
            if (arrow) {
              const facingEl = make('small', 'facing', arrow);
              facingEl.setAttribute('aria-hidden', 'true');
              unitButton.append(facingEl);
            }
            appendUnitMiniBars(unitButton, unit);
            if ((hasActiveLanding || hasActiveSkillTarget) && !gridUnitAllowed) unitButton.classList.add('is-skill-muted');
            unitButton.setAttribute('aria-pressed', String(chosen));
            if (chosen) unitButton.classList.add('chosen');
            if (affectedIds.has(unit.id)) unitButton.classList.add('affected');
            btnByUnitId.set(unit.id, unitButton);
            stack.append(unitButton);
          }
          cell.append(stack);
        }

        const posDisabled = !a || ['self', 'manual'].includes(a.spec.kind) || !(allowed(key) || cancellablePoint(key) || a.entry?.state.point === key);
        const pos = button('', 'position', event => {
          event.stopPropagation();
          if (Date.now() < suppressClickUntil) return;
          if (event.shiftKey || pickerMeasurePickMode === 'origin') { measureTap(cellRefOf(key), true); return; }
          axisPointClick(key);
        });
        pos.setAttribute('aria-label', `选择位置(${x}, ${y})`);
        pos.title = cellTip;
        pos.setAttribute('aria-pressed', String(selectedPoint === key));
        pos.disabled = posDisabled;
        if (!posDisabled) cell.classList.add('is-clickable-cell');
        // 空闲/超出技能范围的坐标格：左键点选用于测距（单位↔格点、格点↔格点），右键直接设为测距起点
        cell.addEventListener('click', event => {
          if (Date.now() < suppressClickUntil) return;
          if (event.target.closest('button')) return;
          if (!posDisabled && !(event.shiftKey || pickerMeasurePickMode === 'origin')) { axisPointClick(key); return; }
          measureTap(cellRefOf(key), event.shiftKey);
        });
        cell.addEventListener('contextmenu', event => {
          if (event.target.closest('.unit')) return;
          event.preventDefault();
          event.stopPropagation();
          if (Date.now() < suppressClickUntil) return;
          measureTap(cellRefOf(key), true);
        });
        cell.append(pos);
        grid.append(cell);
      }
    }

    if (Array.isArray(battle?.edges) && battle.edges.length) {
      const appendEdgeTip = (cEl, sideWord, e) => {
        if (!cEl) return;
        const desc = sideWord + '格边·' + e.name + (e.effect ? '（' + e.effect + '）' : '');
        if (!String(cEl.title || '').includes(desc)) cEl.title = (cEl.title ? cEl.title + ' · ' : '') + desc;
      };
      for (const e of battle.edges) {
        const kindCls = ' is-' + (e.kind || 'wall');
        if (e.orient === 'h') {
          const sCell = cellByKey.get(ActionRules.key2D(e.x, e.y));
          const nCell = cellByKey.get(ActionRules.key2D(e.x, e.y + 1));
          appendEdgeTip(sCell, '北侧', e); appendEdgeTip(nCell, '南侧', e);
          if (sCell) sCell.append(make('span', 'axis-edge-bar is-n' + kindCls));
          else if (nCell) nCell.append(make('span', 'axis-edge-bar is-s' + kindCls));
        } else {
          const wCell = cellByKey.get(ActionRules.key2D(e.x, e.y));
          const eCell = cellByKey.get(ActionRules.key2D(e.x + 1, e.y));
          appendEdgeTip(wCell, '东侧', e); appendEdgeTip(eCell, '西侧', e);
          if (wCell) wCell.append(make('span', 'axis-edge-bar is-e' + kindCls));
          else if (eCell) eCell.append(make('span', 'axis-edge-bar is-w' + kindCls));
        }
      }
    }

    // 底部 X 轴标尺
    for (let x = viewMinX; x <= viewMaxX; x++) {
      const xLabel = make('div', 'axis-2d-ruler-x', String(x));
      xLabel.title = `X = ${x}`;
      xRulerTrack.append(xLabel);
    }
    const corner = make('div', 'axis-2d-corner', 'Y\\X');
    corner.setAttribute('aria-hidden', 'true');
    // 路线按线段下标插入。预览和手势只存在于本次渲染，松手或点格才改草稿。
    const routeLine=doc.createElementNS(svgNS,'polyline');
    const handles=make('div','traj-handles'), toolbar=make('div','traj-toolbar');
    const dragReadout=make('div','traj-drag-readout');
    dragReadout.hidden=true;
    const lengthPill=make('span','traj-length traj-cap-pill');
    const routeStatus=make('span','traj-status'), routeHint=make('span','traj-hint');
    const actions=make('div','traj-actions');
    const history=editingRoute?routeHistoryFor(route.holder,activeTraj):[];
    const undo=button('撤销','traj-btn traj-undo',()=>{if(history.length)commitRoute(history.pop(),false);});
    const reset=button('恢复直线','traj-btn traj-reset',()=>commitRoute([]));
    const cancel=button('取消','traj-btn traj-cancel',()=>cancelRouteGesture?.());
    const segments=make('select','traj-segments');
    const regularHint='拖动＋或点＋再点格 · 拖动编号调整，点编号删除';
    let shortOp=null;
    const addShort=button('＋加点','traj-btn traj-add-short',()=>{if(shortOp)startPick(shortOp);});
    addShort.hidden=true;
    const handleList=[];
    const pointList=editingRoute?[activeTraj.from,...activeTraj.waypoints,activeTraj.to]:[];
    let coordEditor=null;
    if(route?.switchable){
      const switcher=make('select','traj-switch');
      switcher.setAttribute('aria-label','选择投送或位移');
      if(route.hasCast)option(switcher,'','目标'+(a.index+1)+' · 投送');
      route.related.forEach((m,i)=>option(switcher,m.key,'位移'+(i+1)+' · '+m.label+segmentLabel(m.base)+(m.state.point?'':'（待选落点）')));
      switcher.value=a.entry?.key||'';
      switcher.addEventListener('change',()=>{
        setTargetFocus({slot:a.slot,index:a.index,...(switcher.value?{moveKey:switcher.value}:{})});
        render();
      });
      toolbar.append(switcher);
    }
    if(editingRoute){
      routeLine.setAttribute('class','traj-route-svg');
      routeLine.setAttribute('fill','none');
      routeLine.setAttribute('stroke-width','2.6');
      routeLine.setAttribute('stroke-linecap','round');
      routeLine.setAttribute('stroke-linejoin','round');
      routeLine.setAttribute('vector-effect','non-scaling-stroke');
      scrollHint.hidden=true;
      headBar.prepend(routeHint);
      grid.append(handles);
      stage.append(dragReadout);
      if(!route.switchable)toolbar.append(make('span','traj-title',route.showCast?'自由轨迹':'位移轨迹'));
      if(route.showCast&&a.entry)toolbar.append(make('span','traj-title','投送'));
      lengthPill.title='当前轨迹总长 / 上限';
      cancel.hidden=true;
      actions.append(undo,reset,cancel);
      routeStatus.setAttribute('aria-live','polite');
      const foot=make('div','traj-foot');
      const manual=button('手填坐标','traj-manual',()=>{
        if(coordEditor){closeCoordEditor();return;}
        // 从地图的加号进入时，沿用已经选中的线段。
        const requested=routePick;
        cancelRouteGesture?.();
        openCoordEditor(manual,requested);
      });
      manual.setAttribute('aria-expanded','false');
      foot.append(routeStatus,manual);
      toolbar.append(lengthPill,actions,foot);
      segments.hidden=true;
      segments.setAttribute('aria-label','选择要调整的线段或折点');
      segments.addEventListener('change',()=>{
        const value=segments.value;if(!value)return;
        segments.value='';
        const remove=value.startsWith('delete:');
        const item=handleList[Number(remove?value.slice(7):value)];
        if(!item)return;
        if(remove)removeRoutePoint(item.index);
        else startPick(item);
      });
      actions.prepend(addShort,segments);
      for(let i=0;i<pointList.length-1;i++){
        if(i>0)makeHandle('point',i-1,'折点 '+i+' '+fmtCoord(pointList[i])+'，拖动调整，点击删除');
        makeHandle('add',i,'第 '+(i+1)+' 段添加折点，拖动或点一下再点格');
      }
      cancelRouteGesture=()=>{
        if(coordEditor&&!routeDrag){closeCoordEditor();return true;}
        if(!routePick&&!routeDrag)return false;
        const drag=routeDrag;
        routePick=routeDrag=null;
        if(drag?.node.hasPointerCapture(drag.id))drag.node.releasePointerCapture(drag.id);
        if(stage.isConnected)previewRoute(null,null);
        return true;
      };
      if(resumeRoutePick?.holder===route.holder)routePick=resumeRoutePick.op;
      updateRouteBar(activeTraj);
      stage.addEventListener('pointermove',ev=>{
        if(routePick&&ev.pointerType!=='touch'&&!ev.buttons)previewRoute(routePick,routeKeyAt(ev));
      });
      stage.addEventListener('pointerleave',()=>{if(routePick)previewRoute(null,null);});
    }
    box.append(headBar);
    scroll.append(yRulerBox, stage, xRulerBox, corner);
    box.append(scroll);
    if(toolbar.childNodes.length)box.append(toolbar);

    function updateRouteBar(info,notice=''){
      const picking=!!routePick, dragging=!!routeDrag?.moved;
      stage.classList.toggle('is-traj-pick',picking);
      stage.classList.toggle('is-traj-drag',dragging);
      if(!dragging)dragReadout.hidden=true;
      handles.inert=picking;
      routeHint.textContent=picking?'点格放置折点 · 拖动空白平移地图':dragging?'松手放置，拖出地图取消':idleRouteHint();
      lengthPill.textContent=routeLengthText(info);
      lengthPill.classList.toggle('is-over',info.over);
      undo.disabled=!history.length;reset.disabled=!activeTraj.waypoints.length;
      cancel.hidden=!picking;
      showRouteActions();
      const messages=[];
      if(notice)messages.push(notice);
      if(routeAim)messages.push('折点 '+fmtCoord(routeAim));
      if(info.over)messages.push('超出上限 '+(info.trace.totalLength-info.cap));
      const hits=routeStructures(info);
      if(hits.length)messages.push('途经 '+hits.slice(0,2).join('、')+(hits.length>2?' 等':''));
      if(!messages.length)messages.push(info.waypoints.length?info.waypoints.length+' 个折点':'直线');
      routeStatus.classList.toggle('is-over',info.over);
      routeStatus.textContent=messages.join(' · ');
      routeStatus.title=hits.join('、');
    }

    function commitRoute(next,remember=true){
      if(!stage.isConnected||!open||!next)return;
      if(remember){
        history.push(activeTraj.waypoints.slice());
        if(history.length>40)history.shift();
      }
      route.holder.waypoints=next;
      if(selection[a.slot]?.editing&&!compose(false,a.slot).errors.length)selection[a.slot].editing=false;
      setFeedback((route.showCast?'投送':'位移')+(next.length?'路线已调整，'+next.length+' 个折点。':'已恢复直线。'));
      render();
    }

    function startPick(op){
      closeCoordEditor();
      hideVitalsPopover();closeCellChooser();
      routePick={kind:op.kind,index:op.index};
      previewRoute(null,null);
    }

    function closeCoordEditor(){
      if(!coordEditor)return;
      const {editor,toggle}=coordEditor;
      coordEditor=null;
      editor.remove();
      toggle.textContent='手填坐标';
      toggle.setAttribute('aria-expanded','false');
      updateRouteBar(activeTraj);
    }

    // 只收两个明确的整数。坐标草稿不进入行动计划，点应用后与地图共用同一条提交路径。
    function openCoordEditor(toggle,requested){
      const editor=make('div','traj-coord-editor');
      coordEditor={editor,toggle};
      toggle.setAttribute('aria-expanded','true');
      toggle.textContent='取消手填';
      const mode=make('select','traj-coord-mode');
      mode.setAttribute('aria-label','添加或修改途经折点');
      for(const [id,item] of handleList.entries()){
        const i=item.index;
        const label=item.kind==='point'?'修改折点 '+(i+1)+' · '+fmtCoord(pointList[i+1])
          :'第 '+(i+1)+' 段加点 · '+fmtCoord(pointList[i])+' → '+fmtCoord(pointList[i+1]);
        option(mode,String(id),label);
      }
      const selected=requested?handleList.findIndex(o=>o.kind===requested.kind&&o.index===requested.index):-1;
      mode.selectedIndex=selected<0?handleList.length-1:selected;
      mode.hidden=handleList.length===1;
      const fields=make('div','traj-coord-fields');
      editor.append(mode,fields);
      const field=(axis,min,max)=>{
        const label=make('label','',axis);
        const input=make('input','traj-coord-'+axis.toLowerCase());
        input.type='text';input.inputMode=min<0?'text':'numeric';
        input.autocomplete='off';input.spellcheck=false;
        input.setAttribute('aria-label','途经折点 '+axis+' 坐标');
        input.placeholder=min+'～'+max;
        input.setAttribute('aria-description','可填整数 '+input.placeholder);
        label.append(input);fields.append(label);
        return input;
      };
      const x=field('X',minX,maxX),y=field('Y',minY,maxY);
      x.enterKeyHint='next';y.enterKeyHint='done';
      const applyBtn=button('添加','traj-btn traj-coord-apply',apply);
      const hint=make('div','traj-input-status');
      hint.setAttribute('role','status');
      fields.append(applyBtn);editor.append(hint);toolbar.append(editor);
      const chosen=()=>handleList[mode.selectedIndex];
      const parse=input=>{
        const raw=input.value.trim();
        return /^[+-]?[0-9]+$/.test(raw)&&Number.isSafeInteger(Number(raw))?Number(raw):null;
      };
      function fieldError(input,axis,value,min,max){
        const raw=input.value.trim();
        let message='';
        if(raw&&raw!=='+'&&!(min<0&&raw==='-')){
          if(value===null)message=axis+' 坐标请填整数';
          else if(value<min||value>max)message=axis+' 坐标超出范围，请填 '+input.placeholder;
        }
        input.setAttribute('aria-invalid',String(!!message));
        return message;
      }
      function check(){
        const op=chosen(),nx=parse(x),ny=parse(y);
        const errors=[fieldError(x,'X',nx,minX,maxX),fieldError(y,'Y',ny,minY,maxY)].filter(Boolean);
        const key=errors.length||nx===null||ny===null?null:ActionRules.key2D(nx,ny);
        const next=key&&candidateRoute(op,key);
        const unchanged=op.kind==='point'&&key===activeTraj.waypoints[op.index];
        let message=errors.join(' · ');
        if(key&&!next){
          message=key===activeTraj.from||key===activeTraj.to?'折点不能与起点或终点重合。':'折点不能与相邻折点重合。';
        }else if(next?.over&&!unchanged){
          message='预计 '+routeLengthText(next)+' · 超出上限 '+(next.trace.totalLength-next.cap)+'，调整后才能提交行动';
        }
        // 正常输入只复用地图已有的路径长度与途经提示，不另占一行。
        const preview=next&&!unchanged&&!next.over;
        updateRouteBar(preview?next:activeTraj);
        if(preview)lengthPill.textContent='预计 '+routeLengthText(next);
        hint.textContent=message;hint.hidden=!message;hint.classList.toggle('is-error',!!message);
        applyBtn.disabled=!next||unchanged;
        return applyBtn.disabled?null:key;
      }
      function apply(){
        const key=check();
        if(key)placePoint(chosen(),key);
      }
      function loadFields(){
        const op=chosen();
        const p=op.kind==='point'?ActionRules.parseCoord2D(activeTraj.waypoints[op.index]):null;
        x.value=p?String(p.x):'';y.value=p?String(p.y):'';
        applyBtn.textContent=p?'修改':'添加';
        check();
      }
      mode.addEventListener('change',loadFields);
      for(const input of [x,y]){
        input.addEventListener('input',check);
        input.addEventListener('keydown',ev=>{
          if(ev.key!=='Enter'||ev.isComposing)return;
          ev.preventDefault();ev.stopPropagation();
          if(input===x){y.focus();y.select();}else apply();
        });
      }
      loadFields();
      x.focus({preventScroll:true});x.select();
      editor.scrollIntoView({block:'nearest',inline:'nearest'});
    }

    function candidateRoute(op,key){
      if(!op||!inBounds(key)||key===activeTraj.from||key===activeTraj.to)return null;
      const waypoints=activeTraj.waypoints.slice();
      waypoints.splice(op.index,op.kind==='point'?1:0,key);
      if(waypoints[op.index-1]===key||waypoints[op.index+1]===key)return null;
      const points=[activeTraj.from,...waypoints,activeTraj.to];
      const trace=ActionRules.tracePath2D(points);
      return {...activeTraj,waypoints,points,trace,over:activeTraj.cap!=null&&trace.totalLength>activeTraj.cap};
    }
    function placePoint(op,key){
      const next=candidateRoute(op,key);
      if(!next){
        previewRoute(null,null,key?'请避开起点、终点和相邻折点':'');
        return;
      }
      if(op.kind==='point'&&activeTraj.waypoints[op.index]===key){
        routePick=null;previewRoute(null,null);return;
      }
      commitRoute(next.waypoints);
    }
    function previewRoute(op,key,notice=''){
      if(key&&key===routeAim&&routePreview)return;
      cellByKey.get(routeAim)?.classList.remove('is-traj-aim');
      routePreview=candidateRoute(op,key);
      routeAim=routePreview?key:null;
      cellByKey.get(routeAim)?.classList.add('is-traj-aim');
      const info=routePreview||activeTraj;
      updateRouteBar(info,notice);
      drawRoute(info);
      const crossed=new Set(info.trace.intermediate.map(c=>ActionRules.key2D(c.x,c.y)));
      const bends=new Set(info.waypoints);
      for(const k of new Set([...trajCellSet,...trajWpSet,...crossed,...bends])){
        const cell=cellByKey.get(k);if(!cell)continue;
        cell.classList.toggle('is-traj-cell',!info.over&&crossed.has(k));
        cell.classList.toggle('is-traj-waypoint',!info.over&&bends.has(k));
        cell.classList.toggle('is-traj-over',info.over&&(crossed.has(k)||bends.has(k)));
      }
      trajCellSet.clear();trajWpSet.clear();
      for(const k of crossed)trajCellSet.add(k);
      for(const k of bends)trajWpSet.add(k);
    }

    // 格宽取当前缩放前的实际布局。视窗外的点保留原始下标，由棋盘裁切折线。
    function routeXY(key){
      const p=ActionRules.parseCoord2D(key);
      const pitch=(grid.offsetWidth-4)/cols;
      return {x:2+(p.x-viewMinX+.5)*pitch,y:2+(viewMaxY-p.y+.5)*pitch};
    }
    function drawRoute(info){
      routeLine.setAttribute('points',info.points.map(k=>{const p=routeXY(k);return p.x+','+p.y;}).join(' '));
      routeLine.setAttribute('stroke',info.over?'#ff938b':'#78dfce');
    }
    function routeKeyAt(ev){
      const r=grid.getBoundingClientRect(),s=stage.getBoundingClientRect();
      const x=ev.clientX,y=ev.clientY;
      if(!r.width||x<s.left||y<s.top||x>=s.right||y>=s.bottom)return null;
      const scale=r.width/grid.offsetWidth, pitch=(grid.offsetWidth-4)/cols;
      const col=Math.floor(((x-r.left)/scale-2)/pitch),row=Math.floor(((y-r.top)/scale-2)/pitch);
      if(col<0||col>=cols||row<0||row>=rows)return null;
      return ActionRules.key2D(viewMinX+col,viewMaxY-row);
    }

    // 手机上将坐标和预算移到指尖上方。贴近上边界时显示在下方。
    function showDragReadout(ev,key){
      const {r,scale,top,bottom}=routeDrag.view;
      const x=(ev.clientX-r.left)/scale,y=(ev.clientY-r.top)/scale;
      const info=routePreview;
      const text=info?fmtCoord(key)+' · '+routeLengthText(info)+(info.over?' 超限':''):(key?'此格不可用':'松手取消');
      if(dragReadout.hidden||dragReadout.textContent!==text){
        dragReadout.hidden=false;
        dragReadout.textContent=text;
        dragReadout.classList.toggle('is-over',!!info?.over);
        routeDrag.half=dragReadout.offsetWidth/2;
      }
      const dx=Math.max(4,Math.min(x-routeDrag.half,r.width/scale-routeDrag.half*2-4));
      const dy=Math.max(top+4,Math.min(bottom-32,y-top>85?y-82:y+52));
      dragReadout.style.transform='translate('+Math.round(dx)+'px,'+Math.round(dy)+'px)';
    }

    function removeRoutePoint(index){
      const list=activeTraj.waypoints.slice();
      list.splice(index,1);
      // 折返路径删去中间点后，合并紧邻的同一坐标。
      if(index>0&&list[index]===list[index-1])list.splice(index,1);
      commitRoute(list);
    }
    function makeHandle(kind,index,label){
      const node=button('','traj-handle is-'+kind);
      const op={node,kind,index};
      node.dataset.index=String(index);node.title=label;node.setAttribute('aria-label',label);
      node.append(make('span','',kind==='point'?String(index+1):'＋'));
      handles.append(node);handleList.push(op);
      const tap=()=>{
        if(kind==='add'){startPick(op);return;}
        removeRoutePoint(index);
      };
      node.addEventListener('contextmenu',ev=>ev.preventDefault());
      node.addEventListener('click',ev=>{
        ev.preventDefault();ev.stopPropagation();
        if(ev.detail===0&&!routeDrag&&!routePick)tap();
      });
      node.addEventListener('pointerdown',ev=>{
        if(!ev.isPrimary||ev.button!==0||routeDrag||routePick||activePanCleanup)return;
        ev.preventDefault();ev.stopPropagation();
        hideVitalsPopover();closeCellChooser();
        node.setPointerCapture(ev.pointerId);
        routeDrag={...op,id:ev.pointerId,x:ev.clientX,y:ev.clientY,moved:false};
        if(ev.pointerType!=='mouse'){
          const r=stage.getBoundingClientRect(),port=(stage.closest('.split-left')||body).getBoundingClientRect();
          const scale=r.width/stage.clientWidth;
          routeDrag.view={r,scale,top:Math.max(0,(port.top-r.top)/scale),bottom:Math.min(r.height,port.bottom-r.top)/scale};
        }
      });
      node.addEventListener('pointermove',ev=>{
        if(!routeDrag||routeDrag.id!==ev.pointerId)return;
        if(!routeDrag.moved&&Math.hypot(ev.clientX-routeDrag.x,ev.clientY-routeDrag.y)<(ev.pointerType==='touch'?8:4))return;
        routeDrag.moved=true;
        const key=routeKeyAt(ev);
        previewRoute(op,key);
        if(routeDrag.view)showDragReadout(ev,key);
      });
      node.addEventListener('pointerup',ev=>{
        if(!routeDrag||routeDrag.id!==ev.pointerId)return;
        ev.preventDefault();ev.stopPropagation();
        // 指针抬起后浏览器还会派发 click；把手隐去时该事件可能落到下面的格子。
        ignoreHandleClick=true;
        const moved=routeDrag.moved;
        routeDrag=null;
        if(!moved){tap();return;}
        placePoint(op,routeKeyAt(ev));
      });
      const abort=ev=>{if(routeDrag?.id===ev.pointerId)cancelRouteGesture?.();};
      node.addEventListener('pointercancel',abort);
      node.addEventListener('lostpointercapture',abort);
    }

    // 把手不随棋盘缩小。短线段、折返重叠或跨页时，工具栏补上难以触及的线段。
    function placeHandles(){
      if(!grid.offsetWidth)return;
      handles.style.setProperty('--route-inverse',String(1/zoom));
      const points=pointList.map(routeXY);
      const free=[],used=[points[0],points[points.length-1]];
      const occupied=Array.from(unitsByCell.keys(),routeXY);
      const size=winScope.matchMedia?.('(any-pointer:coarse), (max-width:600px)').matches?44:36;
      const minGap=size*.90;
      const fits=(p,margin)=>p.x>=0&&p.y>=0&&p.x<=grid.offsetWidth&&p.y<=grid.offsetHeight&&
        used.every(c=>Math.hypot(p.x-c.x,p.y-c.y)*zoom>=margin);
      const place=(item,p)=>{
        const {node}=item;
        node.hidden=!p;
        if(!p){free.push(item);return;}
        used.push(p);node.style.left=p.x+'px';node.style.top=p.y+'px';
      };
      for(const item of handleList){
        if(item.kind!=='point')continue;
        const p=points[item.index+1];
        place(item,fits(p,Math.min(minGap,26))?p:null);
      }
      for(const item of handleList){
        if(item.kind!=='add')continue;
        const from=points[item.index],to=points[item.index+1];
        const candidates=[.5,.35,.65,.2,.8].map(t=>({x:from.x+(to.x-from.x)*t,y:from.y+(to.y-from.y)*t}));
        const viable=candidates.filter(p=>fits(p,minGap));
        const best=viable.find(p=>occupied.every(c=>Math.hypot(p.x-c.x,p.y-c.y)*zoom>=size*.75));
        place(item,best||viable[0]||null);
      }
      const missing=free.map(item=>item.kind+item.index).join(',');
      if((segments.dataset.needed||'')!==missing){
        shortOp=free.length===1&&free[0].kind==='add'?free[0]:null;
        if(shortOp)addShort.title='第 '+(shortOp.index+1)+' 段添加折点';
        segments.dataset.needed=missing;segments.replaceChildren();
        option(segments,'','调整路线');
        for(const item of free){
          const i=item.index;
          const label=item.kind==='point'?'移动折点 '+(i+1):'第 '+(i+1)+' 段加点';
          const id=String(handleList.indexOf(item));
          option(segments,id,label+' · '+fmtCoord(pointList[i])+' → '+fmtCoord(pointList[i+1]));
          if(item.kind==='point')option(segments,'delete:'+id,'删除折点 '+(i+1)+' · '+fmtCoord(pointList[i+1]));
        }
        segments.value='';
      }
      showRouteActions();
      if(!routePick&&!routeDrag)routeHint.textContent=idleRouteHint();
    }
    function idleRouteHint(){
      if(shortOp&&!activeTraj.waypoints.length)return '点「＋加点」再点格，或放大地图';
      if(segments.dataset.needed&&!shortOp)return '短线段可用「调整路线」 · 点编号删除';
      return regularHint;
    }
    function showRouteActions(){
      const picking=!!routePick;
      addShort.hidden=picking||!shortOp;
      segments.hidden=picking||!!shortOp||!segments.dataset.needed;
      undo.hidden=picking||(!history.length&&!activeTraj.waypoints.length&&!!shortOp);
      reset.hidden=picking||(!activeTraj.waypoints.length&&!!shortOp);
    }

    // 棋盘下方参战单位完整名册条（完整不截断名称 + MC 徽标 + 坐标 + 面向，点击可同步选目标或测距/切人）
    const rosterBar = make('div', 'axis-2d-roster');
    for (const unit of modeled) {
      const c = ActionRules.parseCoord2D(unit.position);
      if (!c) continue;
      const key = ActionRules.key2D(c.x, c.y);
      const displayLabel = unit.fullName || unit.name;
      const chosen = objectUnit === unit.id || a?.entry?.unitId === unit.id;
      const targetAllowed = canPickUnit(unit, key);
      const chipInteractive = targetAllowed || canLandAt(key);
      const chip = button('', 'axis-2d-roster-chip ' + (unit.faction || ''), event => handleUnitClick2D(event, unit, key, targetAllowed, false));
      chip.addEventListener('contextmenu', event => handleUnitContextMenu2D(event, unit));
      chip.dataset.unitId = unit.id;
      chip.dataset.skillAllowed = String(chipInteractive);
      const nameSpan = make('span', 'axis-2d-roster-name', displayLabel);
      MCNameBadge.decorate(nameSpan);
      chip.append(nameSpan);
      const arrow = fmtFacingArrow(unit.direction);
      chip.append(make('span', 'axis-2d-roster-pos', `(${c.x},${c.y})${arrow ? ' ' + arrow : ''}`));
      for (const note of unit.notes || []) chip.append(make('span', 'axis-2d-roster-note', note));
      if (unit.id === actorId) chip.classList.add('is-actor');
      if ((hasActiveLanding || hasActiveSkillTarget) && !chipInteractive) chip.classList.add('is-skill-muted');
      chip.setAttribute('aria-pressed', String(chosen));
      if (chosen) chip.classList.add('chosen');
      if (affectedIds.has(unit.id)) chip.classList.add('affected');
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
    if (rosterBar.children.length) box.append(rosterBar);

    // 只拦截密集的二维格。点击棋子、透明位置按钮和格内空隙都在捕获阶段处理，
    // 在二次确认前，不能抢先触发选目标、切人或取消测距。
    let cellChooser = null;
    const closeCellChooser = () => {
      if (!cellChooser) return;
      const previous = cellChooser;
      cellChooser = null;
      previous.remove();
      body.removeEventListener('scroll', onChooserScroll, true);
    };
    const onChooserScroll = e => {
      if (!cellChooser?.contains(e.target)) closeCellChooser();
    };
    function pickCrowdedCell(event) {
      const cell = event.target.closest('.axis-cell-2d');
      const key = cell?.dataset.position;
      const units = unitsByCell.get(key);
      if (!units || units.length < 2 || Date.now() < suppressClickUntil) return;
      const hit = event.target.closest('.unit');
      // 读变换后的实际尺寸，兼容分栏宽度、缩放和不同的同格人数。
      const rect = (hit || btnByUnitId.get(units[0].id)).getBoundingClientRect();
      const touch = event.pointerType === 'touch' || event.sourceCapabilities?.firesTouchEvents
        || (!event.pointerType && winScope.matchMedia?.('(pointer: coarse)').matches);
      if (Math.min(rect.width, rect.height) >= (touch ? 44 : 30)) return;
      if (hit && event.isTrusted && event.detail === 0 && event.type === 'click' && !event.pointerType) return;
      const originMode = event.type === 'contextmenu' || event.shiftKey || pickerMeasurePickMode === 'origin';
      if (!originMode && hasActiveLanding && canLandAt(key)) return;
      event.preventDefault();
      event.stopPropagation();
      closeCellChooser();
      hideVitalsPopover();

      const title = (originMode || (!hasActiveSkillTarget && !hasActiveLanding && pickerMeasureArmed === 'origin'))
        ? '选择测距起点' : '选择单位';
      const menu = make('section', 'axis-2d-chooser');
      cellChooser = menu;
      menu.setAttribute('role', 'dialog');
      menu.setAttribute('aria-label', title + ' ' + fmtCoord(key));
      const head = make('div', 'axis-2d-chooser-head');
      const dismiss = () => {
        closeCellChooser();
        (hit || btnByUnitId.get(units[0].id)).focus({ preventScroll: true });
        hideVitalsPopover();
      };
      const close = button('×', 'axis-2d-chooser-close', dismiss);
      close.setAttribute('aria-label', '关闭同格选择');
      head.append(make('strong', '', title), make('span', '', fmtCoord(key)), close);
      const list = make('div', 'axis-2d-chooser-list');
      for (const unit of units) {
        const peer = btnByUnitId.get(unit.id);
        const ok = peer.dataset.skillAllowed === 'true';
        const row = button('', 'axis-2d-chooser-unit ' + (unit.faction || ''), e => {
          closeCellChooser();
          if (originMode) handleUnitContextMenu2D(e, unit);
          else handleUnitClick2D(e, unit, key, ok);
        });
        row.addEventListener('contextmenu', e => {
          closeCellChooser();
          handleUnitContextMenu2D(e, unit);
        });
        row.dataset.unitId = unit.id;
        row.title = peer.title;
        row.setAttribute('aria-pressed', peer.getAttribute('aria-pressed'));
        const label = make('span', 'axis-2d-chooser-name', unit.fullName || unit.name);
        MCNameBadge.decorate(label);
        row.append(label);
        const marks = [];
        if (unit.id === actorId) marks.push('行动者');
        else if (controllableByUnitId.has(unit.id)) marks.push('可指挥');
        if (peer.classList.contains('chosen')) marks.push('已选');
        if (!originMode && hasActiveSkillTarget && !ok) marks.push('仅测距');
        if (marks.length) row.append(make('small', '', marks.join(' · ')));
        list.append(row);
      }
      // 留出原先的纯坐标入口，尤其是同格移动落点和范围中心。
      const pos = cell.querySelector('.position');
      const point = button('只选坐标格', 'axis-2d-chooser-point', e => {
        closeCellChooser();
        if (originMode || e.shiftKey) measureTap(cellRefOf(key), true);
        else if (pos.disabled) measureTap(cellRefOf(key));
        else axisPointClick(key);
      });
      list.append(point);
      menu.append(head, list);
      menu.addEventListener('keydown', e => {
        if (e.key === 'Escape') { e.stopPropagation(); e.preventDefault(); dismiss(); }
      });
      menu.addEventListener('focusout', e => {
        if (cellChooser === menu && e.relatedTarget && !menu.contains(e.relatedTarget)) closeCellChooser();
      });
      // 菜单在缩放层之外。以面板可见边界为限，靠边的格子也能看到整个列表。
      box.append(menu);
      const bounds = panel.getBoundingClientRect(), anchor = cell.getBoundingClientRect();
      const view = winScope.visualViewport;
      const x0 = Math.max(bounds.left, view?.offsetLeft || 0) + 7;
      const y0 = Math.max(bounds.top, view?.offsetTop || 0) + 7;
      const x1 = Math.min(bounds.right, (view?.offsetLeft || 0) + (view?.width || winScope.innerWidth)) - 7;
      const y1 = Math.min(bounds.bottom, (view?.offsetTop || 0) + (view?.height || winScope.innerHeight)) - 7;
      menu.style.maxWidth = (x1 - x0) + 'px';
      menu.style.maxHeight = Math.min(360, y1 - y0) + 'px';
      const r = menu.getBoundingClientRect();
      const x = Math.min(x1 - r.width, (anchor.left + anchor.right - r.width) / 2);
      const y = anchor.bottom + 6 + r.height <= y1 ? anchor.bottom + 6 : anchor.top - r.height - 6;
      menu.style.left = (Math.max(x0, x) - r.left) + 'px';
      menu.style.top = (Math.max(y0, y) - r.top) + 'px';
      body.addEventListener('scroll', onChooserScroll, true);
      list.firstElementChild.focus({ preventScroll: true });
    }
    grid.addEventListener('click', pickCrowdedCell, true);
    grid.addEventListener('contextmenu', pickCrowdedCell, true);

    let lastMeasurePair = null;
    const vectorTarget = selectedPoint ?? objectPoint;
    // 虚线中点的距离胶囊：显示真实欧氏距离 √S（保留 1 位小数），按 1/zoom 反向缩放保持屏幕恒定字号
    const appendDistLabel = (x1, y1, x2, y2, ca, cb, tone) => {
      if (!ca || !cb) return;
      const s = (ca.x - cb.x) * (ca.x - cb.x) + (ca.y - cb.y) * (ca.y - cb.y);
      const text = Math.sqrt(s).toFixed(1);
      const mx = (x1 + x2) / 2, my = (y1 + y2) / 2;
      const g = doc.createElementNS(svgNS, 'g');
      g.setAttribute('class', 'axis-2d-dist-label is-' + tone);
      g.setAttribute('data-mx', mx.toFixed(2));
      g.setAttribute('data-my', my.toFixed(2));
      g.setAttribute('transform', `translate(${mx.toFixed(2)},${my.toFixed(2)}) scale(${(1 / (zoom > 0 ? zoom : 1)).toFixed(4)})`);
      const w = Math.round(text.length * 6.6 + 12), h = 16;
      const rect = doc.createElementNS(svgNS, 'rect');
      rect.setAttribute('x', String(-w / 2));
      rect.setAttribute('y', String(-h / 2));
      rect.setAttribute('width', String(w));
      rect.setAttribute('height', String(h));
      rect.setAttribute('rx', String(h / 2));
      const label = doc.createElementNS(svgNS, 'text');
      label.setAttribute('x', '0');
      label.setAttribute('y', '0.5');
      label.setAttribute('text-anchor', 'middle');
      label.setAttribute('dominant-baseline', 'central');
      label.textContent = text;
      g.append(rect, label);
      labelSvg.append(g);
    };
    const appendSightlinePair = (keyA, keyB, strokeColor, dotAColor, opacity = 1, tone = 'measure') => {
      if (!keyA || !keyB || keyA === keyB) return;
      const cellA = cellByKey.get(String(keyA));
      const cellB = cellByKey.get(String(keyB));
      if (!cellA || !cellB) return;
      const x1 = cellA.offsetLeft + cellA.offsetWidth / 2;
      const y1 = cellA.offsetTop + cellA.offsetHeight / 2;
      const x2 = cellB.offsetLeft + cellB.offsetWidth / 2;
      const y2 = cellB.offsetTop + cellB.offsetHeight / 2;
      const ca = ActionRules.parseCoord2D(keyA), cb = ActionRules.parseCoord2D(keyB);
      if (ca && cb && ca.x !== cb.x && ca.y !== cb.y) {
        const ortho = doc.createElementNS(svgNS, 'polyline');
        ortho.setAttribute('points', `${x1},${y1} ${x2},${y1} ${x2},${y2}`);
        ortho.setAttribute('fill', 'none');
        ortho.setAttribute('stroke', `rgba(202, 186, 240, ${(0.26 * opacity).toFixed(2)})`);
        ortho.setAttribute('stroke-width', '1.1');
        ortho.setAttribute('stroke-dasharray', '2 3');
        ortho.setAttribute('vector-effect', 'non-scaling-stroke');
        vectorSvg.append(ortho);
      }
      const line = doc.createElementNS(svgNS, 'line');
      line.setAttribute('x1', String(x1));
      line.setAttribute('y1', String(y1));
      line.setAttribute('x2', String(x2));
      line.setAttribute('y2', String(y2));
      line.setAttribute('stroke', strokeColor);
      line.setAttribute('stroke-width', '1.65');
      line.setAttribute('stroke-dasharray', '5 3');
      line.setAttribute('stroke-linecap', 'round');
      line.setAttribute('vector-effect', 'non-scaling-stroke');
      const dotA = doc.createElementNS(svgNS, 'circle');
      dotA.setAttribute('cx', String(x1));
      dotA.setAttribute('cy', String(y1));
      dotA.setAttribute('r', '2.5');
      dotA.setAttribute('fill', dotAColor);
      const dotB = doc.createElementNS(svgNS, 'circle');
      dotB.setAttribute('cx', String(x2));
      dotB.setAttribute('cy', String(y2));
      dotB.setAttribute('r', '2.9');
      dotB.setAttribute('fill', strokeColor);
      vectorSvg.append(line, dotA, dotB);
      appendDistLabel(x1, y1, x2, y2, ca, cb, tone);
    };

    const drawCastVector = () => {
      const gw = grid.offsetWidth, gh = grid.offsetHeight;
      vectorSvg.replaceChildren();
      labelSvg.replaceChildren();
      if (!gw || !gh) return;
      vectorSvg.setAttribute('viewBox', `0 0 ${gw} ${gh}`);
      labelSvg.setAttribute('viewBox', `0 0 ${gw} ${gh}`);
      const hasCastVec = Boolean(sourcePoint && vectorTarget && sourcePoint !== vectorTarget);
      if (lastMeasurePair) {
        const mKeyA = ActionRules.key2D(lastMeasurePair.ca.x, lastMeasurePair.ca.y);
        const mKeyB = ActionRules.key2D(lastMeasurePair.cb.x, lastMeasurePair.cb.y);
        const sameAsCast = editingRoute
          ? activeTraj.from === mKeyA && activeTraj.to === mKeyB
          : hasCastVec && String(sourcePoint) === mKeyA && String(vectorTarget) === mKeyB;
        if (!sameAsCast && mKeyA !== mKeyB) {
          appendSightlinePair(mKeyA, mKeyB, hasCastVec ? 'rgba(246, 208, 122, 0.45)' : 'rgba(246, 208, 122, 0.75)', 'rgba(226, 212, 248, 0.85)', hasCastVec ? 0.65 : 1, 'measure');
        }
      }
      if (editingRoute) {
        vectorSvg.append(routeLine);
        drawRoute(routePreview||activeTraj);
      } else if (hasCastVec) {
        const isMoveVec = !!(a?.entry || a?.skill?.builtin === 'move' || a?.skill?.builtin === 'sprint');
        const isNoneTraj = activeTraj?.mode === 'none';
        const strokeColor = isNoneTraj ? 'rgba(184, 160, 234, 0.85)' : isMoveVec ? 'rgba(130, 198, 255, 0.86)' : 'rgba(242, 204, 120, 0.82)';
        appendSightlinePair(sourcePoint, vectorTarget, strokeColor, 'rgba(216, 198, 246, 0.92)', 1, isMoveVec ? 'move' : 'cast');
      }
    };
    const rescaleDistLabels = () => {
      const inv = (1 / (zoom > 0 ? zoom : 1)).toFixed(4);
      for (const g of labelSvg.querySelectorAll('.axis-2d-dist-label')) {
        g.setAttribute('transform', `translate(${g.getAttribute('data-mx')},${g.getAttribute('data-my')}) scale(${inv})`);
      }
    };

    const distanceTierName = d => d === 0 ? '贴身' : d <= 2 ? '近程' : d <= 5 ? '中程' : d <= 10 ? '远程' : '超距';
    function revealMeasureTarget2D(cb) {
      if (!cb || !stageW || !stageH) return;
      const cellB = cellByKey.get(ActionRules.key2D(cb.x, cb.y));
      if (!cellB) return;
      const pad = 12;
      const left = panX + cellB.offsetLeft * zoom;
      const right = left + cellB.offsetWidth * zoom;
      const top = panY + cellB.offsetTop * zoom;
      const bottom = top + cellB.offsetHeight * zoom;
      if (left < pad) panX += pad - left;
      else if (right > stageW - pad) panX -= right - (stageW - pad);
      if (top < pad) panY += pad - top;
      else if (bottom > stageH - pad) panY -= bottom - (stageH - pad);
      applyCamera();
    }

    function updatePickerMeasureUi(reveal = false) {
      if (!measureUnits.length) return;
      if (!refValid(pickerMeasureOriginId)) pickerMeasureOriginId = measureUnits[0].id;
      const hasTarget = !pickerMeasureArmed && refValid(pickerMeasureTargetId) && pickerMeasureTargetId !== pickerMeasureOriginId;
      const originShown = pickerMeasureArmed !== 'origin';
      const uOrig = unitOfRef(pickerMeasureOriginId);
      const uTarg = hasTarget ? unitOfRef(pickerMeasureTargetId) : null;
      const ca = originShown ? ActionRules.parseCoord2D(refPos(pickerMeasureOriginId)) : null;
      const cb = hasTarget ? ActionRules.parseCoord2D(refPos(pickerMeasureTargetId)) : null;
      lastMeasurePair = ca && cb ? { ca, cb } : null;
      const mkEndSpan = (u, c) => {
        if (!u) {
          const sp = make('span', 'axis-readout-unit is-cell', `坐标格(${c.x}, ${c.y})`);
          return sp;
        }
        const sp = make('span', 'axis-readout-unit', u.fullName || u.name);
        if (u.faction) sp.dataset.faction = u.faction;
        MCNameBadge.decorate(sp);
        return sp;
      };
      readout.classList.toggle('is-armed', !!pickerMeasureArmed);
      if (ca && cb) {
        const dx = Math.abs(ca.x - cb.x), dy = Math.abs(ca.y - cb.y), s = dx * dx + dy * dy;
        const dist = ActionRules.distS(s);
        readout.replaceChildren(
          mkEndSpan(uOrig, ca),
          doc.createTextNode(' → '),
          mkEndSpan(uTarg, cb),
          doc.createTextNode(`：距离 ${dist}（${distanceTierName(dist)} · ΔX=${dx}, ΔY=${dy}, S=${s} · 实距 ${Math.sqrt(s).toFixed(1)}）`)
        );
      } else if (ca) {
        readout.replaceChildren(
          doc.createTextNode('起点已设为 '),
          mkEndSpan(uOrig, ca),
          doc.createTextNode(' · 请点击目标单位或坐标格测距（再点起点可取消）')
        );
      } else {
        readout.replaceChildren(doc.createTextNode('已取消测距 · 请点击任意单位或坐标格设为新测距起点'));
      }
      if (actorId && originShown && pickerMeasureOriginId !== actorId) {
        const cmdHint = make('span', 'picker-command-hint', `当前指挥：${actorDisplayName(actorKey, actorName)}`);
        MCNameBadge.decorate(cmdHint);
        readout.append(cmdHint);
      }
      syncMeasureSelect(0);
      syncMeasureSelect(1);
      measureSelectors.forEach((sel, idx) => {
        const f = (idx === 0 ? (originShown ? uOrig : null) : uTarg)?.faction;
        if (f) sel.dataset.faction = f;
        else delete sel.dataset.faction;
        MCNameBadge.syncSelect?.(sel);
      });
      const kOrig = ca ? ActionRules.key2D(ca.x, ca.y) : null;
      const kTarg = cb ? ActionRules.key2D(cb.x, cb.y) : null;
      const origIsCell = originShown && isCellRef(pickerMeasureOriginId);
      const targIsCell = hasTarget && isCellRef(pickerMeasureTargetId);
      for (const [k, cEl] of cellByKey.entries()) {
        cEl.classList.toggle('is-measure-origin-cell', k === kOrig);
        cEl.classList.toggle('is-measure-target-cell', k === kTarg);
        cEl.classList.toggle('is-measure-cell-origin', origIsCell && k === kOrig);
        cEl.classList.toggle('is-measure-cell-target', targIsCell && k === kTarg);
      }
      const origUnitId = originShown && uOrig ? uOrig.id : '';
      const targUnitId = uTarg ? uTarg.id : '';
      for (const [uid, bEl] of btnByUnitId.entries()) {
        const isO = uid === origUnitId, isT = uid === targUnitId;
        bEl.classList.toggle('is-measure-origin', isO);
        bEl.classList.toggle('is-measure-target', isT);
        const ob = bEl.querySelector('.axis-2d-measure-badge.is-orig');
        const tb = bEl.querySelector('.axis-2d-measure-badge.is-targ');
        if (ob) ob.hidden = !isO;
        if (tb) tb.hidden = !(isT && !isO);
      }
      for (const ch of rosterChips) {
        ch.classList.toggle('is-measure-origin', ch.dataset.unitId === origUnitId);
        ch.classList.toggle('is-measure-target', ch.dataset.unitId === targUnitId);
      }
      drawCastVector();
      if (reveal && cb) revealMeasureTarget2D(cb);
    }

    if (measureSelectors[0]) {
      measureSelectors[0].addEventListener('change', () => {
        const v = measureSelectors[0].value;
        if (v) applyPickerMeasureOrigin(v);
      });
    }
    if (measureSelectors[1]) {
      measureSelectors[1].addEventListener('change', () => {
        const v = measureSelectors[1].value;
        if (v) applyPickerMeasureTarget(v);
      });
    }
    measureSelectors.forEach(sel => MCNameBadge.enhanceSelect?.(sel));

    const winScope = host || window;
    const MIN_ZOOM = 0.5, MAX_ZOOM = 3.2;
    const boundsKey = `${viewMinX},${viewMaxX},${viewMinY},${viewMaxY}`;
    const savedCam = pickerCamera2D && pickerCamera2D.boundsKey === boundsKey ? pickerCamera2D : null;
    let zoom = savedCam ? savedCam.zoom : 1;
    let panX = savedCam ? savedCam.panX : 0;
    let panY = savedCam ? savedCam.panY : 0;
    let baseCellPx = savedCam?.baseCellPx || 48;
    let stageW = savedCam?.stageW || 0;
    let stageH = savedCam?.stageH || 420;
    let cameraReady = !!savedCam;
    scroll.dataset.zoom = zoom.toFixed(3);
    btnZoomReset.textContent = `${Math.round(zoom * 100)}%`;
    const boardWidth = () => grid.offsetWidth || (cols * baseCellPx + (cols - 1) * 2 + 6);
    const boardHeight = () => grid.offsetHeight || (rows * baseCellPx + (rows - 1) * 2 + 6);

    function savePickerCam() {
      pickerCamera2D = { boundsKey, zoom, panX, panY, baseCellPx, stageW, stageH };
    }
    function clampCamera() {
      if (!stageW || !stageH) return;
      const bw = boardWidth() * zoom, bh = boardHeight() * zoom;
      const mx = Math.min(110, Math.max(44, stageW * 0.25));
      const my = Math.min(110, Math.max(44, stageH * 0.25));
      const cx = (stageW - bw) / 2, cy = (stageH - bh) / 2;
      panX = Math.max(Math.min(cx, mx - bw), Math.min(Math.max(cx, stageW - mx), panX));
      panY = Math.max(Math.min(cy, my - bh), Math.min(Math.max(cy, stageH - my), panY));
    }
    function applyCamera() {
      closeCellChooser();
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
      rescaleDistLabels();
      if(editingRoute)placeHandles();
      savePickerCam();
    }
    function resetCamera() {
      zoom = 1;
      const bw = boardWidth(), bh = boardHeight();
      panX = (stageW - bw) / 2;
      panY = (stageH - bh) / 2;
      if ((bw > stageW + 4 || bh > stageH + 4) && actorCoord) {
        const cAct = cellByKey.get(ActionRules.key2D(actorCoord.x, actorCoord.y));
        if (cAct) {
          if (bw > stageW + 4) panX = stageW / 2 - (cAct.offsetLeft + cAct.offsetWidth / 2);
          if (bh > stageH + 4) panY = stageH / 2 - (cAct.offsetTop + cAct.offsetHeight / 2);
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

    if (savedCam && savedCam.stageW > 0) {
      grid.style.setProperty('--axis-2d-base-cell', `${baseCellPx.toFixed(2)}px`);
      scroll.style.setProperty('--axis-2d-stage-h', `${stageH}px`);
      applyCamera();
    }
    updatePickerMeasureUi(false);

    scroll.addEventListener('mouseleave', () => setPickerWheelActive(false));
    const onOutsidePointerDown = ev => {
      if (!pickerWheelActive2D && !cellChooser && !routePick && !routeDrag) return;
      const path = typeof ev.composedPath === 'function' ? ev.composedPath() : [];
      if((routePick||routeDrag)&&!path.includes(box))cancelRouteGesture?.();
      if (cellChooser && !path.includes(cellChooser)) closeCellChooser();
      if (!path.includes(scroll) && !path.includes(hud)) {
        setPickerWheelActive(false);
      }
    };
    doc.addEventListener('pointerdown', onOutsidePointerDown, true);
    pickerOutsideWheelCleanup2D = () => {
      cancelRouteGesture=null;
      activePanCleanup?.();
      winScope.clearTimeout(touchHoldTimer);
      closeCellChooser();
      doc.removeEventListener('pointerdown', onOutsidePointerDown, true);
    };

    stage.addEventListener('wheel', ev => {
      if(routeDrag){ev.preventDefault();return;}
      if (!pickerWheelActive2D && !ev.ctrlKey && !ev.metaKey) return;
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

    stage.addEventListener('click', ev => {
      setPickerWheelActive(true);
      if(ignoreHandleClick&&ev.detail>0){
        ignoreHandleClick=false;
        ev.preventDefault();ev.stopPropagation();return;
      }
      if(routePick && Date.now()>=suppressClickUntil){
        ev.preventDefault();ev.stopPropagation();
        const cell=ev.target.closest('.axis-cell-2d');
        const key=cell?.dataset.position||routeKeyAt(ev);
        if(key)placePoint(routePick,key);
        return;
      }
      if (Date.now() < suppressClickUntil) {
        ev.preventDefault();
        ev.stopPropagation();
        suppressClickUntil = 0;
      }
    }, true);

    let activePanCleanup = null;
    const startPickerPan = (ev, isPointer) => {
      if (ev.target.closest('.traj-handle')||routeDrag) return;
      if (isPointer && ev.pointerType === 'touch') return;
      if (ev.button !== 0 && ev.button !== 1) return;
      setPickerWheelActive(true);
      if (ev.button === 1) ev.preventDefault();
      activePanCleanup?.();
      const pid = isPointer ? ev.pointerId : null;
      const startX = ev.clientX, startY = ev.clientY, startPanX = panX, startPanY = panY;
      let didDrag = false;
      const holdTimer = winScope.setTimeout(() => { scroll.classList.add('is-panning'); }, 170);
      const moveEvt = isPointer ? 'pointermove' : 'mousemove';
      const upEvt = isPointer ? 'pointerup' : 'mouseup';
      const onMove = mv => {
        if (isPointer && mv.pointerId !== pid) return;
        const dx = mv.clientX - startX, dy = mv.clientY - startY;
        if (!didDrag && Math.hypot(dx, dy) > 4) {
          didDrag = true;
          winScope.clearTimeout(holdTimer);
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
        winScope.clearTimeout(holdTimer);
        scroll.classList.remove('is-panning');
        winScope.removeEventListener(moveEvt, onMove, true);
        winScope.removeEventListener(upEvt, onUp, true);
        if (isPointer) winScope.removeEventListener('pointercancel', onUp, true);
        if (activePanCleanup === onUp) activePanCleanup = null;
        if (didDrag) suppressClickUntil = Date.now() + 140;
      };
      activePanCleanup = onUp;
      winScope.addEventListener(moveEvt, onMove, true);
      winScope.addEventListener(upEvt, onUp, true);
      if (isPointer) winScope.addEventListener('pointercancel', onUp, true);
    };
    stage.addEventListener('pointerdown',ev=>{ignoreHandleClick=false;startPickerPan(ev,true);},true);
    stage.addEventListener('mousedown', ev => { if (!activePanCleanup) startPickerPan(ev, false); }, true);

    let tStartX = 0, tStartY = 0, tStartPanX = 0, tStartPanY = 0;
    let pinchStartDist = 0, pinchStartZoom = 1, prevMidX = 0, prevMidY = 0;
    let didTouchGesture = false, touchHoldTimer = null;
    stage.addEventListener('touchstart', ev => {
      if (ev.touches.length >= 2) {
        if(routeDrag)cancelRouteGesture?.();
        ev.preventDefault();
        winScope.clearTimeout(touchHoldTimer);
        scroll.classList.add('is-panning');
        const t0 = ev.touches[0], t1 = ev.touches[1];
        pinchStartDist = Math.max(8, Math.hypot(t1.clientX - t0.clientX, t1.clientY - t0.clientY));
        pinchStartZoom = zoom;
        prevMidX = (t0.clientX + t1.clientX) / 2;
        prevMidY = (t0.clientY + t1.clientY) / 2;
        didTouchGesture = true;
      } else if (ev.touches.length === 1) {
        if(routeDrag||ev.target.closest('.traj-handle')){
          ev.preventDefault();
          return;
        }
        const t0 = ev.touches[0];
        tStartX = t0.clientX;
        tStartY = t0.clientY;
        tStartPanX = panX;
        tStartPanY = panY;
        didTouchGesture = false;
        winScope.clearTimeout(touchHoldTimer);
        touchHoldTimer = winScope.setTimeout(() => { scroll.classList.add('is-panning'); }, 180);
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
        if(routeDrag||(!didTouchGesture&&ev.target.closest('.traj-handle'))){ev.preventDefault();return;}
        const t0 = ev.touches[0];
        const dx = t0.clientX - tStartX, dy = t0.clientY - tStartY;
        if (!didTouchGesture && Math.hypot(dx, dy) > 5) {
          didTouchGesture = true;
          winScope.clearTimeout(touchHoldTimer);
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
      winScope.clearTimeout(touchHoldTimer);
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

    const layoutPickerViewport = () => {
      const w = stage.clientWidth || 0;
      if (!w) return;
      const fitWCell = (w - 6 - (cols - 1) * 2) / Math.max(cols, 1);
      const nextBase = Math.max(40, Math.min(56, Math.floor(500 / rows), fitWCell));
      const nextBoardH = rows * nextBase + (rows - 1) * 2 + 6;
      const nextStageH = Math.min(560, Math.max(220, Math.round(nextBoardH + 8)));
      const prevW = stageW, prevH = stageH;
      const prevBw = cols * baseCellPx + (cols - 1) * 2 + 6;
      const prevBh = rows * baseCellPx + (rows - 1) * 2 + 6;
      const hasPrev = cameraReady && prevW > 0 && prevH > 0;
      const sizeChanged = Math.abs(w - prevW) > 1 || Math.abs(nextStageH - prevH) > 2 || Math.abs(nextBase - baseCellPx) > 0.5;
      const uCenter = hasPrev ? ((prevW / 2 - panX) / (prevBw * zoom)) : 0.5;
      const vCenter = hasPrev ? ((prevH / 2 - panY) / (prevBh * zoom)) : 0.5;
      stageW = w;
      stageH = nextStageH;
      baseCellPx = nextBase;
      grid.style.setProperty('--axis-2d-base-cell', `${nextBase.toFixed(2)}px`);
      scroll.style.setProperty('--axis-2d-stage-h', `${nextStageH}px`);
      if (!cameraReady) {
        cameraReady = true;
        resetCamera();
      } else {
        if (hasPrev && sizeChanged) {
          const newBw = cols * nextBase + (cols - 1) * 2 + 6;
          const newBh = rows * nextBase + (rows - 1) * 2 + 6;
          panX = w / 2 - uCenter * (newBw * zoom);
          panY = nextStageH / 2 - vCenter * (newBh * zoom);
        }
        applyCamera();
      }
      drawCastVector();
    };

    const RO = winScope.ResizeObserver || window.ResizeObserver;
    if (typeof RO === 'function') {
      pickerAxisResizeObserver2D = new RO(layoutPickerViewport);
      pickerAxisResizeObserver2D.observe(scroll);
      pickerAxisResizeObserver2D.observe(stage);
    }
    if (typeof (winScope.requestAnimationFrame || window.requestAnimationFrame) === 'function') {
      (winScope.requestAnimationFrame || window.requestAnimationFrame)(layoutPickerViewport);
    }

    UnitAvatars.attach(scroll, [window, host]);
    // 提示卡挂在面板外层，名单打开时不让悬停提示遮住选项。
    const choosing = () => Boolean(cellChooser||routeDrag||routePick);
    attachAxisVitalsHover(scroll, modeled, choosing);
    attachAxisVitalsHover(rosterBar, modeled, choosing);

    const legendItems = [
      ['range-dot', '可选目标 / 落点'],
      ['cover-dot', '形状覆盖区域'],
      ['origin-dot', (a?.entry ? '位移起点' : '施放位置') + (grid.querySelector('.unit.is-actor') ? ' / 行动者' : '')],
    ];
    if (Array.isArray(battle.terrains) && battle.terrains.length) {
      legendItems.push(['terrain-dot', '局部地形']);
    }
    if (Array.isArray(battle.edges) && battle.edges.length) {
      legendItems.push(['edge-dot', '墙门格边']);
    }
    const legend = make('div', 'axis-legend');
    for (const [cls, txt] of legendItems) {
      const span = make('span', '');
      span.append(make('i', 'legend-dot ' + cls), doc.createTextNode(txt));
      legend.append(span);
    }
    box.append(legend);

    if (a) {
      let detail = '';
      if (a.entry) {
        const entry = a.entry;
        const stayHint = landingAllowed(entry, entry.origin) ? '（含当前位置保持原地）' : '';
        detail = `${entry.label}：从${fmtPos(entry.origin)} ${entry.spec.mode === 'maximum' ? '最多' : '固定'}移动 ${entry.spec.distance ?? '待补充'} 格（D = √(ΔX²+ΔY²) 向上取整）。点击高亮坐标格${stayHint}选择落点。`;
      } else if (a.spec.kind === 'area' && area && !area.incomplete) {
        const dirTxt = area.direction2D ? ` · 朝${fmtFacingWord(area.direction2D)}` : '';
        detail = `${a.spec.shape}形覆盖（中心${fmtCoord(selectedPoint)}${dirTxt} · R=${a.spec.radius}，共 ${area.points.length} 格）`;
        detail += a.spec.filter === 'environment'
          ? '；作用于环境'
          : '；受影响单位：' + (affected.map(u => (u.fullName || u.name) + (u.eligibility === 'unknown' ? '（阵营待确认）' : '')).join('、') || '无');
      } else if (area?.notes?.length) {
        detail = area.notes.join('；');
      } else {
        const orig = origin(a.slot, a.index);
        detail = `从施放${fmtPos(orig)} 检查有效距离` + (a.spec.range != null ? ` ${a.spec.range}${giantNote(a.spec)}（D = √(ΔX²+ΔY²) 向上取整）` : '（未注明）');
      }
      if (activeTraj && activeTraj.from && activeTraj.to && activeTraj.from !== activeTraj.to) {
        const modeLabel = activeTraj.mode === 'free' ? '自由轨迹' : activeTraj.mode === 'none' ? '无轨迹（直达目标）' : '直线轨迹';
        if (activeTraj.mode === 'none') {
          detail += ` · ${modeLabel}`;
        } else {
          const hitTerrainNames=routeStructures(activeTraj);
          const lenNote = activeTraj.cap != null ? `（L=${activeTraj.trace.totalLength}/${activeTraj.cap}${activeTraj.over ? ' 超出上限' : ''}）` : '';
          detail += ` · ${modeLabel}${lenNote}` + (hitTerrainNames.length ? ` · 途经结构：${hitTerrainNames.slice(0, 4).join('、')}` : '');
        }
      }
      if (a.entry || origin(a.slot, a.index) !== who?.position) {
        detail += ' 按所选顺序预览，实际位移与行动结果由AI判定。';
      }
      box.append(make('div', 'axis-detail', detail));
    }
  }

  // 只读探测当前激活世界书中的 [开关][二维战场坐标] 状态（严格只读，绝不修改世界书）
  function findHelperApi(name) {
    for (const scope of [window, window?.TavernHelper, host?.TavernHelper, host]) {
      const fn = scope?.[name];
      if (typeof fn === 'function') return fn.bind(scope);
    }
    return null;
  }

  async function inspectWorldbook2DSwitchReadOnly() {
    try {
      const getEnabled = findHelperApi('getEnabledWorldInfoEntries');
      if (getEnabled) {
        const list = await getEnabled();
        if (Array.isArray(list) && list.length) {
          const on = list.some(e => e && (e.enabled !== undefined ? Boolean(e.enabled) : !e.disable) && typeof e.comment === 'string' && e.comment.includes('[开关][二维战场坐标]'));
          wb2DSwitchState = { checked: true, found: true, enabled: on };
          return wb2DSwitchState;
        }
      }
      const getWb = findHelperApi('getWorldbook');
      const getGlobal = findHelperApi('getGlobalWorldbookNames');
      const getChar = findHelperApi('getCharWorldbookNames');
      const getChat = findHelperApi('getChatWorldbookName');
      if (!getWb || (!getGlobal && !getChar && !getChat)) {
        wb2DSwitchState = { checked: true, found: false, enabled: false };
        return wb2DSwitchState;
      }
      const activeNames = new Set();
      try { for (const n of getGlobal?.() || []) if (n) activeNames.add(n); } catch {}
      try {
        const c = getChar?.('current');
        if (c?.primary) activeNames.add(c.primary);
        for (const n of c?.additional || []) if (n) activeNames.add(n);
      } catch {}
      try { const ch = getChat?.('current'); if (ch) activeNames.add(ch); } catch {}
      let found = false, enabled = false;
      for (const name of activeNames) {
        let entries = null;
        try { entries = await getWb(name); } catch { entries = null; }
        if (!Array.isArray(entries)) continue;
        for (const entry of entries) {
          const comment = String(entry?.name ?? entry?.comment ?? '');
          if (comment.includes('[开关][二维战场坐标]')) {
            found = true;
            const isOn = entry.enabled !== undefined ? Boolean(entry.enabled) : !entry.disable;
            if (isOn) enabled = true;
          }
        }
      }
      wb2DSwitchState = { checked: true, found, enabled };
    } catch {
      wb2DSwitchState = { checked: true, found: false, enabled: false };
    }
    return wb2DSwitchState;
  }

  function readCoordModePref() {
    try {
      const raw = String(host.localStorage?.getItem(COORD_MODE_KEY) || '').trim();
      if (/^(?:2|2d|true|on|二维)$/i.test(raw)) return '2D';
      if (/^(?:1|1d|false|off|一维)$/i.test(raw)) return '1D';
      return 'auto';
    } catch {
      return 'auto';
    }
  }

  function writeCoordModePref(mode) {
    const normalized = mode === '1D' || mode === '2D' ? mode : 'auto';
    try {
      if (normalized === 'auto') host.localStorage?.removeItem(COORD_MODE_KEY);
      else host.localStorage?.setItem(COORD_MODE_KEY, normalized);
    } catch {}
    // 同步酒馆变量“战斗坐标维度”供世界书 EJS 读取；跟随世界书时清理残留变量，全程绝不写世界书或正则
    const assignVars = findHelperApi('insertOrAssignVariables');
    const deleteVar = findHelperApi('deleteVariable');
    try {
      if (normalized === 'auto') {
        deleteVar?.(COORD_MODE_VAR, { type: 'global' });
        deleteVar?.(COORD_MODE_VAR, { type: 'chat' });
      } else {
        assignVars?.({ [COORD_MODE_VAR]: normalized }, { type: 'global' });
        deleteVar?.(COORD_MODE_VAR, { type: 'chat' });
      }
    } catch {}
    return normalized;
  }

  function initCoordModeSetting() {
    const settingsBody = panelSettings?.sheet?.querySelector('.settings-body');
    if (!settingsBody || settingsBody.querySelector('.coord-mode-setting')) return;

    const section = make('div', 'settings-section coord-mode-setting');
    const label = make('div', 'settings-label', '战场坐标维度');
    label.id = 'dlc-coord-mode-label';
    const statusBadge = make('span', 'coord-mode-status', '');
    label.append(statusBadge);

    const row = make('div', 'font-row coord-mode-row');
    row.setAttribute('role', 'radiogroup');
    row.setAttribute('aria-labelledby', label.id);

    const options = [
      ['auto', '跟随世界书', '按世界书 [开关][二维战场坐标] 条目状态决定（默认一维）'],
      ['1D', '一维轴线', '下一场新战斗强制采用一维轴线 [X~Y]（无需改动世界书）'],
      ['2D', '二维网格', '下一场新战斗强制采用二维网格 [X1~X2, Y1~Y2] 与四主向（无需改动世界书）'],
    ];
    const note = make('p', 'backdrop-setting-note coord-mode-note', '');

    const btns = options.map(([val, textLabel, tip]) => {
      const btn = make('button', 'font-chip coord-mode-chip', textLabel);
      btn.type = 'button';
      btn.dataset.coordMode = val;
      btn.title = tip;
      btn.setAttribute('role', 'radio');
      btn.addEventListener('click', () => {
        const saved = writeCoordModePref(val);
        paintCoordMode(saved);
        const labelMap = { auto: '跟随世界书', '1D': '一维轴线', '2D': '二维网格' };
        const lockHint = battle.bounds && !battle.ended
          ? `（当前进行中战斗已锁定为${is2DBattle() ? '二维' : '一维'}，将在下一场新战斗生效）`
          : '（将在下一场新战斗生效）';
        setFeedback(`战场坐标维度已设为「${labelMap[saved]}」${lockHint}。`);
      });
      row.append(btn);
      return btn;
    });

    function paintCoordMode(cur = readCoordModePref()) {
      for (const b of btns) {
        const chosen = b.dataset.coordMode === cur;
        b.setAttribute('aria-checked', String(chosen));
        b.tabIndex = chosen ? 0 : -1;
      }
      const wbLabel = wb2DSwitchState.found
        ? (wb2DSwitchState.enabled ? '二维已开启' : '默认一维')
        : '默认一维';
      const effectiveNext = cur === '2D' ? '二维网格' : cur === '1D' ? '一维轴线' : (wb2DSwitchState.enabled ? '二维网格' : '一维轴线');
      statusBadge.textContent = '新战斗：' + effectiveNext;
      let desc = cur === 'auto'
        ? `当前跟随世界书兜底条目（世界书状态：${wbLabel}）。`
        : `当前由面板覆盖为「${effectiveNext}」（优先级高于世界书开关，对世界书只读零改动）。`;
      if (battle.bounds && !battle.ended) {
        desc += ` 本场进行中战斗保持${is2DBattle() ? '二维网格' : '一维轴线'}锁定，切换结果将在下一场新战斗生效。`;
      }
      note.textContent = desc;
    }

    const refreshWbSwitch = () => {
      inspectWorldbook2DSwitchReadOnly().then(() => paintCoordMode());
    };
    paintCoordMode();
    refreshWbSwitch();
    panelSettings.button.addEventListener('click', () => {
      if (!panelSettings.sheet.hidden) refreshWbSwitch();
    });

    const onCoordStorage = e => {
      if (e.key === COORD_MODE_KEY || e.key === null) paintCoordMode();
    };
    window.addEventListener('storage', onCoordStorage);
    if (host && host !== window) host.addEventListener('storage', onCoordStorage);
    stops.push(() => {
      window.removeEventListener('storage', onCoordStorage);
      if (host && host !== window) host.removeEventListener('storage', onCoordStorage);
    });

    section.append(label, row, note);
    const backdropSection = settingsBody.querySelector('.vitals-backdrop-setting');
    const hint = settingsBody.querySelector('.settings-hint');
    settingsBody.insertBefore(section, backdropSection || hint || null);
  }
// 校正站位：修改、删除、新增单位，一键恢复消息中的站位；并可把行动者绑定到轴上的单位
  // （用户名、关系列表中的名字与正文写法不一致时）。站位校正只用于本次行动选择，不改写聊天或MVU；
  // 绑定按聊天保存在本设备浏览器中，之后的回合继续沿用。
  const bindingStoreKey='dlc-combat-actor-bindings';
  const cloneBindingStoreKey='dlc-combat-clone-bindings';
  function chatKey(){try{const context=host.SillyTavern?.getContext?.(),id=context?.getCurrentChatId?.()??context?.chatId;return id==null?'':String(id);}catch{return '';}}
  function readBindingStore(){try{const value=JSON.parse(host.localStorage.getItem(bindingStoreKey)||'{}');return value&&typeof value==='object'&&!Array.isArray(value)?value:{};}catch{return {};}}
  function readCloneBindingStore(){try{const value=JSON.parse(host.localStorage.getItem(cloneBindingStoreKey)||'{}');return value&&typeof value==='object'&&!Array.isArray(value)?value:{};}catch{return {};}}
  function loadBindings(){
    const key=chatKey(),saved=key?readBindingStore()[key]:null;
    actorBindings=saved&&typeof saved==='object'&&!Array.isArray(saved)?{...saved}:{};
    const savedClones=key?readCloneBindingStore()[key]:null;
    cloneBindings=Array.isArray(savedClones)?savedClones.filter(item=>item&&typeof item==='object'&&item.id).map(item=>({...item})):[];
    let maxSeq=0;
    for(const item of cloneBindings){
      const m=/^clone:(\d+)$/.exec(String(item.id||''));
      if(m)maxSeq=Math.max(maxSeq,Number(m[1]));
    }
    nextCloneSeq=maxSeq+1;
    cloneProfileCache.clear();
  }
  function saveBindings(){
    const key=chatKey();if(!key)return;
    try{const store=readBindingStore();delete store[key];if(Object.keys(actorBindings).length)store[key]=actorBindings;const keys=Object.keys(store);for(const old of keys.slice(0,Math.max(0,keys.length-30)))delete store[old];host.localStorage.setItem(bindingStoreKey,JSON.stringify(store));}catch{}
    if(typeof UnitAvatars!=='undefined')UnitAvatars.refresh();
  }
  function saveCloneBindings(){
    cloneProfileCache.clear();
    const key=chatKey();
    if(key){
      try{
        const store=readCloneBindingStore();
        delete store[key];
        if(cloneBindings.length)store[key]=cloneBindings.map(({id,unitId,name,sourceKey})=>({id,unitId:unitId||'',name:name||'',sourceKey:sourceKey||'player'}));
        const keys=Object.keys(store);
        for(const old of keys.slice(0,Math.max(0,keys.length-30)))delete store[old];
        host.localStorage.setItem(cloneBindingStoreKey,JSON.stringify(store));
      }catch{}
    }
    if(typeof UnitAvatars!=='undefined')UnitAvatars.refresh();
  }
  function renderCloneDrawer(){
    if(!clonePanelOpen)return;
    const twoD=is2DBattle();
    const drawer=make('div','clone-drawer');
    const head=make('div','clone-drawer-head');
    head.append(
      make('strong','clone-drawer-title','分身与召唤物指挥'),
      button('收起','text-button clone-drawer-close',()=>{clonePanelOpen=false;render();})
    );
    drawer.append(
      head,
      make('p','clone-drawer-help','为场上的分身、镜像或召唤物绑定技能面板（支持多单位复用同一角色，或仅用基础动作与普攻）；绑定后自动收起并切换至该单位指挥。')
    );

    const templates=cloneTemplateOptions();
    const baseActors=ActionData.eligibleActors(data,battle.units,actorBindings);
    const mainClaimedIds=new Set(baseActors.map(p=>p.unitId).filter(Boolean));
    const units=Array.isArray(battle.units)?battle.units:[];

    // 1. 已配置记录（无记录时不渲染此区）
    if(cloneBindings.length){
      const usedByEarlierClones=new Set(mainClaimedIds);
      for(const entry of cloneBindings){
        const matched=resolveCloneUnit(entry,units,usedByEarlierClones);
        if(matched)usedByEarlierClones.add(matched.id);
        const row=make('div','clone-bind-row');
        row.dataset.cloneId=entry.id;
        const topLine=make('div','clone-bind-top');
        topLine.append(
          make('span','clone-bind-name',matched?(matched.fullName||matched.name):(entry.name||'复制体')),
          make('span','clone-state-pill'+(matched?'':' is-off'),matched?('在场 · '+fmtPos(matched.position)):'当前未在场')
        );

        const unitSel=make('select','clone-unit-select');
        unitSel.setAttribute('aria-label',(entry.name||'复制体')+'对应的场上单位');
        if(!matched){
          option(unitSel,'__saved__','保留名称：'+(entry.name||'未命名')+'（待出场）');
        }
        for(const u of units){
          const claimedByMain=mainClaimedIds.has(u.id);
          const claimedByOtherClone=cloneBindings.some(other=>other!==entry&&other.unitId===u.id);
          const disabled=claimedByMain||claimedByOtherClone;
          option(unitSel,u.id,unitLabel(u)+(claimedByMain?'（本体已占用）':claimedByOtherClone?'（其他分身已绑）':''),disabled);
        }
        unitSel.value=matched?matched.id:'__saved__';
        unitSel.addEventListener('change',()=>{
          const chosenUnit=units.find(u=>u.id===unitSel.value);
          if(!chosenUnit)return;
          entry.unitId=chosenUnit.id;
          entry.name=ActionData.canonicalName(chosenUnit.fullName||chosenUnit.name)||chosenUnit.name;
          saveCloneBindings();
          setFeedback('已将分身绑定更新为“'+(chosenUnit.fullName||chosenUnit.name)+'”。');
          render();
        });

        const srcSel=make('select','clone-source-select');
        srcSel.setAttribute('aria-label',(entry.name||'复制体')+'复用的技能面板');
        for(const tpl of templates)option(srcSel,tpl.key,tpl.label);
        if(!templates.some(t=>t.key===entry.sourceKey)){
          option(srcSel,entry.sourceKey,'原模板：'+entry.sourceKey);
        }
        srcSel.value=entry.sourceKey||'player';
        srcSel.addEventListener('change',()=>{
          entry.sourceKey=srcSel.value||'player';
          saveCloneBindings();
          const tpl=templates.find(t=>t.key===entry.sourceKey);
          setFeedback('已将“'+(entry.name||'复制体')+'”切换为'+(tpl?tpl.label:'新模板')+'。');
          render();
        });

        const goBtn=button(actorKey===entry.id?'指挥中':'去指挥','text-button clone-go-btn',()=>{
          switchActor(entry.id);
        });
        goBtn.disabled=!matched||actorKey===entry.id;

        const delBtn=button('','fix-remove clone-remove-btn',()=>{
          cloneBindings=cloneBindings.filter(item=>item.id!==entry.id);
          actorPlans.delete(entry.id);
          if(pendingInsert?.actorKey===entry.id)pendingInsert=null;
          saveCloneBindings();
          if(actorKey===entry.id){
            actorKey='player';
            loadPlan(actorPlans.get('player')||newPlan());
          }
          setFeedback('已移除分身/召唤物绑定：“'+(entry.name||'复制体')+'”。');
          render();
        });
        delBtn.title='移除绑定 '+(entry.name||'');
        delBtn.setAttribute('aria-label','移除绑定 '+(entry.name||''));
        delBtn.innerHTML='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4.5 7h15M10 11v6M14 11v6M6.5 7l1 12.5h9l1-12.5M9.5 7V4.5h5V7"/></svg>';

        const btnWrap=make('span','clone-bind-btns');
        btnWrap.append(goBtn,delBtn);
        topLine.append(btnWrap);
        const selLine=make('div','clone-bind-selects');
        selLine.append(unitSel,srcSel);
        row.append(topLine,selLine);
        drawer.append(row);
      }
    }

    // 2. 绑定场上已有闲置单位（蓝方优先置顶）
    const allClaimedIds=new Set(roster().map(p=>p.unitId).filter(Boolean));
    const bindableUnits=[...units.filter(u=>!allClaimedIds.has(u.id))].sort((a,b)=>{
      const rank=f=>f==='blue'?0:f==='red'?2:1;
      return rank(a.faction)-rank(b.faction);
    });
    if(bindableUnits.length){
      drawer.append(make('div','clone-sub-label','绑定场上已有单位'));
      const bindRow=make('div','clone-action-row');
      const pickUnitSel=make('select','clone-pick-existing-unit');
      pickUnitSel.setAttribute('aria-label','选择场上待绑定的分身或召唤物');
      for(const u of bindableUnits)option(pickUnitSel,u.id,unitLabel(u));
      const pickSrcSel=make('select','clone-pick-existing-src');
      pickSrcSel.setAttribute('aria-label','选择复用的技能面板来源');
      for(const tpl of templates)option(pickSrcSel,tpl.key,tpl.label);
      pickSrcSel.value=actorKey==='player'||templates.some(t=>t.key===actorKey)?actorKey:'player';
      const bindBtn=button('绑定并指挥','text-button clone-bind-existing-btn',()=>{
        const targetUnit=units.find(u=>u.id===pickUnitSel.value);
        if(!targetUnit)return;
        const cloneId='clone:'+(nextCloneSeq++);
        const canon=ActionData.canonicalName(targetUnit.fullName||targetUnit.name)||targetUnit.name;
        const chosenSrc=pickSrcSel.value||'player';
        cloneBindings.push({id:cloneId,unitId:targetUnit.id,name:canon,sourceKey:chosenSrc});
        saveCloneBindings();
        clonePanelOpen=false;
        switchActor(cloneId);
        const tpl=templates.find(t=>t.key===chosenSrc);
        setFeedback('已绑定“'+(targetUnit.fullName||targetUnit.name)+'”（'+(tpl?tpl.label:'复用面板')+'），已切换至该单位指挥。');
        render();
      });
      bindRow.append(pickUnitSel,pickSrcSel,bindBtn);
      drawer.append(bindRow);
    }

    // 3. 新增场上分身/召唤物并绑定
    drawer.append(make('div','clone-sub-label','新增场上单位并绑定'));
    const createRow=make('div','clone-action-row');
    const newNameInp=make('input','clone-new-name');
    newNameInp.type='text';
    const defaultBaseName=actorName&&actorName!=='<user>'?actorName:'主角';
    newNameInp.placeholder='名称（如：'+defaultBaseName+'·影分身）';
    newNameInp.setAttribute('aria-label','新增分身或召唤物名称');

    const curOriginPos=actor()?.position??null;
    let readNewClonePos=null;
    if(twoD){
      const initCoord=ActionRules.parseCoord2D(curOriginPos)?curOriginPos:(ActionRules.is2DBounds(battle.bounds)?ActionRules.key2D(battle.bounds.minX,battle.bounds.minY):'0,0');
      const cg=coord2DInputGroup(initCoord,null,()=>{},'新增分身坐标');
      cg.xInput.dataset.cloneCoord='x';
      cg.yInput.dataset.cloneCoord='y';
      createRow.append(newNameInp,cg.wrap);
      readNewClonePos=()=>{
        const px=num(cg.xInput.value),py=num(cg.yInput.value);
        return Number.isSafeInteger(px)&&Number.isSafeInteger(py)?{twoD:true,px,py,pos:ActionRules.key2D(px,py)}:null;
      };
    }else{
      const initPos1D=Number.isSafeInteger(curOriginPos)?curOriginPos:(Array.isArray(battle.bounds)?battle.bounds[0]:0);
      const posInp=numberInput(initPos1D,()=>{});
      posInp.placeholder='位置';
      posInp.dataset.cloneCoord='pos1d';
      posInp.setAttribute('aria-label','新增分身位置');
      createRow.append(newNameInp,posInp);
      readNewClonePos=()=>{
        const p=num(posInp.value);
        return Number.isSafeInteger(p)?{twoD:false,p,pos:p}:null;
      };
    }

    const newSrcSel=make('select','clone-create-src');
    newSrcSel.setAttribute('aria-label','新增分身复用的技能面板');
    for(const tpl of templates)option(newSrcSel,tpl.key,tpl.label);
    newSrcSel.value=actorKey==='player'||templates.some(t=>t.key===actorKey)?actorKey:'player';

    const createBtn=button('新增并指挥','text-button clone-create-btn',()=>{
      const rawName=newNameInp.value.trim();
      const posInfo=readNewClonePos?.();
      if(!rawName){
        setFeedback('请先填写新增分身或召唤物的名称。');
        newNameInp.focus({preventScroll:true});
        return;
      }
      if(!posInfo){
        setFeedback('请填写有效的整数位置坐标。');
        return;
      }
      const unitId='manual:clone:'+Date.now()+'-'+nextCloneSeq;
      const ownFac=actor()?.faction||'blue';
      const facingDir=facing()||null;
      if(posInfo.twoD){
        battle.units.push({id:unitId,name:rawName,fullName:rawName,position:posInfo.pos,is2D:true,direction:facingDir,faction:ownFac,notes:[]});
        battle.is2D=true;
        if(!ActionRules.is2DBounds(battle.bounds))battle.bounds={is2D:true,minX:posInfo.px,maxX:posInfo.px,minY:posInfo.py,maxY:posInfo.py};
        else battle.bounds={is2D:true,minX:Math.min(posInfo.px,battle.bounds.minX),maxX:Math.max(posInfo.px,battle.bounds.maxX),minY:Math.min(posInfo.py,battle.bounds.minY),maxY:Math.max(posInfo.py,battle.bounds.maxY)};
      }else{
        battle.units.push({id:unitId,name:rawName,fullName:rawName,position:posInfo.pos,direction:facingDir,faction:ownFac,notes:[]});
        if(!battle.bounds)battle.bounds=[posInfo.p,posInfo.p];
        else battle.bounds=[Math.min(posInfo.p,battle.bounds[0]),Math.max(posInfo.p,battle.bounds[1])];
      }
      manualEdits=true;
      const cloneId='clone:'+(nextCloneSeq++);
      const chosenSrc=newSrcSel.value||'player';
      cloneBindings.push({id:cloneId,unitId,name:ActionData.canonicalName(rawName)||rawName,sourceKey:chosenSrc});
      saveCloneBindings();
      clonePanelOpen=false;
      switchActor(cloneId);
      const tpl=templates.find(t=>t.key===chosenSrc);
      setFeedback('已在 '+fmtPos(posInfo.pos)+' 新增“'+rawName+'”（'+(tpl?tpl.label:'复用面板')+'），并切换至该单位指挥。');
      render();
    });
    createRow.append(newSrcSel,createBtn);
    drawer.append(createRow);
    body.append(drawer);
  }
  const unitLabel=unit=>(unit.fullName||unit.name)+' · '+fmtPos(unit.position)+(unit.faction==='blue'?' · 蓝方':unit.faction==='red'?' · 红方':'');
  // Re-render keeps the panel open; focus returns to the control that held it (or a stable
  // neighbour when that control is gone), and is never pulled back when it moved elsewhere.
  function rerenderFix(fallback){
    const key=shadow.activeElement?.dataset?.fixKey;render();if(!key)return;
    const find=name=>[...body.querySelectorAll('[data-fix-key]')].find(node=>node.dataset.fixKey===name&&!node.disabled);
    (find(key)||find(fallback)||find('fix-summary'))?.focus({preventScroll:true});
  }
  function convertBattleDimensionForFix(to2D){
    if(to2D){
      let minX=0,maxX=6,minY=0,maxY=4;
      if(Array.isArray(battle.bounds)){minX=battle.bounds[0];maxX=battle.bounds[1];}
      battle.units=battle.units.map(u=>{
        const c=ActionRules.parseCoord2D(u.position);
        const x=c?c.x:(Number.isSafeInteger(u.position)?u.position:minX),y=c?c.y:0;
        minX=Math.min(minX,x);maxX=Math.max(maxX,x);minY=Math.min(minY,y);maxY=Math.max(maxY,y);
        const dir=u.direction===1?'E':u.direction===-1?'W':ActionRules.facing2D(u.direction);
        return {...u,position:ActionRules.key2D(x,y),is2D:true,direction:dir};
      });
      battle.bounds={is2D:true,minX,maxX,minY,maxY};
      battle.is2D=true;
    }else{
      let lo=0,hi=6;
      if(ActionRules.is2DBounds(battle.bounds)){lo=battle.bounds.minX;hi=battle.bounds.maxX;}
      battle.units=battle.units.map(u=>{
        const c=ActionRules.parseCoord2D(u.position);
        const p=c?c.x:(Number.isSafeInteger(u.position)?u.position:lo);
        lo=Math.min(lo,p);hi=Math.max(hi,p);
        const dir=u.direction==='W'||u.direction===-1?-1:u.direction==='E'||u.direction===1?1:null;
        const {is2D:_,...rest}=u;
        return {...rest,position:p,direction:dir};
      });
      battle.bounds=[lo,hi];
      battle.is2D=false;
    }
    facingOverride=null;
    manualEdits=true;
    rerenderFix('fix-dim-toggle');
  }
  function renderSettings(){
    const twoD=is2DBattle();
    const details=make('details','settings fix-panel'),summary=make('summary','','校正站位'),bound=Object.keys(actorBindings).length;
    if(manualEdits||bound)summary.append(make('span','fix-flag',[manualEdits?'已校正':'',bound?'已绑定 '+bound+' 人':''].filter(Boolean).join(' · ')));
    summary.dataset.fixKey='fix-summary';details.append(summary);details.open=fixPanelOpen;details.addEventListener('toggle',()=>{if(details.isConnected)fixPanelOpen=details.open;});
    if(twoD){
      const range=make('div','tools fix-range fix-range-2d');
      range.append(make('span','small','二维范围'));
      const b2=ActionRules.is2DBounds(battle.bounds)?battle.bounds:{is2D:true,minX:0,maxX:6,minY:0,maxY:4};
      const mkBound=(field,partner,isMin,labelTxt)=>{
        const inp=numberInput(ActionRules.is2DBounds(battle.bounds)?b2[field]:null,value=>{
          if(value==null||!Number.isSafeInteger(value))return;
          const next=ActionRules.is2DBounds(battle.bounds)?{...battle.bounds}:{is2D:true,minX:value,maxX:value,minY:0,maxY:0};
          next[field]=value;
          if(isMin&&next[field]>next[partner])next[partner]=value;
          if(!isMin&&next[partner]>next[field])next[partner]=value;
          battle.bounds=next;battle.is2D=true;manualEdits=true;rerenderFix();
        });
        inp.dataset.fixKey='bound:'+field;
        inp.setAttribute('aria-label',labelTxt);
        return inp;
      };
      const xBox=make('span','fix-range-axis');
      xBox.append(make('span','small muted','X'),mkBound('minX','maxX',true,'最小X坐标'),make('span','small muted','～'),mkBound('maxX','minX',false,'最大X坐标'));
      const yBox=make('span','fix-range-axis');
      yBox.append(make('span','small muted','Y'),mkBound('minY','maxY',true,'最小Y坐标'),make('span','small muted','～'),mkBound('maxY','minY',false,'最大Y坐标'));
      const dimBtn=button('切换为一维校正','text-button',()=>convertBattleDimensionForFix(false));
      dimBtn.dataset.fixKey='fix-dim-toggle';
      range.append(xBox,yBox,dimBtn);
      details.append(range);
    }else{
      const range=make('div','tools fix-range');range.append(make('span','small','坐标范围'));
      for(let i=0;i<2;i++){const input=numberInput(battle.bounds?.[i],value=>{if(value==null||!Number.isSafeInteger(value))return;const bounds=Array.isArray(battle.bounds)?[...battle.bounds]:[value,value];bounds[i]=value;if(bounds[0]>bounds[1])bounds[1-i]=value;battle.bounds=bounds;manualEdits=true;rerenderFix();});input.dataset.fixKey='bound:'+i;input.setAttribute('aria-label',i===0?'最小坐标':'最大坐标');range.append(input);if(i===0)range.append(make('span','small muted','～'));}
      const dimBtn=button('切换为二维校正','text-button',()=>convertBattleDimensionForFix(true));
      dimBtn.dataset.fixKey='fix-dim-toggle';
      range.append(dimBtn);
      details.append(range);
    }

    const unitsGroup=make('div','fix-group');unitsGroup.append(make('div','fix-heading','单位站位'));
    if(!battle.units.length)unitsGroup.append(make('p','fix-help','尚无单位，可在下方新增。'));
    for(const unit of battle.units){
      const row=make('div','editor-row fix-unit'+(twoD?' fix-unit-2d':'')),name=unit.fullName||unit.name;row.dataset.unitId=unit.id;row.append(make('span','unit-name',name));
      if(twoD){
        const cg=coord2DInputGroup(unit.position,battle.bounds,val=>{
          if(!val)return;
          unit.position=val;unit.is2D=true;manualEdits=true;rerenderFix();
        },unit.name+'的坐标');
        cg.xInput.dataset.fixKey='posX:'+unit.id;
        cg.yInput.dataset.fixKey='posY:'+unit.id;
        row.append(cg.wrap);
        const dirSel=make('select','fix-facing-select');
        for(const [v,t] of [['','未标面向'],['E','东 →'],['W','西 ←'],['N','北 ↑'],['S','南 ↓']])option(dirSel,v,t);
        dirSel.value=ActionRules.facing2D(unit.direction)||'';
        dirSel.dataset.fixKey='dir:'+unit.id;
        dirSel.setAttribute('aria-label',unit.name+'的面向');
        dirSel.addEventListener('change',()=>{unit.direction=dirSel.value||null;manualEdits=true;rerenderFix();});
        row.append(dirSel);
      }else{
        const pos=numberInput(unit.position,value=>{if(Number.isSafeInteger(value)){unit.position=value;manualEdits=true;rerenderFix();}});pos.dataset.fixKey='pos:'+unit.id;pos.setAttribute('aria-label',unit.name+'的位置');row.append(pos);
      }
      const faction=make('select');for(const [value,text] of [['','未知阵营'],['blue','蓝方'],['red','红方']])option(faction,value,text);faction.value=unit.faction||'';faction.dataset.fixKey='faction:'+unit.id;faction.setAttribute('aria-label',unit.name+'的阵营');faction.addEventListener('change',()=>{unit.faction=faction.value||null;manualEdits=true;rerenderFix();});row.append(faction);
      const remove=button('','fix-remove',()=>{battle.units=battle.units.filter(entry=>entry!==unit);manualEdits=true;setFeedback('已从本次站位中删除“'+name+'”；可用“恢复消息站位”撤销。');rerenderFix('fix-summary');});
      remove.dataset.fixKey='remove:'+unit.id;remove.title='删除'+name;remove.setAttribute('aria-label','删除单位 '+name);remove.innerHTML='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4.5 7h15M10 11v6M14 11v6M6.5 7l1 12.5h9l1-12.5M9.5 7V4.5h5V7"/></svg>';
      row.append(remove);unitsGroup.append(row);
    }
    const add=make('div','editor-row fix-add'),name=make('input');name.type='text';name.placeholder='新增单位名称';name.dataset.fixKey='add-name';name.setAttribute('aria-label','新增单位名称');
    if(twoD){
      const addCoord=coord2DInputGroup(null,null,()=>{},'新增单位位置');
      const addButton=button('添加','text-button',()=>{
        const px=num(addCoord.xInput.value),py=num(addCoord.yInput.value);
        if(!name.value.trim()||!Number.isSafeInteger(px)||!Number.isSafeInteger(py))return;
        const value=name.value.trim(),key=ActionRules.key2D(px,py);
        battle.units.push({id:'manual:'+Date.now(),name:value,fullName:value,position:key,is2D:true,direction:null,faction:null,notes:[]});
        battle.is2D=true;
        if(!ActionRules.is2DBounds(battle.bounds))battle.bounds={is2D:true,minX:px,maxX:px,minY:py,maxY:py};
        else battle.bounds={is2D:true,minX:Math.min(px,battle.bounds.minX),maxX:Math.max(px,battle.bounds.maxX),minY:Math.min(py,battle.bounds.minY),maxY:Math.max(py,battle.bounds.maxY)};
        manualEdits=true;rerenderFix();
      });
      addButton.dataset.fixKey='add';add.append(name,addCoord.wrap,addButton);
    }else{
      const position=numberInput(null,()=>{});position.placeholder='位置';position.setAttribute('aria-label','新增单位位置');
      const addButton=button('添加','text-button',()=>{const p=num(position.value);if(!name.value.trim()||!Number.isSafeInteger(p))return;const value=name.value.trim();battle.units.push({id:'manual:'+Date.now(),name:value,fullName:value,position:p,direction:null,faction:null,notes:[]});if(!battle.bounds)battle.bounds=[p,p];else battle.bounds=[Math.min(p,battle.bounds[0]),Math.max(p,battle.bounds[1])];manualEdits=true;rerenderFix();});
      addButton.dataset.fixKey='add';add.append(name,position,addButton);
    }
    unitsGroup.append(add);details.append(unitsGroup);

    const people=ActionData.bindableActors(data);
    if(people.length){
      const group=make('div','fix-group'),resolved=roster(),automatic=ActionData.eligibleActors(data,battle.units,{}),unitOf=id=>battle.units.find(unit=>unit.id===id);
      group.append(make('div','fix-heading','绑定行动者'),make('p','fix-help','用户名或关系列表中的名字与正文站位写法不一致时，在这里指定对应的单位。'));
      for(const person of people){
        const current=resolved.find(entry=>entry.key===person.key),fixed=!!current?.bound,autoUnit=unitOf(fixed?automatic.find(entry=>entry.key===person.key)?.unitId:current?.unitId);
        const row=make('label','bind-row'),select=make('select','bind-select');row.append(make('span','bind-name',(person.isPlayer?'你 · ':'')+(person.name||'<user>')));
        option(select,'',autoUnit?'自动：'+unitLabel(autoUnit):'自动：未找到同名单位');for(const unit of battle.units)option(select,unit.id,unitLabel(unit));
        select.value=fixed?current.unitId:'';select.dataset.fixKey='bind:'+person.key;select.setAttribute('aria-label',(person.isPlayer?'你':person.name)+'对应的单位');select.disabled=!battle.units.length;
        select.addEventListener('change',()=>{
          const unit=unitOf(select.value);
          if(unit){for(const [key,value] of Object.entries(actorBindings))if(key!==person.key&&value?.unitId===unit.id)delete actorBindings[key];actorBindings[person.key]={unitId:unit.id,name:ActionData.canonicalName(unit.fullName||unit.name)};}
          else delete actorBindings[person.key];
          saveBindings();setFeedback(unit?'已将'+(person.isPlayer?'你':person.name)+'绑定到“'+(unit.fullName||unit.name)+'”。':'已改回自动匹配。');rerenderFix();
        });
        row.append(select);group.append(row);
      }
      details.append(group);
    }

    const actions=make('div','fix-actions'),reset=button('恢复消息站位','text-button fix-reset',()=>{battle=battleSignature?JSON.parse(battleSignature):{units:[],bounds:null};manualEdits=false;setFeedback('已恢复为消息中读取到的站位。');rerenderFix('fix-summary');});
    reset.dataset.fixKey='reset';reset.disabled=!manualEdits;reset.title='撤销所有修改、删除与新增，重新使用消息中的站位';reset.setAttribute('aria-label','重置所有单位：恢复消息中的站位');
    actions.append(reset,make('p','fix-help','站位校正只用于本次行动选择，不改写聊天或MVU；新站位出现后重新读取。绑定按聊天保存在本设备。'));
    details.append(actions);body.append(details);
  }
  // 行动类别标题前的图标与正文战斗面板、战斗目录一致：战术动作＝骑士，攻击行动＝准星。
  function categoryTitle(slot,title){
    const node=make('span','category-title'),icon=make('span','category-icon');icon.setAttribute('aria-hidden','true');
    const glyph=categoryIcons[slot];icon.style.color=glyph.color;icon.innerHTML='<svg viewBox="'+glyph.viewBox+'" fill="currentColor" focusable="false">'+glyph.paths.map(d=>'<path d="'+d+'"/>').join('')+'</svg>';
    node.append(icon,make('span','category-name',title));return node;
  }
// 位移标识：只认效果数值中的 [位移: X] 标记（与位移解析 ActionMovement 相同），
  // 名称、标签或描述里出现“位移”二字不算。用于技能卡右上角与各处效果名称之后。
  const movementMarkSvg='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M2.5 12h2.2M7.4 12h2.2M12.3 12h8.4M16.6 7.6 21 12l-4.4 4.4"/></svg>';
  const movementMarkerPattern=/\[\s*位移\s*:\s*\d+\s*\]/g;
  // Effect values only: keys starting with "_" are metadata and keys themselves are names.
  function markerText(value){return typeof value==='string'?value:Array.isArray(value)?value.map(markerText).join('\n'):value&&typeof value==='object'?Object.entries(value).filter(([key])=>!key.startsWith('_')).map(([,item])=>markerText(item)).join('\n'):'';}
  function movementMarkers(value){return (markerText(value).replace(/[【［]/g,'[').replace(/[】］]/g,']').replace(/：/g,':').match(movementMarkerPattern)||[]).length;}
  function movementFlags(skill){return !skill||skill.builtin?[]:ActionRules.effectEntries(skill.effects).map(entry=>movementMarkers(entry.value)>0);}
  function movementCount(skill){return !skill||skill.builtin?0:ActionRules.effectEntries(skill.effects).reduce((total,entry)=>total+movementMarkers(entry.value),0);}
  // An item's shared effect list spans its sibling active skills, one per effect.
  function itemMovementFlags(meta){return meta.effectLabels.map((_,index)=>{const sibling=allSkills().find(skill=>skill.itemEffectMapping?.itemId===meta.itemId&&skill.itemEffectMapping.effectIndex===index);return movementCount(sibling)>0;});}
  function movementMark(cls,title='位移效果'){const mark=make('span','move-mark'+(cls?' '+cls:''));mark.title=title;mark.setAttribute('role','img');mark.setAttribute('aria-label',title);mark.innerHTML=movementMarkSvg;return mark;}
  // Builds a title whose text stays exactly `before + after`, with the mark between them.
  function markedTitle(cls,before,after,marked){const node=make('strong',cls);node.append(doc.createTextNode(before));if(marked)node.append(movementMark('inline-move'));if(after)node.append(doc.createTextNode(after));return node;}
  const resourceIconPaths={HP:'<path d="M12 21s-9-5.4-9-12a5 5 0 0 1 9-3 5 5 0 0 1 9 3c0 6.6-9 12-9 12Z"/>',MP:'<path d="M12 2S4 11 4 16a8 8 0 0 0 16 0c0-5-8-14-8-14Z"/><path d="M7 15c0 3 1 5 4 5" fill="none" stroke="#fff" stroke-opacity=".45" stroke-width="1.5" stroke-linecap="round"/>',SP:'<path d="M14 1 3 14h8l-1 9L21 9h-8l1-8Z"/>'};
// 消耗行：“动作”“攻击”前加与“战术动作”“攻击行动”标题相同的图标；XXXHP / XXXMP / XXXSP 用资源栏的色块与图标，
  // 保持原文“数字在前、字母在后”的写法，也识别“X%最大HP”“X%当前MP”。只包裹文字，消耗行的文字内容不变。
  // resourceIconPaths（与资源栏共用）由构建脚本从 resourceBadge 中提取后插在本段之前。
  const costPattern=/(动作|攻击)(?![\u4e00-\u9fff])|(动作|攻击)(?=[与和及或])|(\d+(?:\.\d+)?[%％]?)\s*(?:(?:最大|当前)\s*)?(HP|MP|SP|hp|mp|sp)(?![A-Za-z])/g;
  function costSlotChip(slot){
    const kind=slot==='动作'?'action':'attack',glyph=categoryIcons[kind],chip=make('span','cost-slot cost-'+kind),icon=make('span','cost-icon');
    icon.setAttribute('aria-hidden','true');icon.style.color=glyph.color;
    icon.innerHTML='<svg viewBox="'+glyph.viewBox+'" fill="currentColor" focusable="false">'+glyph.paths.map(d=>'<path d="'+d+'"/>').join('')+'</svg>';
    chip.append(icon,doc.createTextNode(slot));return chip;
  }
  function costResourceChip(text,unit){
    const key=unit.toUpperCase(),chip=make('span','resource-tag cost-resource resource-'+key.toLowerCase()),icon=make('span','resource-icon');
    icon.setAttribute('aria-hidden','true');icon.innerHTML='<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">'+resourceIconPaths[key]+'</svg>';
    chip.append(icon,make('span','resource-text',text));return chip;
  }
  function costLine(text){
    const line=make('div','cost');let at=0;
    for(const match of text.matchAll(costPattern)){
      if(match.index>at)line.append(doc.createTextNode(text.slice(at,match.index)));
      const slot=match[1]||match[2];
      line.append(slot?costSlotChip(slot):costResourceChip(match[0],match[4]));
      at=match.index+match[0].length;
    }
    if(at<text.length)line.append(doc.createTextNode(text.slice(at)));
    return line;
  }
// 特殊行动：消耗精确写为“无”或“无: 无”的主动技能；技能中只带 [消耗: 无] / [消耗: 无: 无] 标记的效果（技能本身消耗动作或攻击，
  // 这条效果可以免费单独使用，列为“技能名 · 效果名”）；以及效果中只带这两种标记的装备与道具效果。
  // v1.5.3 增强：
  // 1. 多效果技能拆分 [消耗: 无] 子效果时，先在完整效果集上执行目标项与有效距离映射（修复“雪匿”类技能本体报“目标项数多于效果条数”及子效果丢失目标标签的问题）；
  // 2. 带非自身目标/有效距离/位移标记的特殊行动支持完整的坐标轴选人/选点与位移推演；
  // 3. 在“自定义序列”模式下，特殊行动直接作为序列步骤加入，可排在任意两步之间并支持拖动调序；
  // 4. “意图与用法”选填栏在特殊行动中默认展开（常规技能中默认折叠）。
  const freeCost=value=>ActionRules.isFreeCost(value);
  const allFree=markers=>markers.length>0&&markers.every(freeCost);
  function fmtFreeCostText(cost){
    const raw=String(cost??'').trim();
    if(!raw||/^(?:无|無|无消耗|無消耗)(?:\s*[:：]\s*(?:无|無|无消耗|無消耗))?$/.test(raw))return '无';
    return raw;
  }

  const freeCanon=value=>String(value??'').replace(/：/g,':').replace(/（/g,'(').replace(/）/g,')').replace(/[【［]/g,'[').replace(/[】］]/g,']').replace(/／/g,'/').replace(/＋/g,'+').trim();
  function freeUnbox(value){
    let res=freeCanon(value);
    while((res[0]==='('&&res.at(-1)===')')||(res[0]==='['&&res.at(-1)===']')){
      const open=res[0],close=res.at(-1);let depth=0,enclosed=true;
      for(let i=0;i<res.length;i++){
        if(res[i]===open)depth++;
        else if(res[i]===close)depth--;
        if(depth===0&&i<res.length-1){enclosed=false;break;}
      }
      if(!enclosed||depth)break;
      res=res.slice(1,-1).trim();
    }
    return res;
  }
  function freeSplitSlash(value){
    const parts=[];let start=0;const stack=[],close={'[':']','(':')','{':'}'};
    for(let i=0;i<value.length;i++){
      if(close[value[i]])stack.push(close[value[i]]);
      else if(value[i]===stack.at(-1))stack.pop();
      else if(!stack.length&&value[i]==='/'){if(value.slice(start,i).trim())parts.push(value.slice(start,i).trim());start=i+1;}
    }
    if(value.slice(start).trim())parts.push(value.slice(start).trim());
    return parts;
  }
  const isFreeTargetTag=tag=>/^目标类型\s*:/.test(freeCanon(tag))||ActionRules.parseSkill({tags:[tag],cost:''}).targets.some(t=>t.kind!=='manual');
  const isFreeRangeTag=tag=>/^有效距离\s*:/.test(freeCanon(tag));
  const isFreeTrajTag=tag=>/^(?:轨迹|軌跡)\s*:/.test(freeCanon(tag));
  function skillTargetPool(tags){
    const norm=ActionRules.normalizeTags(tags);
    const targets=norm.filter(isFreeTargetTag).flatMap(t=>freeSplitSlash(freeUnbox(freeCanon(t).replace(/^目标类型\s*:\s*/,''))).map(freeUnbox));
    const ranges=norm.filter(isFreeRangeTag).flatMap(t=>freeSplitSlash(freeUnbox(freeCanon(t).replace(/^有效距离\s*:\s*/,''))).map(freeUnbox));
    const trajs=norm.filter(isFreeTrajTag).flatMap(t=>freeSplitSlash(freeUnbox(freeCanon(t).replace(/^(?:轨迹|軌跡)\s*:\s*/,''))).map(freeUnbox));
    const base=norm.filter(t=>!isFreeTargetTag(t)&&!isFreeRangeTag(t)&&!isFreeTrajTag(t));
    return {base,targets,ranges,trajs};
  }
  function projectSkillPoolTags(pool,indices){
    const valid=indices.filter(i=>Number.isInteger(i)&&i>=0&&i<pool.targets.length);
    if(!valid.length){
      return [
        ...pool.base,
        ...(pool.ranges.length===1&&!pool.targets.length?['有效距离: '+pool.ranges[0]]:[]),
        ...(pool.trajs.length===1&&!pool.targets.length?['轨迹: '+pool.trajs[0]]:[]),
      ];
    }
    const targetTag=valid.map(i=>pool.targets[i]).join('/');
    const rangeParts=pool.ranges.length?valid.map(i=>pool.ranges[i]??(pool.ranges.length===1?pool.ranges[0]:null)).filter(Boolean):[];
    const trajParts=pool.trajs.length?valid.map(i=>pool.trajs[i]??(pool.trajs.length===1?pool.trajs[0]:null)).filter(Boolean):[];
    return [
      ...pool.base,
      targetTag,
      ...(rangeParts.length?['有效距离: '+rangeParts.join('/')]:[]),
      ...(trajParts.length?['轨迹: '+trajParts.join('/')]:[]),
    ];
  }

  function classifySubEffectMarkers(markers){
    if(!markers.length)return null;
    const parsed=markers.map(m=>ActionRules.parseCost(m));
    if(parsed.every(p=>p.free))return {kind:'free',cost:markers.join('；'),slots:[],costMode:'all',markers};
    if(parsed.every(p=>p.declared)&&parsed.some(p=>p.slots.length>0)){
      const slots=['action','attack'].filter(s=>parsed.some(p=>p.slots.includes(s)));
      const nonFree=parsed.filter(p=>!p.free);
      const costMode=slots.length>1&&nonFree.length>0&&nonFree.every(p=>p.costMode==='choice')?'choice':'all';
      return {kind:'slot',cost:markers.join('；'),slots,costMode,markers};
    }
    return null;
  }
  function isRedundantSingleFreeSkill(skill,entries,classified){
    if(entries.length!==1||classified[0]?.kind!=='free')return false;
    if(/被动|被動/.test(String(skill?.type||''))||!freeCost(skill?.cost))return false;
    return freeCanon(classified[0].cost)===freeCanon(skill.cost)||fmtFreeCostText(classified[0].cost)==='无';
  }
  function parentKeepsActiveRemainder(skill,keepCount,splitCount){
    if(keepCount===0)return false;
    if(splitCount===0)return true;
    const topParsed=ActionRules.parseCost(skill?.cost);
    if(topParsed.slots.length>0)return true;
    if(topParsed.free&&!/被动|被動/.test(String(skill?.type||''))&&!/^(?:无消耗|無消耗)$/.test(String(skill?.cost||'').trim()))return true;
    return false;
  }

  function isFreeSkill(skill){
    if(!skill||skill.builtin||skill.skillSubEffect)return false;
    if(skill.skillFreeEffect)return true;
    if(skill.itemKind)return allFree(skill.itemCostMarkers||[]);
    return freeCost(skill.cost);
  }
  function freeNeedsAxisTarget(skill){
    if(!skill)return false;
    if(skill.itemTargetChoices?.length||skill.itemEffectMapping||skill.itemTargetError||skill.targetEffectError)return true;
    if(parsedMovement(skill).length>0)return true;
    return Array.isArray(skill.targets)&&skill.targets.some(t=>t.kind!=='manual'&&t.kind!=='self');
  }
  function freeEffectEntries(skill){
    const entries=ActionRules.effectEntries(skill?.effects);
    if(!entries.length)return [];
    const classified=entries.map(entry=>classifySubEffectMarkers(ActionItems.costMarkers(entry.value)));
    if(isRedundantSingleFreeSkill(skill,entries,classified))return [];
    return entries.map((entry,index)=>({...entry,index,subInfo:classified[index]})).filter(entry=>!!entry.subInfo);
  }
  function withoutFreeEffects(skill){
    if(!skill)return null;
    const entries=ActionRules.effectEntries(skill.effects);
    const classified=entries.map(entry=>classifySubEffectMarkers(ActionItems.costMarkers(entry.value)));
    if(isRedundantSingleFreeSkill(skill,entries,classified))return skill;
    const splitCount=classified.filter(Boolean).length;
    if(splitCount===0)return skill;
    const keep=entries.map((entry,index)=>({...entry,index})).filter((_,index)=>!classified[index]);
    if(!parentKeepsActiveRemainder(skill,keep.length,splitCount))return null;
    let projectedTags=skill.tags;
    if(keep.length>0){
      const pool=skillTargetPool(skill.tags);
      if(pool.targets.length>1){
        const mapping=ActionRules.effectTargetMapping(pool.targets.length,entries.length);
        if(!mapping.error){
          const used=mapping.complete
            ?[...new Set(keep.map(e=>mapping.indexes[e.index]).filter(i=>i!=null))].sort((a,b)=>a-b)
            :[...new Set(keep.flatMap(e=>mapping.domains[e.index]||[]))].sort((a,b)=>a-b).slice(0,keep.length);
          projectedTags=projectSkillPoolTags(pool,used);
        }
      }
    }
    if(Array.isArray(skill.effects))return {...skill,tags:projectedTags,effects:keep.map(entry=>entry.value)};
    const effects={};keep.forEach((entry,index)=>{let key=entry.label||'效果'+(index+1);while(Object.prototype.hasOwnProperty.call(effects,key))key+='·'+(index+1);effects[key]=entry.value;});
    return {...skill,tags:projectedTags,effects};
  }
  function skillFreeEffects(skill){
    const subList=freeEffectEntries(skill);
    if(!subList.length)return [];
    const allEntries=ActionRules.effectEntries(skill.effects),pool=skillTargetPool(skill.tags);
    const keepCount=allEntries.length-subList.length;
    const parentActive=parentKeepsActiveRemainder(skill,keepCount,subList.length);
    const directSubAlign=!parentActive&&pool.targets.length>1&&pool.targets.length===subList.length&&pool.targets.length!==allEntries.length;
    const mapping=!directSubAlign&&pool.targets.length>0?ActionRules.effectTargetMapping(pool.targets.length,allEntries.length):null;
    const used=new Set();
    return subList.map((entry,subOrdinal)=>{
      const label=entry.label||'效果'+(entry.index+1);let key=label;if(used.has(key))key+='#'+entry.index;used.add(key);
      const localTags=ActionItems.localTargetTags?ActionItems.localTargetTags({name:label,value:entry.value}):[];
      const withLocal=tagsArr=>localTags.length&&ActionItems.mergeTags?ActionItems.mergeTags(tagsArr,localTags):tagsArr;
      let targetInfo={tags:withLocal([...pool.base])};
      if(!pool.targets.length){
        const fallbackBase=[...pool.base,...(pool.ranges.length===1?['有效距离: '+pool.ranges[0]]:[]),...(pool.trajs.length===1?['轨迹: '+pool.trajs[0]]:[])];
        targetInfo={tags:withLocal(fallbackBase)};
      }else if(pool.targets.length===1){
        targetInfo={tags:withLocal(projectSkillPoolTags(pool,[0]))};
      }else if(directSubAlign){
        targetInfo={tags:withLocal(projectSkillPoolTags(pool,[subOrdinal])),itemTargetIndex:subOrdinal};
      }else if(mapping&&!mapping.error){
        const matched=mapping.indexes[entry.index],domain=mapping.domains[entry.index]||[];
        if(matched!=null){
          targetInfo={tags:withLocal(projectSkillPoolTags(pool,[matched])),itemTargetIndex:matched};
        }else if(domain.length>1){
          targetInfo={tags:withLocal([...pool.base]),itemTargetChoices:domain.map(tIdx=>({index:tIdx,label:'目标项 '+(tIdx+1)+' · '+pool.targets[tIdx]+' · 有效距离: '+(pool.ranges[tIdx]||'待补充'),tags:withLocal(projectSkillPoolTags(pool,[tIdx]))}))};
        }
      }
      const isFreeSub=entry.subInfo.kind==='free';
      const parentCostNote=skill.cost&&!/^(?:无|無|无消耗|無消耗)$/.test(String(skill.cost).trim())?'（本体消耗：'+skill.cost+'）':'';
      return {
        id:skill.id+(isFreeSub?':free:':':sub:')+encodeURIComponent(key),
        name:skill.name+' · '+label,
        displayName:skill.name+' · '+label,
        type:'主动',
        cost:entry.subInfo.cost,
        ...targetInfo,
        effects:{[label]:entry.value},
        description:skill.description||'',
        quality:skill.quality,
        ...(isFreeSub
          ?{skillFreeEffect:true}
          :{skillSubEffect:true,subSlots:entry.subInfo.slots,subCostMode:entry.subInfo.costMode}),
        parentSkillId:skill.id,
        sourceNote:'技能：'+skill.name+parentCostNote,
      };
    });
  }

  let freeCache={source:null,list:[]};
  function freeSkills(){
    const parsed=allSkills();if(freeCache.source===parsed)return freeCache.list;
    const list=parsed.filter(skill=>!skill.builtin&&isFreeSkill(skill));
    freeCache={source:parsed,list};return list;
  }

  function freeSummary(){
    if(typeof isCustomOrder==='function'&&isCustomOrder())return '';
    const names=Object.values(freeSelection).map(state=>state.name);
    return names.length?'特殊行动：'+names.join('、'):'';
  }

  function ascensionOriginTag(skill){
    if(!skill?.ascensionActive||!skill.ascensionLabel)return '';
    const src=String(skill.itemSource||'').trim();
    return src&&!src.includes(skill.ascensionLabel)?skill.ascensionLabel+'「'+src+'」':skill.ascensionLabel;
  }

  function composeFree(){
    const lines=[],errors=[],skills=freeSkills(),byId=new Map(skills.map(s=>[s.id,s]));
    for(const [id,state] of Object.entries(freeSelection)){
      const live=byId.get(id);
      if(!live){
        errors.push(state.name+'已不在当前角色的特殊行动中，请取消这项安排。');
        const usage=state.usage.trim(),ascHead=state.ascensionOrigin?state.ascensionOrigin+'；':'';
        lines.push('使用特殊行动: '+state.name+'（'+ascHead+'消耗: '+fmtFreeCostText(state.cost)+(usage?'；'+usage:'')+'）');
        continue;
      }
      const slotKey='free:'+id;
      if(freeNeedsAxisTarget(live)&&selection[slotKey]){
        const res=composeSkillSlot(slotKey);
        errors.push(...res.errors);
        if(res.line)lines.push(res.line);
      }else{
        const usage=state.usage.trim(),ascTag=ascensionOriginTag(live),ascHead=ascTag?ascTag+'；':'';
        lines.push('使用特殊行动: '+live.name+'（'+ascHead+'消耗: '+fmtFreeCostText(live.cost)+(usage?'；'+usage:'')+'）');
      }
    }
    return {lines,errors};
  }

  const findFreeCard=id=>()=>Array.from(body.querySelectorAll('.free-section .free-card')).find(card=>card.dataset.skillId===id);
  function toggleFree(id,name){
    const skill=freeSkills().find(s=>s.id===id)||skillById.get(id);
    if(typeof isCustomOrder==='function'&&isCustomOrder()){
      if(!skill)return;
      const stepId='step:'+(++nextStepSeq);
      selection[stepId]={category:'free',id:skill.id,snapshot:skill,signature:skillSignature(skill),usage:'',usageOpen:true,itemTargetChoice:null,effectBindings:{},editing:false,movementChoices:{},movementSettings:{},manualMovements:{},targets:newTargetStates(skill)};
      const placed=typeof insertOrPushSequenceStep==='function'?insertOrPushSequenceStep({id:stepId,type:'skill',category:'free'}):(customSequence.push({id:stepId,type:'skill',category:'free'}),{stepNumber:customSequence.length,inserted:false});
      categoryCollapsed.free=false;
      if(freeNeedsAxisTarget(skill)){
        const entry=movementEntries(stepId).find(item=>item.ready);
        setTargetFocus(entry?{slot:stepId,index:entry.targetIndex,moveKey:entry.key}:{slot:stepId,index:0});
      }else{
        focusTarget={slot:stepId,index:0};choiceFocus=null;
      }
      const disp=skill.displayName||name;
      setFeedback(placed.inserted
        ?'已在「'+placed.anchorName+'」'+(placed.mode==='before'?'前面':'后面')+'插入第 '+placed.stepNumber+' 步（特殊行动）：'+disp+'，后续站位与射程已同步推演。'
        :'已加入第 '+placed.stepNumber+' 步（特殊行动）：'+disp+'。');
      savePlan();render(findFreeCard(id));
      return;
    }
    const slotKey='free:'+id;
    if(freeSelection[id]){
      delete freeSelection[id];
      delete selection[slotKey];
      for(const key of executionSlots())revalidateMovementChoices(key);
      setFeedback('已取消特殊行动：'+name+'。');
    }else{
      freeSelection[id]={name,cost:skill?.cost||'',ascensionOrigin:ascensionOriginTag(skill),usage:'',usageOpen:true};
      if(skill&&freeNeedsAxisTarget(skill)){
        selection[slotKey]={category:'free',id:skill.id,snapshot:skill,signature:skillSignature(skill),usage:'',usageOpen:true,itemTargetChoice:null,effectBindings:{},editing:false,movementChoices:{},movementSettings:{},manualMovements:{},targets:newTargetStates(skill)};
        const entry=movementEntries(slotKey).find(item=>item.ready);
        setTargetFocus(entry?{slot:slotKey,index:entry.targetIndex,moveKey:entry.key}:{slot:slotKey,index:0});
        setFeedback('已加入特殊行动：'+name+'，请在下方或坐标轴选择目标。');
      }else{
        setFeedback('已加入特殊行动：'+name+'。特殊行动不占用动作或攻击，可多选。');
      }
    }
    savePlan();render(findFreeCard(id));
  }

  function toggleFreeCategory(){categoryCollapsed.free=!categoryCollapsed.free;savePlan();render();}
  function freeIcon(){
    const icon=make('span','skill-icon');icon.setAttribute('aria-hidden','true');
    icon.innerHTML='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M11 3.5 12.9 9l5.6 1.9-5.6 1.9L11 18.3l-1.9-5.5-5.6-1.9L9.1 9Z"/><path d="M18.5 15.5l.8 2.2 2.2.8-2.2.8-.8 2.2-.8-2.2-2.2-.8 2.2-.8Z"/></svg>';
    return icon;
  }

  function renderSimpleFreeStep(stepId,skill,stateObj,parent,isCustom){
    const block=make('div',isCustom?'chosen-detail free-chosen':'free-chosen'),head=make('div','chosen-heading');
    if(isCustom)block.dataset.slot=stepId;
    block.dataset.skillId=skill.id;
    const dispName=skill.displayName||skill.name;
    if(isCustom){
      const stepNum=sequenceNumberOf(stepId),idx=stepNum-1;
      const activeIns=typeof activePendingInsert==='function'?activePendingInsert():null;
      block.classList.toggle('is-focused-step',focusTarget?.slot===stepId);
      const titleGroup=make('div','chosen-title-group');
      titleGroup.append(make('span','step-order-pill','第 '+stepNum+' 步'),applyQuality(make('strong','',dispName),skill));
      const controls=make('div','chosen-actions');
      const insBefore=button('+ 前插','text-button step-insert-before'+(activeIns?.stepId===stepId&&activeIns.mode==='before'?' is-active':''),()=>beginInsertRelative(actorKey,stepId,'before',dispName));
      insBefore.title='在此行动前面插入新行动';
      const insAfter=button('+ 后插','text-button step-insert-after'+(activeIns?.stepId===stepId&&activeIns.mode==='after'?' is-active':''),()=>beginInsertRelative(actorKey,stepId,'after',dispName));
      insAfter.title='在此行动后面插入新行动';
      const up=button('↑ 前移','text-button',()=>moveSequenceStep(stepId,-1));up.disabled=idx<=0;
      const down=button('↓ 后移','text-button',()=>moveSequenceStep(stepId,1));down.disabled=idx<0||idx>=customSequence.length-1;
      controls.append(insBefore,insAfter,up,down,button('移除此步','text-button',()=>removeSequenceStep(stepId)));
      head.append(titleGroup,controls);
    }else{
      head.append(applyQuality(make('strong','',dispName),skill));
      const controls=make('div','chosen-actions');
      if(typeof beginInsertRelative==='function'){
        const insBefore=button('+ 前插','text-button step-insert-before',()=>beginInsertRelative(actorKey,'free:'+skill.id,'before',dispName));
        insBefore.title='切换自定义序列并在此行动前面插入新行动';
        const insAfter=button('+ 后插','text-button step-insert-after',()=>beginInsertRelative(actorKey,'free:'+skill.id,'after',dispName));
        insAfter.title='切换自定义序列并在此行动后面插入新行动';
        controls.append(insBefore,insAfter);
      }
      controls.append(button('取消选择','text-button',()=>toggleFree(skill.id,stateObj.name)));
      head.append(controls);
    }
    block.append(head);
    const description=make('details');description.append(make('summary','','效果与描述'),make('div','detail-text',effectText(skill.effects)+(skill.description?'\n'+skill.description:'')));block.append(description);
    const usageBox=make('details','usage-details free-usage-details');
    usageBox.open=stateObj.usageOpen!==false;
    usageBox.addEventListener('toggle',()=>{if(usageBox.isConnected)stateObj.usageOpen=usageBox.open;});
    const usageSummary=make('summary','','意图与用法（选填）');
    const usage=make('textarea','free-usage');
    usage.value=stateObj.usage||'';
    usage.placeholder='选填：目标、时机、施加意图或具体用法，例如“攻击前对自身使用”。';
    usage.setAttribute('aria-label',(skill.displayName||skill.name)+'的意图与用法');
    usage.addEventListener('input',()=>{stateObj.usage=usage.value;updatePreview();});
    usageBox.append(usageSummary,usage);
    block.append(usageBox);
    parent.append(block);
  }

  function renderFreeActions(){
    const skills=freeSkills();
    const isCustom=typeof isCustomOrder==='function'&&isCustomOrder();
    const customFreeSteps=isCustom?customSequence.filter(s=>s.type==='skill'&&s.category==='free'):[];
    const stale=!isCustom?Object.entries(freeSelection).filter(([id])=>!skills.some(skill=>skill.id===id)):[];
    if(!skills.length&&!stale.length&&!customFreeSteps.length)return;
    // Sync normal-mode axis-backed free skills if MVU refreshed
    if(!isCustom){
      for(const [id,state] of Object.entries(freeSelection)){
        const live=skills.find(s=>s.id===id);
        const slotKey='free:'+id;
        if(live&&freeNeedsAxisTarget(live)&&!selection[slotKey]){
          selection[slotKey]={category:'free',id:live.id,snapshot:live,signature:skillSignature(live),usage:state.usage||'',usageOpen:state.usageOpen!==false,itemTargetChoice:null,effectBindings:{},editing:false,movementChoices:{},movementSettings:{},manualMovements:{},targets:newTargetStates(live)};
        }else if((!live||!freeNeedsAxisTarget(live))&&selection[slotKey]){
          state.usage=selection[slotKey].usage||state.usage||'';
          delete selection[slotKey];
        }
      }
    }
    const collapsed=!!categoryCollapsed.free,section=make('section','section free-section'+(collapsed?' is-collapsed':'')),heading=make('h2','section-title category-heading');
    const toggle=button('','category-toggle',toggleFreeCategory),content=make('div','category-content'),chevron=make('span','category-chevron'),summary=make('span','category-summary');
    chevron.setAttribute('aria-hidden','true');content.id='action-picker-category-free';content.hidden=collapsed;toggle.setAttribute('aria-controls',content.id);toggle.setAttribute('aria-expanded',String(!collapsed));
    if(isCustom){
      if(customFreeSteps.length){
        const anyCfg=customFreeSteps.some(s=>{const sk=selectedSkill(s.id);return !sk||selectionIssue(s.id)||(freeNeedsAxisTarget(sk)&&selectionStatus(s.id)!=='ready');});
        summary.textContent='已排 '+customFreeSteps.length+' 步：'+customFreeSteps.map(s=>'#'+sequenceNumberOf(s.id)+' '+(selectedSkill(s.id)?.name||selection[s.id]?.snapshot?.name||'特殊行动')).join('、');
        summary.classList.add(anyCfg?'is-configuring':'is-ready');
      }else{
        summary.textContent='自定义序列 · 点击卡片按顺序排入步骤';
      }
    }else{
      const chosen=Object.values(freeSelection).map(state=>state.name);
      const anyCfg=Object.keys(freeSelection).some(id=>{const sk=skills.find(s=>s.id===id);return sk&&freeNeedsAxisTarget(sk)&&selection['free:'+id]&&selectionStatus('free:'+id)!=='ready';});
      summary.textContent=chosen.length?'已选择 '+chosen.length+' 项：'+chosen.join('、'):'未选择 · 可多选';
      if(chosen.length)summary.classList.add(anyCfg?'is-configuring':'is-ready');
    }
    toggle.append(categoryTitle('free','特殊行动'),summary,chevron);heading.append(toggle);section.append(heading,content);
    content.append(make('p','free-help',isCustom?'不占用动作或攻击的特殊行动（消耗为“无”或“无: 资源”）：点击卡片加入执行序列，可排在任意两步之间，带目标项的条目支持坐标轴选点与选人。':'不占用动作或攻击的特殊行动（消耗为“无”或“无: 资源”）：可多选，并可与动作、攻击同时安排。'));
    const list=make('div','skill-list free-list');
    for(const skill of skills){
      const matches=isCustom?customFreeSteps.filter(s=>selection[s.id]?.id===skill.id):[];
      const state=!isCustom?freeSelection[skill.id]:null;
      const picked=isCustom?matches.length>0:!!state;
      const needsAxis=freeNeedsAxisTarget(skill);
      const configuring=picked&&(isCustom?matches.some(s=>needsAxis&&selectionStatus(s.id)!=='ready'):(needsAxis&&selection['free:'+skill.id]&&selectionStatus('free:'+skill.id)!=='ready'));
      const cardStatus=!picked?'':configuring?'configuring':'ready';
      const statusLabel=!picked?'':isCustom?(matches.length===1?'第'+sequenceNumberOf(matches[0].id)+'步·'+(configuring?'选择中':'已选'):'第'+matches.map(s=>sequenceNumberOf(s.id)).join('、')+'步'):(configuring?'选择中':'已选');
      const card=button('','skill free-card'+(picked?' selected is-'+cardStatus:''),()=>toggleFree(skill.id,skill.name));
      card.dataset.skillId=skill.id;applyQuality(card,skill);card.setAttribute('aria-pressed',String(picked));
      const row=make('div','skill-heading'),name=make('div','skill-name',skill.displayName||skill.name);name.append(make('small','quality-label',skill.qualityBadge||qualityName(skill)||'主动'));
      row.append(freeIcon(),name,make('span','skill-status',statusLabel));
      const moves=movementCount(skill);if(moves){card.classList.add('has-move');card.append(movementMark('card-move','含位移效果 · '+moves+' 段'));}
      card.append(row,costLine('消耗：'+(skill.cost||'无')));
      if(skill.sourceNote)card.append(make('div','small',skill.sourceNote));
      const tags=make('div','tags');for(const tag of skill.tags)tags.append(SkillTags.chip(doc,tag));card.append(tags);
      for(const choice of skill.itemTargetChoices||[])tags.append(make('span','tag',choice.label));
      list.append(card);
    }
    for(const [id,state] of stale){
      const card=button('','skill free-card is-unavailable',()=>toggleFree(id,state.name));card.dataset.skillId=id;card.setAttribute('aria-pressed','true');
      const row=make('div','skill-heading');row.append(freeIcon(),make('div','skill-name',state.name),make('span','skill-status','已失效 · 点击取消'));
      card.append(row,make('div','small','这项已不在当前角色的特殊行动中。'));list.append(card);
    }
    content.append(list);
    if(isCustom){
      if(customFreeSteps.length){
        const detailWrap=make('div','free-steps-wrap');
        for(const step of customFreeSteps){
          const sk=selectedSkill(step.id);
          if(!sk)continue;
          if(freeNeedsAxisTarget(sk))renderTargets(step.id,sk,detailWrap);
          else renderSimpleFreeStep(step.id,sk,selection[step.id],detailWrap,true);
        }
        content.append(detailWrap);
      }
    }else{
      const picked=Object.entries(freeSelection).filter(([id])=>skills.some(skill=>skill.id===id));
      if(picked.length){
        const detail=make('div','chosen-detail free-detail');
        for(const [id,state] of picked){
          const skill=skills.find(entry=>entry.id===id),slotKey='free:'+id;
          if(freeNeedsAxisTarget(skill)&&selection[slotKey]){
            selection[slotKey].usage=state.usage||selection[slotKey].usage||'';
            renderTargets(slotKey,selectedSkill(slotKey),detail,{onCancel:()=>toggleFree(id,state.name),syncFreeState:state});
          }else{
            renderSimpleFreeStep(slotKey,skill,state,detail,false);
          }
        }
        content.append(detail);
      }
    }
    MCNameBadge.decorate(summary);body.append(section);
  }
// 特殊动作（与世界书 v1.5.16 一致）：移动、疾跑、蓄力、定位、探察、逃跑。
  // - 蓄力、定位的数值按当前行动者的生命层级写出（增伤 10+层级×5%，命中 +层级）；读不到层级时写公式。
  // - 疾跑消耗 1 动作 + 1 攻击（两类都占用，沿用“同时消耗动作与攻击”的选择方式），落点为离起点 2 格的位置；
  //   向某一侧不足 2 格时可停在场景边界上。
  // - “特殊动作”一栏可用右侧箭头折叠，折叠状态随该角色的安排保存。
  const builtinIconPaths={
    // 探察：放大镜里一颗星芒，搜寻并识破弱点。
    scout:'<circle cx="10.5" cy="10.5" r="6.5"/><path d="m15.3 15.3 5.2 5.2M10.5 7.3c.3 2 1.2 2.9 3.2 3.2-2 .3-2.9 1.2-3.2 3.2-.3-2-1.2-2.9-3.2-3.2 2-.3 2.9-1.2 3.2-3.2Z"/>',
    // 疾跑：前倾奔跑的人与身后的速度线。
    sprint:'<circle cx="15.5" cy="4.5" r="1.8"/><path d="m9.5 11 3-3.5 3.5 1.5 2 3.5h3M12.5 7.5l-1.5 6 3.5 2.5-1 5M11 13.5l-2.5 3.5H4M3 8.5h4M2 11.5h4"/>'
  };
  function builtinNote(kind){
    const tier=profile().ascension?.tier,level=tier?'（层级 '+tier+'）':'',twoD=typeof is2DBattle==='function'&&is2DBattle();
    return {move:twoD?'周围8邻格移动 1 格（D≤1）':'移动 1 格',sprint:(twoD?'移动最多 2 格（D≤2）':'移动 2 格')+'；本回合被攻击时距离修正 +50%',charge:'近战攻击、可蓄力法术/弓箭增伤'+(tier?(10+tier*5)+'%':' (10+层级×5)%')+level,
      aim:'法术 / 射击命中 +'+(tier||'层级')+level,scout:'3 层弱点识别：每层意图 DC-2，每回合结束 -1 层',escape:'敏捷对抗'}[kind];
  }
  // 疾跑的落点：一维离起点 2 格（不足 2 格可停边界）；二维 D ≤ 2 且异于起点。
  function sprintAllows(from,point){
    if(typeof is2DBattle==='function'&&is2DBattle()){
      return checkPointInBounds(from)&&checkPointInBounds(point)&&point!==from&&ActionRules.dist2D(from,point)<=2;
    }
    if(!Number.isSafeInteger(from)||!inBounds(point))return false;
    const distance=Math.abs(point-from);
    return distance===2||distance===1&&(point===battle.bounds[0]||point===battle.bounds[1]);
  }
  // “特殊动作”标题改为折叠按钮：右侧箭头与类别标题相同；折叠时在标题旁写出已选的动作或动作数。
  function collapsibleBuiltins(group,title,list,items){
    const toggle=button('','group-toggle',()=>{categoryCollapsed.builtin=!categoryCollapsed.builtin;update();savePlan();}),summary=make('span','group-summary'),chevron=make('span','category-chevron');
    chevron.setAttribute('aria-hidden','true');list.id='action-picker-builtin-list';toggle.setAttribute('aria-controls',list.id);
    toggle.append(make('span','group-name',title.textContent),summary,chevron);title.replaceChildren(toggle);title.classList.add('group-heading');
    function update(){
      const collapsed=!!categoryCollapsed.builtin;
      const chosenNames=typeof isCustomOrder==='function'&&isCustomOrder()
        ?customSequence.filter(s=>s.type==='skill'&&s.category==='action').map(s=>items.find(skill=>skill.id===selection[s.id]?.id)?.name).filter(Boolean)
        :[items.find(skill=>skill.id===selection.action?.id)?.name].filter(Boolean);
      toggle.setAttribute('aria-expanded',String(!collapsed));list.hidden=collapsed;group.classList.toggle('is-collapsed',collapsed);
      summary.textContent=collapsed?(chosenNames.length?'已选择：'+chosenNames.join('、'):'已收起 '+items.length+' 项'):'';
    }
    update();
  }
// 巨兽的实际有效距离（与世界书 v1.7.1 一致）：行动者为巨兽单位/巨兽集群（位置轴上的名字带“(MC=N)”，N≥2）时，
  // 每项行动的有效距离 X[实际] = max{X[最高], floor(MC/2)}，X[最高] 为标签上的有效距离（或玩家补充的值）。
  // - 移动、疾跑的“有效距离”是移动格数，不受影响；位移效果的落点另行计算，也不受影响。
  // - 目标为自身、有效距离为 0 的范围（以自身为中心）不受影响。
  // - 标签未注明有效距离时仍请玩家补充，不用下限代替。
  // - 射程命中修正由 AI 按标签计算，选择器只决定能选哪些目标与点位。
  function giantMC(){
    const unit=actor(),match=/[（(]\s*MC\s*[=＝]\s*(\d+(?:\.\d+)?)\s*[）)]/i.exec(String(unit?.fullName||unit?.name||''));
    const mc=match?Number(match[1]):1;return Number.isFinite(mc)&&mc>=2?mc:1;
  }
  function giantSpec(skill,spec){
    const range=spec.range,mc=giantMC(),floor=Math.floor(mc/2);
    if(mc<2||!skill||skill.builtin==='move'||skill.builtin==='sprint'||spec.kind==='self'||typeof range!=='number'||range<0||spec.kind==='area'&&range===0||floor<=range)return spec;
    return {...spec,range:floor,tagRange:range,giantMC:mc};
  }
  // 有效距离被巨兽下限提高时，在数值后写明标签值与 MC。
  function giantNote(spec){return spec?.tagRange!=null?'（标签 '+spec.tagRange+' · 巨兽 MC='+spec.giantMC+' 下限 '+spec.range+'）':'';}
  function renderRouteSummary(parent,info){
    if(!info.waypoints.length)return;
    const note=make('div','traj-route-note');
    note.append(make('span','traj-cap-pill'+(info.over?' is-over':''),routeLengthText(info)),
      make('span','traj-path-preview',info.points.map(fmtCoord).join(' → ')));
    parent.append(note);
    if(info.over)parent.append(make('div','warning','路径超出上限 '+(info.trace.totalLength-info.cap)+'，请在地图上缩短路线。'));
  }
  function renderMovement(slot,skill,index,parent,options={}){
    if(skill.builtin)return;
    const bases=options.bases||movementBases(slot).filter(base=>base.targetIndex===index),entries=options.entries||movementEntries(slot);
    for(const base of bases){
      const settings=moveSettings(slot,base),block=make('div','target movement-panel');block.dataset.movementId=base.id;block.dataset.targetIndex=String(index);if(Number.isInteger(base.effectIndex))block.dataset.effectIndex=String(base.effectIndex);
      const effectName=(Number.isInteger(base.effectIndex)?'效果'+(base.effectIndex+1)+' · ':'')+(base.effectLabel||'补充位移');
      const title=options.sequenceNumber?'位移'+options.sequenceNumber+' · '+effectName+segmentLabel(base)+' → 目标'+(index+1):(base.subject==='self'?'自身附带位移':'目标'+(index+1)+' · 移动到')+segmentLabel(base);
      const marked=!base.id.startsWith('manual:');block.append(options.sequenceNumber?markedTitle('movement-title','位移'+options.sequenceNumber+' · '+effectName,segmentLabel(base)+' → 目标'+(index+1),marked):markedTitle('movement-title',title,'',marked));
      if(base.id.startsWith('manual:')&&!base.needsTiming)block.append(button('移除此位移','text-button',()=>{delete selection[slot].manualMovements[base.id.slice(7)];delete selection[slot].movementSettings[base.id];selection[slot].movementChoices={};selection[slot].editing=false;setTargetFocus({slot,index});render();}));
      if(base.needsConfirmation||base.id.startsWith('manual:')){
        const label=make('label','small'),skip=make('input');skip.type='checkbox';skip.checked=!!settings.skip;
        skip.addEventListener('change',()=>{settings.skip=skip.checked;for(const key of Object.keys(selection[slot].movementChoices))if(key.startsWith(base.id+'|'))delete selection[slot].movementChoices[key];setTargetFocus({slot,index});render();});
        label.append(skip,doc.createTextNode('此效果不需要选择移动落点'));block.append(label);
      }
      if(settings.skip){parent.append(block);continue;}
      if(base.source)block.append(make('div','target-help',base.source));
      if(base.distance==null){
        const label=make('label','manual-range','位移距离未识别，请按效果补充：'),input=numberInput(settings.distance,value=>{settings.distance=Number.isSafeInteger(value)&&value>=0?value:null;setTargetFocus({slot,index});render();},'movement-distance');input.min='0';input.setAttribute('aria-label',skill.name+'目标'+(index+1)+'位移距离');label.append(input);block.append(label);
        if(!base.declared){const select=make('select','movement-mode');option(select,'fixed','固定距离');option(select,'maximum','最大距离');select.value=settings.mode??base.mode;select.setAttribute('aria-label',skill.name+'目标'+(index+1)+'位移方式');select.addEventListener('change',()=>{settings.mode=select.value;render();});block.append(select);}
      }
      const group=entries.filter(entry=>entry.base.id===base.id);
      if(!group.length)block.append(make('div','target-help',specFor(slot,index).kind==='area'&&targetReadyAt(slot,index,positionsForTarget(slot,index))?'当前范围内没有可移动的单位。':'请先完成前面的步骤并选择目标'+(index+1)+'，再选择移动落点。'));
      for(const entry of group){
        const row=choiceStep(make('div','movement-entry'),slot,'movement',entry.key);row.dataset.moveKey=entry.key;bindSelectionBox(row,entry.label+segmentLabel(base)+'，选择位移落点',()=>editMovement(slot,entry.key));
        row.append(button(entry.label+segmentLabel(base)+' · 选择落点','target-tab',()=>editMovement(slot,entry.key)));
        if(base.requiresDirection||base.relativeDirection){
          const label=make('label','manual-range','位移方向：'),select=make('select','movement-direction');option(select,'',base.relativeDirection?'按被移动单位面向'+(base.relativeDirection>0?'向前':'向后'):'参照方向待确认');if(is2DBattle()){for(const [dv,dt] of [['E','东 →'],['W','西 ←'],['N','北 ↑'],['S','南 ↓']])option(select,dv,dt);select.value=entry.state.directionOverride==null?'':String(entry.state.directionOverride);select.addEventListener('change',()=>{entry.state.directionOverride=select.value||null;entry.state.point=null;clearRoute(entry.state);editMovement(slot,entry.key);});}else{option(select,'1','正向 →');option(select,'-1','负向 ←');select.value=entry.state.directionOverride==null?'':String(entry.state.directionOverride);select.addEventListener('change',()=>{entry.state.directionOverride=num(select.value);entry.state.point=null;clearRoute(entry.state);editMovement(slot,entry.key);});}select.setAttribute('aria-label',entry.label+'位移方向');label.append(select);row.append(label);if(entry.spec.requiresDirection)row.append(make('p','warning','请确认该单位的位移方向。'));
        }
        const label=make('label','manual-range','移动到位置：');
        const onLandChange=value=>{setLandingPoint(slot,entry,value);selection[slot].editing=false;setFeedback(value==null?'已清除位移落点，请重新选择。':landingAllowed(entry,value)?'已选择位移落点：'+fmtPos(value)+'。':'该落点不符合效果中的位移距离或方向，请重新选择。');setTargetFocus({slot,index,moveKey:entry.key});render();};
        if(is2DBattle()){const cg=coord2DInputGroup(entry.state.point,battle.bounds,onLandChange,skill.name+'目标'+(index+1)+' '+entry.label+'预计位移落点',!entry.ready);label.append(cg.wrap,button('在网格选择','text-button',()=>{editMovement(slot,entry.key);body.querySelector('.axis-box')?.scrollIntoView({block:'nearest'});}));}else{const point=numberInput(entry.state.point,onLandChange,'movement-point');point.setAttribute('aria-label',skill.name+'目标'+(index+1)+' '+entry.label+'预计位移落点');if(Array.isArray(battle.bounds)){point.min=battle.bounds[0];point.max=battle.bounds[1];}point.disabled=!entry.ready;label.append(point,button('在坐标轴选择','text-button',()=>{editMovement(slot,entry.key);body.querySelector('.axis-box')?.scrollIntoView({block:'nearest'});}));}
        if(entry.spec.mode==='maximum'){const stayHere=entry.ready&&entry.state.point!==null&&entry.state.point===entry.origin,stayAllowed=entry.ready&&landingAllowed(entry,entry.origin),stayBtn=button(stayHere?'✓ 保持原地':'保持原地','stay-origin-btn'+(stayHere?' is-active':''),()=>chooseLanding(slot,entry.key,entry.origin,true));stayBtn.disabled=!stayAllowed;stayBtn.setAttribute('aria-pressed',String(stayHere));stayBtn.title=entry.origin!=null?'不发生位移，落点设为当前'+fmtPos(entry.origin)+'（再次点击可撤销）':'请先确认前置步骤';label.append(stayBtn);}
        row.append(label);
        const dirLimTxt=entry.spec.direction?(typeof entry.spec.direction==='string'?'，限定朝'+fmtFacingWord(entry.spec.direction):'，限定'+(entry.spec.direction>0?'正向':'负向')):'';
        const entryTraj=trajInfoForEntry(slot,entry);
        const trajTxt=entryTraj?(entryTraj.mode==='free'?' · 自由轨迹'+(entryTraj.cap!=null?'（L≤'+entryTraj.cap+'）':''):entryTraj.mode==='none'?' · 无轨迹（瞬移/传送）':entryTraj.cap!=null?' · 直线轨迹（L≤'+entryTraj.cap+'）':''):'';
        row.append(make('div','target-help','从'+fmtPos(entry.origin)+' '+(entry.spec.mode==='maximum'?'最多':'固定')+'移动 '+(entry.spec.distance??'待补充')+' 格'+dirLimTxt+trajTxt+'。'+(!entry.ready?'请先完成前面的目标和位移步骤，并确认作用目标在有效距离内。':entry.state.point==null?'请选择落点。':landingAllowed(entry,entry.state.point)?'已选'+fmtPos(entry.state.point)+'。':'落点已失效，请重新选择。')));
        if(entryTraj&&entryTraj.mode==='straight'&&entryTraj.over){
          row.append(make('div','warning',`直线轨迹长度 L=${entryTraj.trace.totalLength} 超出上限 Y=${entryTraj.cap}，请重新选择落点。`));
        }
        if(entryTraj&&entryTraj.mode==='free'&&entry.ready){
          renderRouteSummary(row,entryTraj);
        }
        block.append(row);
      }
      parent.append(block);
    }
    if(options.supplement!==false)renderMovementSupplement(slot,skill,index,parent);
  }
  function renderMovementSupplement(slot,skill,index,parent){
    if(!skill.builtin&&!rawMovementBases(slot).some(base=>base.targetIndex===index)&&specFor(slot,index).kind!=='manual')parent.append(button('补充位移效果','text-button add-movement',()=>{selection[slot].manualMovements[index]=true;render();}));
  }
  function renderSelectionSequence(slot,skill,targetNodes,parent){
    const projection=targetProjection(slot),bases=movementBases(slot),byId=new Map(bases.map(base=>[base.id,base])),sequence=make('div','selection-sequence');
    sequence.append(make('strong','sequence-heading','选择顺序'),make('p','target-help','从上到下选择目标和位移落点；再次作用于同一目标时沿用已选单位，无需重复选择。'));
    let number=0;const placed=new Set();
    for(const step of projection.timeline){
      if(step.kind==='target'){sequence.append(targetNodes.get(step.targetIndex));continue;}
      const base=byId.get(step.id);if(!base)continue;placed.add(base.id);
      renderMovement(slot,skill,base.targetIndex,sequence,{bases:[base],entries:projection.entries,sequenceNumber:++number,supplement:false});
    }
    const waiting=bases.filter(base=>!placed.has(base.id));
    if(waiting.length){
      const pending=make('div','movement-pending-list');pending.append(make('strong','sequence-heading','未加入执行顺序的位移'));
      for(const base of waiting){
        if(moveSettings(slot,base).skip&&Number.isInteger(base.targetIndex)){renderMovement(slot,skill,base.targetIndex,pending,{bases:[base],entries:projection.entries,supplement:false});continue;}
        const row=make('div','target movement-unplaced');row.dataset.movementId=base.id;
        row.append(markedTitle('movement-title',(Number.isInteger(base.effectIndex)?'效果'+(base.effectIndex+1)+' · ':'')+(base.effectLabel||'补充位移'),segmentLabel(base),!base.id.startsWith('manual:')),make('div','target-help','请先完成效果与目标配对，或在“调整位移顺序”中确认执行位置。'));pending.append(row);
      }
      sequence.append(pending);
    }
    parent.append(sequence);
  }
  function renderEffectBindings(slot,skill,parent){
    const info=effectBindingInfo(skill,selection[slot]);if(!info)return;
    const box=make('div','effect-bindings');box.append(make('strong','','效果与目标配对'),make('p','target-help',info.itemId?'以下配对用于确定本次所选效果的目标，不会发动其它效果。':'选择一项后会更新其它项；只剩唯一可能时自动配对。非位移效果也参与计算。'));
    if(info.mapping.error)box.append(make('p','warning',info.mapping.error));
    const moveFlags=info.itemId?itemMovementFlags(skill.itemEffectMapping):movementFlags(skill);info.labels.forEach((label,index)=>{
      const row=choiceStep(make('div','target effect-binding'),slot,'effect',index);row.dataset.effectIndex=String(index);
      const manual=Object.prototype.hasOwnProperty.call(info.bindings,index),bindings={...info.bindings};delete bindings[index];
      const alternatives=manual?ActionRules.effectTargetMapping(info.targetIndices.length,info.labels.length,bindings).domains[index]:info.mapping.domains[index];
      const matched=info.mapping.indexes[index],status=manual?'已选择':matched!=null?'自动配对':'待选择';
      const heading=make('div','effect-binding-heading');heading.append(markedTitle('effect-name','效果'+(index+1)+' · '+label,info.itemId&&index===info.currentEffect?'（本次使用）':'',!!moveFlags[index]),make('span','small effect-binding-status',status));row.append(heading);
      const controls=make('div','target-controls'),select=make('select','effect-target-binding');select.setAttribute('aria-label',label+'对应目标项');option(select,'','请选择目标项');
      for(const targetIndex of alternatives||[])option(select,String(targetIndex),info.targetLabels[targetIndex]);
      select.value=matched==null?'':String(matched);select.disabled=!manual&&alternatives?.length===1;
      select.addEventListener('change',()=>chooseEffectBinding(slot,index,num(select.value)));controls.append(select);
      if(manual)controls.append(button('撤销手选','text-button clear-effect-binding',()=>chooseEffectBinding(slot,index,null)));
      row.append(controls);box.append(row);
    });
    if(Object.keys(info.bindings).length)box.append(button('重置手动配对','text-button reset-effect-bindings',()=>chooseEffectBinding(slot,null,null)));
    parent.append(box);
  }
  function renderMovementBindings(slot,skill,parent){
    const info=effectBindingInfo(skill,selection[slot]);
    const bases=rawMovementBases(slot).filter(base=>base.needsBinding||base.needsTiming);if(!bases.length)return;
    const automatic=base=>!base.needsBinding&&skill.targets[base.targetIndex]?.kind!=='manual';
    const box=make('div','movement-bindings'),adjustments=make('details','movement-settings');
    adjustments.append(make('summary','','调整位移顺序'),make('p','target-help','每个目标只选定一次，重复作用不会重新选定。以下位置以首次选择目标的步骤为界；同一位置的多个位移按效果原顺序执行，末尾位移在其他位置的位移之后执行。待配对的效果请先在上方确定目标。'));
    adjustments.open=!!selection[slot].movementSettingsOpen||bases.some(base=>!managedMovement(skill,base)&&!automatic(base)||automatic(base)&&info?.mapping.complete!==false&&movementBases(slot).find(item=>item.id===base.id)?.unbound);
    adjustments.addEventListener('toggle',()=>{if(adjustments.isConnected&&selection[slot])selection[slot].movementSettingsOpen=adjustments.open;});
    for(const base of bases){
      const settings=moveSettings(slot,base),row=choiceStep(make('div','target movement-binding'),slot,'timing',base.id);row.dataset.movementId=base.id;
      row.append(markedTitle('movement-title',base.effectLabel||'位移效果',segmentLabel(base),!base.id.startsWith('manual:')),make('div','target-help',base.source||''));
      const managed=managedMovement(skill,base);
      if(managed&&(base.needsBinding||!defaultMovementPhase(skill,base))){
        row.classList.add('movement-pending');row.append(make('p','target-help',base.needsBinding?'待配对：请先在上方确定这条效果对应的目标项。':'前面的效果尚未配对，执行顺序待确定；完成相关配对后可调整。'));adjustments.append(row);continue;
      }
      const targetLabel=make('label','small','移动对象 '),target=make('select','movement-binding-target');target.setAttribute('aria-label',(base.effectLabel||'位移')+segmentLabel(base)+'移动对象');option(target,'','请选择');
      skill.targets.forEach((spec,index)=>{if(!managed||index===base.targetIndex)option(target,String(index),'目标'+(index+1)+' · '+spec.label);});if(!managed&&skill.targets.every(spec=>spec.kind==='manual'))option(target,'self','自身（手动指定）');target.value=managed?String(base.targetIndex):settings.bindingTarget??'';target.disabled=managed;
      const changed=mutate=>{const previous=movementChoiceSnapshot(slot);mutate();preserveMovementChoices(slot,previous);for(const key of executionSlots())if(key!==slot)revalidateMovementChoices(key);selection[slot].editing=false;setTargetFocus({slot,index:0},{slot,kind:'timing',key:base.id});render();};
      if(!managed)target.addEventListener('change',()=>changed(()=>{settings.bindingTarget=target.value;settings.bindingPhase=base.timingExplicit&&base.timing==='after'?'after':'';settings.phaseExplicit=true;}));targetLabel.append(target);row.append(targetLabel);
      const phaseLabel=make('label','small','执行位置 '),phase=make('select','movement-binding-phase');phase.setAttribute('aria-label',(base.effectLabel||'位移')+segmentLabel(base)+'执行位置');option(phase,'','请选择');
      const bound=movementBindingTarget(skill,settings.bindingTarget);
      if(!(base.timingExplicit&&base.timing==='after'))skill.targets.forEach((_,index)=>{
        if(bound.self)option(phase,'before:'+index,movementPhaseLabel('before:'+index,skill.targets.length));
        if(bound.valid&&(bound.self||index>=bound.targetIndex))option(phase,'after:'+index,movementPhaseLabel('after:'+index,skill.targets.length));
      });
      option(phase,'after',movementPhaseLabel('after',skill.targets.length));phase.value=settings.bindingPhase||(base.timingExplicit&&base.timing==='after'?'after':'');phase.disabled=!bound.valid;
      phase.addEventListener('change',()=>changed(()=>{settings.bindingPhase=phase.value;settings.phaseExplicit=true;}));phaseLabel.append(phase);row.append(phaseLabel);
      const resolved=movementBases(slot).find(item=>item.id===base.id);
      if(base.segmentCount>1){phase.title='同一效果的各段位移必须保持原顺序，可以选择同一执行位置。';row.append(make('div','target-help',phase.title));}
      phase.setAttribute('aria-invalid',String(!!resolved?.orderInvalid));
      if(resolved?.orderInvalid)row.append(make('p','warning','执行位置颠倒了本效果的位移段顺序，请调整；修正前不会预览这些位移。'));
      else if(resolved?.sequencePending)row.append(make('p','warning','请先确认本效果前段的移动对象与执行位置，再安排后段落点。'));
      else if(resolved?.unbound)row.append(make('p','warning',!bound.valid?'请选择该段位移对应的目标项。':!phase.value?'移动对象已选定，请选择执行位置。':'执行位置无效，请重新选择。'));
      else row.append(make('div','target-help','已指定：'+movementPhaseLabel(resolved.bindingPhase,skill.targets.length)+'；移动对象沿用目标'+(resolved.targetIndex+1)+'。'));
      if(base.id.startsWith('manual:'))row.append(button('移除此位移','text-button',()=>changed(()=>{delete selection[slot].manualMovements[base.id.slice(7)];delete selection[slot].movementSettings[base.id];})));
      adjustments.append(row);
    }
    box.append(adjustments);
    parent.append(box);
  }
  function updateChoiceIndicators(){
    const slots=new Map();
    for(const node of body.querySelectorAll('[data-choice-kind]')){
      const {choiceSlot:slot,choiceKind:kind,choiceKey:key}=node.dataset;
      if(!selection[slot])continue;
      if(!slots.has(slot)){
        const fresh=!selectionIssue(slot),skill=selectedSkill(slot);
        slots.set(slot,{fresh,skill,valid:fresh&&!itemTargetIssue(skill,selection[slot]),projection:targetProjection(slot),mapping:effectBindingInfo(skill,selection[slot]),bases:movementBases(slot)});
      }
      const context=slots.get(slot),index=Number(key);let complete=false;
      if(kind==='target'&&context.valid){
        const spec=specFor(slot,index),state=stateTarget(slot,index);
        complete=!context.projection.blockedTargets[index]&&(spec?.kind==='manual'?!!state?.text.trim():targetReadyAt(slot,index,context.projection.targets[index]||stagePositions(slot)));
      }else if(kind==='movement'&&context.valid){
        const entry=context.projection.entries.find(entry=>entry.key===key);complete=!!entry&&landingAllowed(entry,entry.state.point);
      }else if(kind==='effect')complete=context.fresh&&!context.mapping?.mapping.error&&context.mapping?.mapping.indexes[index]!=null;
      else if(kind==='timing'&&context.valid){const base=context.bases.find(base=>base.id===key);complete=!!base&&!base.unbound&&!base.orderInvalid&&!base.sequencePending;}
      else if(kind==='item')complete=context.valid;
      const active=choiceFocus?.slot===slot&&choiceFocus.kind===kind&&choiceFocus.key===key;
      node.classList.toggle('active',active);node.classList.toggle('is-ready',complete&&!active);
      node.dataset.choiceState=active?'active':complete?'complete':'pending';
      if(active)node.setAttribute('aria-current','step');else node.removeAttribute('aria-current');
    }
    for(const panel of body.querySelectorAll('.movement-panel')){
      const slot=panel.closest('.chosen-detail')?.dataset.slot,context=slots.get(slot),id=panel.dataset.movementId;
      const complete=context?.valid&&(moveSettings(slot,context.bases.find(base=>base.id===id)||{id}).skip||context.projection.contexts.find(entry=>entry.id===id)?.complete);
      panel.classList.toggle('is-ready',!!complete&&!panel.querySelector('.movement-entry.active'));
    }
  }
// 参战单位状态展示（picker-unit-vitals.js）：
  // 1. 坐标轴单位卡片底部微缩 HP/MP/SP 三色条 + 悬停/聚焦详情浮窗（含精确 HP/MP/SP 与五维属性，不含状态）
  // 2. 单体目标下拉框附注单位当前 HP 与百分比
  // 3. 坐标轴下方可折叠“参战单位状态”内嵌总览区（蓝方/红方分组，支持快捷选目标与切换指挥）
  // 4. 标题栏“参战单位状态”图标 + 左外侧独立悬浮侧边栏（与右侧“本次行动安排”对称，主面板全程 0 偏移）

  let vitalsBarButton=null,hoveredVitalsUnitId=null;
  const vitalsPopover=make('div','unit-vitals-popover');
  vitalsPopover.hidden=true;
  vitalsPopover.setAttribute('role','tooltip');
  shadow.append(vitalsPopover);

  const VITALS_ATTR_LABELS=[['力','力量'],['敏','敏捷'],['体','体质'],['智','智力'],['精','精神']];

  function mvuActorForUnit(unit){
    if(!unit)return null;
    const fromRoster=roster().find(person=>person.unitId===unit.id);
    if(fromRoster){
      return (data.actors||[]).find(a=>a.key===fromRoster.key)||fromRoster;
    }
    const actors=data.actors||[];
    const canon=ActionData.canonicalName(unit.fullName||unit.name);
    if(!canon)return null;
    const matches=actors.filter(a=>a&&!a.hidden&&ActionData.canonicalName(a.name)===canon);
    return matches.length===1?matches[0]:null;
  }

  function unitVitals(unit){
    const panelVitals=unit?.vitals||battle.vitals?.[unit?.name]||null;
    const mvuActor=mvuActorForUnit(unit);
    const commandablePerson=roster().find(person=>person.unitId===unit?.id)||null;
    const resources={HP:null,MP:null,SP:null};
    for(const key of ['HP','MP','SP']){
      const pRes=panelVitals?.resources?.[key],mRes=mvuActor?.resources?.[key];
      const cur=num(pRes?.current)??num(mRes?.current);
      const max=num(pRes?.max)??num(mRes?.max);
      if(cur!=null){
        const rawPct=max!=null&&max>0?(cur/max*100):null;
        const pct=rawPct!=null&&Number.isFinite(rawPct)?Math.max(0,Math.round(rawPct)):null;
        const ratio=rawPct!=null&&Number.isFinite(rawPct)?Math.max(0,Math.min(100,rawPct)):(cur>0?100:0);
        resources[key]={current:cur,max,pct,ratio};
      }
    }
    const attributes={};
    let hasAttributes=false;
    for(const [,fullKey] of VITALS_ATTR_LABELS){
      const val=num(panelVitals?.attributes?.[fullKey])??num(mvuActor?.attributes?.[fullKey]);
      attributes[fullKey]=val;
      if(val!=null)hasAttributes=true;
    }
    let clusterCount=panelVitals?.clusterCount||null;
    if(!clusterCount){
      const cm=String(unit?.fullName||'').match(/[（(]\s*(\d+)\s*\/\s*(\d+)\s*[)）]/);
      if(cm)clusterCount={current:Number(cm[1]),max:Number(cm[2])};
    }
    const hp=resources.HP;
    const defeated=!!panelVitals?.defeated||(hp!=null&&hp.current<=0&&(hp.max==null||hp.max>0));
    const hasAnyResource=!!(resources.HP||resources.MP||resources.SP);
    return {resources,attributes,hasAnyResource,hasAttributes,clusterCount,defeated,commandablePerson};
  }

  function formatVitalsResValue(res){
    if(!res)return '—';
    const curText=resourceNumber(res.current);
    const maxText=res.max!=null?'/'+resourceNumber(res.max):'';
    const pctText=res.pct!=null?'('+resourceNumber(res.pct)+'%)':'';
    return curText+maxText+pctText;
  }

  function unitHpOptionSuffix(unit){
    const hp=unitVitals(unit).resources.HP;
    if(!hp)return '';
    return ' · HP '+formatVitalsResValue(hp);
  }

  function vitalsResToneClass(key,res){
    if(!res)return ' is-unknown';
    if(res.max!=null&&res.max<=0)return ' is-neutral';
    if(res.current<=0&&(res.max==null||res.max>0))return ' is-empty';
    if(key==='HP'&&res.pct!=null&&res.pct<=30)return ' is-critical';
    if(res.pct!=null&&res.pct<=({HP:50,MP:35,SP:35})[key])return ' is-low';
    return '';
  }

  function appendUnitMiniBars(unitButton,unit){
    const v=unitVitals(unit);
    if(v.defeated)unitButton.classList.add('is-defeated');
    if(!v.hasAnyResource)return;
    const wrap=make('span','unit-mini-bars');
    wrap.setAttribute('aria-hidden','true');
    if(v.resources.HP){
      const hpBar=make('span','mini-bar mini-hp'+vitalsResToneClass('HP',v.resources.HP));
      const fill=make('i','mini-bar-fill');
      fill.style.width=v.resources.HP.ratio+'%';
      hpBar.append(fill);
      wrap.append(hpBar);
    }
    if(v.resources.MP||v.resources.SP){
      const pair=make('span','mini-bar-pair');
      for(const key of ['MP','SP']){
        const r=v.resources[key];
        const bar=make('span','mini-bar mini-'+key.toLowerCase()+vitalsResToneClass(key,r));
        const fill=make('i','mini-bar-fill');
        fill.style.width=(r?r.ratio:0)+'%';
        bar.append(fill);
        pair.append(bar);
      }
      wrap.append(pair);
    }
    unitButton.append(wrap);
  }

  function buildVitalsResRows(v){
    const list=make('div','vitals-res-list');
    if(!v.hasAnyResource){
      list.append(make('div','vitals-no-data','暂无面板资源记录'));
      return list;
    }
    for(const key of ['HP','MP','SP']){
      const res=v.resources[key];
      const row=make('div','vitals-res-row res-'+key.toLowerCase()+vitalsResToneClass(key,res));
      const label=make('span','vitals-res-key');
      const icon=make('span','vitals-res-icon');
      icon.setAttribute('aria-hidden','true');
      icon.innerHTML='<svg viewBox="0 0 24 24" fill="currentColor">'+resourceIconPaths[key]+'</svg>';
      label.append(icon,doc.createTextNode(key));
      const track=make('span','vitals-res-track');
      const fill=make('i','vitals-res-fill');
      fill.style.width=(res?res.ratio:0)+'%';
      track.append(fill);
      const val=make('span','vitals-res-val',formatVitalsResValue(res));
      row.append(label,track,val);
      list.append(row);
    }
    return list;
  }

  function buildVitalsAttrStrip(v){
    if(!v.hasAttributes)return null;
    const strip=make('div','vitals-attr-strip');
    strip.setAttribute('aria-label','五维属性');
    for(const [shortLabel,fullKey] of VITALS_ATTR_LABELS){
      const val=v.attributes[fullKey];
      const chip=make('span','vitals-attr-chip'+(val==null?' is-empty':''));
      chip.title=fullKey+'：'+(val!=null?resourceNumber(val):'未标明');
      chip.append(make('b','',shortLabel),make('i','',val!=null?resourceNumber(val):'—'));
      strip.append(chip);
    }
    return strip;
  }

  function hideVitalsPopover(){
    hoveredVitalsUnitId=null;
    if(vitalsPopover)vitalsPopover.hidden=true;
  }

  function showVitalsPopover(unit,anchorRect,modeledPos){
    if(!unit||!anchorRect||!anchorRect.width){hideVitalsPopover();return;}
    const v=unitVitals(unit);
    hoveredVitalsUnitId=unit.id;
    vitalsPopover.replaceChildren();

    const head=make('div','vitals-pop-head');
    if(unit.faction){
      head.append(make('span','vitals-faction-pill is-'+unit.faction,unit.faction==='blue'?'蓝方':'红方'));
    }
    head.append(make('strong','vitals-pop-name',unit.fullName||unit.name));
    const posNum=modeledPos??unit.position;
    const fArrow=fmtFacingArrow(unit.direction);
    const posText=fmtPos(posNum)+(fArrow?' · '+fArrow:'');
    head.append(make('span','vitals-pop-pos',posText));
    if(v.defeated)head.append(make('span','vitals-defeated-tag','无法战斗'));
    vitalsPopover.append(head);

    if(v.clusterCount&&!String(unit.fullName||'').includes(v.clusterCount.current+'/'+v.clusterCount.max)){
      vitalsPopover.append(make('div','vitals-pop-meta','集群存活：'+v.clusterCount.current+'/'+v.clusterCount.max));
    }

    vitalsPopover.append(buildVitalsResRows(v));
    const attrs=buildVitalsAttrStrip(v);
    if(attrs)vitalsPopover.append(attrs);

    decorateVitalsAttrIcons(vitalsPopover);
    MCNameBadge.decorate(vitalsPopover);
    vitalsPopover.hidden=false;

    const view=host.visualViewport;
    const vLeft=(view?.offsetLeft||0)+8,vTop=(view?.offsetTop||0)+8;
    const vRight=(view?.offsetLeft||0)+(view?.width||host.innerWidth)-8;
    const vBottom=(view?.offsetTop||0)+(view?.height||host.innerHeight)-8;
    const popW=vitalsPopover.offsetWidth||236,popH=vitalsPopover.offsetHeight||120;
    let left=Math.round(anchorRect.left+anchorRect.width/2-popW/2);
    left=Math.max(vLeft,Math.min(left,vRight-popW));
    let top=Math.round(anchorRect.top-popH-7);
    if(top<vTop)top=Math.min(vBottom-popH,Math.round(anchorRect.bottom+7));
    vitalsPopover.style.left=left+'px';
    vitalsPopover.style.top=Math.max(vTop,top)+'px';
  }

  function attachAxisVitalsHover(scrollNode,modeledUnits,suspended){
    if(!scrollNode)return;
    const byId=new Map((modeledUnits||battle.units||[]).map(u=>[u.id,u]));
    scrollNode.addEventListener('pointermove',e=>{
      if(e.pointerType==='touch'||suspended?.())return;
      let hitNode=null;
      for(const node of scrollNode.querySelectorAll('.unit')){
        const r=node.getBoundingClientRect();
        if(r.width>0&&e.clientX>=r.left&&e.clientX<=r.right&&e.clientY>=r.top&&e.clientY<=r.bottom){
          hitNode=node;break;
        }
      }
      if(!hitNode){hideVitalsPopover();return;}
      const u=byId.get(hitNode.dataset.unitId);
      if(!u){hideVitalsPopover();return;}
      showVitalsPopover(u,hitNode.getBoundingClientRect(),u.position);
    });
    scrollNode.addEventListener('pointerleave',hideVitalsPopover);
    scrollNode.addEventListener('scroll',hideVitalsPopover,{passive:true});
    scrollNode.addEventListener('focusin',e=>{
      if(suspended?.())return;
      const node=e.target?.closest?.('.unit');
      if(!node)return;
      const u=byId.get(node.dataset.unitId);
      if(u)showVitalsPopover(u,node.getBoundingClientRect(),u.position);
    });
    scrollNode.addEventListener('focusout',hideVitalsPopover);
  }

  body.addEventListener('scroll',hideVitalsPopover,{passive:true});

  function initVitalsBarButton(){
    if(vitalsBarButton)return;
    vitalsBarButton=button('','icon vitals-bar-toggle',toggleVitalsBarStage);
    vitalsBarButton.innerHTML='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 12h3.5l2.2-5.5 4.1 11 2.7-5.5H21"/></svg>';
    const beforeNode=bar.querySelector('.plans-bar-toggle')||bar.querySelector('.entry-mode-toggle')||bar.querySelector('button');
    bar.insertBefore(vitalsBarButton,beforeNode);
    syncVitalsBarButton();
  }

  function syncVitalsBarButton(){
    if(!vitalsBarButton)return;
    const activeStage=vitalsDockStage>0;
    vitalsBarButton.setAttribute('aria-pressed',String(activeStage));
    vitalsBarButton.setAttribute('aria-expanded',String(activeStage));
    vitalsBarButton.title=activeStage?'收起左侧参战单位状态栏':'在左侧展开参战单位状态栏';
    vitalsBarButton.setAttribute('aria-label',vitalsBarButton.title);
  }

  function toggleVitalsBarStage(){
    vitalsDockStage=vitalsDockStage>0?0:2;
    renderVitalsDock();
    positionVitalsDock();
  }

  function toggleVitalsFlyoutFold(){
    vitalsDockStage=vitalsDockStage===2?1:2;
    renderVitalsDock();
    positionVitalsDock();
  }

  function positionVitalsDock(){
    if(!vitalsDock)return;
    syncVitalsBarButton();
    if(disposed||!open||panel.hidden||vitalsDockStage===0){
      vitalsDock.hidden=true;
      return;
    }
    const pBox=panel.getBoundingClientRect(),barBox=bar.getBoundingClientRect();
    if(!pBox.width||!pBox.height){vitalsDock.hidden=true;return;}
    vitalsDock.hidden=false;
    vitalsDock.dataset.stage=String(vitalsDockStage);
    const view=host.visualViewport;
    const vLeft=(view?.offsetLeft||0)+8,vTop=(view?.offsetTop||0)+8;
    const vRight=(view?.offsetLeft||0)+(view?.width||host.innerWidth)-8;
    const vBottom=(view?.offsetTop||0)+(view?.height||host.innerHeight)-8;
    const narrow=(view?.width||host.innerWidth)<900;
    const anchorTop=Math.max(vTop,Math.round(barBox.bottom));
    if(vitalsDockStage===1){
      vitalsDock.style.width='auto';
      vitalsDock.style.maxHeight='none';
      const rawTabW=vitalsDock.offsetWidth||180;
      const canHangLeft=!narrow&&(pBox.left-rawTabW-2>=vLeft);
      vitalsDock.classList.toggle('is-narrow-flyout',!canHangLeft);
      const tabW=vitalsDock.offsetWidth||rawTabW;
      const idealLeft=canHangLeft?Math.round(pBox.left-tabW):Math.round(pBox.left+6);
      vitalsDock.style.left=Math.max(vLeft,Math.min(idealLeft,vRight-tabW))+'px';
      vitalsDock.style.top=anchorTop+'px';
      return;
    }
    const leftRoom=Math.round(pBox.left-6)-vLeft;
    const canExpandLeft=!narrow&&leftRoom>=220;
    vitalsDock.classList.toggle('is-narrow-flyout',!canExpandLeft);
    if(!canExpandLeft){
      const w=Math.max(220,Math.min(narrow?pBox.width-12:286,vRight-vLeft));
      const maxH=Math.max(150,Math.min(Math.round(pBox.bottom-anchorTop-6),vBottom-anchorTop));
      vitalsDock.style.width=w+'px';
      vitalsDock.style.maxHeight=maxH+'px';
      vitalsDock.style.left=Math.max(vLeft,Math.min(Math.round(pBox.left+6),vRight-w))+'px';
      vitalsDock.style.top=anchorTop+'px';
      return;
    }
    const flyoutW=Math.min(306,leftRoom);
    const maxH=Math.max(160,Math.min(Math.round(pBox.bottom-anchorTop),vBottom-anchorTop));
    vitalsDock.style.width=flyoutW+'px';
    vitalsDock.style.maxHeight=maxH+'px';
    const idealLeftExpand=Math.round(pBox.left-flyoutW-6);
    vitalsDock.style.left=Math.max(vLeft,Math.min(idealLeftExpand,vRight-flyoutW))+'px';
    vitalsDock.style.top=anchorTop+'px';
  }

  function buildVitalsUnitCard(unit,nowTargetCtx){
    const v=unitVitals(unit);
    const card=make('div','vitals-unit-card'+(unit.faction?' is-'+unit.faction:'')+(unit.id===actorId?' is-current-actor':'')+(v.defeated?' is-defeated':''));
    card.dataset.unitId=unit.id;

    const head=make('div','vitals-card-head');
    const titleWrap=make('div','vitals-card-title');
    const avatarProbe=make('span','vitals-avatar-slot');
    avatarProbe.dataset.avatarName=unit.fullName||unit.name;
    const nameNode=make('strong','vitals-unit-name',unit.fullName||unit.name);
    const modeledPos=nowTargetCtx?.positions?.get(unit.id)??unit.position;
    const fArrow=fmtFacingArrow(unit.direction);
    const posLabel=fmtPos(unit.position)+(modeledPos!==unit.position?' → '+fmtCoord(modeledPos):'')+(fArrow?' · '+fArrow:'');
    const posBadge=make('span','vitals-unit-pos',posLabel);
    titleWrap.append(avatarProbe,nameNode,posBadge);
    if(v.clusterCount&&!String(unit.fullName||'').includes(v.clusterCount.current+'/'+v.clusterCount.max)){
      titleWrap.append(make('span','vitals-cluster-badge','存活 '+v.clusterCount.current+'/'+v.clusterCount.max));
    }
    if(v.defeated)titleWrap.append(make('span','vitals-defeated-tag','无法战斗'));

    const actions=make('div','vitals-card-actions');
    if(unit.id===actorId){
      actions.append(make('span','vitals-actor-tag','当前行动者'));
    }else if(v.commandablePerson){
      const cmdBtn=button('指挥','text-button vitals-mini-btn vitals-cmd-btn',()=>switchActor(v.commandablePerson.key));
      cmdBtn.title='切换为指挥 '+(unit.fullName||unit.name);
      actions.append(cmdBtn);
    }
    if(nowTargetCtx&&!nowTargetCtx.entry&&nowTargetCtx.spec&&!['self','manual'].includes(nowTargetCtx.spec.kind)){
      const {slot,index,spec,state,positions}=nowTargetCtx;
      const uPos=positions.get(unit.id)??unit.position;
      const isChosen=spec.kind==='single'?(state?.mode==='unit'&&state?.unitId===unit.id):(state?.mode==='point'&&state?.point===uPos);
      const canChoose=spec.kind==='single'
        ?(isChosen||(canPoint(slot,index,uPos)&&eligibleUnit(unit,spec)))
        :(isChosen||canPoint(slot,index,uPos));
      if(canChoose){
        const tBtn=button(isChosen?'已选目标':'选为目标','text-button vitals-mini-btn vitals-target-btn'+(isChosen?' is-chosen':''),()=>{
          if(spec.kind==='single')chooseUnit(slot,index,unit.id,true);
          else choosePoint(slot,index,uPos,true);
        });
        actions.append(tBtn);
      }
    }
    head.append(titleWrap,actions);
    card.append(head);

    card.append(buildVitalsResRows(v));
    const attrs=buildVitalsAttrStrip(v);
    if(attrs)card.append(attrs);
    return card;
  }

  function populateVitalsGroups(container,isDock){
    if(!battle.units.length){
      container.append(make('p','vitals-empty','当前尚未读取到参战单位站位。'));
      return;
    }
    const now=active();
    const nowTargetCtx=now?{...now,spec:specFor(now.slot,now.index),state:stateTarget(now.slot,now.index),positions:positionsForTarget(now.slot,now.index)}:null;
    const groups=[
      ['blue','蓝方阵营',battle.units.filter(u=>u.faction==='blue')],
      ['red','红方阵营',battle.units.filter(u=>u.faction==='red')],
      ['other','未标明阵营',battle.units.filter(u=>!u.faction)],
    ].filter(([,,items])=>items.length>0);

    const grid=make('div','vitals-groups'+(isDock?' is-dock-layout':''));
    for(const [factionKey,groupTitle,items] of groups){
      const col=make('div','vitals-group vitals-group-'+factionKey);
      const gHead=make('div','vitals-group-head');
      gHead.append(make('span','vitals-faction-dot is-'+factionKey),make('strong','',groupTitle),make('small','',items.length+' 单位'));
      col.append(gHead);
      const list=make('div','vitals-card-list');
      for(const u of items)list.append(buildVitalsUnitCard(u,nowTargetCtx));
      col.append(list);
      grid.append(col);
    }
    container.append(grid);
    MCNameBadge.decorate(container);
    UnitAvatars.attach(container,[window,host]);
    attachVitalsBackdrops(container);
  }
// 参战单位卡片“双层同源环境光染底 + S曲线宽幅上限取景 + 战况总览同款五维图标 + 左侧常驻自动折叠 + 面板设置开关”（picker-vitals-backdrop.js · 试用版独立模块）
  const VITALS_BACKDROP_KEY = 'dlc-combatpro-vitals-backdrop';

  // Font Awesome Free 6.5.1 Solid (CC BY 4.0) —— 与战斗美化正则 {战况总览} 五维图标完全一致
  const VITALS_FA_ATTR_ICONS = {
    力: { tone: 'str', viewBox: '0 0 640 512', path: 'M96 64c0-17.7 14.3-32 32-32h32c17.7 0 32 14.3 32 32V224v64V448c0 17.7-14.3 32-32 32H128c-17.7 0-32-14.3-32-32V384H64c-17.7 0-32-14.3-32-32V288c-17.7 0-32-14.3-32-32s14.3-32 32-32V160c0-17.7 14.3-32 32-32H96V64zm448 0v64h32c17.7 0 32 14.3 32 32v64c17.7 0 32 14.3 32 32s-14.3 32-32 32v64c0 17.7-14.3 32-32 32H544v64c0 17.7-14.3 32-32 32H480c-17.7 0-32-14.3-32-32V288 224 64c0-17.7 14.3-32 32-32h32c17.7 0 32 14.3 32 32zM416 224v64H224V224H416z' },
    敏: { tone: 'agi', viewBox: '0 0 512 512', path: 'M278.5 215.6L23 471c-9.4 9.4-9.4 24.6 0 33.9s24.6 9.4 33.9 0l74.8-74.8c7.4 4.6 15.3 8.2 23.8 10.5C200.3 452.8 270 454.5 338 409.4c12.2-8.1 5.8-25.4-8.8-25.4l-16.1 0c-5.1 0-9.2-4.1-9.2-9.2c0-4.1 2.7-7.6 6.5-8.8l97.7-29.3c3.4-1 6.4-3.1 8.4-6.1c4.4-6.4 8.6-12.9 12.6-19.6c6.2-10.3-1.5-23-13.5-23l-38.6 0c-5.1 0-9.2-4.1-9.2-9.2c0-4.1 2.7-7.6 6.5-8.8l80.9-24.3c4.6-1.4 8.4-4.8 10.2-9.3C494.5 163 507.8 86.1 511.9 36.8c.8-9.9-3-19.6-10-26.6s-16.7-10.8-26.6-10C391.5 7 228.5 40.5 137.4 131.6C57.3 211.7 56.7 302.3 71.3 356.4c2.1 7.9 12 9.6 17.8 3.8L253.6 195.8c6.2-6.2 16.4-6.2 22.6 0c5.4 5.4 6.1 13.6 2.2 19.8z' },
    体: { tone: 'con', viewBox: '0 0 512 512', path: 'M269.4 2.9C265.2 1 260.7 0 256 0s-9.2 1-13.4 2.9L54.3 82.8c-22 9.3-38.4 31-38.3 57.2c.5 99.2 41.3 280.7 213.6 363.2c16.7 8 36.1 8 52.8 0C454.7 420.7 495.5 239.2 496 140c.1-26.2-16.3-47.9-38.3-57.2L269.4 2.9zM144 221.3c0-33.8 27.4-61.3 61.3-61.3c16.2 0 31.8 6.5 43.3 17.9l7.4 7.4 7.4-7.4c11.5-11.5 27.1-17.9 43.3-17.9c33.8 0 61.3 27.4 61.3 61.3c0 16.2-6.5 31.8-17.9 43.3l-82.7 82.7c-6.2 6.2-16.4 6.2-22.6 0l-82.7-82.7c-11.5-11.5-17.9-27.1-17.9-43.3z' },
    智: { tone: 'int', viewBox: '0 0 512 512', path: 'M184 0c30.9 0 56 25.1 56 56V456c0 30.9-25.1 56-56 56c-28.9 0-52.7-21.9-55.7-50.1c-5.2 1.4-10.7 2.1-16.3 2.1c-35.3 0-64-28.7-64-64c0-7.4 1.3-14.6 3.6-21.2C21.4 367.4 0 338.2 0 304c0-31.9 18.7-59.5 45.8-72.3C37.1 220.8 32 207 32 192c0-30.7 21.6-56.3 50.4-62.6C80.8 123.9 80 118 80 112c0-29.9 20.6-55.1 48.3-62.1C131.3 21.9 155.1 0 184 0zM328 0c28.9 0 52.6 21.9 55.7 49.9c27.8 7 48.3 32.1 48.3 62.1c0 6-.8 11.9-2.4 17.4c28.8 6.2 50.4 31.9 50.4 62.6c0 15-5.1 28.8-13.8 39.7C493.3 244.5 512 272.1 512 304c0 34.2-21.4 63.4-51.6 74.8c2.3 6.6 3.6 13.8 3.6 21.2c0 35.3-28.7 64-64 64c-5.6 0-11.1-.7-16.3-2.1c-3 28.2-26.8 50.1-55.7 50.1c-30.9 0-56-25.1-56-56V56c0-30.9 25.1-56 56-56z' },
    精: { tone: 'spi', viewBox: '0 0 576 512', path: 'M288 32c-80.8 0-145.5 36.8-192.6 80.6C48.6 156 17.3 208 2.5 243.7c-3.3 7.9-3.3 16.7 0 24.6C17.3 304 48.6 356 95.4 399.4C142.5 443.2 207.2 480 288 480s145.5-36.8 192.6-80.6c46.8-43.5 78.1-95.4 93-131.1c3.3-7.9 3.3-16.7 0-24.6c-14.9-35.7-46.2-87.7-93-131.1C433.5 68.8 368.8 32 288 32zM144 256a144 144 0 1 1 288 0 144 144 0 1 1 -288 0zm144-64c0 35.3-28.7 64-64 64c-7.1 0-13.9-1.2-20.3-3.3c-5.5-1.8-11.9 1.6-11.7 7.4c.3 6.9 1.3 13.8 3.2 20.7c13.7 51.2 66.4 81.6 117.6 67.9s81.6-66.4 67.9-117.6c-11.1-41.5-47.8-69.4-88.6-71.1c-5.8-.2-9.2 6.1-7.4 11.7c2.1 6.4 3.3 13.2 3.3 20.3z' },
  };

  function decorateVitalsAttrIcons(scope) {
    if (!scope) return;
    for (const chip of scope.querySelectorAll('.vitals-attr-chip')) {
      if (chip.dataset.attrTone) continue;
      const key = chip.querySelector('b')?.textContent?.trim();
      const spec = key && VITALS_FA_ATTR_ICONS[key];
      if (!spec) continue;
      chip.dataset.attrTone = spec.tone;
      const icon = make('span', 'vitals-attr-icon');
      icon.setAttribute('aria-hidden', 'true');
      icon.innerHTML = `<svg viewBox="${spec.viewBox}" fill="currentColor"><path d="${spec.path}"/></svg>`;
      chip.insertBefore(icon, chip.firstChild);
    }
  }

  function readVitalsBackdropPref() {
    try {
      const v = host.localStorage?.getItem(VITALS_BACKDROP_KEY);
      return v === 'off' || v === 'soft' ? v : 'vivid';
    } catch {
      return 'vivid';
    }
  }

  function applyVitalsBackdropPref(mode) {
    const resolved = mode === 'off' || mode === 'soft' ? mode : 'vivid';
    root.dataset.vitalsBackdrop = resolved;
    panel.classList.toggle('vitals-backdrop-off', resolved === 'off');
    panel.classList.toggle('vitals-backdrop-soft', resolved === 'soft');
    if (vitalsDock) {
      vitalsDock.classList.toggle('vitals-backdrop-off', resolved === 'off');
      vitalsDock.classList.toggle('vitals-backdrop-soft', resolved === 'soft');
    }
    return resolved;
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

  function syncSingleCardBackdrop(card) {
    if (!card) return;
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
    if (bgImg?.complete && bgImg.naturalWidth > 0) {
      calibrateBackdropImage(backdrop, bgImg);
    }
  }

  function bindVitalsCardJump(card) {
    if (!card || card._vbClickBound) return;
    card._vbClickBound = true;
    const unitId = card.dataset.unitId;
    const unit = (battle.units || []).find(u => u.id === unitId);
    const person = unit ? roster().find(p => p.unitId === unit.id) : null;
    const targetBtn = card.querySelector('.vitals-target-btn');

    if (person) {
      card.classList.add('is-commandable-card');
      card.tabIndex = 0;
      const disp = unit.fullName || unit.name;
      card.title = person.key === actorKey
        ? '当前正在安排 ' + disp + ' 的行动（点击定位到顶部指挥栏）'
        : '点击卡片切换为' + (person.isPlayer ? '你的行动（' + disp + '）' : '指挥 ' + disp);
      const triggerJump = () => {
        if (person.key !== actorKey) {
          switchActor(person.key);
        } else {
          setFeedback('已定位到 ' + actorDisplayName(person.key, person.name) + ' 的行动指挥栏。');
        }
        body.scrollTop = 0;
        const barNode = body.querySelector('.actor-description') || body.querySelector('.tools');
        if (barNode) {
          barNode.classList.remove('jump-flash');
          void barNode.offsetWidth;
          barNode.classList.add('jump-flash');
        }
      };
      card.addEventListener('click', e => {
        if (e.target.closest('button,a,input,select')) return;
        triggerJump();
      });
      card.addEventListener('keydown', e => {
        if (e.target === card && (e.key === 'Enter' || e.key === ' ')) {
          e.preventDefault();
          triggerJump();
        }
      });
    } else if (targetBtn) {
      card.classList.add('is-targetable-card');
      card.title = '点击卡片选为当前技能目标';
      card.addEventListener('click', e => {
        if (e.target.closest('button,a,input,select')) return;
        targetBtn.click();
      });
    }
  }

  function attachVitalsBackdrops(container) {
    if (!container) return;
    decorateVitalsAttrIcons(container);
    for (const card of container.querySelectorAll('.vitals-unit-card')) {
      syncSingleCardBackdrop(card);
      bindVitalsCardJump(card);
      const slot = card.querySelector('.vitals-avatar-slot');
      if (slot && !slot._vbObserved) {
        slot._vbObserved = true;
        const obs = new window.MutationObserver(() => syncSingleCardBackdrop(card));
        obs.observe(slot, { childList: true, subtree: true, attributes: true, attributeFilter: ['src'] });
      }
    }
  }

  function initVitalsBackdropSetting() {
    applyVitalsBackdropPref(readVitalsBackdropPref());
    const settingsBody = panelSettings?.sheet?.querySelector('.settings-body');
    if (!settingsBody || settingsBody.querySelector('.vitals-backdrop-setting')) return;
    const section = make('div', 'settings-section vitals-backdrop-setting');
    const label = make('div', 'settings-label', '战况卡片立绘底纹');
    label.id = 'dlc-vitals-backdrop-label';
    const row = make('div', 'font-row backdrop-toggle-row');
    row.setAttribute('role', 'radiogroup');
    row.setAttribute('aria-labelledby', label.id);

    const options = [
      ['vivid', '鲜明底纹', '同源环境光染底 + S曲线无痕融合立绘（默认）'],
      ['soft', '柔和底纹', '较低透明度的氛围立绘底纹'],
      ['off', '仅小圆头像', '纯色背景卡片，仅显示名字旁圆形小头像'],
    ];
    const btns = options.map(([val, textLabel, tip]) => {
      const btn = make('button', 'font-chip backdrop-chip', textLabel);
      btn.type = 'button';
      btn.dataset.backdrop = val;
      btn.title = tip;
      btn.setAttribute('role', 'radio');
      btn.addEventListener('click', () => {
        try { host.localStorage?.setItem(VITALS_BACKDROP_KEY, val); } catch {}
        paint(applyVitalsBackdropPref(val));
      });
      row.append(btn);
      return btn;
    });

    function paint(cur) {
      for (const b of btns) {
        const chosen = b.dataset.backdrop === cur;
        b.setAttribute('aria-checked', String(chosen));
        b.tabIndex = chosen ? 0 : -1;
      }
    }
    paint(readVitalsBackdropPref());
    const onBackdropSync = e => {
      if (e.key === VITALS_BACKDROP_KEY || e.key === null) {
        paint(applyVitalsBackdropPref(readVitalsBackdropPref()));
      }
    };
    window.addEventListener('storage', onBackdropSync);
    if (host && host !== window) host.addEventListener('storage', onBackdropSync);
    stops.push(() => {
      window.removeEventListener('storage', onBackdropSync);
      if (host && host !== window) host.removeEventListener('storage', onBackdropSync);
    });
    const note = make('p', 'backdrop-setting-note', '全卡铺设同源柔焦环境光消除左右色差断层，右侧立绘按高宽比自动对焦面部。');
    section.append(label, row, note);
    const hint = settingsBody.querySelector('.settings-hint');
    settingsBody.insertBefore(section, hint || null);
  }

  function vitalsSummaryCounts(){
    const blue=battle.units.filter(u=>u.faction==='blue').length;
    const red=battle.units.filter(u=>u.faction==='red').length;
    const other=battle.units.length-blue-red;
    const parts=[];
    if(blue)parts.push('蓝方 '+blue);
    if(red)parts.push('红方 '+red);
    if(other)parts.push('未标阵营 '+other);
    return parts.length?parts.join(' · '):'暂无单位';
  }

  function renderUnitVitalsSection(){
    if(!battle.units.length)return;
    const details=make('details','unit-vitals-section');
    details.open=!!vitalsInlineOpen;
    details.addEventListener('toggle',()=>{if(details.isConnected)vitalsInlineOpen=details.open;});
    const summary=make('summary','vitals-section-summary');
    const left=make('span','vitals-summary-left');
    left.append(make('strong','vitals-summary-title','参战单位状态'),make('span','vitals-summary-counts',vitalsSummaryCounts()));
    const pinBtn=button(vitalsDockStage>0?'已固定在左侧栏':'在左侧栏常驻','text-button vitals-pin-btn'+(vitalsDockStage>0?' is-active':''),e=>{
      e.preventDefault();
      e.stopPropagation();
      toggleVitalsBarStage();
      if(vitalsDockStage>0&&details.open){details.open=false;vitalsInlineOpen=false;}
      pinBtn.textContent=vitalsDockStage>0?'已固定在左侧栏':'在左侧栏常驻';
      pinBtn.classList.toggle('is-active',vitalsDockStage>0);
    });
    summary.append(left,pinBtn);
    details.append(summary);

    const content=make('div','vitals-inline-body');
    populateVitalsGroups(content,false);
    details.append(content);
    body.append(details);
  }

  function renderVitalsDock(){
    syncVitalsBarButton();
    if(!vitalsDock)return;
    const oldScroll=vitalsDock.querySelector('.vitals-dock-body')?.scrollTop||0;
    vitalsDock.replaceChildren();
    if(vitalsDockStage===0){vitalsDock.hidden=true;return;}

    const heading=make('div','section-title vitals-dock-head');
    const toggleBtn=button('','vitals-dock-toggle',toggleVitalsFlyoutFold);
    toggleBtn.setAttribute('aria-expanded',String(vitalsDockStage===2));
    toggleBtn.title=vitalsDockStage===2?'折叠为紧凑标签':'向左展开参战单位状态';
    toggleBtn.setAttribute('aria-label',toggleBtn.title);
    const arrow=make('span','vitals-flyout-arrow');arrow.setAttribute('aria-hidden','true');
    toggleBtn.append(arrow,make('span','vitals-dock-title','参战单位状态'),make('small','vitals-dock-count',battle.units.length+' 单位'));
    heading.append(toggleBtn);
    vitalsDock.append(heading);

    if(vitalsDockStage===1){
      positionVitalsDock();
      return;
    }

    const dockBody=make('div','vitals-dock-body');
    populateVitalsGroups(dockBody,true);
    vitalsDock.append(dockBody);
    positionVitalsDock();
    if(oldScroll)dockBody.scrollTop=oldScroll;
  }
// 自定义执行序列、特殊行动轴/序列融合、意图与用法、三段式右外侧展开“本次行动安排”、长按拖拽及前后移动/前后插入（picker-sequence.js）

  let plansBarButton=null,activeStepDrag=null,pendingInsert=null;
  const srPlansMirror=make('div','sr-only plans-sr-mirror');
  panel.append(srPlansMirror);

  function initPlansBarButton(){
    if(plansBarButton)return;
    plansBarButton=button('','icon plans-bar-toggle',togglePlansBarStage);
    plansBarButton.innerHTML='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="4" width="18" height="16" rx="2"/><path d="M14 4v16M7 9h4M7 13h4M7 17h3"/></svg><span class="plans-bar-count" hidden>0</span>';
    const beforeNode=bar.querySelector('.entry-mode-toggle')||bar.querySelector('button');
    bar.insertBefore(plansBarButton,beforeNode);
    syncPlansBarButton(0);
  }

  function syncPlansBarButton(count){
    if(!plansBarButton)return;
    const active=plansDockStage>0;
    plansBarButton.setAttribute('aria-pressed',String(active));
    plansBarButton.setAttribute('aria-expanded',String(active));
    plansBarButton.title=active?'收起本次行动安排':'弹出本次行动安排';
    plansBarButton.setAttribute('aria-label',plansBarButton.title);
    const badge=plansBarButton.querySelector('.plans-bar-count');
    if(badge){
      badge.hidden=!(count>0);
      badge.textContent=String(count);
    }
  }

  function togglePlansBarStage(){
    plansDockStage=plansDockStage>0?0:1;
    renderPlans(composeAll());
    MCNameBadge.decorate(plansDock);
    positionPlansDock();
  }

  function togglePlansFlyoutExpand(){
    plansDockStage=plansDockStage===2?1:2;
    renderPlans(composeAll());
    MCNameBadge.decorate(plansDock);
    positionPlansDock();
  }

  function positionPlansDock(){
    if(!plansDock)return;
    if(disposed||!open||panel.hidden||plansDockStage===0){
      plansDock.hidden=true;
      return;
    }
    const pBox=panel.getBoundingClientRect(),barBox=bar.getBoundingClientRect();
    if(!pBox.width||!pBox.height){plansDock.hidden=true;return;}
    plansDock.hidden=false;
    plansDock.dataset.stage=String(plansDockStage);
    const view=host.visualViewport;
    const vLeft=(view?.offsetLeft||0)+8,vTop=(view?.offsetTop||0)+8;
    const vRight=(view?.offsetLeft||0)+(view?.width||host.innerWidth)-8;
    const vBottom=(view?.offsetTop||0)+(view?.height||host.innerHeight)-8;
    const narrow=(view?.width||host.innerWidth)<900;
    const anchorTop=Math.max(vTop,Math.round(barBox.bottom));
    if(plansDockStage===1){
      // Stage 1：右侧空间充足时挂在面板右外侧；窄屏或面板拖近屏幕右边缘内收时自动补齐左侧边框
      plansDock.style.width='auto';
      plansDock.style.maxHeight='none';
      const rawTabW=plansDock.offsetWidth||180;
      const canHangRight=!narrow&&(pBox.right+rawTabW+2<=vRight);
      plansDock.classList.toggle('is-narrow-flyout',!canHangRight);
      const tabW=plansDock.offsetWidth||rawTabW;
      const idealLeft=canHangRight?Math.round(pBox.right):Math.round(pBox.right-tabW-6);
      plansDock.style.left=Math.max(vLeft,Math.min(idealLeft,vRight-tabW))+'px';
      plansDock.style.top=anchorTop+'px';
      return;
    }
    // Stage 2：向右外侧展开完整“本次行动安排”；若面板靠近屏幕右边缘放不下则自动内收靠右停靠
    const idealRightExpand=Math.round(pBox.right+6);
    const rightRoom=vRight-idealRightExpand;
    const canExpandRight=!narrow&&rightRoom>=220;
    plansDock.classList.toggle('is-narrow-flyout',!canExpandRight);
    if(!canExpandRight){
      const w=Math.max(220,Math.min(narrow?pBox.width-12:286,vRight-vLeft));
      const maxH=Math.max(150,Math.min(Math.round(pBox.bottom-anchorTop-6),vBottom-anchorTop));
      plansDock.style.width=w+'px';
      plansDock.style.maxHeight=maxH+'px';
      plansDock.style.left=Math.max(vLeft,Math.min(Math.round(pBox.right-w-6),vRight-w))+'px';
      plansDock.style.top=anchorTop+'px';
      return;
    }
    const flyoutW=Math.min(308,rightRoom);
    const maxH=Math.max(160,Math.min(Math.round(pBox.bottom-anchorTop),vBottom-anchorTop));
    plansDock.style.width=flyoutW+'px';
    plansDock.style.maxHeight=maxH+'px';
    plansDock.style.left=Math.max(vLeft,Math.min(idealRightExpand,vRight-flyoutW))+'px';
    plansDock.style.top=anchorTop+'px';
  }

  function findChosenDetail(slot){
    return Array.from(body.querySelectorAll('.chosen-detail')).find(node=>node.dataset.slot===slot)||null;
  }
  function sequenceNumberOf(stepId){
    const idx=customSequence.findIndex(step=>step.id===stepId);
    return idx>=0?idx+1:0;
  }
  function slotStepPrefix(slot){
    if(!isCustomOrder())return '';
    const n=sequenceNumberOf(slot);
    return n>0?'第'+n+'步 · ':'';
  }
  function scrollBodyTo(targetNode){
    if(!targetNode||!body.contains(targetNode))return;
    const bodyRect=body.getBoundingClientRect(),nodeRect=targetNode.getBoundingClientRect(),pad=12;
    if(nodeRect.top<bodyRect.top+pad||nodeRect.bottom>bodyRect.bottom-pad){
      body.scrollTop=Math.max(0,body.scrollTop+(nodeRect.top-bodyRect.top)-pad);
    }
    targetNode.classList.remove('jump-flash');
    void targetNode.offsetWidth;
    targetNode.classList.add('jump-flash');
  }

  function focusSkillStep(slot){
    if(!selection[slot])return;
    const sk=selectedSkill(slot);
    if(slotCategory(slot)==='free'&&!freeNeedsAxisTarget(sk)){
      focusTarget={slot,index:0};choiceFocus=null;
      return;
    }
    const entry=movementEntries(slot).find(item=>item.ready&&item.state.point==null);
    setTargetFocus(entry?{slot,index:entry.targetIndex,moveKey:entry.key}:{slot,index:0});
  }

  function convertCurrentActorToCustom(){
    if(planOrder==='custom')return false;
    const seq=[],nextSel={};
    let seqCounter=nextStepSeq,mappedFocus=null;
    for(const cat of categoryOrder()){
      if(!selection[cat])continue;
      const stepId='step:'+(++seqCounter);
      nextSel[stepId]={...selection[cat],category:cat};
      seq.push({id:stepId,type:'skill',category:cat});
      if(focusTarget?.slot===cat)mappedFocus={...focusTarget,slot:stepId};
    }
    for(const [kind] of ascensionKinds){
      for(const [abilityId,state] of Object.entries(ascensionSelection[kind]||{})){
        const stepId='step:'+(++seqCounter);
        seq.push({id:stepId,type:'ascension',ascensionKind:kind,abilityId,name:state.name,usage:state.usage||''});
      }
    }
    const fSkills=freeSkills(),fById=new Map(fSkills.map(s=>[s.id,s]));
    for(const [freeId,state] of Object.entries(freeSelection||{})){
      const live=fById.get(freeId)||skillById.get(freeId);
      if(!live)continue;
      const stepId='step:'+(++seqCounter),oldSlot='free:'+freeId;
      if(selection[oldSlot]){
        nextSel[stepId]={...selection[oldSlot],category:'free',usage:state.usage||selection[oldSlot].usage||'',usageOpen:true};
      }else{
        nextSel[stepId]={category:'free',id:live.id,snapshot:live,signature:skillSignature(live),usage:state.usage||'',usageOpen:true,itemTargetChoice:null,effectBindings:{},editing:false,movementChoices:{},movementSettings:{},manualMovements:{},targets:newTargetStates(live)};
      }
      seq.push({id:stepId,type:'skill',category:'free'});
      if(focusTarget?.slot===oldSlot)mappedFocus={...focusTarget,slot:stepId};
    }
    planOrder='custom';
    selection=nextSel;
    customSequence=seq;
    nextStepSeq=seqCounter;
    ascensionSelection={authority:{},law:{}};
    freeSelection={};
    const firstSkill=seq.find(s=>s.type==='skill');
    if(mappedFocus)setTargetFocus(mappedFocus);
    else if(firstSkill)focusSkillStep(firstSkill.id);
    else{focusTarget={slot:seq[0]?.id||'action',index:0};choiceFocus=null;}
    for(const key of executionSlots())revalidateMovementChoices(key);
    return seq.length>0;
  }

  function switchPlanOrder(nextOrder){
    if(nextOrder==='custom-all'){
      savePlan();
      globalCustomAll=true;
      const choices=roster();
      const allKeys=new Set([...choices.map(p=>p.key),...actorPlans.keys()]);
      for(const key of allKeys){
        const person=choices.find(p=>p.key===key);
        const draft=actorPlans.get(key)||newPlan();
        withPlan(key,draft,person,()=>{
          convertCurrentActorToCustom();
          actorPlans.set(key,currentPlan());
        });
      }
      loadPlan(actorPlans.get(actorKey)||newPlan());
      setFeedback('已将全体可指挥角色的执行顺序同步开启为“自定义序列”（各角色内部独立排序）。');
      render();
      return;
    }
    globalCustomAll=false;
    if(nextOrder===planOrder){render();return;}
    if(nextOrder==='custom'){
      const hadAny=convertCurrentActorToCustom();
      savePlan();
      setFeedback(hadAny?'已切换为自定义序列，原有步骤已保留；继续点击下方技能或特殊行动可追加步骤。':'已切换为自定义序列：按执行顺序依次点击下方技能加入步骤，站位与射程将连续推演。');
      render();
      return;
    }
    if(isCustomOrder()){
      pendingInsert=null;
      const prevCount=customSequence.length;
      const nextSel={action:null,attack:null},nextAsc={authority:{},law:{}},nextFree={};
      let kept=0;
      const freeSteps=customSequence.filter(s=>s.type==='skill'&&s.category==='free'&&selection[s.id]);
      for(const fs of freeSteps){
        const st=selection[fs.id],fid=st.id;
        if(!nextFree[fid]){
          nextFree[fid]={name:st.snapshot?.name||fid,usage:st.usage||'',usageOpen:true};
          if(freeNeedsAxisTarget(selectedSkill(fs.id)))nextSel['free:'+fid]={...st,category:'free'};
          kept++;
        }
      }
      const customTextSteps=customSequence.filter(s=>s.type==='custom'&&String(s.text||'').trim()).map(s=>String(s.text).trim());
      if(customTextSteps.length){
        custom=[...customTextSteps,custom.trim()].filter(Boolean).join('\n');
        kept++;
      }
      const skillSteps=customSequence.filter(s=>s.type==='skill'&&s.category!=='free'&&selection[s.id]);
      const ascSteps=customSequence.filter(s=>s.type==='ascension');
      if(!skillSteps.length&&ascSteps.length){
        const firstAsc=ascSteps[0];
        nextAsc[firstAsc.ascensionKind][firstAsc.abilityId]={name:firstAsc.name,usage:firstAsc.usage||''};
        kept++;
      }else{
        const preferred=nextOrder==='attack-first'?['attack','action']:['action','attack'];
        let lockedBoth=false;
        for(const cat of preferred){
          if(lockedBoth)break;
          const found=skillSteps.find(s=>s.category===cat);
          if(!found)continue;
          const {category,...rest}=selection[found.id];
          nextSel[cat]=rest;
          kept++;
          const live=rest.snapshot||skillById.get(rest.id);
          if(ActionRules.occupiesBoth(live)){
            const other=cat==='action'?'attack':'action';
            if(nextSel[other]){nextSel[other]=null;kept--;}
            lockedBoth=true;
          }
        }
      }
      planOrder=nextOrder;
      selection=nextSel;
      customSequence=[];
      ascensionSelection=nextAsc;
      freeSelection=nextFree;
      const focusSlot=nextSel[nextOrder==='attack-first'?'attack':'action']?(nextOrder==='attack-first'?'attack':'action'):(nextSel.action?'action':nextSel.attack?'attack':'action');
      if(nextSel[focusSlot])focusSkillStep(focusSlot);
      else{focusTarget={slot:'action',index:0};choiceFocus=null;}
      for(const key of executionSlots())revalidateMovementChoices(key);
      savePlan();
      setFeedback(prevCount>kept?'已切回常规两步顺序，同名重复或额外步骤已收起（仅保留首项常规安排）。':'已按所选顺序更新射程与发送内容。');
      render();
      return;
    }
    planOrder=nextOrder;
    for(const key of executionSlots())revalidateMovementChoices(key);
    savePlan();
    feedback.textContent='已按所选顺序更新射程与发送内容。';
    render();
  }

  function activePendingInsert(){
    if(!pendingInsert||pendingInsert.actorKey!==actorKey||!isCustomOrder())return null;
    return customSequence.some(s=>s.id===pendingInsert.stepId)?pendingInsert:null;
  }

  function cancelPendingInsert(silent=false){
    if(!pendingInsert)return;
    pendingInsert=null;
    if(!silent){
      setFeedback('已取消指定插入位置，后续点选技能将默认追加到序列末尾。');
      render();
    }
  }

  function insertOrPushSequenceStep(stepEntry){
    const pending=activePendingInsert();
    if(pending){
      const anchorIdx=customSequence.findIndex(s=>s.id===pending.stepId);
      const insertIdx=pending.mode==='before'?anchorIdx:anchorIdx+1;
      customSequence.splice(insertIdx,0,stepEntry);
      pendingInsert=null;
      for(const key of executionSlots())revalidateMovementChoices(key);
      return {stepNumber:insertIdx+1,inserted:true,mode:pending.mode,anchorName:pending.stepName};
    }
    customSequence.push(stepEntry);
    for(const key of executionSlots())revalidateMovementChoices(key);
    return {stepNumber:customSequence.length,inserted:false,mode:null,anchorName:''};
  }

  function currentNormalStepIds(){
    const oldOrder=[];
    for(const cat of categoryOrder())if(selection[cat])oldOrder.push(cat);
    for(const [k] of ascensionKinds)for(const aid of Object.keys(ascensionSelection[k]||{}))oldOrder.push('asc:'+k+':'+aid);
    const fSkills=freeSkills(),fById=new Map(fSkills.map(s=>[s.id,s]));
    for(const fid of Object.keys(freeSelection||{}))if(fById.get(fid)||skillById.get(fid))oldOrder.push('free:'+fid);
    return oldOrder;
  }

  function promoteTrailingCustomToStep(){
    const text=String(custom||'').trim();
    if(!text)return null;
    if(!isCustomOrder())convertCurrentActorToCustom();
    const stepId='step:'+(++nextStepSeq);
    customSequence.push({id:stepId,type:'custom',text});
    custom='';
    return stepId;
  }

  function addCustomSequenceStep(options={}){
    const targetKey=options.actorKey||pendingInsert?.actorKey||actorKey;
    const person=roster().find(entry=>entry.key===targetKey);
    if(targetKey!==actorKey){
      if(!person)return;
      savePlan();
      actorKey=person.key;
      actorId=person.unitId||'';
      actorName=person.name;
      loadPlan(actorPlans.get(actorKey)||newPlan());
    }
    let upgraded=false;
    if(!isCustomOrder()){
      convertCurrentActorToCustom();
      upgraded=true;
    }
    let seedText=typeof options.text==='string'?options.text:'';
    if(options.fromBottomDraft){
      seedText=String(custom||'').trim();
      if(seedText)custom='';
    }
    const stepId='step:'+(++nextStepSeq);
    const placed=insertOrPushSequenceStep({id:stepId,type:'custom',text:seedText});
    focusTarget={slot:stepId,index:0};
    choiceFocus=null;
    const shortPreview=seedText?'：'+(seedText.length>18?seedText.slice(0,18)+'…':seedText):'';
    setFeedback(
      (upgraded?'已切换为自定义序列；':'')+
      (placed.inserted
        ?'已在「'+placed.anchorName+'」'+(placed.mode==='before'?'前面':'后面')+'插入第 '+placed.stepNumber+' 步（自定义行动）'+shortPreview+(seedText?'。':'，请在下方填写行动内容。')
        :'已加入第 '+placed.stepNumber+' 步（自定义行动）'+shortPreview+(seedText?'。':'，请在下方填写行动内容。'))
    );
    savePlan();
    render();
    const box=body.querySelector('.custom-step-box[data-step-id="'+stepId+'"]');
    scrollBodyTo(box||body.querySelector('.other-section'));
    box?.querySelector('textarea')?.focus({preventScroll:true});
  }

  function beginInsertRelative(targetKey,rawStepId,mode,stepName){
    if(pendingInsert&&pendingInsert.actorKey===targetKey&&pendingInsert.stepId===rawStepId&&pendingInsert.mode===mode){
      cancelPendingInsert();
      return;
    }
    const person=roster().find(entry=>entry.key===targetKey);
    if(targetKey!==actorKey){
      if(!person)return;
      savePlan();
      actorKey=person.key;
      actorId=person.unitId||'';
      actorName=person.name;
      loadPlan(actorPlans.get(actorKey)||newPlan());
    }
    let resolvedId=rawStepId,upgraded=!isCustomOrder();
    if(rawStepId==='custom'){
      const promotedId=promoteTrailingCustomToStep();
      if(!promotedId)return;
      resolvedId=promotedId;
    }else if(!isCustomOrder()){
      const oldOrder=currentNormalStepIds();
      convertCurrentActorToCustom();
      const idx=oldOrder.indexOf(rawStepId);
      resolvedId=customSequence[idx>=0?idx:0]?.id||'';
    }
    const anchorIdx=customSequence.findIndex(s=>s.id===resolvedId);
    if(anchorIdx<0)return;
    const desc=sequenceStepDescriptor(customSequence[anchorIdx],anchorIdx);
    const label=stepName||desc.name;
    pendingInsert={actorKey,mode,stepId:resolvedId,stepName:label};
    if(categoryCollapsed.action&&categoryCollapsed.attack)categoryCollapsed.action=false;
    savePlan();
    const dirText=mode==='before'?'前面':'后面';
    setFeedback((upgraded?'已自动切换为自定义序列；':'')+'准备在第 '+(anchorIdx+1)+' 步「'+label+'」'+dirText+'插入新行动：可点「+ 自定义行动」，或点击下方任意动作、攻击、特殊行动、权能/法则卡片（再次点击可取消）。');
    render();
  }

  function selectSkillForMode(categorySlot,skill){
    const findCard=()=>Array.from(body.querySelectorAll('.'+categorySlot+'-section .skill')).find(card=>card.dataset.skillId===skill.id);
    if(!isCustomOrder()){
      if(selection[categorySlot]?.id===skill.id&&selection[categorySlot].signature===skillSignature(skill)){selection[categorySlot]=null;render(findCard);return;}
      if(ascensionKinds.some(([kind])=>Object.keys(ascensionSelection[kind]).length)){ascensionSelection={authority:{},law:{}};setFeedback('已改选普通行动，取消当前角色的权能或法则安排。');}
      const other=categorySlot==='action'?'attack':'action';if(ActionRules.occupiesBoth(skill)||ActionRules.occupiesBoth(selectedSkill(other)))selection[other]=null;
      if(ActionRules.occupiesBoth(skill))setFeedback(skill.name+'同时消耗动作与攻击，本次只选择这一项。');
      selection[categorySlot]={id:skill.id,snapshot:skill,signature:skillSignature(skill),usage:'',usageOpen:false,itemTargetChoice:null,effectBindings:{},editing:false,movementChoices:{},movementSettings:{},manualMovements:{},targets:newTargetStates(skill)};
      const entry=movementEntries(categorySlot).find(item=>item.ready);setTargetFocus(entry?{slot:categorySlot,index:entry.targetIndex,moveKey:entry.key}:{slot:categorySlot,index:0});beginCategory(categorySlot);render(findCard);
      return;
    }
    const stepId='step:'+(++nextStepSeq);
    selection[stepId]={category:categorySlot,id:skill.id,snapshot:skill,signature:skillSignature(skill),usage:'',usageOpen:false,itemTargetChoice:null,effectBindings:{},editing:false,movementChoices:{},movementSettings:{},manualMovements:{},targets:newTargetStates(skill)};
    const placed=insertOrPushSequenceStep({id:stepId,type:'skill',category:categorySlot});
    categoryCollapsed[categorySlot]=false;
    const entry=movementEntries(stepId).find(item=>item.ready);
    setTargetFocus(entry?{slot:stepId,index:entry.targetIndex,moveKey:entry.key}:{slot:stepId,index:0});
    const disp=skill.displayName||skill.name;
    setFeedback(placed.inserted
      ?'已在「'+placed.anchorName+'」'+(placed.mode==='before'?'前面':'后面')+'插入第 '+placed.stepNumber+' 步（'+slotLabel(stepId)+'）：'+disp+'，后续站位与射程已同步推演。'
      :'已加入第 '+placed.stepNumber+' 步（'+slotLabel(stepId)+'）：'+disp+'。');
    savePlan();
    render(findCard);
  }

  function moveSequenceStep(stepId,delta){
    const idx=customSequence.findIndex(s=>s.id===stepId),nextIdx=idx+delta;
    if(idx<0||nextIdx<0||nextIdx>=customSequence.length)return;
    const [moved]=customSequence.splice(idx,1);
    customSequence.splice(nextIdx,0,moved);
    for(const key of executionSlots())revalidateMovementChoices(key);
    if(moved.type==='skill')focusSkillStep(moved.id);
    else{focusTarget={slot:moved.id,index:0};choiceFocus=null;}
    setFeedback('已将该步调整为第 '+(nextIdx+1)+' 步，后续站位与射程已按新顺序重新推演。');
    savePlan();
    render();
  }

  function removeSequenceStep(stepId){
    const idx=customSequence.findIndex(s=>s.id===stepId);
    if(idx<0)return;
    if(pendingInsert?.stepId===stepId)pendingInsert=null;
    customSequence.splice(idx,1);
    delete selection[stepId];
    for(const key of executionSlots())revalidateMovementChoices(key);
    if(focusTarget?.slot===stepId){
      const neighbor=customSequence[Math.min(idx,customSequence.length-1)];
      if(neighbor?.type==='skill')focusSkillStep(neighbor.id);
      else if(neighbor){focusTarget={slot:neighbor.id,index:0};choiceFocus=null;}
      else{focusTarget={slot:'action',index:0};choiceFocus=null;}
    }
    setFeedback('已移除第 '+(idx+1)+' 步，其余步骤与站位推演已更新。');
    savePlan();
    render();
  }

  function clearCustomSequence(){
    pendingInsert=null;
    customSequence=[];
    selection={};
    focusTarget={slot:'action',index:0};
    choiceFocus=null;
    setFeedback('已清空当前角色的自定义序列。');
    savePlan();
    render();
  }

  function stepBriefForSkill(slot,skill){
    if(!skill||selectionIssue(slot)||itemTargetIssue(skill,selection[slot]))return '待核对';
    if(slotCategory(slot)==='free'&&!freeNeedsAxisTarget(skill)){
      const u=(selection[slot]?.usage||'').trim();
      return u?(u.length>14?u.slice(0,13)+'…':u):'';
    }
    const parts=skill.targets.map((_,index)=>{
      const spec=specFor(slot,index),state=stateTarget(slot,index);
      if(!spec||!state)return '';
      if(spec.kind==='self')return '自身';
      if(spec.kind==='manual')return state.text.trim()?state.text.trim().slice(0,10):'待填';
      const point=choicePoint(slot,index),unit=state.mode==='unit'?battle.units.find(u=>u.id===state.unitId):null;
      if(point==null)return '待选目标';
      return unit?(unit.name||unit.fullName):fmtPos(point);
    }).filter(Boolean);
    const moves=movementEntries(slot);
    if(moves.length){
      const pendingMove=moves.some(m=>!landingAllowed(m,m.state.point));
      if(pendingMove)parts.push('待选落点');
      else if(moves.length===1&&moves[0].state.point!=null)parts.push(fmtPos(moves[0].state.point,'移至'));
    }
    const text=parts.join(' · ');
    return text.length>22?text.slice(0,21)+'…':text;
  }

  function formatCustomStepSingleLine(raw){
    const parts=String(raw||'').split(/\r?\n/).map(s=>s.trim()).filter(Boolean);
    return parts.reduce((acc,cur)=>!acc?cur:(/[。！？；;!?，,：:]$/.test(acc)?acc+' '+cur:acc+'；'+cur),'');
  }

  function sequenceStepDescriptor(step,idx){
    if(step.type==='custom'){
      const trimmed=formatCustomStepSingleLine(step.text);
      const shortName=trimmed?(trimmed.length>16?trimmed.slice(0,16)+'…':trimmed):'自定义行动';
      return {
        id:step.id,
        orderNum:idx+1,
        kindLabel:'自定义',
        badge:(idx+1)+'·自定义',
        iconKind:'other',
        name:shortName,
        quality:'',
        brief:trimmed?'':'待填写',
        status:trimmed?'ready':'configuring',
        active:focusTarget?.slot===step.id,
        jump:{kind:'custom-step',stepId:step.id},
      };
    }
    if(step.type==='ascension'){
      const ascMeta=ascensionKinds.find(([k])=>k===step.ascensionKind)||['authority','权能',5];
      const ascLabel=ascMeta[1],tier=ascMeta[2];
      const valid=profile().ascension?.tier>=tier&&ascensionItems(step.ascensionKind).some(item=>item.id===step.abilityId);
      const lawDup=step.ascensionKind==='law'&&customSequence.filter(s=>s.type==='ascension'&&s.ascensionKind==='law'&&s.abilityId===step.abilityId).length>1;
      const status=!valid||lawDup?'unavailable':step.usage.trim()?'ready':'configuring';
      return {
        id:step.id,
        orderNum:idx+1,
        kindLabel:ascLabel,
        badge:(idx+1)+'·'+ascLabel,
        iconKind:step.ascensionKind,
        name:step.name.trim(),
        quality:step.ascensionKind==='authority'?'传说':'神话',
        brief:!valid?'已失效':step.usage.trim()?step.usage.trim().slice(0,14)+(step.usage.trim().length>14?'…':''):'待填用法',
        status,
        active:focusTarget?.slot===step.id,
        jump:{kind:'ascension',ascensionKind:step.ascensionKind,abilityId:step.abilityId,stepId:step.id},
      };
    }
    const skill=selectedSkill(step.id),issue=selectionIssue(step.id);
    const isFree=step.category==='free';
    const status=issue||!skill?'unavailable':(isFree&&!freeNeedsAxisTarget(skill))?'ready':selectionStatus(step.id);
    const name=skill?(skill.displayName||skill.name):(selection[step.id]?.snapshot?.displayName||selection[step.id]?.snapshot?.name||'技能');
    const kindText=isFree?'特殊':slotLabel(step.id);
    return {
      id:step.id,
      orderNum:idx+1,
      kindLabel:kindText,
      badge:(idx+1)+'·'+kindText,
      iconKind:step.category,
      name,
      quality:skill?qualityName(skill):'',
      brief:issue?'需更新':stepBriefForSkill(step.id,skill),
      status,
      active:focusTarget?.slot===step.id,
      jump:{kind:'skill',slot:step.id},
    };
  }

  function jumpToActorStep(targetKey,jump,stepTitle=''){
    const person=roster().find(entry=>entry.key===targetKey);
    if(targetKey!==actorKey){
      if(!person)return;
      savePlan();
      actorKey=person.key;
      actorId=person.unitId||'';
      actorName=person.name;
      loadPlan(actorPlans.get(actorKey)||newPlan());
    }
    if(jump?.kind==='skill'&&selection[jump.slot]){
      const cat=slotCategory(jump.slot);
      categoryCollapsed[cat]=false;
      if(selection[jump.slot].snapshot?.builtin&&cat==='action')categoryCollapsed.builtin=false;
      focusSkillStep(jump.slot);
      savePlan();
      render();
      const detail=findChosenDetail(jump.slot)||body.querySelector('.'+cat+'-section');
      scrollBodyTo(detail);
    }else if(jump?.kind==='ascension'){
      categoryCollapsed[jump.ascensionKind]=false;
      focusTarget={slot:jump.stepId||null,index:0};
      choiceFocus=null;
      savePlan();
      render();
      const box=jump.stepId?body.querySelector('.ascension-step-box[data-step-id="'+jump.stepId+'"]'):Array.from(body.querySelectorAll('.ascension-'+jump.ascensionKind+' .ascension-card')).find(n=>n.dataset.abilityId===jump.abilityId);
      scrollBodyTo(box||body.querySelector('.ascension-'+jump.ascensionKind));
      box?.querySelector('textarea')?.focus({preventScroll:true});
    }else if(jump?.kind==='free'){
      categoryCollapsed.free=false;
      const slotKey='free:'+jump.skillId;
      if(selection[slotKey])focusSkillStep(slotKey);
      savePlan();
      render();
      const block=findChosenDetail(slotKey)||Array.from(body.querySelectorAll('.free-chosen')).find(n=>n.dataset.skillId===jump.skillId)||body.querySelector('.free-section');
      scrollBodyTo(block);
      if(!selection[slotKey])block?.querySelector('textarea')?.focus({preventScroll:true});
    }else if(jump?.kind==='custom-step'){
      focusTarget={slot:jump.stepId||null,index:0};
      choiceFocus=null;
      savePlan();
      render();
      const box=jump.stepId?body.querySelector('.custom-step-box[data-step-id="'+jump.stepId+'"]'):null;
      scrollBodyTo(box||body.querySelector('.other-section'));
      box?.querySelector('textarea')?.focus({preventScroll:true});
    }else if(jump?.kind==='custom'){
      savePlan();
      render();
      const input=body.querySelector('.custom-action');
      scrollBodyTo(input?.closest('.section')||input);
      input?.focus({preventScroll:true});
    }else{
      savePlan();
      render();
    }
    const who=actorDisplayName(actorKey,actorName);
    setFeedback('已跳转到 '+who+(stepTitle?' · '+stepTitle:'')+'。');
  }

  // 在“本次行动安排”中单独移除某角色的单个行动，或拖拽/按钮调整某角色的步骤顺序
  function removeSingleActorStep(targetKey,step){
    savePlan();
    if(pendingInsert&&pendingInsert.actorKey===targetKey&&pendingInsert.stepId===step.id)pendingInsert=null;
    const choices=roster(),person=choices.find(p=>p.key===targetKey),plan=actorPlans.get(targetKey);
    if(!plan)return;
    withPlan(targetKey,plan,person,()=>{
      if(isCustomOrder()&&step.id.startsWith('step:')){
        const idx=customSequence.findIndex(s=>s.id===step.id);
        if(idx>=0)customSequence.splice(idx,1);
        delete selection[step.id];
        if(focusTarget?.slot===step.id){
          const nb=customSequence[Math.min(Math.max(0,idx),customSequence.length-1)];
          if(nb?.type==='skill')focusSkillStep(nb.id);
          else{focusTarget={slot:nb?.id||'action',index:0};choiceFocus=null;}
        }
      }else if(step.jump?.kind==='skill'){
        const sl=step.jump.slot;
        if(sl.startsWith('free:')){
          const fid=sl.slice(5);
          delete freeSelection[fid];
          delete selection[sl];
        }else{
          selection[sl]=null;
        }
      }else if(step.jump?.kind==='ascension'){
        delete ascensionSelection[step.jump.ascensionKind]?.[step.jump.abilityId];
      }else if(step.jump?.kind==='free'){
        delete freeSelection[step.jump.skillId];
        delete selection['free:'+step.jump.skillId];
      }else if(step.jump?.kind==='custom'){
        custom='';
      }
      for(const key of executionSlots())revalidateMovementChoices(key);
      const updated=currentPlan();
      if(hasPlan(updated))actorPlans.set(targetKey,updated);
      else actorPlans.delete(targetKey);
    });
    loadPlan(actorPlans.get(actorKey)||newPlan());
    setFeedback('已移除 '+(person?actorDisplayName(targetKey,person.name):targetKey)+' 的「'+step.name+'」。');
    render();
  }

  function reorderActorStepsFromDock(targetKey,orderedIds,reason='drag'){
    savePlan();
    const choices=roster(),person=choices.find(p=>p.key===targetKey),plan=actorPlans.get(targetKey);
    if(!plan)return;
    withPlan(targetKey,plan,person,()=>{
      const customIdx=orderedIds.indexOf('custom');
      const promoteCustom=customIdx>=0&&customIdx<orderedIds.length-1&&!!String(custom||'').trim();
      const reorderableIds=promoteCustom?[...orderedIds]:orderedIds.filter(id=>id!=='custom');
      if(!isCustomOrder()){
        // 若常规模式下仅对调了“动作”与“攻击”（未把末尾“其它”前移），直接翻转两步顺序；否则无缝升格为自定义序列并按新顺序排列
        if(!promoteCustom&&reorderableIds.length===2&&reorderableIds.includes('action')&&reorderableIds.includes('attack')&&!Object.keys(freeSelection||{}).length){
          planOrder=reorderableIds[0]==='attack'?'attack-first':'action-first';
          globalCustomAll=false;
          for(const key of executionSlots())revalidateMovementChoices(key);
          actorPlans.set(targetKey,currentPlan());
          return;
        }
        const oldOrder=currentNormalStepIds();
        convertCurrentActorToCustom();
        const idMap=new Map(oldOrder.map((oldId,i)=>[oldId,customSequence[i]]));
        if(promoteCustom){
          const promotedId=promoteTrailingCustomToStep();
          if(promotedId)idMap.set('custom',customSequence.find(s=>s.id===promotedId));
        }
        const nextSeq=reorderableIds.map(oid=>idMap.get(oid)).filter(Boolean);
        for(const rest of customSequence)if(!nextSeq.includes(rest))nextSeq.push(rest);
        customSequence=nextSeq;
      }else{
        const byId=new Map(customSequence.map(s=>[s.id,s]));
        if(promoteCustom){
          const promotedId=promoteTrailingCustomToStep();
          if(promotedId)byId.set('custom',customSequence.find(s=>s.id===promotedId));
        }
        const nextSeq=reorderableIds.map(id=>byId.get(id)).filter(Boolean);
        for(const rest of customSequence)if(!nextSeq.includes(rest))nextSeq.push(rest);
        customSequence=nextSeq;
      }
      for(const key of executionSlots())revalidateMovementChoices(key);
      actorPlans.set(targetKey,currentPlan());
    });
    loadPlan(actorPlans.get(actorKey)||newPlan());
    const who=person?actorDisplayName(targetKey,person.name):targetKey;
    setFeedback((reason==='button'?'已调整 ':'已拖动更新 ')+who+' 的行动顺序，站位与射程已重算。');
    render();
  }

  function moveActorStepFromDock(entry,stepId,delta){
    if(entry.key===actorKey&&isCustomOrder()&&stepId.startsWith('step:')){
      moveSequenceStep(stepId,delta);
      return;
    }
    const reorderable=entry.steps.map(s=>s.id);
    const idx=reorderable.indexOf(stepId),nextIdx=idx+delta;
    if(idx<0||nextIdx<0||nextIdx>=reorderable.length)return;
    const [moved]=reorderable.splice(idx,1);
    reorderable.splice(nextIdx,0,moved);
    reorderActorStepsFromDock(entry.key,reorderable,'button');
  }

  function bindPlanStepDrag(itemNode,jumpBtn,rowNode,stepList,entry,step){
    let holdTimer=null,dragging=false,startX=0,startY=0,pointerId=null,ghost=null,overDelete=false,suppressClick=false;
    const dropZone=rowNode.querySelector('.plan-step-drop-delete');

    const cleanup=()=>{
      clearTimeout(holdTimer);holdTimer=null;
      if(ghost){ghost.remove();ghost=null;}
      rowNode.classList.remove('is-dragging-step');
      itemNode.classList.remove('is-drag-placeholder');
      dropZone?.classList.remove('is-hot');
      host.removeEventListener('pointermove',onMove,true);
      host.removeEventListener('pointerup',onEnd,true);
      host.removeEventListener('pointercancel',onCancel,true);
      if(activeStepDrag===cleanup)activeStepDrag=null;
      dragging=false;overDelete=false;pointerId=null;
    };

    const startDrag=(clientX,clientY)=>{
      if(disposed||!itemNode.isConnected)return;
      dragging=true;suppressClick=true;
      rowNode.classList.add('is-dragging-step');
      itemNode.classList.add('is-drag-placeholder');
      const rect=itemNode.getBoundingClientRect();
      ghost=itemNode.cloneNode(true);
      ghost.className='plan-step-item plan-drag-ghost is-'+step.status;
      ghost.style.width=Math.round(rect.width)+'px';
      ghost.style.left=Math.round(clientX-rect.width/2)+'px';
      ghost.style.top=Math.round(clientY-rect.height/2)+'px';
      shadow.append(ghost);
    };

    const hitDelete=(clientX,clientY)=>{
      if(!dropZone)return false;
      const r=dropZone.getBoundingClientRect(),pad=8;
      return r.width>0&&clientX>=r.left-pad&&clientX<=r.right+pad&&clientY>=r.top-pad&&clientY<=r.bottom+pad;
    };

    const onMove=e=>{
      if(e.pointerId!==pointerId)return;
      const dist=Math.hypot(e.clientX-startX,e.clientY-startY);
      if(!dragging){
        if(dist>8){clearTimeout(holdTimer);holdTimer=null;}
        return;
      }
      e.preventDefault();
      if(ghost){
        const w=parseFloat(ghost.style.width)||160;
        ghost.style.left=Math.round(e.clientX-w/2)+'px';
        ghost.style.top=Math.round(e.clientY-16)+'px';
      }
      overDelete=hitDelete(e.clientX,e.clientY);
      dropZone?.classList.toggle('is-hot',overDelete);
      ghost?.classList.toggle('is-over-delete',overDelete);
      if(overDelete||!stepList)return;

      const others=[...stepList.querySelectorAll('.plan-step-item')].filter(n=>n!==itemNode);
      const beforeNode=others.find(sib=>{const box=sib.getBoundingClientRect();return e.clientY<(box.top+box.bottom)/2;})||null;
      if(itemNode.nextElementSibling!==beforeNode)stepList.insertBefore(itemNode,beforeNode);
    };

    const onEnd=e=>{
      if(e.pointerId!==pointerId)return;
      const wasDragging=dragging,wasOverDelete=overDelete;
      const newOrder=wasDragging&&stepList?[...stepList.querySelectorAll('.plan-step-item')].map(n=>n.dataset.stepId).filter(Boolean):null;
      const oldOrder=entry.steps.map(s=>s.id);
      cleanup();
      if(!wasDragging)return;
      e.preventDefault();
      setTimeout(()=>{suppressClick=false;},80);
      if(wasOverDelete){
        removeSingleActorStep(entry.key,step);
      }else if(newOrder&&JSON.stringify(newOrder)!==JSON.stringify(oldOrder)){
        reorderActorStepsFromDock(entry.key,newOrder);
      }
    };

    const onCancel=e=>{if(e.pointerId===pointerId){cleanup();suppressClick=false;}};

    itemNode.addEventListener('pointerdown',e=>{
      if(!entry.editable||e.button!==0||e.isPrimary===false||e.target.closest?.('.plan-step-tools'))return;
      activeStepDrag?.();
      activeStepDrag=cleanup;
      pointerId=e.pointerId;startX=e.clientX;startY=e.clientY;
      suppressClick=false;
      holdTimer=setTimeout(()=>startDrag(startX,startY),210);
      host.addEventListener('pointermove',onMove,true);
      host.addEventListener('pointerup',onEnd,true);
      host.addEventListener('pointercancel',onCancel,true);
    });

    jumpBtn.addEventListener('click',e=>{
      if(suppressClick){e.preventDefault();e.stopPropagation();suppressClick=false;return;}
      jumpToActorStep(entry.key,step.jump,step.badge+' · '+step.name);
    });
  }

  function syncCustomSequenceBarLive(){
    if(!isCustomOrder())return;
    const barBox=body.querySelector('.custom-sequence-bar');
    if(barBox){
      customSequence.forEach((step,idx)=>{
        const chip=barBox.querySelector('.seq-chip[data-step-id="'+step.id+'"]');
        if(!chip)return;
        const desc=sequenceStepDescriptor(step,idx);
        chip.className='seq-chip is-'+desc.status+(desc.active?' is-active':'');
        const nameNode=chip.querySelector('.seq-name');
        if(nameNode)nameNode.textContent=desc.name;
        let briefNode=chip.querySelector('.seq-brief');
        if(desc.brief){
          if(!briefNode){
            briefNode=make('span','seq-brief');
            chip.querySelector('.seq-chip-jump')?.append(briefNode);
          }
          briefNode.textContent=desc.brief;
        }else if(briefNode){
          briefNode.remove();
        }
      });
    }
    for(const box of body.querySelectorAll('.custom-step-box')){
      box.classList.toggle('is-focused-step',focusTarget?.slot===box.dataset.stepId);
    }
  }

  function renderCustomSequenceBar(){
    if(!isCustomOrder())return;
    const barBox=make('div','custom-sequence-bar'),head=make('div','seq-bar-head');
    head.append(make('strong','seq-bar-title','自定义序列'),make('span','seq-bar-sub',customSequence.length?'共 '+customSequence.length+' 步 · 按步骤顺序连续推演站位与射程':'未添加步骤 · 点击下方技能或「+ 自定义行动」依次加入'));
    const addCustomBtn=button('+ 自定义行动','text-button seq-add-custom-btn',()=>addCustomSequenceStep());
    addCustomBtn.title='在序列中新增一步纯文本自定义行动';
    head.append(addCustomBtn);
    if(customSequence.length)head.append(button('清空序列','text-button seq-clear-btn',clearCustomSequence));
    barBox.append(head);
    if(!customSequence.length){
      barBox.append(make('p','seq-bar-empty','按实际执行顺序点击下方「战术动作」「攻击行动」「特殊行动」「权能 / 法则」卡片或上方「+ 自定义行动」加入步骤；支持同一普攻或技能重复加入多次。'));
    }else{
      const list=make('div','seq-chip-list');
      list.setAttribute('role','list');
      const activeIns=activePendingInsert();
      const appendArrow=()=>{const arrow=make('span','seq-arrow','→');arrow.setAttribute('aria-hidden','true');list.append(arrow);};
      const makeSeqInsertChip=()=>{
        const box=make('div','seq-insert-indicator');
        const quickCustomBtn=button('+ 自定义行动','seq-ins-custom-btn',()=>addCustomSequenceStep());
        quickCustomBtn.title='在此位置直接插入一步自定义行动';
        const cancelBtn=button('×','seq-ins-cancel',()=>cancelPendingInsert());
        cancelBtn.title='取消插入位置';cancelBtn.setAttribute('aria-label','取消在此处插入行动');
        box.append(make('span','seq-ins-text','+ 待在此处插入：点选技能或'),quickCustomBtn,cancelBtn);
        return box;
      };
      customSequence.forEach((step,idx)=>{
        if(idx>0)appendArrow();
        const isBefore=activeIns?.stepId===step.id&&activeIns.mode==='before';
        const isAfter=activeIns?.stepId===step.id&&activeIns.mode==='after';
        if(isBefore){
          list.append(makeSeqInsertChip());
          appendArrow();
        }
        const desc=sequenceStepDescriptor(step,idx);
        const chip=make('div','seq-chip is-'+desc.status+(desc.active?' is-active':''));
        chip.dataset.stepId=step.id;
        chip.setAttribute('role','listitem');
        const main=button('','seq-chip-jump',()=>jumpToActorStep(actorKey,desc.jump,'第 '+desc.orderNum+' 步 · '+desc.name));
        const nameNode=make('span','seq-name',desc.name);
        if(qualityNames.has(desc.quality))nameNode.dataset.quality=desc.quality;
        main.append(make('span','seq-num',String(desc.orderNum)),make('span','seq-kind kind-'+desc.iconKind,desc.kindLabel),nameNode);
        if(desc.brief)main.append(make('span','seq-brief',desc.brief));
        const actions=make('span','seq-actions');
        const insBeforeBtn=button('+◀','seq-btn seq-ins-before'+(isBefore?' is-active':''),()=>beginInsertRelative(actorKey,step.id,'before',desc.name));
        insBeforeBtn.title='在此步前面插入行动';insBeforeBtn.setAttribute('aria-label','在第'+desc.orderNum+'步前面插入行动');
        const insAfterBtn=button('+▶','seq-btn seq-ins-after'+(isAfter?' is-active':''),()=>beginInsertRelative(actorKey,step.id,'after',desc.name));
        insAfterBtn.title='在此步后面插入行动';insAfterBtn.setAttribute('aria-label','在第'+desc.orderNum+'步后面插入行动');
        const prevBtn=button('◀','seq-btn seq-move-prev',()=>moveSequenceStep(step.id,-1));
        prevBtn.disabled=idx===0;prevBtn.title='前移一步';prevBtn.setAttribute('aria-label','第'+desc.orderNum+'步前移');
        const nextBtn=button('▶','seq-btn seq-move-next',()=>moveSequenceStep(step.id,1));
        nextBtn.disabled=idx===customSequence.length-1;nextBtn.title='后移一步';nextBtn.setAttribute('aria-label','第'+desc.orderNum+'步后移');
        const delBtn=button('×','seq-btn seq-remove',()=>removeSequenceStep(step.id));
        delBtn.title='移除此步';delBtn.setAttribute('aria-label','移除第'+desc.orderNum+'步');
        actions.append(insBeforeBtn,insAfterBtn,prevBtn,nextBtn,delBtn);
        chip.append(main,actions);
        list.append(chip);
        if(isAfter){
          appendArrow();
          list.append(makeSeqInsertChip());
        }
      });
      barBox.append(list);
    }
    body.append(barBox);
  }

  function renderTargets(slot,skill,parent,options={}){
    const isFreeSlot=slotCategory(slot)==='free';
    const detail=make('div','chosen-detail'+(isFreeSlot?' free-chosen':'')),head=make('div','chosen-heading');
    detail.dataset.slot=slot;
    if(isFreeSlot)detail.dataset.skillId=skill.id;
    const dispName=skill.displayName||skill.name;
    const activeIns=activePendingInsert();
    if(isCustomOrder()){
      const stepNum=sequenceNumberOf(slot),idx=stepNum-1;
      detail.classList.toggle('is-focused-step',focusTarget?.slot===slot);
      const titleGroup=make('div','chosen-title-group');
      titleGroup.append(make('span','step-order-pill','第 '+stepNum+' 步'),applyQuality(make('strong','',dispName),skill));
      const controlsGroup=make('div','chosen-actions');
      const insBefore=button('+ 前插','text-button step-insert-before'+(activeIns?.stepId===slot&&activeIns.mode==='before'?' is-active':''),()=>beginInsertRelative(actorKey,slot,'before',dispName));
      insBefore.title='在此行动前面插入新行动';
      const insAfter=button('+ 后插','text-button step-insert-after'+(activeIns?.stepId===slot&&activeIns.mode==='after'?' is-active':''),()=>beginInsertRelative(actorKey,slot,'after',dispName));
      insAfter.title='在此行动后面插入新行动';
      const upBtn=button('↑ 前移','text-button step-move-up',()=>moveSequenceStep(slot,-1));upBtn.disabled=idx<=0;
      const downBtn=button('↓ 后移','text-button step-move-down',()=>moveSequenceStep(slot,1));downBtn.disabled=idx<0||idx>=customSequence.length-1;
      const finish=button('完成选择','text-button finish-selection',()=>{const errors=compose(false,slot).errors;if(errors.length){setFeedback(errors.join('\n'));return;}selection[slot].editing=false;setFeedback('第 '+stepNum+' 步（'+dispName+'）已选好。');render();});
      finish.disabled=compose(false,slot).errors.length>0;
      controlsGroup.append(insBefore,insAfter,upBtn,downBtn,finish,button('移除此步','text-button',()=>removeSequenceStep(slot)));
      head.append(titleGroup,controlsGroup);
    }else{
      head.append(applyQuality(make('strong','',dispName),skill));
      const controlsGroup=make('div','chosen-actions');
      const insBefore=button('+ 前插','text-button step-insert-before',()=>beginInsertRelative(actorKey,slot,'before',dispName));
      insBefore.title='切换自定义序列并在此行动前面插入新行动';
      const insAfter=button('+ 后插','text-button step-insert-after',()=>beginInsertRelative(actorKey,slot,'after',dispName));
      insAfter.title='切换自定义序列并在此行动后面插入新行动';
      const finish=button('完成选择','text-button finish-selection',()=>{const errors=compose(false,slot).errors;if(errors.length){setFeedback(errors.join('\n'));return;}selection[slot].editing=false;setFeedback(dispName+'已选好。');render();});
      finish.disabled=compose(false,slot).errors.length>0;
      controlsGroup.append(insBefore,insAfter,finish,button('取消选择','text-button',options.onCancel||(()=>{selection[slot]=null;render();})));
      head.append(controlsGroup);
    }
    detail.append(head);
    const issue=selectionIssue(slot);if(issue)detail.append(make('p','warning',issue));
    if(movementBases(slot).length&&skill.targets.length>1)detail.append(make('p','target-help','位移默认按效果原顺序预览，后续目标按预计新站位选择；重复作用沿用已选目标。特殊时机可展开“调整位移顺序”修改。'));
    const description=make('details');description.append(make('summary','','效果与描述'),make('div','detail-text',effectText(skill.effects)+(skill.description?'\n'+skill.description:'')));detail.append(description);

    // 意图与用法（选填）：常规动作/攻击默认折叠，特殊行动默认展开
    const usageDetails=make('details','usage-details'+(isFreeSlot?' free-usage-details':''));
    usageDetails.open=isFreeSlot?selection[slot].usageOpen!==false:(!!selection[slot].usageOpen||!!selection[slot].usage?.trim());
    usageDetails.addEventListener('toggle',()=>{if(usageDetails.isConnected&&selection[slot]){selection[slot].usageOpen=usageDetails.open;if(options.syncFreeState)options.syncFreeState.usageOpen=usageDetails.open;}});
    const usageArea=make('textarea',isFreeSlot?'free-usage':'skill-usage');
    usageArea.value=selection[slot].usage||'';
    usageArea.placeholder=isFreeSlot?'选填：目标、时机、施加意图或具体用法，例如“攻击前对自身使用”。':'选填：如施加攻击意图（瞄准咽喉 / 魔力回路）、释放时机或具体用法。';
    usageArea.setAttribute('aria-label',(skill.displayName||skill.name)+'的意图与用法');
    usageArea.addEventListener('input',()=>{
      selection[slot].usage=usageArea.value;
      if(options.syncFreeState)options.syncFreeState.usage=usageArea.value;
      updatePreview();
    });
    usageDetails.append(make('summary','','意图与用法（选填）'),usageArea);
    detail.append(usageDetails);

    renderEffectBindings(slot,skill,detail);
    if(skill.itemTargetChoices?.length&&!skill.itemEffectMapping){
      const group=choiceStep(make('div','item-target-binding'),slot,'item',''),label=make('label','item-target-label','本次效果适用的目标项'),select=make('select','item-target-choice');select.setAttribute('aria-label',skill.name+'适用的目标项');
      option(select,'','请选择一项');for(const choice of skill.itemTargetChoices)option(select,String(choice.index),choice.label);
      select.value=selection[slot].itemTargetChoice==null?'':String(selection[slot].itemTargetChoice);select.addEventListener('change',()=>chooseItemTarget(slot,num(select.value)));
      label.append(select);group.append(label,make('p','target-help','多条效果共用目标标签，请按这条效果的说明选择适用的一项，再选择人物或坐标。'));detail.append(group);
    }
    const targetIssue=itemTargetIssue(skill,selection[slot]);if(targetIssue){detail.append(make('p','warning',targetIssue));parent.append(detail);return;}
    renderMovementBindings(slot,skill,detail);
    const sequential=!skill.builtin&&skill.targets.length>1&&rawMovementBases(slot).length>0,targetNodes=new Map();
    skill.targets.forEach((_,index)=>{
      const spec=specFor(slot,index),state=stateTarget(slot,index),target=choiceStep(make('div','target target-choice-box'),slot,'target',index);target.dataset.slot=slot;target.dataset.index=String(index);bindSelectionBox(target,'选择目标'+(index+1)+(spec.effectLabel?' · '+spec.effectLabel:''),()=>editTarget(slot,index));
      const header=make('div','target-head');header.append(button('目标'+(index+1)+(spec.effectLabel?' · '+spec.effectLabel:''),'target-tab',()=>editTarget(slot,index)),make('span','target-type',skill.ascensionActive&&spec.kind==='manual'?'作用目标 / 使用方式':spec.label));target.append(header);
      const ruleNotes=spec.notes.filter(note=>note.includes('项数'));if(ruleNotes.length)target.append(make('p','warning',ruleNotes.join('；')));
      if(skill.targets[index].range==null&&spec.kind!=='manual'){const rangeLabel=make('label','manual-range','有效距离未注明，请补充：'),input=numberInput(state.rangeOverride,value=>{state.rangeOverride=value!=null&&value>=0?value:null;setTargetFocus({slot,index});render();});input.min='0';input.setAttribute('aria-label',`${skill.name}目标${index+1}有效距离`);rangeLabel.append(input);target.append(rangeLabel);}
      if(spec.kind==='area'&&skill.targets[index].radius==null){const label=make('label','manual-range','范围大小未注明，请补充：'),input=numberInput(state.radiusOverride,value=>{state.radiusOverride=value!=null&&value>=0?value:null;render();});input.min='0';input.setAttribute('aria-label',`${skill.name}目标${index+1}范围大小`);label.append(input);target.append(label);}
      if(spec.kind==='area'&&skill.targets[index].shape==null){const label=make('label','manual-range','范围形状未注明，请选择：'),select=make('select','shape-select');option(select,'','未选择');for(const shape of ['圆','扇','锥','线','环'])option(select,shape,shape);select.value=state.shapeOverride||'';select.setAttribute('aria-label',`${skill.name}目标${index+1}范围形状`);select.addEventListener('change',()=>{state.shapeOverride=select.value||null;render();});label.append(select);target.append(label);}
      const controls=make('div','target-controls');
      if(spec.kind==='self')controls.append(make('span','small',actor()?`自身：${actor().fullName||actor().name}（${fmtPos(origin(slot,index))}）`:'请先选择行动者'));
      else if(spec.kind==='manual'){const input=make('input');input.type='text';input.value=state.text;input.placeholder=skill.ascensionActive?'填写作用目标、方向或具体使用方式（作用于自身可填“自身”）':'填写该效果的作用目标或点位';input.setAttribute('aria-label',`目标${index+1}说明`);input.addEventListener('input',()=>{state.text=input.value;selection[slot].editing=false;updatePreview();});controls.append(input);}
      else{
        if(spec.kind==='single'){const select=make('select','unit-target');select.setAttribute('aria-label',`${skill.name}目标${index+1}单位`);option(select,'','选择目标单位，或点击轴上点位');const positions=positionsForTarget(slot,index);for(const unit of battle.units){const point=positions.get(unit.id),allowed=canPoint(slot,index,point)&&eligibleUnit(unit,spec);option(select,unit.id,(unit.fullName||unit.name)+' · '+fmtPos(point)+unitHpOptionSuffix(unit)+(allowed?'':' · 超距或不符合筛选'),!allowed);}select.value=state.mode==='unit'?state.unitId:'';select.addEventListener('change',()=>{if(select.value)chooseUnit(slot,index,select.value);});controls.append(select);}
        const label=make('label','small',spec.kind==='area'?'中心点 ':'点位 ');
        const curPt=spec.kind==='area'&&spec.range===0?origin(slot,index):state.mode==='point'?state.point:null;
        if(is2DBattle()){
          const cg=coord2DInputGroup(curPt,battle.bounds,value=>{if(value!==null)choosePoint(slot,index,value);},`${skill.name}目标${index+1}点位`,spec.kind==='area'&&spec.range===0);
          label.append(cg.wrap);
        }else{
          const point=numberInput(curPt,value=>{if(value!==null)choosePoint(slot,index,value);});point.setAttribute('aria-label',`${skill.name}目标${index+1}点位`);if(Array.isArray(battle.bounds)){point.min=battle.bounds[0];point.max=battle.bounds[1];}label.append(point);
        }
        controls.append(label);
        controls.append(button(is2DBattle()?'在网格选择':'在坐标轴选择','text-button',()=>{editTarget(slot,index);body.querySelector('.axis-box')?.scrollIntoView({block:'nearest'});}));
      }
      target.append(controls);
      const point=choicePoint(slot,index),chosen=state.mode==='unit'?battle.units.find(u=>u.id===state.unitId):null;
      target.append(make('div','target-state',spec.kind==='manual'?(state.text?'已填写':'待填写'):point!=null?'已选：'+(chosen?(chosen.fullName||chosen.name)+' · ':'')+fmtPos(point):'待选择'));
      if(targetBlocked(slot,index))target.append(make('div','warning','请先完成前面的目标和位移步骤，再选择此目标。'));
      else if(point!=null&&spec.kind!=='manual'&&!targetReadyAt(slot,index,positionsForTarget(slot,index)))target.append(make('div','warning','当前目标超出有效距离或范围信息不完整，请重新选择。'));
      if(is2DBattle()&&spec.kind==='area'&&['扇','锥','线'].includes(spec.shape)&&point!=null){
        const tieInfo=ActionRules.aoeDirOptions2D(origin(slot,index),point,facing());
        if(tieInfo.isTie){
          const curDir=areaFor(slot,index)?.direction2D||tieInfo.defaultDir;
          const tieRow=make('div','aoe-dir-tie');
          tieRow.append(make('span','','斜向等距朝向：'));
          for(const optDir of tieInfo.options){
            const isAct=curDir===optDir;
            const dBtn=button(fmtFacingWord(optDir)+' '+fmtFacingArrow(optDir),'aoe-dir-btn'+(isAct?' is-active':''),()=>{
              state.aoeDirOverride=optDir;
              render();
            });
            dBtn.setAttribute('aria-pressed',String(isAct));
            tieRow.append(dBtn);
          }
          target.append(tieRow);
        }
      }
      const tTraj=trajInfoForTarget(slot,index);
      if(tTraj&&tTraj.mode==='free'&&!skill.builtin&&spec.kind!=='self'&&spec.kind!=='manual'){
        renderRouteSummary(target,tTraj);
      }else if(tTraj&&tTraj.mode==='straight'&&tTraj.over){
        target.append(make('div','warning',`直线轨迹长度 L=${tTraj.trace.totalLength} 超出上限 Y=${tTraj.cap}，请重新选择目标。`));
      }
      const trajNote=tTraj&&tTraj.mode==='free'?' · 自由轨迹'+(tTraj.cap!=null?'（L≤'+tTraj.cap+'）':''):tTraj&&tTraj.mode==='straight'&&tTraj.cap!=null?' · 直线轨迹（L≤'+tTraj.cap+'）':tTraj&&tTraj.mode==='none'&&spec.kind!=='self'&&spec.range!==0?' · 无轨迹':'';
      const note=(spec.kind==='area'?`范围 ${spec.radius??'未注明'} · ${spec.shape??'形状未注明'} · ${({enemy:'敌方',ally:'友方',all:'所有',environment:'环境'})[spec.filter]||'未注明筛选'}`+(spec.tagRange!=null?' · 有效距离 '+spec.range+giantNote(spec):''):spec.range!=null?'有效距离 '+spec.range+giantNote(spec):'')+trajNote;
      if(note)target.append(make('div','target-help',note));
      if(sequential){renderMovementSupplement(slot,skill,index,target);targetNodes.set(index,target);}else{renderMovement(slot,skill,index,target);detail.append(target);}
    });
    if(sequential)renderSelectionSequence(slot,skill,targetNodes,detail);
    parent.append(detail);
  }

  function skillIcon(skill,slot){
    const icon=make('span','skill-icon');icon.setAttribute('aria-hidden','true');
    const paths={...builtinIconPaths,move:'<path d="M12 3v18M3 12h18M8 7l4-4 4 4M8 17l4 4 4-4M7 8l-4 4 4 4m10-8 4 4-4 4"/>',charge:'<path d="m13 2-9 12h7l-1 8 10-13h-7l1-7Z"/>',aim:'<circle cx="12" cy="12" r="7"/><path d="M12 2v5m0 10v5M2 12h5m10 0h5"/><circle cx="12" cy="12" r="1"/>',escape:'<path d="M9 3H4v18h5m5-13 4 4-4 4M8 12h13"/>',attack:'<path d="m5 19 2-2m-4 4 2-2m1-5 4 4M8 16 19 5l1-3-3 1L6 14"/>',action:'<path d="m4 20 12-12m-3-3 6 6M6 3v4M4 5h4m11 9v6m-3-3h6"/>'};
    const cat=slotCategory(slot);
    icon.innerHTML='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">'+(paths[skill.builtin]||paths[cat]||paths.action)+'</svg>';
    return icon;
  }

  function selectionStatus(slot){
    if(!selection[slot])return '';
    if(slotCategory(slot)==='free'&&!freeNeedsAxisTarget(selectedSkill(slot)))return selectionIssue(slot)?'configuring':'ready';
    return !selection[slot].editing&&compose(false,slot).errors.length===0?'ready':'configuring';
  }

  function updateSelectionIndicators(){
    if(!isCustomOrder()){
      for(const slot of ['action','attack']){
        const status=selectionStatus(slot);
        for(const card of body.querySelectorAll('.'+slot+'-section .skill')){
          const selected=card.dataset.skillId===selection[slot]?.id;
          card.classList.toggle('selected',selected);
          card.classList.toggle('is-ready',selected&&status==='ready');
          card.classList.toggle('is-configuring',selected&&status==='configuring');
          card.setAttribute('aria-pressed',String(selected));
          const label=card.querySelector('.skill-status');
          if(label)label.textContent=selected?(status==='ready'?'已选好':'选择中'):'';
        }
        const finish=body.querySelector('.'+slot+'-section .finish-selection');
        if(finish)finish.disabled=compose(false,slot).errors.length>0;
        updateCategoryHeading(slot,status);
      }
      for(const detail of body.querySelectorAll('.free-section .chosen-detail')){
        const stepSlot=detail.dataset.slot;
        const finish=detail.querySelector('.finish-selection');
        if(finish&&stepSlot)finish.disabled=compose(false,stepSlot).errors.length>0;
      }
      return;
    }
    for(const slot of ['action','attack']){
      const catSteps=customSequence.filter(s=>s.type==='skill'&&s.category===slot);
      const anyConfig=catSteps.some(s=>selectionStatus(s.id)!=='ready');
      const catStatus=!catSteps.length?'':anyConfig?'configuring':'ready';
      for(const card of body.querySelectorAll('.'+slot+'-section .skill')){
        const matches=catSteps.filter(s=>selection[s.id]?.id===card.dataset.skillId);
        const selected=matches.length>0;
        const cardConfig=matches.some(s=>selectionStatus(s.id)!=='ready');
        const cardStatus=!selected?'':cardConfig?'configuring':'ready';
        card.classList.toggle('selected',selected);
        card.classList.toggle('is-ready',selected&&cardStatus==='ready');
        card.classList.toggle('is-configuring',selected&&cardStatus==='configuring');
        card.setAttribute('aria-pressed',String(selected));
        const label=card.querySelector('.skill-status');
        if(label){
          const nums=matches.map(s=>sequenceNumberOf(s.id));
          label.textContent=!selected?'':matches.length===1?'第'+nums[0]+'步·'+(cardStatus==='ready'?'已选好':'选择中'):'第'+nums.join('、')+'步';
        }
      }
      for(const detail of body.querySelectorAll('.'+slot+'-section .chosen-detail')){
        const stepSlot=detail.dataset.slot;
        detail.classList.toggle('is-focused-step',focusTarget?.slot===stepSlot);
        const finish=detail.querySelector('.finish-selection');
        if(finish&&stepSlot)finish.disabled=compose(false,stepSlot).errors.length>0;
      }
      updateCategoryHeading(slot,catStatus);
    }
    for(const detail of body.querySelectorAll('.free-section .chosen-detail')){
      const stepSlot=detail.dataset.slot;
      detail.classList.toggle('is-focused-step',focusTarget?.slot===stepSlot);
      const finish=detail.querySelector('.finish-selection');
      if(finish&&stepSlot)finish.disabled=compose(false,stepSlot).errors.length>0;
    }
  }

  function updateCategoryHeading(slot,status=selectionStatus(slot)){
    const section=body.querySelector('.'+slot+'-section');if(!section)return;
    const toggle=section.querySelector('.category-toggle'),content=section.querySelector('.category-content'),summary=section.querySelector('.category-summary'),collapsed=!!categoryCollapsed[slot];
    toggle.setAttribute('aria-expanded',String(!collapsed));content.hidden=collapsed;section.classList.toggle('is-collapsed',collapsed);
    summary.className='category-summary'+(status?' is-'+status:'');summary.replaceChildren();
    if(isCustomOrder()){
      const catSteps=customSequence.filter(s=>s.type==='skill'&&s.category===slot);
      if(catSteps.length){
        summary.append(doc.createTextNode('已排 '+catSteps.length+' 步：'));
        catSteps.forEach((step,idx)=>{
          if(idx>0)summary.append(doc.createTextNode('、'));
          const sk=selectedSkill(step.id),numText='#'+sequenceNumberOf(step.id)+' ';
          summary.append(doc.createTextNode(numText));
          if(sk)summary.append(applyQuality(make('span','category-selected-skill',sk.displayName||sk.name),sk));
          else summary.append(doc.createTextNode(selection[step.id]?.snapshot?.name||'技能'));
        });
        if(status==='configuring')summary.append(doc.createTextNode(' · 待完成'));
      }else{
        summary.textContent='自定义序列 · 点击卡片加入步骤（可多次选择）';
      }
      MCNameBadge.decorate(summary);
      return;
    }
    const skill=selectedSkill(slot);
    if(skill){
      const text=compose(false,slot).text.replace(/^使用(?:动作|攻击):\s*/,''),details=text.startsWith(skill.name)?text.slice(skill.name.length):text;
      summary.append(doc.createTextNode('当前已选择技能：'),applyQuality(make('span','category-selected-skill',skill.name),skill),doc.createTextNode(details+(status==='configuring'?' · 待完成':'')));
    }else{
      const occupied=selectedSkill(slot==='action'?'attack':'action');
      summary.textContent=ActionRules.occupiesBoth(occupied)?'已由'+occupied.name+'占用（同时消耗动作与攻击）':'未选择 · 可选一项';
    }
    MCNameBadge.decorate(summary);
  }

  function toggleCategory(slot){categoryCollapsed[slot]=!categoryCollapsed[slot];updateCategoryHeading(slot);savePlan();}

  function renderCategory(slot,title,skills){
    const section=make('section','section '+slot+'-section'),heading=make('h2','section-title category-heading'),toggle=button('','category-toggle',()=>toggleCategory(slot)),content=make('div','category-content'),chevron=make('span','category-chevron');
    chevron.setAttribute('aria-hidden','true');content.id='action-picker-category-'+slot;toggle.setAttribute('aria-controls',content.id);
    toggle.append(categoryTitle(slot,title),make('span','category-summary'),chevron);heading.append(toggle);section.append(heading,content);
    const catSteps=isCustomOrder()?customSequence.filter(s=>s.type==='skill'&&s.category===slot):[];
    for(const builtinGroup of [true,false]){
      const items=skills.filter(skill=>!!skill.builtin===builtinGroup&&!(slot==='attack'&&skill.builtin&&skill.builtin!=='attack'));
      if(!items.length)continue;
      const group=make('div',builtinGroup?'builtin-group':'skills-group'),groupTitle=make('h3','group-title',builtinGroup?(slot==='action'?'特殊动作':'普通攻击'):(slot==='action'?'动作技能':'攻击技能')),list=make('div',builtinGroup?'builtin-list':'skill-list');
      group.append(groupTitle,list);
      if(builtinGroup&&slot==='action')collapsibleBuiltins(group,groupTitle,list,items);
      for(const skill of items){
        const matches=isCustomOrder()?catSteps.filter(s=>selection[s.id]?.id===skill.id):[];
        const chosen=isCustomOrder()?matches.length>0:selection[slot]?.id===skill.id;
        const status=!chosen?'':isCustomOrder()?(matches.some(s=>selectionStatus(s.id)!=='ready')?'configuring':'ready'):selectionStatus(slot);
        const statusText=!chosen?'':isCustomOrder()?(matches.length===1?'第'+sequenceNumberOf(matches[0].id)+'步·'+(status==='ready'?'已选好':'选择中'):'第'+matches.map(s=>sequenceNumberOf(s.id)).join('、')+'步'):(status==='ready'?'已选好':'选择中');
        const card=button('','skill'+(builtinGroup?' builtin-card':'')+(chosen?' selected is-'+status:''),()=>selectSkill(slot,skill));
        card.dataset.skillId=skill.id;applyQuality(card,skill);card.setAttribute('aria-pressed',String(chosen));
        const row=make('div','skill-heading'),name=make('div','skill-name',skill.displayName||skill.name);
        if(!builtinGroup||skill.quality||skill.qualityBadge)name.append(make('small','quality-label',skill.qualityBadge||qualityName(skill)||'主动'));
        row.append(skillIcon(skill,slot),name,make('span','skill-status',statusText));
        const moves=movementCount(skill);if(moves){card.classList.add('has-move');card.append(movementMark('card-move','含位移效果 · '+moves+' 段'));}
        card.append(row,costLine('消耗：'+(skill.builtin==='sprint'?'1 动作 + 1 攻击':skill.builtin?(slot==='action'?'1 动作':'1 攻击'):(skill.cost||'未注明'))));
        if(skill.sourceNote)card.append(make('div','small',skill.sourceNote));
        if(builtinGroup&&skill.builtin!=='attack')card.append(make('div','builtin-note',builtinNote(skill.builtin)));
        const tags=make('div','tags');for(const tag of skill.tags)tags.append(SkillTags.chip(doc,tag));card.append(tags);list.append(card);
      }
      content.append(group);
    }
    for(const card of content.querySelectorAll('.skill')){
      const skill=skillById.get(card.dataset.skillId);
      for(const choice of skill?.itemTargetChoices||[])card.querySelector('.tags').append(make('span','tag',choice.label));
    }
    if(!skills.length)content.append(make('div','empty','没有读取到这类主动技能。'));
    if(isCustomOrder()){
      for(const step of catSteps){
        const selected=selectedSkill(step.id);
        if(selected)renderTargets(step.id,selected,content);
      }
    }else{
      const selected=selectedSkill(slot);
      if(selected)renderTargets(slot,selected,content);
    }
    body.append(section);
  }

  const ascensionKinds=[['authority','权能',5],['law','法则',6]];
  const ascensionDescriptions={authority:'主动，消耗25%最大MP与SP，并消耗1[攻击]+1[动作]',law:'主动，消耗50%最大MP与SP，每场战斗限用1次，并消耗1[攻击]+1[动作]'};
  function ascensionItems(kind){return profile().ascension?.[kind]||[];}
  function ascensionSummary(){
    if(isCustomOrder()){
      return customSequence.filter(s=>s.type==='ascension').map(s=>(s.ascensionKind==='authority'?'权能':'法则')+'：'+s.name.trim()).join('；');
    }
    return ascensionKinds.flatMap(([kind,label])=>Object.values(ascensionSelection[kind]).map(state=>label+'：'+state.name.trim())).join('；');
  }
  function selectAscension(kind,item){
    if(isCustomOrder()){
      if(kind==='law'){
        const existing=customSequence.find(s=>s.type==='ascension'&&s.ascensionKind==='law'&&s.abilityId===item.id);
        if(existing){
          jumpToActorStep(actorKey,{kind:'ascension',ascensionKind:kind,abilityId:item.id,stepId:existing.id},'法则 · '+item.name);
          setFeedback('同一法则每场战斗限用 1 次，已定位到该步骤；如需移除请点击“移除此步”。');
          return;
        }
      }
      const stepId='step:'+(++nextStepSeq);
      const placed=insertOrPushSequenceStep({id:stepId,type:'ascension',ascensionKind:kind,abilityId:item.id,name:item.name,usage:''});
      categoryCollapsed[kind]=false;
      focusTarget={slot:stepId,index:0};
      choiceFocus=null;
      const kindName=kind==='authority'?'权能':'法则';
      setFeedback(placed.inserted
        ?'已在「'+placed.anchorName+'」'+(placed.mode==='before'?'前面':'后面')+'插入第 '+placed.stepNumber+' 步（'+kindName+'）：'+item.name+'。'
        :'已加入第 '+placed.stepNumber+' 步（'+kindName+'）：'+item.name+'。');
      savePlan();
      render();
      return;
    }
    if(ascensionSelection[kind][item.id]){delete ascensionSelection[kind][item.id];render();return;}
    selection={action:null,attack:null};ascensionSelection={authority:{},law:{}};
    ascensionSelection[kind][item.id]={name:item.name,usage:''};setTargetFocus({slot:null,index:0});
    setFeedback(item.name+'消耗1动作与1攻击，已替换当前角色的常规动作与攻击安排（如需追加额外行动可切换“自定义序列”）。');render();
  }
  function composeAscension(){
    const lines=[],errors=[];
    const count=ascensionKinds.reduce((sum,[kind])=>sum+Object.keys(ascensionSelection[kind]).length,0);
    if(count&&(count>1||selection.action||selection.attack))errors.push('常规顺序下权能或法则消耗1动作与1攻击，同一角色只能选择一项；若有额外行动资源，请将执行顺序切换为“自定义序列”。');
    for(const [kind,label,tier] of ascensionKinds)for(const [id,state] of Object.entries(ascensionSelection[kind])){
      if(!(profile().ascension?.tier>=tier))errors.push('当前角色尚未达到使用'+label+'的层级，请移除这项安排。');
      if(!ascensionItems(kind).some(item=>item.id===id))errors.push((state.name||label)+'已不在当前角色的'+label+'列表中，请取消这项安排。');
      if(!state.usage.trim())errors.push('请填写'+(state.name||label)+'的具体使用方式。');
      lines.push('使用'+label+': '+state.name.trim()+'；使用方式: '+state.usage.trim());
    }
    return {lines,errors};
  }
  function updateAscensionIndicators(){
    for(const [kind,label,tier] of ascensionKinds){
      const section=body.querySelector('.ascension-'+kind);if(!section)continue;
      if(isCustomOrder()){
        const kindSteps=customSequence.filter(s=>s.type==='ascension'&&s.ascensionKind===kind);
        for(const card of section.querySelectorAll('.ascension-card')){
          const matches=kindSteps.filter(s=>s.abilityId===card.dataset.abilityId);
          const hasAny=matches.length>0;
          const available=profile().ascension?.tier>=tier&&ascensionItems(kind).some(item=>item.id===card.dataset.abilityId);
          const allReady=hasAny&&matches.every(s=>!!s.usage.trim());
          card.classList.toggle('is-ready',hasAny&&available&&allReady);
          card.classList.toggle('is-configuring',hasAny&&available&&!allReady);
          card.classList.toggle('is-unavailable',hasAny&&!available);
          const nums=matches.map(s=>sequenceNumberOf(s.id));
          card.querySelector('.ascension-status').textContent=!hasAny?'':!available?'已失效':matches.length===1?'第'+nums[0]+'步·'+(allReady?'已选好':'填写中'):'第'+nums.join('、')+'步';
          const btn=card.querySelector('.ascension-select');
          if(btn)btn.setAttribute('aria-pressed',String(hasAny));
        }
        const names=kindSteps.map(s=>'#'+sequenceNumberOf(s.id)+' '+s.name.trim());
        section.querySelector('.ascension-summary').textContent=names.length?'已排入：'+names.join('、'):'';
        continue;
      }
      for(const card of section.querySelectorAll('.ascension-card')){
        const state=ascensionSelection[kind][card.dataset.abilityId],available=profile().ascension?.tier>=tier&&ascensionItems(kind).some(item=>item.id===card.dataset.abilityId),ready=!!state?.usage.trim();
        card.classList.toggle('is-ready',!!state&&available&&ready);card.classList.toggle('is-configuring',!!state&&available&&!ready);card.classList.toggle('is-unavailable',!!state&&!available);
        card.querySelector('.ascension-status').textContent=state?(!available?'已失效 · 点击取消':ready?'已选好':'填写中'):'';
      }
      const names=Object.values(ascensionSelection[kind]).map(state=>state.name.trim());
      section.querySelector('.ascension-summary').textContent=names.length?'已选择：'+names.join('、'):'';
    }
  }
  function renderOtherSection(){
    const isCustom=isCustomOrder();
    const customSteps=isCustom?customSequence.filter(s=>s.type==='custom'):[];
    const activeIns=activePendingInsert();
    const other=make('section','section other-section'),head=make('h2','section-title other-heading');
    const headMain=make('span','other-head-main');
    headMain.append(make('span','','其它'));
    if(isCustom){
      const hasTail=!!String(custom||'').trim();
      const summaryTxt=customSteps.length>0?('已排 '+customSteps.length+' 步'+(hasTail?' · 另有末尾补充':'')):(hasTail?'末尾补充说明':'');
      headMain.append(make('span','other-head-summary',summaryTxt));
    }
    const insShort=activeIns?(activeIns.stepName.length>10?activeIns.stepName.slice(0,10)+'…':activeIns.stepName):'';
    const addBtnLabel=activeIns
      ?'+ 插入到「'+insShort+'」'+(activeIns.mode==='before'?'前':'后')
      :(isCustom?'+ 加入序列':'+ 排入自定义序列');
    const addBtn=button(addBtnLabel,'text-button other-add-step-btn'+(activeIns?' is-inserting':''),()=>addCustomSequenceStep({fromBottomDraft:true}));
    addBtn.title=activeIns
      ?'将下方填写的内容（或空白自定义步骤）直接插入到指定位置'
      :(isCustom?'将下方填写的内容作为独立步骤加入自定义序列（下方留空则新增空白自定义步骤）':'切换为自定义序列，并将下方内容作为可调序的独立步骤加入');
    head.append(headMain,addBtn);
    other.append(head);

    if(isCustom&&customSteps.length){
      const stepsWrap=make('div','custom-steps-wrap');
      for(const step of customSteps){
        const stepNum=sequenceNumberOf(step.id),idx=stepNum-1;
        const desc=sequenceStepDescriptor(step,idx);
        const box=make('div','chosen-detail custom-step-box'+(focusTarget?.slot===step.id?' is-focused-step':''));
        box.dataset.stepId=step.id;
        const stepHead=make('div','chosen-heading');
        const titleGroup=make('div','chosen-title-group');
        titleGroup.append(make('span','step-order-pill','第 '+stepNum+' 步'),make('strong','','自定义行动'));
        const controls=make('div','chosen-actions');
        const isBefore=activeIns?.stepId===step.id&&activeIns.mode==='before';
        const isAfter=activeIns?.stepId===step.id&&activeIns.mode==='after';
        const insBefore=button('+ 前插','text-button step-insert-before'+(isBefore?' is-active':''),()=>beginInsertRelative(actorKey,step.id,'before',desc.name));
        insBefore.title='在此自定义行动前面插入新行动';
        const insAfter=button('+ 后插','text-button step-insert-after'+(isAfter?' is-active':''),()=>beginInsertRelative(actorKey,step.id,'after',desc.name));
        insAfter.title='在此自定义行动后面插入新行动';
        const up=button('↑ 前移','text-button',()=>moveSequenceStep(step.id,-1));up.disabled=idx<=0;
        const down=button('↓ 后移','text-button',()=>moveSequenceStep(step.id,1));down.disabled=idx<0||idx>=customSequence.length-1;
        controls.append(insBefore,insAfter,up,down,button('移除此步','text-button',()=>removeSequenceStep(step.id)));
        stepHead.append(titleGroup,controls);
        const input=make('textarea','custom-step-input');
        input.value=step.text||'';
        input.placeholder='填写这一步的具体自定义行动，例如：踹开东侧木门、拉下闸门开关、提醒同伴让开射界。';
        input.setAttribute('aria-label','第'+stepNum+'步自定义行动内容');
        input.addEventListener('focus',()=>{
          if(focusTarget?.slot!==step.id){
            focusTarget={slot:step.id,index:0};
            choiceFocus=null;
            syncCustomSequenceBarLive();
          }
        });
        input.addEventListener('input',()=>{
          step.text=input.value;
          updatePreview();
        });
        box.append(stepHead,input);
        stepsWrap.append(box);
      }
      other.append(stepsWrap);
    }

    const inner=make('div','other');
    if(isCustom){
      inner.append(make('p','other-dual-hint small muted','下方可直接填写不占步骤的末尾补充说明；点右上角「'+(activeIns?'+ 插入…':'+ 加入序列')+'」可转为可调序的独立步骤。'));
    }
    const text=make('textarea','custom-action');
    text.value=custom;
    text.placeholder=isCustom?'选填：末尾补充说明（或先在此填写再点右上角「+ 加入序列」）。':'补充自定义行动，例如：提醒同伴撤离落点（点右上角可排入自定义序列调序）。';
    text.setAttribute('aria-label','其它自定义行动');
    text.addEventListener('input',()=>{custom=text.value;updatePreview();});
    inner.append(text);
    other.append(inner);
    body.append(other);
  }

  function renderAscension(){
    for(const [kind,label,tier] of ascensionKinds){
      const states=ascensionSelection[kind],unlocked=profile().ascension?.tier>=tier;
      const customKindSteps=isCustomOrder()?customSequence.filter(s=>s.type==='ascension'&&s.ascensionKind===kind):[];
      if(!unlocked&&!Object.keys(states).length&&!customKindSteps.length)continue;
      const section=make('details','section ascension-section ascension-'+kind);section.open=!categoryCollapsed[kind];
      section.addEventListener('toggle',()=>{if(!section.isConnected)return;categoryCollapsed[kind]=!section.open;savePlan();});
      const heading=make('summary','section-title ascension-heading');heading.append(make('span','',label),make('span','ascension-symbol',kind==='authority'?'𓌂':'𓆄'),make('small','ascension-summary'));section.append(heading);
      const inner=make('div','ascension-content');
      inner.append(make('p','small muted',ascensionDescriptions[kind]+(isCustomOrder()?'。当前为自定义序列：点击卡片可将其作为一步排入序列，并与额外动作或攻击组合。':'。常规顺序下每次只选一项；若有额外行动资源可切换“自定义序列”。')));
      if(!unlocked)inner.append(make('p','warning','当前生命层级不足，原安排仍保留，可取消选择。'));
      const items=[...ascensionItems(kind)];
      if(!items.length)inner.append(make('p','empty ascension-empty','没有'+label+'。'));
      if(isCustomOrder()){
        for(const step of customKindSteps)if(!items.some(item=>item.id===step.abilityId))items.push({id:step.abilityId,name:step.name,description:'此项已不在当前列表中，请移除该步骤。'});
      }else{
        for(const [id,state] of Object.entries(states))if(!items.some(item=>item.id===id))items.push({id,name:state.name,description:'此项已不在当前列表中，请取消原安排。'});
      }
      for(const item of items){
        const matches=isCustomOrder()?customKindSteps.filter(s=>s.abilityId===item.id):[];
        const state=!isCustomOrder()?states[item.id]:null;
        const activeAny=isCustomOrder()?matches.length>0:!!state;
        const card=make('div','ascension-card');card.dataset.abilityId=item.id;
        const toggle=button('','ascension-select',()=>selectAscension(kind,item));
        toggle.disabled=!unlocked&&!activeAny;toggle.setAttribute('aria-pressed',String(activeAny));
        const icon=make('span','ascension-icon',kind==='authority'?'𓌂':'𓆄');icon.setAttribute('aria-hidden','true');const abilityName=make('span','ascension-name',item.name);abilityName.dataset.quality=kind==='authority'?'传说':'神话';toggle.append(icon,abilityName,make('span','ascension-status'));card.append(toggle);
        card.append(make('div','cost ascension-cost',ascensionDescriptions[kind]));
        if(item.description){const details=make('details','ascension-description');details.append(make('summary','','查看说明'),make('div','',item.description));card.append(details);}
        if(isCustomOrder()){
          const activeIns=activePendingInsert();
          for(const step of matches){
            const stepNum=sequenceNumberOf(step.id),idx=stepNum-1;
            const box=make('div','ascension-step-box');box.dataset.stepId=step.id;
            const stepHead=make('div','chosen-heading ascension-step-head');
            stepHead.append(make('span','step-order-pill','第 '+stepNum+' 步'));
            const actions=make('div','chosen-actions');
            const insBefore=button('+ 前插','text-button step-insert-before'+(activeIns?.stepId===step.id&&activeIns.mode==='before'?' is-active':''),()=>beginInsertRelative(actorKey,step.id,'before',item.name));
            const insAfter=button('+ 后插','text-button step-insert-after'+(activeIns?.stepId===step.id&&activeIns.mode==='after'?' is-active':''),()=>beginInsertRelative(actorKey,step.id,'after',item.name));
            const up=button('↑ 前移','text-button',()=>moveSequenceStep(step.id,-1));up.disabled=idx<=0;
            const down=button('↓ 后移','text-button',()=>moveSequenceStep(step.id,1));down.disabled=idx<0||idx>=customSequence.length-1;
            actions.append(insBefore,insAfter,up,down,button('移除此步','text-button',()=>removeSequenceStep(step.id)));
            stepHead.append(actions);box.append(stepHead);
            const usage=make('textarea','ascension-usage');usage.value=step.usage;usage.placeholder='填写'+label+'的具体使用方式，例如作用目标、预期效果。';usage.setAttribute('aria-label','第'+stepNum+'步'+item.name+'使用方式');
            usage.addEventListener('input',()=>{step.usage=usage.value;updatePreview();});box.append(usage);
            card.append(box);
          }
        }else if(state){
          const usage=make('textarea','ascension-usage');usage.value=state.usage;usage.placeholder='填写'+label+'的具体使用方式，例如作用目标、预期效果。';usage.setAttribute('aria-label',item.name+'使用方式');usage.addEventListener('input',()=>{state.usage=usage.value;updatePreview();});card.append(usage);
        }
        inner.append(card);
      }
      section.append(inner);body.append(section);
    }
  }

  function composeSkillSlot(slot){
    const errors=[];
    const isFree=slotCategory(slot)==='free';
    const issue=selectionIssue(slot);if(issue)errors.push(issue);
    const skill=selectedSkill(slot);
    if(!skill)return {line:'',errors};
    const usageText=String(selection[slot]?.usage||'').trim();
    const ascTag=ascensionOriginTag(skill),ascHead=ascTag?ascTag+'；':'';
    if(isFree&&!freeNeedsAxisTarget(skill)){
      return {line:'使用特殊行动: '+skill.name+'（'+ascHead+'消耗: '+fmtFreeCostText(skill.cost)+(usageText?'；'+usageText:'')+'）',errors};
    }
    const headLabel=isFree?'使用特殊行动: ':'使用'+slotLabel(slot)+': ';
    const costHead=isFree?ascHead+'消耗: '+fmtFreeCostText(skill.cost)+'；':(skill.ascensionActive?ascHead+(skill.cost?'消耗: '+skill.cost+'；':''):'');
    const targetIssue=itemTargetIssue(skill,selection[slot]);
    if(targetIssue){
      errors.push(targetIssue);
      return {line:headLabel+skill.name+'（'+costHead+(skill.itemTargetError||skill.targetEffectError?'目标标签待核对':'待选择适用目标项')+'）',errors};
    }
    const pairingIssue=effectBindingIssue(slot);if(pairingIssue)errors.push(skill.name+'：'+pairingIssue);
    if(!roster().some(person=>person.key===actorKey&&person.unitId===actorId)||!actor())errors.push('尚未匹配到行动者的参战站位，请先校正站位。');
    else if(!inBounds(actor().position))errors.push('行动者不在当前坐标范围内，请先校正站位。');
    for(const base of movementBases(slot))if(base.unbound&&!moveSettings(slot,base).skip){
      const bound=movementBindingTarget(skill,moveSettings(slot,base).bindingTarget);
      errors.push(skill.name+'的'+(base.effectLabel||'位移效果')+segmentLabel(base)+(base.orderInvalid?'执行位置颠倒了位移段顺序，请调整。':base.sequencePending?'需要先确认前段的移动对象与执行位置。':!bound.valid?'尚未选择对应的目标项。':'移动对象已选定，尚未确认有效的执行位置。'));
    }
    const targets=skill.targets.map((_,index)=>{
      const spec=specFor(slot,index),state=stateTarget(slot,index),prefix='目标'+(index+1)+(!skill.builtin&&spec.effectLabel?'【'+spec.effectLabel+'】':'')+': ';
      if(targetBlocked(slot,index))errors.push(skill.name+'的目标'+(index+1)+'需要先完成前面的目标和位移步骤。');
      if(spec.kind==='manual'){if(!state.text.trim())errors.push(skill.name+'的目标'+(index+1)+'尚未填写。');return prefix+state.text.trim();}
      if(spec.kind==='self')return prefix+'自身'+(actor()?'（'+(actor().fullName||actor().name)+'）':'');
      const point=choicePoint(slot,index),unit=state.mode==='unit'?battle.units.find(u=>u.id===state.unitId):null;
      if(point==null)errors.push(skill.name+'的目标'+(index+1)+'尚未选择。');
      else if(!canPoint(slot,index,point)||(unit&&!eligibleUnit(unit,spec)))errors.push(skill.name+'的目标'+(index+1)+'超出有效距离或场景范围，请重新选择。');
      let target=unit?(unit.fullName||unit.name)+'（'+fmtPos(point)+'）':fmtPos(point,spec.kind==='area'?'中心位置':'位置');
      if(spec.kind==='area'){
        const area=areaFor(slot,index);if(point!=null&&(area?.incomplete||area?.needsFacing))errors.push(skill.name+'的目标'+(index+1)+'：'+(area.notes||[]).join('、'));
        if(area?.direction2D)target+='，方向'+fmtFacingWord(area.direction2D);
        else if(area?.direction)target+='，方向'+(area.direction>0?'正向':'负向');
        if(spec.shape&&spec.radius!=null)target+='，'+spec.shape+'形范围 '+spec.radius;
      }
      const tTraj=trajInfoForTarget(slot,index);
      if(tTraj&&tTraj.mode==='free'&&tTraj.waypoints.length){
        if(tTraj.over)errors.push(skill.name+'的目标'+(index+1)+'自由轨迹总长 L='+tTraj.trace.totalLength+' 超出上限 Y='+tTraj.cap+'，请缩短绕行路径。');
        target+='，自由轨迹：'+tTraj.points.map(fmtCoord).join('→')+(tTraj.cap!=null?'（L='+tTraj.trace.totalLength+'/Y'+tTraj.cap+'）':'（L='+tTraj.trace.totalLength+'）');
      }else if(tTraj&&tTraj.over){
        errors.push(skill.name+'的目标'+(index+1)+'轨迹长度 L='+tTraj.trace.totalLength+' 超出上限 Y='+tTraj.cap+'，请重新选择目标。');
      }
      return prefix+target;
    });
    const weapon=skill.builtin==='attack'?'武器: '+skill.weaponName+'；':'';
    const movements=movementEntries(slot).map(entry=>{
      if(!landingAllowed(entry,entry.state.point))errors.push(skill.name+'的目标'+(entry.targetIndex+1)+'（'+entry.label+'）位移距离或落点尚未确认，请选择符合效果的落点。');
      const phase=movementPhaseLabel(entry.base.bindingPhase,skill.targets.length),timing=phase?phase+'，':'';
      const eTraj=trajInfoForEntry(slot,entry);
      let trajSuffix='';
      if(eTraj&&eTraj.mode==='free'&&eTraj.waypoints.length){
        if(eTraj.over)errors.push(skill.name+'的目标'+(entry.targetIndex+1)+'（'+entry.label+'）位移自由轨迹总长 L='+eTraj.trace.totalLength+' 超出上限 Y='+eTraj.cap+'，请缩短绕行路径。');
        trajSuffix='，自由轨迹：'+eTraj.points.map(fmtCoord).join('→')+(eTraj.cap!=null?'（L='+eTraj.trace.totalLength+'/Y'+eTraj.cap+'）':'（L='+eTraj.trace.totalLength+'）');
      }else if(eTraj&&eTraj.over){
        errors.push(skill.name+'的目标'+(entry.targetIndex+1)+'（'+entry.label+'）位移轨迹长度 L='+eTraj.trace.totalLength+' 超出上限 Y='+eTraj.cap+'，请重新选择落点。');
      }
      return '目标'+(entry.targetIndex+1)+'位移'+(entry.base.effectLabel?'【'+entry.base.effectLabel+'】':'')+segmentLabel(entry.base)+'：'+timing+'预期'+(entry.unitId===actorId?'自身':entry.label)+'移至'+fmtPos(entry.state.point)+'（'+fmtPos(entry.origin,'起点')+'，'+(entry.spec.mode==='maximum'?'最多':'固定')+'位移 '+(entry.spec.distance??'待补充')+trajSuffix+'）';
    });
    const movement=movements.length?'；'+movements.join('；'):'';
    const pairing=effectBindingInfo(skill,selection[slot]),pairingText=pairing&&!pairing.itemId&&pairing.mapping.complete?'；效果配对: '+pairing.labels.map((label,index)=>label+'→目标'+(pairing.mapping.indexes[index]+1)).join('；'):'';
    const usageSuffix=usageText?'；意图与用法: '+usageText:'';
    return {line:headLabel+skill.name+'（'+costHead+weapon+targets.join('；')+pairingText+movement+usageSuffix+'）',errors};
  }

  function compose(validate=false,onlySlot=null){
    if(onlySlot){
      const single=composeSkillSlot(onlySlot);
      return {text:single.line,errors:[...new Set(single.errors)]};
    }
    const errors=[],lines=[];
    if(actorKey!=='player'&&hasPlan(currentPlan())&&!roster().some(person=>person.key===actorKey&&person.unitId===actorId))errors.push('该角色已不在可指挥的参战角色中，请移除这项安排。');
    if(actorKey!=='player'&&hasPlan(currentPlan()))lines.push('指挥 '+actorName+':');
    if(isCustomOrder()){
      if(customSequence.length>1){
        const summaryOrder=customSequence.map((s,idx)=>{
          const desc=sequenceStepDescriptor(s,idx);
          return (idx+1)+'.'+desc.kindLabel+'「'+desc.name+'」';
        }).join(' → ');
        lines.push('行动顺序: 自定义序列（'+summaryOrder+'）');
      }
      const seenLaws=new Set();
      customSequence.forEach((step,idx)=>{
        const stepPrefix=customSequence.length>1?(idx+1)+'. ':'';
        if(step.type==='skill'){
          const res=composeSkillSlot(step.id);
          errors.push(...res.errors);
          if(res.line)lines.push(stepPrefix+res.line);
        }else if(step.type==='ascension'){
          const meta=ascensionKinds.find(([k])=>k===step.ascensionKind)||['authority','权能',5];
          const label=meta[1],tier=meta[2];
          if(!(profile().ascension?.tier>=tier))errors.push('当前角色尚未达到使用'+label+'的层级，请移除这项安排。');
          if(!ascensionItems(step.ascensionKind).some(item=>item.id===step.abilityId))errors.push((step.name||label)+'已不在当前角色的'+label+'列表中，请取消这项安排。');
          if(step.ascensionKind==='law'){
            if(seenLaws.has(step.abilityId))errors.push('法则「'+step.name+'」每场战斗限用 1 次，请勿重复排入。');
            seenLaws.add(step.abilityId);
          }
          if(!step.usage.trim())errors.push('请填写第 '+(idx+1)+' 步'+(step.name||label)+'的具体使用方式。');
          lines.push(stepPrefix+'使用'+label+': '+step.name.trim()+'；使用方式: '+step.usage.trim());
        }else if(step.type==='custom'){
          const singleLine=formatCustomStepSingleLine(step.text);
          if(!singleLine){
            errors.push('请填写第 '+(idx+1)+' 步自定义行动的内容（或移除该空步骤）。');
          }else{
            lines.push(stepPrefix+'自定义行动: '+singleLine);
          }
        }
      });
    }else{
      if(selection.action&&selection.attack)lines.push('行动顺序: '+(planOrder==='attack-first'?'先攻击，后动作':'先动作，后攻击'));
      for(const slot of categoryOrder()){
        const res=composeSkillSlot(slot);
        errors.push(...res.errors);
        if(res.line)lines.push(res.line);
      }
      const free=composeFree();lines.push(...free.lines);errors.push(...free.errors);
      const ascension=composeAscension();lines.push(...ascension.lines);errors.push(...ascension.errors);
    }
    if(custom.trim())lines.push(!lines.length&&custom.trim().startsWith('/')?'其它行动: '+custom.trim():custom.trim());
    if(!lines.length)errors.push('请选择行动，或填写“其它”。');
    return {text:lines.join('\n'),errors:[...new Set(errors)]};
  }

  function planFingerprint(plan){
    return JSON.stringify({
      selection:Object.fromEntries(Object.entries(plan.selection||{}).map(([slot,state])=>{
        if(!state)return [slot,null];
        const {snapshot,editing,movementSettingsOpen,usageOpen,...content}=state;
        return [slot,content];
      })),
      customSequence:(plan.customSequence||[]).map(s=>s.type==='ascension'?{id:s.id,type:s.type,ascensionKind:s.ascensionKind,abilityId:s.abilityId,name:s.name,usage:s.usage}:s.type==='custom'?{id:s.id,type:s.type,text:s.text||''}:{id:s.id,type:s.type,category:s.category}),
      itemPairings:plan.itemPairings,
      ascensionSelection:plan.ascensionSelection,
      freeSelection:plan.freeSelection,
      custom:plan.custom,
      planOrder:plan.planOrder,
      facingOverride:plan.facingOverride,
    });
  }

  function buildActorStepsForDock(isActiveActor){
    const steps=[];
    if(isCustomOrder()){
      customSequence.forEach((step,idx)=>{
        const desc=sequenceStepDescriptor(step,idx);
        steps.push({
          id:step.id,
          badge:desc.badge,
          iconKind:desc.iconKind,
          name:desc.name,
          quality:desc.quality,
          brief:desc.brief,
          status:desc.status,
          isCurrentStep:isActiveActor&&desc.active,
          jump:desc.jump,
        });
      });
    }else{
      const activeSlots=categoryOrder().filter(slot=>selection[slot]);
      activeSlots.forEach((slot,idx)=>{
        const skill=selectedSkill(slot),issue=selectionIssue(slot);
        const st=issue||!skill?'unavailable':selectionStatus(slot);
        const prefix=activeSlots.length>1?(idx+1)+'·':'';
        steps.push({
          id:slot,
          badge:prefix+slotLabel(slot),
          iconKind:slotCategory(slot),
          name:skill?(skill.displayName||skill.name):(selection[slot]?.snapshot?.displayName||selection[slot]?.snapshot?.name||'技能'),
          quality:skill?qualityName(skill):'',
          brief:issue?'需更新':stepBriefForSkill(slot,skill),
          status:st,
          isCurrentStep:isActiveActor&&focusTarget?.slot===slot,
          jump:{kind:'skill',slot},
        });
      });
      for(const [kind,label,tier] of ascensionKinds){
        for(const [abilityId,state] of Object.entries(ascensionSelection[kind]||{})){
          const valid=profile().ascension?.tier>=tier&&ascensionItems(kind).some(item=>item.id===abilityId);
          steps.push({
            id:'asc:'+kind+':'+abilityId,
            badge:label,
            iconKind:kind,
            name:state.name.trim(),
            quality:kind==='authority'?'传说':'神话',
            brief:!valid?'已失效':state.usage.trim()?'':'待填用法',
            status:!valid?'unavailable':state.usage.trim()?'ready':'configuring',
            isCurrentStep:false,
            jump:{kind:'ascension',ascensionKind:kind,abilityId},
          });
        }
      }
      const fSkills=freeSkills(),fMap=new Map(fSkills.map(s=>[s.id,s]));
      for(const [freeId,state] of Object.entries(freeSelection||{})){
        const live=fMap.get(freeId),slotKey='free:'+freeId;
        const needsAxis=live&&freeNeedsAxisTarget(live)&&selection[slotKey];
        const st=!live?'unavailable':needsAxis?selectionStatus(slotKey):'ready';
        const brief=!live?'已失效':needsAxis?stepBriefForSkill(slotKey,selectedSkill(slotKey)):(state.usage.trim()?state.usage.trim().slice(0,12)+(state.usage.trim().length>12?'…':''):'');
        steps.push({
          id:slotKey,
          badge:'特殊',
          iconKind:'free',
          name:state.name,
          quality:live?qualityName(live):'',
          brief,
          status:st,
          isCurrentStep:isActiveActor&&focusTarget?.slot===slotKey,
          jump:needsAxis?{kind:'skill',slot:slotKey}:{kind:'free',skillId:freeId},
        });
      }
    }
    if(custom.trim()){
      const text=custom.trim();
      steps.push({
        id:'custom',
        badge:'其它',
        iconKind:'other',
        name:text.length>16?text.slice(0,16)+'…':text,
        quality:'',
        brief:'',
        status:'ready',
        isCurrentStep:false,
        jump:{kind:'custom'},
      });
    }
    return steps;
  }

  function composeAll(){
    savePlan();const choices=roster(),entries=[];
    const currentKey=actorKey;
    for(const [key,plan] of [...actorPlans].filter(([,draft])=>hasPlan(draft)).sort(([a],[b])=>a==='player'?-1:b==='player'?1:0)){
      const person=choices.find(item=>item.key===key);
      entries.push(withPlan(key,plan,person,()=>{
        const issues=executionSlots().map(selectionIssue).filter(Boolean);
        const ascInvalid=isCustomOrder()&&customSequence.some(s=>s.type==='ascension'&&!(profile().ascension?.tier>=(s.ascensionKind==='law'?6:5)&&ascensionItems(s.ascensionKind).some(item=>item.id===s.abilityId)));
        const result=compose();
        const mainSummary=isCustomOrder()
          ?customSequence.map((s,idx)=>{const d=sequenceStepDescriptor(s,idx);return (idx+1)+'.'+d.kindLabel+'：'+d.name;}).join(' → ')
          :categoryOrder().map(slot=>{const skill=selectedSkill(slot);return skill?slotLabel(slot)+'：'+(skill.displayName||skill.name):'';}).filter(Boolean).join(' → ');
        const summary=[mainSummary,freeSummary(),!isCustomOrder()?ascensionSummary():'',custom.trim()?'其它：'+custom.trim():''].filter(Boolean).join('；');
        const unavailable=!person||issues.length>0||ascInvalid;
        const editingAny=Object.values(selection).some(state=>state?.editing);
        const status=unavailable?'unavailable':result.errors.length||editingAny?'configuring':'ready';
        const steps=buildActorStepsForDock(key===currentKey);
        return {key,name:actorName,text:result.text,errors:result.errors,summary,steps,isCustom:isCustomOrder(),status,editable:!!person,fingerprint:planFingerprint(plan)};
      }));
    }
    const text=entries.map(entry=>(entries.length>1&&entry.key==='player'?'自己的行动（'+entry.name+'）:\n':'')+entry.text).join('\n\n');
    return {entries,text,errors:entries.length?entries.flatMap(entry=>entry.errors.map(error=>entry.name+'：'+error)):['请选择行动，或填写“其它”。']};
  }

  function removeActorPlan(key){
    if(pendingInsert?.actorKey===key)pendingInsert=null;
    actorPlans.delete(key);
    if(key===actorKey)loadPlan(newPlan());
    feedback.textContent='已移除该角色的安排，其他安排保留。';
    render();
  }

  function renderPlans(batch){
    syncPlansBarButton(batch.entries.length);
    // 无障碍与测试用隐藏镜像（即使侧边栏处于折叠态也可读取汇总）
    srPlansMirror.replaceChildren();
    if(plansDockStage!==2){
      for(const entry of batch.entries){
        const mirrorRow=make('div','sr-plan-mirror');
        mirrorRow.append(make('span','plan-summary',entry.summary),make('span','plan-status '+entry.status,({ready:'已选好',configuring:'待完成',unavailable:'需更新'})[entry.status]));
        srPlansMirror.append(mirrorRow);
      }
      if(!batch.entries.length)srPlansMirror.append(make('p','plans-empty','先为自己或其他角色选择行动；切换角色时会自动保留。'));
    }

    const section=plansDock;if(!section)return;
    section.replaceChildren();
    if(plansDockStage===0){section.hidden=true;return;}

    const heading=make('div','section-title plans-dock-head');
    const toggleBtn=button('','plans-dock-toggle',togglePlansFlyoutExpand);
    toggleBtn.setAttribute('aria-expanded',String(plansDockStage===2));
    toggleBtn.title=plansDockStage===2?'收起右侧行动安排列表':'向右展开本次行动安排';
    toggleBtn.setAttribute('aria-label',toggleBtn.title);
    const chevron=make('span','plans-flyout-arrow');chevron.setAttribute('aria-hidden','true');
    toggleBtn.append(make('span','plans-dock-title','本次行动安排'),make('small','plans-dock-count',batch.entries.length+' 人'),chevron);
    heading.append(toggleBtn);
    section.append(heading);

    if(plansDockStage===1){
      positionPlansDock();
      return;
    }

    const dockBody=make('div','plans-dock-body');
    if(!batch.entries.length){
      dockBody.append(make('p','plans-empty','先为自己或其他角色选择行动；切换角色时会自动保留，点击步骤跳转，长按可拖动调序或拖至右上角移除。'));
      section.append(dockBody);
      positionPlansDock();
      return;
    }
    const list=make('div','plans-list');
    for(const entry of batch.entries){
      const row=make('div','plan-row'+(entry.key===actorKey?' current':''));
      row.dataset.actorKey=entry.key;
      const top=make('div','plan-top');
      const main=button('','plan-main',()=>switchActor(entry.key));
      main.disabled=!entry.editable;
      main.append(make('span','plan-name',(entry.key==='player'?'自己 · ':'指挥 · ')+actorDisplayName(entry.key,entry.name)),make('span','plan-summary sr-only',entry.summary));
      main.title=entry.errors.join('\n')||entry.summary||'点击切换到该角色';

      const topActions=make('div','plan-top-actions');
      const status=make('span','plan-status '+entry.status,({ready:'已选好',configuring:'待完成',unavailable:'需更新'})[entry.status]);
      const remove=button('移除','text-button plan-remove',()=>removeActorPlan(entry.key));
      remove.setAttribute('aria-label','移除'+entry.name+'的行动安排');
      const dropDelete=make('div','plan-step-drop-delete');
      dropDelete.setAttribute('aria-hidden','true');
      dropDelete.innerHTML='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4.5 7h15M10 11v6M14 11v6M6.5 7l1 12.5h9l1-12.5M9.5 7V4.5h5V7"/></svg><span>移除该行动</span>';
      topActions.append(status,remove,dropDelete);
      top.append(main,topActions);
      row.append(top);

      if(entry.steps.length){
        const stepList=make('div','plan-steps');
        stepList.setAttribute('role','list');
        stepList.setAttribute('aria-label',entry.name+'的行动序列');
        const reorderableIds=entry.steps.map(s=>s.id);
        const entryIns=pendingInsert&&pendingInsert.actorKey===entry.key?pendingInsert:null;
        const makeDockInsertSlot=()=>{
          const slotNode=make('div','plan-insert-slot');
          const customBtn=button('+ 自定义行动','text-button plan-insert-custom',()=>addCustomSequenceStep({actorKey:entry.key}));
          const cancelBtn=button('取消','text-button plan-insert-cancel',()=>cancelPendingInsert());
          slotNode.append(make('span','plan-insert-text','+ 待在此处插入（点选技能或自定义）：'),customBtn,cancelBtn);
          return slotNode;
        };
        for(const step of entry.steps){
          const isBefore=entryIns?.stepId===step.id&&entryIns.mode==='before';
          const isAfter=entryIns?.stepId===step.id&&entryIns.mode==='after';
          if(isBefore)stepList.append(makeDockInsertSlot());

          const item=make('div','plan-step-item is-'+step.status+(step.isCurrentStep?' is-current-step':''));
          item.dataset.stepId=step.id;
          item.setAttribute('role','listitem');
          const jumpBtn=button('','plan-step-btn');
          jumpBtn.disabled=!entry.editable;
          jumpBtn.dataset.stepJump=step.id;
          jumpBtn.title='点击跳转到此行动；长按可上下拖动调序或拖至右上角“移除该行动”';
          const nameSpan=make('span','plan-step-name',step.name);
          if(qualityNames.has(step.quality))nameSpan.dataset.quality=step.quality;
          jumpBtn.append(make('span','plan-step-badge kind-'+step.iconKind,step.badge),nameSpan);
          if(step.brief)jumpBtn.append(make('span','plan-step-brief',step.brief));
          item.append(jumpBtn);

          {
            const rIdx=reorderableIds.indexOf(step.id);
            const tools=make('div','plan-step-tools');
            const insBeforeBtn=button('+↑','plan-step-mini step-ins-before'+(isBefore?' is-active':''),()=>beginInsertRelative(entry.key,step.id,'before',step.name));
            insBeforeBtn.disabled=!entry.editable;
            insBeforeBtn.title=step.id==='custom'?'将此条转为序列步骤并在前面插入新行动':'在此行动前面插入新行动';
            insBeforeBtn.setAttribute('aria-label','在'+step.name+'前面插入行动');
            const insAfterBtn=button('+↓','plan-step-mini step-ins-after'+(isAfter?' is-active':''),()=>beginInsertRelative(entry.key,step.id,'after',step.name));
            insAfterBtn.disabled=!entry.editable;
            insAfterBtn.title=step.id==='custom'?'将此条转为序列步骤并在后面插入新行动':'在此行动后面插入新行动';
            insAfterBtn.setAttribute('aria-label','在'+step.name+'后面插入行动');
            const upBtn=button('↑','plan-step-mini step-dock-up',()=>moveActorStepFromDock(entry,step.id,-1));
            upBtn.disabled=!entry.editable||rIdx<=0;
            upBtn.title=step.id==='custom'?'转为序列步骤并前移一步':'前移一步';
            upBtn.setAttribute('aria-label',step.name+'前移一步');
            const downBtn=button('↓','plan-step-mini step-dock-down',()=>moveActorStepFromDock(entry,step.id,1));
            downBtn.disabled=!entry.editable||rIdx<0||rIdx>=reorderableIds.length-1;
            downBtn.title='后移一步';
            downBtn.setAttribute('aria-label',step.name+'后移一步');
            tools.append(insBeforeBtn,insAfterBtn,upBtn,downBtn);
            item.append(tools);
          }

          bindPlanStepDrag(item,jumpBtn,row,stepList,entry,step);
          stepList.append(item);
          if(isAfter)stepList.append(makeDockInsertSlot());
        }
        row.append(stepList);
      }
      list.append(row);
    }
    dockBody.append(list);
    section.append(dockBody);
    positionPlansDock();
  }

  function updatePreview(){
    const batch=composeAll(),preview=body.querySelector('.preview');
    if(preview){preview.dataset.rawText=batch.text||'尚未选择行动';MCNameBadge.setText(preview,preview.dataset.rawText);}
    fill.disabled=confirm.disabled=loading||sending;
    confirm.textContent=batch.entries.length>1?'发送（'+batch.entries.length+' 人）':'发送';
    renderPlans(batch);
    renderVitalsDock();
    updateSelectionIndicators();
    updateChoiceIndicators();
    updateAscensionIndicators();
    syncCustomSequenceBarLive();
    MCNameBadge.decorate(body);
    MCNameBadge.decorate(plansDock);
  }

  function render(findAnchor){
    if(disposed)return;
    hideVitalsPopover();
    syncActor();
    if(pendingInsert&&(pendingInsert.actorKey!==actorKey||!isCustomOrder()||!customSequence.some(s=>s.id===pendingInsert.stepId)))pendingInsert=null;
    const top=body.scrollTop,oldSplitLeftTop=body.querySelector(':scope > .split-left')?.scrollTop||0,axisEl=body.querySelector('.axis-scroll'),oldAxis=axisEl?.scrollLeft||0,oldAxisTop=axisEl?.scrollTop||0,oldDockTop=plansDock.querySelector('.plans-list')?.scrollTop||0,oldDockLeft=plansDock.querySelector('.plans-list')?.scrollLeft||0;
    const anchor=findAnchor?.(),anchorOffset=anchor?anchor.getBoundingClientRect().top-body.getBoundingClientRect().top:null;
    const listScroll=['action','attack','free'].map(slot=>{const list=body.querySelector('.'+slot+'-section .skill-list');return {slot,top:list?.scrollTop||0,left:list?.scrollLeft||0};});
    pickerOutsideWheelCleanup2D?.();pickerOutsideWheelCleanup2D=null;
    pickerAxisResizeObserver2D?.disconnect();pickerAxisResizeObserver2D=null;
    body.replaceChildren();
    sourceInfo();renderAxis();renderUnitVitalsSection();renderSettings();const skills=allSkills();
    for(const slot of categoryOrder())renderCategory(slot,slot==='action'?'战术动作':'攻击行动',skills.filter(skill=>skill.slots.includes(slot)));
    renderFreeActions();
    const unclassified=skills.filter(skill=>!skill.builtin&&/主动|主動/.test(skill.type)&&!skill.slots.length&&!isFreeSkill(skill));
    if(unclassified.length)body.append(make('p','warning','以下主动技能未注明消耗“动作”或“攻击”，可在其它中填写：'+unclassified.map(skill=>skill.name).join('、')));
    renderAscension();
    renderOtherSection();
    const preview=make('details','message-preview');preview.append(make('summary','','查看行动内容'),make('div','preview'));
    body.append(preview,make('p','small muted','“填入”仅写入酒馆输入框，可继续修改；“发送”通过酒馆原发送按钮提交。所有角色的安排会合并，已有草稿保留；指挥响应、实际顺序与结果由正文AI判定。'));
    updatePreview();
    for(const select of body.querySelectorAll('.actor-select,.unit-target'))MCNameBadge.enhanceSelect(select);
    applyPickerSplitLayout(oldSplitLeftTop);
    for(const saved of listScroll){const list=body.querySelector('.'+saved.slot+'-section .skill-list');if(list){list.scrollTop=saved.top;list.scrollLeft=saved.left;}}
    const dockList=plansDock.querySelector('.plans-list');if(dockList){dockList.scrollTop=oldDockTop;dockList.scrollLeft=oldDockLeft;}
    body.scrollTop=top;const axis=body.querySelector('.axis-scroll');if(axis){axis.scrollLeft=oldAxis;axis.scrollTop=oldAxisTop;}
    if(open){clamp();positionPlansDock();positionVitalsDock();}
    const nextAnchor=findAnchor?.();if(nextAnchor&&anchorOffset!==null)body.scrollTop+=nextAnchor.getBoundingClientRect().top-body.getBoundingClientRect().top-anchorOffset;
  }
  async function refresh(explicit=false){if(explicit)UnitAvatars.refresh();
    bindMvuEvents();const token=++loadRevision;loading=true;updatePreview();
    try{
      const get=typeof getChatMessages==='function'?getChatMessages:host.TavernHelper?.getChatMessages;
      const texts=ChatTexts.read(host);
      const results=await Promise.allSettled([ActionData.readState(host,window),texts?Promise.resolve(texts):get?get('0-{{lastMessageId}}',{include_swipes:false}):Promise.resolve([])]);
      if(disposed||token!==loadRevision)return;
      if(results[0].status==='fulfilled')data=results[0].value;else data={skills:[],equipment:[],resources:{},available:false,warning:'读取角色状态失败，请刷新或检查MVU。'};
      const messages=results[1].status==='fulfilled'?results[1].value:[];
      const next=ActionData.parseBattle(texts||messages.map(m=>({id:m.message_id,text:m.message,role:m.role})));
      const signature=JSON.stringify(next);if(signature!==battleSignature){battle=next;battleSignature=signature;manualEdits=false;}
      syncActor();restoreHotUpdateHandoff();
      const batch=composeAll();if(batch.entries.some(entry=>entry.status==='unavailable'))feedback.textContent='部分角色或技能已变化，已有安排仍保留，请在汇总中更新或移除。';
      if(explicit)feedback.textContent='技能与站位已刷新。';
    }catch(error){if(token===loadRevision&&!disposed)setFeedback('读取失败：'+error.message);}
    finally{if(token===loadRevision&&!disposed){loading=false;render();}}
  }
  function schedule(){clearTimeout(refreshTimer);refreshTimer=setTimeout(()=>refresh(),220);}
  function clearSubmitted(submission){if(disposed||submission.epoch!==chatEpoch)return;savePlan();let removedCurrent=false;for(const [key,fingerprint] of submission.fingerprints){const plan=actorPlans.get(key);if(plan&&planFingerprint(plan)===fingerprint){actorPlans.delete(key);if(key===actorKey)removedCurrent=true;}}if(removedCurrent)loadPlan(newPlan());if(pendingSubmission===submission)pendingSubmission=null;}
  async function fillComposer(){
    if(sending||loading)return;const {text,errors}=composeAll();if(errors.length){setFeedback(errors.join('\n'));return;}
    const epoch=chatEpoch;sending=true;fill.disabled=confirm.disabled=true;
    try{const result=await ActionSender.fill(text,host);if(epoch!==chatEpoch||disposed)return;setFeedback(result.message);if(result.submittedToComposer)setOpen(false,false);}
    catch(error){if(epoch===chatEpoch&&!disposed)setFeedback('填入未完成：'+error.message+'。行动安排仍保留。');}
    finally{sending=false;if(!disposed)fill.disabled=confirm.disabled=loading;}
  }
  async function submit(){
    if(sending||loading)return;const {text,errors,entries}=composeAll();if(errors.length){setFeedback(errors.join('\n'));return;}
    const previousSubmission=pendingSubmission,submission={epoch:chatEpoch,fingerprints:new Map(entries.map(entry=>[entry.key,entry.fingerprint])),accepted:false,received:false};pendingSubmission=submission;
    sending=true;fill.disabled=confirm.disabled=true;
    try{const result=await ActionSender.send(text,host);if(submission.epoch!==chatEpoch)return;setFeedback(result.message);if(result.nativeClickRequested){submission.accepted=true;if(submission.received)clearSubmitted(submission);setOpen(false);}else if(pendingSubmission===submission)pendingSubmission=previousSubmission;}
    catch(error){if(pendingSubmission===submission)pendingSubmission=previousSubmission;setFeedback('提交未完成：'+error.message+'。所有行动安排仍保留。');}
    finally{sending=false;if(!disposed)fill.disabled=confirm.disabled=loading;}
  }
  function chatChanged(){chatEpoch++;loadBindings();clonePanelOpen=false;fixPanelOpen=false;axisStart2D=null;pickerCamera2D=null;pickerWheelActive2D=false;pickerMeasureOriginId='';pickerMeasureTargetId='';pickerMeasureArmed='';pickerLastObjectUnit='';pickerLastSyncedActorId='';pickerMeasureOrigin1D='';pickerMeasureTarget1D='';pickerMeasureArmed1D='';pickerLastObjectUnit1D='';pickerLastSyncedActor1D='';UnitAvatars.refresh();formatFixer?.reset();panelSettings?.updater?.refresh({forceRemote:false});loadRevision++;resetPlan();data={skills:[],equipment:[],resources:{}};battle={units:[],bounds:null};battleSignature='';actorKey='player';actorId='';actorName='';facingOverride=null;manualEdits=false;render();schedule();}
  const localEventOn=typeof eventOn==='function'?eventOn:null,localRemove=typeof eventRemoveListener==='function'?eventRemoveListener:null;
  const boundMvuEvents=new Set();
  function bindMvuEvents(){if(disposed||!localEventOn)return;for(const scope of [window,host,window.TavernHelper,host.TavernHelper]){const event=scope?.Mvu?.events?.VARIABLE_UPDATE_ENDED;if(event&&!boundMvuEvents.has(event)){boundMvuEvents.add(event);localEventOn(event,schedule);if(localRemove)stops.push(()=>localRemove(event,schedule));}}}
  if(localEventOn&&typeof tavern_events!=='undefined'){
    const listen=(name,fn)=>{const event=tavern_events[name];if(event){localEventOn(event,fn);if(localRemove)stops.push(()=>localRemove(event,fn));}};
    listen('CHAT_CHANGED',chatChanged);
    for(const name of ['MESSAGE_EDITED','MESSAGE_UPDATED','MESSAGE_SWIPED','MESSAGE_SWIPE_DELETED','MESSAGE_DELETED','GENERATION_ENDED','CHARACTER_MESSAGE_RENDERED'])listen(name,schedule);
    listen('MESSAGE_RECEIVED',()=>{const submission=pendingSubmission;if(submission){submission.received=true;if(submission.accepted)clearSubmitted(submission);}schedule();});
  }
  loadBindings();bindMvuEvents();
  const waitMvu=typeof waitGlobalInitialized==='function'?waitGlobalInitialized:host.TavernHelper?.waitGlobalInitialized;
  if(waitMvu)Promise.resolve(waitMvu('Mvu')).then(()=>{if(!disposed){bindMvuEvents();schedule();}}).catch(()=>{});
  const instance={version:"1.6.9",get updater(){return panelSettings?.updater||null;},dispose(){if(disposed)return;disposed=true;loadRevision++;runCombatUiCleanup([()=>clearTimeout(refreshTimer),()=>stopDrag?.(),...stops,()=>root.remove(),()=>{if(host[instanceKey]===instance)delete host[instanceKey];}]);}};
  root.__dlcBattleUiDispose=()=>instance.dispose();
  host[instanceKey]=instance;stops.push(watchCombatFrameDisconnect(window,host,()=>instance.dispose()));
  mobileEntry=createMobileScriptEntry({host,doc,root,panel,launcher:launch,toolbar:bar,name:'行动选项',onToggle:()=>setOpen(!open),onLayout:clamp,onModeChange:()=>stopDrag?.()});
  stops.push(()=>mobileEntry.dispose());
  initPlansBarButton();
  initVitalsBarButton();
  initCoordModeSetting();
  initVitalsBackdropSetting();
  panelResizer=attachCombatPanelResize({host,doc,root,panel,minWidth:340,minHeight:260,onResize:resizing=>{if(!resizing)clamp();else{positionPlansDock();positionVitalsDock();}}});
  stops.push(()=>panelResizer.dispose());
  mobileEntry.syncExpanded(open);mobileEntry.setBadge(launch.dataset.hasBadge==='true');
  render();refresh();
})();
