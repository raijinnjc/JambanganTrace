import {bindNavigation,currentRoute,route} from './navigation.js';
import {$,actor,api,alert,heading,input,choose,toast} from './common.js';
import {dashboard,reportDates} from './dashboard.js';
import {revealChange} from './motion-controller.js';
import {handleInspection,selectFlowStage} from './interaction.js';
import {bindCommands} from './forms.js';
import {materials,lots} from './upstream.js';
import {distribution} from './downstream.js';
import {mountSpatial, spatialMarkup} from './spatial.js';

const loadedMaps = new WeakSet();
function loadSpatial(node, signal) {
 if(loadedMaps.has(node)) return;
 loadedMaps.add(node);
 node.innerHTML='<p role="status">Memuat catatan lokasi…</p>';
 const cutoff=node.dataset.cutoff ? '?cutoff='+encodeURIComponent(node.dataset.cutoff):'';
 api('lots/'+node.dataset.lotId+'/spatial'+cutoff,{signal}).then(data=>{
  if(!node.isConnected)return;
  node.innerHTML=spatialMarkup()+'<p class="ex-note">Batas waktu data '+esc(new Intl.DateTimeFormat('id-ID',{dateStyle:'medium',timeStyle:'short',timeZone:'Asia/Jakarta'}).format(new Date(data.cutoff)))+' WIB.</p>';
  mountSpatial(node.querySelector('[data-spatial]'),data);
 },error=>{
  loadedMaps.delete(node);
  if(node.isConnected&&error.name!=='AbortError')node.innerHTML=alert(error.message,'warn')+'<button class="ex-btn" type="button" data-map-retry>Coba lagi</button>';
 });
}
function mountWorkspaceMaps(container, signal) {
 for(const node of container.querySelectorAll('[data-workspace-map]')){
  if(loadedMaps.has(node))continue;
  const disclosure=node.closest('details');
  if(!disclosure || disclosure.open)loadSpatial(node,signal);
  else disclosure.addEventListener('toggle',()=>{if(disclosure.open)loadSpatial(node,signal);});
 }
}

let page=1, search='', kind='', revision=0, activePath='', filters={period:'jan',...reportDates('jan'),cutoff:'',lot:''};
const root=$('#main');
let reportRequest, hasEntered=false;
$('.skip').addEventListener('click',event=>{event.preventDefault();root.focus();});
const context = {
 get page(){return page;},get search(){return search;},
 get kind(){return kind;},
 searchForm(label, types=[]){return '<form class="filters search-form">'+input('q',label,search,'search')+
    (types.length?choose('type','Jenis',[['','Semua jenis'],...types],kind):'')+
    '<button class="btn" type="submit">Cari</button></form>';},
};

const issue=(error)=>error.status===401?location.replace('/masuk/?expired=1'):root.innerHTML=heading(error.status===403?'Akses dibatasi':'Tampilan belum tersedia')+
  alert(error.message||'Terjadi gangguan saat memuat tampilan.','warn')+'<button type="button" class="btn retry-view">Coba lagi</button>';
async function render({focus=true}={}){
 reportRequest?.abort();
 const seq=++revision;
 const [area='ringkasan', id='', tab='']=currentRoute();
 const place=area||'ringkasan';
 const nextPath=[place,id,tab].join('/');
 if(activePath!==nextPath){page=1;search='';kind='';activePath=nextPath;}
 if(!$('#page-title'))root.innerHTML='<div class="page-skeleton" role="status">Memuat ruang kerja…<span aria-hidden="true"></span><span aria-hidden="true"></span></div>';
 document.querySelectorAll('[data-area]').forEach(n=>n.dataset.area===place?n.setAttribute('aria-current','page'):n.removeAttribute('aria-current'));
 root.classList.toggle('page-body',place!=='ringkasan');
 root.setAttribute('aria-busy','true');
 try{
  const oldReport=root.querySelector('.concept-a-report');
  if(place==='ringkasan')reportRequest=new AbortController();
  const selected=Number(oldReport?.querySelector('[data-flow-stage][aria-pressed=true]')?.dataset.stageId??6);
  const fn={ringkasan:()=>dashboard(filters,page,{signal:reportRequest.signal,selected}),material:()=>materials(id,context),lot:()=>lots(id,tab,context),
            distribusi:()=>distribution(id,tab,context)}[place];
  const html=fn?await fn():heading('Halaman tidak tersedia');
  if(seq!==revision)return;
  const current=root.querySelector('.lot-workbench');
  const template=document.createElement('template');
  template.innerHTML=html;
  const next=template.content.querySelector('.lot-workbench');
  const nextReport=template.content.querySelector('.concept-a-report');
  if(oldReport&&nextReport){
   oldReport.querySelector('.report-error').textContent='';
   const latestSelected=oldReport.querySelector('[data-flow-stage][aria-pressed=true]')?.dataset.stageId;
   const targetStage=[...nextReport.querySelectorAll('[data-flow-stage]')].find(node=>node.dataset.stageId===latestSelected);
   if(targetStage&&latestSelected!==String(selected))selectFlowStage(targetStage,{animate:false});
   for(const part of nextReport.querySelectorAll('[data-report-part]')){
    const old=oldReport.querySelector('[data-report-part="'+part.dataset.reportPart+'"]');
    if(old?.isEqualNode(part))continue;
    const active=old?.contains(document.activeElement)?document.activeElement:null;
    old?.replaceWith(part);
    if(active?.dataset.page)part.querySelector('[data-page]:not([disabled])')?.focus({preventScroll:true});
    if(active?.dataset.stageId){
     const replacement=[...part.querySelectorAll('[data-stage-id]')].find(node=>node.dataset.stageId===active.dataset.stageId);
     replacement?.focus({preventScroll:true});
    }
    revealChange(part);
   }
   mountWorkspaceMaps(root);
   return;
  }
  if(nextReport&&!hasEntered){
   hasEntered=true;
   const parts=['.a-intro>div','.filters','.a-main','#records','#indicators'];
   parts.forEach((selector,index)=>{
    const node=nextReport.querySelector(selector);
    node.dataset.enter='';node.style.setProperty('--order',index+1);
   });
  }
  const keepHeader=current&&next&&current.dataset.lot===next.dataset.lot&&
   current.querySelector('.lot-identity').isEqualNode(next.querySelector('.lot-identity'));
  const previousSearch=root.querySelector('.search-form');
  const replacementSearch=template.content.querySelector('.search-form');
  const previousResults=root.querySelector('[data-search-results]');
  const replacementResults=template.content.querySelector('[data-search-results]');
  if(previousSearch && replacementSearch && previousResults && replacementResults &&
     root.querySelector('h1')?.textContent===template.content.querySelector('h1')?.textContent){
   const active=previousResults.contains(document.activeElement);
   previousResults.replaceWith(replacementResults);
   revealChange(replacementResults);
   if(active)replacementResults.querySelector('button:not([disabled]), a')?.focus({preventScroll:true});
  }else if(keepHeader){
   current.querySelector('.lot-section').replaceWith(next.querySelector('.lot-section'));
   [...current.querySelectorAll('.tab')].forEach((link,i)=>{
    if(next.querySelectorAll('.tab')[i]?.hasAttribute('aria-current'))link.setAttribute('aria-current','page');
    else link.removeAttribute('aria-current');
   });
   bindCommands(current.querySelector('.lot-section'),render);
   const panelTitle=current.querySelector('.lot-section h2');
   if(focus&&panelTitle){panelTitle.tabIndex=-1;panelTitle.focus({preventScroll:true});}
  }else{
   root.replaceChildren(template.content);
   if(!nextReport)revealChange(root.firstElementChild);
   bindCommands(root,render);
   for(const fields of root.querySelectorAll('.material-fields'))updateMaterialFields(fields.closest('form'));
   if(focus)$('#page-title')?.focus({preventScroll:true});
  }
  mountWorkspaceMaps(root);
 }catch(error){
  if(seq!==revision||error.name==='AbortError')return;
  const reportError=root.querySelector('.report-error');
  if(place==='ringkasan'&&reportError&&error.status!==401)reportError.textContent=error.message||'Laporan belum dapat dimuat.';
  else issue(error);
 }
 finally{if(seq===revision)root.removeAttribute('aria-busy');}
}
function keepValues(form){
 const index=[...root.querySelectorAll('.command')].indexOf(form);
 return {index,values:[...new FormData(form)],rows:form.querySelectorAll('.allocation-row').length};
}
root.addEventListener('click',e=>{
 const mapRetry=e.target.closest('[data-map-retry]');
 if(mapRetry){loadSpatial(mapRetry.closest('[data-workspace-map]'));return;}
 if(handleInspection(e))return;
 const retry=e.target.closest('.retry-view');
 if(retry){render();return;}
 const paging=e.target.closest('[data-page]');
 if(paging&&!paging.disabled){page=Number(paging.dataset.page);render();return;}
 const add=e.target.closest('.allocation-add');
 if(add){
  const form=add.closest('form');
  form.querySelector('.allocation-list').append(form.querySelector('template').content.cloneNode(true));
  [...form.querySelectorAll('.allocation-row')].at(-1)?.querySelector('select')?.focus();
 }
 const remove=e.target.closest('.allocation-remove');
 if(remove){
  const row=remove.closest('.allocation-row'), form=row.closest('form');
  if(form.querySelectorAll('.allocation-row').length>1){row.remove();form.querySelector('.allocation-add').focus();}
  else toast('Pertahankan sedikitnya satu fraksi.');
 }
});
root.addEventListener('review-latest',async e=>{
 const {index,values,rows}=keepValues(e.target);
 await render({focus:false});
 const renewed=root.querySelectorAll('.command')[index];
 if(renewed&&renewed.dataset.command&&JSON.parse(renewed.dataset.command).url===JSON.parse(e.target.dataset.command).url){
  while(renewed.querySelectorAll('.allocation-row').length<rows&&renewed.querySelector('template')){
   renewed.querySelector('.allocation-list').append(renewed.querySelector('template').content.cloneNode(true));
  }
  const used={};
  for(const [name,val] of values){
   const matches=[...renewed.elements].filter(el=>el.name===name);
   const input=matches[used[name]||0];
   used[name]=(used[name]||0)+1;
   if(input)input.value=val;
  }
  renewed.querySelector('input, select, button')?.focus();
  toast('Versi terbaru dimuat. Periksa kembali isian sebelum mengirim.');
 }else toast('Keadaan baru membatasi tindakan ini.');
});
root.addEventListener('change',event=>{
 const field=event.target;
 const form=field.form;
 if(form?.id!=='report-filter'||!['period','lot'].includes(field.name))return;
 const period=form.elements.period.value;
 form.querySelector('.report-custom').hidden=period!=='custom';
 if(period==='custom')return;
 const dates=reportDates(period);
 form.elements.dari.value=dates.dari;
 form.elements.sampai.value=dates.sampai;
 form.elements.cutoff.value='';
 filters={period,...dates,cutoff:'',lot:form.elements.lot.value};
 page=1;
 render({focus:false});
});
root.addEventListener('submit',e=>{
 if(e.target.id==='report-filter'){
  e.preventDefault();
  filters=Object.fromEntries(new FormData(e.target));
  if(filters.cutoff)filters.cutoff+='+07:00';
  page=1;render({focus:false});
 }
 if(e.target.matches('.search-form')){
  e.preventDefault();const fields=new FormData(e.target);
  search=fields.get('q');kind=fields.get('type')||'';page=1;render({focus:false});
 }
});

if(!actor){
 const form=$('#login');
 const note=$('#login-error');
 form?.addEventListener('submit',async e=>{
  e.preventDefault();
  const submit=form.querySelector('button[type="submit"]');
  submit.disabled=true;submit.textContent='Memeriksa…';note.hidden=true;
  try{
   const result=await api('auth/login',{method:'POST',data:Object.fromEntries(new FormData(form))});
   const homes={ADM:'ringkasan',TER:'material',OLH:'lot',MUT:'lot',LEP:'lot',DIS:'distribusi',VER:'distribusi'};
   location.replace(route(homes[result.role]));
  }catch(error){note.textContent=error.message||'Gagal masuk.';note.hidden=false;}
  finally{submit.disabled=false;submit.textContent='Masuk';}
 });
}else{
 $('#end-session').addEventListener('click',async()=>{
  try{await api('auth/logout',{method:'POST'});location.replace('/masuk/');}
  catch(error){toast(error.message||'Gagal keluar.');}
 });
 bindNavigation(render);
 render({focus:false});
}

function updateMaterialFields(form){
 const fields=form.elements;
 const allowed=fields.record_kind.value==='EXTERNAL'?['MIXED','SEGREGATED','OTHER_ORGANIC']:['SORTED_FOOD','OTHER_ORGANIC'];
 for(const option of fields.material_class.options)option.hidden=option.disabled=!allowed.includes(option.value);
 if(!allowed.includes(fields.material_class.value))fields.material_class.value=allowed[0];
 const read=value=>/^\d+(?:[.,]\d{1,3})?$/.test(value.trim())?Math.round(Number(value.replace(',','.'))*1000):NaN;
 const net=read(fields.gross_kg.value)-read(fields.tare_kg.value);
 fields.namedItem('net-preview').value=Number.isSafeInteger(net)&&net>0
  ?new Intl.NumberFormat('id-ID',{maximumFractionDigits:3}).format(net/1000)+' kg':'—';
}
root.addEventListener('input', event=>{
 const field=event.target;
 if(['record_kind','gross_kg','tare_kg'].includes(field.name)&&field.closest('.material-fields'))updateMaterialFields(field.form);
});
