(() => {
  'use strict';
  const $ = id => document.getElementById(id);
  const esc = value => String(value ?? '').replace(/[&<>"']/g, ch => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]));
  const amount = value => `NT$ ${Number(value || 0).toLocaleString('zh-TW', {maximumFractionDigits: 2})}`;
  const round2 = n => Math.round((n + Number.EPSILON)*100)/100;
  const rmb = n => Number(n).toLocaleString('zh-TW', {maximumFractionDigits: 4});
  const dateToday = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`; };
  const newId = () => globalThis.crypto?.randomUUID?.() || `${Date.now()}-${Math.random().toString(36).slice(2)}`;
  const itemTotal = item => item.quantity * item.unitPrice * item.discount / 100;
  const goodsTotal = o => o.items.reduce((t,item)=>t+itemTotal(item),0);
  // Multiply the entered decimal values exactly before rounding to the nearest
  // cent. Binary floating point can otherwise turn 6.325 into 6.324999… .
  function shippingAmount(...values) {
    let coefficient=1n, scale=0;
    for(const value of values) {
      const number=Number(value);
      if(!Number.isFinite(number) || number<0) return NaN;
      const [mantissa,exponent='0']=String(number).toLowerCase().split('e');
      const [integer,fraction='']=mantissa.split('.');
      coefficient*=BigInt(integer+fraction);
      scale+=fraction.length-Number(exponent);
    }
    const centScale=scale-2;
    let cents;
    if(centScale<=0) cents=coefficient*10n**BigInt(-centScale);
    else {const divisor=10n**BigInt(centScale), whole=coefficient/divisor, remainder=coefficient%divisor; cents=whole+(remainder*2n>=divisor?1n:0n);}
    return Number(cents)/100;
  }
  const shippingDue = o => {
    if(o.shipping === '' || o.shipping == null) return null;
    const rate=o.shippingRate === '' || o.shippingRate == null ? o.rate : o.shippingRate;
    return o.shippingWeight === '' || o.shippingWeight == null ? shippingAmount(o.shipping,rate) : shippingAmount(o.shippingWeight,11,rate);
  };
  const firstDue = o => round2(goodsTotal(o)*Number(o.rate)+Number(o.fee));
  const orderOwed = o => [o.paid==='' || o.paid==null ? null : round2(firstDue(o)-Number(o.paid)), shippingDue(o)==null || o.shippingPaid==='' || o.shippingPaid==null ? null : round2(shippingDue(o)-Number(o.shippingPaid))];
  const defaults = [];
  const seed = () => ({version:1,friends:[],orders:[],splits:[]});
  let view='all';
  let friendFilter='';
  const selected = new Set();
  const expanded = new Set();
  let state={version:1,friends:defaults,orders:[],splits:[]};
  let storageAvailable=true;
  let cloud=null, currentUid=null, revision=0, generation=0, saving=false, importGeneration=0;

  function validData(data) {
    const num = (n,zero=true) => typeof n==='number' && Number.isFinite(n) && n>=0 && (zero || n>0);
    const str = s => typeof s==='string';
    const optionalNum = x => x==='' || x==null || num(x);
    if(!data || data.version!==1 || !Array.isArray(data.orders) || !Array.isArray(data.splits)) return false;
    const orders=data.orders.every(o=>o && str(o.id) && str(o.customer) && str(o.notes) && Array.isArray(o.items) && o.items.length>0 && o.items.every(i=>i && str(i.product) && i.product.trim() && num(i.quantity,false) && num(i.unitPrice) && num(i.discount) && i.discount<=100 && str(i.orderDate) && str(i.shippedDate) && str(i.arrivedDate)) && num(o.rate,false) && num(o.fee) && optionalNum(o.paid) && optionalNum(o.shipping) && optionalNum(o.shippingWeight) && optionalNum(o.shippingRate) && (o.shippingRate==='' || o.shippingRate==null || o.shippingRate>0) && optionalNum(o.shippingPaid));
    const splits=data.splits.every(s=>s && str(s.id) && str(s.title) && str(s.date) && str(s.notes) && (s.direction==='payable' ? str(s.counterparty) && !!s.counterparty.trim() && num(s.amount) && num(s.paid) : (s.direction===undefined || s.direction==='receivable') && num(s.total) && num(s.selfShare) && Array.isArray(s.participants) && s.participants.length>0 && s.participants.every(p=>p && str(p.name) && p.name.trim() && num(p.share) && num(p.paid)) && round2(s.total - s.selfShare - s.participants.reduce((t,p)=>t+p.share,0))===0));
    const friends=data.friends===undefined || Array.isArray(data.friends) && data.friends.every(f=>f && str(f.name) && f.name.trim() && /^#[0-9a-f]{6}$/i.test(f.color) && ['butterfly','penguin','dot'].includes(f.icon));
    return orders && splits && friends;
  }
  async function commit(next) {
    if(!cloud || !currentUid || saving) return false;
    if(!validData(next)) { alert('帳目格式不正確，未儲存。'); return false; }
    const uid=currentUid, token=generation, expected=revision;
    // Firestore documents have a 1 MiB hard limit. Leave space for field encoding.
    if(new TextEncoder().encode(JSON.stringify(next)).length>900000) {alert('帳目資料已接近雲端儲存單筆上限；本次未儲存。請先匯出備份並精簡資料。');return false;}
    saving=true; setBusy(true);
    try {
      const updated=await cloud.save(uid,expected,next);
      if(token!==generation || currentUid!==uid) return false;
      revision=updated;state=next;storageAvailable=true;return true;
    } catch(e) {
      if(token!==generation) return false;
      if(e && e.message==='ledger-conflict') alert('其他分頁或裝置已更新帳本，本次未儲存。請先複製尚未儲存的內容，重新整理後再修改。');
      else alert('無法確認雲端是否儲存成功。請先保留輸入內容，重新整理並核對後再操作。');
      return false;
    } finally {if(token===generation){saving=false;setBusy(false);}}
  }
  function setBusy(busy) {
    $('saveBusy').hidden=!busy;
    $('ledgerMain').inert=busy;
    $('ledgerHeader').inert=busy;
    if($('dialog').open) {
      $('dialog').inert=busy;
      $('dialog').setAttribute('aria-busy',String(busy));
      let notice=$('dialog').querySelector('.dialog-saving');
      if(busy&&!notice){notice=document.createElement('div');notice.className='dialog-saving';notice.textContent='正在安全儲存到雲端…';$('dialog').append(notice);}
      if(!busy&&notice) notice.remove();
    }
  }
  let toastTimer;
  function toast(message) { const el=$('toast'); el.textContent=message; el.hidden=false; el.classList.add('show'); clearTimeout(toastTimer); toastTimer=setTimeout(()=>{el.classList.remove('show');el.hidden=true;},4500); }
  function status(o) { return o.items.every(i=>i.arrivedDate) ? '全部到倉' : o.items.some(i=>i.arrivedDate || i.shippedDate) ? '運送中' : o.items.every(i=>i.orderDate) ? '已下單' : '日期待確認'; }
  function balanceLabel(n) { return n===null ? '收款待確認' : n<0 ? `多收 ${amount(-n)}` : n===0 ? '已收清' : `尚欠 ${amount(n)}`; }
  const paidText = n => n==='' || n==null ? '實收待確認' : `已收 ${amount(n)}`;
  function friendAvatar(name) { const f=state.friends.find(x=>x.name===name); if(!f)return '';return `<span class="friend-avatar" aria-hidden="true">${window.ledgerAvatar(f.icon,f.color)}</span>`; }
  function entryAvatars(people) {
    const names=[...new Set(people.filter(Boolean))];
    const avatars=names.slice(0,2).map(name=>friendAvatar(name)||`<span class="friend-avatar" aria-hidden="true">${window.ledgerAvatar('dot','#81788D')}</span>`).join('');
    return `<span class="entry-avatars" aria-hidden="true">${avatars}${names.length>2?`<span class="avatar-more">+${names.length-2}</span>`:''}</span>`;
  }
  const friendOptions = () => `<datalist id="friendsList">${state.friends.map(f=>`<option value="${esc(f.name)}"></option>`).join('')}</datalist>`;
  const money2 = n => 'NT$ ' + round2(n).toLocaleString('zh-TW',{minimumFractionDigits:2,maximumFractionDigits:2});
  const entryKey = (type, row) => type+':'+row.id;
  // A purchase has two independent payment stages. Never settle both on one click.
  function settlement(type, row) {
    if(type==='order') {
      const first=firstDue(row), hasFirst=row.paid!==''&&row.paid!=null;
      const firstComplete=hasFirst && round2(Number(row.paid)-first)>=0;
      if(!firstComplete) return {kind:'first',label:'首款待銷帳',incoming:Math.max(0,round2(first-(hasFirst?Number(row.paid):0))),outgoing:0,actionable:true,missingPaid:!hasFirst};
      const shipping=shippingDue(row);
      if(shipping===null) return {kind:'shipping-unknown',label:'首款已銷帳・二補待確認',incoming:0,outgoing:0,actionable:false,partial:true,unknownShipping:true};
      if(shipping===0) return {kind:'settled',label:'已銷帳・免運',incoming:0,outgoing:0,actionable:false,settled:true};
      const hasPaid=row.shippingPaid!==''&&row.shippingPaid!=null;
      if(!hasPaid || round2(Number(row.shippingPaid)-shipping)<0) return {kind:'shipping',label:'首款已銷帳・二補待銷帳',incoming:Math.max(0,round2(shipping-(hasPaid?Number(row.shippingPaid):0))),outgoing:0,actionable:true,partial:true,missingPaid:!hasPaid};
      return {kind:'settled',label:'已銷帳',incoming:0,outgoing:0,actionable:false,settled:true};
    }
    if(row.direction==='payable') {
      const left=Math.max(0,round2(Number(row.amount)-Number(row.paid)));
      return left>0?{kind:'payable',label:'待付款',incoming:0,outgoing:left,actionable:true}:{kind:'settled',label:'已付款・已銷帳',incoming:0,outgoing:0,actionable:false,settled:true};
    }
    const people=friendFilter?row.participants.filter(p=>p.name===friendFilter):row.participants;
    const left=round2(people.reduce((sum,p)=>sum+Math.max(0,round2(Number(p.share)-Number(p.paid))),0));
    const allSettled=row.participants.every(p=>round2(Number(p.share)-Number(p.paid))<=0);
    return left>0?{kind:'receivable',label:'待收款',incoming:left,outgoing:0,actionable:true}:
      {kind:'settled',label:friendFilter&&!allSettled?'此朋友已銷帳':'已銷帳',incoming:0,outgoing:0,actionable:false,settled:true};
  }
  function entryInfo(type, row) {
    if(type==='order') {
      const dates=[...new Set(row.items.map(i=>i.orderDate).filter(Boolean))].sort();
      const date=dates.at(-1)||'';
      const ship=shippingDue(row);
      const missingDate=row.items.some(i=>!i.orderDate);
      return {type,row,date,dateLabel:date?`${dates.length>1?'最近 ':''}${date}${missingDate?'（部分未填）':dates.length>1?'（多日期）':''}`:'日期待確認',settlement:settlement(type,row),
        title:row.items.map(i=>i.product).join('、'),person:row.customer,people:[row.customer],
        incoming:round2(firstDue(row)+(ship??0)),outgoing:0,unknown:ship==null};
    }
    const payable=row.direction==='payable';
    const participants=payable?[]:row.participants;
    const scoped=friendFilter&&!payable?participants.filter(p=>p.name===friendFilter):participants;
    return {type,row,date:row.date,dateLabel:row.date||'日期待確認',title:row.title,settlement:settlement(type,row),
      person:payable?row.counterparty:row.participants.map(p=>p.name).join('、'),
      people:payable?[row.counterparty]:row.participants.map(p=>p.name),
      filteredShare:!!friendFilter&&!payable&&participants.length>1,
      incoming:payable?0:round2(scoped.reduce((sum,p)=>sum+Number(p.share),0)),
      outgoing:payable?Number(row.amount):0,unknown:false};
  }
  function entryMarkup(entry, index) {
    const {type,row,dateLabel,title,person,people,incoming,outgoing,unknown,filteredShare,settlement:payment}=entry;
    const key=entryKey(type,row), detailId='record-detail-'+index, opened=expanded.has(key);
    const detail=type==='order'?orderCard(row):splitCard(row);
    const unidentified=[...new Set(people.filter(name=>name&&!state.friends.some(f=>f.name===name)))].join('、');
    const payable=type==='split'&&row.direction==='payable';
    const mainAmount=payment.actionable?`${payable?'本次待付':'本次待收'} ${money2(payment.outgoing||payment.incoming)}`:payment.unknownShipping?'二補待確認':'已銷帳';
    const subAmount=payment.settled?`${payment.label}・原${payable?'應付':'應收'} ${money2(outgoing||incoming)}`:
      `${payment.label}${unknown&&!payment.unknownShipping?'・運費待確認':''}${filteredShare?'・'+friendFilter+'的份額':''}`;
    return `<div class="entry${payment.settled?' is-settled':payment.partial?' is-partial':''}${payment.unknownShipping?' is-awaiting-shipping':''}"><div class="entry-line">
      <input class="entry-check" type="checkbox" data-select="${esc(key)}" aria-label="勾選 ${esc(person)} ${esc(title)}" ${selected.has(key)?'checked':''}>
      ${entryAvatars(people)}
      <button type="button" class="entry-toggle" data-expand="${esc(key)}" aria-label="${esc(person)}：${esc(title)}，${esc(dateLabel)}，${esc(mainAmount)}，${esc(payment.label)}" aria-expanded="${opened}" aria-controls="${detailId}">
        <span class="entry-category ${type==='order'?'purchase':'split'}">${type==='order'?'代購':'分攤'}</span>
        <span class="entry-date">${esc(dateLabel)}</span><span class="entry-name">${esc(title)}</span>
        <span class="entry-person">${esc(unidentified)}</span>
        <span class="entry-amount">${esc(mainAmount)}<small>${esc(subAmount)}</small></span>
        <span class="entry-chevron" aria-hidden="true">${opened?'−':'＋'}</span>
      </button></div><div class="entry-details" id="${detailId}" ${opened?'':'hidden'}>${detail}</div></div>`;
  }
  let visibleEntries=[];
  function renderSelection() {
    const chosen=visibleEntries.filter(entry=>selected.has(entryKey(entry.type,entry.row)));
    const incoming=round2(chosen.reduce((sum,e)=>sum+e.settlement.incoming,0));
    const outgoing=round2(chosen.reduce((sum,e)=>sum+e.settlement.outgoing,0));
    const difference=round2(incoming-outgoing);
    const unknown=chosen.filter(e=>e.unknown).length;
    const unknownPaid=chosen.filter(e=>e.settlement.missingPaid).length;
    const actions=chosen.filter(e=>e.settlement.actionable).length;
    const people=new Set(chosen.flatMap(e=>friendFilter?[friendFilter]:e.people));
    const singlePerson=people.size===1?[...people][0]:null;
    const resultLabel=difference>0?(singlePerson?'相抵後應向 '+esc(singlePerson)+' 收':'相抵後合計應收'):difference<0?(singlePerson?'相抵後應付給 '+esc(singlePerson):'相抵後合計應付'):'相抵後金額';
    $('selectionTotal').innerHTML=`<div class="selection-heading">已勾選 ${chosen.length} 筆</div>
      <div class="selection-figures"><span class="selection-result">${resultLabel} <strong>${money2(Math.abs(difference))}</strong></span><span class="selection-breakdown">應收 ${money2(incoming)} − 應付 ${money2(outgoing)}</span></div>
      <div class="selection-note">本次銷帳金額已扣除已知實收或已付，代購每次只處理目前階段。${unknown?' '+unknown+' 筆代購運費待確認，尚未計入。':''}${unknownPaid?' '+unknownPaid+' 筆實收尚未填寫，銷帳將視為該階段全額收清。':''}${friendFilter?' 目前只計入 '+esc(friendFilter)+' 的份額。':''}${people.size>1?' 此為跨朋友合計。':''}</div>
      <button type="button" id="settleSelected" class="btn primary settle-button" ${actions?'':'disabled'}>已銷帳</button>`;
    const all=$('selectAll');
    if(all){all.disabled=visibleEntries.length===0;all.checked=visibleEntries.length>0&&chosen.length===visibleEntries.length;all.indeterminate=chosen.length>0&&chosen.length<visibleEntries.length;}
  }
  function render() {
    for(const [id,filter] of [['navAll','all'],['navOrders','orders'],['navSplits','splits']]) {
      $(id).classList.toggle('active',view===filter);
      $(id).setAttribute('aria-pressed',String(view===filter));
    }
    const names=[...new Set([...state.friends.map(f=>f.name),...state.orders.map(o=>o.customer),...state.splits.flatMap(s=>s.direction==='payable'?[s.counterparty]:s.participants.map(p=>p.name))].filter(Boolean))].sort((a,b)=>a.localeCompare(b,'zh-Hant'));
    if(friendFilter&&!names.includes(friendFilter)) friendFilter='';
    $('friendFilter').innerHTML='<option value="">全部朋友</option>'+names.map(name=>`<option value="${esc(name)}">${esc(name)}</option>`).join('');
    $('friendFilter').value=friendFilter;
    const dueOrders=state.orders.filter(o=>!friendFilter||o.customer===friendFilter).reduce((sum,o)=>sum+orderOwed(o).reduce((t,x)=>t+(x==null?0:Math.max(0,x)),0),0);
    const dueSplits=state.splits.reduce((sum,s)=>sum+(s.direction==='payable'?0:s.participants.filter(p=>!friendFilter||p.name===friendFilter).reduce((t,p)=>t+Math.max(0,Number(p.share)-Number(p.paid)),0)),0);
    const payables=state.splits.reduce((sum,s)=>sum+(s.direction==='payable'&&(!friendFilter||s.counterparty===friendFilter)?Math.max(0,Number(s.amount)-Number(s.paid)):0),0);
    $('statDue').textContent=amount(dueOrders+dueSplits);
    $('statOrders').textContent=amount(dueOrders);
    $('statSplit').textContent=amount(dueSplits);
    $('statPayable').textContent=amount(round2(payables));
    const q=$('search').value.trim().toLowerCase();
    const orders=state.orders.filter(o=>[o.customer,o.notes,...o.items.map(i=>i.product)].some(v=>v.toLowerCase().includes(q)));
    const splits=state.splits.filter(s=>[s.title,s.notes,s.counterparty||'',...(s.participants||[]).map(p=>p.name)].some(v=>v.toLowerCase().includes(q)));
    visibleEntries=[...(view==='splits'?[]:orders.map(o=>entryInfo('order',o))),...(view==='orders'?[]:splits.map(s=>entryInfo('split',s)))].filter(entry=>!friendFilter||entry.people.includes(friendFilter)).sort((a,b)=>b.date.localeCompare(a.date));
    const visibleKeys=new Set(visibleEntries.map(e=>entryKey(e.type,e.row)));
    for(const key of selected) if(!visibleKeys.has(key)) selected.delete(key);
    for(const key of expanded) if(!visibleKeys.has(key)) expanded.delete(key);
    $('recordList').innerHTML=visibleEntries.map(entryMarkup).join('');
    $('emptyMessage').hidden=visibleEntries.length>0;
    $('emptyMessage').textContent=q||friendFilter?'找不到符合的紀錄，試試其他條件。':'還沒有紀錄，可以從上方新增代購或分攤。';
    renderSelection();
    if(!storageAvailable) toast('無法讀取雲端帳本，請檢查網路後重新整理。');
  }
  function orderCard(o) {
    const [a,b]=orderOwed(o), ship=shippingDue(o);
    const firstDone=a!==null && a<=0;
    const shippingDone=ship!==null && (ship===0 || b!==null && b<=0);
    const weightKnown=o.shippingWeight!=='' && o.shippingWeight!=null;
    const shipAction=ship===null?'待填運費':!firstDone?'請先銷帳首次款':shippingDone?(ship===0?'免運':'已銷帳'):'二補銷帳';
    const weightInput=`<div class="shipping-entry"><label class="shipping-weight"><span>重量（公斤）</span><input type="number" min="0" step="any" inputmode="decimal" placeholder="輸入公斤數" value="${esc(weightKnown?o.shippingWeight:'')}" aria-label="${esc(o.customer)}的二補重量（公斤）" ${firstDone?'':'disabled'}></label><button type="button" class="shipping-confirm" data-save-weight="${esc(o.id)}" ${firstDone?'':'disabled'}>確定</button></div><small class="shipping-hint">${firstDone?'每公斤 ¥11，輸入 0 為免運。':'首次款銷帳後可填寫重量。'}</small><small class="shipping-error" role="status" aria-live="polite" hidden></small>`;
    return `<article class="card record-card"><div class="record-head"><div><div class="eyebrow">代購客戶</div><h3>${friendAvatar(o.customer)} ${esc(o.customer)}</h3></div><span class="pill">${status(o)}</span></div><div class="participant-summary">${o.items.map(i=>`<div><span><b>${esc(i.product)}</b> · ${esc(i.quantity)} 件<br><small>下單 ${esc(i.orderDate||'—')}　出貨 ${esc(i.shippedDate||'—')}　到倉 ${esc(i.arrivedDate||'—')}</small></span><span>¥${rmb(i.unitPrice)} × ${esc(i.quantity)} × ${esc(i.discount)}% ＝ ¥${rmb(itemTotal(i))}</span></div>`).join('')}</div><div class="payment-grid"><div class="payment-stage${firstDone?' is-paid':''}"><span class="muted">首次應收</span><strong>${amount(firstDue(o))}</strong><small>${firstDone?'已銷帳':balanceLabel(a)} · ${paidText(o.paid)}</small><button type="button" class="stage-settle" data-settle-stage="first" data-id="${esc(o.id)}" ${firstDone?'disabled':''}>${firstDone?'已銷帳':'首次款銷帳'}</button></div><div class="payment-stage${shippingDone?' is-paid':''}"><span class="muted">二補應收</span>${weightInput}<strong>${ship==null?'待確認':amount(ship)}</strong>${weightKnown?`<small>重量 ${esc(o.shippingWeight)} 公斤 × ¥11 × 匯率 ${esc(o.shippingRate===''||o.shippingRate==null?o.rate:o.shippingRate)}</small>`:''}<small>${ship==null?'運費尚未填寫':ship===0?(o.shippingPaid===''||o.shippingPaid==null||Number(o.shippingPaid)===0?'免運 · 無須收款':`免運 · ${paidText(o.shippingPaid)} · 多收 ${amount(o.shippingPaid)}`):`${b!==null&&b<0?balanceLabel(b):shippingDone?'已銷帳':balanceLabel(b)} · ${paidText(o.shippingPaid)}`}</small><button type="button" class="stage-settle" data-settle-stage="shipping" data-id="${esc(o.id)}" ${ship==null||!firstDone||shippingDone?'disabled':''}>${shipAction}</button></div></div><div class="record-foot"><span class="muted">折後商品 ¥${rmb(goodsTotal(o))} × ${esc(o.rate)} ＋ 代購費 ${amount(o.fee)}（每單一次）</span><div class="record-actions"><button class="text-btn" data-action="edit" data-type="order" data-id="${esc(o.id)}">編輯</button><button class="text-btn danger" data-action="delete" data-type="order" data-id="${esc(o.id)}">刪除</button></div></div>${o.notes?`<p class="notes">${esc(o.notes)}</p>`:''}</article>`;
  }
  function splitCard(s) {
    if(s.direction==='payable') {
      const remaining=round2(s.amount-s.paid);
      const label=remaining>0?`尚需付 ${amount(remaining)}`:remaining<0?`多付 ${amount(-remaining)}`:'已付清';
      return `<article class="card record-card"><div class="record-head"><div><div class="eyebrow">${esc(s.date)} · 我欠朋友</div><h3>${esc(s.title)}</h3></div><span class="pill">${remaining>0?'待付款':remaining===0?'已付清':'多付款'}</span></div><div class="participant-summary"><div><span>${friendAvatar(s.counterparty)} ${esc(s.counterparty)}</span><span>應付 ${amount(s.amount)} · 已付 ${amount(s.paid)} · <b>${label}</b></span></div></div><div class="record-foot"><span class="muted">我尚需付 ${amount(Math.max(0,remaining))}</span><div class="record-actions"><button class="text-btn" data-action="edit" data-type="split" data-id="${esc(s.id)}">編輯</button><button class="text-btn danger" data-action="delete" data-type="split" data-id="${esc(s.id)}">刪除</button></div></div>${s.notes?`<p class="notes">${esc(s.notes)}</p>`:''}</article>`;
    }
    return `<article class="card record-card"><div class="record-head"><div><div class="eyebrow">${esc(s.date)}</div><h3>${esc(s.title)}</h3></div><span class="pill">${s.participants.every(p=>round2(p.share-p.paid)<=0)?'已收清':'待收款'}</span></div><div class="details"><span>代墊總額 ${amount(s.total)}</span><span>自己分攤 ${amount(s.selfShare)}</span></div><div class="participant-summary">${s.participants.map(p=>`<div><span>${friendAvatar(p.name)} ${esc(p.name)}</span><span>分攤 ${amount(p.share)} · 已收 ${amount(p.paid)} · <b>${balanceLabel(round2(p.share-p.paid))}</b></span></div>`).join('')}</div><div class="record-foot"><span class="muted">朋友尚欠合計 ${amount(round2(s.participants.reduce((t,p)=>t+Math.max(0,round2(p.share-p.paid)),0)))}</span><div class="record-actions"><button class="text-btn" data-action="edit" data-type="split" data-id="${esc(s.id)}">編輯</button><button class="text-btn danger" data-action="delete" data-type="split" data-id="${esc(s.id)}">刪除</button></div></div>${s.notes?`<p class="notes">${esc(s.notes)}</p>`:''}</article>`;
  }
  function field(label,name,value='',opts={}) {
    const {type='text',required=false,min,step,placeholder='',hint='',list=''}=opts;
    return `<label class="field"><span>${label}${required?' <em>*</em>':''}</span><input name="${name}" type="${type}" value="${esc(value)}" ${required?'required':''} ${min!==undefined?`min="${min}"`:''} ${step!==undefined?`step="${step}"`:''} placeholder="${esc(placeholder)}" ${list?`list="${esc(list)}"`:''}>${hint?`<small>${hint}</small>`:''}</label>`;
  }
  function dialogOpen(markup) { $('dialogBody').innerHTML=markup; $('dialog').showModal(); }
  function buttons() { return `<div class="form-error" role="alert" hidden></div><div class="form-actions"><button type="button" class="btn secondary" data-close>取消</button><button type="submit" class="btn primary">儲存紀錄</button></div>`; }
  function itemRow(item={product:'',quantity:1,unitPrice:'',discount:100,orderDate:dateToday(),shippedDate:'',arrivedDate:''}) {
    return `<div class="item-row"><div class="form-section-row"><h3>商品明細</h3><button type="button" class="text-btn danger remove-item">移除商品</button></div><div class="grid">${field('商品名稱','itemProduct',item.product,{required:true})}${field('數量','itemQuantity',item.quantity,{type:'number',required:true,min:1,step:1})}${field('原單價（人民幣）','itemPrice',item.unitPrice,{type:'number',required:true,min:0,step:'0.01'})}${field('折扣後比例（%）','itemDiscount',item.discount,{type:'number',required:true,min:0,step:'0.01',hint:'例如 85 代表 8.5 折；無折扣填 100。'})}${field('下單日期','itemOrderDate',item.orderDate,{type:'date'})}${field('淘寶出貨日期','itemShippedDate',item.shippedDate,{type:'date'})}${field('到倉日期','itemArrivedDate',item.arrivedDate,{type:'date'})}</div><p class="item-subtotal muted"></p></div>`;
  }
  function openOrder(original) {
    const o=original||{customer:'',items:[{product:'',quantity:1,unitPrice:'',discount:100,orderDate:dateToday(),shippedDate:'',arrivedDate:''}],rate:'',fee:10,paid:'',shipping:'',shippingRate:'',shippingPaid:'',notes:''};
    const legacyShipping=original && (o.shippingWeight==='' || o.shippingWeight==null) && o.shipping!=='' && o.shipping!=null;
    dialogOpen(`<form id="orderForm"><div class="dialog-heading"><div><p class="eyebrow">TAOBAO ORDER</p><h2>${original?'編輯':'新增'}代購</h2><p class="muted">一位客戶一筆訂單，可加入多項商品。代購費每單收一次。</p></div><button type="button" class="icon-btn" data-close aria-label="關閉">×</button></div><div class="grid">${field('客戶名稱','customer',o.customer,{required:true,list:'friendsList',hint:'可選擇常用朋友，或直接輸入。'})}${field('匯率（1 人民幣＝台幣）','rate',o.rate,{type:'number',required:true,min:'0.000001',step:'any',placeholder:'例如 4.5'})}</div>${friendOptions()}<div id="orderItems">${o.items.map(itemRow).join('')}</div><button type="button" class="text-btn add-item" id="addItem">＋ 新增商品</button><p class="order-total" aria-live="polite"></p><h3 class="form-section">首次收款</h3><div class="grid">${field('代購費（台幣）','fee',o.fee,{type:'number',required:true,min:0,step:'0.01'})}${field('首次已收（台幣）','paid',o.paid,{type:'number',min:0,step:'0.01',hint:'未知留空；確認尚未收款請填 0。'})}</div><h3 class="form-section">到倉後二補</h3><div class="grid">${field('運費重量（公斤）','shippingWeight',o.shippingWeight??'',{type:'number',min:0,step:'any',hint:'每公斤人民幣 11 元；未知留空，免運填 0。'})}${legacyShipping?field('舊紀錄運費（人民幣）','shipping',o.shipping,{type:'number',min:0,step:'any',hint:'保留先前輸入的運費；填入重量後改以重量計算。'}):''}${field('運費匯率','shippingRate',o.shippingRate,{type:'number',min:'0.000001',step:'any',hint:'留空則沿用商品匯率。'})}${field('二補已收（台幣）','shippingPaid',o.shippingPaid,{type:'number',min:0,step:'0.01',hint:'未知留空；確認尚未收款請填 0。'})}${field('備註','notes',o.notes)}</div><p class="order-total shipping-total" aria-live="polite"></p>${buttons()}</form>`);
    const form=$('orderForm'), items=$('orderItems');
    const shippingHeading=[...form.querySelectorAll('h3')].find(node=>node.textContent==='到倉後二補');
    if(shippingHeading){const notice=document.createElement('p');notice.className='muted';notice.textContent='請先將首款銷帳；運費確定後再填寫，二補需另外銷帳。';shippingHeading.after(notice);}
    const update=()=>{let sum=0,complete=true; for(const row of items.querySelectorAll('.item-row')){const qty=row.querySelector('[name=itemQuantity]').value, price=row.querySelector('[name=itemPrice]').value, discount=row.querySelector('[name=itemDiscount]').value;const node=row.querySelector('.item-subtotal');if(qty===''||price===''||discount===''){node.textContent='填寫數量、單價及折扣後顯示小計';complete=false;continue;}const sub=Number(qty)*Number(price)*Number(discount)/100;sum+=sub;node.textContent=`折後商品小計：¥${rmb(sub)}`;}const rate=form.elements.rate.value, fee=form.elements.fee.value;form.querySelector('.order-total').textContent=complete&&rate!==''&&fee!==''?`折後合計 ¥${rmb(sum)} × ${rate} ＋ 代購費 ${amount(fee)} ＝ 首次應收 ${amount(round2(sum*Number(rate)+Number(fee)))}`:'填入商品明細、匯率和代購費後顯示首次應收。';const weight=form.elements.shippingWeight.value,legacy=form.elements.shipping?.value??'',freight=weight!==''?Number(weight)*11:legacy!==''?Number(legacy):null,shipRate=form.elements.shippingRate.value||rate;const preview=form.querySelector('.shipping-total');if(freight===null)preview.textContent='填入重量後自動計算二補。';else if(!Number.isFinite(freight)||freight<0||shipRate===''||!Number.isFinite(Number(shipRate))||Number(shipRate)<=0)preview.textContent='請填入有效的重量及匯率。';else preview.textContent=weight!==''?`${weight} 公斤 × ¥11 × ${shipRate} ＝ 二補應收 ${amount(shippingAmount(weight,11,shipRate))}`:`舊紀錄運費 ¥${rmb(freight)} × ${shipRate} ＝ 二補應收 ${amount(shippingAmount(freight,shipRate))}`;};
    form.addEventListener('input',update);
    form.addEventListener('click',e=>{if(e.target.closest('#addItem')){items.insertAdjacentHTML('beforeend',itemRow());update();}if(e.target.closest('.remove-item')){if(items.children.length<=1){toast('請至少保留一項商品');return;}e.target.closest('.item-row').remove();update();}});
    form.addEventListener('submit',async e=>{e.preventDefault(); const v=Object.fromEntries(new FormData(form)); const error=form.querySelector('.form-error');
      const allItems=[...items.querySelectorAll('.item-row')].map(row=>({product:row.querySelector('[name=itemProduct]').value.trim(),quantity:Number(row.querySelector('[name=itemQuantity]').value),unitPrice:Number(row.querySelector('[name=itemPrice]').value),discount:Number(row.querySelector('[name=itemDiscount]').value),orderDate:row.querySelector('[name=itemOrderDate]').value,shippedDate:row.querySelector('[name=itemShippedDate]').value,arrivedDate:row.querySelector('[name=itemArrivedDate]').value}));
      if(!v.customer.trim() || allItems.some(i=>!i.product)){error.textContent='請填寫客戶名稱及每項商品的名稱。';error.hidden=false;return;}
      if(allItems.some(i=>i.discount>100)){error.textContent='折扣後比例不可超過 100%。';error.hidden=false;return;}
      if(allItems.some(i=>(i.shippedDate && i.orderDate && i.shippedDate<i.orderDate) || (i.arrivedDate && (!i.shippedDate || i.arrivedDate<i.shippedDate)))) {error.textContent='請確認每項商品的日期順序：下單、淘寶出貨、到倉。到倉前請先填出貨日期。';error.hidden=false;return;}
      const freight=v.shippingWeight!=='' ? Number(v.shippingWeight)*11 : (v.shipping??'');
      if(freight!=='' && (!Number.isFinite(Number(freight)) || Number(freight)<0 || !Number.isFinite(Number(freight)*Number(v.shippingRate||v.rate)))) {error.textContent='請填入有效的重量及匯率。';error.hidden=false;return;}
      if(freight==='' && Number(v.shippingPaid)>0) {error.textContent='請先填入大陸運費，再記錄二補收款。';error.hidden=false;return;}
      const row={id:original?.id||newId(),customer:v.customer.trim(),items:allItems,rate:Number(v.rate),fee:Number(v.fee),paid:v.paid===''?'':Number(v.paid),shipping:freight===''?'':Number(freight),shippingWeight:v.shippingWeight===''?'':Number(v.shippingWeight),shippingRate:v.shippingRate===''?'':Number(v.shippingRate),shippingPaid:v.shippingPaid===''?'':Number(v.shippingPaid),notes:v.notes.trim()};
      const next={...state,orders:original?state.orders.map(x=>x.id===original.id?row:x):[row,...state.orders]};
      if(await commit(next)){$('dialog').close();render();toast('代購紀錄已儲存');}
    }); update();
  }

  function participantRow(p={name:'',share:'',paid:0}) { return `<div class="participant-row">${field('朋友姓名','personName',p.name,{required:true,list:'friendsList'})}${field('分攤（台幣）','personShare',p.share,{type:'number',min:0,step:'0.01',required:true})}${field('已收（台幣）','personPaid',p.paid,{type:'number',min:0,step:'0.01',required:true})}<button type="button" class="text-btn danger remove-person" aria-label="移除此朋友">移除</button></div>`; }
  function chooseSplit() {
    dialogOpen(`<div class="dialog-heading"><div><p class="eyebrow">SHARED EXPENSE</p><h2>新增分攤</h2><p class="muted">選擇這筆費用的付款方向。</p></div><button type="button" class="icon-btn" data-close aria-label="關閉">×</button></div><div class="grid" style="margin-top:20px"><button type="button" class="btn" id="chooseReceivable">我先代墊，朋友要給我</button><button type="button" class="btn" id="choosePayable">朋友先代墊，我要給朋友</button></div>`);
    $('chooseReceivable').addEventListener('click',()=>{$('dialog').close();openSplit();});
    $('choosePayable').addEventListener('click',()=>{$('dialog').close();openPayable();});
  }
  function openPayable(original) {
    const s=original||{title:'',date:dateToday(),counterparty:'',amount:'',paid:0,notes:''};
    dialogOpen(`<form id="payableForm"><div class="dialog-heading"><div><p class="eyebrow">SHARED EXPENSE</p><h2>${original?'編輯':'新增'}我欠朋友</h2><p class="muted">朋友先代墊，記錄你要給對方的金額。</p></div><button type="button" class="icon-btn" data-close aria-label="關閉">×</button></div><div class="grid">${field('費用名稱','title',s.title,{required:true,placeholder:'例如 晚餐'})}${field('付款日期','date',s.date,{type:'date',required:true})}${field('朋友姓名','counterparty',s.counterparty,{required:true,list:'friendsList'})}${field('我應付（台幣）','amount',s.amount,{type:'number',required:true,min:0,step:'0.01'})}${field('我已付（台幣）','paid',s.paid,{type:'number',required:true,min:0,step:'0.01'})}${field('備註','notes',s.notes)}</div>${friendOptions()}${buttons()}</form>`);
    const form=$('payableForm');
    form.addEventListener('submit',async e=>{e.preventDefault();const data=Object.fromEntries(new FormData(form));const error=form.querySelector('.form-error');if(!data.title.trim()||!data.counterparty.trim()){error.textContent='請填寫費用名稱與朋友姓名。';error.hidden=false;return;}const row={id:original?.id||newId(),direction:'payable',title:data.title.trim(),date:data.date,counterparty:data.counterparty.trim(),amount:Number(data.amount),paid:Number(data.paid),notes:data.notes.trim()};const next={...state,splits:original?state.splits.map(x=>x.id===original.id?row:x):[row,...state.splits]};if(await commit(next)){$('dialog').close();render();toast('付款紀錄已儲存');}});
  }
  function openSplit(original) {
    const s=original||{title:'',date:dateToday(),total:'',selfShare:'',participants:[{name:'',share:'',paid:0}],notes:''};
    dialogOpen(`<form id="splitForm"><div class="dialog-heading"><div><p class="eyebrow">SHARED EXPENSE</p><h2>${original?'編輯':'新增'}分攤</h2><p class="muted">記錄你先付款的費用，以及每位朋友應付的金額。</p></div><button type="button" class="icon-btn" data-close aria-label="關閉">×</button></div><div class="grid">${field('費用名稱','title',s.title,{required:true,placeholder:'例如 聚餐、車資'})}${field('付款日期','date',s.date,{type:'date',required:true})}${field('代墊總額（台幣）','total',s.total,{type:'number',required:true,min:0,step:'0.01'})}${field('自己分攤（台幣）','selfShare',s.selfShare,{type:'number',required:true,min:0,step:'0.01'})}</div><div class="form-section-row"><div><h3>朋友分攤</h3><p class="muted">自己不算在朋友待收中；每位朋友可分次付款。</p></div><button type="button" class="btn secondary" id="equalSplit">平均分攤</button></div>${friendOptions()}<div id="participants">${s.participants.map(participantRow).join('')}</div><button type="button" class="text-btn add-person" id="addPerson">＋ 新增朋友</button><p class="split-check" aria-live="polite"></p><div class="grid">${field('備註','notes',s.notes)}</div>${buttons()}</form>`);
    const form=$('splitForm'), people=$('participants');
    const update=()=>{const total=form.elements.total.value, self=form.elements.selfShare.value; const shares=[...people.querySelectorAll('[name=personShare]')].map(x=>x.value); const check=form.querySelector('.split-check'); if(total===''||self===''||shares.some(x=>x==='')){check.textContent='填入總額與每人分攤後，會檢查是否相符。';return;} const diff=round2(Number(total)-Number(self)-shares.reduce((a,b)=>a+Number(b),0));check.textContent=diff===0?'分攤總額相符':`分攤與總額相差 ${amount(Math.abs(diff))}（${diff>0?'尚未分配':'分配超過'}）`;};
    form.addEventListener('input',update); form.addEventListener('click',e=>{
      if(e.target.closest('#addPerson')) {people.insertAdjacentHTML('beforeend',participantRow());update();}
      if(e.target.closest('.remove-person')) {if(people.children.length<=1){toast('請至少保留一位朋友');return;}e.target.closest('.participant-row').remove();update();}
      if(e.target.closest('#equalSplit')) {const total=Number(form.elements.total.value);if(form.elements.total.value==='' || !Number.isFinite(total) || total<0){toast('請先填入代墊總額');return;}const cents=Math.round(total*100),fields=[form.elements.selfShare,...people.querySelectorAll('[name=personShare]')];const base=Math.floor(cents/fields.length),extra=cents%fields.length;fields.forEach((x,i)=>x.value=(base+(i<extra?1:0))/100);update();}
    });
    form.addEventListener('submit',async e=>{e.preventDefault();const data=Object.fromEntries(new FormData(form));const participants=[...people.querySelectorAll('.participant-row')].map(row=>({name:row.querySelector('[name=personName]').value.trim(),share:Number(row.querySelector('[name=personShare]').value),paid:Number(row.querySelector('[name=personPaid]').value)}));const error=form.querySelector('.form-error');
      if(!data.title.trim()||participants.some(p=>!p.name)){error.textContent='請填寫費用名稱及每位朋友的姓名。';error.hidden=false;return;}
      const sum=Number(data.selfShare)+participants.reduce((t,p)=>t+p.share,0);if(round2(sum)!==Number(data.total)){error.textContent='自己和每位朋友的分攤金額加總，必須等於代墊總額。';error.hidden=false;return;}
      const row={id:original?.id||newId(),title:data.title.trim(),date:data.date,total:Number(data.total),selfShare:Number(data.selfShare),participants,notes:data.notes.trim()};const next={...state,splits:original?state.splits.map(x=>x.id===original.id?row:x):[row,...state.splits]};if(await commit(next)){$('dialog').close();render();toast('分攤紀錄已儲存');}
    }); update();
  }
  function friendRow(f={name:'',color:'#613DAA',icon:'dot'}) {
    const option=(value,label)=>`<option value="${value}" ${f.icon===value?'selected':''}>${label}</option>`;
    return `<div class="friend-row participant-row">${field('朋友名稱','friendName',f.name,{required:true})}${field('背景顏色','friendColor',f.color,{type:'color',required:true})}<label class="field"><span>圖示</span><select name="friendIcon">${option('butterfly','🦋 蝴蝶')}${option('penguin','🐧 企鵝')}${option('dot','● 圓點')}</select></label><button type="button" class="text-btn danger remove-friend">移除</button></div>`;
  }
  function manageFriends() {
    dialogOpen(`<form id="friendsForm"><div class="dialog-heading"><div><p class="eyebrow">FRIENDS</p><h2>朋友設定</h2><p class="muted">在代購與分攤時快速選取，也能直接填寫其他名稱。修改名單不會更動既有紀錄的姓名。</p></div><button type="button" class="icon-btn" data-close aria-label="關閉">×</button></div><div id="friendRows">${state.friends.map(friendRow).join('')}</div><button type="button" id="addFriend" class="text-btn">＋ 新增朋友</button>${buttons()}</form>`);
    const form=$('friendsForm'),rows=$('friendRows');
    form.addEventListener('click',e=>{if(e.target.closest('#addFriend')) rows.insertAdjacentHTML('beforeend',friendRow());if(e.target.closest('.remove-friend'))e.target.closest('.friend-row').remove();});
    form.addEventListener('submit',async e=>{e.preventDefault();const friends=[...rows.querySelectorAll('.friend-row')].map(r=>({name:r.querySelector('[name=friendName]').value.trim(),color:r.querySelector('[name=friendColor]').value,icon:r.querySelector('[name=friendIcon]').value}));const error=form.querySelector('.form-error');if(friends.some(f=>!f.name) || new Set(friends.map(f=>f.name)).size!==friends.length){error.textContent='朋友名稱不得空白或重複。';error.hidden=false;return;}if(await commit({...state,friends})){$('dialog').close();render();toast('朋友設定已儲存');}});
  }
  $('manageFriends').addEventListener('click',manageFriends);
  for(const [id,filter] of [['navAll','all'],['navOrders','orders'],['navSplits','splits']]) $(id).addEventListener('click',()=>{view=filter;selected.clear();render();});
  $('search').addEventListener('input',()=>{selected.clear();render();});
  $('friendFilter').addEventListener('change',e=>{friendFilter=e.target.value;selected.clear();expanded.clear();render();});
  $('addOrderButton').addEventListener('click',()=>openOrder());
  $('addSplitButton').addEventListener('click',()=>chooseSplit());
  $('selectAll').addEventListener('change',e=>{
    if(e.target.checked) for(const entry of visibleEntries) selected.add(entryKey(entry.type,entry.row));
    else for(const entry of visibleEntries) selected.delete(entryKey(entry.type,entry.row));
    render();
  });
  $('selectionTotal').addEventListener('click',async e=>{
    if(!e.target.closest('#settleSelected')) return;
    const chosen=visibleEntries.filter(entry=>selected.has(entryKey(entry.type,entry.row))&&entry.settlement.actionable);
    if(!chosen.length) return;
    const chosenByKey=new Map(chosen.map(entry=>[entryKey(entry.type,entry.row),entry.settlement.kind]));
    const orders=state.orders.map(row=>{
      const kind=chosenByKey.get(entryKey('order',row));
      if(kind==='first') return {...row,paid:Math.max(Number(row.paid||0),firstDue(row))};
      if(kind==='shipping') return {...row,shippingPaid:Math.max(Number(row.shippingPaid||0),shippingDue(row))};
      return row;
    });
    const splits=state.splits.map(row=>{
      const kind=chosenByKey.get(entryKey('split',row));
      if(kind==='payable') return {...row,paid:Math.max(Number(row.paid),Number(row.amount))};
      if(kind==='receivable') return {...row,participants:row.participants.map(p=>!friendFilter||p.name===friendFilter?{...p,paid:Math.max(Number(p.paid),Number(p.share))}:p)};
      return row;
    });
    if(await commit({...state,orders,splits})){selected.clear();render();toast(`已銷帳 ${chosen.length} 筆；代購二補請於運費確定後另行銷帳。`);}
  });
  $('recordList').addEventListener('change',e=>{
    const input=e.target.closest('[data-select]');if(!input)return;
    if(input.checked)selected.add(input.dataset.select);else selected.delete(input.dataset.select);
    renderSelection();
  });
  $('recordList').addEventListener('input',e=>{
    if(e.target.matches('.shipping-weight input')){const error=e.target.closest('.payment-stage')?.querySelector('.shipping-error');if(error)error.hidden=true;}
  });
  $('recordList').addEventListener('keydown',e=>{
    if(e.key==='Enter' && e.target.matches('.shipping-weight input')){e.preventDefault();e.target.closest('.shipping-entry')?.querySelector('[data-save-weight]')?.click();}
  });
  $('recordList').addEventListener('click',async e=>{
    const weightButton=e.target.closest('[data-save-weight]');
    if(weightButton){
      const row=state.orders.find(x=>x.id===weightButton.dataset.saveWeight);
      const stage=weightButton.closest('.payment-stage'), input=stage?.querySelector('.shipping-weight input'), error=stage?.querySelector('.shipping-error');
      if(!row || !input || !error || weightButton.disabled)return;
      const [firstBalance]=orderOwed(row);
      if(firstBalance===null || firstBalance>0)return;
      const raw=input.value.trim(), weight=Number(raw), rate=Number(row.shippingRate===''||row.shippingRate==null?row.rate:row.shippingRate), freight=weight*11, due=freight*rate;
      if(raw==='' || input.validity.badInput || !input.validity.valid || !Number.isFinite(weight) || weight<0 || !Number.isFinite(freight) || !Number.isFinite(due) || !Number.isFinite(round2(due)) || !Number.isFinite(rate) || rate<=0){
        error.textContent='請輸入有效的非負公斤數；免運請填 0。';error.hidden=false;input.focus();return;
      }
      const oldDue=shippingDue(row), nextDue=shippingAmount(weight,11,rate);
      const legacy=row.shipping!==''&&row.shipping!=null&&(row.shippingWeight===''||row.shippingWeight==null);
      if(oldDue!==null && oldDue!==nextDue && (legacy || Number(row.shippingPaid||0)>0) && !confirm(`這筆二補原為 ${amount(oldDue)}，將改為 ${amount(nextDue)}。已收金額會保留並重新計算餘額。確定更新嗎？`))return;
      const updated={...row,shippingWeight:weight,shipping:freight};
      if(await commit({...state,orders:state.orders.map(x=>x.id===row.id?updated:x)})){render();toast('已依重量計算二補，請在收款後另行銷帳。');}
      return;
    }
    const stageButton=e.target.closest('[data-settle-stage]');
    if(stageButton){
      const row=state.orders.find(x=>x.id===stageButton.dataset.id);
      if(!row || stageButton.disabled)return;
      const stage=stageButton.dataset.settleStage, current=settlement('order',row);
      if(stage!==current.kind)return;
      const updated=stage==='first'?{...row,paid:Math.max(Number(row.paid||0),firstDue(row))}:{...row,shippingPaid:Math.max(Number(row.shippingPaid||0),shippingDue(row))};
      if(await commit({...state,orders:state.orders.map(x=>x.id===row.id?updated:x)})){render();toast(stage==='first'?'首次款已銷帳，已記錄實收金額。':'二補已銷帳，已記錄實收金額。');}
      return;
    }
    const button=e.target.closest('[data-expand]');if(!button)return;
    const key=button.dataset.expand,detail=document.getElementById(button.getAttribute('aria-controls')),open=button.getAttribute('aria-expanded')!=='true';
    button.setAttribute('aria-expanded',String(open));detail.hidden=!open;button.querySelector('.entry-chevron').textContent=open?'−':'＋';
    if(open)expanded.add(key);else expanded.delete(key);
  });
  $('dialog').addEventListener('click',e=>{if(e.target.closest('[data-close]')) $('dialog').close();});
  document.addEventListener('click',async e=>{const button=e.target.closest('[data-action]');if(!button)return;const collection=button.dataset.type==='order'?'orders':'splits';const row=state[collection].find(x=>x.id===button.dataset.id);if(!row)return;if(button.dataset.action==='edit') return collection==='orders'?openOrder(row):row.direction==='payable'?openPayable(row):openSplit(row);if(button.dataset.action==='delete' && confirm('確定要刪除這筆紀錄嗎？此操作無法復原。')) {const next={...state,[collection]:state[collection].filter(x=>x.id!==row.id)};if(await commit(next)){render();toast('紀錄已刪除');}}});
  $('backupExport').addEventListener('click',()=>{const blob=new Blob([JSON.stringify({...state,exportedAt:new Date().toISOString()},null,2)],{type:'application/json'});const link=document.createElement('a');link.href=URL.createObjectURL(blob);link.download=`代購分攤備份-${dateToday()}.json`;link.click();setTimeout(()=>URL.revokeObjectURL(link.href),1000);toast('備份檔已下載');});
  $('backupImport').addEventListener('change',async e=>{
    const input=e.target, file=input.files[0];
    if(!file)return;
    const uid=currentUid, token=generation, attempt=++importGeneration;
    const isCurrent=()=>!!uid && uid===currentUid && token===generation && attempt===importGeneration;
    try {
      const contents=await file.text();
      if(!isCurrent())return;
      const data=JSON.parse(contents);
      if(!validData(data))throw Error('invalid');
      const approved=confirm(`備份包含 ${data.orders.length} 筆代購、${data.splits.length} 筆分攤。還原會取代目前所有紀錄，確定繼續嗎？`);
      if(!approved || !isCurrent())return;
      if(await commit({version:1,orders:data.orders,splits:data.splits,friends:data.friends||defaults})){render();toast('備份已還原');}
    } catch(err) {
      if(isCurrent())alert('無法讀取此備份。請選擇由此網頁匯出的完整 JSON 檔。');
    } finally {
      if(attempt===importGeneration)input.value='';
    }
  });
  function clearPrivateView() {
    state=seed();currentUid=null;revision=0;saving=false;importGeneration++;$('backupImport').value='';selected.clear();expanded.clear();friendFilter='';view='all';
    if($('dialog').open) $('dialog').close();
    $('dialog').inert=false;$('dialogBody').replaceChildren();
    $('recordList').replaceChildren();$('selectionTotal').replaceChildren();
    $('friendFilter').replaceChildren();$('search').value='';$('accountName').textContent='';
    for(const id of ['statDue','statOrders','statSplit','statPayable']) $(id).textContent='NT$0';
    $('ledgerMain').hidden=true;$('ledgerHeader').hidden=true;$('ledgerMain').inert=false;$('ledgerHeader').inert=false;
    $('saveBusy').hidden=true;$('authGate').hidden=false;
  }
  async function setupCloud() {
    const config=window.LEDGER_FIREBASE_CONFIG;
    if(!config || !config.apiKey || !config.projectId || !config.authDomain || !config.appId) {
      $('authStatus').textContent='網站尚未完成安全登入設定。請由網站管理者完成 Firebase 設定後再使用。';
      return;
    }
    try {
      const {createCloud}=await import('./cloud.js?v=account-select');
      cloud=createCloud(config);
      $('signIn').addEventListener('click',async()=>{
        $('signIn').disabled=true;
        try { await cloud.signIn(); }
        catch(e) { $('authStatus').textContent='登入未完成，請確認彈出視窗與網路設定後再試。'; }
        finally { $('signIn').disabled=false; }
      });
      const doSignOut=async()=>{try{await cloud.signOut();}catch(e){alert('登出未完成，請檢查網路後重試。');}};
      $('signOut').addEventListener('click',doSignOut);
      $('gateSignOut').addEventListener('click',doSignOut);
      cloud.watch(async user=>{
        const token=++generation;
        clearPrivateView();
        $('signIn').hidden=true;$('gateSignOut').hidden=true;
        if(!user){$('authStatus').textContent='登入後，每個 Google 帳號只能使用自己的帳本。';$('signIn').hidden=false;return;}
        $('authStatus').textContent='正在安全讀取帳本…';$('gateSignOut').hidden=false;
        try {
          const saved=await cloud.load(user.uid);
          if(token!==generation) return;
          if(saved.data!==null && !validData(saved.data)) throw Error('invalid-cloud-data');
          state=saved.data===null?seed():{...saved.data,friends:saved.data.friends||defaults};
          revision=saved.revision;currentUid=user.uid;storageAvailable=true;
          $('accountName').textContent=user.email||'已登入';
          $('ledgerHeader').hidden=false;$('ledgerMain').hidden=false;$('authGate').hidden=true;
          render();
        } catch(e) {
          if(token!==generation) return;
          storageAvailable=false;
          $('authStatus').textContent='無法讀取雲端帳本，請檢查網路與網站設定後重新整理；目前沒有更動任何資料。';
        }
      });
    } catch(e) {
      $('authStatus').textContent='登入服務無法啟動，請檢查網路與網站設定。';
    }
  }
  setupCloud();
})();
