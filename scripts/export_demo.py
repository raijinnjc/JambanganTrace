"""Export the approved Concept A offline, with the shared assets embedded."""
import argparse
from base64 import b64encode
import json
from pathlib import Path
import re

ROOT = Path(__file__).resolve().parents[1]
ASSETS = ROOT / "static" / "trace"
APPROVED = ROOT / "demo" / "concept-a-approved.html"


def replace_once(page, old, new):
    if page.count(old) != 1:
        raise ValueError(f"Unexpected approved layout near {old[:90]!r}")
    return page.replace(old, new, 1)


def replace_section(page, start, end, text):
    first = page.index(start)
    return page[:first] + text + page[page.index(end, first + len(start)):]


def embedded(name):
    return "data:image/svg+xml;base64," + b64encode((ASSETS / "brand" / name).read_bytes()).decode("ascii")


def build(page):
    css = "\n".join((ASSETS / name).read_text() for name in ("concept-a.css", "motion-controller.css"))
    defined = set(re.findall(r"(--[\w-]+)\s*:", css))
    references = re.findall(r"var\(\s*(--[\w-]+)\s*([,)])", css)
    required = {name for name, suffix in references if suffix == ")"}
    missing = required - defined
    if missing:
        raise ValueError("Undefined CSS tokens: " + ", ".join(sorted(missing)))
    page = replace_section(page, "<style>", "</style>", "<style>\n" + css)
    page = replace_once(page, "</head>", f'<link rel="icon" type="image/svg+xml" href="{embedded("favicon.svg")}"></head>')
    logo = ('<picture class="brand"><source media="(max-width:660px)" srcset="' + embedded("brandmark.svg") +
            '"><img width="175" height="28" src="' + embedded("logo-horizontal.svg") + '" alt="Jambangan Trace"></picture>')
    page = replace_section(page, "function brand(){", "function filters(){", """function mast(){
 const nav=[['report','Ringkasan'],['records','Rekam lot'],['indicators','Indikator']];
 return '<header class="mast" data-enter style="--order:0"><div class="wrap">'+BRAND+
  '<nav class="nav" aria-label="Navigasi dashboard">'+nav.map(([anchor,text])=>'<a href="#'+anchor+'">'+text+'</a>').join('')+'</nav></div></header>';
}
""".replace("BRAND", json.dumps(logo)))
    page = replace_section(page, "function experienceB(", "function factList(", "")
    page = replace_section(page, "function wired(", "function render(){", "")
    page = replace_section(page, "function render(){", "app.addEventListener('change'", """function initialRender(){
 app.innerHTML=mast()+'<main id="main" tabindex="-1" class="wrap">'+experienceA(metrics())+
  '<footer class="foot">Prototipe demonstrasi · Menggunakan data sintetis.</footer></main>';
 for(const [index,selector] of ['.a-intro>div','.filters','.a-main','#records','#indicators'].entries()){
  const node=app.querySelector(selector);
  node.dataset.enter='';node.style.setProperty('--order',index+1);
 }
 updateNav();
}
function updateNav(){
 const anchor=location.hash||'#report';
 for(const link of app.querySelectorAll('.mast nav a')){
  if(link.getAttribute('href')===anchor)link.setAttribute('aria-current','location');
  else link.removeAttribute('aria-current');
 }
}
window.addEventListener('hashchange',updateNav);
const dialog=document.querySelector('#drawer'),content=document.querySelector('#drawer-content');
const show=drawerController(dialog);
function openDrawer(trigger,title,caption,rows){
 content.innerHTML='<header><h2 id="drawer-title">'+esc(title)+'</h2><form method="dialog">'+
  '<button type="submit" class="details-button" autofocus>Tutup</button></form></header><p class="hint">'+esc(caption)+'</p>'+factList(rows);
 show(trigger);
}
function updateStage(m){
 const region=app.querySelector('[data-observe]');
 for(const node of app.querySelectorAll('[data-stage]'))node.setAttribute('aria-pressed',String(Number(node.dataset.stage)===state.stage));
 region.innerHTML=observeMarkup(m);
 revealChange(region);
}
function updateReport(){
 const m=metrics(),flow=app.querySelector('.a-main');
 flow.querySelector('header .cutoff').textContent='Cutoff '+m.cut+' · Menggunakan data sintetis';
 for(const node of flow.querySelectorAll('[data-stage]'))node.querySelector('b').textContent=kg(m.cards[Number(node.dataset.stage)]);
 updateStage(m);
 const template=document.createElement('template');
 template.innerHTML=records(m)+indicatorList(m);
 const recap=template.content.querySelector('#records'),ledger=template.content.querySelector('.ledger');
 app.querySelector('#records').replaceWith(recap);
 app.querySelector('#indicators .ledger').replaceWith(ledger);
 revealChange(recap);
 revealChange(ledger);
}
""")
    page = replace_once(page, "state.panel='lot';state.record='';render();", "state.panel='lot';state.record='';updateReport();")
    page = page.replace("const mode=document.body.dataset.concept;", "const mode='a';")
    page = page.replace("openDrawer(key+' · '+title", "openDrawer(b,key+' · '+title")
    page = replace_section(page, "  if(mode==='c'){", "const computed=", """  openDrawer(b,'Lot '+l.id,l.phase,graphRecords(l).flatMap(([,name,value,items])=>[[name,value],...items]));
 }
});
initialRender();

""")
    page = page.replace("esc(m.cut)+'</p>'", "esc(m.cut)+' · Menggunakan data sintetis</p>'")
    page = re.sub(r"const unresolvedTokens=\[[^\n]*?\]\.filter", "const unresolvedTokens="+json.dumps(sorted(required))+".filter", page)
    motion = re.sub(r"^export ", "", (ASSETS / "motion-controller.js").read_text(), flags=re.M)
    return replace_once(page, "const app=document.querySelector", motion + "\nconst app=document.querySelector")


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("output", type=Path)
    args = parser.parse_args()
    demo = build(APPROVED.read_text())
    with args.output.open("x") as stream:
        stream.write(demo)


if __name__ == "__main__":
    main()
