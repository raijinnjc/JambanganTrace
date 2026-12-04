const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const {pathToFileURL} = require('node:url');
const {chromium} = require(process.env.JT_PLAYWRIGHT_MODULE || 'playwright');

const output = path.resolve('.runtime/interactive-qa');
const demo = pathToFileURL(path.resolve('demo/Jambangan Trace - Interactive Demo.html')).href;
const before = pathToFileURL(path.resolve('.runtime/approved.html')).href;
const screens = [
    ['masuk','Masuk ke ruang kerja.'], ['ringkasan','Jejak operasional.'], ['material','Jejak material.'],
    ['material/F-001','F-001'], ['lot','Jejak produksi.'], ['lot/L01/neraca','Proses dan Neraca'],
    ['lot/L01/mutu','Mutu'], ['lot/L01/rilis','Pelepasan'], ['lot/L01/aman','Keselamatan'],
    ['lot/L01/riwayat','Riwayat'], ['distribusi','Jejak pemanfaatan.'],
];

async function capture(browser, width, height) {
    const context = await browser.newContext({viewport:{width,height},reducedMotion:'reduce'});
    try {
        const page = await context.newPage();
        const errors = [];
        page.on('pageerror', error=>errors.push(error.message));
        await page.goto(before);
        await page.locator('.a-main').waitFor();
        await page.screenshot({path:path.join(output,width+'-approved.png'),fullPage:true});
        await page.goto(demo);
        await page.locator('.a-main').waitFor();
        const metric = page.locator('[data-metric="5"]');
        await metric.click();
        await page.locator('#drawer[open]').waitFor();
        assert.match(await page.locator('#drawer').innerText(),/78,95%/);
        await page.keyboard.press('Escape');
        await page.locator('#drawer').waitFor({state:'hidden'});
        assert.ok(await metric.evaluate(button=>button===document.activeElement));
        const filters = await page.locator('.filters').elementHandle();
        await page.locator('select[name=lot]').selectOption('L05');
        assert.match(await page.locator('[data-stage="6"]').innerText(),/10 kg/);
        assert.ok(await page.locator('.filters').evaluate((el,previous)=>el===previous,filters));
        for(const [route,title] of screens){
            await page.goto(demo+'#'+route);
            await page.getByRole('heading',{name:title,exact:true}).first().waitFor();
            assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),route+' overflow');
            assert.equal(await page.locator('html').getAttribute('data-css-tokens'),'resolved');
            assert.ok(await page.locator('.mast img').evaluate(img=>img.complete&&img.naturalWidth>0));
            await page.screenshot({path:path.join(output,width+'-'+route.replaceAll('/','-')+'.png'),fullPage:true});
        }
        assert.deepEqual(errors,[]);
    } finally {
        await context.close();
    }
}
(async()=>{
    await fs.mkdir(output,{recursive:true});
    const browser = await chromium.launch(process.env.JT_CHROME_BINARY?{executablePath:process.env.JT_CHROME_BINARY}:{});
    try {
        for(const [width,height] of [[1920,1080],[1440,900],[768,1024],[390,844],[360,800]])await capture(browser,width,height);
    } finally {
        await browser.close();
    }
})().catch(error=>{console.error(error.message);process.exitCode=1;});
