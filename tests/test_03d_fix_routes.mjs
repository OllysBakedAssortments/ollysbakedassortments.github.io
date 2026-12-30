// Isolated in-memory SQLite D1 adapter; executes actual Worker routes, no network or live data.
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {DatabaseSync} from 'node:sqlite';
import {createHash} from 'node:crypto';
const source=await readFile(new URL('../oba-checkout/worker.js',import.meta.url),'utf8');
assert.equal(source,await readFile(new URL('../worker.js',import.meta.url),'utf8'));
const {default:worker}=await import('data:text/javascript;base64,'+Buffer.from(source).toString('base64'));
const db=new DatabaseSync(':memory:');
const id='wd-00000000-0000-0000-0000-000000000001';
const draft='wd-00000000-0000-0000-0000-000000000002';
db.exec(`
CREATE TABLE inventory_drops(drop_id TEXT PRIMARY KEY,name TEXT,status TEXT,created_at TEXT);
CREATE TABLE commerce_weekly_drops(drop_id TEXT PRIMARY KEY,title TEXT,status TEXT,created_at TEXT);
CREATE TABLE commerce_weekly_inventory_links(planning_drop_id TEXT,inventory_drop_id TEXT);
CREATE TABLE commerce_weekly_drop_products(drop_id TEXT,product_id TEXT,online_enabled INTEGER,sort_order INTEGER);
CREATE TABLE commerce_products(product_id TEXT PRIMARY KEY,name TEXT,classification TEXT,published INTEGER,unit_price_cents INTEGER,unit_price_approved INTEGER,status TEXT,product_kind TEXT,image_path TEXT,google_description TEXT,slug TEXT,updated_at TEXT);
CREATE TABLE inventory_items(inventory_item_id INTEGER PRIMARY KEY,product_id TEXT,drop_id TEXT,status TEXT);
CREATE TABLE inventory_locations(location_id TEXT,status TEXT,location_type TEXT);
CREATE TABLE inventory_allocations(inventory_item_id INTEGER,location_id TEXT,status TEXT,quantity_allocated INTEGER);
CREATE TABLE cart_reservations(reservation_id TEXT,drop_id TEXT,status TEXT,expires_at TEXT);
CREATE TABLE cart_reservation_items(reservation_id TEXT,inventory_item_id INTEGER,quantity INTEGER);
CREATE TABLE crew_sessions(session_id TEXT,crew_user_id INTEGER,created_at TEXT,expires_at TEXT,last_seen_at TEXT,token_hash TEXT,revoked_at TEXT);
CREATE TABLE crew_users(crew_user_id INTEGER,email TEXT,first_name TEXT,last_name TEXT,role TEXT,status TEXT);
CREATE TABLE crew_permission_overrides(crew_user_id INTEGER,permission_key TEXT,override_value TEXT);
CREATE TABLE crew_role_permissions(role TEXT,permission_key TEXT,allowed INTEGER);
CREATE TABLE crew_access_assignments(assignment_id TEXT,permission_key TEXT,manager_key TEXT,record_type TEXT,record_id TEXT,section_key TEXT,action_key TEXT,effect TEXT,reason TEXT,granted_by_crew_user_id INTEGER,starts_at TEXT,expires_at TEXT,created_at TEXT,crew_user_id INTEGER,revoked_at TEXT);
CREATE TABLE crew_security_events(event_id TEXT PRIMARY KEY,event_type TEXT,crew_user_id INTEGER,details_json TEXT);
INSERT INTO inventory_drops VALUES('active','Active Test','active','2026-01-01'),('other','Other','draft','2026-01-02');
INSERT INTO commerce_weekly_drops VALUES('${id}','Test menu','draft','2026-01-01'),('${draft}','Other menu','ready','2026-01-02');
INSERT INTO commerce_weekly_inventory_links VALUES('${id}','active'),('${draft}','other');
INSERT INTO commerce_products VALUES('a','Cookie A','regular',1,400,1,'active','cookie','','','a',NULL),('b','Cookie B','specialty',1,500,0,'active','cookie','','','b',NULL),('c','Cookie C','regular',1,400,1,'active','cookie','','','c',NULL);
INSERT INTO commerce_weekly_drop_products VALUES('${id}','a',1,0),('${id}','b',1,1),('${id}','c',0,2),('${draft}','a',1,0);
INSERT INTO inventory_items VALUES(1,'a','active','active'),(2,'b','active','active'),(3,'c','active','active');
INSERT INTO inventory_locations VALUES('online','active','online'),('kitchen','active','kitchen');
INSERT INTO inventory_allocations VALUES(1,'online','active',5),(1,'kitchen','active',99),(2,'online','active',30),(3,'online','active',30);
INSERT INTO cart_reservations VALUES('hold','active','active',datetime('now','+1 hour')),('expired','active','active',datetime('now','-1 hour'));
INSERT INTO cart_reservation_items VALUES('hold',1,2),('expired',1,1);
INSERT INTO crew_users VALUES(1,'owner@example.invalid','Test','Owner','owner','active'),(2,'crew@example.invalid','Test','Crew','crew','active');
INSERT INTO crew_role_permissions VALUES('crew','products.view',1),('crew','inventory.view',1);
`);
for(const [user,token] of [[1,'test-owner'],[2,'test-crew']])db.prepare(`INSERT INTO crew_sessions VALUES(?,?,CURRENT_TIMESTAMP,datetime('now','+1 hour'),CURRENT_TIMESTAMP,?,NULL)`).run(token,user,createHash('sha256').update(token).digest('base64url'));
function wrap(sql,args=[]){return {bind:(...next)=>wrap(sql,next),first:async()=>db.prepare(sql).get(...args)||null,all:async()=>({results:db.prepare(sql).all(...args)}),run:async()=>({success:true,meta:{changes:Number(db.prepare(sql).run(...args).changes)}})}}
const env={OBA_DB:{prepare:wrap,batch:async statements=>{db.exec('BEGIN');try{const result=[];for(const statement of statements)result.push(await statement.run());db.exec('COMMIT');return result}catch(e){db.exec('ROLLBACK');throw e}}},ENABLE_GIRAFFE_PACK_CHECKOUT:'false'};
async function req(path,{method='GET',token,body,origin='https://ollysbakedassortments.com'}={}){const headers={Origin:origin};if(token)headers.Cookie='oba_crew_session='+token;if(body)headers['Content-Type']='application/json';const res=await worker.fetch(new Request('https://api.ollysbakedassortments.com'+path,{method,headers,body:body?JSON.stringify(body):undefined}),env,{});return [res.status,await res.json()];}
const menu='/storefront/giraffe-packs/menu',ready='/crew/giraffe-packs/acceptance-readiness?planningDropId='+id,price='/crew/products/pricing';
let [status,data]=await req(menu);assert.equal(status,200);assert.equal(data.planningDropId,null);assert.deepEqual(data.products,[]);
assert.equal((await req(menu+'?planningDropId='+draft))[0],409);
assert.equal((await req(ready))[0],401);
[status,data]=await req(ready,{token:'test-owner'});assert.equal(status,200);assert(data.drops[0].blockers.includes('Weekly drop must have ready status'));assert.equal(data.drops[0].flavors[0].onlineAvailable,3);assert.equal(data.packCheckoutEnabled,false);
db.exec(`UPDATE commerce_weekly_drops SET status='ready' WHERE drop_id='${id}'`);
[status,data]=await req(menu);assert.equal(status,200);assert.equal(data.planningDropId,id);assert.deepEqual(data.products.map(p=>[p.productId,p.onlineAvailable]),[['a',3]]);assert.equal(data.checkoutAuthorized,false);
const payload={productId:'b',classification:'specialty',unitPriceCents:500,unitPriceApproved:1,reason:'Isolated test approval',expected:{classification:'specialty',unitPriceCents:500,unitPriceApproved:0}};
assert.equal((await req(price,{method:'POST',body:payload}))[0],401);
assert.equal((await req(price,{method:'POST',token:'test-crew',body:payload}))[0],403);
assert.equal((await req(price,{method:'POST',token:'test-owner',body:payload,origin:'https://evil.invalid'}))[0],403);
assert.equal((await req(price,{method:'POST',token:'test-owner',body:{...payload,classification:'unclassified'}}))[0],400);
assert.equal((await req(price,{method:'POST',token:'test-owner',body:payload}))[0],200);
assert.equal((await req(price,{method:'POST',token:'test-owner',body:payload}))[0],409);
assert.equal(db.prepare('SELECT count(*) AS n FROM crew_security_events').get().n,1);
assert.equal(db.prepare("SELECT unit_price_approved FROM commerce_products WHERE product_id='b'").get().unit_price_approved,1);
[status,data]=await req(menu);assert.equal(status,200);assert.deepEqual(data.products.map(p=>[p.productId,p.onlineAvailable]),[['a',3],['b',13]]);assert.equal(data.totalOnlineAvailable,13);
[status,data]=await req(ready,{token:'test-crew'});assert.equal(status,200);assert.equal(data.drops[0].totalEligibleOnline,33);assert.deepEqual(data.drops[0].packSizes.map(p=>p.stockReady),[true,true,true]);
[status,data]=await req('/storefront/giraffe-packs/quote',{method:'POST',body:{planningDropId:id,size:'lil',items:[{productId:'a',quantity:2},{productId:'b',quantity:1}]}});assert.equal(status,200);assert.equal(data.quotedTotalCents,1100);assert.equal(data.stockReserved,false);
[status,data]=await req(menu);assert.equal(data.configurationVersion,'v1');assert.equal(data.specialtySurchargeCents,100);assert.deepEqual(data.packSizes.map(p=>[p.size,p.quantity,p.baseCents]),[['lil',3,1000],['tall',6,1800],['feast',13,4000]]);
for(const [size,quantity,base] of [['lil',3,1000],['tall',6,1800],['feast',13,4000]]){
  [status,data]=await req('/storefront/giraffe-packs/quote',{method:'POST',body:{planningDropId:id,size,items:[{productId:'b',quantity}]}});
  assert.equal(status,200);assert.equal(data.configurationVersion,'v1');assert.equal(data.quotedTotalCents,base+quantity*100);
}
assert.equal((await req('/storefront/giraffe-packs/quote',{method:'POST',body:{planningDropId:id,size:'constructor',items:[{productId:'a',quantity:3}]}}))[0],400);
assert.equal(db.prepare('SELECT count(*) AS n FROM cart_reservations').get().n,2);assert.equal(db.prepare('SELECT sum(quantity_allocated) AS n FROM inventory_allocations').get().n,164);
console.log('PASS: actual Worker draft, mismatch, stock/holds, approval, audit, authorization, stale write, capped public stock and quote routes');
// Phase 04B.1: read-only multi-pack composition, no production writes.
db.exec('ALTER TABLE cart_reservations ADD COLUMN cart_id TEXT');
const plan='/storefront/giraffe-packs/cart-plan';
const packs=[{planningDropId:id,size:'lil',items:[{productId:'a',quantity:2},{productId:'b',quantity:1}]},{planningDropId:id,size:'tall',items:[{productId:'b',quantity:6}]}];
const planBody={packs,individualItems:[]};
[status,data]=await req(plan,{method:'POST',body:planBody});assert.equal(status,200);assert.equal(data.packCount,2);assert.equal(data.combinedSubtotalCents,3500);assert.equal(data.available,true);assert.equal(data.reservationCreated,false);assert.deepEqual(data.lines.map(x=>[x.productId,x.quantity]),[['a',2],['b',7]]);
[status,data]=await req(plan,{method:'POST',body:{...planBody,packs:[packs[0],packs[0]]}});assert.equal(status,200);assert.equal(data.available,false);
for(const bad of [{...packs[1],planningDropId:draft},{...packs[1],items:[{productId:'b',quantity:5}]},{...packs[1],items:[{productId:'b',quantity:3},{productId:'b',quantity:3}]}])assert.equal((await req(plan,{method:'POST',body:{...planBody,packs:[packs[0],bad]}}))[0],400);
assert.equal((await req(plan,{method:'POST',body:{...planBody,individualItems:[{id:'constructor',quantity:1}]}}))[0],400);
assert.equal((await req('/storefront/giraffe-packs/cart-hold',{method:'POST',body:{...planBody,cartId:'12345678-1234-4234-8234-123456789abc'}}))[0],400);
assert.equal(db.prepare('SELECT count(*) AS n FROM cart_reservations').get().n,2);
console.log('PASS: multi-pack planning, aggregate stock, pricing, malformed composition and hold rejection');
db.exec("INSERT INTO commerce_products VALUES('plain-jane','Plain Jane','regular',1,400,1,'active','cookie','','','plain-jane',NULL); INSERT INTO commerce_weekly_drop_products VALUES('"+id+"','plain-jane',1,3); INSERT INTO inventory_items VALUES(4,'plain-jane','active','active'); INSERT INTO inventory_allocations VALUES(4,'online','active',4)");
[status,data]=await req(plan,{method:'POST',body:{...planBody,individualItems:[{id:'plain-jane',quantity:2}]}});assert.equal(status,200);assert.equal(data.available,true);assert.equal(data.combinedSubtotalCents,4300);assert.equal(data.lines.find(x=>x.productId==='plain-jane').quantity,2);
[status,data]=await req(plan,{method:'POST',body:{pack:packs[0],individualItems:[]}});assert.equal(status,200);assert.equal(data.pack.size,'lil');assert.equal(data.combinedSubtotalCents,1100);
console.log('PASS: mixed individual/pack plan and legacy single-pack compatibility');

const mixed={...planBody,individualItems:[{id:'plain-jane',quantity:2,priceCents:1}]};
db.exec("UPDATE commerce_products SET unit_price_cents=475 WHERE product_id='plain-jane'");
[status,data]=await req(plan,{method:'POST',body:mixed});assert.equal(status,200);assert.equal(data.individualTotalCents,950);assert.equal(data.combinedSubtotalCents,4450);assert.equal(data.individualPricing[0].unitPriceCents,475);
for(const change of ["unit_price_approved=0","published=0","unit_price_cents=NULL","unit_price_cents=0","status='inactive'"]){
 db.exec("UPDATE commerce_products SET unit_price_approved=1,published=1,unit_price_cents=475,status='active' WHERE product_id='plain-jane'");
 db.exec("UPDATE commerce_products SET "+change+" WHERE product_id='plain-jane'");
 assert.equal((await req(plan,{method:'POST',body:mixed}))[0],409);
}
db.exec("UPDATE commerce_products SET status='active' WHERE product_id='plain-jane'");
env.ENABLE_GIRAFFE_PACK_CHECKOUT='true';
[status,data]=await req('/storefront/giraffe-packs/cart-hold',{method:'POST',body:{pack:packs[0],individualItems:mixed.individualItems,cartId:'12345678-1234-4234-8234-123456789abc'}});assert.equal(status,409);assert.equal(data.priceMismatch,true);
assert.equal(db.prepare('SELECT count(*) AS n FROM cart_reservations').get().n,2);
console.log('PASS: approved catalog pricing, client price ignored, invalid price rejection and legacy hold mismatch protection');
// 04C.3: price fingerprint detects catalog and composition changes before writes.
env.ENABLE_GIRAFFE_PACK_CHECKOUT='false';
[status,data]=await req(plan,{method:'POST',body:mixed});assert.equal(status,200);const fingerprint=data.pricingFingerprint;assert.match(fingerprint,/^[a-f0-9]{64}$/);assert.equal(data.pricingSnapshot.combinedSubtotalCents,4450);
[status,data]=await req(plan,{method:'POST',body:{...mixed,expectedPricingFingerprint:fingerprint}});assert.equal(status,200);assert.equal(data.pricingFingerprint,fingerprint);
db.exec("UPDATE commerce_products SET unit_price_cents=400 WHERE product_id='plain-jane'");
[status,data]=await req(plan,{method:'POST',body:{...mixed,expectedPricingFingerprint:fingerprint}});assert.equal(status,409);assert.equal(data.priceChanged,true);assert.equal(data.pricingSnapshot.combinedSubtotalCents,4300);
env.ENABLE_GIRAFFE_PACK_CHECKOUT='true';
[status,data]=await req('/storefront/giraffe-packs/cart-hold',{method:'POST',body:{pack:packs[0],individualItems:mixed.individualItems,cartId:'12345678-1234-4234-8234-123456789abc'}});assert.equal(status,409);assert.equal(data.priceChanged,true);
assert.equal(db.prepare('SELECT count(*) AS n FROM cart_reservations').get().n,2);
console.log('PASS: pricing fingerprint stability, stale price rejection and missing quote hold rejection');
// Release 2: actual multi-pack hold route with real online guard and atomic rollback.
db.exec(`ALTER TABLE cart_reservations ADD COLUMN extension_count INTEGER DEFAULT 0;
ALTER TABLE cart_reservation_items ADD COLUMN reservation_item_id INTEGER;
UPDATE cart_reservation_items SET reservation_item_id=rowid;
UPDATE cart_reservations SET cart_id='fixture-'||reservation_id;`);
for(const file of ['phase-03d2a-pack-reservations.sql','migrations/0009_online_allocation_reservation_guard.sql','migrations/0016_multi_hold_cart_guard.sql']) db.exec(await readFile(new URL('../schema/'+file,import.meta.url),'utf8'));
const hold='/storefront/giraffe-packs/cart-hold';
const cid='12345678-1234-4234-8234-123456789abc';
env.ENABLE_MULTI_PACK_HOLDS='true';
[status,data]=await req(plan,{method:'POST',body:mixed});assert.equal(status,200);
const request={...mixed,cartId:cid,expectedPricingFingerprint:data.pricingFingerprint};
env.ENABLE_GIRAFFE_PACK_CHECKOUT='false';assert.equal((await req(hold,{method:'POST',body:request}))[0],409);
env.ENABLE_GIRAFFE_PACK_CHECKOUT='true';
[status,data]=await req(hold,{method:'POST',body:request});assert.equal(status,201);assert.equal(data.paymentEnabled,false);assert.equal(data.combinedSubtotalCents,4300);
const rid=data.reservationId;
assert.deepEqual(db.prepare('SELECT inventory_item_id,quantity FROM cart_reservation_items WHERE reservation_id=? ORDER BY inventory_item_id').all(rid).map(r=>[r.inventory_item_id,r.quantity]),[[1,2],[2,7],[4,2]]);
assert.equal(JSON.parse(db.prepare('SELECT selection_json FROM giraffe_pack_reservation_details WHERE reservation_id=?').get(rid).selection_json).packs.length,2);
assert.equal((await req(hold,{method:'POST',body:request}))[0],409);
assert.equal((await req(hold,{method:'POST',body:{...request,cartId:'22345678-1234-4234-8234-123456789abc'}}))[0],409);
// Expired holds cease consuming availability without changing allocations.
db.prepare("UPDATE cart_reservations SET expires_at=datetime('now','-1 minute') WHERE reservation_id=?").run(rid);
[status,data]=await req(hold,{method:'POST',body:request});assert.equal(status,201);
assert.equal(db.prepare('SELECT quantity_allocated FROM inventory_allocations WHERE inventory_item_id=1 AND location_id=\'online\'').get().quantity_allocated,5);
// Force a late line failure and verify the entire batch rolls back.
db.prepare("UPDATE cart_reservations SET status='released' WHERE reservation_id=?").run(data.reservationId);
db.exec("CREATE TRIGGER fixture_late_failure BEFORE INSERT ON cart_reservation_items WHEN NEW.inventory_item_id=4 BEGIN SELECT RAISE(ABORT,'fixture'); END;");
const before=db.prepare('SELECT count(*) AS n FROM cart_reservations').get().n;
const originalWarn=console.warn;
try { console.warn=()=>{}; assert.equal((await req(hold,{method:'POST',body:request}))[0],409); } finally { console.warn=originalWarn; }
assert.equal(db.prepare('SELECT count(*) AS n FROM cart_reservations').get().n,before);
console.log('PASS: multi-pack hold, aggregate demand, disabled payment, conflict, expiry and atomic rollback');
// Explicit atomic replacement of a legacy hold, never a pack or payment-linked hold.
db.exec(`ALTER TABLE cart_reservations ADD COLUMN checkout_attempt_id TEXT;
ALTER TABLE cart_reservations ADD COLUMN square_order_id TEXT;
ALTER TABLE cart_reservations ADD COLUMN square_payment_id TEXT;`);
db.prepare("INSERT INTO cart_reservations(reservation_id,cart_id,drop_id,status,expires_at) VALUES('legacy',?,'active','active',datetime('now','+10 minutes'))").run(cid);
db.prepare("INSERT INTO cart_reservation_items(reservation_id,inventory_item_id,quantity) VALUES('legacy',2,2)").run();
const replacement={...request,replaceReservationId:'legacy'};
try { console.warn=()=>{}; assert.equal((await req(hold,{method:'POST',body:replacement}))[0],409); } finally { console.warn=originalWarn; }
assert.equal(db.prepare("SELECT status FROM cart_reservations WHERE reservation_id='legacy'").get().status,'active');
db.exec('DROP TRIGGER fixture_late_failure');
db.exec("UPDATE cart_reservations SET checkout_attempt_id='protected' WHERE reservation_id='legacy'");
try { console.warn=()=>{}; assert.equal((await req(hold,{method:'POST',body:replacement}))[0],409); } finally { console.warn=originalWarn; }
db.exec("UPDATE cart_reservations SET checkout_attempt_id=NULL WHERE reservation_id='legacy'");
[status,data]=await req(hold,{method:'POST',body:replacement});assert.equal(status,201);
assert.equal(db.prepare("SELECT status FROM cart_reservations WHERE reservation_id='legacy'").get().status,'released');
console.log('PASS: atomic legacy replacement, protected hold rejection and rollback');
const lifecycle='/storefront/giraffe-packs/hold-lifecycle';
const packRid=data.reservationId;
const life=(action,reservationId=packRid,cartId=cid)=>req(lifecycle,{method:'POST',body:{action,reservationId,cartId}});
assert.equal((await life('status'))[1].reservation.reservationId,packRid);
assert.equal((await life('renew'))[0],409);
assert.equal((await life('release',packRid,'22345678-1234-4234-8234-123456789abc'))[0],409);
db.prepare("UPDATE cart_reservations SET expires_at=datetime('now','+20 seconds') WHERE reservation_id=?").run(packRid);
assert.equal((await life('renew'))[0],200);
assert.equal((await life('renew'))[0],409);
db.prepare("UPDATE cart_reservations SET checkout_attempt_id='protected' WHERE reservation_id=?").run(packRid);
assert.equal((await life('release'))[0],409);
db.prepare("UPDATE cart_reservations SET checkout_attempt_id=NULL WHERE reservation_id=?").run(packRid);
assert.equal((await life('release'))[0],200);
assert.equal((await life('status'))[1].reservation,null);
console.log('PASS: scoped pack lifecycle status, renewal and release');
