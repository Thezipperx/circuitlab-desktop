# CircuitLab Studio 0.35

Las placas se programan también en C y en ensamblador, la simulación tiene niveles de fidelidad, cada pieza muestra su curva y la placa de un proyecto de KiCad participa del cálculo.

## Programar el chip, y no solo la placa

En **Código**, la lista **Lenguaje** cambia cómo se escribe el programa. Cada lenguaje guarda su borrador, y la placa sigue con el programa que tenía hasta que tocás **Programar**.

| Placa | Lenguajes |
|---|---|
| Arduino Uno, Mega y Leonardo, ATmega328P, ATtiny85 | Arduino · C con registros (avr-libc) · Ensamblador AVR · Compilado (.hex) |
| ESP32, ESP32-C3, ESP32-S3 | Arduino · C con ESP-IDF |
| ESP8266, Raspberry Pi Pico, STM32F103 | Arduino |

- **C con registros.** `DDRB |= (1 << PB5)`, `ISR(TIMER1_OVF_vect)`, `_delay_ms()`, `PROGMEM`, `printf`, estructuras, punteros y `malloc`, como en avr-gcc. El programa trabaja con los temporizadores, el conversor, los puertos serie, SPI, I²C, la EEPROM y el perro guardián del chip.
- **Ensamblador y .hex.** Instrucción por instrucción, con sus ciclos exactos. El ensamblador acepta la sintaxis de Microchip y la de avr-gcc. Un `.hex` del IDE de Arduino corre tal cual, y uno escrito acá se exporta para grabar un chip de verdad.
- **C con ESP-IDF.** `app_main()`, FreeRTOS con sus tareas, colas y semáforos, y los controladores de GPIO, LEDC, ADC, DAC, UART, I²C, SPI, RMT, contador de pulsos y temporizadores. También NVS, el sueño liviano y el profundo.
- **Registros dentro de un sketch.** Un sketch de Arduino puede escribir `TCCR1B = …` o tener una `ISR()`. `analogWrite`, `millis`, `tone` y `Serial` usan los mismos temporizadores que cambia tu programa, como en la placa.
- **El procesador a la vista.** Después de simular se ven los ciclos, los registros, la pila y la línea por la que va el programa. En un ESP32, sus tareas.
- **Dormir ahorra.** Un chip dormido toma la corriente de su hoja de datos: 6 µA en un ATtiny85 con el perro guardián, 10 µA en un ESP32 en sueño profundo.
- **Abrir…** trae un `.ino`, `.c`, `.asm`, `.S` o `.hex`, y la extensión dice el lenguaje.

Hay seis ejemplos en **Ejemplos → Microcontroladores**: PWM por registros, un LED que corre en ensamblador, una baliza a pila que duerme, dos con ESP-IDF y un sketch que cambia la frecuencia de su PWM. La ayuda tiene una sección nueva, **C y ensamblador**.

El compilador de C se comparó con avr-gcc 7.3 y con gcc de 32 bits: los mismos programas escriben lo mismo, y también 8500 cuentas al azar. El procesador AVR se comparó con simavr en 257 000 casos.

## Niveles de fidelidad

**Simulación → Fidelidad** elige qué tan cerca de la realidad se calcula:

| Nivel | Qué tiene en cuenta |
|---|---|
| Ideal | Umbrales fijos, cables perfectos y nada se quema. Para entender una idea |
| Estándar | El de siempre: semiconductores con sus curvas, y cada pieza con los datos que tenga |
| Detallada | Las piezas genéricas tienen los defectos comunes de su tipo, y los semiconductores cambian al calentarse |
| Máxima | Además, un cable sin medidas cuenta como 10 cm de 0,22 mm², y los pasos son mucho más cortos |
| Personalizada | Lo que elijas en **Qué incluye** |

Con el calentamiento activo se lee la temperatura de cada semiconductor, a cuál llegaría en régimen y si se embala. El nivel se guarda con el circuito.

## Cada pieza, con su curva

- **Pestaña Curva** en Propiedades: la característica de diodos, transistores, MOSFET, JFET, sensores, capacitores, bobinas, operacionales y varistores, con el punto donde trabajó. Es la misma que usa el cálculo. Los valores se cambian mirándola.
- **Ajustar a una hoja de datos:** pegás puntos de la hoja, busca los valores que pasan por ellos y dice a cuánto quedó.
- **Pistas de placa:** un cable puede ser una pista, con ancho en mils o milímetros, grosor de cobre y distancia al plano de masa. De ahí salen su resistencia, su inductancia, su capacidad y la corriente que admite (IPC-2221).
- Cada pieza puede tener su **tolerancia**, las resistencias su coeficiente de temperatura y las bobinas la resistencia de su bobinado.

## La placa de KiCad, dentro de la simulación

Al abrir un proyecto de KiCad que tiene su `.kicad_pcb` al lado, también se lee la placa: pistas, vías, pads y zonas.

- **Los cables del esquema toman la medida de sus pistas.** El punto más angosto de cada una limita su corriente.
- **Pestaña Placa** en el panel inferior, después de simular en el tiempo:
  - **Corriente en las pistas:** cuánto lleva cada una de lo que admite su ancho.
  - **Campo magnético** a la altura que elijas. Un clic en un punto dice qué piezas lo producen.
  - **Ondas alrededor:** el campo que se aleja de la placa.
  - **Emisión radiada:** como en un ensayo, junto al límite de FCC o de CISPR 32.
- Una bobina puede decir cómo es su núcleo: abierto, blindado o toroidal.

## Más rápido

- **Barridos, Monte Carlo y sensibilidad** reparten sus corridas entre los núcleos del procesador, con el mismo resultado. Doscientas corridas de Monte Carlo de un convertidor reductor pasan de 11,1 s a 3,1 s en una computadora de 16 hilos.
- **El campo de una placa** lo calcula la placa de video. Si no se puede, lo hace el procesador, con menos puntos.
- **Los circuitos con cables reales** simulan entre 2 y 3 veces más rápido.

## Nix

El repositorio tiene un `flake.nix`, probado en Linux:

```sh
nix run github:Thezipperx/circuitlab-desktop              # abrirlo sin instalar
nix profile install github:Thezipperx/circuitlab-desktop  # instalarlo
nix develop                                               # entorno para desarrollar
```

El repositorio es privado: hace falta una cuenta con acceso. Con una clave SSH, la dirección es `git+ssh://git@github.com/Thezipperx/circuitlab-desktop`.

## Asistentes

- `firmware.set` recibe el lenguaje, y `firmware.load` lo toma de la extensión del archivo.
- `firmware.listing` muestra las instrucciones de un programa, `firmware.processor` cómo quedó el chip y `firmware.save` guarda el programa, o su `.hex`.
- `simulation.settings` ve y cambia el nivel de fidelidad.
- `board.describe`, `board.wires`, `board.field`, `board.emission` y `board.open` trabajan con la placa de KiCad.

Todos los comandos: [AUTOMATIZACION.md](AUTOMATIZACION.md).

## Correcciones

- **Temperatura del circuito:** con un valor distinto de 27 °C, cambian también la ganancia de los transistores, el umbral y la resistencia de los MOSFET y la tensión de los zener. A 27 °C los resultados son los de la 0.34, dígito por dígito.
- **Esquemas de KiCad:** un valor como «R1206_10K_1%» es de 10 kΩ. Se leía 0,1206 Ω.
- **Tiras WS2812:** aceptan los tiempos cortos que usa la biblioteca de Espressif.
- **Editor de programas:** la referencia de los pines sale de cada placa. Antes describía el ESP32 en todas las que no eran el Uno.
- **Osciloscopio:** los terminales de un integrado se nombran, como `V(U1.IO21/SDA)`, y no por su número.

## Límites

- **C para AVR:** lo que tarda cada cuenta es aproximado, el que tomaría avr-gcc con `-Os`. El ensamblador y el `.hex` son exactos.
- **ESP-IDF:** las tareas comparten un núcleo a 160 MHz, `app_main` empieza apenas hay tensión, e I²C funciona como maestro. No hay Wi-Fi, Bluetooth, MCPWM ni recepción por RMT, y de los registros solo están los de los pines. `printf` sale al terminar cada renglón.
- **Consumo dormido de un ESP32:** es el del módulo. Una placa de desarrollo agrega su conversor USB, su regulador y su LED.
- **Emisión radiada:** no cuenta los cables que se conecten a la placa, que en un ensayo real suelen ser los que más irradian. Sirve para comparar cambios y encontrar la fuente, no para certificar.
- Los límites de la [0.34](MEJORAS-0.34.md) sobre Linux y la versión portátil siguen igual.
