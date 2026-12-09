import {HttpError,cookies,setSession} from './http.mjs';
export function configured(){return !!(process.env.SUPABASE_URL&&process.env.SUPABASE_PUBLISHABLE_KEY);}
export const DB_SCHEMA='mi_almuerzo';
export function schemaHeaders(method='GET'){return {[['GET','HEAD'].includes(method)?'Accept-Profile':'Content-Profile']:DB_SCHEMA};}
export async function supabase(path,{method='GET',token,body,headers={}}={}){
 if(!configured())throw new HttpError(503,'DATABASE_NOT_CONFIGURED','El servicio de cuentas aún no está configurado. Puedes continuar como invitado.');
 const base=process.env.SUPABASE_URL.replace(/\/$/,'');
 if(!base.startsWith('https://')&&!(process.env.NODE_ENV==='test'&&base.startsWith('http://127.0.0.1:')))throw new HttpError(503,'INVALID_DATABASE_URL');
 let r;try{r=await fetch(base+path,{method,headers:{apikey:process.env.SUPABASE_PUBLISHABLE_KEY,...(token?{Authorization:'Bearer '+token}:{}),...(body!==undefined?{'Content-Type':'application/json'}:{}),...(path.startsWith('/rest/v1/')?schemaHeaders(method):{}),...headers},body:body===undefined?undefined:JSON.stringify(body),signal:AbortSignal.timeout(12000)});}catch{throw new HttpError(503,'SERVICE_UNAVAILABLE','No pudimos conectar. Inténtalo de nuevo.');}
 const text=await r.text();let value;try{value=text?JSON.parse(text):null;}catch{value=null;}
 if(!r.ok){let status=r.status,code=value?.code||value?.error_code||'DATABASE_ERROR';
  if(code==='40001'){status=409;code='STATE_CONFLICT';}
  if(code==='23505'){status=409;code='USERNAME_TAKEN';}
  if(code==='otp_expired'){status=400;code='INVALID_CODE';}
  if(status===401||status===403)throw new HttpError(status,'UNAUTHORIZED','Sesión no válida. Vuelve a iniciar sesión.');
  throw new HttpError(status,code,status===429?'Espera un momento antes de volver a intentarlo.':code==='USERNAME_TAKEN'?'Ese usuario ya está ocupado.':code==='STATE_CONFLICT'?'Hay cambios guardados desde otro dispositivo.':'No pudimos completar la solicitud.');
 }
 return value;
}
export async function session(req,res,required=true){
 const c=cookies(req);let access;try{access=decodeURIComponent(c.ma_access||'');}catch{access='';}
 if(access){try{const user=await supabase('/auth/v1/user',{token:access});return {user,token:access};}catch(e){if(![401,403].includes(e.status))throw e;}}
 let refresh;try{refresh=decodeURIComponent(c.ma_refresh||'');}catch{refresh='';}
 if(refresh){try{const next=await supabase('/auth/v1/token?grant_type=refresh_token',{method:'POST',body:{refresh_token:refresh}});setSession(req,res,next);return {user:next.user,token:next.access_token};}catch(e){if(![400,401,403].includes(e.status))throw e;setSession(req,res,null);}}
 if(required)throw new HttpError(401,'LOGIN_REQUIRED','Inicia sesión para guardar en tu cuenta.');
 return null;
}
