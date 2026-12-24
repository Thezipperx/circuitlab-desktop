# CircuitLab Studio 0.28.0

## Osciloscopio

- Cada flanco se dibuja en su instante. La captura guarda las muestras de los dos lados de cada cruce, y las mediciones de ciclo, frecuencia y tiempos de subida y bajada las usan.
- Si los flancos no entran en memoria, no se guarda ninguno, para que el trazo no sea exacto solo al principio. En el variador pasa con la captura completa de 250 ms: elegí menos tiempo por división para verlos.

## Cinco circuitos nuevos

En la carpeta `ejemplos`: un sintetizador PLL con frecuencímetro, un cargador solar con seguimiento de máxima potencia, un tablero de control de CA, una mesa posicionadora con Raspberry Pi Pico y un amplificador clase D. La [guía](ejemplos/LEEME.md) explica qué mirar en cada uno.

## Correcciones que salieron de esos circuitos

- **Darlington:** por debajo de su umbral entregaba corriente por el colector y cargaba la alimentación. Ahora amplifica la corriente de su juntura.
- **Panel solar:** la resistencia serie no restaba tensión en la salida. La tensión de circuito abierto daba 0,5 V de más y la potencia máxima, un 2 %.
- **Contadores y registros:** un flanco que llega en el mismo instante en que se suelta un borrado o una carga asíncrona no cuenta, como en el chip real. Un divisor con 74HC192 dividía por 37 en lugar de 47.
- **Monoestables (CD4538, 74HC123, 74HC221, 74LS121):** con resistencias de unos 10 kΩ o menos, el pulso podía no terminar. Además se ubican el disparo y la descarga: con 25 muestras por pulso, el error del ancho baja de 8 a 1 %.
- **Diac, uniunión y programable:** se ubican el disparo y el apagado.
- **Control de fase:** el optoacoplador de CA, el optotriac, el relé de estado sólido y las interrupciones de los microcontroladores ya no se atrasan un paso. Con 1000 muestras, la tensión del calefactor del tablero daba 153,6 V; ahora da 158,9 V con 400 o con 10 000.
- **CD4046 y CD4047:** no fuerzan una cantidad de pasos por ciclo. El sintetizador tarda 38 s en lugar de 107.
- **Aviso de PWM:** ya no aparece cuando el motor sigue cada flanco del microcontrolador.

## Comprobación

De las 664 simulaciones transitorias de los ejemplos incluidos, 634 dan lo mismo que en la 0.27.0. Las otras 30 usan los componentes corregidos o caen justo en un flanco.

## Límites

- Los relojes y pulsos ideales se dibujan con la muestra más cercana. La interfaz pide al menos 64 por ciclo cuando la captura lo permite.
- El variador sigue siendo el más lento: unos dos minutos.
