// Fields and waves against the formulas of the books: a long wire, a ring, a small loop and a short antenna.
import test from 'node:test';
import assert from 'node:assert/strict';
import {Wires,fieldAt,strength,fieldMap,radiated,component,peaks,transform,decibels,volts,limitAt,LIMITS,VACUUM,ETA,LIGHT} from '../dist/emission.mjs';

const near=(a,b,part,what='')=>assert.ok(Math.abs(a-b)<=part*Math.abs(b)+1e-18,`${what} ${a} en vez de ${b}`);
const ring=(radius,current,z=0,sides=96)=>{const w=new Wires();for(let i=0;i<sides;i++){const a=2*Math.PI*i/sides,b=2*Math.PI*(i+1)/sides;w.add(radius*Math.cos(a),radius*Math.sin(a),z,radius*Math.cos(b),radius*Math.sin(b),z,current);}return w.packed();};
const one=(...args)=>{const w=new Wires();w.add(...args);return w.packed();};

test('el campo de un cable largo, de un trozo y de un anillo es el de los libros',()=>{
 for(const d of [.001,.02,.3])near(strength(fieldAt(0,d,0,one(-500,0,0,500,0,0,2))),2/(2*Math.PI*d),d<.01?.01:1e-4,`cable a ${d} m`);
 // The right hand: a current towards +x makes a field towards +z at +y.
 assert.ok(fieldAt(0,.01,0,one(-1,0,0,1,0,0,1))[4]>0);
 near(strength(fieldAt(0,.05,0,one(-.05,0,0,.05,0,0,1))),1/(4*Math.PI*.05)*2*Math.SQRT1_2,1e-4,'a un costado de un trozo');
 for(const z of [0,.01,.08])near(fieldAt(0,0,z,ring(.03,1.5))[4],1.5*.03**2/(2*(.03**2+z*z)**1.5),2e-3,`anillo a ${z} m`);
});
test('dos cables de ida y vuelta casi se anulan, y un mapa es el campo de cada punto',()=>{
 const w=new Wires();w.add(-1,0,0,1,0,0,1);w.add(-1,1e-3,0,1,1e-3,0,-1);const both=w.packed(),d=.05;near(strength(fieldAt(0,5e-4,d,both)),1e-3/(2*Math.PI*d*d),.01);
 const map=fieldMap(both,{x0:-.1,y0:-.1,x1:.1,y1:.1,z:.01,nx:8,ny:6});near(map[(2*8+5)*6+4],fieldAt(-.1+.2*5.5/8,-.1+.2*2.5/6,.01,both)[4],1e-6);
});
test('una espira chica y una antena corta radian lo que dicen sus fórmulas',()=>{
 // E = 1.316e-14·f²·A·I/r for a loop, and 6.28e-7·f·L·I/r for a short wire, in the best direction and with nothing around.
 for(const f of [30e6,100e6,300e6]){const a=.005;near(radiated(ring(a,.01),f,3).field,1.316e-14*f*f*Math.PI*a*a*.01/3,.02,`espira a ${f}`);near(radiated(one(0,0,-.005,0,0,.005,.001),f,3).field,6.28e-7*f*.01*.001/3,.01,`antena a ${f}`);}
 near(decibels(100e-6),40,1e-9);near(volts(40),1e-4,1e-9);
});
test('la misma fórmula sirve de cerca y de lejos, con su demora',()=>{
 const f=200e6,w=ring(.004,.02),r=6,k=2*Math.PI*f/LIGHT;near(ETA*strength(fieldAt(r,0,0,w,f)),radiated(w,f,r).field,.03);
 // Half a wavelength further, the field has turned over.
 const L=LIGHT/f,A=fieldAt(3,0,0,w,f),B=fieldAt(3+L/2,0,0,w,f);assert.ok(A[4]*B[4]+A[5]*B[5]<0);
 const loop=Math.PI*.004**2*.02,exact=x=>loop*k*k/(4*Math.PI*x)*Math.hypot(1-1/(k*x)**2,1/(k*x));for(const x of [.1,.3,1])near(strength(fieldAt(x,0,0,w,f)),exact(x),.02,`a ${x} m`);
});
test('las rayas de una señal salen con su tamaño y su fase, aunque sus filas no sean parejas',()=>{
 const times=[],values=[];for(let t=0;t<1.001e-3;t+=2e-7*(1+.8*Math.sin(t*1e5))){times.push(t);values.push(.3+2*Math.cos(2*Math.PI*2e4*t+.5)+.05*Math.sin(2*Math.PI*1.3e5*t));}
 const at=f=>component(times,values,f,1e-4,9e-4);near(at(0)[0],.3,1e-3);const [re,im]=at(2e4);near(Math.hypot(re,im),2,2e-3);near(Math.atan2(im,re),.5+2*Math.PI*2e4*1e-4-2*Math.PI*2,.02);near(Math.hypot(...at(1.3e5)),.05,.02);assert.ok(Math.hypot(...at(7e4))<2e-3);
 const found=peaks(times,[values],{from:1e-4,to:9e-4,most:1e6});near(found[0].frequency,2e4,2e-3);near(found[1].frequency,1.3e5,2e-3);near(found[0].size,2,.2);
 // Two turns and a half next to a large mean are heard too.
 const slow=peaks(times,[values.map((_,i)=>5+.1*Math.sin(2*Math.PI*2500*times[i]))],{from:0,to:1e-3});near(slow[0].frequency,2500,.1);
});
test('un pulso de flancos rectos tiene el espectro de un trapecio',()=>{
 // 1 A, 100 kHz, half on, 50 ns of rise, with a row at each corner and none between them.
 const T=1e-5,rise=5e-8,times=[],values=[];for(let k=0;k<20;k++)for(const [t,v]of [[0,0],[rise,1],[T/2,1],[T/2+rise,0]]){times.push(k*T+t);values.push(v);}times.push(20*T);values.push(0);
 for(const n of [1,3,51,201]){const f=n/T,want=2/(Math.PI*n)*Math.abs(Math.sin(Math.PI*f*rise)/(Math.PI*f*rise));near(Math.hypot(...component(times,values,f,2*T,18*T)),want,.02,`armónica ${n}`);}
});
test('la transformada devuelve lo que entra y los límites son los de cada banda',()=>{
 const n=64,re=Float64Array.from({length:n},(_,i)=>Math.cos(2*Math.PI*5*i/n)),im=new Float64Array(n);transform(re,im);near(re[5],n/2,1e-9);near(re[n-5],n/2,1e-9);assert.ok(Math.abs(re[6])<1e-9);
 assert.deepEqual([limitAt(LIMITS.fcc,5e7),limitAt(LIMITS.fcc,1e8),limitAt(LIMITS.fcc,5e8),limitAt(LIMITS.fcc,1e6),limitAt(LIMITS.cispr3,3e8)],[40,43.5,46,null,47]);near(VACUUM*LIGHT,376.73,1e-4);
});
