import {createHmac,randomUUID} from 'node:crypto';
import {HttpError} from './http.mjs';
import {configured,supabase} from './supabase.mjs';
import {privateDb,sendMail,emailDocument} from './contact.mjs';
import {LEGAL_VERSION} from './site.mjs';
export function emailReady(){return configured()&&process.env.AUTH_EMAIL_READY==='true'&&!!process.env.SUPABASE_SERVICE_ROLE_KEY&&!!process.env.RESEND_API_KEY&&!!process.env.CONTACT_FROM_EMAIL&&!!process.env.CONTACT_TO_EMAIL&&String(process.env.CONTACT_RATE_SECRET||'').length>=32;}
export async function requestLoginEmail(req,input){
 if(!emailReady())throw new HttpError(503,'EMAIL_NOT_CONFIGURED','El acceso por correo está pendiente de configuración. Puedes continuar como invitado.');
 if(!input||typeof input!=='object'||input.acceptTerms!==true)throw new HttpError(400,'CONSENT_REQUIRED','Acepta los términos y la política de privacidad para continuar.');
 const email=String(input.email||'').trim().toLowerCase();if(email.length>254||!/^\S+@[^\s@]+\.[^\s@]+$/.test(email))throw new HttpError(400,'INVALID_EMAIL','Escribe un correo válido.');
 const protectedEmails=String(process.env.AUTH_PROTECTED_EMAILS||'').split(',').map(x=>x.trim().toLowerCase()).filter(Boolean);
 if(protectedEmails.includes(email))throw new HttpError(403,'AUTH_ACCOUNT_UNAVAILABLE','Usa otra dirección de correo para esta aplicación.');
 const ip=String(req.headers['x-forwarded-for']||req.socket?.remoteAddress||'unknown').split(',')[0].trim();
 const hash=value=>createHmac('sha256',process.env.CONTACT_RATE_SECRET).update(value).digest('hex');
 try{await privateDb('rpc/reserve_login_email',{method:'POST',body:{p_ip_hash:hash('login-ip:'+ip),p_email_hash:hash('login-email:'+email)}});}catch(e){if(e.code==='CONTACT_RATE_LIMIT')throw new HttpError(429,'AUTH_RATE_LIMIT','Espera un momento antes de solicitar otro código.');throw e;}
 // Generate a code without sending Supabase's global email template or changing SMTP.
 const key=process.env.SUPABASE_SERVICE_ROLE_KEY;
 const link=await supabase('/auth/v1/admin/generate_link',{method:'POST',token:key,headers:{apikey:key},body:{type:'magiclink',email,redirect_to:process.env.APP_ORIGIN+'/app',data:{mi_almuerzo_privacy_version:LEGAL_VERSION,mi_almuerzo_privacy_accepted_at:new Date().toISOString()}}});
 const token=String(link?.email_otp||link?.properties?.email_otp||'');if(!/^\d{6,8}$/.test(token))throw new HttpError(503,'AUTH_EMAIL_UNAVAILABLE','No pudimos preparar el código. Inténtalo más tarde.');
 const paragraphs=['Escribe este código en Almuerzo para entrar, o usa el botón para entrar con el código ya puesto. Si caduca, pide otro.'];
 const sent=await sendMail({to:email,subject:'Tu código de acceso: '+token+' | Almuerzo',html:emailDocument('Entra a Almuerzo',paragraphs,'Entrar con este código',process.env.APP_ORIGIN+'/app?entrar=1#codigo='+token,{code:token,note:'Si no pediste este código, ignora este correo: sin él nadie puede entrar a tu cuenta.'}),text:'Tu código de acceso a Almuerzo: '+token+'\n\nEscríbelo en Almuerzo para entrar. Si caduca, pide otro.\n\nSi no pediste este código, ignora este correo.',id:'almuerzo-login/'+randomUUID(),replyTo:process.env.CONTACT_TO_EMAIL});
 if(!sent)throw new HttpError(503,'AUTH_EMAIL_UNAVAILABLE','No pudimos enviar el código. Inténtalo más tarde.');
 return {sent:true};
}
