const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const {pathToFileURL} = require('node:url');
const {chromium} = require(process.env.JT_PLAYWRIGHT_MODULE || 'playwright');

const before = path.resolve('demo/concept-a-approved.html');
const after = process.argv[2];
assert.ok(after, 'Provide the refined Concept A HTML path');
const out = path.resolve('.runtime/concept-a-qa');
const viewportSizes = [[1920,1080],[1440,900],[768,1024],[390,844],[360,800]];

async function test(){
 await fs.mkdir(out,{recursive:true});
 const browser=await chromium.launch(process.env.JT_CHROME_BINARY?{executablePath:process.env.JT_CHROME_BINARY}:{});
 try{
  for(const [width,height] of viewportSizes){
   const viewport={width,height};
   const context=await browser.newContext({viewport,reducedMotion:'reduce'});
   try{
    const page=await context.newPage(), errors=[];
    page.on('pageerror',e=>errors.push(e.message));
    await page.goto(pathToFileURL(before).href);
    await page.locator('.a-main').waitFor();
    await page.screenshot({path:path.join(out,`before-${width}.png`),fullPage:true});
    await page.goto(pathToFileURL(path.resolve(after)).href);
    await page.locator('.a-main').waitFor();
    assert.equal(await page.locator('html').getAttribute('data-css-tokens'),'resolved');
    assert.equal(await page.locator('.mast .demo').count(),0);
    assert.ok(await page.locator('.mast img').evaluate(img=>img.complete&&img.naturalWidth>0));
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
    await page.screenshot({path:path.join(out,`after-${width}.png`),fullPage:true});
    const trigger=page.locator('[data-metric="5"]');
    await trigger.click();
    await page.locator('#drawer[open]').waitFor();
    assert.match(await page.locator('#drawer').innerText(),/78,95%/);
    await page.screenshot({path:path.join(out,`drawer-${width}.png`)});
    await page.keyboard.press('Escape');
    assert.ok(await trigger.evaluate(el=>el===document.activeElement),'Drawer returns focus');
    const controls=page.locator('.filters'), previous=await controls.elementHandle();
    await page.locator('select[name=lot]').selectOption('L05');
    assert.match(await page.locator('[data-stage="6"]').innerText(),/10 kg/);
    assert.ok(await controls.evaluate((el,old)=>el===old,previous),'Filter controls stay connected');
    await page.locator('select[name=period]').selectOption('feb');
    assert.match(await page.locator('#records').innerText(),/Tidak ada rekaman/);
    assert.deepEqual(errors,[]);
   }finally{await context.close();}
  }
  const video=await browser.newContext({viewport:{width:1440,height:900},recordVideo:{dir:out,size:{width:1440,height:900}}});
  try{
   const page=await video.newPage();
   await page.goto(pathToFileURL(path.resolve(after)).href);
   await page.locator('[data-stage="5"]').click();
   await page.locator('[data-metric="5"]').click();
   await page.locator('#drawer[open] button').click();
   await page.locator('#drawer[open]').waitFor({state:'hidden'});
   await page.locator('select[name=period]').selectOption('feb');
   await page.locator('.mast a[href="#records"]').click();
  }finally{await video.close();}
 }finally{await browser.close();}
}

test().catch(error=>{console.error(error.message);process.exitCode=1;});
