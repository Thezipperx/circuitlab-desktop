# CircuitLab Studio 0.31

## 0.31.1 · Nombre e icono

- La aplicación se llama **CircuitLab Studio** en todos lados: ejecutable, instalador, acceso directo, barra de tareas, menús y mensajes.
- La barra de tareas mostraba el icono verde si quedaba instalada una versión vieja. Ahora la aplicación tiene su propio identificador y muestra siempre el azul.
- Instalarla reemplaza a la versión anterior. Los circuitos y las preferencias se conservan.
- El ejecutable pasa a ser `CircuitLab Studio.exe`: si un asistente lo abre por MCP, hay que copiar de nuevo la configuración desde Ayuda.

## Cuando una pieza no alcanza

Hasta la 0.30, un transistor o un diodo lento se comportaba como uno perfecto. Ahora cada pieza elegida trae su velocidad y sus defectos, y la falla se ve en el osciloscopio:

| Pieza | Qué se ve |
|---|---|
| Diodo de red a alta frecuencia | conduce un momento al revés en cada ciclo |
| Transistor bipolar lento | sigue conduciendo después de la orden: pulsos más largos y calor |
| MOSFET con mucha carga de puerta | flancos lentos y calor |
| IGBT por encima de su frecuencia | cola de corriente al cortar |
| Operacional lento | la onda se vuelve triangular o sale más chica |
| Optoacoplador o comparador lento | la señal llega tarde o no pasa |
| Electrolítico común | más rizado, por su resistencia interna (ESR) |
| Bobina chica | se satura y la corriente salta |

- Un componente genérico sigue siendo ideal en todo esto. Los valores se cargan al elegir una pieza, y se pueden cambiar en Propiedades → Avanzadas.
- **Componentes reales** revisa también la velocidad. Si la pieza no alcanza, dice qué le falta, cuánto tiene y cómo se nota: «TIP31C no alcanza. Tiempo de corte: 2 µs, y hace falta 1 µs o menos».
- En las llaves indica cuánta de la potencia se pierde al conmutar.
- En **Ejemplos**, la categoría **Piezas que no alcanzan** tiene nueve circuitos con la pieza adecuada al lado de la que no llega.
- La exportación y la importación SPICE incluyen los tiempos de tránsito (TT, TF y TR).

### Contra la teoría

| Caso | Fórmula | Teoría | Simulación | 0.30 |
|---|---|---|---|---|
| 1N4007 al cortar | TT · ln(1 + IF/IR) | 3,06 µs | 3,01 µs | no existía |
| TIP31C, demora en cortar | almacenamiento + caída | 1,49 µs | 1,49 µs | no existía |
| IGBT de 20 kHz a 100 kHz | conducción + cola | 44,5 W | 44,6 W | 9,5 W |
| IRFP460, flanco con 100 Ω | carga de Qgd | 1,69 µs | 1,66 µs | 1,66 µs |
| LM358, 1 V de pico a 100 kHz | SR / 4f | 0,75 V | 0,73 V | 0,73 V |
| PC817 a 100 kHz | primer orden, 10 kHz | 0,369 V | 0,367 V | 3,69 V |
| Rizado con 0,6 Ω de ESR | ΔI · ESR | 0,348 V | 0,348 V | 0,047 V |
| Bobina saturada, pico | L cae a un décimo | 10,6 A | 10,6 A | 2 A |

Estas comparaciones quedaron como pruebas automáticas.

## Osciloscopio más despejado

- Las señales son botones arriba de la gráfica y las escalas, una línea abajo. Quedan 10 controles a la vista en lugar de 24, y la gráfica ocupa el 76 % del panel en lugar del 50 %.
- Una señal se elige buscándola en una lista o tocándola en el esquema. **+ Señal** agrega hasta cuatro, y la segunda ahora también se puede quitar.
- El eje de tiempo tiene números. Los cursores y las medidas van en una tabla, que antes se cortaba.
- Cada vista (ondas, XY, espectro) muestra solo sus ajustes.
- La escala automática aprovecha mejor el lugar cuando la señal está casi toda de un lado del cero.
- «Mediciones», dentro de Ajustes, dejaba el panel vacío. Ya no.
- Guardar en CSV pasó al menú Ajustes: es un clic más que antes.

## Relés

El relé, el de dos polos y el biestable se dibujan como en un plano: bobina rectangular, contactos inversores con NC, NO y COM, y la línea de trazos que los une. Los terminales no se movieron, así que los circuitos guardados siguen conectados.

## Correcciones

- La potencia media se suma en cada paso del cálculo, no solo en las muestras que se dibujan.
- La marca roja de sobrecarga miraba el último instante y daba falsas alarmas en circuitos pulsados. Ahora usa el promedio térmico.
- Una resistencia que limita la carga inicial se elige por la energía que absorbe al arrancar. Un fusible también tiene en cuenta el arranque. En el variador trifásico se quemaban los dos.
- Un transistor que maneja una bobina con su diodo ya no se confunde con un convertidor elevador.

## Comprobación

Las simulaciones de los ejemplos anteriores dan lo mismo que en la 0.30.0. Los dieciséis circuitos grandes llegan al final. Las piezas sugeridas se pusieron en todos los ejemplos y en cuatro de los grandes de potencia, y se volvió a simular: ninguna se daña.

## Límites

- Los tiempos son los típicos de cada pieza. Donde la hoja de datos no los da, se usa el habitual de su familia.
- Un transistor bipolar real también cambia de ganancia con la corriente, y las capacidades de un MOSFET varían con la tensión: acá son fijas.
- Los retardos no cambian con la temperatura. Los relés no tienen demora mecánica ni rebote.
- El cálculo es alrededor de un 5 % más lento. Un circuito grande con todas sus piezas reales tarda entre un 30 y un 70 % más que con las mismas piezas ideales.
