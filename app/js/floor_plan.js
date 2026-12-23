'use strict';
/* Floor Plan — visual occupancy grid for restaurant tables */

function vFloorPlan(){
  if(!bm('kitchen')){
    return head('Floor Plan','Table layout and occupancy')+'<div class="page-wrap"><p class="muted">Floor plan is only available in restaurant mode.</p></div>';
  }
  const tables=DB.tables||[];
  if(!tables.length){
    return head('Floor Plan','Table layout and occupancy')+
      '<div class="page-wrap tc py3"><p class="muted">No tables configured yet.</p><p><a href="#/settings" class="btn ghost">Control Panel → Tables</a></p></div>';
  }

  const activeTabs={};
  (DB.tabs||[]).filter(t=>t.status!=='closed').forEach(t=>{activeTabs[String(t.ref)]=t;});

  const sections=[...new Set(tables.map(t=>t.section||'Main Floor'))];
  let free=0,occ=0,bill=0;
  tables.forEach(t=>{
    const tab=activeTabs[String(t.number)];
    if(!tab)free++;else if(tab.status==='billing')bill++;else occ++;
  });

  const secHtml=sections.map(sec=>{
    const st=tables.filter(t=>(t.section||'Main Floor')===sec);
    const cards=st.map(t=>{
      const tab=activeTabs[String(t.number)];
      const status=tab?(tab.status==='billing'?'billing':'occupied'):'free';
      const lbl={free:'Free',occupied:'Occupied',billing:'Billing'}[status];
      const cls={free:'ok',occupied:'warn',billing:'bad'}[status];
      return '<button type="button" class="fp-tbl fp-'+status+'" data-act="fp-tap" data-id="'+esc(t.id)+'" data-no="'+esc(String(t.number))+'"'+
        ' style="text-align:center;padding:14px 10px;border:2px solid var(--border);border-radius:10px;background:var(--surface);cursor:pointer;min-width:90px">'+
        '<div style="font-size:1.3em;font-weight:700;line-height:1">'+esc(t.number)+'</div>'+
        (t.name?'<div style="font-size:.78em;color:var(--muted);margin-top:2px">'+esc(t.name)+'</div>':'')+
        '<div style="font-size:.78em;margin-top:4px">'+esc(t.seats||'?')+' seats</div>'+
        '<div style="margin-top:6px">'+badge(lbl,cls)+'</div>'+
        (tab?'<div style="font-size:.72em;color:var(--muted);margin-top:4px">'+esc(tab.no)+'</div>':'')+
        '</button>';
    }).join('');
    return '<div style="margin-bottom:24px"><h3 style="margin-bottom:10px">'+esc(sec)+'</h3>'+
      '<div style="display:flex;flex-wrap:wrap;gap:10px">'+cards+'</div></div>';
  }).join('');

  return head('Floor Plan','Live table occupancy',
    can('register')?btn('Open Register','go-register',null,'primary'):''
  )+
  '<div class="page-wrap">'+
  '<div style="display:flex;gap:12px;margin-bottom:20px">'+
    badge('Free: '+free,'ok')+' '+badge('Occupied: '+occ,'warn')+' '+badge('Billing: '+bill,'bad')+
  '</div>'+
  secHtml+'</div>';
}

A['fp-tap']=d=>{
  const tab=(DB.tabs||[]).find(t=>String(t.ref)===String(d.no)&&t.status!=='closed');
  const tbl=byId(DB.tables||[],d.id);
  const tblLabel='Table '+(tbl?esc(tbl.name||tbl.number):esc(d.no));
  if(tab){
    const lines=(tab.rounds||[]).flatMap(r=>r.lines||[]);
    const lineRows=lines.map(l=>'<tr><td>'+esc(l.qty||1)+'×</td><td>'+esc(l.name)+'</td></tr>').join('');
    modal({title:tblLabel,body:
      '<p>Tab <b>'+esc(tab.no)+'</b> · Status: '+badge(tab.status,tab.status==='billing'?'bad':'warn')+'</p>'+
      (lineRows?'<table style="width:100%;margin-top:8px;font-size:.88em">'+lineRows+'</table>':'')+
      '<p class="muted sm" style="margin-top:8px">Opened '+fmtDT(tab.openedAt)+'</p>',
      actions:[
        {label:'Open Register',cls:'primary',fn:()=>{
          location.hash='#/register';
          setTimeout(()=>{if(typeof R!=='undefined'){R.type='dine-in';R.table=String(d.no);R._tabId=tab.id;render();}},150);
        }},{label:'Close'}]});
  }else{
    if(can('register')){
      location.hash='#/register';
      setTimeout(()=>{if(typeof R!=='undefined'){R.type='dine-in';R.table=String(d.no);render();}},150);
    }else{
      toast(tblLabel+' is free','ok');
    }
  }
};
