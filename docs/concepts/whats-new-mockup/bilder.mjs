// Retakes the pictures of this draft from the running showcase group:
//   npm run build && npm run seed:showcase -w server && npm run showcase -w server
// Needs playwright-core and an installed Edge. It is not a dependency of the app:
// copy this file to an empty folder, `npm i playwright-core sharp` there, then
//   node bilder.mjs <absolute path of this folder>/bilder
import { chromium } from 'playwright-core';
import sharp from 'sharp';

const ZIEL = process.argv[2];
if (!ZIEL) throw new Error('Usage: node bilder.mjs <target folder>');
const U='http://localhost:3055',b=await chromium.launch({channel:'msedge'}),w=ms=>new Promise(r=>setTimeout(r,ms));
const tab=t=>async p=>{await p.locator('.tabs button',{hasText:t}).first().click();await w(500)};
const bn=async p=>{await tab('Ausrüstung')(p);await p.getByText('Gesprungenes Silberamulett').first().click();await p.getByRole('button',{name:'Boni & Notiz'}).click();await p.evaluate(()=>document.activeElement?.blur())};
// name, user, url, action, element to centre the 16:9 crop on
const zu=async p=>{const k=p.getByText('«',{exact:true});if(await k.count())await k.first().click();await p.evaluate(()=>{scrollTo(0,0);document.activeElement?.blur()})};
const dlg=async p=>{const r=await p.locator('.dialog-panel').boundingBox();return{x:r.x+r.width/2,y:r.y}};
// name, user, url, action, viewport, clip [x,y,width] (16:9) or function
const L=[
['karte','nele','/karte',async p=>{await p.getByText('Birkenfurt').first().click();await w(900);await zu(p)},[1100,640],[230,50,850]],
['kalender','nele','/kalender',async p=>{await p.getByText('16',{exact:true}).first().click()},[960,700],[0,50,960]],
['begleiter','nele','/charakter/5',null,[1100,700],[0,50,900]],
['koerper','tom','/charakter/2',tab('Körper'),[1200,900],[0,'.koerper',930]],
['geheim','ravi','/charakter/3',bn,[1100,700],[-400,-20,800]],
['suche','ravi','/karte',async p=>{await p.keyboard.press('Control+k');await p.locator('.inv-suche-feld').fill('trank')},[1100,700],[-320,-20,640]],
['sl-karte','spielleiter','/karte',zu,[1200,760],[180,60,1000]],
['sl-geheim','spielleiter','/charakter/3',bn,[1100,900],[-400,-20,800]]];
const jobs=L.flatMap(l=>['light','dark'].map(m=>async()=>{const [n,u,url,fn,[vw,vh],cl]=l;const c=await b.newContext({viewport:{width:vw,height:vh},deviceScaleFactor:2,colorScheme:m});
 try{await c.request.post(U+'/api/login',{data:{username:u,password:'showcase'}});const p=await c.newPage();p.setDefaultTimeout(7000);await p.goto(U+url);await w(2600);await p.addStyleTag({content:'.feed-toggle,.dice-fab,[class*=chat-toggle]{visibility:hidden!important}*{caret-color:transparent!important}'});if(fn)await fn(p);await w(900);
 let [x,y,W]=cl;if(x<0){const d=await dlg(p);x=d.x+x;y=d.y+y}if(typeof y==='string'){const t=await p.locator('.tabs').first().boundingBox();y=t.y+t.height+6}
 const f=await p.screenshot({clip:{x:Math.max(0,x),y,width:W,height:Math.round(W*9/16)}});await sharp(f).resize(1520).webp({quality:82}).toFile(`${ZIEL}/${n}-${m==='dark'?'dunkel':'hell'}.webp`)}catch(e){console.log('FAIL',n,m,e.message.split('\n')[0])}await c.close()}));
while(jobs.length)await Promise.all(jobs.splice(0,4).map(f=>f()));await b.close();
