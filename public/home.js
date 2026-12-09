// The official source remains available if the cached photo route cannot load.
document.addEventListener('error',event=>{
 const img=event.target;if(img.tagName!=='IMG'||!img.closest('.restaurant-home'))return;
 if(img.dataset.fallback&&!img.dataset.usedFallback){img.dataset.usedFallback='1';img.src=img.dataset.fallback;return;}
 if(img.closest('.cover-photos,.category-photo')){const label=document.createElement('span');label.className='home-photo-unavailable';label.textContent='Fotografía no disponible';img.replaceWith(label);}
},true);

const viewport=document.querySelector('#bf-gallery'),track=viewport?.querySelector('.bf-gallery-track');
if(viewport&&track){
 const originals=[...track.children],count=originals.length,reduced=matchMedia('(prefers-reduced-motion: reduce)');
 const clone=node=>{const copy=node.cloneNode(true);copy.dataset.clone='true';copy.setAttribute('aria-hidden','true');copy.tabIndex=-1;return copy;};
 track.prepend(...originals.slice(-2).map(clone));track.append(...originals.slice(0,2).map(clone));
 const items=[...track.children];let active=2,settleTimer,frame,lastMove=Date.now();
 const leftFor=index=>{const rect=items[index].getBoundingClientRect(),outer=viewport.getBoundingClientRect();return rect.left-outer.left+viewport.scrollLeft+rect.width/2-viewport.clientWidth/2;};
 function nearest(){const center=viewport.getBoundingClientRect().left+viewport.clientWidth/2;let best=0,distance=Infinity;items.forEach((item,i)=>{const rect=item.getBoundingClientRect(),d=Math.abs(rect.left+rect.width/2-center);if(d<distance){distance=d;best=i;}});return best;}
 function mark(index){active=index;items.forEach((item,i)=>item.classList.toggle('is-active',i===index));}
 function move(index,smooth=true){const next=Math.max(0,Math.min(items.length-1,index));viewport.scrollTo({left:leftFor(next),behavior:smooth&&!reduced.matches?'smooth':'instant'});mark(next);}
 function advance(step,manual=false){lastMove=Date.now();move(nearest()+step);if(manual){const index=((active-2)%count+count)%count;document.querySelector('#bf-gallery-status').textContent=originals[index].querySelector('h3').textContent;}}
 viewport.addEventListener('scroll',()=>{cancelAnimationFrame(frame);frame=requestAnimationFrame(()=>mark(nearest()));clearTimeout(settleTimer);settleTimer=setTimeout(()=>{let index=nearest();if(index<2)index+=count;else if(index>=count+2)index-=count;if(index!==nearest())move(index,false);},180);},{passive:true});
 viewport.addEventListener('keydown',event=>{if(event.key==='ArrowLeft'||event.key==='ArrowRight'){event.preventDefault();advance(event.key==='ArrowLeft'?-1:1,true);}});
 document.querySelectorAll('[data-gallery-step]').forEach(button=>button.addEventListener('click',()=>advance(Number(button.dataset.galleryStep),true)));
 requestAnimationFrame(()=>move(2,false));
 // Siempre en marcha: solo se detiene mientras el cursor o el foco están sobre las fotos, o si el sistema pide menos movimiento.
 setInterval(()=>{if(!reduced.matches&&!document.hidden&&Date.now()-lastMove>4500&&!viewport.matches(':hover')&&!viewport.contains(document.activeElement))advance(1);},1000);
 let resizeTimer;window.addEventListener('resize',()=>{clearTimeout(resizeTimer);resizeTimer=setTimeout(()=>{const index=((active-2)%count+count)%count+2;move(index,false);},100);});
}
