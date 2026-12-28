const assert = require('node:assert/strict');
const {
  buildResult,
  calculateBmi,
  calculateHealthyWeightRange,
  calculateWeightChangePreview,
  getCategory,
  getNutritionTips,
  normalizeAge,
  normalizeHeight,
  normalizeWeight,
  toFeet,
  toPounds
} = require('../src/bmi');
const {
  HISTORY_LIMIT,
  addHistoryItem,
  clearHistory,
  exportHistoryToCsv,
  getHistory,
  categoryLabel,
  createHistoryItem,
  filterHistory,
  previousMeasurement,
  removeHistoryItem,
  saveHistory
} = require('../src/history');

function test(name, fn) {
  fn();
  console.log(`✓ ${name}`);
}

function createMemoryStorage() {
  const data = new Map();
  return {
    getItem: (key) => data.get(key) || null,
    setItem: (key, value) => data.set(key, value),
    removeItem: (key) => data.delete(key)
  };
}

test('normalizes height, weight, and age safely', () => {
  assert.equal(normalizeHeight('175'), 1.75);
  assert.equal(normalizeHeight('1,75'), 1.75);
  assert.equal(normalizeHeight('-10'), null);
  assert.equal(normalizeHeight('49'), null);
  assert.equal(normalizeHeight('251'), null);
  assert.equal(normalizeHeight('3.01'), null);

  assert.equal(normalizeWeight('68,5'), 68.5);
  assert.equal(normalizeWeight('0'), null);
  assert.equal(normalizeWeight('1'), null);
  assert.equal(normalizeWeight('501'), null);

  assert.equal(normalizeAge('32'), 32);
  assert.equal(normalizeAge(''), null);
  assert.equal(normalizeAge('140'), null);
  assert.equal(normalizeAge('32.5'), null);
});

test('calculates BMI, categories, healthy range, and preview', () => {
  assert.equal(calculateBmi(70, 1.75), 22.9);
  assert.deepEqual(calculateHealthyWeightRange(1.75), { min: 56.7, max: 76.3 });
  assert.deepEqual(calculateWeightChangePreview(80, 1.8), {
    delta: 4,
    lower: { weight: 76, bmi: 23.5 },
    higher: { weight: 84, bmi: 25.9 }
  });
  assert.equal(getCategory(17).key, 'underweight');
  assert.equal(getCategory(18.5).key, 'normal');
  assert.equal(getCategory(25).key, 'overweight');
  assert.equal(getCategory(30).key, 'obesity');
});

test('builds personalized adult and teen results', () => {
  const result = buildResult({ height: '180', weight: '80', age: '64', gender: 'male', goal: 'maintain', activity: 'medium' });
  assert.equal(result.bmi, 24.7);
  assert.equal(result.category.key, 'normal');
  assert.equal(result.personalNotes.length, 4);
  assert.deepEqual(result.healthyWeightRange, { min: 59.9, max: 80.7 });
  assert.equal(result.nutritionTips.length, 2);

  const teenResult = buildResult({ height: '165', weight: '55', age: '16' });
  assert.equal(teenResult.isChildOrTeen, true);
  assert.match(teenResult.personalNotes[0], /возрастно-половым/);
});

test('returns friendly validation errors', () => {
  assert.match(buildResult({ height: 'abc', weight: '80' }).error, /Проверьте рост/);
  assert.match(buildResult({ height: '180', weight: 'abc' }).error, /Проверьте вес/);
  assert.match(buildResult({ height: '180', weight: '80', age: '200' }).error, /Проверьте возраст/);
});

test('creates contextual nutrition tips', () => {
  const tips = getNutritionTips('overweight', 'lose', 'high');
  assert.equal(tips.length, 4);
  assert.match(tips.at(-1), /высокой активности/);
});

test('stores, deduplicates, clears, and exports history', () => {
  const storage = createMemoryStorage();
  const result = buildResult({ height: '180', weight: '80' });

  addHistoryItem(result, storage, new Date('2026-07-18T10:00:00Z'));
  addHistoryItem(result, storage, new Date('2026-07-18T10:01:00Z'));
  assert.equal(getHistory(storage).length, 1);

  const older = Array.from({ length: HISTORY_LIMIT }, (_, i) =>
    createHistoryItem(result, new Date(2026, 6, 17 - i))
  );
  saveHistory(older, storage);
  addHistoryItem(result, storage, new Date(2026, 6, 18));

  const history = getHistory(storage);
  assert.equal(history.length, HISTORY_LIMIT);
  assert.equal(history[1].id, older[0].id);
  assert.ok(!history.some(item => item.id === older.at(-1).id));
  assert.match(exportHistoryToCsv(history), /"Дата","BMI","Категория","Рост, см","Вес, кг"/);

  clearHistory(storage);
  assert.equal(getHistory(storage).length, 0);
});
test('converts US units without changing the BMI formula', () => {
  const values = { height: '5', inches: '9', weight: '150', units: 'imperial' };
  const us = buildResult(values, 'en');
  assert.equal(us.bmi, 22.2);
  assert.equal(us.category.title, 'Normal weight');
  assert.equal(us.bmi, calculateBmi(150 * 0.45359237, 69 * 0.0254));
  assert.deepEqual(toFeet(1.75), { feet: 5, inches: 8.9 });
  assert.ok(Math.abs(toPounds(us.weightKg) - 150) < 1e-10);
  assert.equal(normalizeHeight('6', 'imperial'), 72 * 0.0254);
  assert.equal(normalizeHeight('5', 'imperial', '8,5'), 68.5 * 0.0254);
  for (const inches of ['12', '-1', 'abc']) {
    assert.equal(buildResult({ ...values, inches }).field, 'height');
  }
  assert.equal(buildResult({ ...values, height: '5.1' }).field, 'height');
  assert.equal(buildResult({ ...values, weight: 1500 }).field, 'weight');
  assert.equal(normalizeWeight('68kg'), null);
  assert.equal(normalizeHeight('175,2.1'), null);
  assert.equal(normalizeAge('1e1'), null);
});

test('excludes adult advice, ranges and categories from child results and CSV', () => {
  const storage = createMemoryStorage();
  const inputs = { height: 160, weight: 90, goal: 'lose', activity: 'high' };
  for (const age of [1, 2, 15, 17]) {
    const minor = buildResult({ ...inputs, age });
    assert.equal(minor.category, null);
    assert.equal(minor.healthyWeightRange, null);
    assert.equal(minor.weightChangePreview, null);
    assert.equal(minor.personalNotes.length, 1);
    assert.deepEqual(minor.nutritionTips, []);
    addHistoryItem(minor, storage);
  }
  assert.match(buildResult({ ...inputs, age: 1 }).personalNotes[0], /двух лет/);
  const items = getHistory(storage);
  assert.equal(categoryLabel(items[0]), 'До 18 лет');
  assert.doesNotMatch(JSON.stringify(items), /obesity|Ожирение/);
  assert.match(exportHistoryToCsv(items), /До 18 лет/);
  assert.match(exportHistoryToCsv(items, 'en'), /Under 18/);
  assert.equal(buildResult({ ...inputs, age: 18 }).category.key, 'obesity');
  assert.equal(buildResult(inputs).category.key, 'obesity');
});

test('retains legacy measurements without trusting their age or category', () => {
  const storage = createMemoryStorage();
  const legacy = { id: 'legacy', height: 175, weight: 68, bmi: 22.2,
    createdAt: '2026-03-01T10:00:00Z', category: 'Норма', categoryKey: 'normal' };
  saveHistory([null, {}, { ...legacy, createdAt: 'bad' }, legacy], storage);
  const items = getHistory(storage);
  assert.equal(items.length, 1);
  assert.equal(items[0].bmi, 22.2);
  assert.equal(categoryLabel(items[0]), '—');
  const csv = exportHistoryToCsv(items, 'en', 'imperial');
  assert.match(csv, /"Height, ft","Height, in","Weight, lb"/);
  assert.match(csv, /"5","8.9","149.91"/);
  assert.doesNotMatch(csv, /Норма|Normal/);
});

test('compares measurements in the same age group and removes only the chosen row', () => {
  const storage = createMemoryStorage();
  const adult = buildResult({ height: 175, weight: 68 });
  const [first] = addHistoryItem(adult, storage, new Date(2026, 2, 1));
  const [second] = addHistoryItem(adult, storage, new Date(2026, 2, 2));
  const [child] = addHistoryItem(buildResult({ height: 175, weight: 68, age: 17 }), storage, new Date(2026, 2, 2));
  const items = addHistoryItem(adult, storage, new Date(2026, 2, 3));
  assert.equal(items.length, 4);
  assert.equal(previousMeasurement(items, child), null);
  assert.deepEqual(previousMeasurement(items, items[0]), second);
  const next = removeHistoryItem(second.id, storage);
  assert.deepEqual(previousMeasurement(next, items[0]), first);
  assert.deepEqual(getHistory(storage), [items[0], child, first]);
});

test('periods use local calendar days including today and reject future dates', () => {
  const now = new Date(2026, 2, 30, 12);
  const items = [-1, 0, 6, 7, 29, 30, 364, 365].map(offset => ({
    createdAt: new Date(2026, 2, 30 - offset).toISOString()
  }));
  assert.deepEqual(filterHistory(items, 'week', now), items.slice(1, 3));
  assert.deepEqual(filterHistory(items, 'month', now), items.slice(1, 5));
  assert.deepEqual(filterHistory(items, 'year', now), items.slice(1, 7));
  assert.deepEqual(filterHistory(items, 'all', now), items);
});

console.log('BMI calculation tests passed');

test('JSON history import merges by id, recalculates BMI and rejects invalid backups', () => {
  const { historyBackup, mergeHistoryBackup } = require('../src/history');
  const a = {id:'a', createdAt:'2026-02-01T10:00:00.000Z', height:175, weight:70, bmi:0, isChildOrTeen:false};
  const b = {id:'b', createdAt:'2026-02-03T10:00:00.000Z', height:175, weight:71, bmi:23.2, isChildOrTeen:null};
  const merged = mergeHistoryBackup(historyBackup([a,b]), [b]);
  assert.equal(merged.length,2);
  assert.equal(merged[1].bmi,22.9);
  assert.equal(merged[0].isChildOrTeen,null);
  assert.throws(() => mergeHistoryBackup(historyBackup([{...a,height:2}]), [b]));
});

test('wellness journal saves only local dated entries and validates boundaries',()=>{
 const {readJournal,saveJournal,deleteJournal}=require('../src/history');
 const data=new Map(),storage={getItem:k=>data.get(k),setItem:(k,v)=>data.set(k,v)};
 saveJournal({date:'2026-01-02',mood:'good',sleep:8,note:'Example'},storage);
 saveJournal({date:'2026-01-02',mood:'okay',sleep:null,note:'Updated'},storage);
 assert.equal(readJournal(storage).length,1);assert.equal(readJournal(storage)[0].mood,'okay');
 assert.throws(()=>saveJournal({date:'2026-02-31',mood:'low',sleep:25,note:''},storage));
 assert.equal(deleteJournal('2026-01-02',storage).length,0);
});
