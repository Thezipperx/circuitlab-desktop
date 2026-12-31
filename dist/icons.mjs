const paths={select:'M5 3L18 14H12L9 20Z',wire:'M3 5H10V17H21',pan:'M12 3V21M3 12H21M9 6L12 3L15 6M9 18L12 21L15 18M6 9L3 12L6 15M18 9L21 12L18 15',rotate:'M5 8A8 8 0 1 1 4 15M5 3V8H10',delete:'M3 6H21M9 6V3H15V6M6 6L7 21H17L18 6M10 10V17M14 10V17',undo:'M8.5 5L4 9.5L8.5 14M4 9.5H14.7A5 5 0 0 1 14.7 19.5H9',redo:'M15.5 5L20 9.5L15.5 14M20 9.5H9.3A5 5 0 0 0 9.3 19.5H15',grid:'M3 3H21V21H3ZM3 9H21M3 15H21M9 3V21M15 3V21',fit:'M8 3H3V8M16 3H21V8M21 16V21H16M8 21H3V16'};
paths.copy='M8 8H21V21H8ZM16 8V3H3V16H8';paths.paste='M9 4H5V21H19V4H15M9 2H15V6H9ZM8 11H16M8 15H16';paths.duplicate='M8 8H21V21H8ZM16 8V3H3V16H8M11 14H18M14.5 10.5V17.5';
Object.assign(paths,{
 measure:paths.measure||'M3 16L16 3L21 8L8 21ZM7 12L9 14M10 9L13 12M13 6L15 8',
 ground:'M12 3V12M5 12H19M8 16H16M10.5 20H13.5',netlabel:'M3 7H14L20 12L14 17H3Z',probe:'M4 20L10 14M9 9L15 15M12 6L18 12M12 6L15 3L21 9L18 12M9 9L7 11L13 17L15 15',note:'M5 5H19M12 5V20M9 20H15',
 zoomIn:'M10 3A7 7 0 1 0 10 17A7 7 0 1 0 10 3ZM21 21L15 15M7 10H13M10 7V13',zoomOut:'M10 3A7 7 0 1 0 10 17A7 7 0 1 0 10 3ZM21 21L15 15M7 10H13',
});
// Drawn here, since not every system has a letter for them.
Object.assign(paths,{
 detach:'M9 9H20V20H9ZM15 9V4H4V15H9',attach:'M4 4H20V20H4ZM4 14H20',expand:'M7 14L12 9L17 14',collapse:'M7 10L12 15L17 10',minus:'M6 12H18',maximize:'M5 5H19V19H5Z',restore:'M5 9H15V19H5ZM9 9V5H19V15H15',close:'M6 6L18 18M18 6L6 18',
 alignLeft:'M4 3V21M8 7H20M8 16H15',alignCenter:'M12 3V21M5 7H19M8 16H16',alignRight:'M20 3V21M4 7H16M9 16H16',alignTop:'M3 4H21M7 8V20M16 8V15',alignMiddle:'M3 12H21M7 5V19M16 8V16',alignBottom:'M3 20H21M7 4V16M16 9V16',
});
// The signs that go beside a word. As letters each system draws them of another size and at another height.
Object.assign(paths,{
 next:'M9.5 6.5L15 12L9.5 17.5',play:'M8 5.5V18.5L18.5 12Z',pause:'M7 5.5H10V18.5H7ZM14 5.5H17V18.5H14Z',stop:'M7 7H17V17H7Z',code:'M9 7L4 12L9 17M15 7L20 12L15 17',
 download:'M12 4V15.5M7 10.5L12 15.5L17 10.5M5 20H19',upload:'M12 15.5V4M7 9L12 4L17 9M5 20H19',plus:'M12 5V19M5 12H19',less:'M5 12H19',arrow:'M4 12H20M14 6L20 12L14 18',folder:'M3 5.5H9.5L12 8.5H21V19H3Z',
 save:'M4 4H16L20 8V20H4ZM8 4V9H15.5V4M8 20V13.5H16V20',search:'M10.5 4A6.5 6.5 0 1 0 10.5 17A6.5 6.5 0 1 0 10.5 4ZM20 20L15.2 15.2',check:'M5 12.5L10 17.5L19 7',wave:'M3 12C5.2 4.5 8.6 4.5 12 12S18.8 19.5 21 12',
 help:'M12 3A9 9 0 1 0 12 21A9 9 0 1 0 12 3ZM9.4 9.6A2.7 2.7 0 1 1 12 12.4V13.8M12 16.9V17',info:'M12 3A9 9 0 1 0 12 21A9 9 0 1 0 12 3ZM12 11V16.5M12 7.7V7.8',error:'M12 3A9 9 0 1 0 12 21A9 9 0 1 0 12 3ZM9 9L15 15M15 9L9 15',warning:'M12 4.5L21 19.5H3ZM12 10V14.3M12 16.8V16.9',
 led:'M9.5 17.5V15A6 6 0 1 1 14.5 15V17.5ZM10 20.5H14M12 14.5V11M10 9.5L12 11L14 9.5',panels:'M3 4.5H21V19.5H3ZM9 4.5V19.5M9 14H21',chart:'M4 4V20H20M7 9H11.5C14 9 14 16.5 18.5 16.5',
 star:'M12 4L14.4 9.2L20 9.9L15.9 13.8L16.9 19.5L12 16.7L7.1 19.5L8.1 13.8L4 9.9L9.6 9.2Z',starred:'M12 4L14.4 9.2L20 9.9L15.9 13.8L16.9 19.5L12 16.7L7.1 19.5L8.1 13.8L4 9.9L9.6 9.2Z',
});
const solid=new Set(['play','pause','stop','starred']);
/** Draws the icons of a page: each `data-icon` says which one goes in its place. */
export function drawIcons(root=document){for(const e of root.querySelectorAll('[data-icon]'))e.outerHTML=icon(e.dataset.icon);}
export const icon=name=>`<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path d="${paths[name]||paths.select}" fill="${solid.has(name)?'currentColor':'none'}" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
