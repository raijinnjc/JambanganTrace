import {$,actor,api,alert,heading,input,toast} from './common.js';
import {dashboard} from './dashboard.js';
import {handleInspection} from './interaction.js';
import {bindCommands} from './forms.js';
import {materials,lots} from './upstream.js';
import {distribution} from './downstream.js';

const areas={ringkasan:'Ringkasan',material:'Material',lot:'Lot',distribusi:'Distribusi dan Pemakaian'};
let page=1, search='', revision=0, activePath='', filters={dari:'2026-01-01',sampai:'2026-02-01',cutoff:'',lot:''};
const root=$('#main');
$('.skip').addEventListener('click',event=>{event.preventDefault();root.focus();});
const context = {
 get page(){return page;},get search(){return search;},
 searchForm(label){return '<form class="filters search-form">'+input('q',label,search,'search')+
    '<button class="btn" type="submit">Cari</button></form>';},
};

const issue=(error)=>error.status===401?location.replace('/?expired=1'):root.innerHTML=heading(error.status===403?'Akses dibatasi':'Tampilan belum tersedia')+
  alert(error.message||'Terjadi gangguan saat memuat tampilan.','warn')+'<button type="button" class="btn retry-view">Coba lagi</button>';
async function render({focus=true}={}){
 const seq=++revision;
 const [area='ringkasan', id='', tab='']=location.hash.slice(1).split('/');
 const place=area||'ringkasan';
 if(location.hash==='#main'){root.focus();return;}
 const nextPath=[place,id,tab].join('/');
 if(activePath!==nextPath){page=1;activePath=nextPath;}
 if(!$('#page-title'))root.innerHTML='<div class="page-skeleton" role="status">Memuat ruang kerja…<span aria-hidden="true"></span><span aria-hidden="true"></span></div>';
 document.querySelectorAll('[data-area]').forEach(n=>n.dataset.area===place?n.setAttribute('aria-current','page'):n.removeAttribute('aria-current'));
 $('#breadcrumbs').textContent=areas[place]||'Ruang kerja';
 root.setAttribute('aria-busy','true');
 try{
  const fn={ringkasan:()=>dashboard(filters,page),material:()=>materials(id,context),lot:()=>lots(id,tab,context),
            distribusi:()=>distribution(id,tab,context)}[place];
  const html=fn?await fn():heading('Halaman tidak tersedia');
  if(seq!==revision)return;
  const current=root.querySelector('.lot-workbench');
  const template=document.createElement('template');
  template.innerHTML=html;
  const next=template.content.querySelector('.lot-workbench');
  const keepHeader=current&&next&&current.dataset.lot===next.dataset.lot&&
   current.querySelector('.lot-identity').isEqualNode(next.querySelector('.lot-identity'));
  if(keepHeader){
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
   bindCommands(root,render);
   if(focus)$('#page-title')?.focus({preventScroll:true});
  }
 }catch(error){if(seq===revision)issue(error);}
 finally{if(seq===revision)root.removeAttribute('aria-busy');}
}
function keepValues(form){
 const index=[...root.querySelectorAll('.command')].indexOf(form);
 return {index,values:[...new FormData(form)],rows:form.querySelectorAll('.allocation-row').length};
}
root.addEventListener('click',e=>{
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
root.addEventListener('submit',e=>{
 if(e.target.id==='report-filter'){
  e.preventDefault();
  filters=Object.fromEntries(new FormData(e.target));
  if(filters.cutoff)filters.cutoff+='+07:00';
  page=1;render();
 }
 if(e.target.matches('.search-form')){
  e.preventDefault();search=new FormData(e.target).get('q');page=1;render();
 }
});

if(!actor){
 const form=$('#login');
 const note=$('#login-error');
 if(new URL(location.href).searchParams.has('expired')){note.textContent='Sesi berakhir. Silakan masuk kembali.';note.hidden=false;}
 form?.addEventListener('submit',async e=>{
  e.preventDefault();
  const submit=form.querySelector('button[type="submit"]');
  submit.disabled=true;submit.textContent='Memeriksa…';note.hidden=true;
  try{
   const result=await api('auth/login',{method:'POST',data:Object.fromEntries(new FormData(form))});
   const homes={ADM:'ringkasan',TER:'material',OLH:'lot',MUT:'lot',LEP:'lot',DIS:'distribusi',VER:'distribusi'};
   location.replace('/#'+homes[result.role]);location.reload();
  }catch(error){note.textContent=error.message||'Gagal masuk.';note.hidden=false;}
  finally{submit.disabled=false;submit.textContent='Masuk';}
 });
}else{
 $('#end-session').addEventListener('click',async()=>{
  try{await api('auth/logout',{method:'POST'});location.replace('/');location.reload();}
  catch(error){toast(error.message||'Gagal keluar.');}
 });
 window.addEventListener('hashchange',()=>render());
 render();
}
