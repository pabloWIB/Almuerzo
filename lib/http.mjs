export class HttpError extends Error { constructor(status,code,message){super(message||code);this.status=status;this.code=code;} }
export function json(res,status,body){res.statusCode=status;res.setHeader('Content-Type','application/json; charset=utf-8');res.setHeader('Cache-Control','no-store');res.end(JSON.stringify(body));}
export function cookies(req){return Object.fromEntries(String(req.headers.cookie||'').split(';').map(x=>x.trim().split(/=(.*)/s)).filter(x=>x[0]).map(([k,v])=>[k,v||'']));}
export function setSession(req,res,session){
 const secure=String(req.headers['x-forwarded-proto']||'')==='https'||process.env.APP_ORIGIN?.startsWith('https:');
 const base=`; Path=/; HttpOnly; SameSite=Lax${secure?'; Secure':''}`;
 const access=session?.access_token||'',refresh=session?.refresh_token||'';
 res.setHeader('Set-Cookie',[
  `ma_access=${encodeURIComponent(access)}; Max-Age=${access?Math.min(session.expires_in||3600,3600):0}${base}`,
  `ma_refresh=${encodeURIComponent(refresh)}; Max-Age=${refresh?2592000:0}${base}`
 ]);
}
export function assertOrigin(req){
 const origin=req.headers.origin;
 const expected=process.env.APP_ORIGIN;
 if(!expected)throw new HttpError(503,'NOT_CONFIGURED','Falta configurar el dominio de la aplicación.');
 if(!origin||origin!==new URL(expected).origin)throw new HttpError(403,'INVALID_ORIGIN','Origen no permitido.');
 const contentType=String(req.headers['content-type']||'').split(';')[0];
 if(contentType!=='application/json')throw new HttpError(415,'JSON_REQUIRED','Usa una solicitud JSON.');
}
export async function body(req){
 if(Number(req.headers['content-length']||0)>100000)throw new HttpError(413,'TOO_LARGE','Solicitud demasiado grande.');
 if(req.body!==undefined){if(typeof req.body==='object'&&!Buffer.isBuffer(req.body)){if(JSON.stringify(req.body).length>100000)throw new HttpError(413,'TOO_LARGE');return req.body;}try{return JSON.parse(String(req.body));}catch{throw new HttpError(400,'INVALID_JSON');}}
 let value='',size=0;for await(const chunk of req){size+=chunk.length;if(size>100000)throw new HttpError(413,'TOO_LARGE');value+=chunk;}
 try{return value?JSON.parse(value):{};}catch{throw new HttpError(400,'INVALID_JSON','JSON no válido.');}
}
