import {surabaya} from './geo/surabaya.js';

const layers = {
    source: 'Sumber bahan', process: 'Fasilitas pengolahan', shipment: 'Lokasi penerima',
    receipt: 'Penerimaan', use: 'Lokasi pemanfaatan',
};
const colors = {source:'#7fd6b4', process:'#c9f996', shipment:'#81b7ff', receipt:'#b1d4ff', use:'#e1adff'};
// Fictional field sites, positioned for the demo. Only these explicit aliases can place a marker.
const sites = {
    'SUM-1':[112.673,-7.278], 'SUM-2':[112.709,-7.237], 'SUM-3':[112.773,-7.273], 'SUM-4':[112.653,-7.248],
    PLANT:[112.720,-7.315], 'DEMO-1':[112.750,-7.252], 'DEMO-2':[112.746,-7.327],
    'DEMO-3':[112.787,-7.283], 'PETAK-DEMO':[112.778,-7.308],
};
const safe = value => String(value ?? '').replace(/[&<>"']/g, char => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
})[char]);
const dateFormat = new Intl.DateTimeFormat('id-ID', {dateStyle:'medium', timeZone:'Asia/Jakarta'});
const grams = new Intl.NumberFormat('id-ID', {maximumFractionDigits:3});
const mass = value => value == null ? '—' : grams.format(value / 1000) + ' kg';
const project = ([lon, lat]) => [(lon - 112.7192) * 2300, (-7.2736 - lat) * 2320];
const cityCamera = {x:0, y:0, size:650};
const geoPath = surabaya.coordinates.map(polygon => polygon.map(ring =>
    ring.map((point, i) => (i ? 'L' : 'M') + project(point).map(value => value.toFixed(2)).join(' ')).join('') + 'Z',
).join('')).join('');
const layerChoices = {...layers, links:'Hubungan antarcatatan', status:'Status verifikasi', boundary:'Batas kota'};

function placeLabel(label, lon, lat, city = false) {
    const [x, y] = project([lon, lat]);
    return '<text class="map-place' + (city ? ' map-place-city' : '') + '" x="' + x + '" y="' + y + '">' + label + '</text>';
}
const geography = '<path class="map-boundary" fill-rule="evenodd" d="' + geoPath + '"/>' +
    placeLabel('SURABAYA',112.728,-7.225,true) + placeLabel('Jambangan',112.71602,-7.3217);
const help = 'Titik operasi adalah contoh fiktif. Garis menghubungkan catatan lot.';

export function spatialMarkup(picker = '', replay = false) {
    return `<section class="ex-map map-workspace" data-spatial>
        <div class="map-frame">
            <aside class="map-workbench" aria-label="Pengaturan peta">
                ${picker ? '<div class="ex-map-toolbar">' + picker + '</div>' : ''}
                <details class="map-layers" ${picker ? 'open' : ''}><summary>Lapisan tampilan</summary><div class="ex-layers">
                    ${Object.entries(layerChoices).map(([key, label]) => `<label><input type="checkbox" data-layer="${key}" checked>
                        ${colors[key] ? '<i aria-hidden="true" style="--marker:' + colors[key] + '"></i>' : ''}<span>${label}</span></label>`).join('')}
                </div></details>
                <details class="map-records"><summary>Daftar lokasi dan hubungan</summary><div data-feature-list></div></details>
            </aside>
            <div class="map-viewport">
                <div class="map-surface" role="group" tabindex="0" aria-label="Peta Surabaya. Gunakan tombol panah untuk menggeser.">
                    <svg class="ex-canvas" role="group" aria-label="Jejak lot di Surabaya" data-canvas></svg>
                    <span class="map-north" aria-label="Utara">↑ N</span>
                </div>
                <div class="map-tools" aria-label="Navigasi peta">
                    <button type="button" data-zoom="in" aria-label="Perbesar peta" title="Perbesar">+</button>
                    <button type="button" data-zoom="out" aria-label="Perkecil peta" title="Perkecil">−</button>
                    <button type="button" data-zoom="fit" aria-label="Fokus pada lot" title="Fokus pada lot">⊙</button>
                    <button type="button" data-zoom="reset" aria-label="Setel ulang" title="Tampilkan Surabaya">↺</button>
                </div>
                <div class="map-selection" data-inspect-location aria-live="polite"><p>Pilih titik untuk memeriksa catatan lot.</p></div>
                <div class="map-attribution"><a href="https://www.geoboundaries.org/api/current/gbOpen/IDN/ADM2/" target="_blank" rel="noreferrer">BPS, WFP, OCHA ROAP / geoBoundaries</a>
                    · 2020 · <a href="https://creativecommons.org/licenses/by/3.0/igo/" target="_blank" rel="noreferrer">CC BY 3.0 IGO</a>
                    · <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">© OpenStreetMap</a></div>
            </div>
        </div>
        ${replay ? `<div class="map-replay" data-replay hidden><div><label for="trace-date">Riwayat lot</label><output for="trace-date" data-time-label></output></div>
            <div class="map-replay-controls"><button class="ex-btn" type="button" data-time="-1" aria-label="Tanggal sebelumnya">‹</button>
            <input id="trace-date" type="range" min="0" max="0" value="0">
            <button class="ex-btn" type="button" data-time="1" aria-label="Tanggal berikutnya">›</button></div></div>` : ''}
        <p class="ex-note map-note">${help} Riwayat ini berasal dari catatan lot, tanpa GPS langsung.</p>
    </section>`;
}

export function mountSpatial(root, initial = {}) {
    const svg = root.querySelector('[data-canvas]');
    const surface = svg.parentElement;
    const list = root.querySelector('[data-feature-list]');
    if (matchMedia('(max-width: 660px)').matches) root.querySelector('.map-layers').open = false;
    const details = root.querySelector('[data-inspect-location]');
    const replay = root.querySelector('[data-replay]');
    const slider = replay?.querySelector('input');
    let payload = initial, picked = '', visible = [], positions = new Map(), dates = [];
    let camera = {...cityCamera};
    let drag, blockClick = false;

    function viewBox() {
        const aspect = surface.clientWidth && surface.clientHeight ? surface.clientWidth / surface.clientHeight : 1.45;
        const w = camera.size * Math.max(1, aspect);
        const h = camera.size / Math.min(1, aspect);
        return [camera.x - w/2, camera.y - h/2, w, h];
    }

    function refreshCamera() {
        const box = viewBox();
        svg.setAttribute('viewBox', box.join(' '));
        // Keep the points legible independently of map scale.
        const pixel = box[2] / (surface.clientWidth || 600);
        svg.style.setProperty('--map-symbol', pixel);
    }

    function select(item) {
        picked = item.id;
        for (const button of root.querySelectorAll('[data-feature]')) {
            button.setAttribute('aria-pressed', String((button.dataset.featureIds || button.dataset.feature).split(' ').includes(picked)));
        }
        const status = item.status ? '<span class="map-record-status">' + safe(item.status) + '</span>' : '';
        const associated = item.site && Object.hasOwn(sites,item.site) ? visible.filter(node => node.site === item.site && node.id !== picked) : [];
        details.innerHTML = '<div class="map-selected-head"><h3>' + safe(item.label) + '</h3>' + status +
            '<button type="button" class="map-clear" data-clear aria-label="Tutup detail lokasi">×</button></div>' +
            '<div class="map-selected-data">' + (item.grams != null ? '<strong>' + mass(item.grams) + '</strong>' : '') +
            (item.date ? '<span>' + safe(dateFormat.format(new Date(item.date))) + '</span>' : '') + '</div>' +
            '<p>' + safe(item.description) + '</p>' + (associated.length ? '<div class="map-alternatives">' +
                associated.map(node => '<button type="button" data-feature="' + safe(node.id) + '">' + safe(node.code) + ' · ' + safe(layers[node.kind]) + '</button>').join('') + '</div>' : '');
    }

    function clear() {
        picked = '';
        for (const point of root.querySelectorAll('[data-feature]')) point.setAttribute('aria-pressed','false');
        details.innerHTML = '<p>Pilih titik untuk memeriksa catatan lot.</p>';
    }

    function draw() {
        const enabled = new Set([...root.querySelectorAll('[data-layer]:checked')].map(input => input.dataset.layer));
        const until = slider && dates.length ? dates[Number(slider.value)] : '';
        if (until) {
            const label = dateFormat.format(new Date(until + 'T00:00:00+07:00'));
            replay.querySelector('[data-time-label]').textContent = label;
            slider.setAttribute('aria-valuetext',label);
            replay.querySelector('[data-time="-1"]').disabled = slider.value === '0';
            replay.querySelector('[data-time="1"]').disabled = slider.value === slider.max;
        }
        const nodes = (payload.nodes || []).filter(node => enabled.has(node.kind) && (!until || !node.available || node.available <= until)).map(node =>
            until && node.verifiedOn && until < node.verifiedOn ? {...node, status:'Menunggu verifikasi', unverified:true,
                description:'Pemanfaatan tercatat. Verifikasi belum diterbitkan pada tanggal yang dipilih.'} : node);
        const clusters = new Map();
        positions = new Map();
        for (const node of nodes) {
            if (!Object.hasOwn(sites,node.site)) continue;
            positions.set(node.id,project(sites[node.site]));
            if (!clusters.has(node.site)) clusters.set(node.site, []);
            clusters.get(node.site).push(node);
        }
        const nodeIds = new Set(nodes.map(node => node.id));
        const links = enabled.has('links') ? (payload.links || []).filter(link => nodeIds.has(link.from) && nodeIds.has(link.to)) : [];
        const seen = new Set();
        const lines = links.flatMap(link => {
            const start = positions.get(link.from), end = positions.get(link.to);
            if (!start || !end || start.join() === end.join()) return [];
            const key = start.join() + '|' + end.join();
            if (seen.has(key)) return [];
            seen.add(key);
            const destination = nodes.find(node => node.id === link.to);
            const color = enabled.has('status') && destination.unverified ? '#e8b976' : colors[destination.kind];
            const line = 'M' + start.join(' ') + 'L' + end.join(' ');
            return `<g class="map-route" role="button" tabindex="0" aria-pressed="false"
                aria-label="${safe(link.label)}" data-feature="${safe(link.id)}" style="--marker:${color}">
                <path class="map-route-hit" d="${line}"/><path class="map-connection" d="${line}"/></g>`;
        }).join('');
        const markers = [...clusters.values()].map(rows => {
            const main = rows.find(row => row.kind === 'process' || row.kind === 'shipment') || rows[0];
            const [x,y] = positions.get(main.id);
            const color = enabled.has('status') && main.unverified ? '#e8b976' : colors[main.kind];
            const groupIds = rows.map(row => row.id).join(' ');
            return `<g transform="translate(${x} ${y})"><g class="map-symbol" role="button" tabindex="0" aria-pressed="false"
                aria-label="${safe(main.label)}${rows.length > 1 ? ', ' + rows.length + ' catatan' : ''}"
                data-feature="${safe(main.id)}" data-feature-ids="${safe(groupIds)}" style="--marker:${color}">
                <circle r="22" fill="transparent"/><circle class="map-marker" r="10"/><circle class="map-marker-core" r="3.5"/>
                <text x="15" y="-11">${safe(main.code)}${rows.length > 1 ? ' +' + (rows.length - 1) : ''}</text></g></g>`;
        }).join('');
        svg.innerHTML = (enabled.has('boundary') ? geography : '') + lines + markers;
        refreshCamera();
        const listButton = node => '<li><button type="button" data-feature="' + safe(node.id) + '" aria-pressed="false">' + safe(node.label) +
            (enabled.has('status') && node.status ? ' · ' + safe(node.status) : '') + '</button></li>';
        const known = nodes.filter(node => positions.has(node.id));
        const unknown = nodes.filter(node => !positions.has(node.id));
        list.innerHTML = (known.length ? '<ul>' + known.map(listButton).join('') + '</ul>' : '<p>Tidak ada titik untuk pilihan ini.</p>') +
            (unknown.length ? '<h3>Lokasi belum diketahui</h3><ul>' + unknown.map(listButton).join('') + '</ul>' : '') +
            (links.length ? '<h3>Hubungan antarcatatan</h3><ul>' + links.map(listButton).join('') + '</ul>' : '');
        visible = [...nodes, ...links];
        const selected = visible.find(item => item.id === picked);
        if (selected) select(selected);
        else clear();
    }

    function pan(dx,dy) {
        camera.x = Math.max(-460,Math.min(460,camera.x+dx));
        camera.y = Math.max(-330,Math.min(330,camera.y+dy));
        refreshCamera();
    }

    function zoom(action) {
        if (action === 'in' || action === 'out') {
            camera.size = Math.max(100, Math.min(690, camera.size * (action === 'in' ? .77 : 1.3)));
        } else if (action === 'fit' && positions.size) {
            const values = [...positions.values()];
            const xs = values.map(point => point[0]), ys = values.map(point => point[1]);
            const left = Math.min(...xs), top = Math.min(...ys), right = Math.max(...xs), bottom = Math.max(...ys);
            camera = {x:(left+right)/2, y:(top+bottom)/2, size:Math.max(right-left,bottom-top)+150};
        } else camera = {...cityCamera};
        refreshCamera();
    }

    root.addEventListener('change', event => {
        if (event.target.matches('[data-layer]')) draw();
    });
    slider?.addEventListener('input', draw);
    root.addEventListener('click', event => {
        if (blockClick && surface.contains(event.target)) {
            blockClick = false;
            return;
        }
        const button = event.target.closest('[data-feature], [data-zoom], [data-clear], [data-time]');
        if (!button) return;
        if (button.hasAttribute('data-clear')) {
            clear();
            surface.focus({preventScroll:true});
        } else if (button.dataset.feature) {
            const item = visible.find(row => row.id === button.dataset.feature);
            if (item) select(item);
        } else if (button.dataset.zoom) zoom(button.dataset.zoom);
        else {
            slider.value = String(Number(slider.value) + Number(button.dataset.time));
            draw();
        }
    });
    surface.addEventListener('keydown', event => {
        const directions = {ArrowLeft:[-1,0], ArrowRight:[1,0], ArrowUp:[0,-1], ArrowDown:[0,1]};
        if (directions[event.key]) {
            event.preventDefault();
            const [x,y] = directions[event.key];
            pan(x*camera.size/9,y*camera.size/9);
        } else if ((event.key === 'Enter' || event.key === ' ') && event.target.dataset.feature) {
            event.preventDefault();
            const item = visible.find(row => row.id === event.target.dataset.feature);
            if (item) select(item);
        }
    });
    surface.addEventListener('wheel', event => {
        if (!event.ctrlKey && !event.metaKey) return;
        event.preventDefault();
        zoom(event.deltaY < 0 ? 'in' : 'out');
    }, {passive:false});
    surface.addEventListener('pointerdown', event => {
        if (event.button || event.target.closest('[data-feature]')) return;
        blockClick = false;
        drag = {id:event.pointerId,x:event.clientX,y:event.clientY};
        surface.setPointerCapture(event.pointerId);
    });
    surface.addEventListener('pointermove', event => {
        if (!drag || drag.id !== event.pointerId) return;
        const dx = drag.x - event.clientX, dy = drag.y - event.clientY;
        if (!blockClick && Math.hypot(dx,dy) < 4) return;
        blockClick = true;
        const units = viewBox()[2] / surface.clientWidth;
        pan(dx*units,dy*units);
        drag = {id:event.pointerId,x:event.clientX,y:event.clientY};
    });
    surface.addEventListener('lostpointercapture', () => { drag = null; });
    new ResizeObserver(refreshCamera).observe(surface);

    function update(next) {
        payload = next;
        picked = '';
        if (replay) {
            dates = [...new Set((next.nodes || []).flatMap(node => [node.available,node.verifiedOn]).filter(Boolean))].sort();
            replay.hidden = dates.length < 2;
            slider.max = String(Math.max(0,dates.length - 1));
            slider.value = slider.max;
        }
        draw();
        zoom('reset');
    }
    update(initial);
    return update;
}
