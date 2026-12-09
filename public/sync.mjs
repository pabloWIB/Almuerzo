export function delta(base={},next={}) {
 const changes={};for(const key of new Set([...Object.keys(base),...Object.keys(next)]))if(base[key]!==next[key])changes[key]=Object.hasOwn(next,key)?next[key]:null;
 return changes;
}
export function applyDelta(base={},changes={}){const next={...base};for(const [key,value] of Object.entries(changes)){if(value===null)delete next[key];else next[key]=value;}return next;}
export function mergeChanges(remote,base,local){
 const decisions=applyDelta(remote.decisions,delta(base.decisions,local.decisions));
 const winners=applyDelta(remote.winners,delta(base.winners,local.winners));
 for(const [kind,id] of Object.entries(winners))if(decisions[id]!=='yes')delete winners[kind];
 return {...local,decisions,winners};
}
