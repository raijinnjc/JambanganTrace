const fs = require('node:fs/promises');
const path = require('node:path');
const {chromium} = require(process.env.JT_PLAYWRIGHT_MODULE || 'playwright');

const base = path.resolve('.runtime');
const sets = {
    'experience-desktop': ['intro','journey','spatial'].map(name=>['experience-qa','django-1440-'+name]),
    'experience-mobile': ['intro','journey','spatial'].map(name=>['experience-qa','offline-360-'+name]),
    'dashboard-desktop': [['interactive-qa','1440-approved'],['screenshots','1440-ringkasan']],
    'dashboard-mobile': [['interactive-qa','390-approved'],['screenshots','390-ringkasan']],
    'operations-desktop': ['masuk','material','material-detail','lot','neraca','mutu','rilis','keselamatan',
        'distribusi','pemakaian','koreksi','timeline'].map(name=>['screenshots','1440-'+name]),
    'operations-mobile': ['masuk','material','material-detail','lot','neraca','mutu','rilis','keselamatan',
        'distribusi','pemakaian','koreksi','timeline'].map(name=>['screenshots','390-'+name]),
};

async function run() {
    const browser = await chromium.launch();
    try {
        for(const [name,files] of Object.entries(sets)){
            const columns = files.length===2?2:3;
            const page = await browser.newPage({viewport:{width:columns*434,height:700}});
            try {
                const cards = await Promise.all(files.map(async ([directory,file])=>{
                    const png = await fs.readFile(path.join(base,directory,file+'.png'));
                    return '<figure><figcaption>'+file+'</figcaption><img src="data:image/png;base64,'+png.toString('base64')+'"></figure>';
                }));
                await page.setContent('<!doctype html><style>body{margin:10px;background:#141c16;color:#f2f5ee;font:14px system-ui}'+
                    'main{display:grid;grid-template-columns:repeat('+columns+',1fr);gap:8px}'+
                    'figure{margin:0;max-height:'+ (columns===2?740:350) +'px;overflow:hidden}'+
                    'img{display:block;width:100%;max-height:'+(columns===2?700:314)+'px;object-fit:cover;object-position:top}'+
                    'figcaption{padding:6px}</style><main>'+cards.join('')+'</main>');
                const image = await page.screenshot({type:'jpeg',quality:63,fullPage:true});
                await fs.writeFile(path.join(base,'interactive-qa',name+'.jpg'), image);
                if(process.env.JT_QA_INLINE_PREVIEW==='1'){
                    console.log('::group::Synthetic visual review · '+name);
                    const encoded = image.toString('base64');
                    for(let offset=0;offset<encoded.length;offset+=6000)console.log('QA_PREVIEW '+name+' '+encoded.slice(offset,offset+6000));
                    console.log('::endgroup::');
                }
            } finally {
                await page.close();
            }
        }
    } finally {
        await browser.close();
    }
}

run().catch(error=>{console.error(error.message);process.exitCode=1;});
