'use strict';
/* Kitchen printed slips — "Printed slips only" mode.
   Generates browser-printable KOT slips per kitchen section.
   DB.kSlips schema: {id, orderNo, orderTs, table, orderType, kitchenId, round,
     type:'normal'|'round2'|'cancel'|'reprint',
     lines:[{name,qty,note}], status:'pending'|'printed'|'cancelled', printedAt} */

/* ---- slip helpers ---- */
function _kitchenName(kid){
  if(!kid)return 'Kitchen';
  const k=byId(DB.kitchens||[],kid); return k?k.name:'Kitchen';
}

function _slipCss(){
  return '<style>'+
    '*{box-sizing:border-box;margin:0;padding:0}'+
    'body{font-family:"Courier New",monospace;font-size:13px;background:#fff;color:#000}'+
    '.kslip{width:220px;padding:10px;page-break-after:always}'+
    '.kslip:last-child{page-break-after:auto}'+
    '.kslip-banner{font-weight:bold;text-align:center;padding:5px 8px;margin-bottom:8px;border:2px solid;font-size:14px}'+
    '.kslip-banner.reprint{border-color:#c2410c;color:#c2410c}'+
    '.kslip-banner.cancel{border-color:#b91c1c;color:#b91c1c}'+
    '.kslip-banner.round2{border-color:#1d4ed8;color:#1d4ed8}'+
    '.kslip-head{display:flex;justify-content:space-between;align-items:baseline;margin-bottom:3px}'+
    '.kslip-kitchen{font-size:16px;font-weight:bold;text-transform:uppercase}'+
    '.kslip-no{font-size:13px;font-weight:bold}'+
    '.kslip-meta{font-size:11px;color:#555;border-bottom:1px dashed #aaa;padding-bottom:6px;margin-bottom:6px}'+
    '.kslip-items{width:100%;border-collapse:collapse}'+
    '.kslip-items td{padding:3px 2px;vertical-align:top}'+
    '.qty{font-weight:bold;width:28px;white-space:nowrap}'+
    '.item-note{font-size:11px;color:#444;font-style:italic;margin-top:1px}'+
    '@media print{button,.no-print{display:none!important}.kslip{page-break-after:always}}'+
    '</style>';
}

function kitchenSlipHtml(slip){
  const isReprint=slip.type==='reprint', isCancel=slip.type==='cancel', isRound2=slip.type==='round2';
  const banner=isReprint?'<div class="kslip-banner reprint">⚠ REPRINT — DO NOT REPEAT</div>':
    isCancel?'<div class="kslip-banner cancel">✕ CANCELLED</div>':
    isRound2?'<div class="kslip-banner round2">+ ROUND '+slip.round+'</div>':'';
  const tableStr=slip.table?'Table: <b>'+esc(slip.table)+'</b>':
    slip.orderType==='takeaway'?'Takeaway':slip.orderType==='delivery'?'Delivery':'Dine-in';
  const lines=slip.lines.map(l=>
    '<tr><td class="qty">'+l.qty+'×</td><td>'+(esc(l.name))+(l.note?'<div class="item-note">'+esc(l.note)+'</div>':'')+'</td></tr>'
  ).join('');
  const printerTag=slip.kotPrinter?'<span style="font-size:10px;opacity:.7"> [P'+slip.kotPrinter+']</span>':'';
  return '<div class="kslip">'+banner+
    '<div class="kslip-head"><span class="kslip-kitchen">'+esc(_kitchenName(slip.kitchenId))+printerTag+'</span><span class="kslip-no">#'+esc(slip.orderNo)+'</span></div>'+
    '<div class="kslip-meta">'+tableStr+' · '+fmtDT(slip.orderTs)+'</div>'+
    '<table class="kslip-items"><tbody>'+lines+'</tbody></table></div>';
}

function _printSlips(slips){
  if(!slips.length)return;
  /* Group by kotPrinter so each printer gets a separate print dialog */
  const byPrinter={};
  slips.forEach(s=>{const p=s.kotPrinter||0;(byPrinter[p]=byPrinter[p]||[]).push(s)});
  const groups=Object.keys(byPrinter).sort();
  if(groups.length<=1){
    printHtml(_slipCss()+slips.map(kitchenSlipHtml).join(''));
  }else{
    /* Stagger each printer group slightly so dialogs don't stack */
    groups.forEach((p,i)=>setTimeout(()=>printHtml(_slipCss()+byPrinter[p].map(kitchenSlipHtml).join('')),i*600));
  }
}

/* ---- kitchen routing (pause fallback) ---- */
function _routeKitchen(kitchenId){
  if(!kitchenId)return null;
  const ks=DB.kitchens||[];
  const target=byId(ks,kitchenId);
  if(!target||!target.paused)return kitchenId;
  // find least-loaded active kitchen (by slips in last 20 min)
  const cutoff=now()-20*60000;
  const load=k=>(DB.kSlips||[]).filter(s=>s.kitchenId===k.id&&s.orderTs>=cutoff).length;
  const active=ks.filter(k=>k.id!==kitchenId&&!k.paused&&k.active!==false);
  if(!active.length)return kitchenId; // no alternative, keep original
  active.sort((a,b)=>load(a)-load(b));
  return active[0].id;
}

/* ---- slip creation ---- */
function makeKitchenSlips(order,round,type){
  const ks=DB.kitchens||[];
  /* group key = "kitchenId::kotPrinter" so each station+printer combo is a separate slip */
  const groups={};
  order.lines.forEach(l=>{
    const it=itemById(l.itemId);
    const cat=it?DB.categories.find(c=>c.id===it.categoryId):null;
    /* kitchenId: item level → category level → default */
    const rawKid=(it&&it.kitchenId)||(cat&&cat.kitchenId)||'__default';
    const kid=rawKid==='__default'?'__default':(_routeKitchen(rawKid)||rawKid);
    /* kotPrinter: from order line (set at sale time from cat.kotPrinter), or category now */
    const kp=l.kotPrinter||(cat&&cat.kotPrinter)||0;
    const gk=kid+'::'+kp;
    if(!groups[gk])groups[gk]={kid,kp,lines:[]};
    groups[gk].lines.push({name:l.name,qty:l.qty,note:l.note||''});
  });
  const slips=[];
  const hasAssigned=Object.values(groups).some(g=>g.kid!=='__default');
  Object.values(groups).forEach(g=>{
    if(g.kid==='__default'&&hasAssigned)return; // skip unassigned lines if kitchens exist
    const slip={id:uid('ks'),orderNo:order.no,orderTs:order.ts,table:order.table||'',orderType:order.type,
      kitchenId:g.kid==='__default'?null:g.kid,kotPrinter:g.kp||null,round:round||1,
      type:type||(round>1?'round2':'normal'),
      lines:g.lines,status:'pending',printedAt:null,kdsStatus:'new'};
    DB.kSlips.push(slip);
    slips.push(slip);
  });
  return slips;
}

/* Called from finalizeOrder (register.js) — no save() needed here, outer caller saves */
function triggerKitchenSlips(order){
  if(!bm('kitchen'))return;
  if(DB.settings.features&&DB.settings.features.kotPrinting===false)return;
  // skip if this is a tab billing — slips were already printed per round
  if((DB.tabs||[]).some(t=>t.status==='billing'&&t.ref===order.table&&t.rounds.length))return;
  const slips=makeKitchenSlips(order,1,'normal');
  if(!slips.length)return;
  if(DB.settings.kotAutoMode!==false){
    const ts=now();
    slips.forEach(s=>{s.status='printed';s.printedAt=ts});
    setTimeout(()=>_printSlips(slips),350);
  }
  // manual mode: slips stay as 'pending' in queue
}

/* Called from r-send (register.js) for each round of a dine-in tab */
function triggerRoundSlips(tab,round){
  if(!bm('kitchen'))return;
  if(DB.settings.features&&DB.settings.features.kotPrinting===false)return;
  const orderLike={no:tab.no+(round.no>1?'-R'+round.no:''),ts:round.ts,table:tab.ref,type:'dine-in',lines:round.lines};
  const slips=makeKitchenSlips(orderLike,round.no,round.no>1?'round2':'normal');
  if(slips.length){
    round.slipIds=slips.map(s=>s.id);
    if(DB.settings.kotAutoMode!==false){
      const ts=now();
      slips.forEach(s=>{s.status='printed';s.printedAt=ts});
      setTimeout(()=>_printSlips(slips),100);
    }
  }
}

/* Called from r-cancel-tab (register.js) — sends CANCELLED slips for all kitchens that received slips */
function cancelTabSlips(tab){
  if(!bm('kitchen'))return;
  const tabSlips=(DB.kSlips||[]).filter(s=>
    (s.orderNo===tab.no||s.orderNo.startsWith(tab.no+'-R'))&&
    s.type!=='cancel'&&s.status==='printed'
  );
  const kidsSeen=[...new Set(tabSlips.map(s=>s.kitchenId))];
  const cancelSlips=kidsSeen.map(kid=>{
    const lines=tabSlips.filter(s=>s.kitchenId===kid).flatMap(s=>s.lines);
    const slip={id:uid('ks'),orderNo:tab.no,orderTs:now(),table:tab.ref,orderType:'dine-in',
      kitchenId:kid,round:0,type:'cancel',lines,status:'pending',printedAt:null};
    DB.kSlips.push(slip);
    return slip;
  });
  if(cancelSlips.length&&DB.settings.kotAutoMode!==false){
    const ts=now();
    cancelSlips.forEach(s=>{s.status='printed';s.printedAt=ts});
    setTimeout(()=>_printSlips(cancelSlips),100);
  }
}

/* ---- Print Station view ---- */
function vPrintStation(){
  if(!bm('kitchen'))return '<div class="page-wrap"><p class="muted">Kitchen module not enabled for this business type.</p></div>';
  const kSlips=DB.kSlips||[];
  const autoMode=DB.settings.kotAutoMode!==false;
  const pending=kSlips.filter(s=>s.status==='pending').sort((a,b)=>a.orderTs-b.orderTs);
  const recent=kSlips.filter(s=>s.status==='printed').sort((a,b)=>(b.printedAt||0)-(a.printedAt||0)).slice(0,30);

  const pendingRows=pending.length?pending.map(s=>
    '<tr><td class="sm"><b>#'+esc(s.orderNo)+'</b></td>'+
    '<td class="sm">'+esc(_kitchenName(s.kitchenId))+'</td>'+
    '<td class="sm">'+(s.kotPrinter?'<span class="badge">P'+s.kotPrinter+'</span>':'<span class="muted">—</span>')+'</td>'+
    '<td class="sm">'+(s.table?esc(s.table):esc(s.orderType))+'</td>'+
    '<td class="sm">'+s.lines.map(l=>l.qty+'× '+esc(l.name)).join(', ')+'</td>'+
    '<td style="white-space:nowrap"><button class="btn primary sm" data-act="kslip-print" data-id="'+s.id+'">Print</button> '+
    '<button class="btn ghost sm bad" data-act="kslip-cancel" data-id="'+s.id+'">✕</button></td></tr>'
  ).join(''):
    '<tr><td colspan="6" class="empty" style="padding:14px 10px">No pending slips.</td></tr>';

  const recentRows=recent.length?recent.map(s=>
    '<tr><td class="sm"><b>#'+esc(s.orderNo)+'</b></td>'+
    '<td class="sm">'+esc(_kitchenName(s.kitchenId))+'</td>'+
    '<td class="sm">'+(s.table?esc(s.table):esc(s.orderType))+'</td>'+
    '<td class="sm">'+fmtDT(s.printedAt||s.orderTs)+'</td>'+
    '<td><button class="btn ghost sm" data-act="kslip-reprint" data-id="'+s.id+'">Reprint</button></td></tr>'
  ).join(''):
    '<tr><td colspan="5" class="empty" style="padding:14px 10px">None yet.</td></tr>';

  const kitchenControls=(DB.kitchens||[]).length?
    '<section class="card mt">'+
    '<h2 style="margin-bottom:10px">Kitchens <a href="#/kitchen-slips" class="btn ghost sm" style="float:right;font-size:.85em">Kitchen Queue →</a></h2>'+
    '<div style="display:flex;gap:8px;flex-wrap:wrap">'+
    (DB.kitchens||[]).map(k=>
      '<div style="display:flex;align-items:center;gap:8px;padding:8px 12px;border:1px solid var(--border);border-radius:8px;border-left:4px solid '+esc(k.color||'#888')+'">'+
      '<span style="font-weight:600">'+esc(k.name)+'</span>'+
      (k.paused?
        '<span style="color:var(--warn);font-size:12px">Paused</span>'+
        '<button class="btn primary sm" data-act="kitchen-resume" data-id="'+k.id+'">Resume</button>':
        '<span style="color:var(--ok,#16a34a);font-size:12px">Active</span>'+
        '<button class="btn ghost sm" data-act="kitchen-pause" data-id="'+k.id+'">Pause</button>'
      )+'</div>'
    ).join('')+
    '</div></section>':'';

  return '<div class="page-wrap">'+
    '<div class="pg-head" style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px">'+
    '<h1>Print Station</h1>'+
    '<div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap">'+
    '<button class="btn ghost sm" data-act="kslip-test">Test Slip</button>'+
    '<label style="display:flex;align-items:center;gap:8px;font-size:.9em;cursor:pointer">'+
    '<input type="checkbox" id="kot-auto" data-ch="kotAutoMode"'+(autoMode?' checked':'')+'>'+
    '<span>Auto-print on order send</span></label></div></div>'+
    (autoMode?'<p class="muted sm" style="margin-bottom:12px">Slips print automatically when an order is sent. Set to Manual to hold them in the queue below.</p>':
      '<p class="muted sm" style="margin-bottom:12px">Manual mode — slips wait in the queue below until you press Print.</p>')+

    '<section class="card">'+
    '<div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:10px">'+
    '<h2 style="margin:0">Pending slips <span class="count" style="display:inline-flex;align-items:center;justify-content:center;min-width:22px;height:22px;padding:0 5px;background:var(--accent);color:#fff;border-radius:11px;font-size:12px;font-weight:600;margin-left:6px">'+pending.length+'</span></h2>'+
    (pending.length?'<button class="btn primary sm" data-act="kslip-print-all">Print all</button>':'')+
    '</div>'+
    '<div class="tbl-wrap"><table class="tbl"><thead><tr><th>Order</th><th>Kitchen</th><th>Printer</th><th>Table / Type</th><th>Items</th><th></th></tr></thead>'+
    '<tbody>'+pendingRows+'</tbody></table></div></section>'+

    '<section class="card mt">'+
    '<h2>Recently printed</h2>'+
    '<div class="tbl-wrap"><table class="tbl"><thead><tr><th>Order</th><th>Kitchen</th><th>Table / Type</th><th>Printed</th><th></th></tr></thead>'+
    '<tbody>'+recentRows+'</tbody></table></div></section>'+
    kitchenControls+'</div>';
}

/* ---- action handlers ---- */
A['kslip-print']=d=>{
  const s=byId(DB.kSlips||[],d.id); if(!s)return;
  s.status='printed'; s.printedAt=now(); save(); render();
  _printSlips([s]);
};
A['kslip-print-all']=()=>{
  const pending=(DB.kSlips||[]).filter(s=>s.status==='pending');
  if(!pending.length){toast('No pending slips','err');return}
  const ts=now();
  pending.forEach(s=>{s.status='printed';s.printedAt=ts});
  save(); render();
  _printSlips(pending);
};
A['kslip-cancel']=d=>{
  const s=byId(DB.kSlips||[],d.id); if(!s)return;
  s.status='cancelled'; save(); render();
  toast('Slip cancelled');
};
A['kslip-reprint']=d=>{
  const orig=byId(DB.kSlips||[],d.id); if(!orig)return;
  const reprint=Object.assign({},orig,{id:uid('ks'),type:'reprint',status:'printed',printedAt:now()});
  DB.kSlips.push(reprint); save(); render();
  _printSlips([reprint]);
};
A['go-print-station']=()=>{location.hash='#/print-station'};
A['kitchen-pause']=d=>{
  const k=byId(DB.kitchens||[],d.id);if(!k)return;
  k.paused=true;save();render();toast(k.name+' paused — items will route to other kitchens');
};
A['kitchen-resume']=d=>{
  const k=byId(DB.kitchens||[],d.id);if(!k)return;
  k.paused=false;save();render();toast(k.name+' resumed');
};

/* ---- change handler ---- */
C['kotAutoMode']=el=>{
  DB.settings.kotAutoMode=el.checked; save();
  toast(el.checked?'Auto-print enabled':'Manual mode — slips will queue here');
};
A['kslip-test']=()=>{
  const testSlip={id:'test',orderNo:'TEST',orderTs:now(),table:'1',orderType:'dine-in',
    kitchenId:(DB.kitchens&&DB.kitchens[0]&&DB.kitchens[0].id)||null,kotPrinter:null,round:1,
    type:'normal',lines:[{name:'Test Item',qty:1,note:'Printer test'}]};
  _printSlips([testSlip]);
};

/* ---- Kitchen Queue view (full-screen KDS for kitchen staff, slip-based) ---- */
function _pinFromCode(code){
  let n=5381;for(let i=0;i<code.length;i++)n=((n<<5)+n)^code.charCodeAt(i);
  return String(((n>>>0)%9000)+1000);
}
function vKitchenSlips(){
  if(!bm('kitchen'))return '<div class="page-wrap"><p class="muted">Kitchen module not enabled.</p></div>';
  const slips=(DB.kSlips||[]).filter(s=>s.status==='printed'&&s.type!=='cancel'&&s.kdsStatus!=='served').sort((a,b)=>a.orderTs-b.orderTs);
  const kFilt=UIS.ksKitchen||'all';
  const kitchens=DB.kitchens||[];
  const filterBar=kitchens.length?'<div style="display:flex;gap:8px;flex-wrap:wrap;padding:8px 16px 4px">'+
    '<button class="btn '+(kFilt==='all'?'primary':'ghost')+' sm" data-act="ks-filt" data-id="all">All</button>'+
    kitchens.map(k=>'<button class="btn '+(kFilt===k.id?'primary':'ghost')+' sm" data-act="ks-filt" data-id="'+esc(k.id)+'" style="border-left:3px solid '+esc(k.color||'#888')+'">'+esc(k.name)+'</button>').join('')+
  '</div>':'';
  const filtered=kFilt==='all'?slips:slips.filter(s=>s.kitchenId===kFilt);
  const statusSeq=['new','accepted','preparing','ready'];
  const statusLabel=s=>({new:'New',accepted:'Accepted',preparing:'Preparing',ready:'Ready'})[s]||s;
  const nextStatus=s=>{const i=statusSeq.indexOf(s);return i>=0&&i<statusSeq.length-1?statusSeq[i+1]:null};
  const readyCount=filtered.filter(s=>s.kdsStatus==='ready').length;
  const cards=filtered.map(s=>{
    const kds=s.kdsStatus||'new';
    const next=nextStatus(kds);
    const mins=Math.floor((now()-s.orderTs)/60000);
    return '<article class="kt '+(kds==='ready'?'rdy':mins>=12?'late':mins>=6?'warn':'')+'">'+
      '<header><b>#'+esc(s.orderNo)+'</b><span>'+esc(_kitchenName(s.kitchenId))+(s.table?' · T'+esc(s.table):'')+'</span><time>'+mins+'m</time></header>'+
      '<ul>'+s.lines.map(l=>'<li><b>'+l.qty+'×</b> '+esc(l.name)+(l.note?'<em> '+esc(l.note)+'</em>':'')+'</li>').join('')+'</ul>'+
      '<div style="font-size:11px;color:#888;padding:3px 6px;text-align:center">'+statusLabel(kds)+'</div>'+
      (next?'<button class="btn primary block" data-act="kslip-status" data-id="'+s.id+'" data-st="'+next+'">→ '+statusLabel(next)+'</button>':
        '<div style="text-align:center;color:var(--ok,#16a34a);font-weight:600;padding:8px;font-size:13px">✓ Ready to serve</div>')+
    '</article>';
  }).join('')||'<div class="empty" style="padding:40px;text-align:center">No active slips.</div>';
  return '<div class="reg kds"><header class="rh">'+
    '<div class="rb"><svg class="mk" viewBox="0 0 144 127" aria-hidden="true"><use href="#mark"/></svg><strong>Kitchen Queue</strong>'+
    '<span class="muted">'+filtered.length+' active · '+readyCount+' ready</span></div>'+
    '<div class="ra"><button class="btn ghost sm" data-act="k-mute">'+(UIS.kmute?'🔇':'🔔')+'</button>'+
    '<button class="btn ghost sm" data-act="go-print-station">Print Station</button>'+
    '<button class="btn ghost sm" data-act="r-exit">'+(can('dashboard')?'Console':'Sign out')+'</button></div></header>'+
    filterBar+
    '<div class="kcols"><section class="kcol" style="flex:1"><div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(200px,1fr));gap:12px;padding:12px 16px">'+cards+'</div></section></div></div>';
}
A['ks-filt']=d=>{UIS.ksKitchen=d.id;render()};
A['kslip-status']=d=>{
  const s=byId(DB.kSlips||[],d.id);if(!s)return;
  s.kdsStatus=d.st;
  if(d.st==='ready'){
    s.readyTs=now();
    if(typeof beep==='function'&&!UIS.kmute)beep();
    UIS.ksReadyPulse=(UIS.ksReadyPulse||0)+1;
  }
  save();render();
};

/* ---- Waiter Live Board (Step 7 from Order Flow spec) ---- */
/* Shows all active tables with per-kitchen-station status.
   Beeps when any slip transitions to Ready since last render. */
function vWaiterBoard(){
  if(!bm('kitchen'))return '<div class="page-wrap"><p class="muted">Kitchen module not enabled.</p></div>';
  const slips=(DB.kSlips||[]).filter(s=>s.status==='printed'&&s.type!=='cancel'&&s.kdsStatus!=='served');

  /* Beep when new Ready slips have appeared since last render */
  const prevReadyTs=UIS.wbReadyTs||0;
  const newlyReady=slips.filter(s=>s.kdsStatus==='ready'&&(s.readyTs||0)>prevReadyTs);
  if(newlyReady.length){
    UIS.wbReadyTs=Math.max(...newlyReady.map(s=>s.readyTs||now()));
    if(typeof beep==='function'&&!UIS.kmute)beep();
  }

  /* Auto-refresh every 10 s while this view is active */
  clearTimeout(vWaiterBoard._t);
  vWaiterBoard._t=setTimeout(()=>{if(location.hash==='#/waiter-board')render();},10000);

  /* Group slips by table / order */
  const groups={};
  slips.forEach(s=>{
    const key=s.table?'T:'+s.table:'O:'+s.orderNo;
    if(!groups[key])groups[key]={label:s.table?'Table '+esc(s.table):'Order #'+esc(s.orderNo),slips:[],ts:s.orderTs};
    groups[key].slips.push(s);
    if(s.orderTs<groups[key].ts)groups[key].ts=s.orderTs;
  });

  const statusMeta={new:{label:'New',col:'#64748b'},accepted:{label:'Accepted',col:'#f59e0b'},preparing:{label:'Preparing...',col:'#3b82f6'},ready:{label:'🍽 Ready',col:'#16a34a'}};
  const hasReady=slips.some(s=>s.kdsStatus==='ready');

  const tableCards=Object.values(groups).sort((a,b)=>a.ts-b.ts).map(g=>{
    const allReady=g.slips.every(s=>s.kdsStatus==='ready');
    const anyReady=g.slips.some(s=>s.kdsStatus==='ready');
    const mins=Math.floor((now()-g.ts)/60000);
    const rows=g.slips.map(s=>{
      const m=statusMeta[s.kdsStatus||'new']||statusMeta.new;
      return '<div style="display:flex;justify-content:space-between;align-items:center;padding:5px 0;border-bottom:1px solid var(--border)">'+
        '<span style="font-size:13px">'+esc(_kitchenName(s.kitchenId))+'</span>'+
        '<span style="font-size:12px;font-weight:600;color:'+m.col+'">'+m.label+'</span></div>';
    }).join('');
    const serveBtns=g.slips.filter(s=>s.kdsStatus==='ready').map(s=>
      '<button class="btn primary sm" data-act="wb-serve" data-id="'+s.id+'" style="margin-right:4px;margin-top:6px">Served: '+esc(_kitchenName(s.kitchenId))+'</button>'
    ).join('');
    const borderStyle=allReady?'border-color:#16a34a':anyReady?'border-color:#f59e0b':'';
    const bgStyle=allReady?'background:#f0fdf4':'';
    return '<article style="border:1px solid var(--border);border-radius:10px;padding:12px;'+borderStyle+';'+bgStyle+'">'+
      '<div style="display:flex;justify-content:space-between;margin-bottom:8px">'+
      '<strong style="font-size:14px">'+g.label+'</strong>'+
      '<span style="font-size:12px;color:#888">'+mins+'m · #'+esc(g.slips[0].orderNo)+'</span></div>'+
      rows+
      (serveBtns?'<div>'+serveBtns+'</div>':'')+'</article>';
  }).join('')||'<div class="empty" style="padding:60px;text-align:center;color:#888;font-size:15px">No active kitchen orders.</div>';

  return '<div class="reg kds"><header class="rh">'+
    '<div class="rb"><svg class="mk" viewBox="0 0 144 127" aria-hidden="true"><use href="#mark"/></svg>'+
    '<strong>Waiter Board</strong>'+
    (hasReady?'<span style="color:#16a34a;font-weight:600;font-size:13px;padding:3px 10px;background:#dcfce7;border-radius:20px">🍽 Food Ready!</span>':'<span class="muted">'+slips.length+' slip'+(slips.length!==1?'s':'')+' active</span>')+'</div>'+
    '<div class="ra">'+
    '<button class="btn ghost sm" data-act="k-mute">'+(UIS.kmute?'🔇 Muted':'🔔 Sound')+'</button>'+
    '<a href="#/kitchen-slips" class="btn ghost sm">Kitchen Queue</a>'+
    '<button class="btn ghost sm" data-act="r-exit">'+(can('dashboard')?'Console':'Sign out')+'</button></div></header>'+
    '<div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(240px,1fr));gap:12px;padding:16px">'+tableCards+'</div></div>';
}
A['wb-serve']=d=>{
  const s=byId(DB.kSlips||[],d.id);if(!s)return;
  s.kdsStatus='served';s.servedTs=now();
  save();render();toast('Marked as served');
};
