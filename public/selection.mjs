const normalize=value=>String(value||'').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'');
export const discardGroups=[
 {id:'chicken',label:'Pollo',pattern:/\b(pollo|pechuga)\b/},
 {id:'beef',label:'Carne de res',pattern:/\b(carne|res|ternera|lomito|lomo|roastbeef|stroganoff|bolonesa)\b/},
 {id:'pork',label:'Cerdo, jamón y tocineta',pattern:/\b(cerdo|jamon|tocineta|bacon|cochinita|salchichas?)\b/},
 {id:'seafood',label:'Pescado y mariscos',pattern:/\b(pescado|salmon|atun|camaron(?:es)?|calamar(?:es)?|cangrejo|mariscos)\b/},
 {id:'vegan',label:'Opciones veganas',pattern:/vegan/,identityOnly:true},
 {id:'vegetarian',label:'Opciones vegetarianas',pattern:/vegetarian/,identityOnly:true},
 {id:'mushrooms',label:'Champiñones y hongos',pattern:/\b(champinon(?:es)?|hongos?)\b/},
 {id:'spicy',label:'Platos descritos como picantes',pattern:/\bpicante\b/}
];
export function matchesGroup(product,id){
 const group=discardGroups.find(item=>item.id===id);if(!group)return false;
 const identity=normalize(product.name+' '+product.category),text=identity+' '+normalize(product.description);
 if(['chicken','beef','pork','seafood'].includes(id)&&/vegan|vegetarian/.test(identity))return false;
 if(id==='spicy'&&/\bsin picante\b/.test(text)&&!/ligeramente picante/.test(text))return false;
 return group.pattern.test(group.identityOnly?identity:text);
}
export function pendingDiscards(products,decisions,{groups=[],categories=[],query=''}={}){
 const text=normalize(query.trim());
 return products.filter(product=>!decisions[product.id]&&(groups.some(id=>matchesGroup(product,id))||categories.includes(product.category)||(text&&normalize(product.name+' '+product.category+' '+product.description).includes(text))));
}
export function selectionItems(products,state,mode='chosen'){
 return products.filter(product=>state.decisions[product.id]==='yes'&&(mode==='favorites'||state.winners[product.kind]===product.id));
}
export function selectionPages(items,size=6){
 const pages=[];for(let i=0;i<items.length;i+=size)pages.push(items.slice(i,i+size));return pages;
}
