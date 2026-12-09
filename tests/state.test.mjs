import {test} from 'node:test';
import assert from 'node:assert/strict';
import {delta,applyDelta,mergeChanges} from '../public/sync.mjs';
import {validateState,validateProfile,products,cities} from '../lib/catalog.mjs';
test('the reference catalog and supported cities are bounded',()=>{assert.equal(products.length,269);assert.equal(new Set(products.map(x=>x.id)).size,269);assert.equal(cities.length,10);assert.ok(cities.every(c=>c.country==='CO'));});
test('changes include removals, rather than treating absent keys as unchanged',()=>{assert.deepEqual(delta({'1':'yes','2':'no'},{'2':'yes','3':'no'}),{'1':null,'2':'yes','3':'no'});assert.deepEqual(applyDelta({'1':'yes','4':'yes'},{'1':null,'3':'no'}),{'4':'yes','3':'no'});});
test('cross-device merge preserves remote changes and applies local changes',()=>{
 const baseline={decisions:{a:'yes',b:'no'},winners:{sal:'a'}};
 const local={decisions:{a:'no',c:'yes'},winners:{sal:'c'},history:['local-history']};
 const remote={decisions:{a:'yes',b:'no',d:'yes'},winners:{sal:'a',dulce:'d'}};
 assert.deepEqual(mergeChanges(remote,baseline,local),{decisions:{a:'no',c:'yes',d:'yes'},winners:{sal:'c',dulce:'d'},history:['local-history']});
});
test('discarding a winner removes it even if another device selected it',()=>{
 assert.deepEqual(mergeChanges({decisions:{a:'yes'},winners:{sal:'a'}},{decisions:{a:'yes'},winners:{}},{decisions:{a:'no'},winners:{}}).winners,{});
});
test('invalid product identifiers, winner categories and revisions are rejected',()=>{
 assert.throws(()=>validateState({revision:0,decisions:{unknown:'yes'}}));
 assert.throws(()=>validateState({revision:-1,decisions:{}}));
 assert.throws(()=>validateState({revision:0,decisions:[] }));
 assert.throws(()=>validateState({revision:0,decisions:{'63':null}}));
 assert.throws(()=>validateState({revision:0,decisions:{'63':'no'},winners:{sal:'63'}}));
 assert.throws(()=>validateState({revision:0,decisions:{'63':'yes'},winners:{dulce:'63'}}));
 assert.deepEqual(validateState({revision:2,decisions:{'63':'yes'},winners:{sal:'63'}}),{revision:2,decisions:{'63':'yes'},winners:{sal:'63'}});
});
test('profiles accept only supported avatar, city and username values',()=>{
 const profile={display_name:'Una persona',username:'una_persona',avatar:'azul',city_id:'bogota',is_public:false};
 assert.deepEqual(validateProfile(profile),profile);
 for(const city_id of [null,'',undefined])assert.deepEqual(validateProfile({...profile,city_id}),{...profile,city_id:null});
 for(const patch of [{avatar:'javascript:alert(1)'},{city_id:'unknown'},{username:'bad/name'},{is_public:'true'},{display_name:'a'}])assert.throws(()=>validateProfile({...profile,...patch}));
});
