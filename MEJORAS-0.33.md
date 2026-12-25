# CircuitLab Studio 0.33.0

## El motor calcula varias veces más rápido

Se reorganizó el motor de cálculo. Los resultados son los mismos que en la 0.32, hasta el último dígito.

- **Circuitos grandes:** 4,7 veces más rápido en promedio, entre 2,8 y 7,5 según el circuito.
- **Ejemplos:** los 365 juntos tardan menos de la mitad. Ninguno quedó más lento.

En vivo se nota así. Son milisegundos de circuito por cada segundo de reloj, con las dos versiones abiertas a la vez en la misma PC:

| Circuito | 0.32 | 0.33 |
|---|---|---|
| Amplificador clase D | 0,04 | 0,19 |
| Adquisidor de 16 canales | 0,07 | 0,32 |
| Bus de datos | 0,09 | 0,65 |
| Emisora y receptor de AM | 0,14 | 0,82 |
| Banco de contadores | 0,19 | 1,1 |
| Fuente conmutada de 240 W | 0,29 | 0,97 |
| Cargador solar | 0,29 | 1,1 |
| Computadora de 8 bits | 0,54 | 2,8 |
| Estación de medición | 1,3 | 3,5 |
| Sintetizador PLL | 2,7 | 7,5 |
| Anillo de seis placas | 4,1 | 12 |
| Variador trifásico | 4,5 | 9,6 |

La mesa posicionadora, el multiplicador en serie y el amplificador de audio ahora llegan al ritmo elegido, como ya hacía el control de potencia.

## Qué cambió por dentro

- **Piezas en listas de números.** Resistencias, capacitores, diodos, transistores y fuentes dejaron de ser objetos que se recorren uno por uno en cada cuenta.
- **Ecuaciones.** El orden en que se resuelve cada circuito se aprende la primera vez y después solo se sigue. Resolver un sistema tarda la tercera parte.
- **Chips.** Cada modelo avisa qué tensiones comparó con un umbral. Mientras ninguna lo cruce, su respuesta anterior sirve y no se vuelve a calcular.
- **En vivo.** Lo que depende solo del dibujo se calcula una vez, no en cada tramo, y las muestras se guardan directamente como columnas de números.
- **Placas.** Un programa que está esperando no copia su memoria en cada paso.

## Cómo se comprobó

- 7300 cálculos de los 365 ejemplos y 320 de los dieciséis circuitos grandes, comparados con la 0.32 dígito por dígito.
- Los mismos cálculos con un vigilante que rehace cada respuesta reutilizada y la compara.
- Diez pruebas nuevas, una por cada atajo del motor, contra el camino largo.

## Límites

- En vivo todavía no es en tiempo real en los circuitos que conmutan rápido: la fuente de 240 W avanza un milisegundo por segundo.
- Pasar las ecuaciones a Rust hoy ahorraría cerca del 8 % del tiempo: las resuelve 1,8 veces más rápido, pero son solo el 17 % del cálculo. El resto está repartido entre los modelos de los chips.
