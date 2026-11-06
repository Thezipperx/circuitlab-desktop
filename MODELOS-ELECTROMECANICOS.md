# Electromecánica y electrónica agregadas

La biblioteca incorpora diez modelos ejecutables y once circuitos de ejemplo:

| Componente | Función y uso |
| --- | --- |
| Motor AC monofásico | Equivalente por fase RL con rotor R/s, arranque auxiliar ideal, inercia, velocidad, par y deslizamiento. |
| Motor AC trifásico | Estrella interna sin neutro accesible; tres fases equilibradas. Intercambiar dos fases invierte el giro. |
| Contactor DC | A1/A2, tres polos NO 1L1/2T1, 3L2/4T2 y 5L3/6T3, auxiliar NO 13/14 y NC 21/22; contactos aislados de la bobina. |
| Solenoide DC | Bobina RL, fuerza proporcional a I², masa, resorte de retorno, amortiguación y topes. |
| Actuador lineal DC | Motor equivalente reversible con FEM y fuerza, masa, fricción y topes; invertir la alimentación retrae el eje. |
| Final de carrera | SPDT: valor 0 conecta COM–NC; valor 1 conecta COM–NO. Accionamiento manual desde propiedades. |
| 74HC00, una sección | NAND con alimentación explícita y resistencia de salida. |
| 74HC86, una sección | XOR con alimentación explícita y resistencia de salida. |
| CD4051 | Ocho canales analógicos bidireccionales, COM, A/B/C, INH, VDD/VSS/VEE y resistencia de canal editable. |
| Sensor Hall digital | Campo magnético editable, histéresis y colector abierto; requiere pull-up externo. |

## Prácticas

Abrí **Contactor · marcha/parada y automantenimiento**. MARCHA empieza cerrado: poner su valor en 0 representa soltarlo, y el auxiliar 13–14 conserva la alimentación de A1. Abrir PARADA poniendo su valor en 0 libera el contactor. Volver a cerrar PARADA no rearma el circuito; hay que accionar MARCHA. Las tres fases alimentan el motor únicamente al cerrar los polos de potencia.

Los motores AC necesitan **análisis transitorio**. El ejemplo monofásico utiliza 230 V RMS, equivalentes a 325,3 V pico. El trifásico utiliza 400 V RMS entre líneas y 230,9 V RMS por fase, equivalentes a 326,6 V pico por fuente. Las fuentes senoidales del editor se especifican en voltios pico. El parámetro de frecuencia del motor debe coincidir con la alimentación. A 50 Hz y cuatro polos, la velocidad síncrona es 1500 rpm. En el ejemplo trifásico, el equivalente bajo carga gira aproximadamente a 1488 rpm.

Solenoide y actuador muestran posición, fuerza y velocidad en las lecturas del inspector. El solenoide vuelve por su resorte al quitar corriente. El actuador queda mecánicamente bloqueado al llegar al tope y aumenta su corriente: requiere corte externo para evitar sobrecarga. El final de carrera representa un contacto manual; no se conecta automáticamente a la posición de un actuador.

## Alcance de los modelos

Son modelos educativos configurables. Los motores AC usan una aproximación RL por fase con resistencia de rotor dependiente del deslizamiento; no implementan saturación magnética, generación, asimetrías ni fallas de fase. El monofásico presupone un mecanismo auxiliar ideal de arranque. La velocidad queda limitada a la síncrona porque este modelo no contempla funcionamiento como generador. El par estimado usa la potencia media del equivalente; no sirve para dimensionar una máquina real.

El solenoide no incluye inductancia dependiente de posición ni FEM mecánica, por lo que su movimiento sirve para observar carrera y retorno, sin garantizar balance energético mecánico. El actuador y motor DC incluyen conversión electromecánica recíproca. Se corrigió en el motor DC el par resistente que antes siempre actuaba en un mismo sentido y podía hacerlo girar hacia atrás a 0 V: ahora se opone al movimiento, respeta la polaridad y bloquea bajo carga excesiva.

Los ICs no modelan retardos, ESD ni curvas de un fabricante concreto. Las secciones 74HC00/86 están rotuladas 1/4: no representan todo el encapsulado. El CD4051 señala señales fuera de sus rieles pero no reproduce diodos de protección ni inyección de carga. El sensor Hall es genérico; sus umbrales no corresponden a un número de parte comercial.

## Referencias primarias consultadas

- Terminales A1/A2 y auxiliares 13/14 NO y 21/22 NC: [Schneider Electric, TeSys D](https://www.se.com/sg/en/faqs/FA110040/).
- Polos de potencia y contactos auxiliares: [Siemens, manual SIRIUS 3RT](https://cache.industry.siemens.com/dl/files/557/60306557/att_894291/v1/manual_SIRIUS_contactors_3RT_en-US.pdf).
- Frecuencia, velocidad síncrona y deslizamiento: [ABB, lectura de placa de motor NEMA](https://www.abb.com/global/en/news/132261/how-to-read-a-nema-motor-nameplate) y [ABB, manual de distribución, máquinas de inducción](https://library.e.abb.com/public/7dca4ffad2206d36c1257be30048d4be/DAHandbook_Section_3_Power_distribution_systems_757959_ENa.pdf).
- NAND y XOR: [Texas Instruments SN74HC00](https://www.ti.com/lit/ds/symlink/sn74hc00.pdf), [Texas Instruments SN74HC86](https://www.ti.com/lit/ds/symlink/sn74hc86.pdf).
- Canales bidireccionales, selección e inhibición: [Texas Instruments CD4051B](https://www.ti.com/lit/ds/symlink/cd4051b.pdf).

## Verificación

`tests/industrial-devices.test.mjs` comprueba arranque AC, inversión de fases, velocidad síncrona, ausencia de giro con continua, reversa y bloqueo del motor DC, retorno del solenoide, topes y reversa del actuador, histéresis y aislamiento del contactor, automantenimiento con marcha/parada/rearme, NC/NO, tablas NAND/XOR, ocho canales bidireccionales del 4051, Hall con pull-up e histéresis, importación, límites, símbolos y lecturas.

Las pruebas generales de ejemplos recorren también estos tipos: verifican conservación de corriente eléctrica y potencia terminal en cada muestra, resultados finitos y continuación serializable equivalente a una captura completa.
