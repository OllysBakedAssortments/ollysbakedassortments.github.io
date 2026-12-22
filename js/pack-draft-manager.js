/* 04B.3: isolated, non-payable draft management. */
(() => {
  'use strict';
  function init() {
    const root = document.getElementById('pack-draft-manager');
    const cart = window.OBA_CART;
    if (!root || !cart) return;
    let notice = '';
    const el = (tag, text) => { const node = document.createElement(tag); if (text) node.textContent = text; return node; };
    function render() {
      root.replaceChildren();
      let packs;
      try { packs = cart.getExplicitPackDrafts(); } catch { root.hidden = false; root.append(el('p','Pack drafts could not be read. No changes made.')); return; }
      root.hidden = !packs.length && !notice;
      if (root.hidden) return;
      root.append(el('h3','Unreserved pack drafts'), el('p','Planning only — not included in the payable total or reserved stock.'));
      const status = el('p',notice); status.setAttribute('role','status'); root.append(status);
      const check=el('button','Check full draft batch price & stock'); check.type='button'; check.disabled=!packs.length;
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
        const button = (text,fn) => { const b=el('button',text); b.type='button'; b.style.margin='6px'; b.addEventListener('click',fn); row.append(b); return b; };
        button('Save composition',() => {
          if (inputs.some(({input})=>input.value==='' || !input.checkValidity())) { status.textContent='Enter whole cookie quantities.'; return; }
          apply(index,'edit',{...pack,items:inputs.map(({item,input})=>({...item,quantity:Number(input.value)})).filter(item=>item.quantity>0)});
        });
        button('Add identical pack',()=>apply(index,'duplicate')).disabled=packs.length>=8;
        button('Remove pack',()=>apply(index,'remove'));
        root.append(row);
      });
    }
    for(const event of ['oba-pack-drafts-updated','oba-cart-updated','oba-pending-pack-updated','storage']) window.addEventListener(event,()=>{notice='';render();});
    render();
  }
  if(document.readyState==='loading') document.addEventListener('DOMContentLoaded',init); else init();
})();
