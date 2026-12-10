import {mountReference, mountSpatial, spatialMarkup} from './spatial.js';
import {drawerController, revealChange} from './motion-controller.js';

const steps = [
    ['Asal bahan', 'Petugas mencatat sisa makanan hasil sortir dan menghubungkannya dengan catatan asal jika tersedia.', 'M3 8h18M6 8v12h12V8M9 4h6l2 4'],
    ['Pengolahan', 'Bahan diproses bersama dalam satu lot. Berat kompos, residu dan kehilangan terukur dicatat terpisah.', 'M3 7h18l-4 10H7L3 7ZM8 21h8M9 7V3m6 4V3'],
    ['Pemeriksaan mutu', 'Penelaah memeriksa bukti dan mencatat hasil terhadap profil mutu demonstrasi.', 'M8 3h8m-7 0v6L5 18a2 2 0 0 0 2 3h10a2 2 0 0 0 2-3l-4-9V3M7 16h10'],
    ['Persetujuan pelepasan', 'Setelah pemeriksaan, petugas berwenang menilai apakah kompos dapat dilepas untuk dikirim.', 'M6 3h9l4 4v14H6V3Zm3 10 2 2 4-4'],
    ['Pengiriman dan penerimaan', 'Berat yang dikirim dan berat yang diterima dicatat sebagai peristiwa berbeda.', 'M3 5h12v12H3zm12 5h4l3 4v3h-7m-8 0v3m12-3v3'],
    ['Pemanfaatan terverifikasi', 'Verifikator lain memeriksa bukti bahwa penerima telah menggunakan kompos.', 'M12 21v-8m0 3C5 16 3 12 3 6c6 0 9 3 9 10Zm0 0c0-7 3-10 9-10 0 6-2 10-9 10Z'],
];
const routes = {intro:'/', explore:'/explore/', map:'/explore/map/', journey:'/explore/journey/', how:'/#cara-kerja'};
const root = document.querySelector('[data-experience]');
const esc = value => String(value ?? '').replace(/[&<>"']/g, char => ({
    '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;',
})[char]);
const fmt = new Intl.NumberFormat('id-ID', {maximumFractionDigits:3});
const kg = value => fmt.format(value) + ' kg';
const percent = new Intl.NumberFormat('id-ID', {style:'percent',minimumFractionDigits:2,maximumFractionDigits:2});
const sum = (rows, take) => rows.reduce((total, row) => total + take(row), 0);
const icon = index => '<svg class="ex-icon" viewBox="0 0 24 24" aria-hidden="true"><path fill="none" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round" stroke-linecap="round" d="' + steps[index][2] + '"/></svg>';
const facts = rows => '<dl class="ex-facts">' + rows.map(([label, value]) =>
    '<div><dt>' + esc(label) + '</dt><dd>' + esc(value) + '</dd></div>').join('') + '</dl>';
const embedded = document.querySelector('#ex-fixture');
const offline = Boolean(embedded);
const href = mode => offline ? '#' + mode : routes[mode];
const readLink = (mode, label) => '<a data-go="' + mode + '" href="' + href(mode) + '">' + label + '</a>';

function getRecords(fixture, lot) {
    const shipments = fixture.shipments.filter(row => row.lot === lot.id);
    const receipts = shipments.flatMap(row => row.receipts);
    const claims = receipts.flatMap(row => row.claims);
    return {
        shipments, receipts, claims,
        sent: sum(shipments, row => row.sent),
        received: sum(receipts, row => row.mass),
        claimed: sum(claims.filter(row => row.status !== 'Menunggu bukti'), row => row.mass),
        verified: sum(claims.filter(row => row.status === 'Terverifikasi'), row => row.mass),
    };
}

function lotFacts(fixture, lot) {
    const {sent, received, claimed, verified} = getRecords(fixture, lot);
    const material = id => fixture.materials.find(row => row[0] === id);
    const pass = lot.quality === 'Sesuai';
    const complete = lot.phase === 'Selesai';
    return [
        lot.inputs.map(([id, mass]) => {
            const parent = material(material(id)?.[3]);
            return [id + ' · ' + kg(mass), parent ? 'Asal tercatat melalui ' + parent[0] : 'Asal belum diketahui'];
        }),
        [['Masuk proses', kg(sum(lot.inputs, row => row[1]))], [complete ? 'Kompos selesai' : 'Kompos di catatan proses', kg(lot.comp)],
            ['Residu', kg(lot.res)], ['Kehilangan terukur', kg(lot.loss)], ['Status proses', lot.phase]],
        [['Profil mutu', 'DEMO-P1'], ['Hasil', pass ? 'SESUAI PROFIL DEMO — BUKAN SERTIFIKASI MUTU' : lot.quality]],
        [['Putusan historis', lot.release], ['Persetujuan pertama', kg(lot.cap)],
            ['Kelayakan kirim saat ini', 'Lihat status mutakhir di ruang kerja']],
        [['Dikirim', kg(sent)], ['Diterima', kg(received)]],
        [['Diterima', kg(received)], ['Klaim diajukan dengan bukti', kg(claimed)], ['Terbukti digunakan', kg(verified)]],
    ];
}

function spatialLot(fixture, lot) {
    if (!lot) return {};
    const nodes = [], links = [];
    const add = (id, kind, label, code, grams, location, status, description, unverified = false) => {
        nodes.push({id, kind, label, code, grams, location, status, description, unverified});
        return id;
    };
    const connect = (from, to, label, unverified = false) => links.push({
        id: from + '/' + to, from, to, label, unverified,
        description: 'Hubungan antara dua catatan sintetis. Posisi dan garis bersifat ilustratif.',
    });
    const process = add('lot-' + lot.id, 'process', 'Fasilitas pengolahan demo', lot.id,
        lot.phase === 'Selesai' ? lot.comp * 1000 : null, 'Fasilitas sintetis', lot.phase,
        'Kelompok bahan diproses di fasilitas fiktif dalam skenario ini.');
    for (const [id, amount] of lot.inputs) {
        const material = fixture.materials.find(row => row[0] === id);
        const parent = fixture.materials.find(row => row[0] === material?.[3]);
        const source = add(id, 'source', parent ? 'Asal bahan ' + id : 'Asal ' + id + ' belum diketahui',
            id, amount * 1000, parent?.[3], parent ? 'Asal tercatat' : 'Lokasi tidak diketahui',
            parent ? 'Kode asal sintetis ' + parent[3] + ', terkait catatan induk ' + parent[0] + '. Koordinat tidak tersedia.' :
                'Catatan induk tidak tersedia. Bahan tetap dapat ditelusuri sejak tercatat sebagai fraksi hasil sortir.', !parent);
        connect(source, process, 'Bahan ' + id + ' dipakai pada ' + lot.id);
    }
    for (const shipment of getRecords(fixture, lot).shipments) {
        const sent = add(shipment.id, 'shipment', shipment.recipient, shipment.id, shipment.sent * 1000,
            shipment.recipient, 'Dikirim', 'Tujuan dalam catatan pengiriman sintetis.');
        connect(process, sent, 'Pengiriman ' + shipment.id);
        for (const receipt of shipment.receipts) {
            const received = add(receipt.id, 'receipt', 'Penerimaan ' + receipt.id, receipt.id, receipt.mass * 1000,
                shipment.recipient, 'Diterima', 'Penerimaan dicatat untuk pengiriman ' + shipment.id + '.');
            connect(sent, received, 'Catatan penerimaan ' + receipt.id);
            for (const claim of receipt.claims) {
                const verified = claim.status === 'Terverifikasi';
                const use = add(claim.id, 'use', 'Pemanfaatan ' + claim.id, claim.id, claim.mass * 1000,
                    'Petak demonstrasi', claim.status,
                    verified ? 'Penggunaan di petak fiktif diperiksa oleh verifikator berbeda.' :
                        'Berat klaim ini belum masuk berat penggunaan terverifikasi.', !verified);
                connect(received, use, 'Hubungan pemanfaatan ' + claim.id, !verified);
            }
        }
    }
    return {nodes, links};
}

async function init() {
    if (!root) return;
    const mode = root.dataset.experience;
    const reveal = screen => {
        root.querySelectorAll('[data-view]').forEach(section => { section.hidden = section.dataset.view !== screen; });
        for (const anchor of document.querySelectorAll('.experience .mast [data-go]')) {
            if (anchor.dataset.go === screen) anchor.setAttribute('aria-current', 'page');
            else anchor.removeAttribute('aria-current');
        }
    };
    reveal(mode);
    if (offline) {
        const experience = root.closest('.experience');
        experience.querySelectorAll('[data-go]').forEach(anchor => { anchor.href = href(anchor.dataset.go); });
        const sync = () => {
            const key = location.hash.substring(1) || 'intro';
            const screen = key === 'how' ? 'intro' : key;
            experience.hidden = !Object.hasOwn(routes, screen);
            document.querySelector('#app').hidden = !experience.hidden;
            if (experience.hidden) return;
            reveal(screen);
            if (key === 'how') root.querySelector('#cara-kerja').scrollIntoView();
            else {
                window.scrollTo(0, 0);
                root.focus({preventScroll:true});
            }
        };
        window.addEventListener('hashchange', sync);
        sync();
    }
    const fixture = offline ? JSON.parse(embedded.textContent) : await fetch(
        new URL('./geo/explore-fixture.json', import.meta.url),
    ).then(response => {
        if (!response.ok) throw new Error('Contoh catatan belum dapat dimuat.');
        return response.json();
    });
    const example = fixture.lots.find(lot => lot.id === 'L01');
    const exampleFacts = lotFacts(fixture, example);
    const dialog = document.querySelector('#ex-drawer');
    const show = drawerController(dialog);
    function inspect(button, title, lines, note = '') {
        dialog.querySelector('[data-ex-inspect]').innerHTML = '<header><h2 id="ex-drawer-title">' + esc(title) +
            '</h2><form method="dialog"><button type="submit" class="details-button" autofocus>Tutup</button></form></header>' +
            (note ? '<p class="ex-note">' + esc(note) + '</p>' : '') + facts(lines);
        show(button);
    }
    const preview = root.querySelector('[data-preview]');
    preview.innerHTML = '<div class="ex-preview-head"><h2>Perjalanan satu lot</h2><span class="ex-note">Contoh L01 · Januari 2026</span></div>' +
        '<div class="ex-flow">' + steps.map(([title], index) => '<button type="button" data-example="' + index +
            '" aria-pressed="false">' + icon(index) + esc(title) + '</button>').join('') +
        '</div><div class="ex-read" aria-live="polite"></div>' + readLink('journey','Ikuti semua tahap ↗');
    function selectStage(index) {
        preview.querySelectorAll('[data-example]').forEach((button, i) => button.setAttribute('aria-pressed', String(i === index)));
        const panel = preview.querySelector('.ex-read');
        panel.innerHTML = '<strong>' + esc(steps[index][0]) + '</strong><p>' + esc(steps[index][1]) + '</p>';
        revealChange(panel);
    }
    preview.addEventListener('click', event => {
        const button = event.target.closest('[data-example]');
        if (button) selectStage(Number(button.dataset.example));
    });
    selectStage(5);
    root.querySelector('[data-stage-list]').innerHTML = steps.map(([title, copy], i) =>
        '<li>' + icon(i) + '<div><strong>' + esc(title) + '</strong><p>' + esc(copy) + '</p></div></li>').join('');
    const previewMap = root.querySelector('[data-map-preview]');
    previewMap.innerHTML = spatialMarkup() + readLink('map','Buka jejak spasial ↗');
    mountSpatial(previewMap.querySelector('[data-spatial]'), spatialLot(fixture, example));

    const tour = root.querySelector('[data-tour]');
    tour.innerHTML = '<div class="ex-timeline" aria-label="Pilih tahap">' + steps.map(([title], i) =>
        '<button type="button" data-step="' + i + '">' + (i + 1) + ' · ' + esc(title) + '</button>').join('') +
        '</div><p class="ex-note" data-progress aria-live="polite"></p><div class="ex-step"></div><div class="ex-actions">' +
        '<button type="button" class="ex-btn" data-relative="-1">Sebelumnya</button>' +
        '<button type="button" class="ex-btn" data-relative="1">Berikutnya</button>' +
        '<button type="button" class="ex-btn" data-step="0">Ulangi tur</button>' + readLink('explore','Lewati tur dan jelajahi catatan ↗') +
        '</div>' + spatialMarkup();
    const updateTourMap = mountSpatial(tour.querySelector('[data-spatial]'));
    let stage = 0;
    function setStep(i, focus = false) {
        stage = i;
        tour.querySelector('[data-progress]').textContent = 'Tahap ' + (i + 1) + ' dari ' + steps.length;
        tour.querySelectorAll('.ex-timeline button').forEach((button, n) => {
            if (n === i) button.setAttribute('aria-current', 'step');
            else button.removeAttribute('aria-current');
        });
        const panel = tour.querySelector('.ex-step');
        panel.innerHTML = '<div>' + icon(i) + '<h2 tabindex="-1">' + esc(steps[i][0]) + '</h2><p>' + esc(steps[i][1]) + '</p></div>' + facts(exampleFacts[i]);
        tour.querySelector('[data-relative="-1"]').disabled = i === 0;
        tour.querySelector('[data-relative="1"]').disabled = i === steps.length - 1;
        const projection = spatialLot(fixture, example);
        const activeTypes = [
            ['source'], ['source','process'], ['process'], ['process'], ['process','shipment','receipt'], ['shipment','receipt','use'],
        ][i];
        updateTourMap({...projection, nodes: projection.nodes.filter(node => activeTypes.includes(node.kind))});
        revealChange(panel);
        if (focus) panel.querySelector('h2').focus({preventScroll:true});
    }
    tour.addEventListener('click', event => {
        const button = event.target.closest('[data-step], [data-relative]');
        if (button) setStep(button.hasAttribute('data-step') ? Number(button.dataset.step) : stage + Number(button.dataset.relative), true);
    });
    setStep(0);

    const controls = '<label>Periode <select name="period"><option value="jan">Januari 2026</option>' +
        '<option value="feb">Februari 2026</option></select></label><label>Lot <select name="lot">' +
        fixture.lots.map(lot => '<option>' + esc(lot.id) + '</option>').join('') + '</select></label>';
    const map = root.querySelector('[data-public-map]');
    map.innerHTML = spatialMarkup(controls) + '<p class="ex-note" data-map-cutoff></p>' +
        '<button class="ex-btn" type="button" data-reference aria-expanded="false" aria-controls="reference-boundary">Batas Surabaya · sumber daring</button>' +
        '<div id="reference-boundary" data-reference-panel hidden><p class="ex-note" role="status"></p>' +
        '<svg hidden class="ex-canvas" viewBox="0 0 600 320" role="img" aria-label="Batas administratif Surabaya">' +
        '<path fill="var(--surface)" stroke="var(--muted)" fill-rule="evenodd"/></svg>' +
        '<p class="ex-note"><a href="https://www.geoboundaries.org/api/current/gbOpen/IDN/ADM2/">geoBoundaries ADM2</a> · BPS, WFP dan OCHA ROAP · ' +
        '<a href="https://creativecommons.org/licenses/by/3.0/igo/">CC BY 3.0 IGO</a></p></div>';
    mountReference(map);
    const mapRoot = map.querySelector('[data-spatial]');
    const updateMap = mountSpatial(mapRoot);
    function filter(container) {
        const jan = container.querySelector('[name=period]').value === 'jan';
        const code = container.querySelector('[name=lot]').value;
        return {lot: jan ? fixture.lots.find(lot => lot.id === code) : null,
            cutoff: jan ? '1 Februari 2026, 00.00 WIB' : '1 Maret 2026, 00.00 WIB'};
    }
    function renderMap() {
        const {lot, cutoff} = filter(map);
        updateMap(spatialLot(fixture, lot));
        map.querySelector('[data-map-cutoff]').textContent = 'Batas waktu data ' + cutoff +
            (lot ? ' · ' + lot.id : ' · Tidak ada catatan pada periode ini.');
    }
    map.addEventListener('change', event => {
        if (event.target.matches('select')) renderMap();
    });
    const publicLot = new URLSearchParams(location.search).get('lot');
    if (fixture.lots.some(lot => lot.id === publicLot)) map.querySelector('[name=lot]').value = publicLot;
    renderMap();

    const report = root.querySelector('[data-report]');
    report.innerHTML = '<div class="ex-map-toolbar">' + controls + '</div><div class="ex-results"></div>';
    function renderReport() {
        const {lot, cutoff} = filter(report);
        const container = report.querySelector('.ex-results');
        if (!lot) {
            container.innerHTML = '<p>Tidak ada catatan pada periode ini. Batas data ' + esc(cutoff) + '.</p>';
            return;
        }
        const {sent, received, verified} = getRecords(fixture, lot);
        const ratio = received ? percent.format(verified / received) : 'Tidak berlaku';
        const all = fixture.lots.map(row => getRecords(fixture, row));
        const totalR = sum(all, row => row.received), totalV = sum(all, row => row.verified);
        container.innerHTML = '<div class="ex-preview"><h2>Catatan ' + esc(lot.id) + '</h2><p class="ex-note">Batas data ' + esc(cutoff) +
            '</p><div class="ex-flow">' + steps.map(([title], i) =>
                '<button type="button" data-lot-stage="' + i + '">' + icon(i) + esc(title) + '</button>').join('') + '</div></div>' +
            '<div><h2>Berapa yang terbukti digunakan?</h2>' + facts([['Dikirim',kg(sent)],['Diterima',kg(received)],['Terverifikasi',kg(verified)]]) +
            '<button type="button" class="ex-btn ex-kpi" data-ratio>Pemakaian lot <b>' + ratio + '</b></button>' +
            '<button type="button" class="ex-btn ex-kpi" data-ratio="cohort">Pemakaian seluruh kohor <b>' + percent.format(totalV/totalR) + '</b></button>' +
            '<div class="ex-actions">' + readLink('journey','Ikuti tur contoh ↗') + ' ' +
            '<a href="' + (offline ? '#map' : '/explore/map/?lot=' + encodeURIComponent(lot.id)) +
            '" data-map-lot="' + esc(lot.id) + '">Lihat lokasi lot ↗</a></div></div>';
    }
    report.addEventListener('change', renderReport);
    report.addEventListener('click', event => {
        const button = event.target.closest('[data-lot-stage], [data-ratio], [data-map-lot]');
        if (!button) return;
        const {lot, cutoff} = filter(report);
        if (button.dataset.mapLot) {
            if (offline) {
                map.querySelector('[name=lot]').value = button.dataset.mapLot;
                map.querySelector('[name=period]').value = report.querySelector('[name=period]').value;
                renderMap();
            }
            return;
        }
        if (button.dataset.lotStage !== undefined) {
            const stage = Number(button.dataset.lotStage);
            inspect(button, steps[stage][0], lotFacts(fixture, lot)[stage], 'Lot ' + lot.id + ' · Batas data ' + cutoff);
        } else {
            const rows = button.dataset.ratio === 'cohort' ? fixture.lots : [lot];
            const totals = rows.map(item => getRecords(fixture, item));
            const used = sum(totals, row => row.verified), received = sum(totals, row => row.received);
            inspect(button, 'Pemakaian kompos terverifikasi', [
                ['Terbukti digunakan', kg(used)], ['Diterima dalam periode', kg(received)],
                ['Hasil', received ? percent.format(used/received) : 'Tidak berlaku'],
                ['Rumus', 'Berat penggunaan terverifikasi ÷ berat penerimaan × 100%'],
                ['Kohor', 'Penerimaan Januari 2026'], ['Batas data', cutoff],
            ], 'Bukti pengiriman atau penerimaan saja belum membuktikan bahwa kompos telah digunakan.');
        }
    });
    renderReport();
}
init().catch(error => {
    const message = document.createElement('p');
    message.setAttribute('role', 'status');
    message.textContent = error.message;
    root?.prepend(message);
});
