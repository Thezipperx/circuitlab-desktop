# Auditoría de tiras LED

Se verificó el barrido completo, bytes RGB/GRB, temporización, alimentación, cascadas, importación JSON, cambio de cantidad y continuidad de capturas. Los modelos conservan corriente y potencia en las redes de prueba.

## Lo que ocurría en el osciloscopio

El ejemplo original `WS2812B V5 · barrido` utiliza el transmisor educativo WS, no un sketch Arduino. El barrido transmite y recibe correctamente: en la captura original de 103 ms aparecen tres tramas y los píxeles encendidos avanzan 0 → 1 → 2.

Sin embargo, la captura visible original tenía 400 pasos: **257,5 µs por muestra**. Cada bit WS dura **1,25 µs**. Al consultar DATA sólo quedaban tres muestras HIGH, frente a 1728 flancos transmitidos. Una gráfica construida con esas muestras puede mostrar pulsos mucho más anchos o perderlos. La recepción ya utilizaba pasos internos; faltaba conservar esos pasos para la medición.

Además, el ejemplo seleccionaba la fuente y la corriente total de la tira. La fuente permanece a 5 V y un barrido con un único píxel rojo mantiene la misma corriente total. Para observar el protocolo se debe medir **DATA del transmisor o DIN de la tira**, respecto de su GND, y ampliar la escala de tiempo a microsegundos.

Los ejemplos direccionables ahora abren el canal A en DATA del transmisor y el B en DIN de la primera tira. La caída pequeña entre ambas corresponde a la resistencia serie de señal. Para ver consumo se puede cambiar B a Corriente; su valor constante durante un barrido de un solo píxel es correcto.

Un segundo problema afectaba sketches con pulsos cortos: entre dos muestras el intérprete podía completar HIGH, espera, LOW y otra espera, conservando sólo el último GPIO. La agenda de eventos del microcontrolador ahora expone las esperas y los flancos PWM/tono al motor. Se prueba una trama manual GRB con una captura de sólo dos muestras ordinarias. También se estabilizaron las caídas PWM/tono frente al redondeo numérico.

## WS2811 incorporada

Se modela la aplicación clásica de **12 V y tres LEDs por píxel** del [datasheet de Worldsemi](https://cdn-shop.adafruit.com/datasheets/WS2811.pdf), páginas 3–5: RGB/MSB, 800 kbit/s, HIGH de 0,25/0,60 µs, reset LOW de 50 µs y corriente de 18,5 mA por canal. Es un perfil concreto; otras revisiones comerciales pueden variar.

- La cantidad se refiere a LEDs físicos y admite 3–360, en múltiplos de tres. 36 LEDs equivalen a 12 píxeles.
- El transmisor cuenta píxeles y debe tener el protocolo **WS2811 · RGB**. La alimentación del transmisor es 5 V, la de la tira 12 V, con masa común.
- Los tres LEDs de cada píxel comparten color. DOUT entrega lógica de 5 V para la siguiente tira.
- El ejemplo utiliza fuentes separadas de 12 V y 5 V. Aumentar la tira requiere aumentar también los píxeles enviados por el transmisor.
- El consumo de reposo de 1 mA por píxel y el margen nominal de la tira 9–13,2 V son parámetros educativos; no se presentan como especificaciones universales del IC. El brillo cae si falta tensión para los LEDs en serie.

No se simulan óptica, resistencia distribuida del cobre, PWM interno ni regulación detallada. El intérprete Arduino admite retardos fraccionales educativos, pero no modela ciclos de CPU AVR/Xtensa; el sketch manual de prueba no sustituye una biblioteca WS para hardware real.

## Verificación

`tests/led-ws2811-audit.test.mjs` cubre cantidades, palabras conocidas y 120 píxeles, reset, señales inválidas, barrido completo, DOUT a 5 V, cascadas, conservación eléctrica, orden de componentes y continuidad JSON. `tests/mcu-event-agenda.test.mjs` cubre esperas, PWM, tono, cambios de programa, estados deshabilitados y recepción de una trama GPIO. La integración visual verifica LEDs individuales, terminales estables, propiedades, deshacer/rehacer, límites y ejemplos.
