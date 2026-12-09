import {test} from 'node:test';
import assert from 'node:assert/strict';
import {products} from '../lib/catalog.mjs';
import {matchesGroup,pendingDiscards,selectionItems,selectionPages} from '../public/selection.mjs';

test('ingredient groups include the catalog variants without classifying vegan bolognese as beef',()=>{
 assert.ok(matchesGroup(products.find(product=>product.id==='63'),'chicken'));
 assert.ok(matchesGroup(products.find(product=>product.id==='114'),'vegan'));
 assert.ok(matchesGroup(products.find(product=>product.id==='599'),'vegan'));
 assert.equal(matchesGroup(products.find(product=>product.id==='599'),'beef'),false);
 assert.ok(matchesGroup({name:'Camarón con hongos',category:'Mar',description:''},'seafood'));
 assert.ok(matchesGroup({name:'Champiñón',category:'',description:''},'mushrooms'));
});

test('overlapping group and category exclusions affect each pending dish once and preserve existing decisions',()=>{
 const decisions={'63':'yes','693':'no'},choices={groups:['chicken'],categories:['Crepes de Pollo']};
 const pending=pendingDiscards(products,decisions,choices),ids=pending.map(product=>product.id);
 assert.ok(ids.length>0);assert.equal(new Set(ids).size,ids.length);assert.ok(!ids.includes('63'));assert.ok(!ids.includes('693'));
 assert.deepEqual(decisions,{'63':'yes','693':'no'});
 assert.equal(pendingDiscards(products,{},{}).length,0);
 assert.ok(pendingDiscards(products,{}, {query:'champiñones'}).length>0);
});

test('image selection excludes discarded or stale choices and paginates all favorites without dropping dishes',()=>{
 const state={decisions:{'63':'yes','329':'yes','58':'no'},winners:{sal:'58',dulce:'329'}};
 assert.deepEqual(selectionItems(products,state).map(product=>product.id),['329']);
 assert.deepEqual(new Set(selectionItems(products,state,'favorites').map(product=>product.id)),new Set(['63','329']));
 const pages=selectionPages(products);assert.ok(pages.every(page=>page.length<=6));assert.deepEqual(pages.flat(),products);assert.deepEqual(selectionPages([]),[]);
});

test('detail descriptions contain the complete Festival ingredients and no catalog summary ends in an ellipsis',()=>{
 assert.ok(products.find(product=>product.id==='329').description.endsWith('crema chantilly y barquillos crocantes.'));
 assert.ok(products.every(product=>!/(?:…|\.{3})$/.test(product.description)));
});
