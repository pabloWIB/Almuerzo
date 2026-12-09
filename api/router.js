import {body,json,assertOrigin,HttpError,setSession} from '../lib/http.mjs';
import {supabase,session,configured} from '../lib/supabase.mjs';
import {cities,cityIds,avatars,products,validateState,validateProfile} from '../lib/catalog.mjs';
import {publicSite} from '../lib/site.mjs';
import {TOPICS,submitContact,requireContactAdmin,contactList,contactDetail,contactStatus,replyContact,notifyContact} from '../lib/contact.mjs';
import {privateDb} from '../lib/contact.mjs';
import {timingSafeEqual} from 'node:crypto';
import {emailReady,requestLoginEmail} from '../lib/auth-email.mjs';
import {homeFonts} from '../lib/home-fonts.mjs';
import {dicebearUrl} from '../public/avatar-spec.mjs';
export default async function handler(req,res){
 try{
  const url=new URL(req.url,'http://localhost'),rewritten=url.searchParams.get('route'),path=(url.pathname.startsWith('/api/router')&&rewritten!==null?rewritten:url.pathname.replace(/^\/api\/?/,'')).replace(/\/$/,''),method=req.method;url.searchParams.delete('route');
  if(!['GET','POST','PUT'].includes(method))throw new HttpError(405,'METHOD_NOT_ALLOWED');
  if(method!=='GET')assertOrigin(req);
  if(method==='GET'&&path.startsWith('font/')){const name=path.slice(5);if(!Object.hasOwn(homeFonts,name))throw new HttpError(404,'NOT_FOUND');res.statusCode=200;res.setHeader('Content-Type','font/woff2');res.setHeader('Cache-Control','public, max-age=31536000, immutable');res.setHeader('X-Content-Type-Options','nosniff');return res.end(Buffer.from(homeFonts[name],'base64'));}
  if(method==='GET'&&path==='cron/contact'){
   const secret=process.env.CRON_SECRET||'',authorization=String(req.headers.authorization||''),expected='Bearer '+secret;
   if(secret.length<32||Buffer.byteLength(authorization)!==Buffer.byteLength(expected)||!timingSafeEqual(Buffer.from(authorization),Buffer.from(expected)))throw new HttpError(401,'UNAUTHORIZED');
   return json(res,200,{deleted:await privateDb('rpc/purge_contact',{method:'POST',body:{}})});
  }
  if(method==='GET'&&path==='site')return json(res,200,{...publicSite(),topics:TOPICS});
  if(method==='POST'&&path==='contact')return json(res,201,await submitContact(req,await body(req)));
  if(path==='contact/admin'||path.startsWith('contact/admin/')){
   const admin=await requireContactAdmin(req,res);
   if(method==='GET'&&path==='contact/admin')return json(res,200,await contactList(url.searchParams));
   const match=path.match(/^contact\/admin\/([0-9a-f-]+)(?:\/(status|reply|notify))?$/i);if(!match)throw new HttpError(404,'NOT_FOUND');
   const [,id,action]=match;
   if(method==='GET'&&!action)return json(res,200,await contactDetail(id));
   if(method==='POST'&&action==='status')return json(res,200,await contactStatus(id,(await body(req)).status));
   if(method==='POST'&&action==='reply')return json(res,200,await replyContact(id,await body(req),admin));
   if(method==='POST'&&action==='notify'){const ticket=(await contactDetail(id)).request;if(ticket.notification_status==='sent')return json(res,200,{notification:'sent'});if(Date.now()-Date.parse(ticket.created_at)>23*60*60*1000)throw new HttpError(409,'NOTIFICATION_REVIEW_REQUIRED','Revisa la entrega en el proveedor antes de reenviar una notificación antigua.');return json(res,200,await notifyContact(ticket));}
   throw new HttpError(405,'METHOD_NOT_ALLOWED');
  }
  if(method==='GET'&&path.startsWith('avatar/')){
   const source=dicebearUrl(path.slice(7));if(!source)throw new HttpError(404,'NOT_FOUND');
   let upstream;try{upstream=await fetch(source,{redirect:'error',signal:AbortSignal.timeout(8000)});}catch{throw new HttpError(502,'AVATAR_UNAVAILABLE','Avatar no disponible.');}
   const type=String(upstream.headers.get('content-type')||'').split(';')[0],text=upstream.ok?await upstream.text():'';
   if(type!=='image/svg+xml'||!text.startsWith('<svg')||text.length>200000||/<script|<foreignObject|\son[a-z]+=|javascript:/i.test(text))throw new HttpError(502,'AVATAR_UNAVAILABLE','Avatar no disponible.');
   res.statusCode=200;res.setHeader('Content-Type','image/svg+xml');res.setHeader('Cache-Control','public, max-age=31536000, immutable');res.setHeader('Content-Security-Policy',"default-src 'none'; style-src 'unsafe-inline'");res.setHeader('X-Content-Type-Options','nosniff');return res.end(text);
  }
  if(method==='GET'&&path.startsWith('photo/')){
   const id=path.slice(6),product=products.find(p=>p.id===id);if(!product)throw new HttpError(404,'NOT_FOUND');
   const source=product.remoteImage;if(!source||!['us-mia-1.linodeobjects.com','crepes-main.us-mia-1.linodeobjects.com'].includes(new URL(source).hostname))throw new HttpError(404,'NOT_FOUND');
   let upstream;try{upstream=await fetch(source,{redirect:'error',signal:AbortSignal.timeout(12000)});}catch{throw new HttpError(502,'PHOTO_UNAVAILABLE','Foto no disponible.');}
   const type=String(upstream.headers.get('content-type')||'').split(';')[0];
   if(!upstream.ok||!['image/jpeg','image/png','image/webp','image/avif'].includes(type))throw new HttpError(502,'PHOTO_UNAVAILABLE');
   if(Number(upstream.headers.get('content-length')||0)>2000000){await upstream.body?.cancel();throw new HttpError(502,'PHOTO_TOO_LARGE');}
   const chunks=[];let size=0;for await(const chunk of upstream.body){size+=chunk.length;if(size>2000000)throw new HttpError(502,'PHOTO_TOO_LARGE');chunks.push(chunk);}
   res.statusCode=200;res.setHeader('Content-Type',type);res.setHeader('Cache-Control','public, max-age=86400, s-maxage=604800, stale-while-revalidate=86400');res.setHeader('X-Content-Type-Options','nosniff');return res.end(Buffer.concat(chunks));
  }
  if(method==='GET'&&path==='config')return json(res,200,{accounts:configured(),emailReady:emailReady(),cities,avatars});
  if(method==='GET'&&path==='session'){
   if(!configured())return json(res,200,{user:null,profile:null});
   const s=await session(req,res,false);if(!s)return json(res,200,{user:null,profile:null});
   await supabase('/rest/v1/rpc/ensure_my_account',{method:'POST',token:s.token,body:{}});
   const profiles=await supabase('/rest/v1/profiles?select=id,username,display_name,avatar,city_id,is_public&id=eq.'+encodeURIComponent(s.user.id),{token:s.token});
   return json(res,200,{user:{id:s.user.id,email:s.user.email},profile:profiles?.[0]||null});
  }
  if(method==='POST'&&path==='auth/request')return json(res,200,await requestLoginEmail(req,await body(req)));
  if(method==='POST'&&path==='auth/verify'){
   const value=await body(req),email=String(value.email||'').trim().toLowerCase(),token=String(value.token||'').trim();
   if(!/^\d{6,8}$/.test(token)||!/^\S+@[^\s@]+\.[^\s@]+$/.test(email))throw new HttpError(400,'INVALID_CODE','Revisa el correo y el código.');
   let verified;try{verified=await supabase('/auth/v1/verify',{method:'POST',body:{email,token,type:'email'}});}catch(e){if([400,401,403].includes(e.status))throw new HttpError(400,'INVALID_CODE','El código no es válido o ha caducado.');throw e;}
   setSession(req,res,verified);return json(res,200,{signedIn:true});
  }
  if(method==='POST'&&path==='auth/logout'){
   const s=await session(req,res,false);if(s)try{await supabase('/auth/v1/logout?scope=local',{method:'POST',token:s.token});}catch(e){if(![401,403].includes(e.status))throw e;}
   setSession(req,res,null);return json(res,200,{signedOut:true});
  }
  if(method==='GET'&&path==='state'){
   const s=await session(req,res);if(url.searchParams.get('account')!==s.user.id)throw new HttpError(409,'ACCOUNT_CHANGED','La cuenta cambió en otra pestaña. Recarga la página.');const rows=await supabase('/rest/v1/user_states?select=decisions,winners,revision,updated_at&user_id=eq.'+encodeURIComponent(s.user.id),{token:s.token});
   return json(res,200,rows?.[0]||{decisions:{},winners:{},revision:0});
  }
  if(method==='PUT'&&path==='state'){
   const s=await session(req,res);const input=await body(req);if(input.user_id!==s.user.id)throw new HttpError(409,'ACCOUNT_CHANGED','La cuenta cambió en otra pestaña. Recarga la página.');let value;try{value=validateState(input);}catch(e){if(e instanceof HttpError)throw e;throw new HttpError(400,e.message,'Elecciones no válidas.');}
   const updated=await supabase('/rest/v1/rpc/save_my_state',{method:'POST',token:s.token,body:{p_expected_revision:value.revision,p_decisions:value.decisions,p_winners:value.winners}});
   return json(res,200,updated);
  }
  if(method==='PUT'&&path==='profile'){
   const s=await session(req,res);const input=await body(req);if(input.user_id!==s.user.id)throw new HttpError(409,'ACCOUNT_CHANGED','La cuenta cambió en otra pestaña. Recarga la página.');let profile;try{profile=validateProfile(input);}catch(e){if(e instanceof HttpError)throw e;throw new HttpError(400,e.message,e.message==='INVALID_USERNAME'?'Usa de 3 a 24 letras minúsculas, números o guion bajo.':'Revisa los datos del perfil.');}
   const rows=await supabase('/rest/v1/profiles?id=eq.'+encodeURIComponent(s.user.id),{method:'PATCH',token:s.token,body:profile,headers:{Prefer:'return=representation'}});
   return json(res,200,{profile:rows?.[0]});
  }
  if(method==='GET'&&path==='people'){
   const city=url.searchParams.get('city')||'',offset=Math.max(0,Math.min(10000,parseInt(url.searchParams.get('offset')||'0',10)||0));
   if(city&&!cityIds.has(city))throw new HttpError(400,'INVALID_CITY');
   const rows=await supabase('/rest/v1/profiles?select=username,display_name,avatar,city_id&is_public=eq.true&username=not.is.null&order=updated_at.desc&limit=20&offset='+offset+(city?'&city_id=eq.'+encodeURIComponent(city):''));
   return json(res,200,{people:rows,nextOffset:rows.length===20?offset+20:null});
  }
  if(method==='GET'&&path.startsWith('people/')){
   const username=decodeURIComponent(path.slice(7));if(!/^[a-z0-9][a-z0-9_]{2,23}$/.test(username))throw new HttpError(404,'NOT_FOUND');
   const result=await supabase('/rest/v1/rpc/public_profile',{method:'POST',body:{p_username:username}});
   if(!result)throw new HttpError(404,'NOT_FOUND','Este perfil no está disponible.');return json(res,200,result);
  }
  if(method==='GET'&&path==='popular'){
   const city=url.searchParams.get('city')||null;if(city&&!cityIds.has(city))throw new HttpError(400,'INVALID_CITY');
   const rows=await supabase('/rest/v1/rpc/popular_products',{method:'POST',body:{p_city:city}});return json(res,200,{products:rows});
  }
  throw new HttpError(404,'NOT_FOUND');
 }catch(e){const status=e instanceof HttpError?e.status:500;if(status>=500)console.error(JSON.stringify({event:'api_error',code:e.code||'INTERNAL_ERROR'}));return json(res,status,{error:e instanceof HttpError?e.code:'INTERNAL_ERROR',message:e instanceof HttpError?e.message:'No pudimos completar la solicitud.'});}
}
