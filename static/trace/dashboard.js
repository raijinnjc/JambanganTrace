import {api, role, esc, alert, panel, heading, link, table, pages, input, choose, query, when, mass, badge} from './common.js';
import {materialFlow} from './visuals.js';

const attentionLabels={
 MASS:'Selisih neraca', QUALITY_DRAFT:'Draf asesmen belum diajukan', RELEASE:'Pelepasan menunggu putusan',
 RECEIPT:'Sisa penerimaan terbuka', USE:'Klaim menunggu verifikasi',
};
const highlighted=['A','B','F'];

export function metricBoard(metrics, cutoff){
 const inspect=(k,label)=>'<button type="button" class="metric-button" data-inspect="'+esc(JSON.stringify({
  title:k.title,description:k.formula,items:[['Nilai',k.value],['Pembilang',k.numerator??'Data belum tersedia'],
   ['Penyebut',k.denominator??'Data belum tersedia'],['Satuan basis',k.basis_unit],['Satuan hasil',k.unit],['Kohor',k.basis],
   ['Cutoff',cutoff],['Cakupan',k.coverage]],
 }))+'" aria-label="'+esc('Lihat basis '+k.title)+'">'+esc(label)+'</button>';
 const cards=highlighted.map(key=>metrics.find(k=>k.key===key)).filter(Boolean).map(k=>'<article class="featured-card">'+
  '<h3>'+esc(k.title)+'</h3><div class="metric-amount">'+esc(k.value)+'</div>'+
  '<small>'+esc(k.numerator??'—')+' / '+esc(k.denominator??'—')+' '+esc(k.basis_unit)+'</small>'+inspect(k,'Lihat basis')+'</article>').join('');
 const compact=metrics.filter(k=>!highlighted.includes(k.key)).map(k=>'<div><span>'+esc(k.title)+'</span><strong>'+
  esc(k.value)+'</strong>'+inspect(k,'Basis')+'</div>').join('');
 return '<section class="stack"><h2>Indikator operasional</h2><div class="metric-layout"><div class="featured-metrics">'+cards+
  '</div><details class="metric-lines"><summary>Indikator lainnya</summary>'+compact+'</details></div></section>';
}

export async function dashboard(filters,page){
 const params={...filters,page:String(page)};
 if(!params.cutoff)delete params.cutoff;
 const [d,options]=await Promise.all([api('dashboard?'+query(params)),api('lots')]);
 const cutoff=Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Jakarta',dateStyle:'short',timeStyle:'medium'})
  .format(new Date(d.period.cutoff)).replace(' ','T');
 const toolbar='<form class="filters" id="report-filter">'+input('dari','Awal kohor',filters.dari,'date')+
  input('sampai','Akhir kohor · eksklusif',filters.sampai,'date')+input('cutoff','Cutoff · WIB',cutoff,'datetime-local')+
  choose('lot','Lot',[['','Semua lot'],...options.items.map(x=>[x.id,x.code])],filters.lot)+
  '<button type="submit" class="btn primary">Terapkan filter</button></form>';
 const attention=d.recap.items.flatMap(row=>(row.attention||[]).filter(key=>attentionLabels[key]).map(key=>
  '<article class="attention-item"><small>'+esc(attentionLabels[key])+'</small><p>'+link('lot/'+row.id+'/riwayat',row.code)+'</p></article>'));
 const recap=panel('Rekap lot',table(['Lot','Selesai','Proses','Kompos','Mutu','Pelepasan','Keselamatan','Kirim','Terima','Pakai'],
  d.recap.items.map(x=>[link('lot/'+x.id+'/riwayat',x.code),esc(when(x.finished_at)),badge(x.status),x.compost_g===null?'Belum final':mass(x.compost_g),
   badge(x.quality),badge(x.release),badge(x.safety),mass(x.dispatched_g),mass(x.received_g),mass(x.used_g)]),[3,7,8,9])+pages(d.recap));
 let audit='';
 if(role('ADM')){
  const result=await api('audit');
  audit=panel('Audit aktivitas',table(['Waktu','Akun','Aksi','Hasil','Alasan'],
   result.items.map(row=>[esc(when(row.occurred_at)),esc(row.actor||'—'),esc(row.action),esc(row.result),esc(row.reason||'—')])));
 }
 return heading('Ringkasan','Jejak bahan, pelepasan dan pemakaian kompos.')+'<div class="dashboard-layout">'+toolbar+
  (d.period.partial?alert('Periode parsial. Cutoff berada di dalam kohor.','warn'):'')+materialFlow(d.cards,when(d.period.cutoff))+
  (filters.lot?'<p class="hint">Masuk eksternal dan fraksi internal tetap memakai kohor material.</p>':'')+
  metricBoard(d.kpis,when(d.period.cutoff))+panel('Perlu perhatian · lot pada halaman ini',attention.length?
   '<div class="attention-list">'+attention.join('')+'</div>':alert('Tidak ada penanda pada halaman rekap ini.','neutral'))+recap+audit+'</div>';
}
