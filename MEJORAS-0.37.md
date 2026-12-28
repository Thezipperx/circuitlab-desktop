# CircuitLab Studio 0.37

## 0.37.2 · Los proyectos viejos de KiCad se actualizan, y las llaves se manejan sobre el esquema

- **Un proyecto importado de KiCad con una versión anterior se actualiza al abrirlo.** Las partes que entonces no tenían modelo, y hoy sí, lo reciben: una llave vieja se puede abrir y cerrar. También se leen del esquema los límites que antes eran genéricos, como los 50 V de un capacitor o los datos de un TIP3055. Solo cambia lo que nadie tocó, se avisa cuántas partes fueron, el detalle queda en Registro y se puede deshacer. Una parte que no se reconoce con seguridad queda como estaba.
- **Las importaciones nuevas guardan qué símbolo era cada parte sin modelo,** para que una versión que lo aprenda la reconozca sin volver al archivo de KiCad.
- **Llaves, pulsadores, niveles lógicos y encoders se manejan sobre el esquema mientras se simula,** con un botón junto a la parte que dice cómo está. El dibujo de KiCad de una llave no cambia al cerrarla, y antes había que buscar el botón en Propiedades.
- **Una alimentación que se apaga ya no detiene la simulación.** Al abrir la llave general de una fuente, un operacional o un ICL7660 que se quedaba sin tensión podía cortar todo con «El circuito no converge». Ahora se apagan y vuelven a encender. Lo mismo vale para compuertas, contadores, memorias, sensores, pantallas, placas y servos con una alimentación débil. En algunos controladores de fuentes conmutadas (TL494, SG3525, UC3842) con 1 kΩ en serie con su alimentación todavía puede aparecer.
- **Un módulo reductor, un DC-DC o un servo que piden más de lo que da su fuente la hunden, pero ya no la dan vuelta.** Con una fuente muy débil aparecían cientos de voltios negativos en su entrada.
- **El ruido externo se ve en una captura larga.** Cuando los flancos de una fuente conmutada o las chispas de un motor no entraban en la captura, el osciloscopio los sacaba todos, y las muestras podían caer siempre en la parte tranquila: la onda parecía limpia. Ahora queda el pico más alto y el más bajo de cada tramo, como en un osciloscopio con detección de picos, y avisa que te acerques para ver todos los pulsos.
- **Medidas ya no inventa la frecuencia de un ruido cuyos pulsos no entran en la captura.** Una fuente de 65 kHz vista durante 1 s podía leerse como 4 kHz. Ahora dice que te acerques para medirla. Una señal más grande que el ruido se mide igual que antes.
- **En Por tiempo se calculan también los orígenes rápidos,** como los 65 kHz de una fuente conmutada durante 5 s, que antes se dejaban afuera. Tarda más: se ve cuánto falta.
- **Una acción que cambia el origen del ruido** trae la tensión, la frecuencia y el acople usuales de ese origen, como al elegirlo en Propiedades. Antes una «Fuente conmutada cercana» seguía con la frecuencia del origen anterior. Si otra acción fija uno de esos valores en el mismo momento, vale el suyo.
- **Lo que deja cada flanco del ruido** se sigue con pasos más cortos, y su valor eficaz es más exacto en una captura larga.
- **Un diodo de un proyecto viejo** toma del esquema solo sus propios límites, y no los de otro de su familia.
- **Registro** muestra la hora en 24 horas.

**Puede dar distinto que en la 0.37.1:** los circuitos con ruido externo, los proyectos importados de KiCad con una versión anterior, y los que alimentan un módulo reductor, un DC-DC o un servo con una fuente a la que no le alcanza la corriente. También el encendido y el apagado de los operacionales, mientras tienen menos de 1 V de alimentación.

## 0.37.1 · Los 123 issues de la 0.37.0, y más correcciones

**Sketches de Arduino**

- **Leer un pin justo después de escribir otro** da el nivel nuevo. Antes daba el de antes de escribir, y un teclado de matriz informaba la tecla de otra fila. La lectura tarda 1 µs cuando una salida acaba de cambiar.
- **`p++` sobre un texto o un array** avanza el puntero, y también se admiten `*p++` y `*++p`.
- **Verificar** rechaza un nombre sin declarar, una variable repetida o una constante que se modifica, aunque esa parte no se ejecute.
- **Dividir un decimal por cero** da `inf` o `nan` y el programa sigue, con un aviso, como en la placa. Con enteros sigue siendo un error. Hay `INFINITY`, `isinf()` e `isfinite()`.
- **`round()`** da un entero en las placas AVR: `round(5.4)/2` es 2.
- **`pgm_read_byte(tabla + i)`** lee ese byte de la tabla, y un `for` de rango adentro de otro recorre cada fila de un array de dos dimensiones.
- **Los límites** `UINT16_MAX`, `INT32_MAX`, `LONG_MAX` y parecidos valen lo que en la placa, y `#if true` se cumple. `F_CPU` es la del reloj elegido: 8 MHz en el ATtiny85.
- **`Timer1`, `MsTimer2` y `attachInterrupt(…, LOW)`** siguen funcionando si se configuran con las interrupciones apagadas o si el pin queda en bajo, y `tone()` libera el pin del PWM.
- **LEDC en el ESP32:** `ledcWrite()` y `ledcWriteTone()` ya no confunden un canal con el pin del mismo número.
- **`REG++`, `sizeof`, las conversiones a `size_t`, `word` o `boolean`, `int &a = x, b = y;`, `for (auto x : {…})`, `strtol(…, 0)` y `memcpy` con variables sueltas** dan lo mismo que el compilador.
- **`print()`** escribe `ovf` cuando el número no entra, y `printf` redondea los empates al par, como la biblioteca de C. También en los programas en C de la Pico y el ESP32.

**Programas en C: Pico, ESP32 y AVR**

- **Pico, DMA:** un canal se puede deshabilitar en plena transferencia, espera al temporizador aunque se active después, y no deja parados a los demás al copiar de RAM a RAM.
- **Pico, PIO:** respeta el origen fijo del programa, retoma un `PULL` forzado y atiende los manejadores compartidos por prioridad. pioasm acepta etiquetas que empiezan con `pin` y las constantes `.define public` de afuera de los programas.
- **Pico, lo demás:** `check_sys_clock_khz`, `busy_wait_until`, `__wfe` y `__sev`, `gpio_get_all`, el formato del SPI, el plazo del I²C, las interrupciones del PWM y del puerto serie, el canal del ADC y los registros que se limpian escribiendo un 1 responden como en la placa.
- **Compilador:** campos de bits, estructuras empaquetadas, `bool` con `++`, inicializadores con campos nombrados, arreglos `extern`, punteros a funciones de biblioteca y `printf` con `%.*f` dan lo que daría el compilador de la placa.
- **ESP32:** el LEDC que pasa el fin del período, los pines después de un reinicio o de dormir, el puerto automático del I²C, las alarmas de un contador ya vencido y la polaridad del SPI.
- **ATtiny85 y Micro:** el PWM de PB4, la referencia de 2,56 V con capacitor, y las entradas ADC8 a ADC13 con el sensor de temperatura.

**Modelos**

- **El TL431, el Darlington y el LM393** solo toman corriente. Antes podían entregarla, y llevar un nodo a miles de voltios negativos.
- **Los reductores** no absorben corriente ni pasan su límite en el punto de operación.
- **Un chip apagado o alimentado al revés** ya no es un cortocircuito, y una pieza dañada no deja pasar corriente por su capacidad.
- **Los sensores de temperatura** aceptan cero y valores negativos. Una histéresis con los umbrales al revés se rechaza.
- **La OLED de 128 × 32** consume solo por los puntos que se ven.

**KiCad y SPICE**

- **KiCad:** se leen bien la salida de una fuente AC/DC, los transformadores «2×12 V» y «230V:12V», los contactos NC y NO, los fusibles lentos, los límites en mW, VDC y 6V3, los valores `2r2` y `1/10W 10k`, los reguladores de 12 y 15 V, los que se habilitan en bajo, el resonador de tres patas y la polaridad del amperímetro.
- **Placas de KiCad:** se abren las que tienen arcos en un relleno o en el borde, y un plano con pistas finas ya no impide tomar las medidas.
- **SPICE:** entran los parámetros llamados `E` y `T`, los triángulos con `PW=0`, los tiempos relativos de `PWL`, una resistencia de 0 Ω y un `.tran` de más de 10 s con su estado inicial. Un `PWL` con una repetición imposible se avisa en vez de colgar la ventana.
- **La netlist** simula en el tiempo cuando el proyecto no dice el modo, como la aplicación.

**Análisis**

- **Detrás de una aislación,** la respuesta en frecuencia, el ruido y Thévenin dan lo mismo que con las masas unidas. Antes podían dar cualquier cosa.
- **El ruido de un potenciómetro** en un extremo es el de la resistencia que queda, y la fase de una fuente lógica no sale invertida.
- **El espectro** con ventana rectangular mide bien la amplitud en capturas de más de 16 384 muestras.
- **La revisión** avisa un LED conectado al revés, y el informe de esfuerzos muestra la salida de un operacional ideal.
- **El formulario** suelta las piezas que ya no están en el circuito, y no ofrece fuentes de pulso donde no sirven.
- **La respuesta en frecuencia** cuenta las bobinas del transformador de dos secundarios, los relés de dos polos y biestables y los motores paso a paso, y el capacitor de salida y el lazo del módulo reductor. Antes los tomaba como resistencias.
- **El ruido** cuenta el canal de los JFET, los MOSFET de empobrecimiento y los Darlington. Las piezas activas sin ruido en su modelo se nombran en un aviso.

**Osciloscopio y ventana**

- **Medidas** ya no queda vacía cuando un microcontrolador deja dos muestras en el mismo instante.
- **La frecuencia y el ciclo útil** no cuentan los cruces que agregan el rizado o el ruido: una senoidal de 50 Hz con 8 % de rizado podía leerse como 100 Hz.
- **En Por tiempo,** salir del campo Duración sin tocarlo ya no la redondea, y los valores chicos de una acción se muestran completos.
- **Ctrl+D, Ctrl+Y y Ctrl+S** funcionan con Bloq Mayús activado.
- **En Por tiempo,** la captura toma muestras suficientes para la frecuencia que programes y para los pulsos cortos. **Detener y ver** conserva los avisos y las corrientes, y otro proyecto u otras acciones en medio del cálculo no reciben el resultado anterior.
- **Las acciones** de una llave o un pulsador solo admiten sus estados, y «De» muestra el valor real cuando una acción interrumpe a otra.
- **Propiedades** responde después de seleccionar varios elementos. Antes sus botones quedaban muertos hasta reiniciar.
- **Las señales de nodos y cables** se ven con cualquier fidelidad, también con todos los cables ideales o todos reales.
- **El nombre de una señal** dice los terminales que mide el motor. En más de cien piezas decía otros; el valor era el correcto.
- **Medir en B** muestra el canal si estaba quitado. **Ctrl+V** pega lo último que copiaste, y deshacer o abrir otro circuito suelta la selección.
- **Placa:** en Ondas alrededor el zoom se queda donde apuntás, y Escape lo quita sin cerrar el panel.
- **La curva de un JFET de canal P** va con la tensión de puerta positiva, igual que sus puntos.

**Asistentes**

- **`simulation.run`** rechaza más de 200 acciones en vez de recortarlas. Sin `actions` usa las guardadas, y un pedido rechazado no cambia el proyecto.

**Puede dar distinto que en la 0.37.0:**

- Los sketches que leen un pin en el mismo instante en que cambiaron otro, por 1 µs.
- Los programas que dependían de alguno de los errores de arriba, como la demora de un ATtiny85 a 8 MHz. Un programa en C puede correrse unos ciclos de reloj, y el DMA de la Pico también.
- Los circuitos con TL431, Darlington, LM393, reductores en su límite, o chips sin alimentación o al revés.
- Los esquemas de KiCad que se vuelvan a importar: cambian los valores y límites que antes se leían mal.

## 0.37.0 · Simular una placa completa, y por el tiempo que elijas

**Raspberry Pi Pico en C, con su SDK**

- **En Código, Lenguaje: C.** Se escribe `main()` con las bibliotecas `pico/stdlib.h` y `hardware/…`: GPIO con interrupciones, PWM, conversor, I²C, SPI, puerto serie, temporizadores y relojes.
- **PIO:** los programas van en un archivo `.pio`, con las instrucciones y las directivas de pioasm, y corren ciclo por ciclo. Se importa y se edita en **Bibliotecas**, al lado del programa.
- **Las bibliotecas** `.h` y `.pio` se pueden ver y editar en la ventana de Código. Antes había que cambiarlas afuera e importarlas otra vez.
- **DMA:** canales encadenados, al ritmo del PIO, del PWM o de los temporizadores, y entre memorias.
- **Sin simular:** el segundo núcleo, la radio de la Pico W, y el DMA con el conversor, el I²C, el SPI o el puerto serie.

**Componentes nuevos**

- **Pantalla OLED (SSD1306)** de 128 × 64 o 128 × 32, por I²C. Los sketches la usan con `Adafruit_SSD1306`; un programa en C le habla por el bus.
- **Encoder rotativo con pulsador** (EC11, KY-040). En Propiedades, mientras simula: ↺ Izquierda, Pulsar y Derecha ↻. No tiene rebotes.
- **Entrada de red:** fase, neutro y tierra, con el neutro unido a tierra.
- **Módulo reductor con su FB a la vista** (XL4016 y parecidos). Usa valores medios: no muestra el rizado de conmutación.
- **Datos comerciales** de LM6171, OP07, TIP3055, TIP2955, BD139, BD140 y BCP56-16.

**Simular un tiempo elegido, sin correr en vivo**

- **La pestaña Por tiempo** calcula entera la duración que pidas, hasta una hora, y la muestra en el osciloscopio al terminar. Reemplaza a la Captura única, que admitía hasta 10 s, seguía la escala de tiempo del osciloscopio y podía acortar los 20 ms de fábrica.
- **Acciones programadas:** en un momento exacto cambia un potenciómetro, una llave, un pulsador, un encoder, una fuente o el valor de otra pieza. Por ejemplo, a los 500 ms, RV1 de 100 % a 25 %. El cambio puede ser de golpe o tardar lo que digas. También con clic derecho sobre la pieza → **Programar un cambio…**
- **Mientras calcula** se ve cuánto falta y se pueden cambiar valores en el esquema: el cálculo sigue con los de antes. Si cambian las conexiones o las piezas, se detiene.
- **Detener y ver** muestra lo calculado hasta ahí.
- **Las acciones se marcan sobre la onda,** y al acercarte ese tramo se vuelve a calcular con más detalle. Se guardan con el proyecto.
- **Un asistente** las pide con `simulation.run` y `actions`.

**Más rápido**

- **Un circuito con una fuente aislada** ya no repite cada cuenta decenas de veces. Lo que está detrás de la aislación cuelga del resto por corrientes de picoamperes, y el redondeo de sus amperes no lo dejaba quedarse quieto. Ahora su corriente total se suma aparte, sin ese redondeo. La fuente de 30 V y 5 A completa, con su Pico, calcula 34 ms en 8 s en vez de 55 s, y su resultado difiere en microvoltios del que da con la masa unida a tierra; antes difería en 3 mV.

**KiCad**

- **Una biblioteca propia** que conserva adentro el nombre original (`Mi_Lib:Amplifier_Operational_OP07`) se reconoce igual que la de KiCad.
- **Un relé de dos polos** con contactos 11/12/14 y 21/22/24 entra con los dos, y los aisladores de bajo consumo (ISO7721, Si86xx, ADuM764x) tienen modelo.
- **Un interruptor o pulsador** que dice «NC» o «normalmente cerrado» entra cerrado.
- **Los símbolos propios** de una toma de red, una fuente cerrada (LRS, HLK), un módulo reductor, una OLED, un encoder, un fusible o un interruptor se reconocen por sus terminales y por lo que dicen.
- **Los límites que dice el esquema** llegan a cada parte: los 50 V de un capacitor, los 3 W de una resistencia, los VA de un transformador y los de la hoja de datos de un transistor o un diodo conocido. Antes se juzgaban como partes chicas y aparecían avisos falsos.
- **Una pantalla OLED** muestra su imagen también dentro del símbolo de KiCad, y en grande en Lecturas.
- **Un transformador con su potencia escrita** trae la resistencia de sus devanados, y un fusible lento («250 mA T») deja pasar el arranque.

**Correcciones**

- **El punto de operación** de una placa con lazos de regulación se encuentra en casos en que antes no convergía.
- **El encoder** queda donde estaba al parar el giro continuo.
- **Un asistente** puede rearmar un shunt de cuatro terminales: `project.describe` da sus elementos internos y `project.build` los acepta.
- **En un circuito sin tierra,** el 0 V es la red de retorno más usada de la placa, como GND_P o AGND. Antes era un terminal de la primera fuente, y V(+15V) podía leerse como 10 V.
- **El osciloscopio** muestra las escalas sin pisarse y el menú Ajustes completo en una ventana chica.
- **Un chip de un bus con una alimentación que sube de a poco** ya no detiene el cálculo con «El circuito no converge».

**Puede dar distinto que en la 0.36.2:** los circuitos sin tierra, porque cambia dónde está el 0 V, y los que tienen una fuente aislada, en milivoltios. Los 371 ejemplos anteriores dan lo mismo, dígito por dígito.
