import {readFile, mkdir, cp, rm, writeFile} from 'node:fs/promises';
import {Script} from 'node:vm';
import assert from 'node:assert/strict';

const read = name => readFile(new URL('../public/' + name, import.meta.url), 'utf8');
const [html, app, template, css] = await Promise.all(
  ['index.html','app.js','config.js','styles.css'].map(read)
);
const {SUPABASE_URL: url, SUPABASE_PUBLISHABLE_KEY: key} = process.env;
const settings = JSON.parse(template.replace(/^window\.BETTERCOUNTER_CONFIG\s*=\s*/, '').replace(/;\s*$/, ''));
if (url !== undefined || key !== undefined) {
  settings.SUPABASE_URL = url;
  settings.SUPABASE_KEY = key;
}
const {SUPABASE_URL, SUPABASE_KEY} = settings;
assert.match(SUPABASE_URL ?? '', /^https:\/\/[a-z0-9-]+\.supabase\.co$/, 'Set SUPABASE_URL');
assert.match(SUPABASE_KEY ?? '', /^sb_publishable_[a-zA-Z0-9_-]+$/, 'Set SUPABASE_PUBLISHABLE_KEY');
const config = 'window.BETTERCOUNTER_CONFIG = ' + JSON.stringify({SUPABASE_URL, SUPABASE_KEY}, null, 2) + ';\n';
new Script(app, {filename:'app.js'});
new Script(config, {filename:'config.js'});
const ids = [...html.matchAll(/\bid="([^"]+)"/g)].map(m => m[1]);
const targets = new Set(ids);
assert.equal(ids.length, targets.size, 'Duplicate HTML ID');
for (const [,id] of app.matchAll(/\$\('([\w-]+)'\)/g)) {
  assert(targets.has(id), 'Missing HTML element: ' + id);
}
const ui = new Set([...app.matchAll(/(\w+): \$\('/g)].map(m => m[1]));
for (const [,id] of app.matchAll(/\bels\.(\w+)/g)) {
  assert(ui.has(id), 'Missing UI binding: ' + id);
}
assert.match(html, /src="config\.js"/);
assert.match(html, /src="app\.js"/);
assert.match(html, /href="styles\.css"/);
assert.match(html, /integrity="sha384-[a-zA-Z0-9+/]{64}"/);
for(const source of [app, config, html, css]){
  assert(!/sb_secret_[A-Za-z0-9_-]{8,}|-----BEGIN (?:RSA )?PRIVATE KEY-----|eyJ[\w-]{15,}\.eyJ/.test(source), 'Unexpected credential in static output');
}
const folder = new URL('../dist/', import.meta.url);
await rm(folder, {recursive:true, force:true});
await mkdir(folder);
for (const name of ['index.html', 'app.js', 'styles.css', 'icon.png', 'preview.png']) {
  await cp(new URL('../public/' + name, import.meta.url), new URL(name, folder));
}
await writeFile(new URL('config.js', folder), config);
await cp(new URL('../LICENSE', import.meta.url), new URL('LICENSE.txt', folder));
console.log('BetterCounter: verified ' + targets.size + ' UI elements. Static output: dist/');
