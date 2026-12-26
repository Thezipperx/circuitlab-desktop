# CircuitLab Studio 0.35

## 0.35.2 · Los 79 issues de la 0.35.1

**Ensamblador y .hex**

- **`.dw` y `.word` ocupan dos bytes por número.** Antes la instrucción siguiente podía escribirse encima de los datos. El relleno de un `.db` impar es un cero, como dice el aviso.
- **Un nombre de `.def` o `.set` vale desde donde está escrito.** Cambiarlo más abajo ya no altera lo anterior.
- **`F_CPU` es el reloj de la placa** también con la sintaxis de avr-gcc.
- **La EEPROM de `.eseg` está al simular,** y una dirección que el chip no tiene es un error. Si la placa ya tenía datos guardados, los conserva.
- **Un `.hex` cortado o mal formado se rechaza.** Antes se cargaba lo que hubiera hasta ahí.

**C**

- **Números:** el tipo de un literal como `0xFFFF`, las cuentas de `#if` en 64 bits, los `case` de un `switch` de 64 bits y `NaN` en una condición salen como en avr-gcc y en gcc.
- **`a ?: b`** calcula `a` una sola vez.
- **Biblioteca:** `fmin`, `fmax`, `lrint`, `%i` y `%lld` de `sscanf`, el límite de `strtoul` y los de 64 bits, la precisión de los enteros en `printf`, y `%n`.

**ESP32**

- **UART:** lo que llega mientras se transmite espera en la cola, en vez de perderse.
- **PWM (LEDC):** un canal que no existe da error y no toca a otro, un temporizador en pausa se puede desconfigurar, y sin su servicio un cambio gradual falla.
- **Temporizadores:** la cuenta de un GPTimer tiene sus 64 bits, uno habilitado no se puede borrar, y `esp_timer_get_next_alarm` mira solo los de `esp_timer`.
- **Pines:** `gpio_hold_en` deja la salida como estaba hasta soltarla, y `gpio_config` rechaza un pin que el chip no tiene.
- **ADC y DAC** tienen un solo dueño.
- **NVS:** abierta para leer, no se puede borrar. Pedir una clave con otro tipo responde que no está, como en el chip, y ahora además se avisa.

**Sketches que tocan registros**

- **El monitor serie** muestra todo lo que se imprime aunque estén llegando datos, y `Serial.flush()` termina con las interrupciones cortadas.
- **La EEPROM** tarda 3.4 ms por escritura sin frenar a `micros()`, y `EEPROM.update` no escribe si el byte es el mismo.
- **`analogReference`** usa las referencias de cada chip: en un Mega, `INTERNAL1V1` es 1.1 V.
- **`analogReadResolution`, `analogWriteResolution`, `digitalToggle` y `avr/power.h`** valen también con registros. `analogWriteFreq` se avisa, porque un AVR no la tiene.

**Netlists de SPICE**

- **Temperatura:** cada valor corresponde a su `TNOM`, y los transistores y MOSFET cambian con la temperatura según las leyes de SPICE. Una `.temp` que no entra se cambia por la más cercana y se avisa.
- **`SCALE` y `M`** valen en resistencias, capacitores, bobinas, fuentes de corriente y subcircuitos.
- **`.ic`** fija la tensión con la que empieza un nodo, con `UIC` y sin él. También se exporta. Un capacitor tiene para eso una opción nueva en Avanzadas: **Al empezar desde el punto de operación**.
- **Potencias seguidas:** `2**3**2` da 64, como en ngspice, y no 512.
- **Lo que no se calcula se avisa:** el segundo coeficiente de `TC` y el comienzo de la captura, `TSTART`.

**Análisis**

- **Ruido:** una red no tiene ruido respecto de sí misma, el reparto por pieza sale de la misma cuenta que el total, y una resistencia ya no se puede elegir como estímulo.
- **Thévenin** en Máxima incluye los cables que llegan a la carga.
- **Sensibilidad** muestra los avisos de sus corridas, como una pieza demasiado caliente.
- **Monte Carlo** calcula todas las corridas con el circuito que tenía al empezar, aunque lo edites mientras tanto. Si lo pide un asistente, el formulario muestra su distribución y sus tolerancias.
- **Elegir otro análisis** corta el que está en marcha, y después de un error no queda nada viejo para exportar.
- **El ajuste de la curva** de un MOSFET sale adelante aunque todos los puntos estén por debajo del umbral inicial. Si no hay valor que sirva, lo dice.
- **Un barrido con dos variables** pedido por un asistente calcula las dos. Antes la segunda se ignoraba.

**Osciloscopio**

- **Una expresión se mide en su unidad:** `A*B` de una tensión y una corriente da watts, y `A/B`, ohms.
- **Donde una expresión no tiene valor,** la curva se corta y se avisa. Antes quedaba en cero.
- **El instante inicial** que solo dibuja el arranque no cuenta para el disparo, los cursores ni el CSV.
- **Al quitar la señal del disparo,** el disparo se apaga. Y una sonda C suelta no impide sumar A y B.
- **Una fórmula larga** se guarda entera.

**Placas y esquemas de KiCad**

- **Si la placa cambia mientras se mide,** los cables se miden otra vez.
- **Una pista que cruza una zona angosta** está unida a ella en cualquier lugar.
- **La corriente que admite un cable** es la que lleva cuando se pasa la primera de sus pistas en paralelo.
- **El campo no depende del orden de los pads** en el archivo.
- **Cada uso de una subhoja** tiene la unidad del símbolo que le toca.
- **Los números de `Sim.Params`, los fusibles y las lámparas** se leen con `µ` y con coma decimal. Lo que no se entiende se avisa.
- **Las alimentaciones locales** de dos hojas no se juntan al elegir la referencia.
- **Un símbolo sin su definición** se nombra en un aviso y cuenta entre los que faltan.

**Proyectos y programas**

- **Un guardado lento** queda a nombre del circuito que se guardó, aunque ya haya otro en pantalla. Antes el segundo podía escribirse sobre el archivo del primero.
- **Un asistente que consulta el proyecto** no hace que un cambio sin guardar figure como guardado.
- **Un borrador de Código** es de su circuito y del programa sobre el que se escribió, y se ve como **Cambios sin programar**.
- **`firmware.set` sin programa** ya no reemplaza el que había, y el lenguaje de un `.c` no sale de sus comentarios.
- **En Windows, guardar sobre un archivo que otro programa está leyendo** se reintenta hasta seis segundos, en vez de dos. Uno de solo lectura se rechaza enseguida.
- **La lista de materiales** separa las piezas del mismo valor con otra tolerancia, otro coeficiente térmico u otras pérdidas.

**Puede dar distinto que en la 0.35.1**

- Una netlist abierta a otra temperatura que 27 °C, con `M` en un subcircuito o en una fuente de corriente, o con potencias seguidas.
- El límite de corriente de los cables que salen de una placa.
- Un esquema de KiCad con alimentaciones locales, o con fusibles y lámparas escritos con coma.

En los circuitos dibujados acá no cambia ninguna tensión, salvo donde corre un programa que toca registros o con ESP-IDF: ahí algunos instantes se corren unos microsegundos.

Corrige #59 a #137.

## 0.35.1 · Los 21 issues de la 0.35.0

**Placas de KiCad**

- **Si abrís otro circuito mientras se lee una placa,** la lectura se descarta y se avisa. Antes sus cables podían reemplazar a los del circuito nuevo.
- **Una placa actualizada queda por guardar** aunque el esquema sea el mismo. Antes la ventana se cerraba sin preguntar, y el archivo seguía con la placa anterior.
- **Un archivo cortado se rechaza,** y la placa que había sigue en su lugar. Lo mismo con un esquema.
- **Si una pista ya no está, su cable vuelve a ser ideal.** Las medidas que escribiste vos se quedan, y el Registro las nombra. También las de un proyecto guardado con la 0.35.0, que no dice de dónde salió cada una.
- **El cobre que se toca por el borde está unido:** una pista, una vía u otra zona al costado de una zona. De paso, una placa grande se lee hasta 14 veces más rápido.
- **Los pads de un mismo pin son una sola pieza.** Antes su orden en el archivo cambiaba la resistencia y podía inventar una sobrecarga.
- **La corriente que admite un cable** sale del cobre de su capa y de su tramo más angosto, y es la misma que muestra la pestaña Placa.
- **Una corriente continua** ya no aparece con componentes a 1 o 2 kHz en el campo.
- **El CSV de la emisión** trae sus datos. Antes el nombre y el contenido estaban cambiados.

**Análisis**

- **Respuesta en frecuencia:** cada diodo y cada transistor responde según su propia temperatura, y con su resistencia por delante. Con mucha corriente, un diodo podía dar 70 dB de más o de menos. Ahora los diodos coinciden con ngspice, y los transistores quedan a alrededor de 1 dB.
- **Ruido:** el de cada resistencia sale de lo que vale a esa temperatura, y cada pieza usa la suya. Se suman la ESR, los bobinados, los cables y las resistencias internas de los semiconductores.
- **Fidelidad Máxima:** cada terminal se mide en su lugar. Antes `V(R1.1)` y `V(R1.2)` daban la tensión de la etiqueta de su red.
- **Barridos en Detallada:** los defectos comunes de una pieza cambian con cada valor.
- **Monte Carlo** mide la dispersión de los cortes sin redondearlos, y **Sensibilidad** muestra las tolerancias menores que 1 %.

**Netlists de SPICE**

- **Exportar** incluye la temperatura, los coeficientes de las resistencias y la fidelidad. De −20 a 127 °C, el punto de operación en ngspice es el de acá.
- **Abrir:** el nodo interno de un subcircuito no se une con una red de afuera que se llame parecido. También se leen los coeficientes de temperatura, y un Schottky con tensión de ruptura conserva su caída directa.

**Curva de una pieza**

- **Un valor que el proyecto no admite** se rechaza al escribirlo. Antes entraba, y el proyecto dejaba de ser válido.
- **Un punto imposible,** como la impedancia de un capacitor a 0 Hz, se explica en vez de confirmar un error infinito.
- **En Detallada y Máxima** la curva tiene las mismas pérdidas que el cálculo, y dice cuáles son.
- **Los puntos de VGS o VBE** de un transistor van en su propio gráfico, con su curva.
- **Con Análisis y Curva abiertos,** un gráfico recortaba al otro.

**Zener de más de 33 V**

- Con el modelo físico no conducían nunca, y tampoco un LED de muchos volts. Ahora recortan a su tensión. Si un circuito tuyo tiene uno, su resultado cambia: en el ejemplo **Fuente flyback de red**, el pico del interruptor pasa de 351 a 306 V, porque su zener de 150 V ya trabaja.

**Archivos**

- **Un programa en ensamblador o en `.hex`** se guarda con su extensión. Antes quedaba `.asm.txt`.
- **En Windows, guardar mientras otro programa lee el archivo,** como un antivirus o una copia en la nube, se reintenta durante dos segundos. Antes fallaba, y un guion pedido desde otra instancia podía quedar esperando para siempre.

Corrige #38 a #58.

## 0.35.0 · Programar el chip, y la placa dentro de la simulación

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
