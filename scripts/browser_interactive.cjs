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
    ['distribusi/K01','Pengiriman dan Pemakaian'],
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
        await page.goto(demo+'#ringkasan');
        await page.locator('.a-main').waitFor();
        const metric = page.locator('[data-metric="5"]');
        await metric.click();
        await page.locator('#drawer[open]').waitFor();
        assert.match(await page.locator('#drawer').innerText(),/78,95%/);
        await page.keyboard.press('Escape');
        await page.locator('#drawer').waitFor({state:'hidden'});
        assert.ok(await metric.evaluate(button=>button===document.activeElement));
        const filters = await page.locator('.filters').elementHandle();
        await page.locator('#app select[name=lot]').selectOption('L05');
        assert.match(await page.locator('[data-stage="6"]').innerText(),/10 kg/);
        assert.ok(await page.locator('.filters').evaluate((el,previous)=>el===previous,filters));
        for(const [route,title] of screens){
            await page.goto(demo+'#'+route);
            await page.getByRole('heading',{name:title,exact:true}).first().waitFor();
            assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),route+' overflow');
            assert.equal(await page.locator('html').getAttribute('data-css-tokens'),'resolved');
            assert.ok(await page.locator('#app .mast img').evaluate(img=>img.complete&&img.naturalWidth>0));
            await page.screenshot({path:path.join(output,width+'-'+route.replaceAll('/','-')+'.png'),fullPage:true});
        }
        assert.deepEqual(errors,[]);
    } finally {
        await context.close();
    }
}
async function recordWorkflow(browser) {
    const context = await browser.newContext({
        viewport:{width:1440,height:900},recordVideo:{dir:output,size:{width:1440,height:900}},
    });
    const page = await context.newPage();
    const video = page.video();
    const go = async route => {
        await page.goto(demo+'#'+route);
        await page.locator('#app main h1').waitFor();
    };
    const submit = async (command, fields={}) => {
        const form = page.locator('form[data-demo-command="'+command+'"]');
        await form.waitFor();
        for(const [name, value] of Object.entries(fields)){
            const field = form.locator('[name="'+name+'"]');
            if(await field.evaluate(el=>el.tagName==='SELECT'))await field.selectOption(value);
            else await field.fill(value);
        }
        await form.getByRole('button').click();
        // Give viewers time to read the new state in the recording.
        await page.waitForTimeout(320);
    };
    const signIn = async alias => {
        await page.getByRole('link',{name:'Masuk simulasi'}).click();
        await submit('login',{alias});
        await page.locator('.a-main').waitFor();
    };
    try {
        await page.goto(demo+'#ringkasan');
        await page.locator('[data-stage="5"]').click();
        await page.locator('[data-metric="5"]').click();
        await page.locator('#drawer[open]').waitFor();
        await page.waitForTimeout(420);
        await page.getByRole('button',{name:'Tutup'}).click();
        await page.locator('#drawer').waitFor({state:'hidden'});
        await page.locator('#app select[name=lot]').selectOption('L05');
        await signIn('TER');
        await page.getByRole('link',{name:'Material',exact:true}).click();
        await submit('material-save',{group:'Eksternal',source:'LAT',gross:'50',accepted:'50'});
        await submit('material-post');
        await go('material');
        await submit('material-save',{group:'Fraksi',parent:'M-LAT-1',gross:'50',accepted:'50'});
        await submit('material-post');
        await signIn('OLH');
        await page.getByRole('link',{name:'Lot',exact:true}).click();
        await submit('lot-create');
        await submit('lot-start',{material:'M-LAT-2',amount:'50'});
        await submit('lot-close',{compost:'20',residue:'10',loss:'19'});
        await page.getByText('Rekonsiliasi tertunda',{exact:true}).first().waitFor();
        await submit('lot-close',{compost:'20',residue:'10',loss:'20'});
        await signIn('MUT');
        await go('lot/L-LAT-01/mutu');
        await submit('quality',{result:'pass',evidence:'demo'});
        await signIn('OLH');
        await go('lot/L-LAT-01/rilis');
        await submit('request-release',{reason:'Catatan latihan.'});
        await signIn('LEP');
        await go('lot/L-LAT-01/rilis');
        await submit('approve-release',{reason:'Catatan latihan.'});
        await signIn('DIS');
        await page.getByRole('link',{name:'Distribusi dan Pemakaian'}).click();
        await submit('dispatch',{amount:'20',evidence:'demo'});
        await submit('receipt',{amount:'16',evidence:'demo'});
        await signIn('VER A');
        await go('distribusi');
        await submit('claim',{receipt:'0',amount:'10',date:'2026-01-20',evidence:'demo'});
        await submit('claim-submit');
        await signIn('VER B');
        await go('distribusi');
        await submit('claim-decide',{decision:'verify'});
        await page.getByRole('row').filter({hasText:'P-LAT-1'}).getByText('Terverifikasi',{exact:true}).waitFor();
        await go('lot/L-LAT-01/riwayat');
        await page.getByText('Klaim P-LAT-1 · Terverifikasi',{exact:true}).waitFor();
        await page.screenshot({path:path.join(output,'1440-simulation-timeline.png'),fullPage:true});
        await page.waitForTimeout(650);
    } finally {
        await context.close();
    }
    await video.saveAs(path.join(output,'Workflow demonstration.webm'));
    await fs.unlink(await video.path());
}

(async()=>{
    await fs.mkdir(output,{recursive:true});
    const browser = await chromium.launch(process.env.JT_CHROME_BINARY?{executablePath:process.env.JT_CHROME_BINARY}:{});
    try {
        for(const [width,height] of [[1920,1080],[1440,900],[768,1024],[390,844],[360,800]])await capture(browser,width,height);
        await recordWorkflow(browser);
    } finally {
        await browser.close();
    }
})().catch(error=>{console.error(error.message);process.exitCode=1;});
