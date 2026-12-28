import test from 'node:test';
import assert from 'node:assert/strict';
import { reportRange, validateReportRange, buildPeriodReport, createPdfPage } from '../src/studio-report.mjs';

const today='2026-12-28';
const sample=(date,weightKg=null,waistCm=null,hipsCm=null,chestCm=null)=>({date,weightKg,waistCm,hipsCm,chestCm});
const stamp=(day)=>new Date(2026,11,day,12).toISOString();

test('inclusive calendar presets, custom range, leap-year boundary, invalid or future periods rejected',()=>{
  assert.deepEqual(reportRange(today,7),{from:'2026-12-22',to:today,days:7});
  assert.deepEqual(reportRange('2024-03-02',7),{from:'2024-02-25',to:'2024-03-02',days:7});
  assert.equal(reportRange(today,90).days,90);
  assert.deepEqual(validateReportRange('2026-12-25','2026-12-25',today),{from:'2026-12-25',to:'2026-12-25',days:1});
  for(const [from,to] of [['2026-02-30',today],['2026-12-29','2026-12-29'],['2026-12-25','2026-12-24'],['2026-01-01',today],['',today]]) assert.throws(()=>validateReportRange(from,to,today));
  assert.throws(()=>reportRange(today,31));
});

test('actual measurement samples only, separate per-field means/deltas, habit statuses and diary aggregated without identifiers',()=>{
  const state={measurements:[sample('2026-12-21',80,90),sample('2026-12-22',90,100),sample('2026-12-25',92,null,110),sample('2026-12-28',null,102),sample('2026-12-29',95)],
    habits:[{id:'secret-habit-a',name:'Private habit text',createdOn:'2026-12-20'},{id:'secret-habit-b',name:'Another secret name',createdOn:'2026-12-27'}],
    checks:[
      {habitId:'secret-habit-a',date:'2026-12-22',status:'done'},{habitId:'secret-habit-a',date:'2026-12-23',status:'skipped'},
      {habitId:'secret-habit-a',date:'2026-12-28',status:'done'},{habitId:'secret-habit-b',date:'2026-12-27',status:'done'},
      {habitId:'secret-habit-b',date:'2026-12-26',status:'done'},{habitId:'unknown',date:'2026-12-28',status:'done'}
    ]};
  const legacy={history:[
    {id:'private-bmi-1',createdAt:stamp(22),isChildOrTeen:false,bmi:25},
    {id:'private-bmi-2',createdAt:stamp(25),isChildOrTeen:true,bmi:18},
    {id:'private-bmi-3',createdAt:stamp(28),isChildOrTeen:null,bmi:20},
    {id:'private-bmi-4',createdAt:stamp(21),isChildOrTeen:false,bmi:23}
  ],diary:[
    {date:'2026-12-22',mood:'good',sleep:0,note:'Sensitive diary note'},
    {date:'2026-12-25',mood:'okay',sleep:null,note:'Private diary'},
    {date:'2026-12-28',mood:'low',sleep:8,note:'Another diary note'},
    {date:'2026-12-21',mood:'good',sleep:9,note:'Before period'}
  ]};
  const original=JSON.stringify({state,legacy}),r=buildPeriodReport(state,legacy,reportRange(today,7),today);
  assert.equal(r.measured,3);
  assert.deepEqual([r.metrics.weightKg.count,r.metrics.weightKg.mean,r.metrics.weightKg.firstLast],[2,91,2]);
  assert.deepEqual([r.metrics.waistCm.count,r.metrics.waistCm.mean,r.metrics.waistCm.firstLast],[2,101,2]);
  assert.deepEqual([r.metrics.hipsCm.count,r.metrics.hipsCm.mean,r.metrics.hipsCm.firstLast],[1,110,null]);
  assert.deepEqual([r.metrics.chestCm.count,r.metrics.chestCm.mean,r.metrics.chestCm.firstLast],[0,null,null]);
  assert.deepEqual(r.habits,{count:2,done:3,skipped:1,unrecorded:5,eligible:9});
  assert.deepEqual(r.diary,{days:3,mood:{good:1,okay:1,low:1},moodCount:3,sleepCount:2,sleepMean:4});
  assert.deepEqual(r.bmiCounts,{adult:1,child:1,unknown:1});
  assert.doesNotMatch(JSON.stringify(r),/secret-habit|Private habit text|Sensitive diary note|private-bmi|Another secret name/);
  assert.equal(JSON.stringify({state,legacy}),original);
});

test('empty data and nulls stay explicit rather than inventing measurements or sleep',()=>{
  const r=buildPeriodReport({measurements:[sample(today)],habits:[],checks:[]},{history:[],diary:[{date:today,mood:'okay',sleep:null,note:'secret'}]},reportRange(today,7),today);
  assert.equal(r.measured,0);assert.ok(Object.values(r.metrics).every(m=>m.count===0&&m.mean===null&&m.firstLast===null));
  assert.equal(r.diary.sleepMean,null);assert.equal(r.diary.sleepCount,0);
  assert.equal(r.habits.eligible,0);assert.deepEqual(r.bmiCounts,{adult:0,child:0,unknown:0});
  assert.doesNotMatch(JSON.stringify(r),/secret/);
});

test('PDF wrapper has correct binary byte offsets, image stream length, A4 media box and bounded input',async()=>{
  // Synthetic JPEG-like byte payload exercises exact stream and xref offsets;
  // the browser integration verifies a real canvas JPEG/PDF.
  const bytes=new Uint8Array([0xff,0xd8,0x80,0xff,0x00,0xd9,0xff,0xd9]);
  const image=new Blob([bytes],{type:'image/jpeg'});
  const pdf=createPdfPage(image,1785,2526);
  assert.equal(pdf.type,'application/pdf');
  const buffer=Buffer.from(await pdf.arrayBuffer()),raw=buffer.toString('latin1');
  assert.match(raw,/^%PDF-1\.4/);assert.match(raw,/\/MediaBox \[0 0 595 842\]/);
  assert.match(raw,/\/Subtype \/Image/);assert.match(raw,/\/Length 8 >>\nstream/);
  assert.ok(buffer.indexOf(Buffer.from(bytes))>=0);
  const xref=Number(raw.match(/startxref\n(\d+)/)[1]);assert.equal(raw.slice(xref,xref+4),'xref');
  const matches=[...raw.slice(xref).matchAll(/^(\d{10}) 00000 n $/gm)];
  assert.equal(matches.length,5);
  for(const [i,m] of matches.entries())assert.equal(raw.slice(Number(m[1]),Number(m[1])+7),String(i+1)+' 0 obj');
  assert.match(raw,/%%EOF\n$/);
  assert.throws(()=>createPdfPage(new Blob(['x'],{type:'text/plain'}),10,10));
  assert.throws(()=>createPdfPage(image,3000,3500));
});
