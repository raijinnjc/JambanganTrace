export const spatialLabels = {
    source: 'Sumber bahan', process: 'Fasilitas pengolahan', shipment: 'Lokasi penerima',
    receipt: 'Penerimaan', use: 'Lokasi pemanfaatan',
};

const columns = ['source', 'process', 'shipment', 'receipt', 'use'];
const safe = value => String(value ?? '').replace(/[&<>"']/g, char => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
})[char]);
const grams = new Intl.NumberFormat('id-ID', {maximumFractionDigits: 3});
export const spatialMass = value => value == null ? 'Belum tersedia' : grams.format(value / 1000) + ' kg';

export function spatialMarkup(picker = '') {
    return '<section class="ex-map" data-spatial><div class="ex-map-toolbar">' + picker +
        '<button type="button" class="ex-btn" data-zoom="in" aria-label="Perbesar peta">+</button>' +
        '<button type="button" class="ex-btn" data-zoom="out" aria-label="Perkecil peta">−</button>' +
        '<button type="button" class="ex-btn" data-zoom="fit">Fokus pada lot</button>' +
        '<button type="button" class="ex-btn" data-zoom="reset">Setel ulang</button></div>' +
        '<details><summary>Lapisan tampilan</summary><div class="ex-layers">' +
        [...Object.entries(spatialLabels), ['links','Hubungan ketertelusuran'], ['status','Status verifikasi']]
            .map(([key, label]) => '<label><input type="checkbox" data-layer="' + key + '" checked> ' + label + '</label>').join('') +
        '</div></details><p class="ex-note">Skema lokasi sintetis tanpa peta dasar. Posisi bersifat ilustratif dan garis menunjukkan hubungan catatan. Skema tidak menunjukkan rute atau jarak perjalanan.</p>' +
        '<div class="ex-mapgrid"><svg class="ex-canvas" role="group" aria-label="Skema hubungan lokasi" data-canvas></svg>' +
        '<div class="ex-map-list"><div data-inspect-location aria-live="polite"><p>Pilih titik atau hubungan untuk memeriksa catatan.</p></div>' +
        '<details open><summary>Daftar lokasi dan hubungan</summary><div data-feature-list></div></details></div></div></section>';
}

export function mountSpatial(root, initial = {}) {
    const svg = root.querySelector('[data-canvas]');
    const list = root.querySelector('[data-feature-list]');
    const details = root.querySelector('[data-inspect-location]');
    let payload = initial, picked = '', base = [0, 0, 900, 340];

    function setBox(values) { svg.setAttribute('viewBox', values.join(' ')); }
    function select(item) {
        picked = item.id;
        for (const button of root.querySelectorAll('[data-feature]')) {
            button.setAttribute('aria-pressed', String(button.dataset.feature === picked));
        }
        details.innerHTML = '<h3>' + safe(item.label) + '</h3><p>' + safe(item.description) + '</p>' +
            '<dl class="ex-facts"><div><dt>Catatan</dt><dd>' + safe(item.code || '—') + '</dd></div>' +
            '<div><dt>Berat tercatat</dt><dd>' + spatialMass(item.grams) + '</dd></div>' +
            (item.status ? '<div><dt>Status</dt><dd>' + safe(item.status) + '</dd></div>' : '') +
            (item.date ? '<div><dt>Waktu</dt><dd>' + safe(new Intl.DateTimeFormat('id-ID', {dateStyle:'medium',timeZone:'Asia/Jakarta'}).format(new Date(item.date))) + '</dd></div>' : '') +
            '</dl>';
    }

    function draw({reset = false} = {}) {
        const enabled = new Set([...root.querySelectorAll('[data-layer]:checked')].map(input => input.dataset.layer));
        const nodes = (payload.nodes || []).filter(node => enabled.has(node.kind));
        const points = new Map();
        const maxRows = Math.max(1, ...columns.map(kind => nodes.filter(node => node.kind === kind && node.location).length));
        base = [0, 0, 900, Math.max(250, 75 + maxRows * 70)];
        const markup = columns.flatMap((kind, col) => nodes.filter(node => node.kind === kind && node.location).map((node, row) => {
            const x = 84 + col * 181;
            const y = 65 + row * 70;
            points.set(node.id, [x,y]);
            const unverified = enabled.has('status') && node.unverified;
            return '<g role="button" tabindex="0" aria-pressed="false" aria-label="' + safe(node.label) +
                '" data-feature="' + safe(node.id) + '"><circle class="ex-target" cx="' + x + '" cy="' + y +
                '" r="15" fill="var(--surface)" stroke="' + (unverified ? 'var(--warning)' : 'var(--accent)') +
                '" stroke-width="2"/><circle cx="' + x + '" cy="' + y + '" r="4" fill="currentColor"/>' +
                '<text text-anchor="middle" x="' + x + '" y="' + (y + 37) + '">' + safe(node.code || spatialLabels[kind]) +
                '</text></g>';
        })).join('');
        const nodeIds = new Set(nodes.map(node => node.id));
        const links = enabled.has('links') ? (payload.links || []).filter(link => nodeIds.has(link.from) && nodeIds.has(link.to)) : [];
        const lines = links.filter(link => points.has(link.from) && points.has(link.to)).map(link => {
            const [x,y] = points.get(link.from), [x2,y2] = points.get(link.to);
            const path = 'M' + x + ' ' + y + 'L' + x2 + ' ' + y2;
            return '<g role="button" tabindex="0" aria-pressed="false" aria-label="' + safe(link.label) +
                '" data-feature="' + safe(link.id) + '"><path d="' + path + '" stroke="transparent" stroke-width="18"/>' +
                '<path d="' + path + '" class="ex-target ex-link' + (enabled.has('status') && link.unverified ? ' ex-unverified' : '') +
                '" pointer-events="none"/></g>';
        }).join('');
        svg.innerHTML = lines + markup;
        if (reset || !svg.hasAttribute('viewBox')) setBox(base);
        const button = node => '<li><button type="button" class="ex-btn" data-feature="' + safe(node.id) + '" aria-pressed="false">' +
            safe(node.label) + (enabled.has('status') && node.status ? ' · ' + safe(node.status) : '') + '</button></li>';
        const known = nodes.filter(node => node.location);
        const unknown = nodes.filter(node => !node.location);
        list.innerHTML = (known.length ? '<ul>' + known.map(button).join('') + '</ul>' : '<p>Belum ada lokasi pada lapisan ini.</p>') +
            (unknown.length ? '<h3 class="ex-unmapped">Lokasi belum diketahui</h3><ul>' + unknown.map(button).join('') + '</ul>' : '') +
            (links.length ? '<h3>Hubungan</h3><ul>' + links.map(button).join('') + '</ul>' : '');
        const selected = [...nodes, ...links].find(item => item.id === picked);
        if (selected) select(selected);
        else details.innerHTML = '<p>Pilih titik atau hubungan untuk memeriksa catatan.</p>';
    }

    root.addEventListener('change', event => {
        if (event.target.matches('[data-layer]')) draw({reset: true});
    });
    function handle(event) {
        const button = event.target.closest('[data-feature], [data-zoom]');
        if (!button) return;
        if (button.dataset.feature) {
            const item = [...(payload.nodes || []), ...(payload.links || [])].find(row => row.id === button.dataset.feature);
            if (item) select(item);
            return;
        }
        const [x,y,w,h] = svg.getAttribute('viewBox').split(' ').map(Number);
        const command = button.dataset.zoom;
        if (command === 'in' || command === 'out') {
            const factor = command === 'in' ? .8 : 1.25;
            const width = Math.max(base[2] * .44, Math.min(base[2] * 1.6, w * factor));
            const height = h * width / w;
            setBox([x + (w - width)/2, y + (h - height)/2, width, height]);
        } else if (command === 'fit') {
            const locations = [...svg.querySelectorAll('g[data-feature] circle.ex-target')];
            if (!locations.length) return setBox(base);
            const xs = locations.map(el => Number(el.getAttribute('cx')));
            const ys = locations.map(el => Number(el.getAttribute('cy')));
            const left = Math.min(...xs), top = Math.min(...ys);
            setBox([left - 75, top - 50, Math.max(...xs) - left + 150, Math.max(...ys) - top + 110]);
        } else setBox(base);
    }
    root.addEventListener('click', handle);
    svg.addEventListener('keydown', event => {
        if ((event.key === 'Enter' || event.key === ' ') && event.target.closest('[data-feature]')) {
            event.preventDefault();
            handle(event);
        }
    });
    draw({reset: true});
    return next => { payload = next; picked = ''; draw({reset: true}); };
}

const boundarySource = 'https://www.geoboundaries.org/data/snapshots/1c423398df24ddf6e730b116567d2181c9782778d0459c3f3b76ca2f9f12b6bc/gbOpen/IDN/ADM2/geoBoundaries-IDN-ADM2_simplified.geojson';

export function cityOutline(data) {
    if (data?.type !== 'FeatureCollection') throw new Error('Format batas kota tidak dikenali.');
    const feature = data.features.find(row => /^(?:(?:kota|city of)\s+)?surabaya(?:\s+city)?$/i.test(row.properties?.shapeName));
    const geometry = feature?.geometry;
    const polygons = geometry?.type === 'Polygon' ? [geometry.coordinates]
        : geometry?.type === 'MultiPolygon' ? geometry.coordinates : [];
    const rings = polygons.flat();
    const valid = point => point?.length >= 2 && point.slice(0, 2).every(Number.isFinite)
        && point[0] >= 112.4 && point[0] <= 113.2 && point[1] >= -7.7 && point[1] <= -6.8;
    if (!rings.length || rings.some(ring => ring.length < 4 || !ring.every(valid)
        || ring[0][0] !== ring.at(-1)[0] || ring[0][1] !== ring.at(-1)[1])) {
        throw new Error('Geometri Surabaya belum dapat diverifikasi.');
    }
    const points = rings.flat();
    const west = Math.min(...points.map(point => point[0]));
    const east = Math.max(...points.map(point => point[0]));
    const south = Math.min(...points.map(point => point[1]));
    const north = Math.max(...points.map(point => point[1]));
    const scale = Math.min(540 / (east - west), 280 / (north - south));
    if (!Number.isFinite(scale) || east <= west || north <= south) throw new Error('Cakupan batas tidak sah.');
    return rings.map(ring => ring.map(([lon, lat], index) => (index ? 'L' : 'M') +
        (300 + (lon - (west + east)/2) * scale).toFixed(2) + ' ' +
        (160 - (lat - (south + north)/2) * scale).toFixed(2)).join('') + 'Z').join('');
}

export function mountReference(root) {
    const button = root.querySelector('[data-reference]');
    const panel = root.querySelector('[data-reference-panel]');
    let path;
    button.addEventListener('click', async () => {
        if (!panel.hidden && path) {
            panel.hidden = true;
            button.setAttribute('aria-expanded', 'false');
            return;
        }
        panel.hidden = false;
        button.setAttribute('aria-expanded', 'true');
        button.disabled = true;
        panel.querySelector('[role=status]').textContent = 'Memuat batas administrasi Surabaya…';
        try {
            if (!path) {
                const response = await fetch(boundarySource, {credentials:'omit', signal:AbortSignal.timeout(8000)});
                if (!response.ok) throw new Error('Data batas tidak tersedia.');
                path = cityOutline(await response.json());
            }
            panel.querySelector('path').setAttribute('d', path);
            panel.querySelector('svg').hidden = false;
            panel.querySelector('[role=status]').textContent = 'Batas Surabaya · Tahun data 2020. Titik operasional sintetis ditampilkan pada skema terpisah.';
        } catch {
            panel.querySelector('[role=status]').textContent = 'Batas geografis belum dapat dimuat atau diverifikasi. Skema dan daftar catatan tetap tersedia.';
        } finally {
            button.disabled = false;
        }
    });
}
