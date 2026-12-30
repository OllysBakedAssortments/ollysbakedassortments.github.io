/* 04B.3: isolated, non-payable draft management. */
(() => {
  'use strict';
  function init() {
    const root = document.getElementById('pack-draft-manager');
    const cart = window.OBA_CART;
    if (!root || !cart) return;
    let notice = '';
    let busy = false;
    let enabled = false;
    let lifecycle = null;
    let refreshing = false;
    async function refresh() {
      if (refreshing) return;
      refreshing = true;
      try {
      enabled = await cart.packCheckoutReady();
      if (enabled || cart.getPackHoldRecovery()?.status === 'active' || cart.getPackHoldRecovery()?.status === 'uncertain') {
        const result = await cart.reconcilePackHold();
        lifecycle = result.ok ? result.reservation : null;
      }
      } finally { refreshing = false; render(); }
    }
    async function run(action) {
      if (busy) return;
      busy = true; render();
      try { await action(); } catch { notice = 'Unable to confirm reservation outcome. Check status before retrying.'; }
      finally { busy = false; render(); }
    }
    const el = (tag, text) => { const node = document.createElement(tag); if (text) node.textContent = text; return node; };
    function render() {
      root.replaceChildren();
      let packs;
      try { packs = cart.getExplicitPackDrafts(); } catch { root.hidden = false; root.append(el('p','Pack drafts could not be read. No changes made.')); return; }
      const recovery = cart.getPackHoldRecovery();
      const blocked = ['active','uncertain'].includes(recovery?.status);
      root.hidden = !packs.length && !notice && !blocked;
      if (root.hidden) return;
      root.append(el('h3','Unreserved pack drafts'), el('p','Planning only — not included in the payable total or reserved stock.'));
      const status = el('p',notice); status.setAttribute('role','status'); root.append(status);
      const check=el('button','Check full draft batch price & stock'); check.type='button'; check.disabled=!packs.length || busy || blocked;
      check.addEventListener('click',async()=>{
        check.disabled=true;status.textContent='Checking…';
        try {
          const result=await cart.reviewDraftBatchQuote();
          if(!result.ok){status.textContent=result.error;return;}
          const amount=(result.quote.subtotalCents/100).toFixed(2);
          const accepted=window.confirm(`Combined batch subtotal: $${amount} before applicable taxes or fees. Accept this preview? No reservation or payment will be made.`) && cart.acceptDraftBatchQuote(result.quote);
          status.textContent=accepted?`Accepted preview subtotal: $${amount}. Not reserved or payable.`:'Preview not accepted or batch changed.';
        } finally {check.disabled=false;}
      });root.append(check);
      const control = (label, fn, disabled=false) => { const b=el('button',label); b.type='button'; b.disabled=busy||disabled; b.addEventListener('click',()=>run(fn)); root.append(b); };
      if (enabled && !blocked && packs.length) control('Review price and reserve batch',async()=>{
        const result=await cart.reviewDraftBatchQuote();
        if(!result.ok){notice=result.error;return;}
        if(!window.confirm(`Reserve this batch for $${(result.quote.subtotalCents/100).toFixed(2)} before taxes or fees? No payment will be made.`)||!cart.acceptDraftBatchQuote(result.quote))return;
        const held=await cart.reserveDraftBatch();
        notice=held.ok?'Batch reserved. Payment is not enabled.':held.error||'Check reservation status before retrying.';
        await refresh();
      });
      if(blocked){
        root.append(el('p',recovery.status==='uncertain'?'Reservation outcome uncertain. Do not retry or pay.':`Reservation recorded; expires ${new Date(recovery.expiresAt).toLocaleString()}. Payment is not enabled.`));
        control('Check reservation status',refresh);
        if(lifecycle && lifecycle.reservationId===recovery.reservationId && !Number(lifecycle.protected)){
          control('Release reservation',async()=>{const r=await cart.reconcilePackHold('release',lifecycle.reservationId);notice=r.ok?'Reservation released.':'Release not confirmed.';await refresh();});
          if(enabled && Number(lifecycle.extensionCount)===0)control('Extend reservation (final 30 seconds)',async()=>{const r=await cart.reconcilePackHold('renew',lifecycle.reservationId);notice=r.ok?'Reservation extended.':'Extension not available.';await refresh();});
        }
      }

      const snapshot = JSON.stringify(packs);
      function apply(index, action, replacement) {
        notice = '';
        if (!cart.mutatePackDraft(index,action,snapshot,replacement)) notice = 'Draft changed or invalid. Check pack capacity and try again.';
        else notice = 'Pack drafts updated.';
        render();
      }
      packs.forEach((pack,index) => {
        const row = el('fieldset'); row.style.margin = '12px 0';
        row.append(el('legend',({lil:'Lil Giraffe',tall:'Tall Giraffe',feast:'Giraffe Feast'})[pack.size] + ' · Pack ' + (index+1)));
        const inputs = pack.items.map(item => {
          const label = el('label',item.name + ' '); label.style.display='block';
          const input = el('input'); input.type='number'; input.min='0'; input.max='13'; input.step='1'; input.value=String(item.quantity); input.style.width='4em';
          label.append(input); row.append(label); return {item,input};
        });
        const button = (text,fn) => { const b=el('button',text); b.type='button'; b.disabled=busy||blocked; b.style.margin='6px'; b.addEventListener('click',fn); row.append(b); return b; };
        button('Save composition',() => {
          if (inputs.some(({input})=>input.value==='' || !input.checkValidity())) { status.textContent='Enter whole cookie quantities.'; return; }
          apply(index,'edit',{...pack,items:inputs.map(({item,input})=>({...item,quantity:Number(input.value)})).filter(item=>item.quantity>0)});
        });
        button('Add identical pack',()=>apply(index,'duplicate')).disabled=busy||blocked||packs.length>=8;
        button('Remove pack',()=>apply(index,'remove'));
        root.append(row);
      });
    }
    for(const event of ['oba-pack-drafts-updated','oba-cart-updated','oba-pending-pack-updated','storage']) window.addEventListener(event,()=>{notice='';render();});
    // Poll only recorded holds; never create or extend inventory automatically.
    const reconcileRecorded = () => {
      if (!busy && !refreshing && ['active','uncertain'].includes(cart.getPackHoldRecovery()?.status)) refresh().catch(()=>{});
    };
    window.addEventListener('storage', e => {
      if (e.key === 'oba-pack-hold-recovery-v1' || e.key === null) { lifecycle = null; reconcileRecorded(); }
    });
    window.addEventListener('online', reconcileRecorded);
    document.addEventListener('visibilitychange', () => { if (!document.hidden) reconcileRecorded(); });
    window.setInterval(() => { if (!document.hidden) reconcileRecorded(); }, 15000);
    render();
    refresh().catch(()=>{});
  }
  if(document.readyState==='loading') document.addEventListener('DOMContentLoaded',init); else init();
})();
