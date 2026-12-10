import {actor,role,api,esc,alert,panel,heading,link,stats,kv,badge,table,pages,input,amount,choose,actionLink,
  stamp,proof,query,when,wibNow,mass,evidenceSelect,choicesFrom} from './common.js';
import {command,reason} from './forms.js';

export async function distribution(id,tab,ctx) {
 if(!role('DIS','LEP','VER'))return heading('Akses dibatasi');
 if(id==='baru')return dispatchForm(tab);
 if(!id){
  const result=await api('shipments?'+query({page:ctx.page}));
  return heading('Jejak pemanfaatan.','Kompos dihitung sebagai digunakan setelah bukti diperiksa oleh verifikator lain.',
    role('DIS')?actionLink('distribusi/baru','Catat pengiriman'):'')+panel('Pengiriman',table(
    ['Pengiriman','Lot','Penerima','Dikirim','Terima efektif','Pakai terverifikasi','Status'],
    result.items.map(x=>[link('distribusi/'+x.id,x.code),link('lot/'+x.lot_id+'/riwayat',x.lot),esc(x.recipient),
      mass(x.amount_g),mass(x.received_g),mass(x.verified_g),badge(x.status)]),[3,4,5])+pages(result));
 }
 const s=await api('shipments/'+id), l=await api('lots/'+s.lot_id);
 let receiptArea=stats([['Dikirim',mass(s.amount_g)],['Diterima efektif',mass(s.received_g)],['Transit terbuka',mass(s.transit_g)],
                       ['Pakai terverifikasi',mass(s.verified_g)]])+kv([['Tujuan',s.destination_code],['Waktu kirim',when(s.posted_at)],['Status pakai',stamp(s.usage_status)]])+proof(s.evidence_id,'SHIPMENT',s.id);
 if(s.closure)receiptArea+=alert('Selisih ditutup: '+mass(s.closure.amount_g)+'. Stok tidak berubah.','warn')+
  proof(s.closure.evidence_id,'CLOSURE',s.closure.id);
 if(role('DIS')&&!s.closure&&s.transit_g>0)receiptArea+=command('shipments/'+s.id+'/receipts','Posting penerimaan',
   '<div class="form-grid">'+input('received_at','Waktu terima · WIB',wibNow(),'datetime-local')+amount('amount_kg','Massa diterima (kg)')+
   await evidenceSelect('TERIMA','receipt','SHIPMENT',s.id)+'</div>',{expected_version:s.version},
   {message:'Penerimaan mengurangi transit tanpa menambah stok PDU.'});
 if(role('LEP')&&!s.closure&&s.transit_g>0)receiptArea+=command('shipments/'+s.id+'/close-discrepancy','Tutup selisih',reason()+
   await evidenceSelect('SELISIH','closure','SHIPMENT',s.id),{expected_version:s.version},
   {message:'Setelah selisih ditutup, penerimaan atau koreksi jumlah terima baru tidak dapat dicatat.'});

 const groups=[];
 for(const r of s.receipts){
  const claims=await choicesFrom('receipts/'+r.id+'/usage-claims');
  const block=stats([['Terima efektif',mass(r.effective_g)],['Diajukan · tereservasi',mass(r.reserved_g)],
                     ['Terverifikasi',mass(r.verified_g)],['Sisa aplikasi',mass(r.remaining_g)],['Tersedia untuk klaim baru',mass(r.remaining_g-r.reserved_g)]])+
   kv([['Terima asli',mass(r.amount_original_g)],['Waktu terima',when(r.received_at)]])+proof(r.evidence_id,'RECEIPT',r.id);
  let forms='';
  if(role('DIS')&&!s.closure)forms+='<details class="sim"><summary>Ajukan koreksi jumlah terima</summary>'+
   await correctionForm('REPLACE_RECEIPT',r,r.id,r.version)+'</details>';
  if(role('VER'))forms+='<details class="sim"><summary>Buat draf pemakaian</summary>'+
   command('receipts/'+r.id+'/usage-claims','Simpan draf klaim',await claimFields(r),{expected_version:r.version})+'</details>';
  for(const c of claims){
   let details=kv([['Pengusul',c.actor],['Massa',mass(c.proposed_g)],['Waktu aplikasi',when(c.applied_at)],['Lokasi',c.area_code||'—'],
    ['Peruntukan',c.use_note||'—'],['Status',c.decision?.cancelled?'Dibatalkan':stamp(c.decision?.decision||c.state)]])+proof(c.evidence_id,'CLAIM',c.id);
   if(role('VER')&&c.state==='DRAFT'&&c.actor===actor.alias)details+=
    command('usage-claims/'+c.id,'Ubah draf',await claimFields(r,c),{expected_version:c.version},{method:'PATCH'})+
    command('usage-claims/'+c.id+'/submit','Ajukan klaim', '',{expected_version:c.version,expected_receipt_version:r.version},
     {message:'Klaim lengkap mereservasi massa penerimaan hingga putusan akun VER yang berbeda.'});
   if(role('VER')&&c.state==='SUBMITTED'&&!c.decision){
    if(c.actor===actor.alias)details+=alert('Klaim perlu diperiksa oleh verifikator lain.','info');
    else details+=command('usage-claims/'+c.id+'/decision','Putus klaim',
     choose('decision','Putusan',l.safety?[['REJECT','Tolak']]:[['VERIFY','Verifikasi'],['REJECT','Tolak']])+reason('Alasan bila menolak'),
     {expected_version:c.version},{message:'Putusan dicatat permanen. Hanya verifikasi sah dihitung sebagai pakai.'});
   }
   if(role('VER')&&c.decision?.decision==='VERIFY'&&!c.decision.cancelled)details+='<details class="sim"><summary>Ajukan pembatalan pemakaian</summary>'+
    await correctionForm('CANCEL_USAGE',r,c.decision.id,1)+'</details>';
   forms+='<section class="dim stack"><h3>'+esc(c.code)+'</h3>'+details+'</section>';
  }
  groups.push('<div class="stack" id="terima-'+esc(r.id)+'">'+panel('Penerimaan · '+when(r.received_at),block+forms)+'</div>');
 }
 const corrections=await choicesFrom('corrections',{shipment:s.id});
 let correctionArea=table(['Jenis','Usulan','Awal','Usulan massa','Efektif','Putusan','Bukti'],corrections.map(c=>[
  esc(c.kind==='REPLACE_RECEIPT'?'Penggantian penerimaan':'Pembatalan pemakaian'),
  esc(c.proposal_reason)+'<br>'+esc(c.proposer)+' · '+esc(when(c.created_at)),mass(c.original_g),mass(c.revised_g),mass(c.effective_g),
  badge(c.state)+'<br>'+esc([c.decider,c.decision_reason,c.decided_at?when(c.decided_at):''].filter(Boolean).join(' · ')),
  proof(c.evidence_id,'CORRECTION',c.id)
 ]),[2,3,4]);
 if(role('LEP'))for(const c of corrections.filter(c=>c.state==='PENDING'))correctionArea+=command(
  'corrections/'+c.id+'/decision','Putus koreksi · '+c.proposer,choose('decision','Keputusan',[['APPROVE','Setujui'],['REJECT','Tolak']])+reason(),
  {expected_version:c.version},{message:'Koreksi hanya efektif setelah putusan. Rekaman asli dipertahankan.'});
 return heading(s.code,s.recipient+' · '+s.lot,'<div class="actions">'+badge(s.status)+link('lot/'+s.lot_id+'/riwayat','Riwayat lot')+'</div>')+
  '<div class="stack">'+(l.safety?alert(stamp(l.safety)+' · Kirim dan verifikasi baru diblokir.','bad'):'')+
  '<div class="transaction-stages"><a href="#kirim">Dikirim</a><a href="#penerimaan">Diterima</a>'+
  '<a href="#penerimaan">Diajukan</a><a href="#penerimaan">Terverifikasi</a><a href="#koreksi">Koreksi</a></div>'+
  '<div id="kirim">'+panel('Rekonsiliasi pengiriman',receiptArea)+'</div><div class="stack" id="penerimaan">'+
  (groups.join('')||alert('Belum ada penerimaan.','neutral'))+'</div><div id="koreksi">'+panel('Koreksi',correctionArea)+'</div></div>';
}

async function claimFields(r,c={}) {
 return '<div class="form-grid">'+amount('amount_kg','Massa aplikasi (kg)',c.proposed_g)+
  input('applied_at','Waktu aplikasi · WIB',c.applied_at?localValue(c.applied_at):wibNow(),'datetime-local')+
  input('area_code','Kode lokasi fiktif',c.area_code)+input('use_note','Peruntukan aplikasi',c.use_note)+
  await evidenceSelect('APLIKASI','usage','RECEIPT',r.id,'evidence_id',c.evidence_id||'')+'</div>';
}

function localValue(instant){
 return Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Jakarta',dateStyle:'short',timeStyle:'medium'}).format(new Date(instant)).replace(' ','T');
}

async function correctionForm(kind,r,target,version){
 const fields=(kind==='REPLACE_RECEIPT'?amount('revised_kg','Massa pengganti (kg)',r.effective_g):'')+reason('Alasan koreksi')+
  await evidenceSelect('KOREKSI','correction','RECEIPT',r.id);
 return command('corrections','Ajukan koreksi',fields,{kind,target_id:target,target_version:version},
  {message:'LEP akan memutus usulan. Kuantitas lama tetap tercatat.'});
}

async function dispatchForm(selected) {
 if(!role('DIS'))return heading('Akses dibatasi');
 const head=heading('Catat pengiriman','Pengiriman mengurangi stok layak dan mengikuti dasar rilis yang efektif.');
 if(!selected){
  const candidates=await choicesFrom('lots');
  const rows=candidates.filter(l=>l.eligible_g>0);
  return head+panel('Pilih lot layak kirim',table(['Lot','Stok tercatat','Stok layak kirim'],rows.map(l=>[
   link('distribusi/baru/'+l.id,l.code),mass(l.stock_g),mass(l.eligible_g)
  ]),[1,2]));
 }
 const [lot,recipients]=await Promise.all([api('lots/'+selected),choicesFrom('recipients')]);
 if(lot.eligible_g<=0)return head+alert('Lot belum memenuhi syarat kirim. Kembali dan pilih lot dengan stok layak.','warn');
 const fields=stats([['Stok tercatat',mass(lot.stock_g)],['Stok layak kirim',mass(lot.eligible_g)]])+
  '<div class="form-grid">'+choose('recipient_id','Penerima fiktif',recipients.map(x=>[x.id,x.synthetic_name]))+
  input('destination_code','Kode tujuan fiktif')+amount('amount_kg','Massa kirim (kg)')+
  await evidenceSelect('KIRIM','dispatch','LOT',lot.id)+'</div>';
 return head+panel('Pengiriman · '+lot.code,command('shipments','Posting pengiriman',fields,
  {lot_id:lot.id,expected_version:lot.version},{message:'Pengiriman disimpan dengan putusan rilis yang sah dan mengurangi stok.',next:'distribusi/{id}'}));
}
