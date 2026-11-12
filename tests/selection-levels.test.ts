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
