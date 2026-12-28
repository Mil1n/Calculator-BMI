import {test} from 'node:test';
import assert from 'node:assert/strict';
import {MAX_HABITS,MAX_CHECKS,validHabitDate,shiftHabitDate,habitDayCount,habitName,addHabit,renameHabit,removeHabit,markHabit,habitStats} from '../src/studio-habits.mjs';
const TODAY='2026-12-28';
const empty=()=>({version:1,measurements:[{date:'2026-12-27',weightKg:80,waistCm:null,hipsCm:null,chestCm:null}],habits:[],checks:[],legacy:{history:[],diary:[]}});
const habit=(id='h-a',name='Walk',createdOn='2026-12-20')=>({id,name,createdOn});
test('date validation, leap year and calendar-day arithmetic independent of timezone',()=>{
 assert.equal(validHabitDate('2024-02-29'),true);assert.equal(validHabitDate('2026-02-29'),false);
 assert.equal(validHabitDate('0000-01-01'),false);
 assert.equal(shiftHabitDate('2027-01-01',-1),'2026-12-31');
 assert.equal(habitDayCount('2024-02-28','2024-03-01'),3);
 assert.equal(habitDayCount('2026-12-29','2026-12-28'),0);
 assert.equal(habitStats(habit('x','Routine','0001-01-01'),[],'0001-01-03',7).eligible,3);
});
test('habit add/rename/delete immutable and preserves unrelated Body Studio data',()=>{
 const initial=empty();
 const state=addHabit(initial,habit(),TODAY);
 assert.equal(initial.habits.length,0);assert.equal(state.habits.length,1);
 assert.equal(state.measurements,initial.measurements);assert.equal(state.legacy,initial.legacy);
 const marked=markHabit(state,'h-a','2026-12-28','done',TODAY);
 const renamed=renameHabit(marked,'h-a','  Sleep check-in  ');
 assert.deepEqual(renamed.habits,[habit('h-a','Sleep check-in')]);assert.equal(renamed.checks.length,1);
 const second=markHabit(addHabit(renamed,habit('h-b','Movement'),TODAY),'h-b','2026-12-28','skipped',TODAY);
 const removed=removeHabit(second,'h-a');
 assert.deepEqual(removed.habits,[habit('h-b','Movement')]);
 assert.deepEqual(removed.checks,[{habitId:'h-b',date:TODAY,status:'skipped'}]);
 assert.equal(removed.measurements,initial.measurements);
});
test('bounds names, IDs, dates and max routines',()=>{
 for(const bad of ['', ' ', 'x'.repeat(65), 'Bad\nname'])assert.throws(()=>habitName(bad));
 for(const bad of [habit('../bad'),habit('h','X','2026-12-29'),habit('h','X','2026-02-30')])assert.throws(()=>addHabit(empty(),bad,TODAY));
 let state=empty();for(let i=0;i<MAX_HABITS;i++)state=addHabit(state,habit('h-'+i),TODAY);
 assert.throws(()=>addHabit(state,habit('extra'),TODAY));
 assert.throws(()=>addHabit(addHabit(empty(),habit(),TODAY),habit(),TODAY));
});
test('check-ins are unique, editable, and unmarked removes rather than recording failure',()=>{
 let state=addHabit(empty(),habit(),TODAY);
 state=markHabit(state,'h-a','2026-12-27','done',TODAY);
 state=markHabit(state,'h-a','2026-12-27','skipped',TODAY);
 assert.deepEqual(state.checks,[{habitId:'h-a',date:'2026-12-27',status:'skipped'}]);
 state=markHabit(state,'h-a','2026-12-27','unmarked',TODAY);
 assert.deepEqual(state.checks,[]);
 assert.throws(()=>markHabit(state,'h-a','2026-12-19','done',TODAY));
 assert.throws(()=>markHabit(state,'h-a','2026-12-29','done',TODAY));
 assert.throws(()=>markHabit(state,'h-a',TODAY,'failed',TODAY));
 assert.throws(()=>markHabit(state,'foreign',TODAY,'done',TODAY));
});
test('coverage and completion have different denominators, only eligible calendar days',()=>{
 const h=habit('h-a','Walk','2026-12-25');
 const checks=[{habitId:'h-a',date:'2026-12-25',status:'done'},{habitId:'h-a',date:'2026-12-27',status:'skipped'},
 {habitId:'h-a',date:'2026-12-28',status:'done'},{habitId:'h-b',date:'2026-12-26',status:'done'}];
 const s=habitStats(h,checks,TODAY,7);
 assert.deepEqual(s,{from:'2026-12-25',to:TODAY,days:7,eligible:4,logged:3,done:2,skipped:1,unmarked:1,coverage:75,completion:67});
 assert.equal(habitStats(h,checks,'2026-12-24',30).eligible,0);
 assert.equal(habitStats(h,[],'2026-12-28',30).completion,null);
 assert.equal(habitStats(h,[],'2026-12-28',30).coverage,0);
});
test('check cap allows editing/clearing existing entries but not adding a new one',()=>{
 const state={...empty(),habits:[habit('h-a','Walk','2020-01-01')],checks:Array.from({length:MAX_CHECKS},(_,i)=>({habitId:'h-a',date:shiftHabitDate('2020-01-01',i),status:'done'}))};
 assert.equal(state.checks.length,MAX_CHECKS);
 assert.throws(()=>markHabit(state,'h-a',TODAY,'done',TODAY));
 const changed=markHabit(state,'h-a','2020-01-01','skipped',TODAY);assert.equal(changed.checks.length,MAX_CHECKS);
 const cleared=markHabit(changed,'h-a','2020-01-01','unmarked',TODAY);assert.equal(cleared.checks.length,MAX_CHECKS-1);
});
