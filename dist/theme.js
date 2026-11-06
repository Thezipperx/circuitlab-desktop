// Run before styles paint to restore the chosen appearance without a light flash.
(()=>{
 const root=document.documentElement,key='circuitlab-theme';let theme='light';
 try{if(localStorage.getItem(key)==='dark')theme='dark';}catch{}
 const moon='<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20.2 14.3A8.8 8.8 0 0 1 9.7 3.8 8.8 8.8 0 1 0 20.2 14.3Z"/></svg>';
 const sun='<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M2 12h2m16 0h2M4.9 4.9l1.4 1.4m11.4 11.4 1.4 1.4M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/></svg>';
 function apply(){
  root.dataset.theme=theme;
  const meta=document.querySelector('meta[name="theme-color"]');if(meta)meta.content=theme==='dark'?'#142432':'#087f78';
  const button=document.getElementById('theme-toggle');if(!button)return;
  const action=theme==='dark'?'Activar tema claro':'Activar tema oscuro';button.setAttribute('aria-label',action);button.setAttribute('title',action);button.setAttribute('aria-pressed',String(theme==='dark'));button.innerHTML=theme==='dark'?sun:moon;
 }
 apply();document.addEventListener('DOMContentLoaded',()=>{apply();document.getElementById('theme-toggle')?.addEventListener('click',()=>{theme=theme==='dark'?'light':'dark';apply();try{localStorage.setItem(key,theme);}catch{}});},{once:true});
})();
