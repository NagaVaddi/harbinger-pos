'use strict';
/* Delivery partners (own drivers / riders): directory, status, rating, and delivery counts from orders assigned to them. */

const VEHICLES=[['bike','Motorbike'],['car','Car'],['van','Van'],['cycle','Bicycle']];
const driverDeliveries=id=>DB.orders.filter(o=>o.driverId===id&&o.status==='completed').length;
const stars=n=>n>0?'★'.repeat(Math.round(n))+'<span class="muted">'+'★'.repeat(5-Math.round(n))+'</span> '+n:'—';
function vDrivers(){
  const rows=DB.drivers.filter(d=>match(UIS.q.drivers,[d.name,d.code,d.phone,d.plate])).slice().reverse();
  return head(tr('Delivery Partners'),'Your own riders and drivers, and who delivered what',btn('+ Add','driver-edit',null,'primary'))+'<div class="bar">'+searchBox('drivers','Search here…')+'</div>'+
    tbl([{h:'Partner',r:r=>'<b>'+esc(r.name)+'</b><br><span class="muted sm">'+esc(r.phone||'')+'</span>'},{h:'Code',r:r=>esc(r.code)},{h:'Vehicle',r:r=>esc((VEHICLES.find(v=>v[0]===r.vehicle)||['',''])[1])+(r.plate?'<br><span class="muted sm">'+esc(r.plate)+'</span>':'')},
      {h:'Deliveries',cls:'r',r:r=>driverDeliveries(r.id)},{h:'Rating',r:r=>stars(r.rating||0)},{h:'Status',r:r=>r.active?badge('Active','ok'):badge('Off duty','')},{h:'Added',r:r=>r.created?fmtDate(r.created):'—'},
      {h:'',cls:'r',r:r=>btn(r.active?'Set off duty':'Set active','driver-toggle',r.id)+' '+btn('Edit','driver-edit',r.id)+' '+btn('Delete','driver-del',r.id,'danger')}],rows,'No data found.');
}
A['driver-toggle']=d=>{const x=byId(DB.drivers,d.id);if(x){x.active=!x.active;save();render()}};
A['driver-del']=d=>{if(DB.orders.some(o=>o.driverId===d.id)){toast('This partner has deliveries on record; set them off duty instead','err');return}confirmBox('Delete this partner?',()=>{DB.drivers=DB.drivers.filter(x=>x.id!==d.id);save();render()},'Delete')};
A['driver-edit']=d=>{
  const x=d.id?byId(DB.drivers,d.id):{vehicle:'bike',active:true,rating:0};
  modal({title:d.id?'Edit partner':'New delivery partner',body:'<div class="form2">'+field('Name','name',x.name,{req:1,af:1,max:60})+field('Phone','phone',x.phone,{type:'tel',max:20})+select('Vehicle','vehicle',VEHICLES,x.vehicle)+field('Plate number','plate',x.plate,{max:14})+field('Rating (0–5, optional)','rating',x.rating||'',{type:'number',min:0,max:5,step:'0.1'})+'<span></span></div>'+check('Active','active',x.active),
    actions:[{label:tr('Cancel')},{label:tr('Save'),cls:'primary',fn:el=>{const f=formData(el),nm=(f.name||'').trim();if(!nm){toast('Name is required','err');return false}
      const rec={name:nm,phone:(f.phone||'').replace(/\s+/g,''),vehicle:f.vehicle,plate:(f.plate||'').trim().toUpperCase(),rating:Math.max(0,Math.min(5,Math.round(num(f.rating)*10)/10)),active:!!f.active};
      if(d.id)Object.assign(x,rec);else{DB.seq.driver=(DB.seq.driver||0)+1;DB.drivers.push(Object.assign({id:uid('dr'),code:'DR-'+String(DB.seq.driver).padStart(3,'0'),created:now()},rec))}
      audit(d.id?'driver.edit':'driver.add',nm);save();render()}}]});
};
A['r-driver']=()=>{
  const list=DB.drivers.filter(x=>x.active);
  modal({title:'Who is delivering?',body:'<div class="picks">'+(list.map(p=>'<button type="button" class="pick" data-dv="'+p.id+'"><b>'+esc(p.name)+'</b><span class="muted">'+esc(p.code)+'</span></button>').join('')||'<div class="empty">No active partners. Add them under Delivery Partners.</div>')+'</div>',
    onOpen:el=>el.addEventListener('click',e=>{const b=e.target.closest('[data-dv]');if(b){R.driverId=b.dataset.dv;closeModal(true);render()}}),
    actions:[{label:'No driver',fn:()=>{R.driverId=null;render()}}]});
};
A['r-driver-x']=()=>{R.driverId=null;render()};

/* ---------- Delivery Dispatch Board ---------- */
function vDispatch(){
  const allDelivery=(DB.orders||[]).filter(o=>o.type==='delivery').sort((a,b)=>b.ts-a.ts).slice(0,200);
  const pending=allDelivery.filter(o=>!o.delivery||!o.delivery.status||o.delivery.status==='pending');
  const dispatched=allDelivery.filter(o=>o.delivery&&o.delivery.status==='dispatched');
  const delivered=allDelivery.filter(o=>o.delivery&&o.delivery.status==='delivered').slice(0,15);
  const zones=DB.zones||[];

  const oCard=(o,editable)=>{
    const driver=o.driverId?byId(DB.drivers,o.driverId):null;
    const cust=o.customerId?byId(DB.customers||[],o.customerId):null;
    const zone=o.delivery&&o.delivery.zoneId?byId(zones,o.delivery.zoneId):null;
    return '<div style="border:1px solid var(--border);border-radius:8px;padding:10px;margin-bottom:8px;background:var(--surface)">'+
      '<div style="display:flex;justify-content:space-between;align-items:start">'+
        '<span><b>#'+esc(o.no)+'</b> <span class="muted sm">'+fmtDT(o.ts)+'</span></span>'+
        '<b>'+money(o.total)+'</b>'+
      '</div>'+
      '<div style="font-size:.88em;margin-top:4px">'+esc(cust?cust.name:'Walk-in')+'</div>'+
      (zone?'<div class="muted sm" style="margin-top:2px">📍 '+esc(zone.name)+'</div>':'')+
      '<div style="margin-top:6px;font-size:.88em">'+(driver?'🛵 <b>'+esc(driver.name)+'</b> '+esc(driver.code):'<span class="muted">No driver assigned</span>')+'</div>'+
      (editable?'<div style="margin-top:8px;display:flex;gap:6px;flex-wrap:wrap">'+
        (pending.includes(o)?'<button type="button" class="btn primary sm" data-act="dsp-status" data-id="'+esc(o.id)+'" data-status="dispatched">Dispatch</button>':'')+
        (dispatched.includes(o)?'<button type="button" class="btn sm" style="background:var(--ok,#16a34a);color:#fff" data-act="dsp-status" data-id="'+esc(o.id)+'" data-status="delivered">Delivered ✓</button>':'')+
        '<button type="button" class="btn ghost sm" data-act="dsp-assign" data-id="'+esc(o.id)+'">'+esc(driver?'Change driver':'Assign driver')+'</button>'+
      '</div>':'')+
      '</div>';
  };

  const col=(title,rows,editable,badge_cls)=>'<div style="flex:1;min-width:220px;max-width:340px">'+
    '<h3 style="margin-bottom:10px">'+title+' '+badge(String(rows.length),badge_cls)+'</h3>'+
    (rows.length?rows.map(o=>oCard(o,editable)).join(''):'<p class="muted sm">None</p>')+
    '</div>';

  return head('Dispatch Board','Live delivery order tracking',btn('+ Add Driver','driver-edit',null,'ghost'))+
    '<div class="page-wrap">'+
    '<div style="display:flex;gap:16px;flex-wrap:wrap;align-items:start">'+
      col('Pending',pending,true,'warn')+
      col('Out for Delivery',dispatched,true,'')+
      col('Delivered ✓',delivered,false,'ok')+
    '</div>'+
    '<hr style="margin:24px 0">'+
    '<div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:12px">'+
      '<h3>Delivery Zones</h3>'+btn('+ Add Zone','zone-edit',null,'ghost')+
    '</div>'+
    tbl([
      {h:'Zone',r:z=>'<b>'+esc(z.name)+'</b>'},
      {h:'Min Order',cls:'r',r:z=>z.minOrder?money(z.minOrder):'—'},
      {h:'Delivery Fee',cls:'r',r:z=>z.deliveryFee?money(z.deliveryFee):'Free'},
      {h:'',cls:'r',r:z=>btn('Edit','zone-edit',z.id)+' '+btn('Delete','zone-del',z.id,'danger')}
    ],zones,'No zones defined. Add zones to group delivery areas by fee.')+
    '</div>';
}

A['dsp-status']=d=>{
  const o=byId(DB.orders,d.id);if(!o)return;
  if(!o.delivery)o.delivery={};
  o.delivery.status=d.status;
  if(d.status==='dispatched')o.delivery.dispatchTs=now();
  if(d.status==='delivered')o.delivery.deliveryTs=now();
  audit('delivery.'+d.status,'Order #'+o.no);save();render();
  toast('Order #'+o.no+' marked '+d.status,'ok');
};

A['dsp-assign']=d=>{
  const o=byId(DB.orders,d.id);if(!o)return;
  const list=DB.drivers.filter(x=>x.active);
  modal({title:'Assign driver — Order #'+esc(o.no),
    body:'<div class="picks">'+(list.map(p=>'<button type="button" class="pick'+(o.driverId===p.id?' on':'')+'" data-dv="'+p.id+'"><b>'+esc(p.name)+'</b><span class="muted">'+esc(p.code)+'</span></button>').join('')||'<div class="empty">No active drivers. Add them in Delivery Partners.</div>')+'</div>',
    onOpen:el=>el.addEventListener('click',e=>{const b=e.target.closest('[data-dv]');if(b){o.driverId=b.dataset.dv;if(!o.delivery)o.delivery={};if(!o.delivery.status)o.delivery.status='pending';audit('delivery.assign','Order #'+o.no);save();closeModal(true);render();toast('Driver assigned','ok')}}),
    actions:[{label:'Remove driver',fn:()=>{o.driverId=null;save();render()}},{label:'Cancel'}]});
};

A['zone-edit']=d=>{
  const z=d.id?byId(DB.zones||[],d.id):{};
  modal({title:d.id?'Edit zone':'New delivery zone',body:'<div class="form2">'+
    field('Zone name','name',z.name,{req:1,af:1,max:50})+
    field('Min order ('+((DB.settings||{}).currency||'AED')+')','minOrder',z.minOrder||'',{type:'number',min:0,step:'0.01'})+
    field('Delivery fee (0 = free)','deliveryFee',z.deliveryFee||'',{type:'number',min:0,step:'0.01'})+
    '<span></span></div>',
    actions:[{label:'Cancel'},{label:'Save',cls:'primary',fn:el=>{
      const f=formData(el),nm=(f.name||'').trim();if(!nm){toast('Zone name required','err');return false}
      const rec={name:nm,minOrder:f.minOrder?r2(num(f.minOrder)):0,deliveryFee:f.deliveryFee?r2(num(f.deliveryFee)):0};
      if(!DB.zones)DB.zones=[];
      if(d.id){const x=byId(DB.zones,d.id);if(x)Object.assign(x,rec);}
      else DB.zones.push(Object.assign({id:uid('z')},rec));
      audit(d.id?'zone.edit':'zone.add',nm);save();render();}}]});
};

A['zone-del']=d=>{confirmBox('Delete this zone?',()=>{DB.zones=(DB.zones||[]).filter(x=>x.id!==d.id);save();render()},'Delete')};
