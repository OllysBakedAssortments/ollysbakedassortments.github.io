import vm from 'node:vm';
import fs from 'node:fs';
import assert from 'node:assert/strict';
const storage=new Map();
const localStorage={getItem:k=>storage.get(k)??null,setItem:(k,v)=>storage.set(k,v),removeItem:k=>storage.delete(k)};
function load(){const window={addEventListener(){},dispatchEvent(){}};const document={readyState:'loading',addEventListener(){},querySelectorAll:()=>[]};vm.runInNewContext(fs.readFileSync('js/cart.js','utf8'),{window,document,localStorage,CustomEvent:class{},console});return window.OBA_CART;}
const a=load();const p={v:1,planningDropId:'wd-12345678-1234-1234-1234-123456789012',size:'lil',items:[{productId:'plain-jane',quantity:3,name:'Plain Jane'}]};
assert.equal(a.setPendingPack(p),true);assert.equal(a.getPackDrafts().length,1);assert.equal(a.setPackDrafts([p,p]),true);assert.equal(load().getPackDrafts().length,2);assert.equal(a.getPendingPack().size,'lil');assert.equal(a.setPackDrafts(Array(9).fill(p)),false);assert.equal(a.setPackDrafts([{...p,items:[]}]),false);assert.equal(a.setPackDrafts([p,{...p,planningDropId:'wd-22345678-1234-1234-1234-123456789012'}]),false);assert.equal(a.getPlanningCart().packs.length,2);assert.equal(a.setPackDrafts([]),true);assert.equal(load().getPackDrafts().length,0);assert.equal(a.getPendingPack().size,'lil');console.log('04B.2 draft persistence checks passed');
