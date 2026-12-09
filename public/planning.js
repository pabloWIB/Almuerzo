import {discardGroups,matchesGroup,pendingDiscards,selectionItems,selectionPages} from './selection.mjs';
const $=selector=>document.querySelector(selector),app=window.Almuerzo,products=window.MENU;
const esc=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));

function prepareSelection(){
 const state=app.getState(),categories=[...new Set(products.map(product=>product.category))];
 const pending=products.filter(product=>!state.decisions[product.id]);
 app.openDialog(`<div class="planning-panel" id="quick-discard"><p class="planning-step">Antes de empezar · También puedes hacerlo después</p><h2>Descarta grupos de una vez</h2><p>Elige lo que no te apetece de toda la carta. Solo se descartan platos pendientes; tus favoritos se conservan.</p><form id="quick-discard-form"><fieldset><legend>Por ingrediente o preferencia</legend><div class="preference-grid">${discardGroups.map(group=>`<label class="preference-option"><input type="checkbox" name="group" value="${group.id}"><span>${esc(group.label)}</span><small>${pending.filter(product=>matchesGroup(product,group.id)).length}</small></label>`).join('')}</div></fieldset><details class="discard-categories"><summary>Categorías completas</summary><div class="preference-grid">${categories.map(category=>`<label class="preference-option"><input type="checkbox" name="category" value="${esc(category)}"><span>${esc(category)}</span><small>${pending.filter(product=>product.category===category).length}</small></label>`).join('')}</div></details><label class="field-label" for="discard-query">Otro ingrediente o plato (opcional)</label><input class="field-input" id="discard-query" type="search" maxlength="80" placeholder="Por ejemplo: aguacate"><section class="discard-preview" aria-labelledby="discard-count"><h3 id="discard-count" aria-live="polite">0 platos para descartar</h3><p class="account-note">Las coincidencias se basan en los nombres y descripciones de la carta.</p><ul id="discard-preview-list"></ul></section><div class="discard-footer"><button class="primary full" id="apply-discards" type="submit" disabled>Elige un grupo</button><button class="text-button planning-cancel" id="skip-preparation" type="button">Seguir eligiendo</button></div></form></div>`);
 const form=$('#quick-discard-form');let matches=[];
 const preview=()=>{const fields=new FormData(form);matches=pendingDiscards(products,app.getState().decisions,{groups:fields.getAll('group'),categories:fields.getAll('category'),query:$('#discard-query').value});$('#discard-count').textContent=matches.length+' '+(matches.length===1?'plato para descartar':'platos para descartar');$('#discard-preview-list').innerHTML=matches.map(product=>`<li>${esc(product.name)} <small>${esc(product.category)}</small></li>`).join('');$('#apply-discards').disabled=!matches.length;$('#apply-discards').textContent=matches.length?'Descartar '+matches.length+' platos':'Elige un grupo';};
 form.addEventListener('input',preview);form.addEventListener('change',preview);
 $('#skip-preparation').onclick=()=>$('#details').close();
 form.onsubmit=event=>{event.preventDefault();const count=app.discardGroup(matches.map(product=>product.id));if(!count){preview();return;}
  app.openDialog(`<div class="planning-panel"><h2>${count} platos descartados</h2><p>Tu selección está guardada. Los favoritos que ya tenías se conservan.</p><div class="planning-actions"><button class="primary" id="finish-preparation">Seguir eligiendo</button><button class="small-button" id="undo-discards">Deshacer este grupo</button></div></div>`);
  $('#finish-preparation').onclick=()=>$('#details').close();$('#undo-discards').onclick=()=>{app.undo();$('#details').close();};
 };
}

function wrapText(context,text,width){
 const lines=[];let line='';
 for(const word of String(text).split(/\s+/)){const next=line?line+' '+word:word;if(context.measureText(next).width>width&&line){lines.push(line);line=word;}else line=next;}
 if(line)lines.push(line);return lines;
}
async function loadPhoto(product){
 try{const response=await fetch('/api/photo/'+encodeURIComponent(product.id),{credentials:'same-origin',cache:'force-cache',signal:AbortSignal.timeout(15000)});if(!response.ok||!response.headers.get('content-type')?.startsWith('image/'))return null;
  return await createImageBitmap(await response.blob());
 }catch{return null;}
}
async function drawSelection(canvas,items,{title,page,total}){
 canvas.width=1080;canvas.height=270+items.length*218;const ctx=canvas.getContext('2d');
 ctx.fillStyle='#fff';ctx.fillRect(0,0,canvas.width,canvas.height);ctx.fillStyle='#202124';ctx.font='bold 52px Arial';ctx.fillText(title,56,82);ctx.font='26px Arial';ctx.fillStyle='#62666d';ctx.fillText('Crepes & Waffles · Mi selección',56,128);
 const photos=await Promise.all(items.map(loadPhoto));
 items.forEach((product,i)=>{const y=170+i*218,image=photos[i];ctx.fillStyle='#f5f5f6';ctx.fillRect(56,y,260,174);
  if(image){const scale=Math.min(260/image.width,174/image.height),w=image.width*scale,h=image.height*scale;ctx.drawImage(image,56+(260-w)/2,y+(174-h)/2,w,h);image.close();}else{ctx.fillStyle='#62666d';ctx.font='22px Arial';ctx.fillText('Foto no disponible',75,y+94);}
  ctx.fillStyle='#62666d';ctx.font='23px Arial';ctx.fillText(product.category,350,y+28);ctx.fillStyle='#202124';ctx.font='bold 31px Arial';const lines=wrapText(ctx,product.name,665);lines.forEach((line,j)=>ctx.fillText(line,350,y+76+j*39));ctx.fillStyle='#e0e2e5';ctx.fillRect(56,y+195,968,1);
 });
 if(total>1){ctx.fillStyle='#62666d';ctx.font='22px Arial';ctx.fillText(page+'/'+total,56,canvas.height-36);}return photos.filter(photo=>!photo).length;
}
function downloadBlob(blob,name){const url=URL.createObjectURL(blob),link=document.createElement('a');link.href=url;link.download=name;link.click();setTimeout(()=>URL.revokeObjectURL(url),10000);}
function imageExport(){
 const favorites=selectionItems(products,app.getState());if(!favorites.length){app.toast('Guarda un plato antes de exportar.');return;}
 app.openDialog(`<div class="planning-panel image-export" id="image-export"><h2>Tu selección como imagen</h2><p>Descarga una imagen para guardar en tu teléfono o compartir.</p><fieldset class="export-choices"><legend>Qué quieres incluir</legend><p class="account-note" id="image-choice-help">Marca uno o varios platos, incluso de la misma categoría.</p><div class="export-shortcuts"><button class="small-button" type="button" data-image-preset="favorites">Todos mis favoritos</button><button class="text-button" type="button" data-image-preset="none">Quitar todos</button></div><div class="export-products">${favorites.map(product=>`<label class="preference-option"><input type="checkbox" name="image-product" value="${esc(product.id)}" aria-describedby="image-choice-help" checked><span>${esc(product.name)}<small>${esc(product.category)}</small></span></label>`).join('')}</div></fieldset><p class="account-note" id="image-export-status" role="status">Preparando imagen…</p><canvas id="selection-preview" role="img" aria-label="Vista previa de la selección"></canvas><div class="image-pagination" id="image-pagination" hidden><button class="small-button" id="image-prev" type="button">Anterior</button><span id="image-page" aria-live="polite"></span><button class="small-button" id="image-next" type="button">Siguiente</button></div><div class="planning-actions"><button class="primary" id="download-selection-image" disabled>Descargar PNG</button></div><p class="account-note">Tus elecciones también se guardan automáticamente en este navegador o en tu cuenta, si has iniciado sesión.</p></div>`);
 const root=$('#image-export'),canvas=$('#selection-preview'),button=$('#download-selection-image');let page=0,serial=0,blob=null;
 const refresh=async()=>{const turn=++serial,ids=new Set([...root.querySelectorAll('[name="image-product"]:checked')].map(input=>input.value)),pages=selectionPages(favorites.filter(product=>ids.has(product.id)));page=Math.max(0,Math.min(page,pages.length-1));button.disabled=true;blob=null;canvas.hidden=!pages.length;$('#image-export-status').textContent='Preparando imagen…';$('#image-pagination').hidden=pages.length<2;$('#image-prev').disabled=page===0;$('#image-next').disabled=page===pages.length-1;$('#image-page').textContent=pages.length?(page+1)+' de '+pages.length:'';
  if(!pages.length){canvas.width=canvas.height=0;button.textContent='Descargar PNG';$('#image-export-status').textContent='Elige al menos un plato para preparar la imagen.';return;}
  try{const draft=document.createElement('canvas'),missing=await drawSelection(draft,pages[page],{title:'Mi selección',page:page+1,total:pages.length});if(turn!==serial||!root.isConnected||!$('#details').open)return;
   canvas.width=draft.width;canvas.height=draft.height;canvas.getContext('2d').drawImage(draft,0,0);const result=await new Promise(resolve=>draft.toBlob(resolve,'image/png'));if(turn!==serial||!root.isConnected||!result)return;blob=result;button.disabled=false;button.textContent=pages.length>1?'Descargar imagen '+(page+1):'Descargar PNG';$('#image-export-status').textContent=(pages.length>1?'Tu selección ocupa '+pages.length+' imágenes. Descarga cada página. ':'')+(missing?'Algunas fotos no están disponibles; los nombres de todos los platos están incluidos.':'Imagen lista para guardar.');
  }catch{if(turn!==serial||!root.isConnected)return;$('#image-export-status').textContent='No pudimos preparar la imagen. Inténtalo de nuevo.';}
 };
 root.querySelectorAll('[name="image-product"]').forEach(input=>input.onchange=()=>{page=0;refresh();});root.querySelectorAll('[data-image-preset]').forEach(button=>button.onclick=()=>{const ids=new Set((button.dataset.imagePreset==='favorites'?favorites:[]).map(product=>product.id));root.querySelectorAll('[name="image-product"]').forEach(input=>input.checked=ids.has(input.value));page=0;refresh();});$('#image-prev').onclick=()=>{page--;refresh();};$('#image-next').onclick=()=>{page++;refresh();};button.onclick=()=>{if(blob)downloadBlob(blob,'mi-almuerzo-'+(page+1)+'.png');};refresh();
}
$('#prepare-selection').onclick=prepareSelection;$('#export-image').onclick=imageExport;$('#save-selection').onclick=()=>app.exportDecisions();
