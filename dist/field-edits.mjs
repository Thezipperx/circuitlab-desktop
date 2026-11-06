export class FieldEdits {
 constructor(){this.drafts=new Map();}
 key(owner,el){return `${owner}:${el.dataset.property?'property':el.dataset.rating?'rating':'wire'}:${el.dataset.property||el.dataset.rating||el.dataset.wireProperty}`;}
 input(owner,el){this.drafts.set(this.key(owner,el),{text:el.value,error:''});el.dataset.dirty='true';}
 get(owner,el){return this.drafts.get(this.key(owner,el));}
 clear(owner,el){this.drafts.delete(this.key(owner,el));el.dataset.dirty='false';}
 error(owner,el,message){this.drafts.set(this.key(owner,el),{text:el.value,error:message});}
 reset(){this.drafts.clear();}
}
