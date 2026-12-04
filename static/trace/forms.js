import {navigate} from './navigation.js';
import {$, api, esc, input, toast} from './common.js';

export function command(url, label, fields='', fixed={}, options={}){
 const config={url,fixed,method:options.method||'POST',next:options.next||'',message:options.message||''};
 return '<form class="stack command" data-command="'+esc(JSON.stringify(config))+'">'+fields+
  '<div class="alert bad command-error" role="alert" hidden></div><div class="actions"><button class="btn primary" type="submit">'+esc(label)+'</button></div></form>';
}
export const reason=(label='Alasan keputusan')=>input('reason',label,'','textarea');

export function resetErrors(form) {
 form.querySelectorAll('[aria-invalid="true"]').forEach(ctrl=>{
  ctrl.removeAttribute('aria-invalid');ctrl.removeAttribute('aria-describedby');
  const line=ctrl.closest('label')?.querySelector('.field-error');
  if(line)line.hidden=true;
 });
 const banner=form.querySelector('.command-error');
 if(banner)banner.hidden=true;
}

export function errorState(form,error) {
 const banner=form.querySelector('.command-error');
 if(error.status===401&&$('#workspace')){
  location.replace('/masuk/?expired=1');return;
 }
 banner.textContent=error.message||'Permintaan belum dapat diproses.';
 banner.hidden=false;banner.tabIndex=-1;
 if(error.status===409){
  banner.insertAdjacentHTML('beforeend',' <button type="button" class="btn small review-latest">Tinjau versi terbaru</button>');
  banner.lastElementChild.addEventListener('click',()=>form.dispatchEvent(new CustomEvent('review-latest',{bubbles:true})));
 }
 let first=null;
 Object.entries(error.fields||{}).forEach(([key,message])=>{
  const ctrl=form.elements.namedItem(key), line=ctrl?.closest('label')?.querySelector('.field-error');
  if(!line)return;
  line.id='error-'+crypto.randomUUID();line.hidden=false;line.textContent=message;
  ctrl.setAttribute('aria-invalid','true');ctrl.setAttribute('aria-describedby',line.id);
  first??=ctrl;
 });
 (first||banner).focus();
}
function payload(form,fixed) {
 const items=Object.fromEntries(new FormData(form));
 const data={...fixed};
 for(const [key,value] of Object.entries(items)){
  if(key.startsWith('allocation-'))continue;
  if(key.endsWith('_kg'))data[key]=value.trim().replace(',','.');
  else if(key.endsWith('_at'))data[key]=value?value+'+07:00':'';
  else data[key]=value;
 }
 if(form.querySelector('.allocation-row'))data.allocations=[...form.querySelectorAll('.allocation-row')].map(row=>({
  material_id:row.querySelector('select').value, amount_kg:row.querySelector('input').value.replace(',','.')
 }));
 return data;
}
function confirmAction(message) {
 if(!message)return Promise.resolve(true);
 const box=$('#confirm-box');
 if(box.open)return Promise.resolve(false);
 $('#confirm-content').innerHTML='<h2 id="confirm-title">Konfirmasi tindakan</h2><p class="sub">'+esc(message)+'</p><form method="dialog" class="dialog-actions"><button class="btn" value="cancel" autofocus>Batal</button><button class="btn primary" value="confirm">Lanjutkan</button></form>';
 box.returnValue='';
 box.showModal();
 return new Promise(resolve=>box.addEventListener('close',()=>resolve(box.returnValue==='confirm'),{once:true}));
}
export function bindCommands(container, refresh) {
 container.querySelectorAll('form.command').forEach(form=>{
  const config=JSON.parse(form.dataset.command);
  let pending;
  form.addEventListener('submit', async userEvent=>{
   userEvent.preventDefault();
   if(form.getAttribute('aria-busy')==='true')return;
   resetErrors(form);
   const data=payload(form,config.fixed), digest=JSON.stringify(data);
   form.setAttribute('aria-busy','true');
   if(!await confirmAction(config.message)){
    form.removeAttribute('aria-busy');
    return;
   }
   if(!pending||pending.digest!==digest)pending={digest,key:crypto.randomUUID()};
   const submit=form.querySelector('button[type=submit]');
   const label=submit.textContent;
   submit.disabled=true;submit.textContent='Menyimpan…';
   try {
    const result=await api(config.url,{method:config.method,key:pending.key,data});
    pending=null;
    toast(result.status==='RECONCILIATION_PENDING'?'Rekonsiliasi tertunda tercatat.':'Tindakan tersimpan.');
    if(config.next){
     const next=config.next.replaceAll('{id}',result.id).replaceAll('{lot_id}',result.lot_id||'').replaceAll('{shipment_id}',result.shipment_id||'');
     if(form.isConnected)await navigate(next,refresh);
    }else if(form.isConnected)await refresh({focus:false});
   }catch(error){errorState(form,error);}
   finally{submit.disabled=false;submit.textContent=label;form.removeAttribute('aria-busy');}
  });
 });
}
