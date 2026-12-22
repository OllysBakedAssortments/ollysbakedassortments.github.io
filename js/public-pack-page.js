(() => {
  'use strict';
  const cart=window.OBA_CART;
  const summary=document.getElementById('public-pack-cart-summary');
  if(!cart||!summary)return;
  function render(){try{const packs=cart.getExplicitPackDrafts();const count=cart.getItems().reduce((n,i)=>n+i.quantity,0);summary.textContent=`${count} individual ${count===1?"cookie":"cookies"} · ${packs.length} saved ${packs.length===1?"pack":"packs"}`;}catch{summary.textContent='Batch unavailable in this browser.';}}
  for(const event of ['oba-cart-updated','oba-pack-drafts-updated','storage'])window.addEventListener(event,render);
  const workspace=document.getElementById('public-pack-workspace');
  const root=document.getElementById('giraffe-pack-builder');
  const links=[...document.querySelectorAll('[data-public-pack-size]')];
  links.forEach(link=>link.addEventListener('click',event=>{
    event.preventDefault();
    root.dispatchEvent(new CustomEvent('oba-public-size',{detail:link.dataset.publicPackSize}));
    if(root.dataset.selectedSize!==link.dataset.publicPackSize)return;
    workspace.hidden=false;
    links.forEach(item=>{const active=item===link;item.setAttribute('aria-expanded',String(active));item.textContent=active?'Selected Pack':'Build This Pack';});
    root.scrollIntoView({behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'instant':'smooth',block:'start'});
  }));
  if(cart.getExplicitPackDrafts().length)workspace.hidden=false;
  render();
})();
