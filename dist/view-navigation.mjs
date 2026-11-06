// Zoom about a chosen point. The workspace can be larger than any fitted sheet.
export function zoomView(view,factor,anchor={x:view.x+view.w/2,y:view.y+view.h/2}){
 if(!Number.isFinite(factor)||factor<=0)return view;
 const w=Math.max(40,Math.min(1e8,view.w*factor)),ratio=w/view.w;
 return {x:anchor.x-(anchor.x-view.x)*ratio,y:anchor.y-(anchor.y-view.y)*ratio,w,h:view.h*ratio};
}
