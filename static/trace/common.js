import {route} from './navigation.js';

export const $ = selector => document.querySelector(selector);
export const actor = JSON.parse($('#principal').textContent);
export const role = (...possible) => possible.includes(actor?.role);
export const labelQuality = 'SESUAI PROFIL DEMO — BUKAN SERTIFIKASI MUTU';
export const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const number = Intl.NumberFormat('id-ID',{maximumFractionDigits:3});
export const mass = value => value == null ? 'Data tidak lengkap' : number.format(Number(value)/1000)+' kg';
export const when = value => value ? Intl.DateTimeFormat('id-ID',{timeZone:'Asia/Jakarta',dateStyle:'medium',timeStyle:'short'}).format(new Date(value))+' WIB' : '—';
export function wibNow(){
 const parts=new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Jakarta',dateStyle:'short',timeStyle:'medium'}).format(new Date());
 return parts.replace(' ','T').slice(0,19);
}
export const link=(path,text)=>'<a href="'+esc(route(path))+'">'+esc(text)+'</a>';
export const alert=(text,tone='info')=>'<div class="alert '+tone+'">'+esc(text)+'</div>';
export const panel=(title,body)=>'<section class="panel stack"><h2>'+esc(title)+'</h2>'+body+'</section>';
export const heading=(title,desc='',action='')=>'<div class="head"><div><h1 id="page-title" tabindex="-1">'+esc(title)+'</h1><p class="sub">'+esc(desc)+'</p></div>'+action+'</div>';
export const stamp=s=>({
 DRAFT:'Draf',POSTED:'Terposting',RUNNING:'Berjalan',RECONCILIATION_PENDING:'Rekonsiliasi tertunda',FINISHED:'Selesai',CANCELLED:'Dibatalkan',
 APPROVE:'Disetujui',REJECT:'Ditolak',APPROVED:'Disetujui',REJECTED:'Ditolak',HOLD:'Tahan mutu',RECALL:'Potensi recall',LIFT_HOLD:'Tahan diangkat',REOPEN:'Dibuka ulang',
 PASS:labelQuality,FAIL:'Tidak sesuai profil demo',NOT_TESTED:'Belum diuji',EXPIRED:'Kedaluwarsa',REVOKED:'Bukti dicabut',IN_REVIEW:'Dalam tinjauan',
 INCOMPLETE:'Bukti tidak lengkap',SHIPPED:'Dikirim',FULL:'Penuh',PARTIAL:'Parsial',CLOSED:'Ditutup berselisih',
 VERIFY:'Terverifikasi',SUBMITTED:'Menunggu putusan',PENDING:'Menunggu putusan',OPEN:'Menunggu putusan',
 EXTERNAL:'Eksternal',INTERNAL:'Fraksi internal',MIXED:'Campuran',SORTED_FOOD:'Sisa makanan hasil sortir',SEGREGATED:'Terpilah',OTHER_ORGANIC:'Organik lain',
 COMPOST:'Kompos konvensional',NO_VISIBLE:'Tidak terlihat',INDICATION:'Indikasi kontaminasi',NOT_ASSESSED:'Belum dinilai',
 NO_RECEIPT:'Belum ada penerimaan',NO_USAGE_EVIDENCE:'Belum ada bukti pakai'
})[s]||s||'—';
export function badge(code) {
 const tone=['FAIL','REJECT','RECALL','REJECTED'].includes(code)?'bad':['HOLD','REVOKED','EXPIRED','INCOMPLETE','RECONCILIATION_PENDING','PENDING'].includes(code)?'warn':
  ['FINISHED','PASS',labelQuality,'APPROVE','VERIFY','POSTED'].includes(code)?'ok':'neutral';
 return '<span class="badge '+tone+'">'+esc(stamp(code))+'</span>';
}
export const stats=pairs=>'<div class="stats">'+pairs.map(([label,value])=>'<div class="stat"><span class="muted">'+esc(label)+'</span><strong>'+esc(value)+'</strong></div>').join('')+'</div>';
export const kv=pairs=>'<dl class="keys">'+pairs.map(([label,value])=>'<dt>'+esc(label)+'</dt><dd>'+esc(value)+'</dd>').join('')+'</dl>';
export function table(headers, rows, numeric=[]) {
 if(!rows.length)return alert('Tidak ada rekaman untuk pilihan ini.','neutral');
 return '<div class="table-wrap" tabindex="0" role="region" aria-label="Tabel, gulir bila diperlukan"><table><thead><tr>'+headers.map((h,i)=>'<th scope="col" class="'+(numeric.includes(i)?'num':'')+'">'+esc(h)+'</th>').join('')+'</tr></thead><tbody>'+
 rows.map(r=>'<tr>'+r.map((v,i)=>'<td class="'+(numeric.includes(i)?'num':'')+'">'+v+'</td>').join('')+'</tr>').join('')+'</tbody></table></div>';
}
export function input(name,label,value='',type='text',options={}){
 const safe = esc(name);
 const controls = {
  select:()=>'<select name="'+safe+'">'+options.choices.map(([key,caption])=>'<option value="'+esc(key)+'"'+(String(value??'')===String(key)?' selected':'')+'>'+esc(caption)+'</option>').join('')+'</select>',
  textarea:()=>'<textarea name="'+safe+'" rows="2">'+esc(value)+'</textarea>',
 };
 return '<label>'+esc(label)+(controls[type]?controls[type](): '<input name="'+safe+'" type="'+type+
  '" value="'+esc(value)+'"'+(options.decimal?' inputmode="decimal"':'')+((type==='datetime-local')?' step="1"':'')+(options.required?' required':'')+'>')+
  (options.hint?'<small class="hint">'+esc(options.hint)+'</small>':'')+'<small class="field-error" hidden></small></label>';
}
export const choose=(key,label,values,selected='')=>input(key,label,selected,'select',{choices:values});
export const amount=(key,label,grams=null)=>input(key,label,grams==null?'':String(Number(grams)/1000),'text',{decimal:true});
export const actionLink=(path,name)=>'<a class="btn primary" href="'+esc(route(path))+'">'+esc(name)+'</a>';
export const inspectButton=(title,items,label='Inspeksi')=>'<button class="details-button" type="button" data-inspect="'+
 esc(JSON.stringify({title,items}))+'">'+esc(label)+'</button>';
export const button=(text)=>'<button class="btn primary" type="submit">'+esc(text)+'</button>';
export function pages(data){return '<div class="table-foot"><button class="btn small" data-page="'+(data.page-1)+'" '+(data.page<=1?'disabled':'')+'>Sebelumnya</button>'+
 '<span>Halaman '+data.page+' · '+data.total+' rekaman</span><button class="btn small" data-page="'+(data.page+1)+'" '+(data.page*25>=data.total?'disabled':'')+'>Berikutnya</button></div>';}
export function toast(message){const target=$('#notice');target.textContent=message;clearTimeout(toast.timer);toast.timer=setTimeout(()=>target.textContent='',4200);}
export const cookieCsrf=()=>decodeURIComponent(document.cookie.split('; ').find(x=>x.startsWith('csrftoken='))?.slice(10)||'');
export async function api(url,opts={}){
 const method=opts.method||'GET';
 const headers={Accept:'application/json'};
 if(method!=='GET'){
  headers['Content-Type']='application/json';
  headers['X-CSRFToken']=cookieCsrf();
  headers['Idempotency-Key']=opts.key||crypto.randomUUID();
 }
 let response;
 try{response=await fetch('/api/v1/'+url,{method,headers,body:opts.data?JSON.stringify(opts.data):undefined,cache:'no-store',signal:opts.signal});}
 catch(error){if(error.name==='AbortError')throw error;throw {message:'Koneksi terputus. Periksa status sebelum mencoba dengan kunci yang sama.',status:0};}
 if(response.status===204)return null;
 let payload;
 try{payload=await response.json();}catch{throw {message:'Respons server tidak dapat dibaca.',status:response.status};}
 if(!response.ok)throw {...payload.error,status:response.status,data:payload.data};
 return payload.data;
}
export const query=params=>new URLSearchParams(params).toString();
export async function choicesFrom(path, params={}, {signal}={}) {
 const first=await api(path+'?'+query({...params,page:1}),{signal});
 const choices=[...first.items];
 for(let page=2;choices.length<first.total;page++){
  const next=await api(path+'?'+query({...params,page}),{signal});
  if(!next.items.length)break;
  choices.push(...next.items);
 }
 return choices;
}
export const proof=(eid,type,id,slot='main')=>eid?'<a href="/api/v1/evidence/'+esc(eid)+'/download?'+esc(query({
 context_type:type,context_id:id,slot
}))+'">Unduh bukti sintetis</a>':'';
export async function evidenceSelect(kind,action,contextType,contextId,key='evidence_id',selected=''){
 const params={kind,action};
 if(contextId)Object.assign(params,{context_type:contextType,context_id:contextId});
 const result=await choicesFrom('evidence/catalog',params);
 return choose(key,'Bukti '+kind.toLowerCase(),[['','Pilih bukti katalog'],...result.map(x=>[x.id,x.label_demo])],selected);
}
