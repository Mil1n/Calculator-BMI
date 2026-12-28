import test from 'node:test';
import assert from 'node:assert/strict';
import {webcrypto} from 'node:crypto';
import {validateState,emptyState} from '../src/studio-store.mjs';
import {ARCHIVE_LIMIT,BACKUP_ITERATIONS,BACKUP_HEADER_SIZE,archiveCounts,canUseLocalBackup,parseBackupEnvelope,encryptBackup,decryptBackup,mountBackup} from '../src/studio-backup.mjs';

const date='2026-01-01', today='2026-01-02';
const fixture=()=>({
  version:1,
  measurements:[{date,weightKg:70,waistCm:80,hipsCm:null,chestCm:95}],
  habits:[{id:'h-fixture',name:'Synthetic habit',createdOn:date}],
  checks:[{habitId:'h-fixture',date,status:'done'}],
  legacy:{
    history:[{id:'fixture',createdAt:'2026-01-01T10:00:00Z',height:170,weight:70,bmi:24.2,isChildOrTeen:null}],
    diary:[{date,mood:'okay',sleep:8,note:'Synthetic diary — not a real record'}]
  }
});
const validate=value=>validateState(value,today);
const phrase='synthetic backup phrase 2026';
const opts={cryptoImpl:webcrypto};

test('exact secure top-level loopback gate, denies nested MIL1N OS and query',()=>{
  const ok=url=>canUseLocalBackup(new URL(url),true,true);
  for(const url of ['http://127.0.0.1:4173/studio.html','http://localhost/studio.html','http://[::1]:4173/studio.html','https://localhost/Calculator-BMI/studio.html'])assert.equal(ok(url),true,url);
  for(const url of ['https://mil1n.github.io/apps/bmi/studio.html','http://localhost.evil/studio.html','http://127.0.0.2/studio.html','http://localhost/apps/bmi/studio.html','http://localhost/index.html','http://localhost/studio.html?q=1','file:///studio.html'])assert.equal(ok(url),false,url);
  assert.equal(canUseLocalBackup(new URL('http://localhost/studio.html'),true,false),false);
  assert.equal(canUseLocalBackup(new URL('http://localhost/studio.html'),false,true),false);
});
test('binary encrypted roundtrip actual Studio validator; optional legacy defaults excluded',async()=>{
  const state=fixture(),enc=await encryptBackup(state,phrase,validate,opts);
  assert.ok(enc instanceof Uint8Array);
  assert.equal(Buffer.from(enc).includes(Buffer.from('Synthetic habit')),false);
  assert.equal(Buffer.from(enc).includes(Buffer.from('Synthetic diary')),false);
  const meta=parseBackupEnvelope(enc);
  assert.equal(meta.header.length,BACKUP_HEADER_SIZE);
  assert.equal(new DataView(meta.header.buffer).getUint32(12),BACKUP_ITERATIONS);
  assert.equal(meta.salt.length,16);assert.equal(meta.iv.length,12);
  const imported=await decryptBackup(enc,phrase,validate,opts);
  assert.equal(imported.includeLegacy,false);
  assert.deepEqual(imported.counts,{measurements:1,habits:1,checks:1,history:0,diary:0});
  assert.deepEqual(imported.state,validate({...state,legacy:{history:[],diary:[]}}));
  assert.equal(state.legacy.history.length,1); // source state untouched
});
test('explicit legacy inclusion, random salt/IV and independent encrypted bytes',async()=>{
  const state=fixture(),include={...opts,includeLegacy:true};
  const [a,b]=await Promise.all([encryptBackup(state,phrase,validate,include),encryptBackup(state,phrase,validate,include)]);
  const x=parseBackupEnvelope(a),y=parseBackupEnvelope(b);
  assert.notDeepEqual(x.salt,y.salt);assert.notDeepEqual(x.iv,y.iv);assert.notDeepEqual(x.ciphertext,y.ciphertext);
  const imported=await decryptBackup(a,phrase,validate,opts);
  assert.equal(imported.includeLegacy,true);assert.deepEqual(imported.state,validate(state));
  assert.deepEqual(imported.counts,archiveCounts(validate(state)));
});
test('wrong phrase or tampered authenticated header/cipher/tag fails before state validation',async()=>{
  const enc=await encryptBackup(fixture(),phrase,validate,opts);
  let calls=0;
  const forbidden=()=>{calls++;return emptyState();};
  await assert.rejects(decryptBackup(enc,'different valid phrase',forbidden,opts),/authentication-failed/);
  for(const i of [16,32,BACKUP_HEADER_SIZE,enc.length-1]){
    const changed=enc.slice();changed[i]^=1;
    await assert.rejects(decryptBackup(changed,phrase,forbidden,opts),/authentication-failed/);
  }
  for(const i of [0,8,9,10,11,12,44]){
    const changed=enc.slice();changed[i]^=1;
    await assert.rejects(decryptBackup(changed,phrase,forbidden,opts),/invalid-archive/);
  }
  assert.equal(calls,0);
});
test('strict bounds and malformed state rejected; validator required before export and after decrypt',async()=>{
  const state=fixture();state.measurements[0].weightKg=-10;
  await assert.rejects(encryptBackup(state,phrase,validate,opts),/invalid-state/);
  await assert.rejects(encryptBackup(fixture(),'short',validate,opts),/passphrase/);
  await assert.rejects(encryptBackup(fixture(),' '.repeat(12),validate,opts),/passphrase/);
  assert.throws(()=>parseBackupEnvelope(new Uint8Array(20)),/invalid-archive/);
  assert.throws(()=>parseBackupEnvelope(new Uint8Array(ARCHIVE_LIMIT+100)),/invalid-archive/);
  const enc=await encryptBackup(fixture(),phrase,validate,opts);
  assert.throws(()=>parseBackupEnvelope(enc.slice(0,-1)),/invalid-archive/);
  let calls=0;
  await assert.rejects(decryptBackup(enc,phrase,()=>{calls++;throw Error('rejected');},opts),/invalid-state/);
  assert.equal(calls,1);
});
test('hosted mount never accesses state or renders inputs',()=>{
  class Node {
    constructor(tag){this.tagName=tag;this.children=[];this.textContent='';}
    append(...nodes){this.children.push(...nodes);}
    setAttribute(){}
    remove(){}
  }
  const doc={createElement:tag=>new Node(tag)};
  for(const lang of ['ru','en']){
    const root=new Node('root');root.ownerDocument=doc;
    const controller=mountBackup(root,{lang,getState(){throw Error('unexpected state read');}});
    const all=node=>[node,...node.children.flatMap(all)];
    assert.equal(all(root).filter(node=>node.tagName==='input').length,0);
    assert.ok(all(root).some(node=>node.textContent.includes('127.0.0.1:4173/studio.html')));
    controller.update();controller.clear();controller.destroy();
  }
});
test('mounted local import previews counts without writing, replaces only on confirmation and cancels stale operation',async()=>{
  class Node{
    constructor(tag){this.tagName=tag;this.children=[];this.handlers={};this.textContent='';this.value='';this.hidden=false;this.checked=false;}
    append(...nodes){this.children.push(...nodes);}
    replaceChildren(...nodes){this.children=nodes;}
    addEventListener(name,fn){this.handlers[name]=fn;}
    setAttribute(name,val){this[name]=val;}
    remove(){}
  }
  const globalValues={location:new URL('http://127.0.0.1:4173/studio.html'),isSecureContext:true,self:{},top:null,confirm:()=>true};
  globalValues.top=globalValues.self;
  const descriptors=new Map(Object.keys(globalValues).map(key=>[key,Object.getOwnPropertyDescriptor(globalThis,key)]));
  for(const [key,value] of Object.entries(globalValues))Object.defineProperty(globalThis,key,{configurable:true,value});
  try {
    let writes=0,state=emptyState();
    const root=new Node('root');root.ownerDocument={createElement:tag=>new Node(tag)};
    const mounted=mountBackup(root,{lang:'en',getState:()=>state,validateState:validate,setState:next=>{writes++;state=next;}});
    const all=node=>[node,...node.children.flatMap(all)];
    const nodes=()=>all(root);
    const forms=nodes().filter(n=>n.tagName==='form');
    const importForm=forms[1];
    const file=all(importForm).find(n=>n.type==='file'),pass=all(importForm).find(n=>n.type==='password');
    const replace=nodes().find(n=>n.textContent==='Replace Body Studio data');
    const data=await encryptBackup(fixture(),phrase,validate,{...opts,includeLegacy:true});
    const buffer=data.buffer.slice(data.byteOffset,data.byteOffset+data.byteLength);
    file.files=[{size:data.length,arrayBuffer:async()=>buffer.slice(0)}];pass.value=phrase;
    await importForm.handlers.submit({preventDefault(){}});
    assert.equal(writes,0);assert.equal(replace.disabled,false);
    assert.ok(nodes().some(n=>n.textContent==='Verified archive'));
    replace.handlers.click();
    assert.equal(writes,1);assert.deepEqual(state,validate(fixture()));
    assert.equal(replace.disabled,true);
    // Pause the synthetic read, clear immediately, then finish the stale task.
    let resolveRead;
    file.files=[{size:data.length,arrayBuffer:()=>new Promise(resolve=>{resolveRead=resolve;})}];pass.value=phrase;
    const pending=importForm.handlers.submit({preventDefault(){}});
    mounted.clear();resolveRead(buffer.slice(0));await pending;
    assert.equal(writes,1);assert.equal(replace.disabled,true);
    assert.equal(pass.value,'');
    mounted.destroy();
  }finally{for(const [key,descriptor] of descriptors){if(descriptor)Object.defineProperty(globalThis,key,descriptor);else delete globalThis[key];}}
});
