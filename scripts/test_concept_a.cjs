const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const file = fs.readFileSync(process.argv[2], 'utf8');

assert.doesNotMatch(file, /class="demo"|DATA SINTETIS/);
assert.match(file, /Menggunakan data sintetis/);
assert.match(file, /rel="icon" type="image\/svg\+xml" href="data:image/);
const actualSvg = fs.readFileSync('static/trace/brand/logo-horizontal.svg', 'utf8');
assert.ok(file.includes(Buffer.from(actualSvg).toString('base64')));
const css = file.match(/<style>([\s\S]*?)<\/style>/)[1];
const declarations = new Set([...css.matchAll(/(--[\w-]+)\s*:/g)].map(m => m[1]));
for (const [, key] of css.matchAll(/var\(\s*(--[\w-]+)\s*\)/g)) {
    assert.ok(declarations.has(key), key);
}
const callbacks = {}, drawerCallbacks = {};
const observation = { innerHTML: '' };
const stageNumbers = Array.from({length:8}, (_, n) => ({
    dataset:{stage:String(n)}, setAttribute(){}, querySelector(){return {set textContent(v){volumes[n]=v}}},
}));
const volumes = {};
const apiBusy = {textContent:''};
let mastheadWrites = 0, restored = 0;
const parts = {
    '#records':{replaceWith(){}}, '#indicators .ledger':{replaceWith(){}},
    '[data-observe]':observation, '.mast nav a':[], '.a-main':{
       querySelector: () => apiBusy, querySelectorAll: () => stageNumbers,
    },
};
for(const el of Object.values(parts))if(!Array.isArray(el)){el.dataset={};el.style={setProperty(){}};}
const app = {
    set innerHTML(value){ mastheadWrites++; this.markup=value; },
    querySelector: key => parts[key] ?? {dataset:{},style:{setProperty(){}}},
    querySelectorAll: key => key==='[data-stage]'?stageNumbers:[],
    addEventListener:(type,fn)=>{callbacks[type]=fn},
};
const drawer = {
    open:false, attrs:new Set(),
    showModal(){this.open=true}, close(){this.open=false},
    setAttribute(k){this.attrs.add(k)}, removeAttribute(k){this.attrs.delete(k)},hasAttribute(k){return this.attrs.has(k)},
    addEventListener(type,fn){drawerCallbacks[type]=fn}, contains(){return false}, querySelector(){return null},
};
const content={innerHTML:''};
const doc={
    documentElement:{dataset:{}},
    querySelector:key=>({'#app':app,'#drawer':drawer,'#drawer-content':content}[key]),
    createElement:()=>({content:{querySelector:()=>({})},innerHTML:''}),
};
const ctx=vm.createContext({
    document:doc,location:{hash:''},window:{addEventListener(){}},
    getComputedStyle:()=>({transform:'none',getPropertyValue:n=>declarations.has(n)?'1ms':''}),
    matchMedia:()=>({matches:true}), cancelAnimationFrame(){}, Intl,
});
const run=js=>vm.runInContext(js,ctx);
run(file.match(/<script>([\s\S]*?)<\/script>/)[1]);
assert.equal(doc.documentElement.dataset.cssTokens,'resolved');
assert.equal(mastheadWrites,1);
assert.deepEqual(JSON.parse(run('JSON.stringify(metrics().ratios)')),[[3,4],[1,4],[3,4],[2,3],[80,90],[60,76],[37,280],[null,60]]);
const event = dataset => ({target:{closest:()=>({dataset,isConnected:true,focus(){restored++}})}});
callbacks.click(event({stage:'5'}));
assert.match(observation.innerHTML,/76 kg/);
callbacks.click(event({metric:'5'}));
assert.equal(drawer.open,true);
assert.match(content.innerHTML,/78,95%/);
drawerCallbacks.cancel({preventDefault(){}});
assert.equal(drawer.open,false);
assert.equal(restored,1);
callbacks.change({target:{name:'lot',value:'L05'}});
assert.equal(mastheadWrites,1);
assert.equal(volumes[6],'10 kg');
callbacks.change({target:{name:'period',value:'feb'}});
assert.equal(mastheadWrites,1);
assert.equal(volumes[6],'0 kg');
console.log('Concept A: SVG bytes, CSS definitions, fixture oracle, stage selection, reduced-motion drawer and in-place filter verified.');

(async function interruptibleDrawer(){
    const animations=[];
    ctx.matchMedia=()=>({matches:false});
    ctx.requestAnimationFrame=fn=>{fn();return 1};
    drawer.animate=()=>{
        let resolve, reject;
        const finished=new Promise((done,fail)=>{resolve=done;reject=fail});
        const clip={finished,finish:resolve,cancel(){reject(new Error('cancelled'));}};
        animations.push(clip);
        return clip;
    };
    callbacks.click(event({metric:'5'}));
    animations.at(-1).finish();
    await Promise.resolve();
    drawerCallbacks.cancel({preventDefault(){}});
    assert.equal(drawer.open,true,'Drawer must remain mounted during exit');
    const interruptedExit=animations.at(-1);
    callbacks.click(event({metric:'0'}));
    interruptedExit.finish();
    animations.at(-1).finish();
    await Promise.resolve();
    assert.equal(drawer.open,true,'Interrupted exit must not close the replacement drawer');
    drawerCallbacks.cancel({preventDefault(){}});
    animations.at(-1).finish();
    await Promise.resolve();
    assert.equal(drawer.open,false,'Drawer closes after exit finishes');
    assert.equal(restored,2);
    console.log('Normal-motion drawer waits for exit, handles interruption, and restores focus.');
})().catch(error=>{console.error(error);process.exitCode=1;});
