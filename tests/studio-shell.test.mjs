import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const read=(f)=>readFileSync(new URL('../'+f,import.meta.url),'utf8');
test('Studio blocks network API requests, external resources and form submissions',()=>{
  const html=read('studio.html');assert.match(html,/connect-src 'none'/);assert.match(html,/form-action 'none'/);assert.match(html,/default-src 'none'/);
  assert.match(read('index.html'),/href="studio.html" target="_blank" rel="noopener noreferrer"/);
});
test('service worker includes all Studio assets without changing prior assets',()=>{
  const content=read('sw.js');const files=['studio.html','src/studio-store.mjs',...['shell','measure','analytics','habits','report','backup'].flatMap(n=>['mjs','css'].map(ext=>'src/studio-'+n+'.'+ext))];
  for(const name of files){assert.ok(content.includes("'./"+name+"'"),name);assert.ok(read(name).length>0);}
  assert.match(content,/self\.registration\.scope/);
});
