import test from 'node:test';
import assert from 'node:assert/strict';
import {normalizeMeasurement,normalizeMeasurements,measurementDate,parseMeasureField,displayMeasure,measurementSeries,measurementPlot,MEASUREMENT_LIMIT,KG_PER_LB,CM_PER_IN} from '../src/studio-measure.mjs';
const TODAY='2026-03-01';
const record=(overrides={})=>({date:'2026-02-20',weightKg:60.125,waistCm:null,hipsCm:null,chestCm:90.567,...overrides});
test('canonical values rounded to two decimals, optional values and strict record schema',()=>{
  assert.deepEqual(normalizeMeasurement(record(),TODAY),{date:'2026-02-20',weightKg:60.13,waistCm:null,hipsCm:null,chestCm:90.57});
  for(const raw of [record({weightKg:'60'}),record({weightKg:1.99}),record({waistCm:301}),record({weightKg:Infinity}),record({weightKg:null,chestCm:null}),record({extra:true}),{date:'2026-02-20',weightKg:60}])assert.equal(normalizeMeasurement(raw,TODAY),null);
  assert.ok(normalizeMeasurement(record({weightKg:2,waistCm:10,hipsCm:300,chestCm:300}),TODAY));
  assert.ok(normalizeMeasurement(record({weightKg:500}),TODAY));
});
test('strict Gregorian dates, reject future and impossible calendar entries',()=>{
  assert.equal(measurementDate('0000-01-01'),null);
  assert.equal(measurementDate('2025-02-29'),null);
  assert.equal(measurementDate('2024-02-29'),Date.UTC(2024,1,29));
  assert.equal(measurementDate('2026-2-20'),null);
  assert.equal(normalizeMeasurement(record({date:'2026-03-02'}),TODAY),null);
  assert.ok(normalizeMeasurement(record({date:TODAY}),TODAY));
});
test('no silent loss on duplicate dates, invalid rows, or excessive count',()=>{
  assert.throws(()=>normalizeMeasurements([record(),record()],TODAY));
  assert.throws(()=>normalizeMeasurements([record(),record({date:'bad'})],TODAY));
  assert.throws(()=>normalizeMeasurements(Array(MEASUREMENT_LIMIT+1).fill(record()),TODAY));
  const data=[record({date:'2026-02-19'}),record({date:'2026-02-21'})],before=JSON.stringify(data);
  assert.deepEqual(normalizeMeasurements(data,TODAY).map(x=>x.date),['2026-02-21','2026-02-19']);
  assert.equal(JSON.stringify(data),before);
});
test('metric and imperial input conversions with decimals, blanks and technical bounds',()=>{
  assert.deepEqual(parseMeasureField('','weightKg'),{valid:true,value:null});
  assert.deepEqual(parseMeasureField('60,25','weightKg'),{valid:true,value:60.25});
  assert.deepEqual(parseMeasureField('100','weightKg','imperial'),{valid:true,value:45.36});
  assert.deepEqual(parseMeasureField('40','waistCm','imperial'),{valid:true,value:101.6});
  assert.equal(displayMeasure(KG_PER_LB*100,'weightKg','imperial'),100);
  assert.equal(displayMeasure(CM_PER_IN*10,'chestCm','imperial'),10);
  assert.equal(displayMeasure(null,'waistCm'),null);
  for(const raw of ['NaN','-1','1e2','5000','60kg','1.2.3','2,12345'])assert.equal(parseMeasureField(raw,'weightKg').valid,false);
  assert.equal(parseMeasureField('40','bad').valid,false);
  assert.equal(parseMeasureField('60','weightKg','bad').valid,false);
});
test('metric series uses actual dates and omits missing values without fake zeros',()=>{
  const data=[record({date:'2026-02-10',weightKg:50}),record({date:'2026-02-15',weightKg:null,chestCm:80}),record({date:'2026-02-20',weightKg:51})];
  assert.deepEqual(measurementSeries(data,'weightKg',TODAY),[{date:'2026-02-10',value:50},{date:'2026-02-20',value:51}]);
  assert.equal(measurementSeries(data,'waistCm',TODAY).length,0);
  assert.throws(()=>measurementSeries(data,'invalid',TODAY));
});
test('plot uses calendar proportion, finite padded axes, single centered point, no medical thresholds',()=>{
  const points=[{date:'2026-01-01',value:50},{date:'2026-01-02',value:51},{date:'2026-01-11',value:52}];
  const plot=measurementPlot(points);
  assert.deepEqual(plot.points.map(p=>p.x),[0,.1,1]);
  assert.ok(plot.points.every(p=>Number.isFinite(p.y)&&p.y>=0&&p.y<=1));
  assert.equal(plot.min,50);assert.equal(plot.max,52);
  const singleton=measurementPlot([points[0]]);
  assert.equal(singleton.points[0].x,.5);assert.ok(singleton.points[0].y>=0&&singleton.points[0].y<=1);
  assert.equal(measurementPlot([]),null);
});
