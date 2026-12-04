"""Build an offline redesign demo from the preserved Phase 03 single-file demo."""
import argparse
import json
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
ASSETS = ROOT / "static" / "trace"


def replace_once(page, old, new):
    if page.count(old) != 1:
        raise ValueError(f"Unexpected demo layout near {old[:70]!r}")
    return page.replace(old, new, 1)


def replace_section(page, start, end, text):
    first = page.index(start)
    last = page.index(end, first + len(start))
    return page[:first] + text + page[last:]


def bundle_module(filename):
    code = (ASSETS / filename).read_text()
    code = re.sub(r"^import .*?;\n", "", code, flags=re.MULTILINE)
    return re.sub(r"^export ", "", code, flags=re.MULTILINE)


def build(page):
    for name in ("identity", "entrance", "operations", "motion"):
        page = replace_once(page, "</head>", "<style>\n" + (ASSETS / (name + ".css")).read_text() + "\n</style>\n</head>")
    page = replace_once(page, '<dialog id="modal"', '<dialog id="context-drawer" class="context-drawer" aria-labelledby="context-title">'
                        '<div class="stack" id="context-content"></div></dialog><dialog id="modal"')
    diagram = json.dumps((ROOT / "templates" / "trace_mark.html").read_text().strip())
    page = replace_section(page, "function login(){", "function shell(", """function login(){
 return '<main class="entrance" id="main"><header class="entrance-top">'+brand()+'<span class="tag">SIMULASI · DATA SINTETIS</span></header>'+
 '<div class="entrance-grid"><section class="access-card stack"><div><h2>Buka demo</h2><p class="login-instruction">Pilih peran untuk mencoba ruang kerja. Perubahan hanya berlaku dalam sesi browser.</p></div>'+
 (issue?alert(esc(issue),'warn'):'')+'<div class="stack">'+field('demo-role','Peran','select','ADM',{values:Object.entries(JT.roles).map(([k,v])=>[k,v])})+btn('choose-role','Buka ruang kerja','primary')+
 '</div><details class="sim"><summary>Uji formulir masuk</summary><form id="login-form" class="stack">'+
 field('alias','Alias demo','text','',{autocomplete:'username',hint:'ADM, TER, OLH, MUT, LEP, DIS, VER A atau VER B.'})+
 field('password','Kata sandi latihan','password','',{autocomplete:'current-password',hint:'Gunakan demo untuk simulasi.'})+
 '<button class="btn primary" type="submit">Masuk</button></form></details></section>'+
 '<section class="entrance-copy"><div><h1>Satu lot. <span>Jejak lengkap.</span></h1><p>Telusuri bahan, dasar pelepasan kompos, dan pemakaian yang sudah diverifikasi.</p></div>'+TRACE_MARK+'</section></div>'+
 '<footer class="entrance-foot"><span>Prototipe desain offline</span><span>Material → Lot → Pemakaian</span></footer></main>';
}
""")
    page = replace_once(page, "M4 7h9l4 5-4 5H4m5-5h11M4 7v10", "M3 7h5l3 5h5l3-5h2M3 17h5l3-5m5 0 3 5h2")
    page = replace_section(page, " const incoming=basis?", " const rows=d.rows.map(", """ const asOf=filter.cut.replace('T',' ')+' WIB';
 const cards=Object.fromEntries(flowStages.map(([key],i)=>[key,
  !d.supported?null:i===0?(basis?sum(JT.materials.filter(m=>m[1]==='Eksternal'),m=>m[5]):0):
  i===1?(basis?sum(JT.materials.filter(m=>m[1]==='Fraksi'),m=>m[5]):0):d.totals[i-2]]));
 const hero=materialFlow(cards,asOf,kg);
 const metricCards=metricBoard(JT.metrics.map(([key,title,basis,formula],i)=>{
  const [n,b]=d.numbers[i], unit=i>=4?'kg':'lot';
  return {key,title,basis,formula,value:!d.supported?'Data tidak lengkap':i===7?'Data belum tersedia':pct(n,b),
   numerator:d.supported?n:null,denominator:d.supported?b:null,basis_unit:unit,unit:i===7?'Rp/kg':'%',
   coverage:d.supported?'Cakupan fixture untuk basis terpilih':'Cakupan belum tersedia'};
 }),asOf);
 const attention=d.rows.flatMap(l=>{
  const notes=[];
  if(l.phase==='Rekonsiliasi tertunda')notes.push('Selisih neraca');
  if(l.quality==='Bukti tidak lengkap')notes.push('Bukti mutu belum lengkap');
  if(JT.shipments.some(s=>s.lot===l.id&&s.sent>sum(s.receipts,r=>receive(r,filter.cut))))notes.push('Sisa penerimaan terbuka');
  return notes.map(n=>'<article class="attention-item"><small>'+esc(n)+'</small><p>'+a('lot/'+l.id+'/riwayat',l.id)+'</p></article>');
 });
 const attentionPanel=attention.length?panel('Perlu perhatian','<div class="attention-list">'+attention.join('')+'</div>'):'';
""")
    page = replace_once(page, "+metricCards+main+", "+metricCards+attentionPanel+main+")
    page = replace_once(page, "body=panel('Rekonsiliasi massa',inout+delta+form);",
                        "body=panel('Rekonsiliasi massa',balanceGraphic({input_g:input*1000, additive_g:(l.add||0)*1000, "
                        "compost_g:l.comp*1000, residue_g:l.res*1000, other_output_g:(l.other||0)*1000, measured_loss_g:l.loss*1000, "
                        "gap_g:g*1000})+inout+delta+form);")
    page = replace_once(page, "berwenang.'))+steps(events)", "berwenang.'))+traceGraph(events.map(([time,label,detail])=>"
                        "({label,event_at:time,posted_at:time,code:detail})),time=>time)+'<details open><summary>Urutan kejadian</summary>'+steps(events)+'</details>'")
    page = replace_once(page, " const b=e.target.closest('[data-action]');", " if(handleInspection(e))return;\n const b=e.target.closest('[data-action]');")
    page = replace_once(page, " if(kind==='as'){", " if(kind==='choose-role'){authorizeSwitch(document.querySelector('[name=demo-role]').value);return}\n if(kind==='as'){")
    modules = "\n".join(bundle_module(name) for name in ("visuals.js", "dashboard.js", "interaction.js"))
    # Only dashboard-independent shared functions enter the offline build.
    modules = replace_section(modules, "async function dashboard(filters", "function inspect(", "")
    prelude = "\nconst TRACE_MARK="+diagram+";\nconst mass=g=>kg(g==null?null:g/1000);\n"+modules+"\n"
    # Insert declarations after the existing formatter, before the initial render.
    return replace_once(page, "function login(){", prelude + "function login(){")


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("baseline", type=Path)
    parser.add_argument("output", type=Path)
    args = parser.parse_args()
    with args.output.open("x") as stream:
        stream.write(build(args.baseline.read_text()))


if __name__ == "__main__":
    main()
