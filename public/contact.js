const $=s=>document.querySelector(s),form=$('#contact-form'),state=$('#contact-state');
let requestId=crypto.randomUUID(),lastPayload='';
try{
 const response=await fetch('/api/site',{cache:'no-store'});if(!response.ok)throw Error();const site=await response.json();
 if(site.contactReady){for(const [id,label]of Object.entries(site.topics)){const option=document.createElement('option');option.value=id;option.textContent=label;$('#contact-topic').append(option);}const selected=new URLSearchParams(location.search).get('motivo');if(Object.hasOwn(site.topics,selected))$('#contact-topic').value=selected;state.hidden=true;form.hidden=false;}
 else state.textContent='El formulario aún no está habilitado. Puedes escribirnos por correo o WhatsApp.';
}catch{state.textContent='No pudimos cargar el formulario. Puedes escribirnos por correo o WhatsApp.';}
form.onsubmit=async e=>{
 e.preventDefault();const fields=new FormData(form),payload={name:fields.get('name'),email:fields.get('email'),topic:fields.get('topic'),message:fields.get('message'),website:fields.get('website'),consent:fields.get('consent')==='on'};
 const serialized=JSON.stringify(payload);if(lastPayload&&serialized!==lastPayload)requestId=crypto.randomUUID();lastPayload=serialized;
 const button=form.querySelector('button[type=submit]');button.disabled=true;button.textContent='Enviando…';$('#contact-error').textContent='';
 try{const response=await fetch('/api/contact',{method:'POST',headers:{'Content-Type':'application/json'},credentials:'same-origin',body:JSON.stringify({...payload,request_id:requestId})});const value=await response.json().catch(()=>({}));if(!response.ok)throw Error(value.message||'No pudimos registrar el mensaje. Inténtalo de nuevo.');if(!value.received||!/^MA-[A-F0-9]{12}$/.test(value.reference))throw Error('No pudimos confirmar el registro. Reintenta sin cambiar el mensaje.');$('#contact-reference').textContent=value.reference;form.hidden=true;$('#contact-success').hidden=false;$('#contact-success').focus();form.reset();requestId=crypto.randomUUID();lastPayload='';}
 catch(error){$('#contact-error').textContent=error.message||'No pudimos conectar. Conserva tu mensaje y vuelve a intentarlo.';}
 finally{button.disabled=false;button.textContent='Enviar mensaje';}
};
$('#contact-another').onclick=()=>{$('#contact-success').hidden=true;form.hidden=false;$('#contact-name').focus();};
