// The voltage of a few lines at every step of the calculation, whatever else happens in the circuit. A capture keeps so many edges among
// all its parts, and in a large circuit those of a bus get lost among the others: whoever reads the bus needs all of them.
const STILL=.01,MOST=16e6;
/** A line is {key, at, from}: where it is measured and against what, each one as [part, terminal] or null for the reference. */
export class Trail{
 constructor(lines,cp,active=null){
  const place=active?new Map(active.map((node,k)=>[node,k])):null,node=end=>{if(!end)return -1;const n=cp[end[0]]?.[end[1]];return n===undefined?NaN:n<0?-1:place?place.get(n)??NaN:n;};
  this.lines=lines.map(({key,at,from})=>({key,a:node(at),b:node(from)})).filter(l=>!Number.isNaN(l.a)&&!Number.isNaN(l.b));this.now=new Float64Array(this.lines.length);this.kept=new Float64Array(this.lines.length).fill(NaN);
  this.width=this.lines.length+1;this.data=new Float64Array(1024*this.width);this.rows=0;this.time=NaN;this.waiting=false;this.whole=true;
 }
 /** A step that was accepted. Where nothing moves only its two ends are kept, so that what comes next starts from the last of them. */
 add(time,nodes){
  const {lines,now,kept}=this;let moved=false;const before=this.waiting?now.slice():null,then=this.time;
  for(let k=0;k<lines.length;k++){const {a,b}=lines[k],v=(a<0?0:nodes[a])-(b<0?0:nodes[b]);now[k]=v;if(!(Math.abs(v-kept[k])<STILL))moved=true;}
  this.time=time;this.waiting=!moved;if(!moved)return;if(before)this.put(then,before);this.put(time,now);kept.set(now);
 }
 put(time,values){
  const {width}=this,at=this.rows*width;if(at+width>MOST){this.whole=false;return;}this.rows++;if(at+width>this.data.length){const larger=new Float64Array(this.data.length*2);larger.set(this.data);this.data=larger;}this.data[at]=time;this.data.set(values,at+1);
 }
 finish(){
  if(this.waiting)this.put(this.time,this.now);const {rows,width,data}=this,column=k=>Float64Array.from({length:rows},(_,r)=>data[r*width+k]);
  return {keys:this.lines.map(l=>l.key),times:column(0),values:this.lines.map((_,k)=>column(k+1)),whole:this.whole};
 }
}
/** The waves of some lines, by their key, if they were followed whole: {times, values}. */
export function followed(result,keys){
 const trail=result?.followed,at=keys.map(key=>trail?.whole?trail.keys.indexOf(key):-1);return at.length&&at.every(k=>k>=0)&&trail.times.length?{times:trail.times,values:at.map(k=>trail.values[k])}:null;
}
/** Several stretches of the same lines, one after the other. */
export function joinTrails(list){
 const all=list.filter(Boolean);if(all.length<2)return all[0]||null;const join=parts=>{const out=new Float64Array(parts.reduce((n,p)=>n+p.length,0));let at=0;for(const p of parts){out.set(p,at);at+=p.length;}return out;};
 return {keys:all[0].keys,times:join(all.map(t=>t.times)),values:all[0].keys.map((_,k)=>join(all.map(t=>t.values[k]))),whole:all.every(t=>t.whole)};
}
