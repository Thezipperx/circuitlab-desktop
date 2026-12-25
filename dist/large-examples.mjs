// The large circuits that come with the application. Each one is a file of its own, read when it is opened.
import {validateProject} from './project.mjs';
const rows=[
 ['fuente-conmutada-240w','Fuente conmutada de 240 W','40 s','Entrada de 220 V 50 Hz, corrección del factor de potencia a 380 V, puente completo aislado de 100 kHz, rectificación sincrónica, salida de 12 V 20 A, protecciones y supervisión con Arduino. La carga pasa de 10 a 20 A a los 3,5 ms. Usá semiconductores físicos.'],
 ['variador-trifasico','Variador trifásico para motor de 400 V','2 min','Rectificador trifásico con precarga y contactor, inversor de seis IGBT por modulación senoidal de 2 kHz con tiempo muerto, protección de sobrecorriente y motor de 400 V. Un Arduino maneja la secuencia y la rampa V/f hasta 50 Hz.'],
 ['computadora-8-bits','Computadora de 8 bits con chips lógicos','40 s','Procesador microprogramado con bus de 8 bits: contador de programa, RAM, registros A y B, dos 74181, banderas y salida decimal multiplexada. El programa en RAM calcula la serie de Fibonacci hasta que la suma desborda y se detiene.'],
 ['estacion-de-medicion','Estación de medición con dos microcontroladores','35 s','Un Arduino Uno de campo mide una PT100, un lazo de 4 a 20 mA, una vibración y una celda de carga, y manda los datos por un enlace aislado a un Mega. El Mega registra en EEPROM con fecha, muestra, da alarma y repite la medida en 4 a 20 mA.'],
 ['amplificador-de-audio','Amplificador de audio con previo a válvulas','5 s','Previo con tres triodos y control de graves y agudos, etapa de potencia clase AB de transistores con realimentación, fuente lineal desde 220 V, relé con retardo y detector de continua, y vúmetro de cinco LED.'],
 ['sintetizador-pll','Sintetizador PLL con frecuencímetro','50 s','Un CD4046 multiplica 1 kHz por el número que cargan dos 74HC192: 47 y, a los 40 ms, 62. Un frecuencímetro de tres dígitos mide el resultado y un registro Johnson lo convierte en una senoide.'],
 ['cargador-solar','Cargador solar con seguimiento de máxima potencia','1 min','Dos paneles, uno con sombra, cargan una batería de 12 V. El ESP32 busca el punto de máxima potencia, mide por I2C y maneja la lámpara y los indicadores.'],
 ['control-de-potencia-ca','Tablero de control de potencia en CA','10 s','Seis formas de manejar la red: diac y triac, control de fase con ATtiny85, rectificador con SCR y uniunión, contactor con enclavamiento, temporizador con PUT y relé de estado sólido.'],
 ['mesa-posicionadora','Mesa posicionadora con Raspberry Pi Pico','15 s','Una Raspberry Pi Pico lee entradas, ultrasonido, sensores I2C y analógicos, guarda un registro en memoria SPI y mueve dos motores paso a paso, un servo y una pinza.'],
 ['amplificador-clase-d','Amplificador clase D realimentado','30 s','Puente completo de 24 V modulado a 100 kHz con comparadores, tiempo muerto, filtro LC y realimentación. Entrega 16 W sobre 8 Ω con protección por corriente.'],
 ['anillo-de-seis-placas','Anillo de seis placas por puerto serie','10 s','Seis placas distintas se pasan un mensaje por sus puertos serie. Cada una agrega su medición y controla la suma; la última muestra todo y cierra la vuelta.'],
 ['emisora-y-receptor-am','Emisora y receptor de AM con válvulas','25 s','Un resonador cerámico genera 100 kHz, un multiplexor lo modula con audio y un receptor sintonizado lo recupera para dos parlantes: uno con LM386 y otro con un pentodo.'],
 ['adquisidor-de-16-canales','Adquisidor analógico de 16 canales','25 s','Lee 16 canales, de galgas, PT100, lazo de 4 a 20 mA y fuentes de corriente, por cuatro multiplexores, y los convierte. Incluye sus siete fuentes.'],
 ['multiplicador-serie','Multiplicador secuencial de 8 bits con enlace serie','10 s','Multiplica dos números de 8 bits por sumas y desplazamientos, envía el producto en serie, lo recibe y lo compara. Los operandos cambian solos en cada operación.'],
 ['banco-de-contadores','Banco de contadores en cascada','30 s','Veinte tipos de contadores en cascada cuentan el mismo reloj; los reversibles suben y bajan. Un comparador enciende la alarma si dos no coinciden.'],
 ['bus-de-datos','Bus de datos de tres estados','10 s','Dieciséis estados: en cada uno, un chip distinto escribe en el mismo bus de 8 bits y otro lo guarda. Al final, el dato sale en serie por un optoacoplador.'],
];
/** time: what the calculation takes, more or less, on a common computer. */
export const largeExamples=rows.map(([id,name,time,description])=>({id,name,time,description,category:'Circuitos grandes',available:true}));
export async function loadLargeExample(id,fetcher=globalThis.fetch){
 if(!largeExamples.some(e=>e.id===id))throw Error('Ese circuito no existe.');
 const reply=await fetcher(new URL('./circuitos/'+id+'.circuitlab',import.meta.url));if(!reply.ok)throw Error('No se pudo leer el circuito.');
 return validateProject(JSON.parse(await reply.text()));
}
