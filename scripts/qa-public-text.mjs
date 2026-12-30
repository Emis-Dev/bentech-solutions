import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { onRequest } from '../functions/[[path]].js';
import views from './public-text.cjs';

const pages = await views.build();
const request = url => onRequest({
  request: new Request(url),
  env: { ASSETS: { fetch: url => new Response(new URL(url).pathname) } },
  next: () => { throw Error('Unrouted: ' + url); }
});
const apex = 'https://bentechsolutions.be/';
const preview = 'https://preview.bentech-solutions.pages.dev/';
const map = new Map(pages.map((page,i)=>[page.url, views.folders[i]]));
let links = 0, forms = 0;
for (const {url,markdown} of pages) {
  const folder = map.get(url);
  const path = folder ? folder + '/' : '';
  const html = readFileSync(path+'index.html','utf8');
  for (const match of markdown.matchAll(/\]\((https:[^)]+)\)/g)) {
    const target = new URL(match[1]);
    const local = map.get(target.origin + target.pathname);
    assert.notEqual(local, undefined, target.href);
    if (target.hash) assert.ok(readFileSync((local?local+'/':'')+'index.html','utf8').includes('id="'+target.hash.slice(1)+'"'), target.href);
    links++;
  }
  for (const file of new URL(url).pathname === '/' ? ['llms.txt','index.md'] : ['index.md']) {
    for (const address of [url + file, preview + path + file]) {
      const response = await request(address);
      assert.equal(response.status, 200);
      assert.equal(await response.text(), '/'+path+file);
      assert.equal(response.headers.get('x-robots-tag'),'noindex, follow');
      assert.equal(response.headers.get('content-type'), file === 'llms.txt'?'text/plain; charset=utf-8':'text/markdown; charset=utf-8');
    }
  }
  for (const match of html.matchAll(/<form[\s\S]*?<\/form>/g)) {
    assert.match(match[0],/method="post" data-handoff=/);
    assert.doesNotMatch(match[0],/onsubmit=|\saction=/i);
    assert.equal((match[0].match(/type="submit" disabled data-await-handoff/g)||[]).length,2);
    forms++;
  }
}
assert.equal(forms,7);
for (const address of ['assets/logos/LEESMIJ.md','scripts/secret.md','test/index.md','over-ons/llms.txt','solarplus/index.md','%69ndex.md','assets/logos/LEESMIJ%2emd']) assert.equal((await request(apex+address)).status,404, address);
assert.equal((await request('https://solarplus.bentechsolutions.be/over-ons/index.md')).status,404);
for (const [url,queries,conditions] of [
  [apex,['Hoe vraag ik een offerte aan bij BenTech?', 'offerte WhatsApp'],/Controleer uw bericht.*zelf op verzenden[\s\S]*tel:\+32486328645/],
  ['https://solarplus.bentechsolutions.be/',['Hoe vraag ik een offerte aan voor zonnepanelen?', 'zonnepanelen offerte prijs'],/dak, verbruik en wensen[\s\S]*zelf op verzenden[\s\S]*mailto:info@bentechsolutions.be/],
  [apex,['Hoe snel bent u ter plaatse bij een spoedgeval?', 'spoed Antwerpen 60 km'],/60 km rond Antwerpen.*haalbare timing.*telefonisch[\s\S]*tel:\+32486328645/]
]) {
  const {markdown} = pages.find(page => page.url === url);
  for (const query of queries) assert.ok(query.toLowerCase().replace('?','').split(' ').every(term=>markdown.toLowerCase().includes(term)),query);
  assert.match(markdown,conditions);
}
console.log('Public text OK:',pages.length,'pages,',links,'links,',forms,'guarded forms, six directories and preview routing.');
