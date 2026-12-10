import {balanceGraphic, traceGraph, lotTraceFlow} from './visuals.js';
import {actor, role, labelQuality, api, esc, alert, panel, heading, link, stats, kv, badge, table, pages,
 input, amount, choose, actionLink, inspectButton, choicesFrom, stamp, proof, query, when, wibNow, mass, evidenceSelect} from './common.js';
import {command, reason} from './forms.js';
import {route} from './navigation.js';

const opts=(...values)=>values.map(k=>[k,stamp(k)]);
const materialChoice=['EXTERNAL','INTERNAL'];
export async function materials(id, ctx) {
 if(!role('TER','OLH'))return heading('Akses dibatasi');
 if(id==='baru')return heading('Tambah material','Simpan identitas, timbang dan keputusan penerimaan.')+panel('Draf material',await materialForm());
 if(id){
  const m=await api('materials/'+id);
  const allocated=m.allocations.reduce((sum,row)=>sum+row.amount_g,0);
  const facts=[['Jenis',stamp(m.record_kind)],['Induk',m.parent_code||'—'],['Inspeksi',stamp(m.inspection)],
   ['Neto',mass(m.net_g)],['Diterima',mass(m.accepted_g)],['Dialokasikan',mass(allocated)],['Saldo',mass(m.available_g)]];
  const summary=stats([['Neto',mass(m.net_g)],['Diterima',mass(m.accepted_g)],['Ditolak',mass(m.rejected_g)],['Tertahan',mass(m.held_g)]])+
   kv([['Jenis',stamp(m.record_kind)],['Kategori',stamp(m.material_class)],['Jalur',stamp(m.path)],['Induk',m.parent_code||'—'],
       ['Sumber',m.source_code||'—'],['Asal belum diketahui',m.origin_unknown_reason||'—'],['Inspeksi',stamp(m.inspection)],
       ['Timbang',when(m.weighed_at)],['Bruto',mass(m.gross_g)],['Tara',mass(m.tare_g)],['Dialokasikan',mass(allocated)],['Saldo alokasi',mass(m.available_g)]]);
  const owns=role('TER')&&m.actor===actor.alias;
  const forms=m.state==='DRAFT'&&owns?panel('Ubah draf',await materialForm(m))+
   panel('Posting material',command('materials/'+id+'/post','Posting material','',{expected_version:m.version},
          {message:'Timbang, asal, dan keputusan massa akan dikunci.'})):'';
  return heading(m.code,'Catatan material','<div class="actions">'+badge(m.state)+inspectButton(m.code,facts)+'</div>')+'<div class="stack">'+panel('Asal, timbang dan keputusan',summary)+
   panel('Fraksi dan alokasi',table(['Lot','Massa'],m.allocations.map(x=>[link('lot/'+x.lot_id,x.lot__code),mass(x.amount_g)]),[1])+
         m.fractions.map(f=>link('material/'+f.id,f.code)).join(' · '))+forms+'</div>';
 }
 const data=await api('materials?'+query({page:ctx.page,q:ctx.search,type:ctx.kind}));
 const rows=data.items.map(x=>[link('material/'+x.id,x.code),esc(stamp(x.record_kind)),esc(stamp(x.material_class)),
  esc(x.parent_code||x.source_code||'Asal belum diketahui'),esc(stamp(x.path)),mass(x.net_g),mass(x.accepted_g),
  mass(x.rejected_g),mass(x.held_g),mass(x.available_g),badge(x.state)]);
 return heading('Jejak material.','Catat bahan yang akan diolah dan telusuri asalnya.',role('TER')?actionLink('material/baru','Tambah material'):'')+
  '<div class="stack">'+ctx.searchForm('Cari material',opts(...materialChoice))+'<div data-search-results>'+panel('Catatan material',table(
   ['Material','Jenis','Kategori','Asal atau induk','Jalur','Neto','Diterima','Ditolak','Tertahan','Saldo','Status'],rows,[5,6,7,8,9])+pages(data))+'</div></div>';
}

async function materialForm(m={}){
 if(!role('TER'))return alert('Pembuatan material memerlukan peran TER.','warn');
 const parents=await choicesFrom('materials',{type:'EXTERNAL'});
 const measured=(m.weighed_at?localValue(m.weighed_at):wibNow());
 let fields=choose('record_kind','Jenis catatan',opts(...materialChoice),m.record_kind||'INTERNAL')+
  choose('material_class','Kelas',opts('SORTED_FOOD','MIXED','SEGREGATED','OTHER_ORGANIC'),m.material_class||'SORTED_FOOD')+
  choose('path','Jalur',opts('COMPOST','BSFL','OTHER'),m.path||'COMPOST')+
  choose('parent_id','Induk eksternal',[['','Tidak ada atau belum diketahui'],...parents.filter(x=>x.state==='POSTED').map(x=>[x.id,x.code])],m.parent_id||'')+
  input('source_code','Kode sumber eksternal',m.source_code)+input('origin_unknown_reason','Alasan asal belum diketahui',m.origin_unknown_reason)+
  input('weighed_at','Waktu timbang · WIB',measured,'datetime-local')+
  choose('inspection','Inspeksi',opts('NO_VISIBLE','INDICATION','NOT_ASSESSED'),m.inspection||'NO_VISIBLE')+
  amount('gross_kg','Bruto (kg)',m.gross_g)+amount('tare_kg','Tara (kg)',m.tare_g??0)+
  amount('assessed_kg','Dinilai (kg)',m.assessed_g)+amount('accepted_kg','Diterima (kg)',m.accepted_g)+
  amount('rejected_kg','Ditolak (kg)',m.rejected_g??0)+input('hold_reason','Alasan massa tertahan',m.hold_reason)+input('inspection_note','Catatan inspeksi',m.inspection_note);
 fields='<div class="form-grid material-fields">'+fields+'</div><p class="hint">Perkiraan neto <output name="net-preview">—</output>. Bobot resmi dihitung saat draf disimpan.</p>';
 return command(m.id?'materials/'+m.id:'materials','Simpan draf',fields,m.id?{expected_version:m.version}:{},
                {method:m.id?'PATCH':'POST',next:'material/{id}'});
}
function localValue(instant){
 return Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Jakarta',dateStyle:'short',timeStyle:'medium'}).format(new Date(instant)).replace(' ','T');
}

export async function lots(id, tab, ctx){
 if(id==='baru'&&!role('OLH'))return heading('Akses dibatasi','Pembuatan lot memerlukan peran OLH.');
 if(id==='baru')return heading('Buat lot','Alokasi diposting bersamaan saat lot dimulai.')+panel('Identitas lot',
   command('lots','Simpan draf lot',input('method','Metode proses','Kompos konvensional'),{},{next:'lot/{id}/input'}));
 if(!id){
  const data=await api('lots?'+query({page:ctx.page,q:ctx.search}));
  return heading('Jejak produksi.','Satu lot merupakan kelompok bahan yang diproses bersama menjadi kompos.',role('OLH')?actionLink('lot/baru','Buat lot'):'')+
   '<div class="stack">'+ctx.searchForm('Cari lot')+'<div data-search-results>'+panel('Daftar lot',table(['Lot','Selesai','Proses','Mutu','Pelepasan','Keselamatan'],
   data.items.map(l=>[link('lot/'+l.id,l.code),esc(when(l.ended_at)),badge(l.status),badge(l.quality),badge(l.release),badge(l.safety)]))+pages(data))+'</div></div>';
 }
 const [l,events]=await Promise.all([api('lots/'+id),api('lots/'+id+'/timeline')]);
 const process=role('TER','OLH','MUT','LEP'), quality=role('MUT','LEP'), release=role('OLH','MUT','LEP');
 const tabs=[...(process?[['ikhtisar','Ikhtisar'],['input','Input dan Alokasi'],['neraca','Proses dan Neraca']]:[]),
              ...(quality?[['mutu','Mutu']]:[]),...(release?[['rilis','Pelepasan'],['aman','Keselamatan']]:[]),['peta','Peta ketertelusuran'],['riwayat','Riwayat']];
 tab=tab||tabs[0][0];
 if(!tabs.some(([t])=>t===tab))return heading('Akses dibatasi','Panel ini memerlukan izin sesuai peran.');
 const base='lot/'+id;
 const nav='<div class="tabs" role="group" aria-label="Panel lot">'+tabs.map(([t,n])=>'<a class="tab" href="'+route(base+'/'+t)+'"'+(t===tab?' aria-current="page"':'')+'>'+esc(n)+'</a>').join('')+'</div>';
 const sections={ikhtisar:overview,input:allocate,neraca:reconcile,mutu:qualityPanel,rilis:releasePanel,aman:safetyPanel,peta:()=>'<h2>Jejak spasial</h2><div data-workspace-map data-lot-id="'+esc(l.id)+'"></div>',riwayat:()=>timeline(events)};
 return '<article class="lot-workbench" data-lot="'+esc(l.id)+'"><div class="lot-identity">'+
  heading(l.code,'Lot kompos · data sintetis','<div class="actions">'+badge(l.status)+badge(l.quality)+badge(l.release)+badge(l.safety)+'</div>')+
  lotTraceFlow(l,events)+'</div>'+nav+'<div class="lot-section panel-swap">'+await sections[tab](l,ctx)+'</div></article>';
}

function overview(l) {
 return panel('Ringkasan lot',stats([['Input terukur',mass(l.input_g)],['Kompos ayakan',mass(l.compost_g)],['Residu',mass(l.residue_g)],
  ['Selisih neraca',mass(l.gap_g)]])+kv([['Proses',stamp(l.status)],['Metode',l.method||'—'],['Waktu mulai',when(l.started_at)],['Waktu selesai',when(l.ended_at)]]));
}
async function allocate(l) {
 const rows=await api('lots/'+l.id+'/allocations');
 const provenance=rows.map(r=>'<article class="attention-item"><small>'+esc(r.origin?'Induk '+r.origin:'Asal belum diketahui')+
  '</small><p><strong>'+esc(r.code)+'</strong> · '+esc(mass(r.amount_g))+'</p></article>').join('');
 if(l.status!=='DRAFT'||!role('OLH')||l.actor!==actor.alias)return panel('Input dan alokasi',(provenance?'<div class="attention-list">'+provenance+'</div>':'')+
  table(['Fraksi','Induk','Massa alokasi'],rows.map(r=>[role('TER','OLH')?link('material/'+r.material_id,r.code):esc(r.code),esc(r.origin||'Asal belum diketahui'),mass(r.amount_g)]),[2]));
 const optsResult=await choicesFrom('materials',{eligible:'1'});
 const options=[['','Pilih fraksi'],...optsResult.map(x=>[x.id,x.code+' · '+mass(x.available_g)+' tersedia · '+(x.parent_code||'asal belum diketahui')])];
 const row='<div class="allocation-row">'+choose('allocation-material','Fraksi tersedia',options)+
  amount('allocation-amount','Alokasi (kg)')+'<button class="btn allocation-remove" type="button">Hapus baris</button></div>';
 const fields='<div class="form-grid">'+input('method','Metode',l.method||'Kompos konvensional')+
  input('started_at','Awal proses · WIB',wibNow(),'datetime-local')+'</div><div class="stack allocation-list">'+row+
  '</div><template class="allocation-template">'+row+'</template><div class="actions"><button class="btn allocation-add" type="button">Tambah baris alokasi</button></div>';
 const noSupply=options.length===1?alert('Belum ada fraksi layak dengan saldo. Catat fraksi sebagai TER.','warn'):'';
 return panel('Input dan alokasi',noSupply+command('lots/'+l.id+'/start','Mulai lot',fields,{expected_version:l.version},
  {message:'Seluruh alokasi akan diposting dan terkunci bersamaan.'})+command('lots/'+l.id+'/cancel','Batalkan draf',reason(),{expected_version:l.version},
  {message:'Draf akan ditutup tanpa mengubah saldo material.'}));
}

async function reconcile(l) {
 const path='lots/'+l.id, x=await api(path+'/outputs');
 const text=x.gap_g==null?'Lengkapi hasil proses.':x.gap_g===0?'Neraca sesuai':x.gap_g>0?'Massa belum terjelaskan':'Keluaran melebihi input';
 let body=balanceGraphic(x)+'<div class="two"><div class="dim"><h3>Input terukur</h3>'+kv([['Input total',mass(x.input_g)],['Tambahan',mass(x.additive_g)]])+
  '</div><div class="dim"><h3>Hasil dan kehilangan</h3>'+kv([['Kompos ayakan',mass(x.compost_g)],['Residu',mass(x.residue_g)],
  ['Keluaran lain',mass(x.other_output_g)],['Kehilangan terukur',mass(x.measured_loss_g)]])+'</div></div>'+
  alert(text+(x.gap_g==null?'':' · '+(x.gap_g>0?'+':'')+mass(x.gap_g)),x.gap_g===0?'ok':'warn');
 if(role('OLH')&&l.actor===actor.alias&&['RUNNING','RECONCILIATION_PENDING'].includes(l.status)){
  let fields=amount('compost_kg','Kompos ayakan (kg)',x.compost_g)+amount('residue_kg','Residu (kg)',x.residue_g)+
   amount('additive_kg','Tambahan (kg)',x.additive_g??0)+input('additive_detail','Keterangan tambahan',x.additive_detail)+
   amount('other_output_kg','Keluaran lain (kg)',x.other_output_g??0)+input('other_output_detail','Keterangan keluaran lain',x.other_output_detail)+
   amount('measured_loss_kg','Kehilangan terukur (kg)',x.measured_loss_g??0)+input('measured_loss_detail','Metode kehilangan terukur',x.measured_loss_detail)+
   input('unmeasured_loss_note','Keterangan kehilangan tak terukur',x.unmeasured_loss_note)+
   await evidenceSelect('NERACA','outputs','LOT',l.id,'loss_evidence_id');
  if(l.status==='RECONCILIATION_PENDING')fields+=await evidenceSelect('NERACA','outputs','LOT',l.id,'revision_evidence_id');
  body+=command(path+'/outputs','Simpan hasil kerja','<div class="form-grid">'+fields+'</div>'+reason(),{expected_version:l.version},{method:'PUT'});
  if(x.gap_g!=null)body+=command(path+'/close','Tinjau penutupan',input('ended_at','Akhir proses · WIB',wibNow(),'datetime-local')+reason(),
   {expected_version:l.version},{message:x.gap_g===0?'Lot selesai akan mengunci hasil proses.':'Selisih akan dicatat sebagai rekonsiliasi tertunda.'});
 }
 return panel('Proses dan neraca',body);
}

async function qualityPanel(l) {
 const path='lots/'+l.id+'/assessments';
 const [result,profiles]=await Promise.all([api(path),api('quality/profiles')]);
 const records=result.items, active=records.find(r=>['DRAFT','IN_REVIEW'].includes(r.state));
 let body=alert(labelQuality,'neutral')+table(['Versi','Waktu uji','Kandidat','Penelaah','Putusan historis'],records.map(a=>[
  esc(a.version_no),esc(when(a.tested_at)),badge(a.current_state),esc(a.reviewer||'—'),badge(a.state)
 ]));
 for(const a of records){
  const p=profiles.items.find(x=>x.id===a.profile_id);
  if(!p)continue;
  let block=kv([['Profil fiktif',p.version_code],['Laboratorium',a.lab_code||'—'],['Sampel',when(a.sampled_at)],['Uji',when(a.tested_at)],
   ['Berlaku hingga',a.tested_at?when(new Date(Date.parse(a.tested_at)+p.validity_seconds*1000)):'—'],['Alasan',a.decision_reason||'—']])+
   table(['Parameter','Metode','Kriteria demo','Hasil'],[
    [esc(p.numeric_label),esc(p.numeric_method),esc(p.numeric_min+'–'+p.numeric_max+' '+p.numeric_unit),esc(a.numeric_value??'—')],
    [esc(p.category_label),esc(p.category_method),esc(p.category_pass),esc(a.category_value||'—')]
   ])+proof(a.evidence_id,'ASSESSMENT',a.id)+(a.label_demo?alert(a.label_demo,'ok'):'');
  if(role('MUT')&&a.state==='DRAFT'&&a.actor===actor.alias){
   const fields=input('lab_code','Alias laboratorium sintetis',a.lab_code||'LAB-DEMO')+
    input('sampled_at','Waktu sampel · WIB',a.sampled_at?localValue(a.sampled_at):wibNow(),'datetime-local')+
    input('tested_at','Waktu uji · WIB',a.tested_at?localValue(a.tested_at):wibNow(),'datetime-local')+
    input('numeric_value',p.numeric_label,a.numeric_value??'')+
    choose('category_value',p.category_label,[['','Pilih'],...p.category_allowed.map(x=>[x,x])],a.category_value||'')+
    await evidenceSelect('MUTU','assessment','LOT',l.id,'evidence_id',a.evidence_id||'');
   block+=command('assessments/'+a.id,'Simpan hasil draf','<div class="form-grid">'+fields+'</div>',
     {expected_version:a.version,numeric_method:p.numeric_method,numeric_unit:p.numeric_unit,category_method:p.category_method},{method:'PATCH'})+
    command('assessments/'+a.id+'/submit','Ajukan asesmen','',{expected_version:a.version},
     {message:'Versi terajukan menjadi kandidat terbaru. Kirim baru menunggu putusan dan rilis yang sesuai.'});
  }
  if(role('MUT')&&a.state==='IN_REVIEW')block+=command('assessments/'+a.id+'/decision','Catat putusan',
   choose('decision','Hasil',[['PASS','Sesuai profil demo'],['FAIL','Tidak sesuai profil demo']])+reason(),
   {expected_version:a.version},{message:'Putusan bersifat final. Hasil gagal pada lot pernah rilis memicu tahan.'});
  body+='<section class="dim stack"><h3>Versi '+esc(a.version_no)+'</h3>'+block+'</section>';
 }
 if(role('MUT')&&l.status==='FINISHED'&&!active)body+=command(path,'Buat draf asesmen',
  choose('profile_id','Profil demo',profiles.items.map(p=>[p.id,p.version_code])),{expected_version:l.version});
 return panel('Asesmen mutu',body);
}

async function releasePanel(l) {
 const path='lots/'+l.id, view=await api(path+'/release'), active=view.requests.find(r=>r.state==='OPEN');
 let body=stats([['Kapasitas rilis pertama',mass(view.capacity_g)],['Stok tercatat',mass(view.stock_g)],['Stok layak kirim',mass(view.eligible_g)],['Mutu efektif',stamp(view.quality)]])+
  table(['Putusan','Alasan','Waktu','Massa beku'],view.history.map(r=>[badge(r.decision),esc(r.reason),esc(when(r.posted_at)),mass(r.released_snapshot_g)]));
 if(view.eligible_g===0)body+=alert('Kirim baru memerlukan persetujuan efektif, mutu masih berlaku, stok positif, dan tanpa kontrol aktif.','warn');
 if(role('OLH')&&l.status==='FINISHED'&&Number(l.compost_g)>0&&!active)body+=command(path+'/release-requests','Ajukan pelepasan',reason('Alasan pengajuan'),
  {expected_version:l.version},{message:'Permohonan akan dicatat untuk keputusan LEP.'});
 if(role('LEP')&&active)body+=kv([['Permohonan terbuka',active.reason],['Diajukan',when(active.posted_at)]])+
  command('release-requests/'+active.id+'/decision','Putus permohonan',choose('decision','Keputusan',[['APPROVE','Setujui'],['REJECT','Tolak']])+reason(),
  {expected_version:active.version},{message:'Putusan dicatat permanen. Persetujuan ulang tidak menambah kapasitas tercatat.'});
 return panel('Pelepasan kompos',body);
}

async function safetyPanel(l) {
 const path='lots/'+l.id, view=await api(path+'/safety');
 let body=kv([['Mutu efektif',stamp(l.quality)],['Keputusan rilis',stamp(l.release)],['Kontrol aktif',stamp(view.safety)]])+
  (view.safety?alert('Kirim dan verifikasi baru diblokir. Terima atas kiriman sebelumnya masih dapat dicatat dengan penanda keselamatan.','bad'):'')+
  table(['Kontrol','Alasan','Waktu','Bukti'],view.history.map(r=>[badge(r.kind),esc(r.reason),esc(when(r.posted_at)),proof(r.evidence_id,'CONTROL',r.id)]));
 if(view.affected)body+=table(['Kirim terdampak','Penerima'],view.affected.map(x=>[esc(x.code),esc(x.recipient)]));
 if(role('LEP')&&view.safety!=='RECALL'){
  const choices=[...(view.safety==='HOLD'?[['LIFT_HOLD','Angkat tahan']]:[['HOLD','Tahan mutu']]),['RECALL','Potensi recall'],
                 ...(l.release==='REJECT'?[['REOPEN','Buka ulang pengajuan']]:[])];
  body+=command(path+'/safety-controls','Catat kontrol',choose('kind','Tindakan',choices)+reason()+
   await evidenceSelect('KONTROL','safety','LOT',l.id),{expected_version:l.version},
   {message:'Kontrol mengubah kelayakan prospektif. Potensi recall bersifat terminal dan transaksi lama dipertahankan.'});
 }
 return panel('Keselamatan lot',body);
}

function timeline(events) {
 return panel('Riwayat ketertelusuran',events.length?traceGraph(events,when)+'<details open><summary>Urutan kejadian</summary><ol class="events">'+events.map(row=>
  '<li><time>'+esc(when(row.event_at))+' · dicatat '+esc(when(row.posted_at))+'</time><strong>'+esc(row.label)+'</strong><p class="muted">'+
  esc([row.role,row.code,row.mass_g==null?null:mass(row.mass_g)].filter(Boolean).join(' · '))+'</p></li>').join('')+'</ol></details>':
  alert('Belum ada kejadian terposting.','neutral'));
}
