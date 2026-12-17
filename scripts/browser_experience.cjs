const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs/promises');
const {pathToFileURL} = require('node:url');
const {chromium} = require(process.env.JT_PLAYWRIGHT_MODULE || 'playwright');

const demo = pathToFileURL(path.resolve('demo/Jambangan Trace - Interactive Demo.html')).href;
const output = path.resolve('.runtime/experience-qa');
const server = process.env.JT_QA_LOCAL_BASE;
const screens = [[1920,1080],[1440,900],[768,1024],[390,844],[360,800]];

async function run(browser, width, height, useServer) {
    const context = await browser.newContext({viewport:{width,height}, reducedMotion:'reduce', offline:!useServer});
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    const name = useServer ? 'django' : 'offline';
    const capture = async label => {
        assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), label + ' overflow');
        await page.screenshot({path:path.join(output, name + '-' + width + '-' + label + '.png'),fullPage:true});
    };
    try {
        await page.goto(useServer ? server + '/' : demo);
        await page.getByRole('heading',{name:/Dari sisa makanan/}).waitFor();
        await page.locator('[data-example="0"]').click();
        assert.match(await page.locator('.ex-read').innerText(), /Asal bahan/);
        await capture('intro');
        await page.locator('.ex-hero').getByRole('link',{name:'Jelajahi demo'}).click();
        await page.getByRole('heading',{name:'Jelajahi jejak kompos.'}).waitFor();
        await page.locator('[data-ratio="cohort"]').click();
        const dialog = page.locator('#ex-drawer');
        assert.match(await dialog.innerText(),/60 kg/);
        assert.match(await dialog.innerText(),/76 kg/);
        assert.match(await dialog.innerText(),/78,95/);
        await page.keyboard.press('Escape');
        await dialog.waitFor({state:'hidden'});
        assert.ok(await page.locator('[data-ratio="cohort"]').evaluate(el=>el===document.activeElement));
        await page.getByRole('link',{name:/Ikuti tur contoh/}).click();
        const tour = page.locator('[data-tour]');
        await tour.getByText('Tahap 1 dari 6',{exact:true}).waitFor();
        for (let i=0;i<5;i++) await tour.getByRole('button',{name:'Berikutnya',exact:true}).click();
        assert.match(await tour.locator('.ex-step').innerText(), /50 kg/);
        await capture('journey');
        await page.locator('.experience .mast').getByRole('link',{name:'Jejak spasial'}).click();
        const map = page.locator('[data-public-map]');
        await map.getByText('Daftar lokasi dan hubungan',{exact:true}).click();
        await map.getByText('Lokasi belum diketahui',{exact:true}).waitFor();
        await map.locator('[data-feature-list]').getByRole('button',{name:/Asal F-002/}).click();
        assert.match(await map.locator('[data-inspect-location]').innerText(), /Catatan induk tidak tersedia/);
        await map.locator('[name=lot]').selectOption('L05');
        assert.equal(await map.getByText('Lokasi belum diketahui',{exact:true}).count(),0);
        await map.locator('[name=period]').selectOption('feb');
        await map.getByText(/Tidak ada catatan pada periode ini/).waitFor();
        await map.locator('[name=period]').selectOption('jan');
        const canvas = map.locator('svg[data-canvas]');
        const before = await canvas.getAttribute('viewBox');
        await map.getByRole('button',{name:'Perbesar peta'}).click();
        assert.notEqual(await canvas.getAttribute('viewBox'),before);
        await map.getByRole('button',{name:'Setel ulang'}).click();
        assert.equal(await canvas.getAttribute('viewBox'),before);
        await map.locator('.map-surface').focus();
        await page.keyboard.press('ArrowRight');
        assert.notEqual(await canvas.getAttribute('viewBox'),before);
        await map.getByRole('button',{name:'Fokus pada lot'}).click();
        assert.notEqual(await canvas.getAttribute('viewBox'),before);
        await map.getByRole('button',{name:'Setel ulang'}).click();

        if (await map.locator('.map-layers').getAttribute('open') === null) {
            await map.getByText('Lapisan tampilan',{exact:true}).click();
        }
        await map.getByLabel('Lokasi pemanfaatan',{exact:true}).uncheck();
        assert.equal(await map.locator('[data-feature-list]').getByRole('button',{name:/Pemanfaatan P04/}).count(),0);
        await map.getByLabel('Lokasi pemanfaatan',{exact:true}).check();
        assert.ok(await canvas.locator('.map-boundary').evaluate(path => path.getTotalLength()) > 500);
        await map.getByRole('button',{name:'Tanggal sebelumnya'}).click();
        assert.match(await map.locator('[data-time-label]').innerText(), /15 Jan/);
        await map.locator('[data-feature-list]').getByRole('button',{name:/Pemanfaatan P04/}).click();
        assert.match(await map.locator('[data-inspect-location]').innerText(), /Menunggu verifikasi/);
        await map.getByRole('button',{name:'Tanggal berikutnya'}).click();
        assert.match(await map.locator('[data-inspect-location]').innerText(), /Terverifikasi/);
        await map.getByText('Daftar lokasi dan hubungan',{exact:true}).click();
        await capture('spatial');
        assert.deepEqual(errors, []);
    } finally {
        await context.close();
    }
}

async function recordVisitor(browser) {
    const context = await browser.newContext({
        viewport:{width:1440,height:900},
        recordVideo:{dir:output,size:{width:1440,height:900}},
        offline:true,
    });
    const page = await context.newPage();
    const recording = page.video();
    try {
        await page.goto(demo);
        await page.locator('[data-example="0"]').click();
        await page.waitForTimeout(700);
        await page.locator('.ex-hero').getByRole('link',{name:'Jelajahi demo'}).click();
        await page.getByRole('link',{name:/Ikuti tur contoh/}).click();
        for (let stage=0;stage<5;stage++) {
            await page.waitForTimeout(600);
            await page.getByRole('button',{name:'Berikutnya',exact:true}).click();
        }
        await page.locator('.experience .mast').getByRole('link',{name:'Jejak spasial'}).click();
        await page.locator('[data-public-map]').getByText('Daftar lokasi dan hubungan',{exact:true}).click();
        await page.locator('[data-public-map] [data-feature-list]').getByRole('button',{name:/Pemanfaatan P01/}).click();
        await page.waitForTimeout(850);
    } finally {
        await context.close();
    }
    await recording.saveAs(path.join(output,'Perjalanan kompos.webm'));
    await fs.unlink(await recording.path());
}

(async()=>{
    await fs.mkdir(output,{recursive:true});
    const browser = await chromium.launch(process.env.JT_CHROME_BINARY ? {executablePath:process.env.JT_CHROME_BINARY} : {});
    try {
        for (const [width,height] of screens) await run(browser,width,height,false);
        if (server) for (const [width,height] of screens) await run(browser,width,height,true);
        await recordVisitor(browser);
        console.log('First-visit navigation, guided journey, spatial controls, accessible list and responsive rendering checked.');
    } finally {
        await browser.close();
    }
})().catch(error=>{console.error(error);process.exitCode=1;});
