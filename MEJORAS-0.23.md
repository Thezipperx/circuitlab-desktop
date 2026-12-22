# CircuitLab Studio 0.23: los modelos que faltaban

La biblioteca pasa de 130 a 256 componentes y de 161 a 287 ejemplos. Cada modelo nuevo tiene el suyo.

## Modelos nuevos

| Grupo | Modelos |
|---|---|
| LED y diodos | LED RGB, diodo doble, display LED de 7 segmentos |
| Transistores | digitales NPN y PNP (con sus resistencias), MOSFET de empobrecimiento |
| Válvulas | triodo, pentodo y diodo, con ECC81, ECC82, ECC83, ECC88, EL34, EL84, 6L6GC, 6V6GT, KT88 y EF86 |
| Relés y llaves | relé de 2 polos (hasta 4 en KiCad), biestable, de estado sólido, optotriac, llave doble inversora |
| Fuentes y potencia | regulador conmutado reductor y elevador, módulos DC-DC y AC-DC, ICL7660, transformador de 2 secundarios |
| Amplificadores | instrumentación con alimentación, LM386 |
| Llaves analógicas | CD4052, CD4053, CD4067, inversora simple |
| Otros | red de resistencias, fuente de corriente con forma de onda, modulación FM y ruido gaussiano |
| Lógica | 89 circuitos 74xx y CD4000: compuertas de 3, 4 y 8 entradas, colector abierto, tres estados, registros, latches, multiplexores, decodificadores (incluido el 7447), contadores, desplazamiento, flip-flops y monoestables |
| Microcontroladores | Arduino Mega y Leonardo, ATmega328P, ATtiny85, ESP8266, ESP32-C3, ESP32-S3, Raspberry Pi Pico, STM32F103 |

## Esquemas de KiCad

Se reconocen unas 3.900 unidades de símbolos más de la biblioteca de KiCad 10. Los pines de la lógica se compararon con los símbolos de KiCad, y un símbolo que no coincide queda sin modelo. Entre lo nuevo: redes de resistencias, displays de varios dígitos, llaves DIP y rotativas, amplificadores de corriente y fuentes SPICE de corriente con cualquier forma de onda.

### Piezas de KiCad que se leían mal

- **Diodos dobles:** de los que comparten ánodo o cátodo se simulaba uno solo. Ahora se simulan los dos.
- **Inductores acoplados:** algunas variantes (`L_Coupled_1243`, `1324`, `1342` y `1423`) unían pines de devanados distintos.
- **Fuentes de modulación AM:** `VAM` e `IAM` se tomaban por amperímetros.
- **Válvulas de una biblioteca propia:** se tomaban por tiristores.

## Precisión

- **Válvulas:** la corriente de placa queda a menos de 8 % del punto de operación de la hoja de datos en los seis tipos comprobados.
- **Reguladores conmutados:** la salida queda a menos de 1,5 % de la tensión pedida en el reductor y de 2,5 % en el elevador, con distintas cargas.
- **Lógica:** sin retardos de propagación.

## Límites

- **Reguladores conmutados:** se simula cada ciclo. Una captura admite hasta 100.000 ciclos, y el punto de operación muestra el elevador sin conmutar. El control interno es genérico, no el de cada fabricante.
- **Tensión de referencia:** en un regulador ajustable de KiCad que no está en la lista de modelos se usa un valor típico, y el Registro avisa que es genérico.
- **Módulos DC-DC y AC-DC:** sin ondulación de conmutación.
- **Microcontroladores:** ejecutan sketches de Arduino, no binarios. Sin Wi-Fi, Bluetooth, USB ni interrupciones.
- **Sin modelo:** memorias, conversores ADC y DAC comerciales, sensores digitales, comunicaciones (UART, USB, CAN, Ethernet), radiofrecuencia, controladores PWM externos (UC3842, TL494), fuentes de red con llave integrada (TOPSwitch, TinySwitch), otros microcontroladores y válvulas heptodo o indicadoras.
