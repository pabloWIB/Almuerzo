(() => {
'use strict';
const $=s=>document.querySelector(s), data=window.MENU||[], meta=window.MENU_META||{}, byId=new Map(data.map(x=>[x.id,x]));
let key='almuerzo:guest:v1';
try{if(!localStorage.getItem(key)&&localStorage.getItem('almuerzo-grado-manizales-v1'))localStorage.setItem(key,localStorage.getItem('almuerzo-grado-manizales-v1'));}catch{}
const esc=s=>String(s||'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const norm=s=>s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'');
const paths={menu:'<path d="M4 6h16M4 12h16M4 18h16"/>',heart:'<path d="M20.8 4.6a5.5 5.5 0 0 0-7.8 0L12 5.7l-1.1-1.1a5.5 5.5 0 0 0-7.8 7.8L12 21l8.8-8.6a5.5 5.5 0 0 0 0-7.8Z"/>',close:'<path d="m6 6 12 12M18 6 6 18"/>',undo:'<path d="M3 10h7M3 10V3m0 7a9 9 0 1 1 1.8 9"/>',clock:'<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',history:'<path d="M3 10h5M3 10V5m0 5a9 9 0 1 1 1.8 9M12 7v5l3 2"/>',cards:'<rect x="7" y="3" width="14" height="18" rx="3"/><path d="M4 5 2 18a2 2 0 0 0 2 2M11 11l2 2 4-4"/>',grid:'<rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/>',grad:'<path d="m2 9 10-5 10 5-10 5L2 9Zm4 3v6c4 3 8 3 12 0v-6M22 9v8"/>',info:'<circle cx="12" cy="12" r="9"/><path d="M12 11v6M12 7h.01"/>',filters:'<path d="M3 6h6m4 0h8M3 12h12m4 0h2M3 18h2m4 0h12"/><circle cx="11" cy="6" r="2"/><circle cx="17" cy="12" r="2"/><circle cx="7" cy="18" r="2"/>',more:'<circle cx="5" cy="12" r="1"/><circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/>',chevron:'<path d="m6 9 6 6 6-6"/>',download:'<path d="M12 3v12m-4-4 4 4 4-4M4 16v5h16v-5"/>',upload:'<path d="M12 15V3m-4 4 4-4 4 4M4 16v5h16v-5"/>',search:'<circle cx="10.5" cy="10.5" r="6.5"/><path d="m16 16 5 5"/>',copy:'<rect x="8" y="8" width="12" height="13" rx="2"/><path d="M15 8V3H3v13h5"/>'};
const icon=name=>`<svg viewBox="0 0 24 24" aria-hidden="true">${paths[name]||paths.heart}</svg>`;
document.querySelectorAll('[data-icon]').forEach(x=>x.innerHTML=icon(x.dataset.icon));
function read(){try{return JSON.parse(localStorage.getItem(key)||'{}')||{};}catch{return {};}}
function validDecisions(d){return Object.fromEntries(Object.entries(d||{}).filter(([id,s])=>byId.has(id)&&['yes','no'].includes(s)));}
let saved=read(),decisions=validDecisions(saved.decisions),winners=saved.winners||{},history=Array.isArray(saved.history)?saved.history.filter(x=>byId.has(x.id)).slice(-300):[],order=Array.isArray(saved.order)?saved.order.filter(id=>byId.has(id)):Object.keys(decisions);
let active={kind:'all',category:'all',query:'',...(saved.filters||{})};if(!['all','sal','dulce','bebida','brunch'].includes(active.kind))active.kind='all';
let view='choose',status='all',listKind='all',listCategory='all',limit=24,selected=new Set(),skipped=new Set((saved.skipped||[]).filter(id=>byId.has(id))),currentId=null,busy=false,pointer=null,toastTimer;
function persist(){try{localStorage.setItem(key,JSON.stringify({decisions,winners,history,order,filters:active,skipped:[...skipped]}));window.dispatchEvent(new CustomEvent('mi:statechange'));}catch{toast('El navegador no permite guardar. Exporta tus decisiones para conservarlas.');}}
function toast(msg){$('#toast').textContent=msg;$('#toast').classList.add('show');clearTimeout(toastTimer);toastTimer=setTimeout(()=>$('#toast').classList.remove('show'),2300);}
function favorites(){return data.filter(x=>decisions[x.id]==='yes');}
function pool(f=active){const q=norm(f.query||'');return data.filter(x=>(f.kind==='all'||x.kind===f.kind)&&(f.category==='all'||x.category===f.category)&&(!q||norm(x.name+' '+x.category+' '+x.description).includes(q)));}
function photo(x){return x.image?`<img src="${esc(x.image)}" alt="${esc(x.name)}" loading="lazy" decoding="async">`:'';}
function setView(next){if(next==='community'){window.dispatchEvent(new CustomEvent('mi:navigate',{detail:{view:next}}));return;}view=next;limit=24;status='all';selected.clear();$('#search').value='';render();window.scrollTo({top:0,behavior:'instant'});}
function render(){
 const yes=favorites(),no=Object.values(decisions).filter(x=>x==='no').length;
 document.querySelectorAll('[data-view]').forEach(b=>{b.classList.toggle('active',b.dataset.view===view);if(b.dataset.view===view)b.setAttribute('aria-current','page');else b.removeAttribute('aria-current');});
 $('#side-fav-count').textContent=yes.length;$('#side-match-count').textContent=yes.length;$('#side-done-count').textContent=Object.keys(decisions).length;$('#header-fav-count').textContent=yes.length;$('#header-fav-count').hidden=!yes.length;$('#review-yes').textContent=yes.length;$('#review-no').textContent=no;
 $('#undo').disabled=!history.length||busy;
 const latest=[...yes].sort((a,b)=>order.indexOf(b.id)-order.indexOf(a.id)).slice(0,3);
 $('#recent-favorites').innerHTML=latest.length?latest.map(x=>`<button class="recent-item" data-detail="${x.id}">${photo(x)}<span><b>${esc(x.name)}</b><small>${esc(x.category)}</small></span></button>`).join(''):'<p class="recent-empty">Todavía no has guardado platos.</p>';
 $('#choose-page').hidden=view!=='choose';$('#list-page').hidden=!['favorites','review','catalog'].includes(view);const social=$('#social-page');if(social)social.hidden=view!=='community'&&view!=='public-profile';
 $('#filter-dot').hidden=active.category==='all'&&!active.query;
 $('#meal-label').textContent='Filtros';
 renderKindNavigation();
 if(view==='choose')renderDeck();else if(['favorites','review','catalog'].includes(view))renderList();
}
function renderKindNavigation(){
 document.querySelectorAll('[data-discover-kind],[data-kind]').forEach(button=>{
  const discover=button.hasAttribute('data-discover-kind'),kind=discover?button.dataset.discoverKind:button.dataset.kind;
  const count=kind==='all'?data.length:data.filter(x=>x.kind===kind).length;
  const countElement=button.querySelector('.kind-count');if(countElement)countElement.textContent=count;
  const chosen=kind===(discover?active.kind:listKind);button.classList.toggle('active',chosen);button.setAttribute('aria-pressed',String(chosen));button.setAttribute('aria-label',button.dataset.label+': '+count+' opciones');
 });
}
function renderDeck(){
 const base=pool(),remaining=base.filter(x=>!decisions[x.id]),queue=remaining.filter(x=>!skipped.has(x.id)),done=base.length-remaining.length,x=queue[0];currentId=x?.id||null;
 $('#progress').textContent=`${done} de ${base.length} decididos`;$('#progress-fill').style.width=(base.length?done/base.length*100:0)+'%';
 $('#deck-empty').hidden=!!x;document.querySelectorAll('.stack-back').forEach(b=>b.hidden=!x);['like','reject','skip'].forEach(id=>$('#'+id).disabled=!x||busy);
 if(!x){$('#deck').innerHTML='';let title,text,action,label;
  if(!base.length){title='Sin resultados';text='Cambia la búsqueda o la categoría.';action='filters';label='Cambiar filtros';}
  else if(remaining.length){title='Platos pendientes';text=`Dejaste ${remaining.length} platos para después. Puedes revisarlos o ir a tus favoritos.`;action='pending';label='Ver los pendientes';}
  else{title='Selección terminada';text='Revisa tus favoritos o cambia los filtros para ver más platos.';action='favorites';label='Ver mis favoritos';}
  $('#deck-empty').innerHTML=`<span class="empty-symbol">${icon('heart')}</span><h2>${title}</h2><p>${text}</p><button class="primary" data-empty="${action}">${label}</button>`;return;}
 $('#deck').innerHTML=`<article class="swipe-card" data-id="${x.id}" aria-label="${esc(x.name)}. Desliza para decidir."><img class="swipe-photo" src="${esc(x.image)}" alt="${esc(x.name)}" draggable="false" fetchpriority="high"><div class="photo-top"><span class="dish-category">${esc(x.category)}</span><button class="photo-info" data-detail="${x.id}" aria-label="Ver detalles de ${esc(x.name)}">${icon('info')}</button></div><div class="swipe-stamp stamp-yes">GUARDAR</div><div class="swipe-stamp stamp-no">DESCARTAR</div><div class="dish-copy"><h2>${esc(x.name)}</h2><p>${esc(x.description||'Descubre este plato en su ficha oficial.')}</p><button data-detail="${x.id}">Ver detalles ${icon('info')}</button></div></article>`;
 const next=queue[1];if(next){const preload=new Image();preload.src=next.image;}
}
function renderList(){
 const labels={favorites:['','Favoritos','Selecciona hasta tres platos para compararlos.'],review:['','Decididos','Quita una decisión para volver a elegir ese plato.'],catalog:['','Carta','269 productos del catálogo oficial de domicilios.']};
 const [eyebrow,title,subtitle]=labels[view];$('#list-eyebrow').textContent=eyebrow;$('#list-title').textContent=title;$('#list-subtitle').textContent=subtitle;
 $('#review-tabs').hidden=view!=='review';$('#catalog-tabs').hidden=view!=='catalog';$('#catalog-category-field').hidden=view!=='catalog';$('#review-export').hidden=view!=='review';$('#copy').hidden=view!=='favorites';for(const id of ['export-image','save-selection']){$('#'+id).hidden=view!=='favorites';$('#'+id).disabled=!favorites().length;}
 const categories=[...new Set(data.filter(x=>listKind==='all'||x.kind===listKind).map(x=>x.category))];
 $('#catalog-category').innerHTML='<option value="all">Todas las categorías</option>'+categories.map(c=>`<option value="${esc(c)}">${esc(c)} (${data.filter(x=>x.category===c).length})</option>`).join('');$('#catalog-category').value=listCategory;
 renderKindNavigation();
 document.querySelectorAll('[data-status]').forEach(b=>{b.classList.toggle('active',b.dataset.status===status);b.setAttribute('aria-pressed',b.dataset.status===status);});document.querySelectorAll('[data-kind]').forEach(b=>b.classList.toggle('active',b.dataset.kind===listKind));
 const q=norm($('#search').value.trim());let list=data.filter(x=>(view==='favorites'?decisions[x.id]==='yes':view==='review'?!!decisions[x.id]&&(status==='all'||decisions[x.id]===status):(listKind==='all'||x.kind===listKind)&&(listCategory==='all'||x.category===listCategory))&&(!q||norm(x.name+' '+x.description+' '+x.category).includes(q)));
 if(view==='favorites')list.sort((a,b)=>Number(winners[b.kind]===b.id)-Number(winners[a.kind]===a.id)||order.indexOf(b.id)-order.indexOf(a.id));
 if(view==='review')list.sort((a,b)=>order.indexOf(b.id)-order.indexOf(a.id));
 $('#result-count').textContent=`${list.length} ${list.length===1?'opción':'opciones'}`;$('#favorites-tools').hidden=view!=='favorites'||!list.length;$('#compare-count').textContent=selected.size+'/3';$('#compare').disabled=selected.size<2;
 $('#catalog').innerHTML=list.slice(0,limit).map(card).join('');$('#load-more').hidden=list.length<=limit;$('#list-empty').hidden=!!list.length;
 if(!list.length)$('#list-empty').innerHTML=`<h2>${view==='favorites'?'Sin favoritos':view==='review'?'Sin decisiones':'Sin resultados'}</h2><p>${view==='favorites'?'Desliza a la derecha o toca el corazón para guardar un plato.':view==='review'?'Las decisiones aparecen aquí en cuanto elijas o descartes. Si buscaste algo, prueba otro término.':'Prueba otro ingrediente o tipo de comida.'}</p><button class="primary" data-view="choose">Elegir platos</button>`;
}
function card(x){
 const s=decisions[x.id],win=winners[x.kind]===x.id;
 let actions=view==='favorites'?`<button class="secondary" data-action="restore" data-id="${x.id}">Quitar</button><button class="${win?'chosen':''}" data-action="winner" data-id="${x.id}">${win?'✓ Elegido':'Mi elección'}</button>`:view==='review'?`<button class="secondary" data-action="restore" data-id="${x.id}" aria-label="Quitar decisión de ${esc(x.name)}">Quitar decisión</button><button class="${s==='yes'?'negative':''}" data-action="${s==='yes'?'no':'yes'}" data-id="${x.id}">${s==='yes'?'Descartar':'Guardar'}</button>`:`<button class="negative" data-action="no" data-id="${x.id}">Descartar</button><button data-action="${s==='yes'?'restore':'yes'}" data-id="${x.id}">${s==='yes'?'♥ Guardado':'Guardar'}</button>`;
 return `<article class="food-card"><div class="food-photo"><button data-detail="${x.id}" aria-label="Ver detalles de ${esc(x.name)}">${photo(x)}</button>${s?`<span class="food-status ${win?'winner':s==='no'?'no':''}">${win?'Elegido':s==='yes'?'Guardado':'× Descartado'}</span>`:''}</div><div class="food-body"><p class="food-category">${esc(x.category)}</p><h3><button data-detail="${x.id}">${esc(x.name)}</button></h3><p>${esc(x.description||'Ver detalles en la ficha oficial.')}</p></div><div class="food-actions">${actions}</div>${view==='favorites'?`<label class="compare-check"><input type="checkbox" data-compare="${x.id}" ${selected.has(x.id)?'checked':''}> Comparar</label>`:''}</article>`;
}
function decide(id,action){
 if(!byId.has(id))return;
 history.push({id,previous:decisions[id]||null,winners:{...winners},wasSkipped:skipped.has(id),action});history=history.slice(-300);
 if(action==='later')skipped.add(id);
 else{skipped.delete(id);order=order.filter(x=>x!==id);order.push(id);if(action==='restore'){delete decisions[id];selected.delete(id);}else decisions[id]=action==='winner'?'yes':action;
  if(action==='winner')winners[byId.get(id).kind]=id;else if(action==='no'||action==='restore')for(const k in winners)if(winners[k]===id)delete winners[k];if(action==='no')selected.delete(id);
 }
 persist();render();
 if(action==='winner')toast('Elegido: '+byId.get(id).name);else if(action==='restore')toast('Plato devuelto a pendientes.');else if(view!=='choose')toast(action==='yes'?'Guardado en favoritos.':'Plato descartado.');
}
function undo(){if(busy)return;const h=history.pop();if(!h)return;if(Array.isArray(h.batch)){const restored=h.batch.filter(id=>byId.has(id)&&decisions[id]==='no');for(const id of restored){delete decisions[id];if(h.skipped?.includes(id))skipped.add(id);else skipped.delete(id);}order=order.filter(id=>!restored.includes(id));persist();render();toast('Descartes del grupo deshechos.');return;}if(h.previous)decisions[h.id]=h.previous;else delete decisions[h.id];winners=h.winners||{};if(h.wasSkipped)skipped.add(h.id);else skipped.delete(h.id);persist();render();toast('Última decisión deshecha.');}
function discardGroup(ids){
 if(busy)return 0;const batch=[...new Set(ids)].filter(id=>byId.has(id)&&!decisions[id]);if(!batch.length)return 0;
 history.push({id:batch[0],batch,skipped:batch.filter(id=>skipped.has(id)),action:'batch-no'});history=history.slice(-300);
 for(const id of batch){decisions[id]='no';skipped.delete(id);order.push(id);}persist();render();toast(batch.length+' platos descartados. Puedes deshacer el grupo.');return batch.length;
}
function swipe(action){
 if(busy||view!=='choose'||!currentId)return;const id=currentId,card=$('.swipe-card');if(!card){decide(id,action);return;}
 busy=true;['like','reject','skip','undo'].forEach(x=>$('#'+x).disabled=true);card.classList.remove('dragging');card.classList.add('settling');
 if(action==='later')card.style.transform='translateY(50px) scale(.92)';
 if(action!=='later'){card.style.transform=`translateX(${action==='yes'?window.innerWidth+500:-window.innerWidth-500}px) rotate(${action==='yes'?24:-24}deg)`;card.querySelector(action==='yes'?'.stamp-yes':'.stamp-no').style.opacity=1;}
 card.style.opacity='0';setTimeout(()=>{busy=false;decide(id,action);},matchMedia('(prefers-reduced-motion: reduce)').matches?0:240);
}
function openDetails(id){const x=byId.get(id);if(!x)return;openDialog(`${photo(x).replace('loading="lazy"','class="detail-image"')}<div class="detail-body"><p class="eyebrow">${esc(x.category)}</p><h2>${esc(x.name)}</h2><p>${esc(x.description||'Consulta los ingredientes en su ficha oficial.')}</p><p class="detail-meta">Descripción del catálogo oficial de domicilios. Confirma ingredientes, disponibilidad y precios en tu sede.</p><div class="detail-actions"><button class="small-button" data-action="no" data-id="${id}" data-close-details>Descartar</button><button class="primary" data-action="yes" data-id="${id}" data-close-details>Guardar</button></div><a href="${esc(x.source)}" target="_blank" rel="noopener">Ver ficha y foto oficial</a></div>`);}
function openDialog(html){$('#dialog-content').innerHTML=html;if(!$('#details').open)$('#details').showModal();}
function filterCategories(){const kind=$('#meal').value,prev=$('#category').value;const cats=[...new Set(data.filter(x=>kind==='all'||x.kind===kind).map(x=>x.category))];$('#category').innerHTML='<option value="all">Todas las categorías</option>'+cats.map(c=>`<option value="${esc(c)}">${esc(c)}</option>`).join('');if(cats.includes(prev))$('#category').value=prev;filterCount();}
function filterCount(){$('#filter-count').textContent='('+pool({kind:$('#meal').value,category:$('#category').value,query:$('#ingredient').value}).length+')';}
function openFilters(){$('#meal').value=active.kind;filterCategories();$('#category').value=active.category;$('#ingredient').value=active.query;filterCount();$('#filters').showModal();}
function saveFile(filename,content,type){const url=URL.createObjectURL(new Blob([content],{type}));const a=document.createElement('a');a.href=url;a.download=filename;a.click();setTimeout(()=>URL.revokeObjectURL(url),2000);}
function exportDecisions(){saveFile('mi-seleccion-almuerzo.json',JSON.stringify({version:2,exportedAt:new Date().toISOString(),...read(),decisions,winners,history,order,filters:active,skipped:[...skipped]},null,2),'application/json');toast('Copia de tus decisiones guardada.');}
function settings(coverage=false){const total=Object.keys(decisions).length;openDialog(`<div class="settings"><h2>${coverage?'Fuentes':'Mis decisiones'}</h2><p>Llevas <b>${total} platos decididos</b> y <b>${favorites().length} favoritos</b>. Se guardan en este navegador. Puedes descargar una copia para recuperarlos en otro dispositivo.</p><div class="settings-actions"><button class="primary" data-command="export">${icon('download')} Guardar decisiones</button><button class="small-button" data-command="import">${icon('upload')} Recuperar copia</button><button class="small-button" data-view="review" data-close-details>Revisar ya decididos</button></div><h3>Fuente del menú</h3><p>Esta guía incluye ${data.length} productos y fotos del catálogo oficial de domicilios, consultado el 8 de diciembre de 2026. La carta de mesa no permitió verificar su contenido. La disponibilidad y los precios en tu sede deben confirmarse en la sede.</p><a href="https://qr.precompro.com/?vendor=crepesinterior" target="_blank" rel="noopener">Carta de mesa oficial</a><a href="https://domicilios.crepesywaffles.com/otros-menus/" target="_blank" rel="noopener">Otros menús oficiales</a>${coverage?`<ul>${Object.entries(meta.categories||{}).map(([c,n])=>`<li>${esc(c)}: ${n}</li>`).join('')}</ul><p>Se excluyen 68 productos para preparar en casa, 14 bonos y 2 kits. Las fotos pertenecen a Crepes & Waffles. Aplicación independiente.</p>`:''}<nav class="app-information" aria-label="Información"><a href="/contacto">Contacto</a><a href="/privacidad">Privacidad</a><a href="/cookies">Cookies</a><a href="/terminos">Términos</a><a href="/aviso-legal">Aviso legal</a><a href="/">Inicio</a></nav><p><button class="danger-button" data-command="reset">Reiniciar mis decisiones</button></p></div>`);}
document.addEventListener('click',e=>{
 const discover=e.target.closest('[data-discover-kind]');if(discover){active={kind:discover.dataset.discoverKind,category:'all',query:''};persist();render();return;}
 const close=e.target.closest('[data-close]');if(close){$('#'+close.dataset.close).close();return;}
 const cmd=e.target.closest('[data-command]');if(cmd){if(cmd.dataset.command==='export')exportDecisions();if(cmd.dataset.command==='import')$('#import-file').click();if(cmd.dataset.command==='reset'&&confirm('¿Borrar tus favoritos, descartes y elecciones? Puedes guardar una copia antes.')){decisions={};winners={};history=[];order=[];skipped.clear();persist();$('#details').close();render();}return;}
 const v=e.target.closest('[data-view]');if(v){e.preventDefault();if($('#details').open)$('#details').close();setView(v.dataset.view);return;}
 const d=e.target.closest('[data-detail]');if(d){openDetails(d.dataset.detail);return;}
 const a=e.target.closest('[data-action]');if(a){if(busy)return;if(a.hasAttribute('data-close-details'))$('#details').close();decide(a.dataset.id,a.dataset.action);return;}
 const t=e.target.closest('[data-status]');if(t){status=t.dataset.status;limit=24;renderList();return;}
 const k=e.target.closest('[data-kind]');if(k){listKind=k.dataset.kind;listCategory='all';limit=24;renderList();return;}
 const empty=e.target.closest('[data-empty]');if(empty){if(empty.dataset.empty==='filters')openFilters();else if(empty.dataset.empty==='pending'){skipped.clear();persist();render();}else setView('favorites');}
});
const navigation=$('#header-navigation'),navigationToggle=$('#toggle-navigation');
function closeNavigation(restoreFocus=false){navigation.hidden=true;navigationToggle.setAttribute('aria-expanded','false');navigationToggle.setAttribute('aria-label','Abrir menú');if(restoreFocus)navigationToggle.focus();}
navigationToggle.onclick=()=>{const open=navigation.hidden;navigation.hidden=!open;navigationToggle.setAttribute('aria-expanded',String(open));navigationToggle.setAttribute('aria-label',open?'Cerrar menú':'Abrir menú');};
document.addEventListener('click',e=>{if(!e.target.closest('#header-navigation,#toggle-navigation'))closeNavigation();});
navigation.addEventListener('click',e=>{const button=e.target.closest('button');if(!button)return;closeNavigation(true);if(button.dataset.menuAction)document.getElementById(button.dataset.menuAction)?.click();});
document.addEventListener('keydown',e=>{if(e.key==='Escape'&&!navigation.hidden){e.preventDefault();closeNavigation(true);}});
document.addEventListener('focusin',e=>{if(!e.target.closest('#header-navigation,#toggle-navigation'))closeNavigation();});
matchMedia('(min-width:761px)').addEventListener('change',()=>closeNavigation());
$('#like').onclick=()=>swipe('yes');$('#reject').onclick=()=>swipe('no');$('#skip').onclick=()=>swipe('later');$('#undo').onclick=undo;
$('#review-progress').onclick=()=>setView('review');$('#open-filters').onclick=openFilters;$('#meal-shortcut').onclick=openFilters;$('#open-settings').onclick=()=>settings();$('#coverage').onclick=()=>settings(true);
$('#meal').onchange=filterCategories;$('#category').onchange=filterCount;$('#ingredient').oninput=filterCount;
$('#filter-form').onsubmit=e=>{e.preventDefault();active={kind:$('#meal').value,category:$('#category').value,query:$('#ingredient').value.trim()};$('#filters').close();persist();setView('choose');};
$('#clear-filters').onclick=()=>{$('#meal').value='all';$('#category').value='all';$('#ingredient').value='';filterCategories();};
$('#search').oninput=()=>{limit=24;renderList();};$('#load-more').onclick=()=>{limit+=24;renderList();};
$('#catalog-category').onchange=()=>{listCategory=$('#catalog-category').value;limit=24;renderList();};
$('#export').onclick=exportDecisions;$('#review-export').onclick=exportDecisions;$('#import').onclick=()=>$('#import-file').click();
$('#import-file').onchange=async e=>{const file=e.target.files[0];if(!file)return;try{if(file.size>1024*1024)throw Error('Archivo demasiado grande');const incoming=JSON.parse(await file.text());if(!incoming.decisions||typeof incoming.decisions!=='object'||Array.isArray(incoming.decisions))throw Error('Copia no válida');const restored=validDecisions(incoming.decisions);if(!Object.keys(restored).length)throw Error('No contiene decisiones reconocidas');decisions={...decisions,...restored};winners={...winners,...Object.fromEntries(Object.entries(incoming.winners||{}).filter(([,id])=>decisions[id]==='yes'))};order=[...new Set([...order,...(Array.isArray(incoming.order)?incoming.order:[]),...Object.keys(restored)])].filter(id=>byId.has(id));persist();if($('#details').open)$('#details').close();setView('review');toast('Decisiones recuperadas sin borrar las demás.');}catch{toast('No pudimos leer esa copia. Usa el archivo de decisiones descargado desde esta página.');}finally{e.target.value='';}};
document.addEventListener('change',e=>{if(!e.target.matches('[data-compare]'))return;const id=e.target.dataset.compare;if(e.target.checked){if(selected.size>=3){e.target.checked=false;toast('Puedes comparar hasta 3 platos.');return;}selected.add(id);}else selected.delete(id);$('#compare-count').textContent=selected.size+'/3';$('#compare').disabled=selected.size<2;});
$('#compare').onclick=()=>{const list=[...selected].map(id=>byId.get(id));if(list.length<2)return;openDialog(`<div class="comparison"><h2>Comparar platos</h2><div class="comparison-grid ${list.length===2?'two':''}">${list.map(x=>`<article class="comparison-item">${photo(x)}<div><p class="food-category">${esc(x.category)}</p><h3>${esc(x.name)}</h3><p>${esc(x.description)}</p><button class="primary" data-action="winner" data-id="${x.id}" data-close-details>Elegir este plato</button></div></article>`).join('')}</div><p>Puedes elegir un plato de almuerzo, un postre y una bebida. Los demás favoritos siguen guardados.</p></div>`);};
$('#copy').onclick=async()=>{const text='Almuerzo | Crepes & Waffles\nTu sede, Colombia\n\n'+favorites().map(x=>(winners[x.kind]===x.id?'★ Mi elección: ':'♡ ')+x.name+' ('+x.category+')').join('\n');try{await navigator.clipboard.writeText(text);toast('Lista copiada.');}catch{openDialog(`<div class="settings"><h2>Mis favoritos</h2><p>Selecciona y copia el texto.</p><textarea readonly class="copy-area" aria-label="Lista de favoritos para copiar">${esc(text)}</textarea></div>`);}};
$('#details .close-dialog').onclick=()=>$('#details').close();document.querySelectorAll('dialog').forEach(d=>d.addEventListener('click',e=>{if(e.target===d){const r=d.getBoundingClientRect();if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)d.close();}}));
document.addEventListener('keydown',e=>{if(view!=='choose'||busy||!navigation.hidden||document.querySelector('dialog[open]')||e.target.matches('input,textarea,select')||e.altKey||e.ctrlKey||e.metaKey)return;const action={ArrowLeft:'no',ArrowRight:'yes',ArrowDown:'later'}[e.key];if(action){e.preventDefault();swipe(action);}if(e.key.toLowerCase()==='z'){e.preventDefault();undo();}});
$('#deck').addEventListener('pointerdown',e=>{if(busy||e.button!==0||e.target.closest('button,a'))return;const card=e.target.closest('.swipe-card');if(!card)return;card.classList.remove('settling');pointer={id:e.pointerId,x:e.clientX,y:e.clientY,dx:0,dy:0,card,drag:false};card.setPointerCapture(e.pointerId);});
$('#deck').addEventListener('pointermove',e=>{if(!pointer||e.pointerId!==pointer.id)return;const p=pointer;p.dx=e.clientX-p.x;p.dy=e.clientY-p.y;if(!p.drag&&Math.abs(p.dx)>10&&Math.abs(p.dx)>Math.abs(p.dy)*1.2){p.drag=true;p.card.classList.add('dragging');}if(!p.drag)return;p.card.style.transform=`translate(${p.dx}px,${p.dy*.15}px) rotate(${p.dx/20}deg)`;p.card.querySelector('.stamp-yes').style.opacity=Math.min(1,Math.max(0,p.dx/95));p.card.querySelector('.stamp-no').style.opacity=Math.min(1,Math.max(0,-p.dx/95));});
function stopDrag(e,cancel=false){if(!pointer||e.pointerId!==pointer.id)return;const p=pointer;pointer=null;if(p.card.hasPointerCapture(e.pointerId))p.card.releasePointerCapture(e.pointerId);if(!cancel&&p.drag&&Math.abs(p.dx)>Math.min(95,p.card.clientWidth*.23)){swipe(p.dx>0?'yes':'no');return;}p.card.classList.remove('dragging');p.card.classList.add('settling');p.card.style.transform='';p.card.querySelector('.stamp-yes').style.opacity=0;p.card.querySelector('.stamp-no').style.opacity=0;}
$('#deck').addEventListener('pointerup',e=>stopDrag(e));$('#deck').addEventListener('pointercancel',e=>stopDrag(e,true));
window.addEventListener('storage',e=>{if(e.key===key&&!busy){const incoming=read();decisions=validDecisions(incoming.decisions);winners=incoming.winners||{};order=incoming.order||Object.keys(decisions);history=incoming.history||[];render();}});
document.addEventListener('error',e=>{const img=e.target;if(img.tagName!=='IMG')return;const item=data.find(x=>x.image===img.getAttribute('src'));if(item?.remoteImage&&!img.dataset.fallback){img.dataset.fallback='1';img.src=item.remoteImage;return;}const box=img.closest('.swipe-card,.food-photo');if(box){img.style.visibility='hidden';if(!box.querySelector('.image-unavailable')){const label=document.createElement('span');label.className='image-unavailable';label.textContent='Foto no disponible';box.append(label);}}else img.alt='Foto no disponible';},true);
window.Almuerzo={
 getState:()=>({decisions:{...decisions},winners:{...winners},history:[...history],order:[...order],filters:{...active},skipped:[...skipped]}),
 loadState:(next,newKey)=>{if(newKey)key=newKey;decisions=validDecisions(next.decisions);winners=next.winners||{};history=Array.isArray(next.history)?next.history:[];order=next.order||Object.keys(decisions);skipped=new Set(next.skipped||[]);if(next.filters)active={...active,...next.filters};try{localStorage.setItem(key,JSON.stringify({...next,decisions,winners}));}catch{}render();},
 selectKind:kind=>{if(!['all','sal','dulce','bebida','brunch'].includes(kind))return;active={kind,category:'all',query:''};persist();setView('choose');},
 setView,details:openDetails,toast,openDialog,discardGroup,undo,exportDecisions,
 showExternal:name=>{view=name;render();window.scrollTo(0,0);},
 renderProduct:id=>byId.has(id)?card(byId.get(id)):'',
 getProduct:id=>byId.get(id)
};
render();
})();
