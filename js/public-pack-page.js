(() => {
  'use strict';
  const cart=window.OBA_CART;
  const summary=document.getElementById('public-pack-cart-summary');
  if(!cart||!summary)return;
  function render(){try{const packs=cart.getExplicitPackDrafts();const count=cart.getItems().reduce((n,i)=>n+i.quantity,0);summary.textContent=`${count} individual cookies · ${packs.length} pack drafts`;}catch{summary.textContent='Batch unavailable in this browser.';}}
  for(const event of ['oba-cart-updated','oba-pack-drafts-updated','storage'])window.addEventListener(event,render);
  document.querySelectorAll('[data-public-pack-size]').forEach(link=>link.addEventListener('click',()=>{
    const radio=document.querySelector(`input[name="oba-pack-size"][value="${link.dataset.publicPackSize}"]`);
    if(radio&&!radio.disabled&&!radio.checked){radio.checked=true;radio.dispatchEvent(new Event('change',{bubbles:true}));}
  }));
  render();
})();
