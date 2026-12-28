import {test} from 'node:test';
import assert from 'node:assert/strict';
import {isCalendarDay,shiftCalendarDay,dayDistance,periodRanges,summarizeMetric,summarizeDiary,summarizeHabits,buildAnalytics,convertMetric} from '../src/studio-analytics.mjs';
const range=periodRanges('2026-12-28',7).current;
const row=(date,weightKg=null,waistCm=null)=>({date,weightKg,waistCm,hipsCm:null,chestCm:null});
test('equal inclusive calendar periods, leap day and DST boundaries are date-only',()=>{
 assert.deepEqual(periodRanges('2026-12-28',7),{current:{from:'2026-12-22',to:'2026-12-28'},previous:{from:'2026-12-15',to:'2026-12-21'},days:7});
 for(const days of [7,30,90]){const p=periodRanges('2024-03-01',days);assert.equal(dayDistance(p.current.from,p.current.to),days-1);assert.equal(dayDistance(p.previous.from,p.previous.to),days-1);assert.equal(shiftCalendarDay(p.previous.to,1),p.current.from);}
 assert.equal(shiftCalendarDay('2024-02-28',1),'2024-02-29');assert.equal(shiftCalendarDay('2026-03-08',1),'2026-03-09');assert.equal(dayDistance('2026-03-07','2026-03-10'),3);assert.equal(isCalendarDay('2026-02-29'),false);assert.throws(()=>periodRanges('not date',7));assert.throws(()=>periodRanges('2026-12-28',8));
});
test('each body measurement counts actual days only, handles unordered gaps/nulls and signed first-last',()=>{
 const rows=[row('2026-12-28',80,null),row('2026-12-22',82,90),row('2026-12-24',null,91),row('2026-12-21',90,100),row('2026-12-29',79,89),row('2026-12-25',NaN,0),row('2026-12-27','80',Infinity)];
 const weight=summarizeMetric(rows,'weightKg',range);assert.deepEqual(weight,{count:2,mean:81,firstLast:-2,points:[{date:'2026-12-22',value:82},{date:'2026-12-28',value:80}]});const waist=summarizeMetric(rows,'waistCm',range);assert.equal(waist.count,2);assert.equal(waist.mean,90.5);assert.equal(waist.firstLast,1);assert.deepEqual(summarizeMetric(rows,'chestCm',range),{count:0,mean:null,firstLast:null,points:[]});
});
test('single sample has no first-last difference; duplicate dates do not inflate counts',()=>{
 const rows=[row('2026-12-25',80),row('2026-12-25',82)];const s=summarizeMetric(rows,'weightKg',range);assert.equal(s.count,1);assert.equal(s.mean,82);assert.equal(s.firstLast,null);assert.equal(summarizeMetric([...rows,row('2026-12-25',null)],'weightKg',range).count,0);
});
test('legacy diary zero sleep is recorded, missing sleep is not; mood and sleep summaries separate',()=>{
 const diary=[{date:'2026-12-22',mood:'good',sleep:0},{date:'2026-12-23',mood:'okay',sleep:null},{date:'2026-12-28',mood:'low',sleep:6},{date:'2026-12-27',mood:'unknown',sleep:25},{date:'2026-12-21',mood:'good',sleep:8}];
 const s=summarizeDiary(diary,range);assert.equal(s.entryCount,4);assert.deepEqual(s.mood,{good:1,okay:1,low:1});assert.equal(s.moodCount,3);assert.equal(s.sleep.count,2);assert.equal(s.sleep.mean,3);assert.equal(s.sleep.firstLast,6);
});
test('habit counts exclude pre-creation dates, never interpret no record as missed',()=>{
 const habits=[{id:'a',name:'A',createdOn:'2026-12-25'},{id:'b',name:'B',createdOn:'2026-12-29'}];const checks=[{habitId:'a',date:'2026-12-24',status:'done'},{habitId:'a',date:'2026-12-25',status:'done'},{habitId:'a',date:'2026-12-26',status:'skipped'},{habitId:'a',date:'2026-12-26',status:'done'},{habitId:'x',date:'2026-12-27',status:'done'}];
 assert.deepEqual(summarizeHabits(habits,checks,range),[{id:'a',name:'A',eligible:4,done:2,skipped:0,unrecorded:2}]);
});
test('analytics periods and sources stay separate, empty values null and imperial correct',()=>{
 const state={measurements:[row('2026-12-22',80),row('2026-12-21',81)],habits:[],checks:[],legacy:{history:[{weight:200,bmi:99,isChildOrTeen:true}],diary:[]}};const snapshot=JSON.stringify(state);const data=buildAnalytics(state,'2026-12-28',7);assert.equal(data.metrics.weightKg.current.mean,80);assert.equal(data.metrics.weightKg.previous.mean,81);assert.equal(data.diary.current.sleep.mean,null);assert.equal(JSON.stringify(state),snapshot);assert.equal(convertMetric(2.54,'waistCm','imperial'),1);assert.ok(Math.abs(convertMetric(1,'weightKg','imperial')-2.20462262)<1e-8);assert.equal(convertMetric(null,'weightKg','imperial'),null);assert.equal(buildAnalytics({},'2026-12-28',90).metrics.weightKg.current.count,0);
});
