/* OBA Cookies — Phase 03C.2 customer-facing read-only pack builder.
   Deliberately separate from OBA_CART until atomic pack reservations and server-authoritative checkout are available. */
(() => {
  'use strict';
  const root=document.getElementById('giraffe-pack-builder');
  if(!root)return;
  const el=id=>document.getElementById(id);
  const api='https://api.ollysbakedassortments.com';
  const sizes=Object.assign(Object.create(null),{lil:null,tall:null,feast:null});
  let specialtySurchargeCents=null;
  const money=cents=>new Intl.NumberFormat('en-US',{style:'currency',currency:'USD'}).format(cents/100);
  const STORAGE_KEY='oba-giraffe-pack-draft-v1';
  const quantities=new Map();
  let menu=null;
  let size='lil';
  const isPublic=root.classList.contains('public-pack-panel');
  let publicChoice=null;
  function renderPublic(){
    if(!isPublic)return;
    const key=publicChoice||size, option=sizes[key]||{quantity:{lil:3,tall:6,feast:13}[key],baseCents:{lil:1000,tall:1800,feast:4000}[key]};
    const title={lil:'Lil Giraffe Pack',tall:'Tall Giraffe Pack',feast:'Giraffe Feast'}[key];
    el('pack-builder-title').textContent='Build Your '+title;
    const box=el('public-pack-box');box.replaceChildren();
    const chosen=menu?.products?.flatMap(p=>Array.from({length:quantities.get(p.productId)||0},()=>p))||[];
    for(let i=0;i<option.quantity;i++){const slot=document.createElement('span');slot.className='public-pack-slot';const product=chosen[i];slot.textContent=product?'🍪':'+';if(product){slot.classList.add('filled');slot.title=product.name;const path=product.imagePath;if(typeof path==='string'&&/^\/?images\/[a-zA-Z0-9_./-]+\.(?:jpg|jpeg|png|webp)$/i.test(path)&&!path.includes('..')){const img=document.createElement('img');img.src='/'+path.replace(/^\//,'');img.alt=product.name;img.addEventListener('error',()=>img.remove());slot.append(img);}}box.append(slot);}
    el('public-pack-capacity').textContent=`${selected()} of ${option.quantity} cookies selected · Base ${money(option.baseCents)}`;
  }
  root.addEventListener('oba-public-size',event=>{
    const key=event.detail;if(!isPublic||!Object.hasOwn(sizes,key)||requesting)return;
    if(key!==size&&selected()>0&&!confirm('Change pack size and clear your current selections?'))return;
    publicChoice=key;if(key!==size){size=key;quantities.clear();revision++;verified=null;result.hidden=true;}
    controls.hidden=!available()||!sizes[size]||totalStock()<sizes[size].quantity;
    if(available())status.textContent=controls.hidden?'Not enough cookies available for this pack size right now.':'Choose your cookies and check the current price before adding your pack.';
    root.dataset.selectedSize=key;render();
  });
  let requesting=false;
  let revision=0;
  let verified=null;
  const status=el('oba-pack-status'),controls=el('oba-pack-controls'),flavors=el('oba-pack-flavors');
  const quoteButton=el('oba-pack-quote'),result=el('oba-pack-quote-result');
  const saved=el('oba-pack-saved'),saveButton=el('oba-pack-save'),discardButton=el('oba-pack-discard');
  const batchButton=el('oba-pack-batch');
  const selected=()=>[...quantities.values()].reduce((sum,q)=>sum+q,0);
  const available=()=>menu?.products?.length>0;
  const stockOf=p=>Number.isInteger(p?.onlineAvailable)&&p.onlineAvailable>=0?p.onlineAvailable:0;
  const totalStock=()=>menu?.products?.reduce((n,p)=>n+stockOf(p),0)||0;
  function renderSizes(){
    root.querySelectorAll('input[name="oba-pack-size"]').forEach(input=>{
      const option=sizes[input.value];if(!option){input.disabled=true;return;}input.disabled=requesting||!available()||totalStock()<option.quantity;
      input.closest('label').querySelector('strong').textContent=`${option.quantity} · ${money(option.baseCents)}${available()&&totalStock()<option.quantity?' · Unavailable':''}`;
    });
  }
  function render(){
    renderSizes();
    renderPublic();
    if(!available()||!sizes[size])return;
    const required=sizes[size].quantity,count=selected();
    el('oba-pack-progress').textContent=`${count} / ${required} selected`;
    const specialty=menu.products.reduce((sum,p)=>sum+(p.classification==='specialty'?(quantities.get(p.productId)||0):0),0);
    el('oba-pack-price').textContent=`Estimated total: ${money(sizes[size].baseCents+specialty*specialtySurchargeCents)}`;
    quoteButton.disabled=requesting||count!==required||totalStock()<required||menu.products.some(p=>(quantities.get(p.productId)||0)>stockOf(p));
    saveButton.disabled=requesting||!verified||verified.revision!==revision;
    batchButton.disabled=saveButton.disabled||!window.OBA_CART?.addPlannedPack;
    flavors.replaceChildren();
    menu.products.forEach(product=>{
      const countFor=quantities.get(product.productId)||0;
      const row=document.createElement('div');row.className='oba-pack-flavor';
      const detail=document.createElement('div');
      const name=document.createElement('span');name.className='oba-pack-flavor-name';name.textContent=product.name;
      const type=document.createElement('small');type.className='oba-pack-flavor-type';type.textContent=product.classification==='specialty'?`Specialty · +${money(specialtySurchargeCents)} per cookie`:'Regular cookie';
      type.textContent+=stockOf(product)>0?' · Available':' · Sold out';
      detail.append(name,type);
      if(root.classList.contains('public-pack-panel')) {
        const description=typeof product.description==='string'?product.description.trim():'';
        if(description){const copy=document.createElement('p');copy.className='public-pack-description';copy.textContent=description;detail.append(copy);}
        const path=typeof product.imagePath==='string'?product.imagePath:'';
        if(/^\/?images\/[a-zA-Z0-9_./-]+\.(?:jpg|jpeg|png|webp)$/i.test(path)&&!path.includes('..')){
          const image=document.createElement('img');image.src='/'+path.replace(/^\//,'');image.alt=product.name;image.loading='lazy';image.className='public-pack-photo';image.addEventListener('error',()=>image.remove());row.append(image);
        }
      }
      const stepper=document.createElement('div');stepper.className='oba-pack-stepper';
      const minus=document.createElement('button');minus.type='button';minus.textContent='−';minus.setAttribute('aria-label',`Remove one ${product.name}`);minus.disabled=requesting||countFor<=0;
      const counter=document.createElement('output');counter.textContent=String(countFor);counter.setAttribute('aria-label',`${product.name} selected`);
      const plus=document.createElement('button');plus.type='button';plus.textContent='+';plus.setAttribute('aria-label',`Add one ${product.name}`);plus.disabled=requesting||count>=required||countFor>=stockOf(product);
      minus.addEventListener('click',()=>setQuantity(product.productId,countFor-1));
      plus.addEventListener('click',()=>setQuantity(product.productId,countFor+1));
      stepper.append(minus,counter,plus);row.append(detail,stepper);flavors.append(row);
    });
  }
  function setQuantity(id,amount){
    if(!available()||requesting||amount<0||amount>stockOf(menu.products.find(p=>p.productId===id))||selected()-(quantities.get(id)||0)+amount>sizes[size].quantity)return;
    quantities.set(id,amount);revision++;verified=null;result.hidden=true;render();
  }
  root.querySelectorAll('input[name="oba-pack-size"]').forEach(input=>{
    input.addEventListener('change',()=>{
      if(!input.checked||requesting)return;
      size=input.value;
      // Clear selections when changing sizes to avoid silently trimming a customer's choices.
      quantities.clear();revision++;verified=null;result.hidden=true;render();
    });
  });
  quoteButton.addEventListener('click',async()=>{
    if(requesting||!available()||selected()!==sizes[size].quantity)return;
    requesting=true;render();result.hidden=true;
    const requestRevision=revision;
    const payload={planningDropId:menu.planningDropId,size,items:[...quantities].filter(([,q])=>q>0).map(([productId,quantity])=>({productId,quantity}))};
    try{
      const response=await fetch(`${api}/storefront/giraffe-packs/quote`,{method:'POST',headers:{'Content-Type':'application/json','Accept':'application/json'},body:JSON.stringify(payload),cache:'no-store'});
      const data=await response.json();
      if(revision!==requestRevision)return;
      result.hidden=false;
      verified=null;
      if(!response.ok||!data.ok){result.textContent=data.error||'This pack could not be quoted. Please try again.';return;}
      if(data.available && Number.isInteger(data.quotedTotalCents))verified={revision,quotedTotalCents:data.quotedTotalCents};
      result.textContent=data.available
        ? `Pack preview: ${money(data.quotedTotalCents)} for ${data.requiredCookies} cookies (${data.specialtyCookies} specialty). Availability checked, not reserved. Add an unreserved draft to Your Batch; pack payment is not part of this action.`
        : 'One or more selected flavors does not have enough Online stock. Try another combination.';
    }catch(error){
      if(revision!==requestRevision)return;
      result.hidden=false;result.textContent='Pack pricing is temporarily unavailable. Please try again later.';
    }finally{requesting=false;render();}
  });
  // Saved packs are planning drafts, NEVER shared-cart entries or inventory reservations.
  // We never store availability, approvals, or a price as checkout authority.
  function readDraft(){
    try{const value=JSON.parse(localStorage.getItem(STORAGE_KEY)||'null');
      if(!value||value.v!==1||typeof value.planningDropId!=='string'||!Object.hasOwn(sizes,value.size)||!Array.isArray(value.items))return null;
      return value;
    }catch{return null;}
  }
  function displaySaved(){
    const draft=readDraft();
    saved.replaceChildren();
    if(!draft){saved.hidden=true;discardButton.hidden=true;return;}
    saved.hidden=false;discardButton.hidden=false;
    const title=document.createElement('strong');title.textContent='Saved Giraffe Pack draft';
    const details=document.createElement('p');
    const sizeName={lil:'Lil Giraffe',tall:'Tall Giraffe',feast:'Giraffe Feast'}[draft.size];
    const label=draft.items.map(item=>`${item.quantity} ${item.name}`).join(' · ');
    details.textContent=`${sizeName}: ${label}. Not reserved or added to checkout.`;
    saved.append(title,details);
  }
  saveButton.addEventListener('click',()=>{
    if(!menu||requesting||!verified||verified.revision!==revision||selected()!==sizes[size].quantity)return;
    const items=[...quantities].filter(([,q])=>q>0).map(([productId,quantity])=>({productId,quantity,name:menu.products.find(p=>p.productId===productId)?.name||productId}));
    const draft={v:1,planningDropId:menu.planningDropId,size,items,savedAt:new Date().toISOString()};
    try{localStorage.setItem(STORAGE_KEY,JSON.stringify(draft));displaySaved();result.hidden=false;
      result.textContent='Pack draft saved on this device. Availability and price will be checked again before any checkout.';
    }catch{result.hidden=false;result.textContent='Unable to save the draft in this browser.';}
  });
  batchButton.addEventListener('click',async()=>{
    if(!menu||requesting||!verified||verified.revision!==revision||!window.OBA_CART?.addPlannedPack)return;
    requesting=true;render();
    const items=[...quantities].filter(([,q])=>q>0).map(([productId,quantity])=>({productId,quantity,name:menu.products.find(p=>p.productId===productId)?.name||productId}));
    try {
      const outcome=await window.OBA_CART.addPlannedPack({v:1,planningDropId:menu.planningDropId,size,items});
      result.hidden=false;
      result.textContent=outcome.ok?'Pack draft added to Your Batch. Not reserved or payable.':outcome.error;
      if(outcome.ok){quantities.clear();revision++;verified=null;}
    } catch {result.hidden=false;result.textContent='Unable to add pack draft.';}
    finally {requesting=false;render();}
  });
  discardButton.addEventListener('click',()=>{
    try{localStorage.removeItem(STORAGE_KEY);}catch{}displaySaved();
  });
  function restoreDraft(){
    const draft=readDraft();if(!draft||draft.planningDropId!==menu.planningDropId)return;
    const productIds=new Set(menu.products.map(p=>p.productId));
    if(!draft.items.every(i=>productIds.has(i.productId)&&Number.isInteger(i.quantity)&&i.quantity>0&&i.quantity<=stockOf(menu.products.find(p=>p.productId===i.productId))))return;
    if(draft.items.reduce((n,i)=>n+i.quantity,0)!==sizes[draft.size].quantity)return;
    size=draft.size;
    const radio=root.querySelector(`input[name="oba-pack-size"][value="${size}"]`);
    if(radio)radio.checked=true;
    for(const item of draft.items)quantities.set(item.productId,item.quantity);
    revision++;verified=null;
  }
  let loading=false;
  async function init(){
    if(loading||requesting)return;
    loading=true;menu=null;quantities.clear();verified=null;revision++;controls.hidden=true;result.hidden=true;
    status.hidden=false;status.textContent='Checking this week’s Giraffe Pack availability…';renderSizes();
    try{
      const response=await fetch(`${api}/storefront/giraffe-packs/menu`,{headers:{'Accept':'application/json'},cache:'no-store'});
      const data=await response.json();
      if(!response.ok||!data.ok)throw Error(data.error||'Unavailable');
      
      if(!Array.isArray(data.products)||!data.products.length||!data.planningDropId){
        status.textContent='Giraffe Packs are not available for this drop yet. Individual cookies may still be available.';renderSizes();renderPublic();return;
      }
      const options=data.packSizes;
      if(!Array.isArray(options)||options.length!==3||!Number.isInteger(data.specialtySurchargeCents)||data.specialtySurchargeCents<0)throw Error('Invalid pack configuration');
      for(const key of Object.keys(sizes)){
        const matches=options.filter(o=>o?.size===key);
        const option=matches[0];
        if(matches.length!==1||!Number.isInteger(option.quantity)||option.quantity<1||!Number.isInteger(option.baseCents)||option.baseCents<0)throw Error('Invalid pack size');
      }
      for(const option of options)sizes[option.size]={quantity:option.quantity,baseCents:option.baseCents};
      specialtySurchargeCents=data.specialtySurchargeCents;
      menu=data;
      if(totalStock()<Math.min(...Object.values(sizes).map(o=>o.quantity))){status.textContent='Not enough Online stock for a Giraffe Pack right now. Check back for restocks.';renderSizes();renderPublic();return;}
      size=publicChoice||Object.keys(sizes).find(k=>totalStock()>=sizes[k].quantity)||'lil';
      if(!isPublic)restoreDraft();
      const radio=root.querySelector(`input[name="oba-pack-size"][value="${size}"]`);if(radio)radio.checked=true;
      controls.hidden=isPublic&&totalStock()<sizes[size].quantity;
      el('oba-pack-disclaimer').textContent=data.packCheckoutEnabled===true?'Availability and pricing are rechecked before reservation and payment.':'Pack drafts are not reserved or payable. Online pack payments are disabled.';
      status.textContent=controls.hidden?'Not enough cookies available for this pack size right now.':data.packCheckoutEnabled===true?'Availability is a snapshot. Check your pack for current price and stock.':'Build and save your pack drafts here. Online pack checkout is not enabled.';
      render();
    }catch(error){status.textContent='The pack builder is temporarily unavailable. Refresh availability to try again.';renderSizes();}
    finally{loading=false;renderPublic();}
  }
  el('oba-pack-refresh')?.addEventListener('click',()=>{if(selected()>0&&!confirm('Refresh availability? Unsaved selections will be cleared.'))return;init();});
  displaySaved();
  init();
})();
