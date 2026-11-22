import {test} from 'node:test';
import assert from 'node:assert/strict';
import {AudioSelection} from '../packages/server/src/selection.js';

test('one omitted level report cannot evict a fresh speaker for a quieter challenger',()=>{
 const selection=new AudioSelection(0),ids=['a','b','c','quiet'];
 selection.observe([{id:'a',db:-10},{id:'b',db:-20},{id:'c',db:-30},{id:'quiet',db:-60}],0);
 assert.deepEqual(selection.select('receiver',ids,0),['a','b','c']);
 selection.observe([{id:'a',db:-10},{id:'b',db:-20},{id:'quiet',db:-60}],250);
 assert.deepEqual(selection.select('receiver',ids,250),['a','b','c']);
 selection.observe([{id:'a',db:-10},{id:'b',db:-20},{id:'quiet',db:-15}],500);
 assert.deepEqual(selection.select('receiver',ids,500),['a','b','quiet'],'a real 6 dB challenger still switches immediately');
});

test('ordinary windows allow a 3 dB challenger while the larger-room margin stays 6 dB',()=>{
 const ordinary=new AudioSelection(0,3),larger=new AudioSelection(0);
 const ids=['a','b','c','challenger'];
 for(const selection of [ordinary,larger]){
  selection.observe([{id:'a',db:-10},{id:'b',db:-20},{id:'c',db:-30},{id:'challenger',db:-60}],0);
  selection.select('receiver',ids,0);
  selection.observe([{id:'a',db:-10},{id:'b',db:-20},{id:'c',db:-30},{id:'challenger',db:-27}],100);
 }
 assert.deepEqual(ordinary.select('receiver',ids,100),['a','b','challenger']);
 assert.deepEqual(larger.select('receiver',ids,100),['a','b','c']);
});

test('ordinary speakers tolerate one missing window but retire after three missing windows',()=>{
 const ordinary=new AudioSelection(0,3,300),larger=new AudioSelection(0);
 const ids=['a','b','retired','challenger'];
 for(const selection of [ordinary,larger]){
  selection.observe([{id:'a',db:-10},{id:'b',db:-10},{id:'retired',db:-10},{id:'challenger',db:-60}],0);
  assert.deepEqual(selection.select('receiver',ids,0),['a','b','retired']);
  for(const at of [100,200]){
   selection.observe([{id:'a',db:-10},{id:'b',db:-10},{id:'challenger',db:-10}],at);
   assert.deepEqual(selection.select('receiver',ids,at),['a','b','retired']);
  }
  selection.observe([{id:'a',db:-10},{id:'b',db:-10},{id:'challenger',db:-10}],300);
 }
 assert.deepEqual(ordinary.select('receiver',ids,300),['a','b','challenger']);
 assert.deepEqual(larger.select('receiver',ids,300),['a','b','retired']);
});

test('a delayed observer report does not turn continuing speakers into silence',()=>{
 const selection=new AudioSelection(0,3,300),ids=['a','b','c','quiet'];
 selection.observe([{id:'a',db:-10},{id:'b',db:-20},{id:'c',db:-30},{id:'quiet',db:-60}],0);
 assert.deepEqual(selection.select('receiver',ids,0),['a','b','c']);
 assert.deepEqual(selection.select('receiver',ids,400),['a','b','c'],'missing telemetry cannot cause needless receive SDP churn');
 selection.observe([{id:'a',db:-10},{id:'b',db:-20},{id:'c',db:-30},{id:'quiet',db:-15}],500);
 assert.deepEqual(selection.select('receiver',ids,500),['a','b','quiet'],'a measured challenger still switches immediately');
 assert.deepEqual(selection.select('receiver',ids,1300),[],'unknown telemetry retention stays bounded');
});

test('observed windows retire a missing source on the unchanged ordinary-room deadline',()=>{
 const selection=new AudioSelection(0,3,300),ids=['a','b','c','quiet'];
 selection.observe([{id:'a',db:-10},{id:'b',db:-20},{id:'c',db:-30},{id:'quiet',db:-60}],0);
 assert.deepEqual(selection.select('receiver',ids,0),['a','b','c']);
 for(const at of [100,200]){
  selection.observe([{id:'a',db:-10},{id:'b',db:-20},{id:'quiet',db:-60}],at);
  assert.deepEqual(selection.select('receiver',ids,at),['a','b','c']);
 }
 selection.observe([{id:'a',db:-10},{id:'b',db:-20},{id:'quiet',db:-60}],300);
 assert.deepEqual(selection.select('receiver',ids,300),['a','b','quiet']);
 assert.deepEqual(selection.select('receiver',ids,1100),[],'unknown retention remains bounded');
});

test('a receiver can retain five selected microphones when its deployment allows them',()=>{
 const selection=new AudioSelection(0,3,300,5);
 const sources=['a','b','c','d','e','f'];
 selection.observe(sources.map((id,index)=>({id,db:-10-index})),100);
 assert.deepEqual(selection.select('receiver',sources,100),sources.slice(0,5));
});
