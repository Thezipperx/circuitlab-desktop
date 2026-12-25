# CircuitLab Studio 0.29.0

## Puerto serie entre placas

Hasta ahora Serial solo escribía en el monitor. Ahora, si la pata TX o RX está conectada, transmite y recibe por el cable, con sus bits y sus tiempos.

- `Serial`, `Serial1`, `Serial2` y `Serial3`, según la placa. En ESP32 y en la Pico se pueden elegir las patas.
- `SoftwareSerial.h` para otras dos patas cualesquiera.
- Lectura con `available`, `read`, `peek`, `readBytes`, `readBytesUntil`, `parseInt` y `parseFloat`; escritura con `write`, `print` y `println`.
- Si las velocidades no coinciden, llega basura y aparece un aviso.
- Sin conexión, todo sigue como antes.

## Seis circuitos nuevos

Un anillo de seis placas, una emisora y receptor de AM, un adquisidor de 16 canales, un multiplicador, un banco de contadores y un bus de datos. La [guía](ejemplos/LEEME.md) explica qué mirar en cada uno.

## Correcciones que salieron de esos circuitos

- **Cristales y resonadores:** ningún oscilador a cristal podía arrancar, porque el cálculo le agregaba pérdidas. Ahora la rama resonante se resuelve de forma exacta: contra la teoría, la frecuencia difiere menos de 0,01 %.
- **JFET, tiristores y triacs con semiconductores físicos:** la juntura de puerta conducía en los dos sentidos. Una fuente de corriente con JFET daba 3,4 mA en lugar de 1,07.
- **Osciladores RC con compuertas y CD4060:** la frecuencia variaba hasta 2 % según las muestras. Ahora varía menos de 0,3 %. El 555 con pocas muestras también mejora.
- **Chips en cascada:** cada etapa tardaba una muestra en responder. Ahora toda la cadena responde junta.
- **LM317:** la salida caía demasiado con la carga. A 12 V se comportaba como una resistencia de 0,5 Ω; ahora, de 0,04. Los proyectos guardados conservan su valor.

## Velocidad

- Un programa que solo espera ya no gasta miles de instrucciones por paso: el anillo de seis placas pasa de 26 a 6 segundos.
- Los circuitos de alta tensión con mucha ganancia necesitan menos vueltas para converger.

## Comprobación

De las 664 simulaciones transitorias de los ejemplos incluidos, 612 dan lo mismo que en la 0.28.0. Las otras usan los componentes corregidos o son osciladores y conversores, que se corren dentro de su propio margen de cálculo.

## Límites

- El puerto serie usa siempre 8 bits de datos, sin paridad y con un bit de parada.
- No hay `String`, así que `readString` y `readStringUntil` no están disponibles.
- Un cristal se ve oscilar solo si la captura abarca hasta 5000 ciclos. En una más larga queda en reposo, como antes.
