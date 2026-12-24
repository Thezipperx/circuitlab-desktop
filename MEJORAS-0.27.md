# CircuitLab Studio 0.27.0

## Cruces de umbral

Con el paso adaptativo, que es el predeterminado, el motor ubica el instante en que una entrada cruza su umbral. Antes el cambio tomaba el ancho del paso de cálculo, y el resultado de un PWM dependía de cuántas muestras se pidieran.

Vale para:

- comparadores (ideal y LM393) y operacionales usados como comparador;
- compuertas, lógica 74HC/CD4000 y entradas Schmitt;
- el 555, los monoestables y la llave controlada por tensión.

También se atraviesa con un paso mínimo cada reinicio de una diente de sierra, para no perder pulsos angostos, y se respetan los picos de las portadoras triangulares y senoidales.

| Prueba | 0.26.0 | 0.27.0 |
|---|---|---|
| PWM con comparador, 90 combinaciones de ancho y muestras: peor error | 20 a 22 % | 0,23 % |
| Oscilador Schmitt con 15 muestras por ciclo: error del período | 6,7 % | menos de 0,1 % |
| Variador: corriente del motor (referencia fina: 1,86 A) | 2,25 A | 1,86 A |
| Variador: pérdidas del motor (referencia fina: 102 a 103 W) | 126 W | 103 W |

El error del PWM está medido sobre el rango de la salida, contra una corrida de 40 000 muestras.

## Comprobación

De las 664 simulaciones transitorias de los ejemplos, 643 dan lo mismo que en la 0.26.0. Las otras 21 cambian: mejoran el LM393, el 555 y dos monoestables, y el resto se mueve en 0,12 puntos porcentuales o menos.

## Límites

- El variador tarda más del doble que en la 0.26.0, porque ahora resuelve cada conmutación y cada tiempo muerto. Los otros circuitos grandes tardan lo mismo.
- Con paso fijo no se ubican los cruces: el paso es el que se elige.
- Si las portadoras suman más de 20 000 ciclos en la captura, solo se siguen los 555.
- Las entradas digitales de los microcontroladores y de los chips con reloj se leen en el paso de cálculo.
