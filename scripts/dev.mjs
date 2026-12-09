import http from 'node:http';
import {readFile,stat} from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import handler from '../api/router.js';
const root=fileURLToPath(new URL('../public/',import.meta.url));
const types={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.mjs':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.json':'application/json; charset=utf-8','.jpg':'image/jpeg','.svg':'image/svg+xml','.png':'image/png','.ico':'image/x-icon','.webmanifest':'application/manifest+json','.txt':'text/plain; charset=utf-8','.xml':'application/xml'};
const server=http.createServer(async(req,res)=>{
 const url=new URL(req.url,'http://localhost');if(url.pathname.startsWith('/api/'))return handler(req,res);
 try{
  let name=decodeURIComponent(url.pathname);if(name==='/')name='/index.html';else if(/^\/u\/[^/]+\/?$/.test(name)||['/app','/lista','/comunidad'].includes(name))name='/app.html';else if(name==='/contacto/gestion')name='/contact-admin.html';else if(['/contacto','/privacidad','/cookies','/terminos','/aviso-legal'].includes(name))name+='.html';
  const file=path.resolve(root,'.'+name);if(!file.startsWith(root)||!(await stat(file)).isFile()){res.writeHead(404).end('No encontrado');return;}
  res.setHeader('Content-Type',types[path.extname(file)]||'application/octet-stream');res.setHeader('X-Content-Type-Options','nosniff');res.end(await readFile(file));
 }catch{res.writeHead(404).end('No encontrado');}
});
const port=Number(process.env.PORT||4173);process.env.APP_ORIGIN||='http://127.0.0.1:'+port;server.listen(port,'127.0.0.1',()=>console.log('Local: http://127.0.0.1:'+port));
for(const signal of ['SIGINT','SIGTERM'])process.on(signal,()=>server.close(()=>process.exit(0)));
