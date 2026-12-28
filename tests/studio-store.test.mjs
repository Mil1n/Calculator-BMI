import test from 'node:test';
import assert from 'node:assert/strict';
import {emptyState,validateState,parseStudio,copyLegacy,validDate,STUDIO_KEY} from '../src/studio-store.mjs';
const date='2026-02-28';
const fixture=()=>({...emptyState(),measurements:[{date,weightKg:70.01,waistCm:null,hipsCm:90,chestCm:null}],habits:[{id:'walk',name:' Walk ',createdOn:date}],checks:[{habitId:'walk',date,status:'done'}]});
test('canonical validation, copies input, null stays absent',()=>{
  const orig=fixture();const saved=validateState(orig,date);
  assert.equal(saved.habits[0].name,'Walk');assert.equal(saved.measurements[0].waistCm,null);
  assert.notEqual(saved,orig);assert.deepEqual(parseStudio(JSON.stringify(saved),date),saved);
});
test('bad dates, future, duplicates, unknown records rejected',()=>{
  assert.equal(validDate('2026-02-29',date),false);
  assert.equal(validDate('2024-02-29',date),true);
  const orig=fixture();orig.measurements.push({...orig.measurements[0]});
  assert.throws(()=>validateState(orig,date));
  assert.throws(()=>validateState({...fixture(),extra:'secret'},date));
  const future=fixture();future.checks[0].date='2026-03-01';assert.throws(()=>validateState(future,date));
  const bad=fixture();bad.checks[0].habitId='missing';assert.throws(()=>validateState(bad,date));
  const invalid=fixture();invalid.measurements[0].weightKg=NaN;assert.throws(()=>validateState(invalid,date));
});
test('legacy imports only needed keys with recalculated BMI and do not write source',()=>{
  const data={'bmi-calculator-history':JSON.stringify([{id:'abc',createdAt:'2026-02-01T10:00:00Z',height:175,weight:69,bmi:999,isChildOrTeen:true,gender:'secret'},{id:'invalid',createdAt:'bad'}]),
    'bmi-wellness-journal-v1':JSON.stringify([{date:'2026-02-01',sleep:null,mood:'okay',note:'fixture'}]),[STUDIO_KEY]:'sentinel'};
  const before=JSON.stringify(data);let reads=[];
  const result=copyLegacy({getItem(k){reads.push(k);return data[k]}},date);
  assert.equal(result.legacy.history[0].bmi,22.5);assert.equal(result.legacy.history[0].isChildOrTeen,true);
  assert.equal(result.legacy.history[0].gender,undefined);assert.equal(result.skipped,1);
  assert.deepEqual(reads,['bmi-calculator-history','bmi-wellness-journal-v1']);
  assert.equal(JSON.stringify(data),before);
  assert.equal(result.legacy.diary[0].sleep,null);
});
