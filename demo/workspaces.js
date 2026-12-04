// The offline walkthrough uses a single in-memory practice scenario.
const demoDisclaimer = 'SESUAI PROFIL DEMO — BUKAN SERTIFIKASI MUTU';
let demoAlias = '';
let practice = newPractice();

function newPractice() {
 return {materials:[],events:[],stage:'Draf',lots:[],sent:0,receipts:[],claims:[],corrections:[]};
}

const demoRoles = ['TER','OLH','MUT','LEP','DIS','VER A','VER B'];
const action = (href,label) => '<a class="details-button demo-tab" href="#'+esc(href)+'">'+esc(label)+'</a>';
const demoPanel = (title,body) => '<section class="demo-panel"><h2>'+esc(title)+'</h2>'+body+'</section>';
const demoTable = (headers,rows) => '<div class="record-scroll" tabindex="0" role="region" aria-label="'+esc(headers[0])+
 '"><table><thead><tr>'+headers.map(h=>'<th scope="col">'+esc(h)+'</th>').join('')+'</tr></thead><tbody>'+
 (rows.length?rows.map(row=>'<tr>'+row.map(cell=>'<td>'+cell+'</td>').join('')+'</tr>').join(''):
 '<tr><td colspan="'+headers.length+'">Belum ada rekaman.</td></tr>')+'</tbody></table></div>';
const field = (name,label,config='required') => '<label>'+esc(label)+'<input name="'+esc(name)+'" '+config+'></label>';
const selection = (name,label,choices) => '<label>'+esc(label)+'<select name="'+esc(name)+'">'+choices.map(([value,text])=>
 '<option value="'+esc(value)+'">'+esc(text)+'</option>').join('')+'</select></label>';
const demoForm = (key,body,label) => '<form class="demo-form" data-demo-command="'+key+'">'+body+
 '<button class="details-button" type="submit">'+esc(label)+'</button><p class="demo-error" role="alert"></p></form>';
const demoPage = (title,body) => '<article class="demo-page"><header><h1>'+esc(title)+'</h1></header>'+body+'</article>';
const words = text => '<p class="demo-note">'+esc(text)+'</p>';
const grams = (name,label) => field(name,label,'type="number" min="0" step=".001" required');
const evidence = () => selection('evidence','Bukti sintetis',[['','Pilih bukti'],['demo','Catatan latihan']]);
const eventRecord = label => practice.events.push([demoAlias,label]);

function demoLocation() {
 return (location.hash.slice(1)||'ringkasan').split('/');
}

function demoLogin() {
 return '<article class="demo-login">'+demoPanel('Simulasi ruang kerja',
   '<h1>Masuk ke ruang kerja.</h1>'+words('Pratinjau offline. Pilih peran latihan. Perubahan demo berada di sesi halaman ini.')+
   demoForm('login',selection('alias','Alias latihan',demoRoles.map(role=>[role,role])),'Mulai simulasi'))+'</article>';
}

function materialPage(id) {
 if (id) {
  const fixed = getMat(id), m = practice.materials.find(row=>row.id===id);
  if (fixed) return demoPage(id,demoPanel('Inspeksi material',factList([
   ['Jenis',fixed[1]],['Asal atau induk',fixed[3]||'Asal belum diketahui'],['Neto',kg(fixed[5])]
  ]))+action('material','Daftar material'));
  if (!m) return demoPage('Material',words('Catatan belum tersedia.'));
  const source=m.group==='Eksternal'?m.source:m.parent||m.reason;
  const actions=m.posted?'':demoForm('material-save',materialFields(m),'Simpan draf')+demoForm('material-post','','Posting material');
  return demoPage(m.id,demoPanel('Timbang dan penerimaan',factList([
   ['Jenis',m.group],['Asal atau induk',source],['Bruto',kg(m.gross)],['Tara',kg(m.tare)],['Neto',kg(m.net)],
   ['Diterima',kg(m.accepted)],['Ditolak',kg(m.rejected)],['Ditahan',kg(m.net-m.accepted-m.rejected)],
   ['Dialokasikan',kg(m.allocated)],['Saldo',kg(m.group==='Fraksi'?m.accepted-m.allocated:0)],['Keadaan',m.posted?'Terposting':'Draf']
  ])+actions)+action('material','Daftar material'));
 }
 const rows=JT.materials.map(row=>[action('material/'+row[0],row[0]),esc(row[1]),esc(row[3]||'Asal belum diketahui'),kg(row[5]),'Historis']);
 rows.push(...practice.materials.map(m=>[action('material/'+m.id,m.id),esc(m.group),esc(m.parent||m.source||m.reason),kg(m.net),m.posted?'Terposting':'Draf']));
 return demoPage('Jejak material.',demoPanel('Catatan material',demoTable(['Material','Jenis','Asal atau induk','Neto','Keadaan'],rows))+
  demoPanel('Tambah material latihan',demoForm('material-save',materialFields(),'Simpan draf')));
}

function materialFields(m={}) {
 const option=(value,label)=>[value,label];
 const parents=practice.materials.filter(p=>p.posted&&p.group==='Eksternal');
 return selection('group','Jenis',[option(m.group||'Eksternal',m.group||'Eksternal'),option(m.group==='Fraksi'?'Eksternal':'Fraksi',m.group==='Fraksi'?'Eksternal':'Fraksi')])+
  selection('parent','Induk eksternal',[option(m.parent||'',m.parent||'Belum diketahui'),...parents.filter(p=>p.id!==m.parent).map(p=>option(p.id,p.id))])+
  field('source','Kode sumber','value="'+esc(m.source||'')+'"')+field('reason','Alasan asal belum diketahui','value="'+esc(m.reason||'')+'"')+
  [['gross','Bruto'],['tare','Tara'],['accepted','Diterima'],['rejected','Ditolak']].map(([key,label])=>field(key,label+' (kg)',
   'type="number" min="0" step=".001" required value="'+esc(m[key]??(key==='gross'?'':0))+'"')).join('');
}

const demoLotTabs = [['input','Input dan Alokasi'],['neraca','Proses dan Neraca'],['mutu','Mutu'],['rilis','Pelepasan'],['aman','Keselamatan'],['riwayat','Riwayat']];
function demoFlow(rows) {
 return '<section class="a-main" data-demo-flow><header><h2>Jejak lot</h2></header><div class="a-stages">'+rows.map((row,i)=>
 '<button type="button" data-demo-stage="'+i+'" aria-pressed="'+String(i===0)+'"><span>'+esc(row[1])+'</span><b>'+esc(row[2])+
 '</b></button>').join('')+'</div><div class="a-observe" aria-live="polite" data-demo-observe>'+demoObserve(rows[0])+'</div></section>';
}
function demoObserve(row) {
 return '<small>'+esc(row[1])+'</small><strong>'+esc(row[2])+'</strong>'+factList(row[3]);
}
function lotPage(id,tab='input') {
 if (!id) return demoPage('Jejak produksi.',demoPanel('Daftar lot',demoTable(['Lot','Proses','Mutu','Pelepasan'],
  [...JT.lots.map(l=>[action('lot/'+l.id,l.id),esc(l.phase),esc(l.quality==='Sesuai'?demoDisclaimer:l.quality),esc(l.release)]),
   ...practice.lots.map(code=>[action('lot/'+code,code),esc(practice.stage),esc(practice.quality||'Belum diuji'),esc(practice.released?'Disetujui':'—')])]))+
  (practice.lots.length?'':demoPanel('Lot latihan',demoForm('lot-create','','Buat draf lot'))));
 const fixed=JT.lots.find(l=>l.id===id);
 const rows=fixed?graphRecords(fixed):practiceStages();
 if(!fixed&&!practice.lots.includes(id))return demoPage('Lot',words('Lot belum tersedia.'));
 const tabs='<div class="demo-tabs" role="group" aria-label="Panel lot">'+demoLotTabs.map(([key,label])=>
  '<a class="details-button demo-tab" '+(key===tab?'aria-current="page" ':'')+'href="#lot/'+esc(id)+'/'+key+'">'+label+'</a>').join('')+'</div>';
 const content=fixed?demoPanel(demoLotTabs.find(([key])=>key===tab)?.[1]||'Ikhtisar',fixedLotPanel(tab,rows)):practiceLotPanel(tab);
 return demoPage(id,demoFlow(rows)+tabs+content);
}
function fixedLotPanel(tab,rows) {
 const i={input:0,neraca:1,mutu:2,rilis:3,aman:3}[tab];
 if (tab==='aman')return words('Buka lot latihan untuk mencoba tahan dan angkat tahan.');
 return i===undefined?demoTable(['Tahap','Rekaman'],rows.map(row=>[esc(row[1]),factList(row[3])])):factList(rows[i][3]);
}
function practiceStages() {
 return [
  ['input','Material',practice.input?kg(practice.input):'Belum dialokasikan',[['Alokasi',kg(practice.input)]]],
  ['process','Proses',practice.stage,[['Kompos',kg(practice.compost)],['Selisih',kg(practice.gap)]]],
  ['quality','Mutu',practice.quality?'Putusan tercatat':'Belum diuji',[['Putusan',practice.quality||'—']]],
  ['release','Rilis',practice.released?'Disetujui':'Belum dirilis',[['Stok tercatat',kg(stock())],['Layak kirim',kg(eligible())]]],
  ['dispatch','Distribusi',kg(practice.sent),[['Terima',kg(received())]]],
  ['usage','Pemakaian',kg(verified()),[['Terverifikasi',kg(verified())]]],
 ];
}
function practiceLotPanel(tab) {
 if(tab==='input'){
  const supply=practice.materials.filter(m=>m.posted&&m.group==='Fraksi'&&m.accepted>m.allocated);
  return demoPanel('Input dan Alokasi',practice.input?factList([['Fraksi',practice.inputMaterial],['Alokasi',kg(practice.input)]]):
   (supply.length?demoForm('lot-start',selection('material','Fraksi tersedia',supply.map(m=>[m.id,m.id+' · '+kg(m.accepted-m.allocated)]))+
     grams('amount','Alokasi (kg)'),'Mulai lot'):words('Posting fraksi yang diterima sebelum memulai lot.')));
 }
 if(tab==='neraca')return demoPanel('Proses dan Neraca',factList([
  ['Alokasi',kg(practice.input)],['Kompos ayakan',kg(practice.compost)],['Residu',kg(practice.residue)],['Selisih',kg(practice.gap)],['Status',practice.stage]
 ])+(practice.input&&practice.stage!=='Selesai'?demoForm('lot-close',grams('compost','Kompos (kg)')+
  grams('residue','Residu (kg)')+grams('loss','Kehilangan terukur (kg)'),'Evaluasi neraca'):''));
 if(tab==='mutu')return demoPanel('Mutu',words(demoDisclaimer)+factList([['Profil latihan','DEMO-P1'],['Putusan',practice.quality||'Belum dinilai']])+
  (practice.stage==='Selesai'&&!practice.quality?demoForm('quality',selection('result','Hasil simulasi',[['pass','Sesuai'],['fail','Tidak sesuai']])+evidence(),'Catat putusan MUT'):''));
 if(tab==='rilis')return demoPanel('Pelepasan',factList([['Mutu',practice.quality||'—'],['Stok tercatat',kg(stock())],['Layak kirim',kg(eligible())]])+
  (practice.quality===demoDisclaimer&&!practice.released?
   practice.requested?demoForm('approve-release',field('reason','Alasan persetujuan'),'Setujui sebagai LEP'):
   demoForm('request-release',field('reason','Alasan permohonan'),'Ajukan sebagai OLH'):''));
 if(tab==='aman')return demoPanel('Keselamatan',factList([['Kontrol',practice.safety||'Tidak ada'],['Layak kirim',kg(eligible())]])+
  (practice.safety==='Potensi recall'?'':demoForm('safety',selection('control','Kontrol',practice.safety?
   [['lift','Angkat tahan'],['recall','Potensi recall']]:[['hold','Tahan mutu'],['recall','Potensi recall']])+field('reason','Alasan')+evidence(),'Catat sebagai LEP')));
 return demoPanel('Riwayat ketertelusuran',demoTable(['Akun','Kejadian'],practice.events.map(row=>row.map(esc))));
}
const sumOf=(rows,key)=>sum(rows,r=>r[key]||0);
const received=()=>sumOf(practice.receipts,'effective');
const verified=()=>sumOf(practice.claims.filter(c=>c.status==='Terverifikasi'),'amount');
const reserved = receipt => sumOf(practice.claims.filter(c=>c.receipt===receipt&&['Diajukan','Terverifikasi'].includes(c.status)),'amount');
const stock = () => (practice.capacity||0)-practice.sent;
const eligible = () => practice.released&&!practice.safety?stock():0;
function distributionPage(id) {
 const fixed = JT.shipments.find(row=>row.id===id);
 if(fixed){
  const rows=fixed.receipts.flatMap(r=>r.claims.map(c=>[esc(r.id),esc(c.id),kg(c.mass),esc(c.status)]));
  return demoPage(fixed.id,demoPanel('Pengiriman dan Pemakaian',factList([['Lot',fixed.lot],['Penerima',fixed.recipient],['Dikirim',kg(fixed.sent)]])+
   demoTable(['Terima','Klaim','Massa','Status'],rows)));
 }
 const shipmentsTable=demoTable(['Pengiriman','Lot','Penerima','Dikirim'],JT.shipments.map(s=>[action('distribusi/'+s.id,s.id),esc(s.lot),esc(s.recipient),kg(s.sent)]));
 const summary=factList([['Dikirim',kg(practice.sent)],['Diterima',kg(received())],['Transit',kg(practice.sent-received())],
  ['Diajukan · tereservasi',kg(sumOf(practice.claims.filter(c=>c.status==='Diajukan'),'amount'))],['Terverifikasi',kg(verified())]]);
 const receiptChoices=practice.receipts.map((r,i)=>[i,r.id+' · '+kg(r.effective-reserved(i))+' tersedia']);
 const dispatch=eligible()?demoForm('dispatch',selection('recipient','Penerima',[['R-DEMO','Kebun latihan']])+grams('amount','Massa kirim (kg)')+evidence(),'Posting kirim'):'';
 const receive=practice.sent>received()?demoForm('receipt',grams('amount','Massa terima (kg)')+evidence(),'Posting terima'):'';
 const claim=receiptChoices.length?demoForm('claim',selection('receipt','Penerimaan',receiptChoices)+grams('amount','Massa aplikasi (kg)')+
   field('date','Tanggal aplikasi','type="date" required')+evidence(),'Simpan draf klaim'):'';
 const claims=demoTable(['Klaim','Pengusul','Massa','Status','Tindakan'],practice.claims.map((c,i)=>[
  esc(c.id),esc(c.alias),kg(c.amount),esc(c.status),c.status==='Draf'&&demoAlias===c.alias?
   demoForm('claim-submit',hidden('index',i),'Ajukan'):
   c.status==='Diajukan'&&demoAlias!==c.alias?
    demoForm('claim-decide',hidden('index',i)+selection('decision','Putusan',[['verify','Verifikasi'],['reject','Tolak']]),'Putus'):'' ]));
 const corrections=demoTable(['Jenis','Asli','Usulan','Putusan','Efektif'],practice.corrections.map((c,i)=>[
  esc(c.kind),kg(c.original),kg(c.revised),c.state==='Diajukan'?demoForm('correction-decide',hidden('index',i)+
   selection('decision','Putusan',[['approve','Setujui'],['reject','Tolak']]),'Putus'):esc(c.state),
  kg(c.kind==='Terima'?practice.receipts[c.index].effective:practice.claims[c.index].status==='Dibatalkan'?0:c.original)]));
 const verifiedChoices=practice.claims.map((c,i)=>[c,i]).filter(([c])=>c.status==='Terverifikasi').map(([c,i])=>[i,c.id+' · '+kg(c.amount)]);
 return demoPage('Jejak pemanfaatan.',demoPanel('Pengiriman historis',shipmentsTable)+demoPanel('Pengiriman dan penerimaan latihan',summary+dispatch+receive)+
  demoPanel('Klaim pemakaian',claims+claim)+demoPanel('Koreksi',corrections+
   (receiptChoices.length?demoForm('correct-receipt',selection('index','Penerimaan',receiptChoices)+grams('amount','Massa pengganti (kg)')+
    field('reason','Alasan')+evidence(),'Ajukan koreksi penerimaan'):'')+
   (verifiedChoices.length?demoForm('correct-claim',selection('index','Pemakaian terverifikasi',verifiedChoices)+
    field('reason','Alasan')+evidence(),'Ajukan pembatalan pemakaian'):'')));
}
function hidden(name,value) {
 return '<input type="hidden" name="'+name+'" value="'+value+'">';
}

function renderDemoPage() {
 const [area,id,tab]=demoLocation();
 const pages={material:()=>materialPage(id),lot:()=>lotPage(id,tab),distribusi:()=>distributionPage(id),masuk:demoLogin};
 app.querySelector('.demo-account span').textContent=demoAlias;
 const main=app.querySelector('main');
 main.innerHTML=pages[area]?pages[area]():experienceA(metrics());
 if(area!=='ringkasan')revealChange(main.firstElementChild);
 updateNav();
}

function demoRequire(condition,message) {
 if(!condition)throw new Error(message);
}
function asRole(...roles) {
 demoRequire(roles.includes(demoAlias),'Pilih alias latihan '+roles.join(' atau ')+' melalui Masuk simulasi.');
}
function readMass(raw) {
 const value=Number(raw);
 demoRequire(raw!==''&&Number.isFinite(value)&&value>=0&&Number.isSafeInteger(Math.round(value*1000)),'Masukkan massa kg yang sah.');
 return value;
}
function signedGap(total,...parts) {
 return (Math.round(total*1000)-sum(parts,x=>Math.round(x*1000)))/1000;
}
function requireEvidence(data) {
 demoRequire(data.evidence==='demo','Pilih bukti sintetis.');
}
function draftMaterial(d,id) {
 asRole('TER');
 const existing=practice.materials.find(m=>m.id===id);
 demoRequire(!existing?.posted,'Material terposting terkunci.');
 const [gross,tare,accepted,rejected]=[d.gross,d.tare,d.accepted,d.rejected].map(readMass);
 const net=signedGap(gross,tare);
 demoRequire(net>0&&signedGap(net,accepted,rejected)>=0,'Periksa bruto, tara, diterima, dan ditolak.');
 const m={id:existing?.id||'M-LAT-'+(practice.materials.length+1),group:d.group,source:d.source,parent:d.parent,
  reason:d.reason,gross,tare,accepted,rejected,net,allocated:0,posted:false};
 if(existing)Object.assign(existing,m);
 else practice.materials.push(m);
 return 'material/'+m.id;
}
function postMaterial(d,id) {
 asRole('TER');
 const m=practice.materials.find(row=>row.id===id);
 demoRequire(m&&!m.posted,'Pilih draf yang masih terbuka.');
 if(m.group==='Fraksi'&&m.parent){
  const parent=practice.materials.find(row=>row.id===m.parent&&row.posted&&row.group==='Eksternal');
  const linked=sum(practice.materials.filter(x=>x.posted&&x.parent===m.parent),x=>x.net);
  demoRequire(parent&&signedGap(parent.accepted,m.net,linked)>=0,'Neto fraksi melebihi massa diterima induk.');
 }
 if(m.group==='Fraksi'&&!m.parent)demoRequire(m.reason.trim(),'Catat alasan asal yang belum diketahui.');
 m.posted=true;
 eventRecord('Material '+m.id+' terposting');
}
function startPractice(d,id) {
 asRole('OLH');
 const m=practice.materials.find(row=>row.id===d.material);
 const amount=readMass(d.amount);
 demoRequire(practice.lots.includes(id)&&!practice.input&&m?.posted&&m.group==='Fraksi'&&amount>0&&
  signedGap(m.accepted,m.allocated,amount)>=0,'Pilih fraksi dengan saldo yang mencukupi.');
 m.allocated=signedGap(m.allocated,-amount);
 Object.assign(practice,{stage:'Berjalan',input:amount,inputMaterial:m.id});
 eventRecord('Alokasi '+m.id+' · proses dimulai');
 return 'lot/'+id+'/neraca';
}
function closePractice(d,id) {
 asRole('OLH');
 demoRequire(practice.input&&practice.stage!=='Selesai','Lot belum berjalan atau telah selesai.');
 const [compost,residue,loss]=[d.compost,d.residue,d.loss].map(readMass);
 const gap=signedGap(practice.input,compost,residue,loss);
 Object.assign(practice,{compost,residue,gap,stage:gap?'Rekonsiliasi tertunda':'Selesai'});
 eventRecord(gap?'Selisih neraca '+kg(gap):'Lot selesai');
 if(!gap)return 'lot/'+id+'/mutu';
}
function stageSafety(d) {
 asRole('LEP');
 requireEvidence(d);
 demoRequire(practice.safety!=='Potensi recall','Potensi recall tercatat sebagai kontrol terminal.');
 practice.safety={hold:'Tahan mutu',recall:'Potensi recall',lift:''}[d.control];
 if(d.control==='lift'){practice.released=false;practice.requested=false;}
 eventRecord(practice.safety||'Tahan diangkat');
}
function shipPractice(d) {
 asRole('DIS');
 requireEvidence(d);
 const amount=readMass(d.amount);
 demoRequire(amount>0&&signedGap(eligible(),amount)>=0,'Massa melampaui stok layak kirim.');
 practice.sent=signedGap(practice.sent,-amount);
 eventRecord('Kirim '+kg(amount));
}
function receivePractice(d) {
 asRole('DIS');
 requireEvidence(d);
 const amount=readMass(d.amount);
 demoRequire(amount>0&&signedGap(practice.sent,received(),amount)>=0,'Massa melampaui transit.');
 const id='T-LAT-'+(practice.receipts.length+1);
 practice.receipts.push({id,original:amount,effective:amount});
 eventRecord('Terima '+id+' · '+kg(amount));
}
function draftClaim(d) {
 asRole('VER A','VER B');
 const amount=readMass(d.amount);
 demoRequire(amount>0&&practice.receipts[d.receipt]&&d.date,'Catat penerimaan, tanggal, dan jumlah aplikasi.');
 const id='P-LAT-'+(practice.claims.length+1);
 practice.claims.push({id,receipt:Number(d.receipt),amount,alias:demoAlias,status:'Draf',evidence:d.evidence,date:d.date});
}
function submitClaim(d) {
 asRole('VER A','VER B');
 const c=practice.claims[d.index];
 demoRequire(c?.alias===demoAlias&&c.status==='Draf','Pilih draf milik alias latihan ini.');
 requireEvidence(c);
 demoRequire(signedGap(practice.receipts[c.receipt].effective,reserved(c.receipt),c.amount)>=0,'Saldo klaim tidak mencukupi.');
 c.status='Diajukan';
 eventRecord('Klaim '+c.id+' diajukan');
}
function decideClaim(d) {
 asRole('VER A','VER B');
 const c=practice.claims[d.index];
 demoRequire(c?.status==='Diajukan'&&c.alias!==demoAlias,'Klaim harus diputus oleh verifikator lain.');
 demoRequire(d.decision==='reject'||!practice.safety,'Kontrol keselamatan memblokir verifikasi.');
 c.status=d.decision==='verify'?'Terverifikasi':'Ditolak';
 eventRecord('Klaim '+c.id+' · '+c.status);
}
function proposeCorrection(d,kind) {
 if(kind==='Terima')asRole('DIS');else asRole('VER A','VER B');
 requireEvidence(d);
 const index=Number(d.index);
 const row=(kind==='Terima'?practice.receipts:practice.claims)[index];
 demoRequire(row&&!practice.corrections.some(c=>c.kind===kind&&c.index===index&&c.state==='Diajukan'),'Pilih rekaman tanpa koreksi terbuka.');
 const original=kind==='Terima'?row.effective:row.amount;
 const revised=kind==='Terima'?readMass(d.amount):0;
 practice.corrections.push({kind,index,original,revised,state:'Diajukan',reason:d.reason});
 eventRecord('Koreksi '+kind+' diajukan');
}
function decideCorrection(d) {
 asRole('LEP');
 const c=practice.corrections[d.index];
 demoRequire(c?.state==='Diajukan','Pilih koreksi yang masih terbuka.');
 if(d.decision==='approve'){
  if(c.kind==='Terima'){
   const r=practice.receipts[c.index];
   demoRequire(c.revised>0&&signedGap(c.revised,reserved(c.index))>=0&&signedGap(practice.sent,received(),c.revised,-r.effective)>=0,
    'Koreksi melampaui kirim atau lebih kecil dari pemakaian dan reservasi.');
   r.effective=c.revised;
  }else practice.claims[c.index].status='Dibatalkan';
 }
 c.state=d.decision==='approve'?'Disetujui':'Ditolak';
 eventRecord('Koreksi '+c.kind+' · '+c.state);
}
const demoCommands = {
 'login':d=>{demoAlias=d.alias;return 'ringkasan';},
 'material-save':draftMaterial,'material-post':postMaterial,
 'lot-create':()=>{asRole('OLH');practice.lots.push('L-LAT-01');return 'lot/L-LAT-01/input';},
 'lot-start':startPractice,'lot-close':closePractice,
 'quality':d=>{
  asRole('MUT');requireEvidence(d);
  demoRequire(practice.stage==='Selesai'&&!practice.quality,'Lot harus selesai dan belum memiliki putusan.');
  practice.quality=d.result==='pass'?demoDisclaimer:'Tidak sesuai profil demo';eventRecord(practice.quality);
 },
 'request-release':()=>{
  asRole('OLH');demoRequire(practice.quality===demoDisclaimer&&!practice.safety,'Rilis memerlukan mutu sesuai tanpa kontrol aktif.');
  practice.requested=true;eventRecord('Rilis diajukan');
 },
 'approve-release':()=>{
  asRole('LEP');demoRequire(practice.requested&&practice.quality===demoDisclaimer&&!practice.safety,'Rilis belum layak.');
  practice.released=true;practice.capacity??=practice.compost;eventRecord('Rilis disetujui');
 },
 'safety':stageSafety,'dispatch':shipPractice,'receipt':receivePractice,
 'claim':draftClaim,'claim-submit':submitClaim,'claim-decide':decideClaim,
 'correct-receipt':d=>proposeCorrection(d,'Terima'),'correct-claim':d=>proposeCorrection(d,'Pemakaian'),
 'correction-decide':decideCorrection,
};
app.addEventListener('submit',event=>{
 const form=event.target;
 const command=demoCommands[form.dataset.demoCommand];
 if(!command)return;
 event.preventDefault();
 try{
  const next=command(Object.fromEntries(new FormData(form)),demoLocation()[1]);
  if(next&&'#'+next!==location.hash)location.hash=next;
  else renderDemoPage();
 }catch(error){form.querySelector('.demo-error').textContent=error.message;}
});
app.addEventListener('click',event=>{
 const button=event.target.closest('[data-demo-stage]');
 if(!button)return;
 const board=button.closest('[data-demo-flow]');
 const id=demoLocation()[1], fixed=JT.lots.find(l=>l.id===id);
 const row=(fixed?graphRecords(fixed):practiceStages())[Number(button.dataset.demoStage)];
 for(const stage of board.querySelectorAll('[data-demo-stage]'))stage.setAttribute('aria-pressed',String(stage===button));
 const observation=board.querySelector('[data-demo-observe]');
 observation.innerHTML=demoObserve(row);
 revealChange(observation);
});

document.querySelector('.skip').addEventListener('click',event=>{
 event.preventDefault();
 app.querySelector('main').focus();
});
