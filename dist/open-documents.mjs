// Which file and which board the circuit on screen belongs to. The history goes back past the moment when another circuit
// was opened, and then both have to go back with it: otherwise Save would write one circuit over the file of another.
const TAG='$document',tagOf=text=>Number(/"\$document":(\d+)\}$/.exec(text.slice(-40))?.[1])||0;
export class OpenDocuments{
 /** `session` is the one that knows the file, if there is one; `entries` gives the steps that the history still has. */
 constructor({boards,session=()=>null,entries=()=>[]}){Object.assign(this,{boards,session,entries});this.known=new Map();this.current=1;this.last=1;}
 hold(id){const s=this.session();this.known.set(this.current,{board:this.boards.of(id),file:s?.file??null,baseline:s?.baseline??null});}
 /** Another circuit takes the place of the one with this id. What it returns writes the step that brings it back. */
 leave(id){
  this.hold(id);const from=this.current,used=new Set([from,...this.entries().map(tagOf)]);for(const key of this.known.keys())if(!used.has(key))this.known.delete(key);
  this.current=++this.last;return project=>JSON.stringify({...project,[TAG]:from});
 }
 /** One step of the history: the circuit that it brings, what goes to the other side of it to come back, and whether it
  * belongs to another document. `arrive` is called once that circuit is on screen. */
 step(text,project){
  const {[TAG]:to,...next}=JSON.parse(text);if(to===undefined||to===this.current)return {next,here:JSON.stringify(project),crosses:false,arrive(){}};
  this.hold(project.id);const here=JSON.stringify({...project,[TAG]:this.current});
  return {next,here,crosses:true,arrive:()=>{const {board,file=null,baseline=null}=this.known.get(to)||{};this.current=to;this.boards.put(next.id,board);this.session()?.resume(file,baseline);}};
 }
}
