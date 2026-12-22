import test from 'node:test';
import assert from 'node:assert/strict';
import {validRange,readDailyRange,datePreset,needsAttention,countsDiffer} from '../../src/features/vendorPlatform/v2/dailyOperationsModel.js';
test('range permits 31 inclusive days and rejects invalid/reversed dates',()=>{
 assert.equal(validRange({from:'2027-01-01',to:'2027-01-31'}),true);
 for(const range of [{from:'2027-01-01',to:'2027-02-01'},{from:'2027-02-29',to:'2027-03-01'},{from:'2027-01-02',to:'2027-01-01'}])assert.equal(validRange(range),false);
});
test('route keeps explicit shift and supports a dated workspace link',()=>{
 assert.deepEqual(readDailyRange(new URLSearchParams('date=2027-01-04&shift=night')),{from:'2027-01-04',to:'2027-01-04',shift:'night'});
 assert.deepEqual(readDailyRange(new URLSearchParams('from=2027-01-01&to=2027-01-03&shift=day')),{from:'2027-01-01',to:'2027-01-03',shift:'day'});
});
test('history presets have exact inclusive bounds',()=>{
 assert.equal(datePreset({from:'2027-01-03',to:'2027-01-03'},'2027-01-04'),'yesterday');
 assert.equal(datePreset({from:'2026-12-29',to:'2027-01-04'},'2027-01-04'),'past7');
 assert.equal(datePreset({from:'2027-01-05',to:'2027-01-05'},'2027-01-04'),'tomorrow');
 assert.equal(datePreset({from:'2027-01-04',to:'2027-01-10'},'2027-01-04'),'next7');
});
test('informational notices are not attention failures',()=>{
 assert.equal(needsAttention({issues:[{severity:'info'}]}),false);
 assert.equal(needsAttention({issues:[{severity:'warning'}]}),true);
});
test('same total can still have changed choices; unavailable counts are not zero',()=>{
 const published_counts=[{choice:'veg',booked_qty:1,extra_qty:0},{choice:'non_veg',booked_qty:2,extra_qty:0}];
 assert.equal(countsDiffer({current_counts:[{choice:'veg',booked_qty:2,extra_qty:0},{choice:'non_veg',booked_qty:1,extra_qty:0}],published_counts}),true);
 assert.equal(countsDiffer({current_counts:null,published_counts}),false);
 assert.equal(countsDiffer({current_counts:published_counts,published_counts}),false);
});
