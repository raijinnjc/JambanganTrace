const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

const html = fs.readFileSync(process.argv[2], 'utf8');
assert.ok(!/<script[^>]+src=|rel="stylesheet"/i.test(html), 'Demo includes external assets');
const app = {innerHTML: ''};
const dialogs = {
    '[name=demo-role]': {value: 'ADM'},
    '#context-drawer': {open: false, showModal() { this.open = true; }},
    '#context-content': {innerHTML: ''},
};
const listeners = {};
const sandbox = vm.createContext({
    document: {
        querySelector: selector => selector === '#app' ? app : (dialogs[selector] || null),
        addEventListener(type, listener) { listeners[type] = listener; },
    },
    location: {search: '', hash: ''},
    window: {addEventListener() {}},
    URLSearchParams, Intl,
});
const run = js => vm.runInContext(js, sandbox);
function visit(role, hash) {
    run('role=' + JSON.stringify(role) + ';location.hash=' + JSON.stringify('#' + hash) + ';render()');
    return app.innerHTML;
}
for (const [, code] of html.matchAll(/<script>([\s\S]*?)<\/script>/g)) run(code);

assert.match(app.innerHTML, /SIMULASI · DATA SINTETIS/);
assert.match(app.innerHTML, /Jejak lengkap/);
listeners.click({target: {closest: selector => selector === '[data-action]' ? {dataset: {action: 'choose-role'}} : null}});
assert.equal(run('role'),'ADM');
const dash = visit('ADM', 'ringkasan');
assert.equal([...dash.matchAll(/data-flow-stage/g)].length, 8);
for (const number of ['415 kg', '380 kg', '75,00%', '25,00%', '66,67%', '88,89%', '78,95%', '13,21%', 'Data belum tersedia']) {
    assert.ok(dash.includes(number), number);
}
assert.equal([...dash.matchAll(/data-inspect=/g)].length, 8, 'All KPI basis drawers are reachable');
assert.match(dash, /Sisa penerimaan terbuka/);
assert.match(visit('OLH', 'lot/L04/neraca'), /Perbandingan massa satu lot/);
assert.match(app.innerHTML, /Massa belum terjelaskan/);
assert.match(visit('ADM', 'lot/L05/riwayat'), /stage-graph/);
assert.match(app.innerHTML, /Urutan kejadian/);
assert.doesNotMatch(app.innerHTML, /Lihat bukti sintetis/);
assert.match(visit('MUT', 'lot/L01/mutu'), /BUKAN SERTIFIKASI MUTU/);
assert.match(visit('DIS', 'distribusi/K02'), /Transit terbuka/);
assert.match(visit('TER', 'material/baru'), /Tinjau dan posting/);

const selected = {value: null, setAttribute(name, value) { assert.equal(name, 'aria-pressed'); this.value = value; }};
const old = {value: null, setAttribute(name, value) { assert.equal(name, 'aria-pressed'); this.value = value; }};
const detail = {
    small: {}, strong: {}, '.flow-basis': {},
    querySelector(name) { return this[name]; },
};
const board = {
    querySelectorAll() { return [old, selected]; },
    querySelector() { return detail; },
};
selected.closest = () => board;
selected.dataset = {name: 'Diterima', value: '76 kg', basis: 'Kohor penerimaan'};
listeners.click({target: {closest: s => s === '[data-flow-stage]' ? selected : null}});
assert.equal(old.value, 'false');
assert.equal(selected.value, 'true');
assert.equal(detail.strong.textContent, '76 kg');
assert.equal(detail['.flow-basis'].textContent, 'Kohor penerimaan');

const basis = {dataset: {inspect: JSON.stringify({title:'Dasar & mutu', items:[['Bukti','<b>fiktif</b>']]})}};
listeners.click({target: {closest: s => s === '[data-inspect]' ? basis : null}});
assert.equal(dialogs['#context-drawer'].open,true);
assert.match(dialogs['#context-content'].innerHTML,/Dasar &amp; mutu/);
assert.match(dialogs['#context-content'].innerHTML,/&lt;b&gt;fiktif&lt;\/b&gt;/);
console.log('Offline redesign VM: scenario markup, fixture values A–H, stage selection, and escaped drawer contents checked.');
