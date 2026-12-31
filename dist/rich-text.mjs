// The marks a text of the help or of a guide may carry: **bold**, `code`, {a key} and [a link](to a topic of the help).
export const esc=s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const MARKS=/`([^`]+)`|\*\*([^*]+)\*\*|\{([^}]+)\}|\[([^\]]+)\]\(([a-z]+)\)/g;
/** The text as markup. */
export function rich(text){
 let out='',from=0;
 for(const m of text.matchAll(MARKS)){out+=esc(text.slice(from,m.index));from=m.index+m[0].length;out+=m[1]?`<code>${esc(m[1])}</code>`:m[2]?`<b>${esc(m[2])}</b>`:m[3]?`<kbd>${esc(m[3])}</kbd>`:`<button type="button" class="link" data-help-page="${m[5]}">${esc(m[4])}</button>`;}
 return out+esc(text.slice(from));
}
/** The same text without its marks. */
export const plain=text=>text.replace(MARKS,(all,code,bold,key,link)=>code||bold||key||link);
