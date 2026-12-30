// Read only the allowlisted public pages. No scripts, browsing or remote assets.
const path = require('node:path');
const assert = require('node:assert/strict');
const playwright = require.resolve('playwright', { paths: [
  __dirname, path.join(require('node:os').homedir(), '.cache/codex-runtimes/codex-primary-runtime/dependencies/node')
] });

async function extract(pages) {
  const browser = await require(playwright).chromium.launch({channel: 'msedge', headless: true});
  try {
    const page = await browser.newPage({ javaScriptEnabled: false, serviceWorkers: 'block' });
    await page.route('**/*', route => route.abort());
    return await page.evaluate(pages => pages.map(({html, url}) => {
      const doc = new DOMParser().parseFromString(html, 'text/html');
      const main = doc.querySelector('main');
      if (!main || doc.querySelector('link[rel=canonical]')?.getAttribute('href') !== url ||
          /noindex/i.test(doc.querySelector('meta[name=robots]')?.content || '')) throw Error('Not a public page: ' + url);
      main.querySelectorAll('script,style,svg,noscript,dialog,template,form,input,button,select,textarea,nav,iframe,[hidden],[aria-hidden=true],#reviews,.hero-review-showcase,[data-review-carousel],.review-card').forEach(node => node.remove());
      const plain = text => text.replace(/\s+/gu, ' ').trim().replace(/([\\\[\]*`])/g, '\\$1');
      function render(node) {
        if (node.nodeType === 3) return node.nodeValue.replace(/\s+/gu, ' ').replace(/([\\\[\]*`])/g, '\\$1');
        if (node.nodeType !== 1) return '';
        const tag = node.localName;
        if (tag === 'br') return ' ';
        const inner = [...node.childNodes].map((child, i, nodes) =>
          (i && child.nodeType === 1 && nodes[i-1].nodeType === 1 ? ' ' : '') + render(child)
        ).join('');
        const value = inner.trim();
        if (!value) return '';
        if (tag === 'a') {
          const href = node.getAttribute('href');
          if (!href) return value;
          const link = new URL(href, url);
          const safe = /^https:\/\/(?:(?:laadplus|solarplus|batteryplus|klimaatplus|serviceplus)\.)?bentechsolutions\.be$/.test(link.origin) ||
            ['tel:+32486328645','mailto:info@bentechsolutions.be','https://wa.me/32486328645'].includes(link.href);
          if (link.search && !(link.origin === 'https://bentechsolutions.be' && link.pathname === '/' && link.search === '?dienst=Volledige%20elektriciteitsinstallatie')) link.search = '';
          if (!safe || link.username || link.password || /[()<>]/.test(link.href)) return value;
          const label = value.replace(/^#{1,6} /gm,'').replace(/\s+/g,' ');
          const anchor = '[' + label + '](' + link.href + ')';
          return node.querySelector('h2,h3,h4') ? '\n\n' + anchor + '\n\n' : anchor;
        }
        if (/^h[1-6]$/.test(tag) || tag === 'summary') return '\n\n' + '#'.repeat(tag === 'summary' ? 3 : Number(tag[1])) + ' ' + value + '\n\n';
        if (tag === 'li') return '\n- ' + value.replace(/\s+/g,' ') + '\n';
        if (tag === 'dt') return '\n' + value + ' ';
        if (tag === 'dd') return value + '\n';
        if (/^(p|article|section|div|ul|ol|details|header|figure|blockquote)$/.test(tag)) return '\n\n' + value + '\n\n';
        return inner;
      }
      const title = plain(doc.title);
      const body = render(main).replace(/[ \t]+/g,' ').replace(/[ \t]*\n[ \t]*/g,'\n').replace(/\n{3,}/g,'\n\n').trim();
      const markdown = '[Bron · ' + title + '](' + url + ')\n\n' + body + '\n';
      return {url, title, markdown};
    }), pages);
  } finally { await browser.close(); }
}

function directory(title, intro, pages) {
  return '# ' + title + '\n\n> ' + intro + '\n\n## Pagina’s\n\n' +
    pages.map(({url, title}) => '- [' + title + '](' + url + 'index.md) · [Webpagina](' + url + ')').join('\n') + '\n';
}

const fs = require('node:fs');
const root = path.resolve(__dirname, '..');
const brands = ['solarplus','laadplus','batteryplus','klimaatplus','serviceplus'];
const folders = ['','elektrische-installaties','over-ons', ...brands];
const domain = 'bentechsolutions.be';
const publicURL = folder => brands.includes(folder) ? 'https://' + folder + '.' + domain + '/' :
  'https://' + domain + '/' + (folder ? folder + '/' : '');
function output(folder, file, content, write) {
  const name = path.join(root,folder,file);
  if (write) fs.writeFileSync(name,content);
  else assert.ok(fs.readFileSync(name,'utf8').replace(/\r\n/g,'\n') === content, 'Refresh with node scripts/public-text.cjs --write: '+name);
}
async function build(write = false) {
  const pages = await extract(folders.map(folder => {
    const html = fs.readFileSync(path.join(root,folder,'index.html'),'utf8');
    const url = publicURL(folder);
    assert.ok(html.includes('type="text/markdown" href="'+url+'index.md"'));
    assert.ok(html.includes('href="'+new URL(url).origin+'/llms.txt"'));
    return {html,url};
  }));
  for (const [i,page] of pages.entries()) {
    const folder = folders[i];
    assert.match(page.markdown, /^# .+/m,folder);
    assert.doesNotMatch(page.markdown, /pages\.dev|[?&](?:body|text|utm_|email|name)=|broncontrole|Google-reviews|formspree|<script|<input|<form/i,folder);
    if (!folder || brands.includes(folder)) {
      assert.match(page.markdown,/Controleer uw bericht en druk in die app zelf op verzenden/, folder);
      for (const href of ['tel:+32486328645','mailto:info@bentechsolutions.be']) assert.ok(page.markdown.includes(']('+href+')'), folder);
    }
    output(folder,'index.md',page.markdown,write);
    if (!folder || brands.includes(folder)) {
      const intro = 'Voor een aanvraag via WhatsApp of e-mail moet u het bericht nog zelf verzenden. De webpagina vermeldt ook het telefoonnummer.';
      const index = directory(folder ? page.title : 'BenTech Solutions',intro, folder ? [page] : pages);
      output(folder,'llms.txt',index,write);
    }
  }
  return pages;
}
module.exports = {build, brands, folders};
if (require.main === module) build(process.argv[2] === '--write').catch(err=>{console.error(err.message); process.exitCode = 1;});
