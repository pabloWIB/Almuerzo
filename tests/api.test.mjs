import {test,after,before} from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import handler from '../api/router.js';
let server,origin;
const originalFetch=globalThis.fetch;
before(async()=>{server=http.createServer(handler);await new Promise(r=>server.listen(0,'127.0.0.1',r));origin='http://127.0.0.1:'+server.address().port;process.env.APP_ORIGIN=origin;process.env.SUPABASE_URL='https://test-project.supabase.co';process.env.SUPABASE_PUBLISHABLE_KEY='sb_publishable_test';process.env.AUTH_EMAIL_READY='true';});
after(async()=>{globalThis.fetch=originalFetch;await new Promise(r=>server.close(r));});
function upstream(fn){globalThis.fetch=async(input,options)=>{if(String(input).startsWith('https://test-project.supabase.co'))return fn(String(input),options);return originalFetch(input,options);};}
const call=(path,options={})=>originalFetch(origin+'/api/'+path,options);
const signed={Cookie:'ma_access=valid',Origin:()=>origin,'Content-Type':'application/json'};
function headers(extra={}){return {...signed,Origin:origin,...extra};}
test('mutations reject missing and foreign origins',async()=>{
 assert.equal((await call('auth/request',{method:'POST',headers:{'Content-Type':'application/json'},body:'{}'})).status,403);
 assert.equal((await call('auth/request',{method:'POST',headers:headers({Origin:'https://foreign.example'}),body:'{}'})).status,403);
});
test('email login does not pretend to send when SMTP is not configured',async()=>{
 process.env.AUTH_EMAIL_READY='false';const r=await call('auth/request',{method:'POST',headers:headers(),body:JSON.stringify({email:'person@example.test'})});assert.equal(r.status,503);assert.equal((await r.json()).error,'EMAIL_NOT_CONFIGURED');process.env.AUTH_EMAIL_READY='true';
});
test('verified sessions use HttpOnly cookies and never return tokens to browser JS',async()=>{
 upstream(()=>Response.json({access_token:'private-access',refresh_token:'private-refresh',expires_in:3600,user:{id:'person-a'}}));
 const r=await call('auth/verify',{method:'POST',headers:headers(),body:JSON.stringify({email:'person@example.test',token:'123456'})});
 assert.equal(r.status,200);assert.deepEqual(await r.json(),{signedIn:true});const setCookies=r.headers.getSetCookie();assert.equal(setCookies.length,2);assert.ok(setCookies.every(x=>x.includes('HttpOnly')&&x.includes('SameSite=Lax')));
});
test('account switching in another tab cannot write old data to the new account',async()=>{
 let writes=0;upstream((url)=>{if(url.endsWith('/auth/v1/user'))return Response.json({id:'person-b'});writes++;return Response.json({});});
 const r=await call('state',{method:'PUT',headers:headers(),body:JSON.stringify({user_id:'person-a',revision:0,decisions:{'63':'yes'},winners:{}})});assert.equal(r.status,409);assert.equal((await r.json()).error,'ACCOUNT_CHANGED');assert.equal(writes,0);
 const get=await call('state?account=person-a',{headers:headers()});assert.equal(get.status,409);
});
test('database revision conflicts return an explicit retryable conflict',async()=>{
 upstream((url)=>url.endsWith('/auth/v1/user')?Response.json({id:'person-a'}):Response.json({code:'40001'},{status:400}));
 const r=await call('state',{method:'PUT',headers:headers(),body:JSON.stringify({user_id:'person-a',revision:0,decisions:{'63':'yes'},winners:{}})});assert.equal(r.status,409);assert.equal((await r.json()).error,'STATE_CONFLICT');
});
test('invalid state is rejected before any data write',async()=>{
 let writes=0;upstream((url)=>{if(url.endsWith('/auth/v1/user'))return Response.json({id:'person-a'});writes++;return Response.json({});});
 const r=await call('state',{method:'PUT',headers:headers(),body:JSON.stringify({user_id:'person-a',revision:0,decisions:{'not-a-product':'yes'}})});assert.equal(r.status,400);assert.equal(writes,0);
});
test('expired sessions refresh and return only the owner state',async()=>{
 const seen=[];upstream((url,options)=>{seen.push({url,auth:options.headers.Authorization});if(url.endsWith('/auth/v1/user'))return Response.json({},{status:401});if(url.includes('/auth/v1/token?'))return Response.json({access_token:'fresh',refresh_token:'fresh-refresh',expires_in:3600,user:{id:'person-a'}});return Response.json([{decisions:{'63':'yes'},winners:{},revision:1}]);});
 const r=await call('state?account=person-a',{headers:headers({Cookie:'ma_access=expired; ma_refresh=refresh'})});assert.equal(r.status,200);assert.equal((await r.json()).revision,1);assert.ok(seen.at(-1).url.includes('user_id=eq.person-a'));assert.equal(seen.at(-1).auth,'Bearer fresh');assert.equal(r.headers.getSetCookie().length,2);
});
test('photo proxy uses known catalog sources and serves bounded raster images',async()=>{
 let seen='';globalThis.fetch=async(input,options)=>{if(String(input).startsWith('https://us-mia-1.linodeobjects.com/')){seen=String(input);return new Response(new Uint8Array([255,216,255,217]),{headers:{'Content-Type':'image/jpeg'}});}return originalFetch(input,options);};
 const missing=await call('photo/unknown');assert.equal(missing.status,404);assert.equal(seen,'');
 const r=await call('photo/63');assert.equal(r.status,200);assert.equal(r.headers.get('Content-Type'),'image/jpeg');assert.ok(r.headers.get('Cache-Control').includes('public'));assert.ok(seen.includes('/crepes-main/product/'));assert.equal((await r.arrayBuffer()).byteLength,4);
});
test('photo proxy rejects non-image upstream content',async()=>{
 globalThis.fetch=async(input,options)=>String(input).startsWith('https://us-mia-1.linodeobjects.com/')?new Response('<script>bad</script>',{headers:{'Content-Type':'text/html'}}):originalFetch(input,options);
 const r=await call('photo/63');assert.equal(r.status,502);assert.equal(r.headers.get('Cache-Control'),'no-store');
});
