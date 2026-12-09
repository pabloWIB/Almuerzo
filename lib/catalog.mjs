import {parseAvatar} from '../public/avatar-spec.mjs';
import { readFileSync } from 'node:fs';
const script = readFileSync(new URL('../public/menu.js', import.meta.url), 'utf8').replaceAll('\r\n','\n');
export const products = JSON.parse(script.slice('window.MENU = '.length, script.indexOf(';\nwindow.MENU_META')));
export const productIds = new Set(products.map(x => x.id));
export const cities = [
  ['bogota','Bogotá','interior'], ['medellin','Medellín','interior'], ['cali','Cali','interior'],
  ['bucaramanga','Bucaramanga','interior'], ['manizales','Manizales','interior'], ['pereira','Pereira','interior'],
  ['villavicencio','Villavicencio','interior'], ['barranquilla','Barranquilla','costa'],
  ['cartagena','Cartagena','costa'], ['santa-marta','Santa Marta','costa']
].map(([id,name,region]) => ({id,name,region,country:'CO'}));
export const cityIds = new Set(cities.map(x=>x.id));
export const avatars = ['coral','azul','verde','uva','naranja','gris','menta','rosa'];
export function validateState(body) {
  const {decisions,winners={},revision}=body;
  if (!Number.isInteger(revision)||revision<0||revision>2147483646) throw new Error('INVALID_REVISION');
  if (!decisions||typeof decisions!=='object'||Array.isArray(decisions)||Object.keys(decisions).length>productIds.size) throw new Error('INVALID_STATE');
  for(const [id,s] of Object.entries(decisions)) if(!productIds.has(id)||!['yes','no'].includes(s)) throw new Error('INVALID_STATE');
  if(!winners||typeof winners!=='object'||Array.isArray(winners))throw new Error('INVALID_WINNERS');
  for(const [kind,id] of Object.entries(winners)) if(!['sal','dulce','bebida','brunch'].includes(kind)||decisions[id]!=='yes'||products.find(x=>x.id===id)?.kind!==kind)throw new Error('INVALID_WINNERS');
  return {decisions,winners,revision};
}
export function validateProfile(body){
  const name=String(body.display_name||'').trim(),username=String(body.username||'').trim().toLowerCase();
  if(name.length<2||name.length>60||/[\u0000-\u001f]/.test(name))throw new Error('INVALID_NAME');
  if(!/^[a-z0-9][a-z0-9_]{2,23}$/.test(username))throw new Error('INVALID_USERNAME');
  const city=body.city_id==null||body.city_id===''?null:body.city_id;
  if(!parseAvatar(body.avatar)||(city!==null&&!cityIds.has(city))||typeof body.is_public!=='boolean')throw new Error('INVALID_PROFILE');
  return {display_name:name,username,avatar:body.avatar,city_id:city,is_public:body.is_public};
}
