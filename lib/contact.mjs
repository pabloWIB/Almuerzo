import {createHmac} from 'node:crypto';
import {HttpError} from './http.mjs';
import {session,schemaHeaders} from './supabase.mjs';
import {LEGAL_VERSION,publicSite} from './site.mjs';
export const TOPICS={support:'Problema con la aplicación',menu:'Corrección del menú',suggestion:'Sugerencia',privacy:'Consulta de privacidad',deletion:'Solicitud de eliminación',business:'Contacto con WIB',other:'Otro'};
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
export const escapeHtml=s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
export function validateContact(input){
 if(!input||typeof input!=='object'||Array.isArray(input))throw new HttpError(400,'INVALID_FORM','Formulario no válido.');
 if(input.website)throw new HttpError(400,'INVALID_FORM','Formulario no válido.');
 const request_id=String(input.request_id||''),name=String(input.name||'').trim(),email=String(input.email||'').trim().toLowerCase(),topic=String(input.topic||''),message=String(input.message||'').trim();
 if(!UUID.test(request_id))throw new HttpError(400,'INVALID_FORM','Recarga el formulario.');
 if(name.length<2||name.length>80||/[\u0000-\u001f]/.test(name))throw new HttpError(400,'INVALID_NAME','Escribe un nombre de 2 a 80 caracteres.');
 if(email.length>254||!/^\S+@[^\s@]+\.[^\s@]+$/.test(email)||/[\r\n]/.test(email))throw new HttpError(400,'INVALID_EMAIL','Escribe un correo válido.');
 if(!Object.hasOwn(TOPICS,topic))throw new HttpError(400,'INVALID_TOPIC','Elige un motivo de contacto.');
 if(message.length<20||message.length>5000||/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(message))throw new HttpError(400,'INVALID_MESSAGE','Escribe un mensaje de 20 a 5000 caracteres.');
 if(input.consent!==true)throw new HttpError(400,'CONSENT_REQUIRED','Autoriza el uso de tus datos para atender el mensaje.');
 return {request_id,name,email,topic,message,consent_version:LEGAL_VERSION};
}
export async function privateDb(path,{method='GET',body,headers={}}={}){
 const key=process.env.SUPABASE_SERVICE_ROLE_KEY,base=process.env.SUPABASE_URL?.replace(/\/$/,'');
 if(!key||!base)throw new HttpError(503,'CONTACT_NOT_CONFIGURED','El formulario no está disponible por ahora.');
 if(!base.startsWith('https://')&&!(process.env.NODE_ENV==='test'&&base.startsWith('http://127.0.0.1:')))throw new HttpError(503,'INVALID_DATABASE_URL');
 let response;try{response=await fetch(base+'/rest/v1/'+path,{method,headers:{apikey:key,Authorization:'Bearer '+key,'Content-Type':'application/json',...schemaHeaders(method),...headers},body:body===undefined?undefined:JSON.stringify(body),signal:AbortSignal.timeout(12000)});}catch{throw new HttpError(503,'CONTACT_UNAVAILABLE','No pudimos registrar el mensaje. Inténtalo de nuevo.');}
 const value=await response.json().catch(()=>null);if(!response.ok){if(value?.code==='P0429')throw new HttpError(429,'CONTACT_RATE_LIMIT','Has enviado varios mensajes. Espera antes de volver a intentarlo.');if(value?.code==='23505')throw new HttpError(409,'DUPLICATE_REQUEST','La referencia ya existe.');throw new HttpError(503,'CONTACT_UNAVAILABLE','No pudimos completar la solicitud.');}return value;
}
function mailReady(){return !!(process.env.RESEND_API_KEY&&process.env.CONTACT_FROM_EMAIL&&process.env.CONTACT_TO_EMAIL);}
export function emailDocument(title,paragraphs,label='Abrir Almuerzo',url=process.env.APP_ORIGIN){
 const content=paragraphs.map(p=>`<p style="font:16px/1.6 Arial,Helvetica,sans-serif;color:#000;margin:0 0 20px;white-space:pre-wrap">${escapeHtml(p)}</p>`).join('');
 const safeUrl=String(url||'').startsWith('https://')?url:null;
 return `<!doctype html><html lang="es"><body style="margin:0;padding:0;background:#fff;color:#000;font-family:Arial,Helvetica,sans-serif"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="width:100%;border-collapse:collapse"><tr><td style="padding:0"><h1 style="font:600 24px/1.3 Arial,Helvetica,sans-serif;margin:24px 0;color:#000">${escapeHtml(title)}</h1>${content}${safeUrl?`<a href="${escapeHtml(safeUrl)}" style="display:block;box-sizing:border-box;width:100%;padding:16px 0;text-align:center;background:#000;color:#fff;text-decoration:none;border:0;border-radius:0;font:600 16px/1.5 Arial,Helvetica,sans-serif">${escapeHtml(label)}</a>`:''}<p style="font:14px/1.6 Arial,Helvetica,sans-serif;color:#000;margin:24px 0">Almuerzo por WIB Labs</p></td></tr></table></body></html>`;
}
export async function sendMail({to,subject,html,text,id,replyTo}){
 if(!mailReady())return null;
 const from=process.env.CONTACT_FROM_EMAIL;
 if(/[\r\n]/.test(from)||/[\r\n]/.test(String(to)))throw new HttpError(503,'MAIL_NOT_CONFIGURED');
 let response;try{response=await fetch('https://api.resend.com/emails',{method:'POST',headers:{Authorization:'Bearer '+process.env.RESEND_API_KEY,'Content-Type':'application/json','Idempotency-Key':id},body:JSON.stringify({from,to:[to],subject,html,text,...(replyTo?{reply_to:replyTo}:{})}),signal:AbortSignal.timeout(12000)});}catch(e){console.error('[resend] sin respuesta:',e?.name||'error');return null;}
 if(!response.ok){let detail='';try{detail=(await response.text()).slice(0,300);}catch{}console.error('[resend] rechazado',response.status,detail);return null;}
 return (await response.json()).id||null;
}
export async function notifyContact(ticket){
 if(ticket.notification_status==='sent')return {notification:'sent'};
 if(Date.now()-Date.parse(ticket.created_at)>23*60*60*1000)return {notification:'pending'};
 if(!mailReady())return {notification:'pending'};
 const paragraphs=[`Referencia: ${ticket.reference}`,`Nombre: ${ticket.name}`,`Correo: ${ticket.email}`,`Motivo: ${TOPICS[ticket.topic]}`,ticket.message];
 const sent=await sendMail({to:process.env.CONTACT_TO_EMAIL,subject:`${ticket.reference} | ${TOPICS[ticket.topic]}`,html:emailDocument('Nueva solicitud | Almuerzo',paragraphs,'Abrir bandeja',process.env.APP_ORIGIN+'/contacto/gestion'),text:paragraphs.join('\n\n'),id:'contact-notify/'+ticket.id,replyTo:ticket.email});
 if(sent){await privateDb('contact_requests?id=eq.'+ticket.id,{method:'PATCH',body:{notification_status:'sent',notification_provider_id:sent}});return {notification:'sent'};}
 return {notification:'pending'};
}
export async function submitContact(req,input){
 if(!publicSite().contactReady)throw new HttpError(503,'CONTACT_NOT_CONFIGURED','El formulario no está disponible por ahora. Puedes usar los canales de WIB.');
 const value=validateContact(input),ip=String(req.headers['x-forwarded-for']||req.socket?.remoteAddress||'unknown').split(',')[0].trim();
 const hash=createHmac('sha256',process.env.CONTACT_RATE_SECRET).update(ip).digest('hex');
 const ticket=await privateDb('rpc/submit_contact',{method:'POST',body:{p_request_id:value.request_id,p_name:value.name,p_email:value.email,p_topic:value.topic,p_message:value.message,p_consent_version:value.consent_version,p_ip_hash:hash}});
 let notification='pending';try{notification=(await notifyContact(ticket)).notification;}catch{}
 return {received:true,reference:ticket.reference,notification};
}
export async function requireContactAdmin(req,res){
 const auth=await session(req,res);const allowed=String(process.env.CONTACT_ADMIN_EMAILS||'').split(',').map(x=>x.trim().toLowerCase()).filter(Boolean);
 if(!auth.user.email||!allowed.includes(auth.user.email.toLowerCase()))throw new HttpError(403,'ADMIN_REQUIRED','Esta bandeja es privada.');return auth;
}
export async function contactList(query){
 const status=query.get('status')||'open';if(!['all','open','in_progress','resolved','spam'].includes(status))throw new HttpError(400,'INVALID_STATUS');
 const offset=Math.min(10000,Math.max(0,parseInt(query.get('offset')||'0',10)||0));
 const rows=await privateDb('contact_requests?select=id,reference,name,email,topic,message,status,notification_status,created_at&order=created_at.desc&limit=25&offset='+offset+(status==='all'?'':'&status=eq.'+status));return {requests:rows,nextOffset:rows.length===25?offset+25:null};
}
export async function contactDetail(id){if(!UUID.test(id))throw new HttpError(404,'NOT_FOUND');const rows=await privateDb('contact_requests?select=*&id=eq.'+id);if(!rows?.[0])throw new HttpError(404,'NOT_FOUND');const events=await privateDb('contact_events?select=id,action_id,kind,body,status,created_at&request_id=eq.'+id+'&order=created_at.asc');return {request:rows[0],events};}
export async function contactStatus(id,status){if(!UUID.test(id)||!['open','in_progress','resolved','spam'].includes(status))throw new HttpError(400,'INVALID_STATUS');const rows=await privateDb('contact_requests?id=eq.'+id,{method:'PATCH',body:{status},headers:{Prefer:'return=representation'}});if(!rows?.[0])throw new HttpError(404,'NOT_FOUND');return {request:rows[0]};}
export async function replyContact(id,input,admin){
 const action=String(input.action_id||''),message=String(input.message||'').trim();if(!UUID.test(id)||!UUID.test(action)||message.length<10||message.length>5000)throw new HttpError(400,'INVALID_REPLY','Escribe una respuesta de 10 a 5000 caracteres.');
 if(!mailReady())throw new HttpError(503,'MAIL_NOT_CONFIGURED','El envío de respuestas aún no está configurado.');
 const {request:ticket}=await contactDetail(id);const existing=await privateDb('contact_events?request_id=eq.'+id+'&action_id=eq.'+action+'&limit=1');let event=existing?.[0];
 if(event&&event.body!==message)throw new HttpError(409,'REPLY_CHANGED','La referencia pertenece a otra respuesta.');
 if(event?.status==='sent')return {sent:true};
 if(event&&Date.now()-Date.parse(event.created_at)>23*60*60*1000)throw new HttpError(409,'REPLY_REVIEW_REQUIRED','Revisa la entrega en el proveedor antes de reenviar esta respuesta antigua.');
 if(!event){const rows=await privateDb('contact_events',{method:'POST',body:{request_id:id,action_id:action,kind:'reply',body:message,actor_id:admin.user.id,status:'pending'},headers:{Prefer:'return=representation'}});event=rows[0];}
 const paragraphs=[`Referencia: ${ticket.reference}`,message];
 const sent=await sendMail({to:ticket.email,subject:'Respuesta '+ticket.reference+' | Almuerzo',html:emailDocument('Respuesta de WIB Labs',paragraphs,'Abrir Almuerzo'),text:paragraphs.join('\n\n'),id:'contact-reply/'+action,replyTo:process.env.CONTACT_TO_EMAIL});
 if(!sent)throw new HttpError(503,'REPLY_PENDING','La respuesta quedó guardada y pendiente de envío. Puedes reintentar.');
 await privateDb('contact_events?id=eq.'+event.id,{method:'PATCH',body:{status:'sent',provider_id:sent}});await privateDb('contact_requests?id=eq.'+id,{method:'PATCH',body:{status:'resolved'}});return {sent:true};
}
