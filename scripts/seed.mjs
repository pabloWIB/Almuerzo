import {writeFileSync} from 'node:fs';
import {products,cities} from '../lib/catalog.mjs';
const q=s=>"'"+String(s).replaceAll("'","''")+"'";
let sql='begin;\ninsert into public.cities(id,name,region,country) values\n'+cities.map(c=>`(${[c.id,c.name,c.region,c.country].map(q).join(',')})`).join(',\n')+'\non conflict(id) do update set name=excluded.name,region=excluded.region;\n';
sql+='insert into public.products(id,name,category,kind,source_url,image_url) values\n'+products.map(p=>`(${[p.id,p.name,p.category,p.kind,p.source,p.remoteImage||p.image].map(q).join(',')})`).join(',\n')+'\non conflict(id) do update set name=excluded.name,category=excluded.category,kind=excluded.kind,source_url=excluded.source_url,image_url=excluded.image_url;\ncommit;\n';
writeFileSync(new URL('../database/002_catalog.sql',import.meta.url),sql);console.log('Catálogo SQL generado: '+products.length+' productos, '+cities.length+' ciudades.');
