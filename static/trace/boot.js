import {$,actor,role,api,esc,alert,panel,heading,link,table,pages,input,choose,query,when,mass,badge,toast} from './common.js';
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

function renderFixturePeriod(p) {
 const format=value=>String(value).slice(0,10);
 const cutoff=Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Jakarta',dateStyle:'short',timeStyle:'medium'}).format(new Date(p.cutoff)).replace(' ','T');
 return {start:filters.dari||format(p.from),end:filters.sampai||format(p.to),cutoff};
}
async function dashboard() {
 const params={...filters,page:String(page)};
 if(!params.cutoff)delete params.cutoff;
 const [d,options]=await Promise.all([api('dashboard?'+query(params)),api('lots')]);
 const dates=renderFixturePeriod(d.period);
 const toolbar='<form class="filters" id="report-filter">'+input('dari','Awal kohor',dates.start,'date')+
  input('sampai','Akhir kohor · eksklusif',dates.end,'date')+
  input('cutoff','Cutoff · WIB',dates.cutoff,'datetime-local')+
  choose('lot','Lot',[['','Semua lot'],...options.items.map(x=>[x.id,x.code])],filters.lot)+'<button type="submit" class="btn primary">Terapkan filter</button></form>';
 const captions=[['compost_g','Kompos ayakan'],['released_g','Rilis pertama'],['dispatched_g','Dikirim'],['received_g','Diterima'],['used_g','Pakai terverifikasi'],['residue_g','Residu proses']];
 const flow='<section class="hero"><div class="section-head"><div><h2>Aliran kompos tercatat</h2><p class="sub">Cutoff '+esc(when(d.period.cutoff))+'</p></div><small>Masuk eksternal <strong>'+mass(d.cards.external_g)+'</strong> · Fraksi internal <strong>'+
  mass(d.cards.internal_g)+'</strong></small></div><div class="pipeline">'+captions.map(([key,name])=>'<div class="stage"><small>'+esc(name)+'</small><b>'+mass(d.cards[key])+'</b></div>').join('')+'</div></section>';
 const kpis='<section class="stack"><div><h2>Indikator operasional</h2><p class="sub">Basis pengukuran berbeda menurut indikator.</p></div><div class="grid">'+
  d.kpis.map(k=>'<article class="card"><div class="kpi-title"><span>'+esc(k.key)+'</span>'+esc(k.title)+'</div><div class="kpi-value '+(k.value.length>10?'words':'')+'">'+esc(k.value)+'</div><small class="muted">'+
  esc(k.numerator??'Belum ada biaya')+' / '+esc(k.denominator)+' '+esc(k.basis_unit)+'</small><details><summary>Basis</summary><p class="hint">'+
  esc(k.basis+' · '+k.formula+' · '+k.coverage)+' · cutoff '+esc(when(d.period.cutoff))+'</p></details></article>').join('')+'</div></section>';
 const recap=panel('Rekap lot',table(['Lot','Selesai','Proses','Kompos','Mutu','Pelepasan','Keselamatan','Kirim','Terima','Pakai'],
  d.recap.items.map(x=>[link('lot/'+x.id+'/riwayat',x.code),esc(when(x.finished_at)),badge(x.status),x.compost_g===null?'Belum final':mass(x.compost_g),
   badge(x.quality),badge(x.release),badge(x.safety),mass(x.dispatched_g),mass(x.received_g),mass(x.used_g)]),[3,7,8,9])+pages(d.recap));
 let audit='';
 if(role('ADM')){
  const result=await api('audit');
  audit=panel('Audit aktivitas',table(['Waktu','Akun','Aksi','Hasil','Alasan'],
   result.items.map(row=>[esc(when(row.occurred_at)),esc(row.actor||'—'),esc(row.action),esc(row.result),esc(row.reason||'—')])));
 }
 return heading('Ringkasan','Status pengolahan, pelepasan dan pemakaian kompos.')+'<div class="stack">'+toolbar+
  (d.period.partial?alert('Periode parsial. Cutoff berada di dalam kohor.','warn'):'')+flow+
  (filters.lot?'<p class="hint">Basis bahan eksternal dan fraksi internal tetap mencakup kohor material.</p>':'')+
  kpis+recap+audit+'</div>';
}

const issue=(error)=>error.status===401?location.replace('/?expired=1'):root.innerHTML=heading(error.status===403?'Akses dibatasi':'Tampilan belum tersedia')+
  alert(error.message||'Terjadi gangguan saat memuat tampilan.','warn')+'<button type="button" class="btn retry-view">Coba lagi</button>';
async function render({focus=true}={}){
 const seq=++revision;
 const [area='ringkasan', id='', tab='']=location.hash.slice(1).split('/');
 const place=area||'ringkasan';
 if(location.hash==='#main'){root.focus();return;}
 const nextPath=[place,id,tab].join('/');
 if(activePath!==nextPath){page=1;activePath=nextPath;}
 document.querySelectorAll('[data-area]').forEach(n=>n.dataset.area===place?n.setAttribute('aria-current','page'):n.removeAttribute('aria-current'));
 $('#breadcrumbs').textContent=areas[place]||'Ruang kerja';
 root.setAttribute('aria-busy','true');
 try{
  const fn={ringkasan:()=>dashboard(),material:()=>materials(id,context),lot:()=>lots(id,tab,context),
            distribusi:()=>distribution(id,tab,context)}[place];
  const html=fn?await fn():heading('Halaman tidak tersedia');
  if(seq!==revision)return;
  root.innerHTML=html;
  bindCommands(root,render);
  if(focus)$('#page-title')?.focus({preventScroll:true});
 }catch(error){if(seq===revision)issue(error);}
 finally{if(seq===revision)root.removeAttribute('aria-busy');}
}
function keepValues(form){
 const index=[...root.querySelectorAll('.command')].indexOf(form);
 return {index,values:[...new FormData(form)],rows:form.querySelectorAll('.allocation-row').length};
}
root.addEventListener('click',e=>{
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
