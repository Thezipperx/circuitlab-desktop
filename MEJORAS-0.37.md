# CircuitLab Studio 0.37

## Sin publicar · Correcciones

**Sketches de Arduino**

- **Leer un pin justo después de escribir otro** da el nivel nuevo. Antes daba el de antes de escribir, y un teclado de matriz informaba la tecla de otra fila. La lectura tarda 1 µs cuando una salida acaba de cambiar.
- **`p++` sobre un texto o un array** avanza el puntero, y también se admiten `*p++` y `*++p`.
- **Verificar** rechaza un nombre sin declarar, una variable repetida o una constante que se modifica, aunque esa parte no se ejecute.
- **Dividir un decimal por cero** da `inf` o `nan` y el programa sigue, con un aviso, como en la placa. Con enteros sigue siendo un error. Hay `INFINITY`, `isinf()` e `isfinite()`.
- **`round()`** da un entero en las placas AVR: `round(5.4)/2` es 2.
- **`pgm_read_byte(tabla + i)`** lee ese byte de la tabla, y un `for` de rango adentro de otro recorre cada fila de un array de dos dimensiones.
- **`print()`** escribe `ovf` cuando el número no entra, y `printf` redondea los empates al par, como la biblioteca de C. También en los programas en C de la Pico y el ESP32.

**Análisis**

- **La respuesta en frecuencia** cuenta las bobinas del transformador de dos secundarios, los relés de dos polos y biestables y los motores paso a paso, y el capacitor de salida y el lazo del módulo reductor. Antes los tomaba como resistencias.
- **El ruido** cuenta el canal de los JFET, los MOSFET de empobrecimiento y los Darlington. Las piezas activas sin ruido en su modelo se nombran en un aviso.

**Osciloscopio y ventana**

- **Medidas** ya no queda vacía cuando un microcontrolador deja dos muestras en el mismo instante.
- **La frecuencia y el ciclo útil** no cuentan los cruces que agregan el rizado o el ruido: una senoidal de 50 Hz con 8 % de rizado podía leerse como 100 Hz.
- **En Por tiempo,** salir del campo Duración sin tocarlo ya no la redondea, y los valores chicos de una acción se muestran completos.
- **Ctrl+D, Ctrl+Y y Ctrl+S** funcionan con Bloq Mayús activado.

**Puede dar distinto que en la 0.37.0:** los sketches que leen un pin en el mismo instante en que cambiaron otro, por 1 µs. El resto del cálculo en el tiempo da lo mismo, dígito por dígito.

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
