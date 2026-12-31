import {format} from './catalog.mjs';
import {stripLights} from './led-strip-layout.mjs';
import {boardSpecs} from './mcu-board.mjs';
import {busTypes} from './bus-devices.mjs';
import {lcdPicture} from './character-lcd.mjs';
import {oledPicture,oledOnArt,oledClose} from './oled-display.mjs';
import {relayArms} from './symbol-shapes.mjs';
export function deviceDetails(c,reading){const m=reading?.meta;if(!m||reading?.effect?.failed||!Object.keys(m).length)return [];const values=[];const add=(name,value,unit='')=>values.push([name,typeof value==='number'?format(value,unit):value]);if(Number.isFinite(m.meanPower)){add('Potencia instantánea',m.instantPower,'W');add('Potencia media',m.meanPower,'W');add('Energía',m.energy,'J');}if(Number.isFinite(m.charge))add('Carga',(m.charge*100).toFixed(1)+' %');if(Number.isFinite(m.photocurrent))add('Fotocorriente',m.photocurrent,'A');if(m.state===0||m.state===1)add('Estado Q',String(m.state));if(Number.isFinite(m.sum))add('Suma',String(m.sum));if(Number.isFinite(m.dissipatedPower))add('Pérdidas',m.dissipatedPower,'W');
 if(m.powered===false)add('Estado','Sin alimentación');if(m.referenceValid===false)add('Referencia','VREF inválida · conversión deshabilitada');if(c.type==='relay')add('Contacto',m.closed?'COM → NO':'COM → NC');
 if(c.type==='contactor'){add('Bobina',m.coilCurrent,'A');add('Polos de potencia',m.closed?'3 NO cerrados':'3 NO abiertos');add('Auxiliar 13–14',m.auxNO?'Cerrado':'Abierto');add('Auxiliar 21–22',m.auxNC?'Cerrado':'Abierto');}
 if(c.type==='limitswitch')add('Contacto',m.pressed?'Accionado · COM → NO':'Reposo · COM → NC');
 if(c.type==='transformer'){add('Primario',m.primaryVoltage,'V');add('Secundario',m.secondaryVoltage,'V');add('Corriente secundaria',m.secondaryCurrent,'A');}
 if(c.type==='motor'){add('Velocidad',m.rpm,'rpm');add('Par',m.torque,'N·m');add('Fuerza contraelectromotriz',m.backEmf,'V');if(m.stalled)add('Estado','Bloqueado por carga');}
 if(['motorac','motor3ac'].includes(c.type)){add('Velocidad',m.rpm,'rpm');add('Velocidad síncrona',m.synchronousRpm,'rpm');add('Deslizamiento',100*m.slip,'%');add('Par',m.torque,'N·m');add(c.type==='motor3ac'?'Tensión RMS entre líneas':'Tensión RMS',m.rmsVoltage,'V');add('Campo',m.alternating?m.phaseSequence:'Sin excitación alterna');}
 if(['solenoid','actuator'].includes(c.type)){add('Posición',m.position,'m');add('Carrera',m.stroke,'m');add('Fuerza',m.force,'N');add('Velocidad',m.velocity,'m/s');if(c.type==='solenoid')add('Estado',m.atLimit?'Tope extendido':m.active?'Atrayendo':'Retorno');else add('Estado',m.blocked?'Bloqueado':m.atStart?'Tope inicial':m.atEnd?'Tope final':'En carrera');}
 if(c.type==='servo'){add('Ángulo',m.angle,'°');add('Destino',m.target,'°');if(m.pulseWidth!==null)add('Último pulso',m.pulseWidth,'s');add('Estado',m.powered?(m.moving?'Moviéndose':'En posición'):'Sin alimentación');}
 if(c.type==='ohmmeter'){add('Resistencia',m.valid?format(m.resistance,'Ω'):'Sin medida');if(!m.valid)add('Motivo',m.reason);}
 if(c.type==='crystal')add('Resonancia',m.resonance,'Hz');
 if(['speaker','buzzer'].includes(c.type)){add('Excitación',m.active?'Activa':'Inactiva');if(c.type==='buzzer')add('Frecuencia nominal',m.frequency,'Hz');}
 if(c.type==='dip')add('Contactos',m.bits.map((on,i)=>(i+1)+': '+(on?'cerrado':'abierto')).join(' · '));
 if(['scr','triac'].includes(c.type))add('Conducción',m.latched?'Enclavado':m.active?'Conduciendo':'Bloqueado');
 if(c.type==='555')add('Salida',m.active?'Alta':'Baja');
 if(['counter','adc','dac','seven'].includes(c.type)&&m.code!==undefined)add('Código',String(m.code)+' · '+m.code.toString(2).padStart(4,'0'));
 if(c.type==='dff'){add('Q',m.q?'1':'0');if(m.conflict)add('PRE / CLR','Ambos activos: prioridad CLR');}
 if(c.type==='mux')add('Entrada seleccionada','D'+m.selected);
 if(m.elements>1){add('Mayor corriente interna',m.elementCurrent,'A');if(m.totalCurrent!==undefined)add('Corriente de los LED',m.totalCurrent,'A');}
 if(m.dutyCycle!==undefined&&m.dutyCycle!==null)add('Ciclo de trabajo',(m.dutyCycle*100).toFixed(1)+' %');
 if(['stepper','stepper6'].includes(c.type)){add('Ángulo',m.angle.toFixed(1)+'°');add('Pasos',m.steps.toFixed(1));add('Velocidad',m.rpm,'rpm');}
 if(Number.isFinite(m.switchingFrequency))add('Frecuencia',m.switchingFrequency,'Hz');
 if(c.type==='encoder'){add('Posición',m.clicks.toLocaleString('es-AR',{useGrouping:false,minimumFractionDigits:m.clicks%1?2:0,maximumFractionDigits:2})+' clics');add('Contactos',`A ${m.contactA?'cerrado':'abierto'} · B ${m.contactB?'cerrado':'abierto'}`);add('Pulsador',m.pressed?'Apretado':'Suelto');}
 if(c.type==='mains')add('Corriente a tierra',m.earthCurrent,'A');
 if(c.type==='buckmodule'){add('FB',m.feedback,'V');if(m.limiting)add('Estado','Limitando la corriente');}
 if(m.oled)add('Pantalla',!m.oled.on?'Apagada: falta el comando 0xAF':!m.oled.pump?'Sin bomba de carga: falta 0x8D, 0x14':Math.round(m.lit*100)+' % de los puntos encendidos');
 if(m.clock)add('Hora del reloj',m.clock);
 if(m.lines){m.lines.forEach((text,i)=>add('Fila '+(i+1),text.trimEnd()||'—'));if(m.contrast<.3)add('Contraste','Muy bajo: llevá V0 hacia masa');}
 if(m.written!==undefined)add('Bytes grabados',String(m.written));
 if(m.distance!==undefined)add('Distancia',m.distance+' cm');
 if(busTypes.includes(c.type)&&m.code!==undefined)add('Código',String(m.code));
 if(m.averaged)add('Conmutación','Promediada en el punto de operación');
 if(Number.isFinite(m.inputPower)){add('Salida',m.outputVoltage,'V');add('Potencia de entrada',m.inputPower,'W');}
 if(Number.isFinite(m.plateCurrent))add('Corriente de placa',m.plateCurrent,'A');
 if(['relay2','relaylatch'].includes(c.type))add('Contactos',m.closed?'COM → NO':'COM → NC');
 if(Array.isArray(m.outputs))add('Salidas',m.outputs.map(v=>v===null?'Z':v?'1':'0').join(' '));
 if(c.type==='display'){add('Dígito',m.digit??'—');add('Corriente total',m.totalCurrent,'A');}
 if(['regulator','regulatorneg'].includes(c.type))add('Regulación',m.regulated?'Dentro de margen':'Fuera de margen');
 if(boardSpecs[c.type]){add('Programa',m.reset?'En reset':m.dcFirmwareStopped?'Detenido en análisis DC':m.runtimeError?'Error':m.running?'Ejecutando':'Detenido');add('LED incorporado '+boardSpecs[c.type].light,m.led?'Encendido':'Apagado');add('Tiempo del micro',m.uptime,'s');if(m.cycles!==undefined){add('Ciclos del chip',Math.floor(m.cycles).toLocaleString('es-AR'));if(m.asleep)add('Consumo','Dormido');if(m.restarts)add('Reinicios',String(m.restarts));}if(m.runtimeError)add('Diagnóstico',m.runtimeError);if(m.budgetExhausted)add('Ejecución','Presupuesto por paso alcanzado');}
 if(c.type==='lm35'&&m.supplyValid===false)add('Alimentación','Fuera de especificación (< 4 V)');
 if(m.inputs&&!m.implicitSupply){add('Entradas',m.inputs.map((bit,i)=>(i?'B':'A')+': '+(bit?'1':'0')).join(' · '));add('Salida Y',m.powered?(m.active?'1':'0'):'Alta impedancia');}
 if(c.type==='cd4051'){add('Canal','X'+m.selected);add('Estado',m.enabled?'Conectado a COM':'Inhibido · alta impedancia');}
 if(c.type==='opampsupply')add('Salida',m.powered?(m.saturated?'En el límite de su excursión':'Lineal'):'Sin alimentación');
 if(c.type==='cd4066')add('Llave',m.active?'Cerrada':'Abierta');
 if(c.type==='bulb')add('Filamento',m.filamentTemperature,'K');
 if(c.type==='hallswitch'){add('Campo B',m.magneticField,'mT');add('Colector',m.active?'Activo · OUT bajo':'Liberado · requiere pull-up');}
 if(c.type==='rgbstrip'){add('Longitud',c.ledCount+' LED · '+format(m.lengthMeters,'m'));['R','G','B'].forEach((name,i)=>add('Corriente '+name,m.channelCurrents?.[i]||0,'A'));add('Corriente total',m.totalCurrent,'A');}
 if(['ws2812','ws2811'].includes(c.type)){if(c.type==='ws2811')add('LEDs físicos',String(c.ledCount));add('Píxeles',String(c.type==='ws2811'?c.ledCount/3:c.ledCount));add('Tramas recibidas',m.frames||0);add('Estado de datos',m.protocolError?'Datos inválidos':m.frames?'Trama recibida':'Esperando trama');if(m.protocolError)add('Diagnóstico DIN',m.protocolError);add('Corriente total',m.totalCurrent,'A');if(m.supplyValid===false)add('Alimentación','Fuera del margen de '+(m.supplyRange||(c.type==='ws2811'?'9–13,2 V':'3,7–5,3 V')));}
 if(c.type==='wscontroller'){add('Píxeles transmitidos',String(c.ledCount));add('Protocolo',c.protocol===1?'WS2811 · RGB':'WS2812B · GRB');add('Patrón',['Color fijo','Barrido','Arcoíris'][c.pattern]||String(c.pattern));add('Trama',m.frameIndex);if(m.dcProtocolStopped)add('Transmisión','Detenida en análisis DC');}
 if(m.overrange)add('Entrada','Fuera de rango · limitada');
 return values;
}
/** What a screen shows, large, for the readings of the part. */
export const devicePicture=(c,reading)=>reading?.meta?.oled&&!reading.effect?.failed?oledClose(c,reading.meta):'';
// Visual feedback follows accepted electrical readings, never changes the solver.
export function deviceVisual(c,reading){const m=reading?.meta;if(!m||reading?.effect?.failed)return '';if(c.art)return m.oled?oledOnArt(c,m):'';const group=s=>`<g class="device-state" fill="none" stroke="currentColor" stroke-width="2" pointer-events="none">${s}</g>`;
 if(m.screen)return lcdPicture(c,m,reading.time);
 if(m.oled)return oledPicture(c,m);
 if(['rgbstrip','ws2812','ws2811'].includes(c.type))return stripLights(c,reading);
 if(c.type==='rgbled')return group(['#ff4b3e','#36c95f','#3b82ff'].map((color,i)=>`<circle cx="0" cy="${i*30-30}" r="9" fill="${color}" stroke="none" opacity="${Math.max(0,m.brightness?.[i]||0)*.9}"/>`).join(''));
 if(['display','segdisplay'].includes(c.type)&&m.segments){const paths=['M-6 -14H6','M8 -12V-2','M8 2V12','M-6 14H6','M-8 2V12','M-8 -12V-2','M-6 0H6'];return group(paths.map((p,i)=>`<path d="${p}" stroke="${m.segments?.[i]?'#ff6657':'currentColor'}" opacity="${m.segments?.[i]?Math.max(.35,m.brightness?.[i]||0):.12}" stroke-width="3"/>`).join('')+`<circle cx="13" cy="15" r="1.8" fill="${m.segments?.[7]?'#ff6657':'currentColor'}" opacity="${m.segments?.[7]?1:.12}"/>`);}
 if(boardSpecs[c.type]){const label='LED incorporado '+boardSpecs[c.type].light,on=!!m.led,color=boardSpecs[c.type].avr?'#ffcf4a':'#43df9d';return group(`<g data-builtin-led data-led-state="${on?'on':'off'}" role="img" aria-label="${label}: ${on?'encendido':'apagado'}"><title>${label}: ${on?'encendido':'apagado'}</title><circle cx="0" cy="-15" r="5" fill="${on?color:'none'}" stroke="${color}" opacity="${on?1:.3}"/><text x="0" y="-25" text-anchor="middle" font-size="8" stroke="none" fill="currentColor">L</text></g>`);}
 if(['relay','relay2','relaylatch'].includes(c.type))return group(`<path d="${relayArms(c.type,m.closed===true)}" stroke="#3580e3" stroke-width="3"/>`);
 if(c.type==='servo')return group(`<g transform="rotate(${Math.max(0,Math.min(180,m.angle??90))-90})"><path d="M0 0V-22" stroke="#3580e3" stroke-width="4"/><circle r="4" fill="#3580e3"/></g>`);
 if(['motor','motorac','motor3ac','stepper','stepper6'].includes(c.type)){const angle=(m.rotationAngle||0)*180/Math.PI;return group(`<g transform="rotate(${angle})"><path d="M-19 -10A22 22 0 0 1 19 -10M15 -15L19 -10L12 -8" stroke="#3580e3"/></g>`);}
 if(c.type==='contactor'&&m.closed)return group('<rect x="-22" y="-89" width="44" height="18" rx="2" stroke="#3580e3"/>');
 if(['solenoid','actuator'].includes(c.type)){const y=(c.type==='solenoid'?-25:-29)-14*Math.max(0,Math.min(1,m.extension||0));return group(`<path d="M0 -15V${y}M-10 ${y}H10" stroke="#3580e3" stroke-width="3"/>`);}
 if(c.type==='hallswitch'&&m.active)return group('<circle cx="0" cy="0" r="6" fill="#3580e3" stroke="none"/>');
 if(['speaker','buzzer'].includes(c.type)&&m.active)return group('<path d="M34 -25Q52 0 34 25M42 -32Q65 0 42 32" stroke="#3580e3" opacity=".8"/>');
 if(c.type==='dip')return group((m.bits||[]).map((on,i)=>`<path d="M-15 ${-20+i*20}L15 ${-20+i*20-(on?0:9)}" stroke="#3580e3"/>`).join(''));
 return '';
}
