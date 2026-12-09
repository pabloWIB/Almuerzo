import {test,after,before} from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import handler from '../api/router.js';
import {parseAvatar,randomAvatar,dicebearUrl,avatarSrc,DEFAULT_AVATAR,AVATAR_FEATURES} from '../public/avatar-spec.mjs';
import {validateProfile} from '../lib/catalog.mjs';
let server,origin;const originalFetch=globalThis.fetch;
before(async()=>{server=http.createServer(handler);await new Promise(r=>server.listen(0,'127.0.0.1',r));origin='http://127.0.0.1:'+server.address().port;});
after(async()=>{globalThis.fetch=originalFetch;await new Promise(r=>server.close(r));});
function dicebear(fn){globalThis.fetch=async(input,options)=>String(input).startsWith('https://api.dicebear.com/')?fn(String(input)):originalFetch(input,options);}
const profile=avatar=>({display_name:'Ana',username:'ana_1',avatar,city_id:'bogota',is_public:false});

test('avatars cover every Notionists option and old profiles stay valid',()=>{
 assert.deepEqual(AVATAR_FEATURES.map(f=>f.options.length),[64,5,13,30,20,25,11,12,10,3]);
 for(let i=0;i<200;i++){const v=randomAvatar();assert.ok(parseAvatar(v),v);assert.equal(validateProfile(profile(v)).avatar,v);}
 assert.equal(validateProfile(profile('coral')).avatar,'coral');assert.equal(avatarSrc('coral'),'/avatars/coral.svg');
 for(const bad of ['n-0-1-1-1-1-1-0-0-0-0-1-0','n-65-1-1-1-1-1-0-0-0-0-1-0','n-2-1-1-1-1-1-0-0-0-0-11-0','n-2-1-1-1-1-1-0-0-0-0-1-2','n-2-1','../x','<svg>',42])assert.throws(()=>validateProfile(profile(bad)));
 const url=new URL(dicebearUrl('n-64-5-13-30-20-25-11-12-10-3-10-1'));assert.equal(url.searchParams.get('hair'),'variant63');assert.equal(url.searchParams.get('bodyIcon'),'saturn');assert.equal(url.searchParams.get('flip'),'true');
 assert.equal(new URL(dicebearUrl(DEFAULT_AVATAR)).searchParams.get('glassesProbability'),'0');
});
test('avatar proxy serves only validated SVG without visitor data',async()=>{
 let seen;dicebear(url=>{seen=url;return new Response('<svg xmlns="http://www.w3.org/2000/svg"><rect/></svg>',{headers:{'content-type':'image/svg+xml'}});});
 const ok=await originalFetch(origin+'/api/avatar/'+DEFAULT_AVATAR,{headers:{Cookie:'ma_access=secret'}});assert.equal(ok.status,200);assert.equal(ok.headers.get('content-type'),'image/svg+xml');assert.match(ok.headers.get('content-security-policy'),/default-src 'none'/);
 assert.equal(seen,dicebearUrl(DEFAULT_AVATAR));
 assert.equal((await originalFetch(origin+'/api/avatar/coral')).status,404);assert.equal((await originalFetch(origin+'/api/avatar/n-99')).status,404);
 dicebear(()=>new Response('<svg onload="alert(1)"></svg>',{headers:{'content-type':'image/svg+xml'}}));assert.equal((await originalFetch(origin+'/api/avatar/'+DEFAULT_AVATAR)).status,502);
});
