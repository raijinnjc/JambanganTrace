import {esc, mass} from './common.js';

export const flowStages = [
 ['external_g','Masuk eksternal','Neto material eksternal berdasarkan tanggal timbang.'],
 ['internal_g','Fraksi internal','Neto fraksi hasil sortir berdasarkan tanggal timbang. Material ini dapat tercatat lagi sebagai bagian dari induknya.'],
 ['compost_g','Kompos ayakan','Massa kompos dari lot selesai dalam kohor.'],
 ['released_g','Rilis pertama','Kapasitas beku pada persetujuan pertama dalam kohor rilis.'],
 ['dispatched_g','Dikirim','Kirim sampai cutoff dari lot yang pertama kali dirilis dalam kohor.'],
 ['received_g','Diterima','Jumlah terima efektif dalam kohor penerimaan.'],
 ['used_g','Pakai terverifikasi','Jumlah pakai efektif sampai cutoff dari kohor penerimaan.'],
 ['residue_g','Residu proses','Residu padat proses dari lot selesai dalam kohor.'],
];

export function materialFlow(cards, cut, format=mass){
 const make=([key,name,description])=>{
  const value=format(cards[key]);
  return '<button type="button" class="flow-choice" data-flow-stage data-name="'+esc(name)+'" data-value="'+esc(value)+
   '" data-basis="'+esc(description)+'" aria-pressed="'+(key==='used_g')+'"><span>'+esc(name)+'</span><b>'+esc(value)+'</b></button>';
 };
 return '<section class="flow-board" data-flow-board aria-label="Aliran kompos tercatat"><div class="flow-chart">'+
  '<header><h2>Aliran kompos tercatat</h2><p class="sub">Cutoff '+esc(cut)+'</p></header><div><h3>Catatan bahan</h3><div class="flow-intake">'+
  flowStages.slice(0,2).map(make).join('')+'</div></div><div><h3>Tahapan hilir</h3>'+
  '<svg class="flow-network" viewBox="0 0 500 16" preserveAspectRatio="none" aria-hidden="true"><path d="M50 8H450M150 4V12M250 4V12M350 4V12" fill="none" stroke="currentColor" opacity=".53" vector-effect="non-scaling-stroke"/></svg>'+
  '<div class="flow-chain">'+flowStages.slice(2,7).map(make).join('')+'</div></div></div><div class="flow-observation" data-flow-detail aria-live="polite" aria-atomic="true">'+
  '<small>Pakai terverifikasi</small><strong>'+esc(format(cards.used_g))+'</strong><span class="flow-basis">'+esc(flowStages[6][2])+
  '</span><small>Setiap tahap memakai basis sendiri. Diagram menunjukkan urutan, tanpa menyetarakan kohor.</small>'+
  make(flowStages[7])+'</div></section>';
}

export function balanceGraphic(values){
 if(values.gap_g==null)return '';
 const inputs=[
  ['Alokasi',Number(values.input_g)-Number(values.additive_g),'var(--green-600)'],
  ['Tambahan',values.additive_g,'var(--sage-200)'],
 ];
 const outputs=[
  ['Kompos ayakan',values.compost_g,'var(--forest-900)'],
  ['Residu',values.residue_g,'var(--jt-ember)'],
  ['Lainnya',values.other_output_g,'var(--navy-900)'],
  ['Kehilangan terukur',values.measured_loss_g,'var(--control)'],
 ];
 const totals=rows=>rows.reduce((sum,[,value])=>sum+Number(value),0);
 const max=Math.max(totals(inputs),totals(outputs),1);
 const row=(title,parts)=>'<div><h3>'+title+'</h3><div class="mass-scale" aria-hidden="true">'+parts.map(([,v,color])=>
  '<span style="width:'+Math.max(0,Number(v)/max*100)+'%;background:'+color+'"></span>').join('')+
  '</div><div class="mass-key">'+parts.map(([label,value,c])=>'<span><i aria-hidden="true" style="--segment:'+c+'"></i>'+
  esc(label)+' '+esc(mass(value))+'</span>').join('')+'</div></div>';
 return '<section class="mass-chart" aria-label="Perbandingan massa satu lot">'+row('Input terukur',inputs)+
  row('Hasil dan kehilangan',outputs)+'</section>';
}

const groups=[
 ['Bahan dan proses',['material','process']],
 ['Mutu, rilis dan keselamatan',['quality','release','safety']],
 ['Distribusi',['distribution']],
 ['Pemakaian dan koreksi',['utilization','correction']],
];
export function traceGraph(events, formatDate){
 const mapped=groups.map(([,stages])=>events.filter(row=>stages.includes(row.stage)));
 return '<div class="stage-graph">'+mapped.map((rows,index)=>'<section class="stage-lane"><h3>'+groups[index][0]+'</h3>'+
  (rows.length?rows.map(row=>{
   const items=[[row.role||'Peran tidak tercatat',row.code||''],['Kejadian',formatDate(row.event_at)],['Posting',formatDate(row.posted_at)]];
   if(row.mass_g!=null)items.push(['Massa',mass(row.mass_g)]);
   return '<button class="btn small" type="button" data-inspect="'+esc(JSON.stringify({title:row.label,items}))+'">'+esc(row.label)+'</button>';
  }).join(''):'<p class="hint">Belum ada catatan yang tersedia.</p>')+'</section>').join('')+'</div>';
}

const traceStages = [
 ['material','Material','Material terposting dan fraksi yang dialokasikan.'],
 ['process','Proses','Awal proses, rekonsiliasi dan keluaran final.'],
 ['quality','Mutu','Pengajuan dan keputusan mutu historis.'],
 ['release','Rilis','Permohonan dan putusan pelepasan.'],
 ['distribution','Distribusi','Pengiriman dan penerimaan tercatat.'],
 ['utilization','Pemakaian','Pengajuan dan verifikasi pemakaian.'],
];

export function lotTraceFlow(lot, events) {
 const entries = traceStages.map(([key,name,basis]) => {
  const rows = events.filter(row => row.stage === key);
  return [key,name,rows.length ? rows.length+' kejadian' : 'Belum tercatat',basis,rows.at(-1)?.label];
 });
 const [,,initialValue,initialBasis,latest] = entries[0];
 const links=entries.slice(1).map((entry,index)=>{
  if(!entry[4]||!entries[index][4])return '';
  const from=50+100*index, to=from+100;
  const y=index%2?8:32, nextY=index%2?32:8;
  return '<path d="M'+from+' '+y+'h28l44 '+(nextY-y)+'h28"/><circle cx="'+from+'" cy="'+y+
   '" r="3"/><circle cx="'+to+'" cy="'+nextY+'" r="3"/>';
 }).join('');
 const wires=links?'<svg viewBox="0 0 600 40" preserveAspectRatio="none" aria-hidden="true">'+links+'</svg>':'';
 return '<section class="a-main trace-flow" data-flow-board aria-label="Jejak lot '+esc(lot.code)+'">'+
  '<header><h2>Jejak lot</h2></header><div class="a-stages">'+wires+
  entries.map(([key,name,value,basis,last],i)=>'<button type="button" data-flow-stage data-stage-id="'+key+
   '" data-name="'+name+'" data-value="'+value+'" data-basis="'+esc(basis+(last?' Terakhir · '+last:''))+
   '" aria-pressed="'+String(i===0)+'"><span>'+name+'</span><b>'+value+'</b></button>').join('')+
  '</div><div class="a-observe" data-flow-detail aria-live="polite"><small>Material</small><strong>'+initialValue+
  '</strong><p class="flow-basis">'+esc(initialBasis+(latest?' Terakhir · '+latest:''))+'</p></div></section>';
}
