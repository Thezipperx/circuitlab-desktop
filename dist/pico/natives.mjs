// What the headers of the Pico SDK declare and the machine does by itself: pins, time, interrupts, the converter and the buses.
// The PIO, the DMA and the PWM are written in C over their registers, in headers.mjs.
import {RETRY} from '../c/machine.mjs';
import {library,formatOf,formatFrom} from '../c/library.mjs';
import {Halt,LEVEL,OUT,UP,DOWN,IN,SIO} from './machine.mjs';
import {SPI,I2C} from './units.mjs';

const TIMEOUT=-2,GENERIC=-1,encode=t=>[...new TextEncoder().encode(t)],INT=5;
function print(vm,s,text){const bytes=[];for(const b of encode(text)){if(b===10)bytes.push(13);bytes.push(b);}vm.busy(s,vm.us(s,4+.1*bytes.length));vm.units.say(s,bytes);}
/** What was typed in the monitor and nobody took yet. */
const typed=s=>s.typed?s.typed.list.length-s.typed.at:0,take=s=>{const {list,at}=s.typed;s.typed={list,at:at+1};return list[at];};
/** The oscillator of the PLL and its two dividers that give a frequency from the 12 MHz crystal, or null. */
function reaches(hz){for(let n=320;n>=16;n--){const vco=12e6*n;if(vco<750e6||vco>1600e6)continue;for(let a=7;a;a--)for(let b=a;b;b--)if(vco/(a*b)===hz)return {vco,a,b};}return null;}
const pinOk=n=>{if(!(n>=0&&n<30))throw new Halt(`GPIO${n} no existe: van de 0 a 29`);};
/** Something that takes its time: it is started once, and whoever asked waits until it is over. */
function job(vm,s,start,over){const {v}=s;if(!v.job){const j=start();if(typeof j==='number')return j;v.job=j;}const w=over(v.job);if(w===RETRY){vm.hold(s);return RETRY;}v.job=null;return w;}

export function natives(){
 const out=library(),add=(name,run)=>out.set(name,run),many=(names,run)=>{for(const n of names)add(n,run);};
 // ---- Texts: the monitor is the USB of the board ----
 add('printf',(vm,s,f,...v)=>{const t=formatOf(vm,s,f,v);print(vm,s,t);return t.length;});add('vprintf',(vm,s,f,a)=>{const t=formatFrom(vm,s,f,a);print(vm,s,t);return t.length;});many(['puts','puts_raw'],(vm,s,t)=>{print(vm,s,vm.text(s,t)+'\n');return 0;});many(['putchar','putchar_raw'],(vm,s,c)=>{print(vm,s,String.fromCharCode(c&255));return c&255;});
 add('getchar_timeout_us',(vm,s,n)=>{if(typed(s)){s.v.job=null;return take(s);}const now=vm.micros(s);if(!s.v.job)s.v.job={until:now+n};if(now>=s.v.job.until){s.v.job=null;return TIMEOUT;}s.v.wait=s.cycle+Math.min(vm.us(s,1000),Math.max(1,vm.us(s,s.v.job.until-now)));return RETRY;});add('getchar',(vm,s)=>{if(typed(s))return take(s);vm.hold(s);return RETRY;});
 many(['panic','__panic'],(vm,s,f,...v)=>{throw new Halt('El programa se detuvo (panic): '+formatOf(vm,s,f,v));});
 // ---- Pins ----
 const pin=(n,s,on,off,vm)=>{pinOk(n);vm.units.configure(s,n,on,off);};
 add('gpio_init',(vm,s,n)=>{pin(n,s,IN,OUT|LEVEL,vm);vm.units.select(s,n,SIO);s.cycle+=20;});add('gpio_set_function',(vm,s,n,f)=>{pin(n,s,IN,0,vm);vm.units.select(s,n,f);s.cycle+=12;});add('gpio_get_function',(vm,s,n)=>{pinOk(n);return s.func[n];});
 add('gpio_set_dir',(vm,s,n,on)=>{pin(n,s,on?OUT:0,on?0:OUT,vm);s.cycle+=2;if(s.func[n]!==SIO)vm.note(s,`GPIO${n}: gpio_set_dir no alcanza sin un gpio_init(${n}) antes.`);});add('gpio_get_dir',(vm,s,n)=>+!!(s.g[n]&OUT));add('gpio_put',(vm,s,n,v)=>{pin(n,s,v?LEVEL:0,v?0:LEVEL,vm);s.cycle+=2;});add('gpio_get',(vm,s,n)=>{pinOk(n);s.cycle+=2;return vm.units.read(s,n);});add('gpio_get_out_level',(vm,s,n)=>+!!(s.g[n]&LEVEL));
 add('gpio_set_pulls',(vm,s,n,up,down)=>{pin(n,s,(up?UP:0)|(down?DOWN:0),(up?0:UP)|(down?0:DOWN),vm);s.cycle+=6;});add('gpio_set_input_enabled',(vm,s,n,on)=>pin(n,s,on?IN:0,on?0:IN,vm));
 add('__pins',(vm,s,how,dir,v,mask)=>{s.cycle+=2;vm.pins(s,how,dir?OUT:LEVEL,v>>>0,mask>>>0);});add('gpio_get_all',(vm,s)=>{s.cycle+=2;return vm.load(s,0xd0000004);});
 add('gpio_set_irq_enabled',(vm,s,n,what,on)=>{pinOk(n);const old=s.masks[n]||0,mask=on?old|what:old&~what,{[n]:_,...rest}=s.masks;s.masks=mask?{...rest,[n]:mask}:rest;s.raised={...s.raised,[n]:0};if(mask)vm.units.listen(s,'gpio'+n,{kind:'edge',pin:n});else vm.units.forget(s,'gpio'+n);s.look=true;s.again=true;});
 add('gpio_set_irq_callback',(vm,s,f)=>{s.callback=f?vm.functionOf(f):-1;});add('gpio_get_irq_event_mask',(vm,s,n)=>vm.events(s,n));add('gpio_acknowledge_irq',(vm,s,n,what)=>{s.raised={...s.raised,[n]:(s.raised[n]||0)&~what};});
 // ---- Interrupts ----
 add('irq_set_exclusive_handler',(vm,s,n,f)=>{if(s.irqs[n]?.length)throw new Halt(`irq_set_exclusive_handler: la interrupción ${n} ya tiene quien la atienda`);s.irqs={...s.irqs,[n]:[{index:vm.functionOf(f),order:0,alone:true}]};});
 // The one with the highest order goes first.
 add('irq_add_shared_handler',(vm,s,n,f,order)=>{const list=s.irqs[n]||[];if(list[0]?.alone)throw new Halt(`irq_add_shared_handler: la interrupción ${n} ya tiene quien la atienda sola`);s.irqs={...s.irqs,[n]:[...list,{index:vm.functionOf(f),order:order&255}].sort((a,b)=>b.order-a.order)};});add('irq_remove_handler',(vm,s,n,f)=>{const i=vm.functionOf(f);s.irqs={...s.irqs,[n]:(s.irqs[n]||[]).filter(h=>h.index!==i)};});
 add('irq_set_enabled',(vm,s,n,on)=>{s.enabled=on?(s.enabled|1<<n)>>>0:(s.enabled&~(1<<n))>>>0;s.look=true;s.again=true;});add('irq_is_enabled',(vm,s,n)=>s.enabled>>>n&1);
 add('save_and_disable_interrupts',(vm,s)=>{const old=s.locked;s.locked=1;return old;});many(['restore_interrupts','restore_interrupts_from_disabled'],(vm,s,old)=>{s.locked=old;s.look=true;s.again=true;});
 add('__wfi',(vm,s)=>{const {v}=s;if(!v.job)v.job={wfi:s.taken};if(s.taken===v.job.wfi){vm.hold(s);return RETRY;}v.job=null;return 0;});// An event that is already there is not waited for; an interrupt that ends leaves one.
 add('__sev',(vm,s)=>{s.event=true;s.cycle+=1;});add('__wfe',(vm,s)=>{if(s.event){s.event=false;s.cycle+=1;return 0;}vm.hold(s);return RETRY;});add('__in_isr',(vm,s)=>+!!s.inIsr);
 // ---- Time ----
 add('time_us_64',(vm,s)=>BigInt(vm.micros(s)));add('time_us_32',(vm,s)=>vm.micros(s)>>>0);const wait=(vm,s,us)=>{const n=vm.us(s,us);if(n>0)s.v.wait=Math.max(s.v.wait,s.cycle)+n;};many(['sleep_us','busy_wait_us'],wait);add('busy_wait_us_32',wait);many(['sleep_ms','busy_wait_ms'],(vm,s,n)=>wait(vm,s,n*1000));add('busy_wait_at_least_cycles',(vm,s,n)=>{s.v.wait=Math.max(s.v.wait,s.cycle)+n;});many(['sleep_until','busy_wait_until'],(vm,s,t)=>wait(vm,s,Math.max(0,Number(t)-vm.micros(s))));
 const id=s=>s.alarmed=(s.alarmed||0)+1;
 add('__alarm_in',(vm,s,us,f,arg,past)=>{const at=vm.micros(s)+Number(us),n=id(s);if(us<=0n&&!past)return 0;vm.alarm(s,{id:n,at,index:vm.functionOf(f),args:[n,arg]});s.again=true;return n;});
 // A repeating timer is a structure of the program: {delay_us, alarm_id, callback, user_data}.
 add('__repeat',(vm,s,every,f,arg,t)=>{const n=id(s);vm.write(s,7,t,every);vm.write(s,INT,t+8,n);vm.write(s,4,t+12,f);vm.write(s,4,t+16,arg);const step=Number(every);vm.alarm(s,{id:n,at:vm.micros(s)+Math.abs(step),every:step,index:vm.functionOf(f),args:[t],repeating:t});s.again=true;return 1;});
 add('cancel_alarm',(vm,s,n)=>{const i=s.alarms.findIndex(a=>a?.id===n);if(i<0)return 0;vm.units.set(s,'alarms',i,null);vm.units.schedule(s);return 1;});add('cancel_repeating_timer',(vm,s,t)=>{const n=vm.read(s,INT,t+8),i=s.alarms.findIndex(a=>a?.id===n);vm.write(s,INT,t+8,0);if(i<0)return 0;vm.units.set(s,'alarms',i,null);vm.units.schedule(s);return 1;});
 // ---- Clocks ----
 add('set_sys_clock_hz',(vm,s,hz,must)=>{if(!reaches(hz)){if(must)throw new Halt(`set_sys_clock: el PLL no llega justo a ${hz/1e6} MHz desde su cristal de 12 MHz`);return 0;}vm.units.clock(s,hz,48e6);if(hz>200e6)vm.note(s,`El reloj va a ${hz/1e6} MHz: fuera de lo que garantiza el RP2040, que es 200 MHz.`);s.again=true;return 1;});const check=(vm,s,hz,...to)=>{const found=reaches(hz);if(found)[found.vco,found.a,found.b].forEach((v,i)=>vm.write(s,4,to[i],v));return +!!found;};add('check_sys_clock_hz',check);add('check_sys_clock_khz',(vm,s,khz,...to)=>check(vm,s,khz*1000,...to));add('clock_get_hz',(vm,s,n)=>n===5?s.hz:n===6?s.peri:n===4?12e6:n===9?46875:48e6);
 // ---- Converter ----
 add('adc_init',(vm,s)=>{s.channel=0;s.cycle+=100;});add('adc_gpio_init',(vm,s,n)=>{if(n<26||n>29)throw new Halt(`adc_gpio_init: GPIO${n} no tiene conversor. Lo tienen GPIO26 a GPIO29`);vm.units.select(s,n,31);vm.units.configure(s,n,0,UP|DOWN|IN);});add('adc_select_input',(vm,s,n)=>{if(n>4)throw new Halt('adc_select_input: hay canales del 0 al 4');s.channel=n;});add('adc_get_selected_input',(vm,s)=>s.channel);
 add('adc_read',(vm,s)=>{s.need={pin:s.channel===4?null:26+s.channel,time:2e-6};s.stop=true;s.again=true;return 0;});
 // ---- Serial ports ----
 const port=(vm,s,n)=>{const u=s.uarts[n];if(!u)throw new Halt(`uart${n}: falta uart_init`);return u;};
 add('__uart_init',(vm,s,n,baud)=>{const div=Math.max(1,Math.round(s.peri*4/baud)/64),real=s.peri/16/div;vm.units.openUart(s,n,{baud:real});return Math.round(real);});add('__uart_format',(vm,s,n,bits,stops,parity)=>{const u=port(vm,s,n);vm.units.set(s,'uarts',n,{...u,bits,stops,parity:parity===1?2:parity===2?1:0});});
 add('__uart_write',(vm,s,n,p,k)=>{const u=port(vm,s,n),{v}=s,at=v.job?.sent??0;if(u.tx===null)vm.note(s,`uart${n}: ningún pin tiene su TX (gpio_set_function).`);const room=Math.max(0,32-u.queue.length),part=Math.min(room,k-at);if(part)vm.units.send(s,n,[...vm.bytes(s,p+at,part)]);if(at+part<k){v.job={sent:at+part};v.wait=s.cycle+8*vm.units.bit(u);return RETRY;}v.job=null;s.cycle+=20;return 0;});
 add('__uart_state',(vm,s,n,what)=>{const u=port(vm,s,n);return what===0?+!!u.got.length:what===1?+(u.queue.length<32):+(u.at>=0);});add('__uart_getc',(vm,s,n)=>{const u=port(vm,s,n);if(!u.got.length){vm.hold(s);return RETRY;}vm.units.set(s,'uarts',n,{...u,got:u.got.slice(1)});return u.got[0];});add('__uart_drain',(vm,s,n)=>{const u=port(vm,s,n);if(u.at>=0){s.v.wait=s.cycle+vm.units.bit(u);return RETRY;}return 0;});add('__uart_irq',(vm,s,n,rx,tx)=>{vm.units.set(s,'uarts',n,{...port(vm,s,n),asks:!!rx,offers:!!tx});s.look=true;});
 // ---- I²C, as master ----
 add('__i2c_init',(vm,s,n,hz)=>{const real=s.hz/Math.floor((s.hz+hz/2)/hz);s.buses={...s.buses,['i2c'+n]:real};s.cycle+=200;return Math.round(real);});
 // Between two transfers without a stop, the bus stays taken.
 add('__i2c_move',(vm,s,n,address,p,k,stay,limit,reads)=>job(vm,s,()=>{
  const hz=s.buses['i2c'+n];if(!hz)throw new Halt(`i2c${n}: falta i2c_init`);const sda=vm.units.pinOf(s,I2C,n,'sda'),scl=vm.units.pinOf(s,I2C,n,'scl');if(sda<0||scl<0){vm.note(s,`i2c${n}: faltan sus pines. SDA y SCL se eligen con gpio_set_function(pin, GPIO_FUNC_I2C).`);return GENERIC;}
  const ops=['start',{write:address<<1&255|(reads?1:0),check:true},...(reads?[{read:k,last:true}]:[...vm.bytes(s,p,k)].map(b=>({write:b,check:true}))),...(stay?[]:['stop'])];vm.units.startI2c(s,n,{sda,scl,speed:hz,ops,stretch:.5,...(limit>=0n?{until:s.cycle+vm.us(s,Number(limit))}:{})});return {i2c:n};
 },()=>{const b=s.i2c[n];if(!b.done)return RETRY;if(b.error==='timeout')return TIMEOUT;if(b.failed)return GENERIC;if(reads)vm.put(s,p,b.got);return k;}));
 // ---- SPI, as master ----
 add('__spi_init',(vm,s,n,hz,keep)=>{let pre=2;while(pre<254&&s.peri>=(pre+2)*256*hz)pre+=2;let post=256;while(post>1&&s.peri/(pre*(post-1))<=hz)post--;const real=s.peri/(pre*post);const old=keep&&s.buses['spi'+n]||{bits:8,mode:0};s.buses={...s.buses,['spi'+n]:{...old,half:pre*post/2*s.hz/s.peri}};if(s.spiMode[n]!==old.mode){const m=s.spiMode.slice();m[n]=old.mode;s.spiMode=m;const clock=vm.units.pinOf(s,SPI,n,'sclk');if(clock>=0)vm.units.drive(s,clock,old.mode>>1);}s.cycle+=200;return Math.round(real);});
 add('__spi_format',(vm,s,n,bits,mode)=>{const b=s.buses['spi'+n];if(!b)throw new Halt(`spi${n}: falta spi_init`);if(bits<4||bits>16)throw new Halt('spi_set_format: de 4 a 16 bits');s.buses={...s.buses,['spi'+n]:{...b,bits,mode}};const m=s.spiMode.slice();m[n]=mode;s.spiMode=m;const clock=vm.units.pinOf(s,SPI,n,'sclk');if(clock>=0)vm.units.drive(s,clock,mode>>1);});
 add('__spi_move',(vm,s,n,from,to,k,size,fill)=>job(vm,s,()=>{
  const b=s.buses['spi'+n];if(!b)throw new Halt(`spi${n}: falta spi_init`);const at=wire=>vm.units.pinOf(s,SPI,n,wire),sclk=at('sclk'),cs=at('cs'),bits=k*b.bits,data=new Uint8Array(Math.ceil(bits/8));if(sclk<0)vm.note(s,`spi${n}: ningún pin tiene su reloj (gpio_set_function).`);if(!k)return 0;
  for(let i=0;i<k;i++){const v=from?vm.read(s,size===2?2:0,from+size*i):fill;for(let j=0;j<b.bits;j++)if(v>>b.bits-1-j&1){const q=i*b.bits+j;data[q>>3]|=128>>(q&7);}}
  vm.units.drive(s,cs,0);vm.units.startSpi(s,n,{sclk,mosi:at('mosi'),miso:at('miso'),cs:-1,mode:b.mode,bits,data,half:b.half});return {spi:n,cs,wide:b.bits};
 },j=>{const q=s.spi[n];if(!q.done)return RETRY;vm.units.drive(s,j.cs,1);if(to)for(let i=0;i<k;i++){let v=0;for(let b=0;b<j.wide;b++){const at=i*j.wide+b;v=v*2+(q.out[at>>3]>>7-(at&7)&1);}vm.write(s,size===2?2:0,to+size*i,v);}return k;}));
 // ---- PIO and DMA: only what waits, or what the SDK does in the middle of other things ----
 const block=at=>(at-0x50200000)/0x100000,machineOf=(p,i)=>{const n=block(p);if(n!==0&&n!==1)throw new Halt('PIO: lo que recibió no es pio0 ni pio1');if(!(i>=0&&i<4))throw new Halt(`PIO: no hay máquina de estados ${i}`);return n;};
 add('pio_sm_put',(vm,s,p,i,v)=>{s.cycle+=3;vm.units.pio.put(s,machineOf(p,i),i,v);});add('pio_sm_get',(vm,s,p,i)=>{s.cycle+=3;return vm.units.pio.take(s,machineOf(p,i),i);});
 add('pio_sm_put_blocking',(vm,s,p,i,v)=>{const n=machineOf(p,i);if(!vm.units.pio.canPut(s,n,i)){vm.hold(s);return RETRY;}s.cycle+=6;vm.units.pio.put(s,n,i,v);return 0;});add('pio_sm_get_blocking',(vm,s,p,i)=>{const n=machineOf(p,i);if(!vm.units.pio.canTake(s,n,i)){vm.hold(s);return RETRY;}s.cycle+=6;return vm.units.pio.take(s,n,i);});
 add('__pio_pins',(vm,s,p,dirs,v,mask)=>{const n=machineOf(p,0);vm.units.pio.set(s,vm.units.pio.of(s,n),n,dirs?'oe':'out',v>>>0,mask>>>0);s.cycle+=20;});
 add('dma_channel_wait_for_finish_blocking',(vm,s,i)=>{if(s.dma?.ch[i]?.busy){vm.hold(s);return RETRY;}return 0;});
 add('multicore_launch_core1',()=>{throw new Halt('El segundo núcleo (multicore_launch_core1) no se simula: el programa corre en el núcleo 0');});
 add('watchdog_reboot',()=>{throw new Halt('El programa pidió reiniciar la placa: usá el botón de reinicio de la simulación');});
 return out;
}
