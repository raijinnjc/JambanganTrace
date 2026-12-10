const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');

const modulePath = process.env.JT_PLAYWRIGHT_MODULE || 'playwright';
const { chromium } = require(modulePath);
const base = process.env.JT_QA_LOCAL_BASE;
assert.ok(base, 'Set JT_QA_LOCAL_BASE to the running local fixture app');
const url = new URL(base);
assert.ok(['127.0.0.1', 'localhost'].includes(url.hostname), 'QA only accepts a loopback service');
const out = path.resolve('.runtime/screenshots');

async function openSession(browser, viewport, role) {
    const context = await browser.newContext({ viewport });
    const page = await context.newPage();
    page.errors = [];
    page.on('pageerror', error => page.errors.push(error.message));
    await page.goto(new URL('/masuk/', base).href);
    await page.getByRole('button', { name: 'Masuk', exact: true }).waitFor();
    if (!role) return { context, page };
    const password = process.env['JT_PASSWORD_' + role.replace(' ', '_')];
    assert.ok(password, 'Missing password environment variable for ' + role);
    await page.getByLabel('Alias akun').fill(role);
    await page.getByLabel('Kata sandi').fill(password);
    await page.getByRole('button', { name: 'Masuk', exact: true }).click();
    await page.locator('#workspace').waitFor();
    return { context, page };
}

async function get(page, route) {
    const response = await page.request.get(new URL('/api/v1/' + route, url).href);
    assert.equal(response.status(), 200, route);
    return (await response.json()).data;
}

async function snapshot(page, width, name) {
    const horizontal = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
    assert.ok(horizontal <= 1, name + ': unexpected horizontal overflow');
    assert.deepEqual(page.errors, [], name + ': browser errors');
    await page.screenshot({ path: path.join(out, width + '-' + name + '.png'), fullPage: true, animations: 'disabled' });
}

async function capture(browser, viewport, role, items) {
    const { context, page } = await openSession(browser, viewport, role);
    try {
        for (const [name, location, expected] of items) {
            const hash = typeof location === 'function' ? await location(page) : location;
            if (hash !== null) {
                await page.goto(new URL('/' + hash + '/', url).href);
                await page.getByRole('heading', { name: expected }).first().waitFor();
            }
            await snapshot(page, viewport.width, name);
            if(name==='ringkasan'){
                const metric=page.locator('.ledger button').nth(5);
                await metric.click();
                await page.locator('#context-drawer[open]').waitFor();
                assert.match(await page.locator('#context-drawer').innerText(), /78[,.]95%/);
                await page.screenshot({path:path.join(out,viewport.width+'-drawer.png'), animations:'disabled'});
                await page.keyboard.press('Escape');
                await page.locator('#context-drawer[open]').waitFor({state:'hidden'});
                assert.ok(await metric.evaluate(button=>button===document.activeElement));
                const lot = await lotId(page,'L05');
                const filters = await page.locator('#report-filter').elementHandle();
                await page.locator('select[name=lot]').selectOption(lot);
                await page.locator('[data-stage-id="6"]').getByText('10 kg',{exact:true}).waitFor();
                assert.ok(await page.locator('#report-filter').evaluate((el,previous)=>el===previous,filters));
                await page.locator('select[name=period]').selectOption('feb');
                await page.locator('#records').getByText('Tidak ada rekaman untuk pilihan ini.').waitFor();
                await page.locator('select[name=period]').selectOption('custom');
                await page.locator('input[name=dari]').fill('2026-01-01');
                await page.locator('input[name=sampai]').fill('2026-02-01');
                await page.locator('input[name=cutoff]').fill('2026-02-01T00:00');
                await page.getByRole('button',{name:'Terapkan filter'}).click();
                await page.locator('#records').getByRole('link',{name:'L05'}).waitFor();
            }
        }
    } finally {
        await context.close();
    }
}

const lotId = async (page, code) => {
    const row = (await get(page, 'lots?q=' + encodeURIComponent(code))).items.find(item => item.code === code);
    assert.ok(row, 'Fixture lot missing: ' + code);
    return row.id;
};
const shipmentId = async (page, code) => {
    const row = (await get(page, 'shipments')).items.find(item => item.code === code);
    assert.ok(row, 'Fixture shipment missing: ' + code);
    return row.id;
};
const lot = (code, tab) => async page => 'lot/' + await lotId(page, code) + '/' + tab;
const shipment = code => async page => 'distribusi/' + await shipmentId(page, code);
const material = async page => 'material/' + (await get(page,'materials?q=M-001')).items[0].id;

(async () => {
    await fs.mkdir(out, { recursive: true });
    const browser = await chromium.launch(process.env.JT_CHROME_BINARY ? { executablePath: process.env.JT_CHROME_BINARY } : {});
    try {
        for (const [width,height] of [[1440,900],[1920,1080],[768,1024],[390,844],[360,800]]) {
            const viewport = {width,height};
            await capture(browser, viewport, null, [['masuk', null, null]]);
            await capture(browser, viewport, 'ADM', [['ringkasan', 'ringkasan', 'Indikator operasional']]);
            await capture(browser, viewport, 'TER', [['material', 'material', 'Catatan material'], ['material-detail', material, 'Asal, timbang dan keputusan'], ['material-baru', 'material/baru', 'Draf material']]);
            await capture(browser, viewport, 'OLH', [['lot', lot('L01', 'ikhtisar'), 'Ringkasan lot'], ['neraca', lot('L04','neraca'), 'Proses dan neraca']]);
            await capture(browser, viewport, 'MUT', [['mutu', lot('L01', 'mutu'), 'Asesmen mutu']]);
            await capture(browser, viewport, 'LEP', [['rilis', lot('L01', 'rilis'), 'Pelepasan kompos'],
                ['keselamatan', lot('L01', 'aman'), 'Keselamatan lot'], ['koreksi', shipment('K01'), 'Koreksi']]);
            await capture(browser, viewport, 'DIS', [['distribusi', 'distribusi', 'Jejak pemanfaatan.'], ['terima', shipment('K02'), 'Rekonsiliasi pengiriman']]);
            await capture(browser, viewport, 'VER B', [['pemakaian', shipment('K01'), 'P01'], ['timeline', lot('L05','riwayat'), 'Riwayat ketertelusuran']]);
            console.log('Screens checked at ' + width + ' px.');
        }
    } finally {
        await browser.close();
    }
})().catch(error => { console.error(error.message); process.exitCode = 1; });
