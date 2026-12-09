// Avatares Notionists (DiceBear 9.x, CC0) con todas las opciones del estilo.
// El valor guardado es «n-» + 12 números: pelo, ojos, cejas, boca, nariz, ropa,
// gafas, barba, gesto, insignia, fondo y volteo. Las opciones marcadas como
// opcionales admiten 0 («sin»). Los ocho nombres antiguos siguen siendo válidos.
// Lo comparten el navegador (social.js) y el servidor (api/router.js).
const v=n=>Array.from({length:n},(_,i)=>'variant'+String(i+1).padStart(2,'0'));
export const LEGACY_AVATARS=['coral','azul','verde','uva','naranja','gris','menta','rosa'];
export const AVATAR_FEATURES=[
 {key:'hair',label:'Pelo',options:['hat',...v(63)]},
 {key:'eyes',label:'Ojos',options:v(5)},
 {key:'brows',label:'Cejas',options:v(13)},
 {key:'lips',label:'Boca',options:v(30)},
 {key:'nose',label:'Nariz',options:v(20)},
 {key:'body',label:'Ropa',options:v(25)},
 {key:'glasses',label:'Gafas',options:v(11),optional:true},
 {key:'beard',label:'Barba',options:v(12),optional:true},
 {key:'gesture',label:'Gesto',options:['hand','handPhone','ok','okLongArm','point','pointLongArm','waveLongArm','waveLongArms','waveOkLongArms','wavePointLongArms'],optional:true},
 {key:'bodyIcon',label:'Insignia',options:['electric','galaxy','saturn'],optional:true},
];
export const AVATAR_BACKGROUNDS=['ffffff','f1ece1','f6d5d3','fde2c8','fdf3c4','d9f0d3','d3e8f5','e0dcf5','e5e5e5','9e2a2f'];
const FIELDS=AVATAR_FEATURES.length+2;
export const DEFAULT_AVATAR='n-2-1-1-1-1-1-0-0-0-0-1-0';

export function parseAvatar(value){
 if(typeof value!=='string'||value.length>60)return null;
 if(LEGACY_AVATARS.includes(value))return {legacy:value};
 const m=value.match(/^n((?:-\d{1,2}){12})$/);if(!m)return null;
 const n=m[1].slice(1).split('-').map(Number);if(n.length!==FIELDS)return null;
 for(let i=0;i<AVATAR_FEATURES.length;i++){const f=AVATAR_FEATURES[i],min=f.optional?0:1;if(n[i]<min||n[i]>f.options.length)return null;}
 if(n[10]<1||n[10]>AVATAR_BACKGROUNDS.length||n[11]>1)return null;
 return {values:n};
}
export function formatAvatar(values){return 'n-'+values.join('-');}
export function randomAvatar(rand=Math.random){
 const pick=n=>1+Math.floor(rand()*n),maybe=(n,p)=>rand()<p?pick(n):0;
 const values=AVATAR_FEATURES.map(f=>f.optional?maybe(f.options.length,{glasses:.25,beard:.15,gesture:.2,bodyIcon:.25}[f.key]):pick(f.options.length));
 return formatAvatar([...values,pick(AVATAR_BACKGROUNDS.length),rand()<.5?1:0]);
}
// URL de DiceBear con cada opción fijada (sin azar): la misma entrada da siempre la misma imagen.
export function dicebearUrl(value){
 const parsed=parseAvatar(value);if(!parsed||parsed.legacy)return null;const n=parsed.values,q=new URLSearchParams({seed:'almuerzo'});
 AVATAR_FEATURES.forEach((f,i)=>{if(n[i]>0)q.set(f.key,f.options[n[i]-1]);if(f.optional)q.set(f.key+'Probability',n[i]>0?'100':'0');});
 q.set('backgroundColor',AVATAR_BACKGROUNDS[n[10]-1]);q.set('flip',n[11]?'true':'false');
 return 'https://api.dicebear.com/9.x/notionists/svg?'+q;
}
// Ruta local de la imagen: los antiguos son archivos, los nuevos pasan por /api/avatar (DiceBear no ve al visitante).
export function avatarSrc(value){const p=parseAvatar(value);if(!p)return '/avatars/coral.svg';return p.legacy?'/avatars/'+p.legacy+'.svg':'/api/avatar/'+value;}
