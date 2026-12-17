"""Build the full offline simulator from the reproducible approved dashboard."""
import argparse
import re
from pathlib import Path

from export_demo import APPROVED, ASSETS, ROOT, build, embedded, replace_once, replace_section


def interactive():
    page = build(APPROVED.read_text())
    css = (ROOT / "demo" / "workspaces.css").read_text()
    js = (ROOT / "demo" / "workspaces.js").read_text()
    page = replace_once(page, "</style>", css + "\n</style>")
    page = replace_once(page, "const nav=[['report','Ringkasan'],['records','Rekam lot'],['indicators','Indikator']];",
                        "const nav=[['ringkasan','Ringkasan'],['material','Material'],['lot','Lot'],['distribusi','Distribusi dan Pemakaian']];")
    page = replace_once(page, ".join('')+'</nav></div></header>';", """.join('')+'</nav><div class="demo-account"><span></span>'+
  '<a class="details-button" href="#masuk">Masuk simulasi</a></div></div></header>';""")
    page = replace_once(page, "const anchor=location.hash||'#report';",
                        "const anchor='#'+demoLocation()[0];")
    page = replace_once(page, "window.addEventListener('hashchange',updateNav);",
                        "window.addEventListener('hashchange',renderDemoPage);")
    page = replace_section(page, "  state.inspected=l.id;state.panel='lot';", "const computed=", """  location.hash='lot/'+l.id;
 }
});
""" + js + """
initialRender();
if(demoLocation()[0]!=='ringkasan')renderDemoPage();

""")
    page = replace_once(page, "if(!['lot','period'].includes(e.target.name))return;",
                        "if(demoLocation()[0]!=='ringkasan'||!['lot','period'].includes(e.target.name))return;")
    page = replace_once(page, '<title>Jambangan Trace · Konsep A</title>',
                        '<title>Jambangan Trace · Simulasi interaktif</title>')
    public = (ROOT / "templates" / "explore_content.html").read_text()
    entry = f"""<div class="experience" id="offline-experience">
    <header class="mast"><div class="wrap">
    <a href="#intro" aria-label="Jambangan Trace · Beranda"><picture class="brand">
    <source media="(max-width:660px)" srcset="{embedded('brandmark.svg')}">
    <img width="175" height="28" src="{embedded('logo-horizontal.svg')}" alt="Jambangan Trace"></picture></a>
    <nav class="nav" aria-label="Navigasi pengunjung"><a data-go="intro" href="#intro">Beranda</a>
    <a data-go="explore" href="#explore">Jelajahi demo</a><a data-go="map" href="#map">Jejak spasial</a></nav>
    <a href="#masuk" class="ex-login">Masuk simulasi</a></div></header>
    <main class="wrap" id="ex-main" tabindex="-1" data-experience="intro">{public}</main>
    <footer class="wrap ex-footer">Prototipe demonstrasi · Menggunakan data sintetis.</footer>
    <dialog id="ex-drawer" class="drawer" aria-labelledby="ex-drawer-title"><div data-ex-inspect></div></dialog>
    </div>"""
    page = replace_once(page, '<div id="app">', entry + '<div id="app" hidden>')
    page = replace_once(page, '<a class="details-button" href="#masuk">Masuk simulasi</a>',
                        '<a class="details-button" href="#intro">Beranda</a><a class="details-button" href="#masuk">Masuk simulasi</a>')
    page = replace_once(page, 'function renderDemoPage() {',
                        'function renderDemoPage() {\n if (["intro","explore","journey","map","how"].includes(location.hash.slice(1))) return;')
    source = "\n".join((ASSETS / name).read_text() for name in ("motion-controller.js", "geo/surabaya.js", "spatial.js", "explore.js"))
    source = re.sub(r"^(?:import .*;|export )", "", source, flags=re.M)
    source = source.replace("import.meta.url", "location.href")
    # There is already an operational drawer in the simulator; isolate visitor state.
    fixture = (ASSETS / "geo" / "explore-fixture.json").read_text().replace("<", "\\u003c")
    payload = '<script id="ex-fixture" type="application/json">' + fixture + '</script>'
    page = replace_once(page, '</body>', payload + '<script>(() => {\n' + source + '\n})();</script></body>')
    styles = (ASSETS / "explore.css").read_text()
    page = replace_once(page, '</style>', styles + '\n</style>')
    return page


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("output", type=Path)
    args = parser.parse_args()
    args.output.write_text(interactive())


if __name__ == "__main__":
    main()
