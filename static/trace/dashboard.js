import {api,role,esc,alert,link,table,pages,input,choose,query,when,mass,stamp,choicesFrom} from './common.js';

const attentionLabels={
 MASS:'Selisih neraca', QUALITY_DRAFT:'Draf asesmen belum diajukan', RELEASE:'Pelepasan menunggu putusan',
 RECEIPT:'Sisa penerimaan terbuka', USE:'Klaim menunggu verifikasi',
};
const questions={
 A:'Berapa lot selesai yang asal bahan dan prosesnya tercatat lengkap?',
 B:'Berapa lot yang seluruh rantainya sudah diverifikasi?',
 C:'Berapa lot yang memiliki putusan mutu yang masih berlaku?',
 D:'Berapa lot yang memenuhi profil mutu demonstrasi?',
 E:'Berapa bagian kompos yang telah dikirim dari kapasitas persetujuan pertama?',
 F:'Berapa bagian kompos yang diterima telah terbukti digunakan?',
 G:'Berapa bagian berat masukan proses yang tercatat sebagai residu padat?',
 H:'Berapa biaya tercatat per kilogram kompos yang sesuai dan terbukti digunakan?',
};
const stages=[
 ['external_g','Masuk eksternal','Neto berdasarkan tanggal timbang.'],
 ['internal_g','Fraksi internal','Bahan hasil sortir pada kohor timbang.'],
 ['compost_g','Kompos ayakan','Keluaran dari lot selesai dalam kohor proses.'],
 ['released_g','Rilis pertama','Kapasitas beku pada persetujuan pertama dalam kohor rilis.'],
 ['dispatched_g','Dikirim','Dikirim dari kohor rilis pertama hingga cutoff.'],
 ['received_g','Diterima','Massa dari kohor penerimaan.'],
 ['used_g','Terbukti digunakan','Massa pakai efektif dari kohor penerimaan.'],
 ['residue_g','Residu proses','Residu padat dari lot selesai dalam kohor proses.'],
];
const wires='<svg viewBox="0 0 700 40" preserveAspectRatio="none" aria-hidden="true"><path d="M70 32h100l40-24h100l40 24h100l40-24h100l40 24" stroke="currentColor" stroke-width="1.4" vector-effect="non-scaling-stroke" opacity=".65" fill="none"/><g fill="currentColor"><circle cx="70" cy="32" r="3"/><circle cx="210" cy="8" r="3"/><circle cx="350" cy="32" r="3"/><circle cx="490" cy="8" r="3"/><circle cx="630" cy="32" r="3"/></g></svg>';

function materialStage(cards,index,selected){
 const [key,title,basis]=stages[index];
 const value=mass(cards[key]);
 return '<button type="button" data-flow-stage data-stage-id="'+index+'" data-name="'+esc(title)+'" data-value="'+esc(value)+
  '" data-basis="'+esc(basis)+'" aria-pressed="'+String(index===selected)+'"><span>'+esc(title)+'</span> <b>'+esc(value)+'</b></button>';
}

function flow(cards,period,selected,lot){
 const btn=index=>materialStage(cards,index,selected);
 const [key,title,basis]=stages[selected];
 return '<section class="a-main" data-report-part="flow" data-flow-board><header><div><h2>Aliran kompos</h2>'+
  '<p class="cutoff">Cutoff '+esc(when(period.cutoff))+' · Menggunakan data sintetis</p></div><p class="cutoff">Basis tiap tahap berbeda</p></header>'+
  '<details class="report-disclosure"><summary>Peta spasial</summary>'+(lot?'<div data-workspace-map data-lot-id="'+esc(lot)+'" data-cutoff="'+esc(period.cutoff)+'"></div>':'<p>Pilih satu lot melalui filter untuk melihat lokasi yang terkait.</p>')+'</details>'+
  '<div class="a-source" aria-label="Bahan dan residu">'+[0,1,7].map(btn).join('')+'</div>'+
  '<div class="a-stages">'+wires+[2,3,4,5,6].map(btn).join('')+'</div>'+
  '<div class="a-observe" data-flow-detail aria-live="polite"><small>'+esc(title)+'</small><strong>'+esc(mass(cards[key]))+
  '</strong><p class="flow-basis">'+esc(basis)+'</p></div>'+
  (lot?'<p class="cutoff">Masuk eksternal dan fraksi memakai kohor material.</p>':'')+'</section>';
}

function ledger(metrics,cutoff){
 return '<section data-report-part="ledger" id="indicators"><h2>Indikator operasional</h2><div class="ledger">'+metrics.map(k=>{
  const data={title:k.title,description:questions[k.key],items:[['Hasil',k.value],['Cara hitung',k.formula],['Pembilang',k.numerator??'Data belum tersedia'],
   ['Penyebut',k.denominator??'Data belum tersedia'],['Satuan basis',k.basis_unit],['Satuan hasil',k.unit],
   ['Kohor',k.basis],['Batas waktu data',cutoff],['Cakupan',k.coverage]]};
  return '<button type="button" data-inspect="'+esc(JSON.stringify(data))+'"><span>'+esc(k.key)+'</span><span>'+esc(k.title)+
   '</span><strong>'+esc(k.value)+'</strong><i aria-hidden="true">↗</i></button>';
 }).join('')+'</div></section>';
}

export function reportDates(period, now=new Date()){
 if(period==='jan')return {dari:'2026-01-01',sampai:'2026-02-01'};
 if(period==='feb')return {dari:'2026-02-01',sampai:'2026-03-01'};
 const current=new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Jakarta',year:'numeric',month:'2-digit'}).format(now);
 const [year,month]=current.split('-').map(Number);
 const next=new Date(Date.UTC(year,month,1)).toISOString().slice(0,10);
 return {dari:current+'-01',sampai:next};
}

export async function dashboard(filters,page,{signal,selected=6}={}){
 const {dari,sampai,lot,cutoff}=filters;
 const params={dari,sampai,lot,cutoff,page:String(page)};
 if(!params.cutoff)delete params.cutoff;
 const [d,options,audit]=await Promise.all([api('dashboard?'+query(params),{signal}),choicesFrom('lots',{},{signal}),
  role('ADM')?api('audit',{signal}):null]);
 const lotChoices=options.map(x=>[x.id,x.code]);
 if(filters.lot&&!lotChoices.some(([id])=>id===filters.lot))lotChoices.push([filters.lot,'Lot terpilih']);
 const toolbar='<form class="filters" id="report-filter">'+
  choose('period','Periode',[['jan','Januari 2026'],['feb','Februari 2026'],['current','Bulan ini'],['custom','Periode khusus']],filters.period)+
  choose('lot','Saring lot',[['','Semua lot'],...lotChoices],lot)+
  '<div class="report-custom" '+(filters.period==='custom'?'':'hidden')+'>'+input('dari','Awal kohor',dari,'date')+
  input('sampai','Akhir kohor · eksklusif',sampai,'date')+
  input('cutoff','Batas waktu data · WIB',cutoff.replace('+07:00',''),'datetime-local',{hint:'Kosong memakai akhir kohor atau waktu server.'})+
  '<button type="submit" class="details-button">Terapkan filter</button></div></form>';
 const attention=d.recap.items.flatMap(row=>(row.attention||[]).filter(key=>attentionLabels[key]).map(key=>
  '<article class="attention-item"><small>'+esc(attentionLabels[key])+'</small><p>'+link('lot/'+row.id+'/riwayat',row.code)+'</p></article>'));
 const state=row=>{
  if(row.safety)return row.safety;
  if(row.status==='RECONCILIATION_PENDING')return 'Selisih neraca';
  if(row.quality==='FAIL')return 'Mutu tidak sesuai';
  if(row.quality==='INCOMPLETE')return 'Bukti belum lengkap';
  if(row.received_g<row.dispatched_g)return 'Terima sebagian';
  if(row.used_g>0&&row.used_g===row.compost_g)return 'Pakai terverifikasi';
  return row.release||row.status;
 };
 const recap='<section id="records" data-report-part="recap"><div class="section-line"><h2>Rekam lot</h2><small>'+
  esc(d.recap.total)+' lot · cutoff '+esc(when(d.period.cutoff))+'</small></div>'+
  table(['Lot','Proses','Keadaan','Kompos','Terima','Pakai sah'],
   d.recap.items.map(x=>[link('lot/'+x.id,x.code),esc(stamp(x.status)),esc(stamp(state(x))),
    x.compost_g===null?'—':mass(x.compost_g),mass(x.received_g),mass(x.used_g)]),[3,4,5])+
  (d.recap.total>d.recap.page_size?pages(d.recap):'')+'</section>';
 const auditPanel=audit?'<details class="report-disclosure"><summary>Audit aktivitas</summary>'+
  table(['Waktu','Akun','Aksi','Hasil','Alasan'],audit.items.map(row=>
  [esc(when(row.occurred_at)),esc(row.actor||'—'),esc(row.action),esc(row.result),esc(row.reason||'—')]))+'</details>':'';
 return '<article class="concept-a-report"><div class="a-intro" id="report"><div><p class="eyebrow">Ringkasan</p>'+
  '<h1 id="page-title" tabindex="-1">Jejak operasional.</h1><p class="flow-basis">Pantau perjalanan sisa makanan menjadi kompos, mulai dari pengolahan hingga pemanfaatannya.</p></div>'+toolbar+'</div><div class="report-error" role="status"></div>'+
  '<div data-report-part="partial">'+(d.period.partial?alert('Periode parsial. Cutoff berada di dalam kohor.','warn'):'')+'</div>'+
  flow(d.cards,d.period,selected,filters.lot)+'<div class="a-work">'+recap+ledger(d.kpis,when(d.period.cutoff))+'</div>'+
  '<div class="supplementary stack" data-report-part="supplementary"><details class="report-disclosure"><summary>Perlu perhatian · lot pada halaman ini</summary>'+(attention.length?
   '<div class="attention-list">'+attention.join('')+'</div>':alert('Tidak ada penanda pada halaman rekap ini.','neutral'))+'</details>'+auditPanel+'</div></article>';
}
