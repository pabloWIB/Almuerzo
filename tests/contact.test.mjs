import {test,beforeEach,afterEach} from 'node:test';
import assert from 'node:assert/strict';
import {createHmac} from 'node:crypto';
import handler from '../api/router.js';
import {validateContact,emailDocument} from '../lib/contact.mjs';

const origin='https://app.example.test',id='00000000-0000-4000-8000-000000000001',action='00000000-0000-4000-8000-000000000002';
const input={request_id:id,name:'Una persona',email:'READER@example.test',topic:'support',message:'No puedo guardar mis favoritos.',consent:true,website:''};
const ticket={id,request_id:id,reference:'MA-123456ABCDEF',...input,email:'reader@example.test',status:'open',notification_status:'pending',created_at:new Date().toISOString()};
const originalFetch=globalThis.fetch,keys=['APP_ORIGIN','SUPABASE_URL','SUPABASE_PUBLISHABLE_KEY','SUPABASE_SERVICE_ROLE_KEY','CONTACT_ENABLED','CONTACT_RATE_SECRET','CONTACT_ADMIN_EMAILS','RESEND_API_KEY','CONTACT_FROM_EMAIL','CONTACT_TO_EMAIL','CRON_SECRET','AUTH_EMAIL_READY'];let old;
keys.push('AUTH_PROTECTED_EMAILS');
beforeEach(()=>{old=Object.fromEntries(keys.map(k=>[k,process.env[k]]));Object.assign(process.env,{APP_ORIGIN:origin,SUPABASE_URL:'https://database.example.test',SUPABASE_PUBLISHABLE_KEY:'fixture-publishable',SUPABASE_SERVICE_ROLE_KEY:'fixture-private-key',CONTACT_ENABLED:'true',CONTACT_RATE_SECRET:'fixture-rate-secret-with-more-than-32-characters',CONTACT_ADMIN_EMAILS:'admin@example.test',CRON_SECRET:'fixture-cron-secret-with-more-than-32-characters'});delete process.env.RESEND_API_KEY;delete process.env.CONTACT_FROM_EMAIL;delete process.env.CONTACT_TO_EMAIL;globalThis.fetch=async()=>{throw Error('Unexpected network request');};});
afterEach(()=>{globalThis.fetch=originalFetch;for(const [k,v]of Object.entries(old))if(v===undefined)delete process.env[k];else process.env[k]=v;});
async function call(path,{method='GET',body,headers={}}={}){const req={url:'/api/'+path,method,body,headers:{origin,'content-type':'application/json',...headers},socket:{remoteAddress:'203.0.113.7'}};const res={statusCode:0,headers:{},setHeader(k,v){this.headers[k.toLowerCase()]=v;},end(value){this.raw=value;}};await handler(req,res);return {...res,value:res.headers['content-type']?.startsWith('application/json')?JSON.parse(res.raw):null};}
const upstream=fn=>{globalThis.fetch=async(url,options={})=>fn(String(url),options);};

test('contact validation rejects missing authorization, invalid topic, injection and honeypot before storage',()=>{
 assert.equal(validateContact(input).email,'reader@example.test');
 for(const value of [null,[],{...input,consent:false},{...input,topic:'unknown'},{...input,name:'a\r\nb'},{...input,email:'reader@example.test\r\nBcc:other@example.test'},{...input,message:'short'},{...input,website:'spam'},{...input,request_id:'not-a-uuid'}])assert.throws(()=>validateContact(value));
});
test('public config never exposes private keys or the administrator allowlist',async()=>{const result=await call('site');assert.equal(result.statusCode,200);assert.equal(result.value.contactReady,true);assert.equal(result.value.contactEmail,'team@wiblabs.com.co');assert.equal(result.value.whatsapp,'https://wa.me/573151450725');assert.ok(!JSON.stringify(result.value).includes('fixture-private-key'));assert.ok(!JSON.stringify(result.value).includes('admin@example.test'));assert.equal(result.headers['cache-control'],'no-store');});
test('disabled contact and foreign origins cannot create requests',async()=>{process.env.CONTACT_ENABLED='false';assert.equal((await call('contact',{method:'POST',body:input})).statusCode,503);process.env.CONTACT_ENABLED='true';assert.equal((await call('contact',{method:'POST',body:input,headers:{origin:'https://foreign.example.test'}})).statusCode,403);assert.equal((await call('contact',{method:'POST',body:{...input,consent:false}})).statusCode,400);});
test('a receipt requires successful database storage and returns no contact contents',async()=>{
 let payload;upstream((url,o)=>{assert.ok(url.endsWith('/rpc/submit_contact'));assert.equal(o.headers.Authorization,'Bearer fixture-private-key');payload=JSON.parse(o.body);return Response.json(ticket);});
 const result=await call('contact',{method:'POST',body:input});assert.equal(result.statusCode,201);assert.deepEqual(result.value,{received:true,reference:ticket.reference,notification:'pending'});assert.equal(payload.p_ip_hash,createHmac('sha256',process.env.CONTACT_RATE_SECRET).update('203.0.113.7').digest('hex'));assert.ok(!JSON.stringify(payload).includes('203.0.113.7'));assert.equal(payload.p_email,'reader@example.test');assert.equal(payload.p_consent_version,'2026-12-09');
 upstream(()=>Response.json({code:'P0429'},{status:400}));assert.equal((await call('contact',{method:'POST',body:input})).statusCode,429);
 upstream(()=>Response.json({code:'unavailable'},{status:503}));assert.equal((await call('contact',{method:'POST',body:input})).statusCode,503);
});
test('anonymous users and signed-in non-administrators cannot read the inbox',async()=>{
 assert.equal((await call('contact/admin')).statusCode,401);let reads=0;upstream(url=>{assert.ok(url.endsWith('/auth/v1/user'));reads++;return Response.json({id,email:'somebody@example.test'});});assert.equal((await call('contact/admin',{headers:{cookie:'ma_access=verified-session'}})).statusCode,403);assert.equal(reads,1);
});
test('allowlisted administrators can read bounded pages and invalid IDs never reach the database',async()=>{
 const seen=[];upstream(url=>{seen.push(url);if(url.endsWith('/auth/v1/user'))return Response.json({id,email:'admin@example.test'});return Response.json([ticket]);});
 const result=await call('contact/admin?status=open&offset=-10',{headers:{cookie:'ma_access=verified-session'}});assert.equal(result.statusCode,200);assert.equal(result.value.requests.length,1);assert.ok(seen.at(-1).includes('limit=25&offset=0&status=eq.open'));assert.equal(result.headers['cache-control'],'no-store');
 const prior=seen.length;assert.equal((await call('contact/admin/xyz',{headers:{cookie:'ma_access=verified-session'}})).statusCode,404);assert.equal(seen.length,prior+1);
});

test('the confirmed project administrator can read the inbox without replacing configured operators',async()=>{
 for(const email of ['pablonietoperez369@gmail.com','PabloNietoPerez369@gmail.com','admin@example.test']){
  const seen=[];upstream(url=>{seen.push(url);if(url.endsWith('/auth/v1/user'))return Response.json({id,email});return Response.json([ticket]);});
  const result=await call('contact/admin',{headers:{cookie:'ma_access=verified-session'}});assert.equal(result.statusCode,200);assert.equal(result.value.requests[0].reference,ticket.reference);assert.equal(seen.length,2);
 }
});

test('test aliases and other accounts never inherit the project administrator permission',async()=>{
 for(const email of ['pablonietoperez369+test@gmail.com','other@example.test','']){
  let reads=0;upstream(url=>{reads++;assert.ok(url.endsWith('/auth/v1/user'));return Response.json({id,email,user_metadata:{role:'admin',email:'pablonietoperez369@gmail.com'}});});
  assert.equal((await call('contact/admin',{headers:{cookie:'ma_access=verified-session'}})).statusCode,403);assert.equal(reads,1);
 }
 const result=await call('site');assert.ok(!JSON.stringify(result.value).includes('pablonietoperez369@gmail.com'));
});
test('email content escapes contact text and uses a full-width CTA',()=>{const html=emailDocument('Hello <script>',['<img src=x onerror=bad()>'],'Open','https://app.example.test');assert.ok(html.includes('&lt;script&gt;'));assert.ok(html.includes('&lt;img'));assert.ok(!html.includes('<script>'));assert.ok(html.includes('width:100%'));assert.ok(html.includes('>Open</a>'));const unsafe=emailDocument('Title',[],'Open','javascript:alert(1)');assert.ok(!unsafe.includes('javascript:'));assert.ok(!unsafe.includes('>Open</a>'));assert.ok(emailDocument('T',[],'Open','https://a.test',{code:'<b>1'}).includes('&lt;b&gt;1'));});
test('admin replies use stored recipient and fixed sender; confirmed retries never send twice',async()=>{
 Object.assign(process.env,{RESEND_API_KEY:'fixture-mail-key',CONTACT_FROM_EMAIL:'Almuerzo <contacto@example.test>',CONTACT_TO_EMAIL:'team@example.test'});let event=null,sends=0;
 upstream((url,o)=>{if(url.endsWith('/auth/v1/user'))return Response.json({id,email:'admin@example.test'});if(url==='https://api.resend.com/emails'){sends++;const mail=JSON.parse(o.body);assert.deepEqual(mail.to,['reader@example.test']);assert.equal(mail.from,process.env.CONTACT_FROM_EMAIL);assert.equal(o.headers['Idempotency-Key'],'contact-reply/'+action);return Response.json({id:'provider-message'});}if(url.includes('/contact_requests?'))return Response.json([ticket]);if(url.includes('/contact_events?')&&o.method==='PATCH'){event.status='sent';return Response.json(null);}if(url.endsWith('/contact_events')&&o.method==='POST'){event={id:action,...JSON.parse(o.body),created_at:new Date().toISOString()};return Response.json([event]);}if(url.includes('/contact_events?'))return Response.json(event?[event]:[]);throw Error('Unexpected route '+url);});
 const request={method:'POST',headers:{cookie:'ma_access=verified-session'},body:{action_id:action,message:'Gracias por avisar. Revisaremos el problema.',to:'attacker@example.test'}};
 assert.equal((await call('contact/admin/'+id+'/reply',request)).statusCode,200);assert.equal((await call('contact/admin/'+id+'/reply',request)).statusCode,200);assert.equal(sends,1);
});
test('failed email remains pending and a retry reuses the same idempotency key',async()=>{
 Object.assign(process.env,{RESEND_API_KEY:'fixture-mail-key',CONTACT_FROM_EMAIL:'Almuerzo <contacto@example.test>',CONTACT_TO_EMAIL:'team@example.test'});let event=null,sends=0;const ids=[];
 upstream((url,o)=>{if(url.endsWith('/auth/v1/user'))return Response.json({id,email:'admin@example.test'});if(url==='https://api.resend.com/emails'){ids.push(o.headers['Idempotency-Key']);return ++sends===1?Response.json({},{status:503}):Response.json({id:'provider-id'});}if(url.includes('/contact_requests?'))return Response.json([ticket]);if(url.includes('/contact_events?')&&o.method==='PATCH'){event.status='sent';return Response.json(null);}if(url.endsWith('/contact_events')&&o.method==='POST'){event={id:action,...JSON.parse(o.body),created_at:new Date().toISOString()};return Response.json([event]);}if(url.includes('/contact_events?'))return Response.json(event?[event]:[]);throw Error('Unexpected route '+url);});
 const request={method:'POST',headers:{cookie:'ma_access=verified-session'},body:{action_id:action,message:'Gracias por avisarnos del problema.'}};
 assert.equal((await call('contact/admin/'+id+'/reply',request)).value.error,'REPLY_PENDING');assert.equal(event.status,'pending');assert.equal((await call('contact/admin/'+id+'/reply',request)).statusCode,200);assert.deepEqual(ids,['contact-reply/'+action,'contact-reply/'+action]);
});
test('retention job requires its dedicated secret',async()=>{assert.equal((await call('cron/contact')).statusCode,401);upstream((url,o)=>{assert.ok(url.endsWith('/rpc/purge_contact'));return Response.json(2);});const result=await call('cron/contact',{headers:{authorization:'Bearer '+process.env.CRON_SECRET}});assert.equal(result.statusCode,200);assert.equal(result.value.deleted,2);});
test('account requests use isolated Resend email and never expose the generated code',async()=>{
 Object.assign(process.env,{AUTH_EMAIL_READY:'true',RESEND_API_KEY:'fixture-mail-key',CONTACT_FROM_EMAIL:'Almuerzo <team@example.test>',CONTACT_TO_EMAIL:'team@example.test'});
 assert.equal((await call('auth/request',{method:'POST',body:{email:'reader@example.test'}})).statusCode,400);
 const seen=[];upstream((url,o)=>{seen.push(url);if(url.endsWith('/rpc/reserve_login_email')){assert.equal(o.headers['Content-Profile'],'mi_almuerzo');return Response.json(null);}if(url.endsWith('/auth/v1/admin/generate_link')){const value=JSON.parse(o.body);assert.equal(value.data.mi_almuerzo_privacy_version,'2026-12-09');assert.equal(value.type,'magiclink');assert.ok(!o.headers['Content-Profile']);return Response.json({email_otp:'123456',user:{id}});}if(url==='https://api.resend.com/emails'){const value=JSON.parse(o.body);assert.deepEqual(value.to,['reader@example.test']);assert.ok(value.html.includes('123456'));return Response.json({id:'fixture-mail'});}throw Error('Unexpected request');});
 const result=await call('auth/request',{method:'POST',body:{email:'reader@example.test',acceptTerms:true}});assert.equal(result.statusCode,200);assert.deepEqual(result.value,{sent:true});assert.ok(!JSON.stringify(result.value).includes('123456'));assert.equal(seen.length,3);
});
test('login rate limit stops code generation and email delivery',async()=>{
 Object.assign(process.env,{AUTH_EMAIL_READY:'true',RESEND_API_KEY:'fixture-mail-key',CONTACT_FROM_EMAIL:'Almuerzo <team@example.test>',CONTACT_TO_EMAIL:'team@example.test'});let requests=0;
 upstream(url=>{requests++;assert.ok(url.endsWith('/rpc/reserve_login_email'));return Response.json({code:'P0429'},{status:400});});
 const result=await call('auth/request',{method:'POST',body:{email:'reader@example.test',acceptTerms:true}});assert.equal(result.statusCode,429);assert.equal(result.value.error,'AUTH_RATE_LIMIT');assert.equal(requests,1);
});
test('schema selection is explicit and app membership is created only on verified session access',async()=>{
 const seen=[];upstream((url,o)=>{seen.push({url,headers:o.headers});if(url.endsWith('/auth/v1/user'))return Response.json({id,email:'reader@example.test'});if(url.endsWith('/rpc/ensure_my_account'))return Response.json(null);if(url.includes('/profiles?'))return Response.json([]);throw Error('Unexpected request');});
 const result=await call('session',{headers:{cookie:'ma_access=verified-session'}});assert.equal(result.statusCode,200);assert.equal(seen[1].headers['Content-Profile'],'mi_almuerzo');assert.equal(seen[2].headers['Accept-Profile'],'mi_almuerzo');assert.ok(!seen[0].headers['Accept-Profile']);assert.equal(result.value.user.id,id);
});
test('an email provider failure never confirms that the login code was sent',async()=>{
 Object.assign(process.env,{AUTH_EMAIL_READY:'true',RESEND_API_KEY:'fixture-mail-key',CONTACT_FROM_EMAIL:'Almuerzo <team@example.test>',CONTACT_TO_EMAIL:'team@example.test'});
 upstream(url=>url.endsWith('/reserve_login_email')?Response.json(null):url.endsWith('/admin/generate_link')?Response.json({email_otp:'123456'}):Response.json({},{status:503}));
 const result=await call('auth/request',{method:'POST',body:{email:'reader@example.test',acceptTerms:true}});assert.equal(result.statusCode,503);assert.equal(result.value.error,'AUTH_EMAIL_UNAVAILABLE');assert.ok(!JSON.stringify(result.value).includes('123456'));
});
test('public login cannot generate a code for the protected WIB operator',async()=>{
 Object.assign(process.env,{AUTH_EMAIL_READY:'true',RESEND_API_KEY:'fixture-mail-key',CONTACT_FROM_EMAIL:'Almuerzo <team@example.test>',CONTACT_TO_EMAIL:'team@example.test',AUTH_PROTECTED_EMAILS:'operator@example.test'});
 let requests=0;upstream(()=>{requests++;return Response.json({});});
 const result=await call('auth/request',{method:'POST',body:{email:'OPERATOR@example.test',acceptTerms:true}});assert.equal(result.statusCode,403);assert.equal(requests,0);
});
