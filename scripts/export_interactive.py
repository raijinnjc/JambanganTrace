"""Build the full offline simulator from the reproducible approved dashboard."""
import argparse
from pathlib import Path

from export_demo import APPROVED, ROOT, build, replace_once, replace_section


def interactive():
    page = build(APPROVED.read_text())
    css = (ROOT / "demo" / "workspaces.css").read_text()
    js = (ROOT / "demo" / "workspaces.js").read_text()
    page = replace_once(page, "</style>", css + "\n</style>")
    page = replace_once(page, "const nav=[['report','Ringkasan'],['records','Rekam lot'],['indicators','Indikator']];",
                        "const nav=[['ringkasan','Ringkasan'],['material','Material'],['lot','Lot'],['distribusi','Distribusi dan Pemakaian']];")
    page = replace_once(page, ".join('')+'</nav></div></header>';", """.join('')+'</nav><div class="demo-account"><span>Simulasi offline</span>'+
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
    return page


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("output", type=Path)
    args = parser.parse_args()
    args.output.write_text(interactive())


if __name__ == "__main__":
    main()
