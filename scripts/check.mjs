import {readFileSync,readdirSync,statSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import path from 'node:path';
const root=fileURLToPath(new URL('../',import.meta.url));
const roots=['api','lib','public','scripts','tests'];let count=0;
for(const folder of roots)for(const name of readdirSync(path.join(root,folder))){
 const file=path.join(root,folder,name);if(!statSync(file).isFile()||!/[.](mjs|js)$/.test(name))continue;
 const result=spawnSync(process.execPath,['--check',file],{encoding:'utf8'});if(result.status!==0){process.stderr.write(result.stderr);process.exit(1);}count++;
 const text=readFileSync(file,'utf8');if(/(?:sb_secret_|sbp_|ghp_|re_)[A-Za-z0-9_-]{24,}/.test(text)||/eyJ[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]{20,}\./.test(text))throw new Error('Posible secreto en '+file);
}
for(const file of ['public/style.css','public/social.css']){const text=readFileSync(path.join(root,file),'utf8');if(/https?:\/\/fonts\./.test(text))throw new Error('Fuente externa inesperada.');}
const html=readFileSync(path.join(root,'public/app.html'),'utf8');if(/Mallplaza|Manizales|Pablo|TU PRÓXIMO|Haz match/.test(html))throw new Error('La interfaz conserva contenido personal o de la versión anterior.');
console.log('Comprobados '+count+' archivos JavaScript; sin secretos detectados ni contenido personal en la portada.');
