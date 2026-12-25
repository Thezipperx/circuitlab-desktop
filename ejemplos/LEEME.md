# Circuitos de ejemplo grandes

Dieciséis proyectos para exigir el simulador. Se abren desde **Ejemplos → Circuitos grandes** y se calculan con el botón Simular. Sus archivos están en la carpeta [dist/circuitos](../dist/circuitos/) y también se abren con Archivo → Abrir. Necesitan la versión 0.29.0 o una posterior: con las anteriores algunos no llegan al final o dan resultados equivocados.

| Archivo | Qué exige | Componentes | Captura | Tiempo de cálculo |
|---|---|---|---|---|
| `fuente-conmutada-240w` | Conmutación rápida y lazos de control | 134 | 5 ms | 40 s |
| `variador-trifasico` | Potencia y electromecánica | 125 | 250 ms | 2 min |
| `computadora-8-bits` | Lógica digital y memorias | 62 | 50 ms | 40 s |
| `estacion-de-medicion` | Firmware, buses y sensores | 98 | 25 ms | 35 s |
| `amplificador-de-audio` | Analógica lineal y válvulas | 131 | 60 ms | 5 s |
| `sintetizador-pll` | Lazo de fase, contadores y displays | 65 | 80 ms | 50 s |
| `cargador-solar` | Panel, batería y seguimiento de potencia | 73 | 60 ms | 1 min |
| `control-de-potencia-ca` | Tiristores, disparadores y contactores | 81 | 100 ms | 10 s |
| `mesa-posicionadora` | Motores, sensores y memoria | 65 | 100 ms | 15 s |
| `amplificador-clase-d` | PWM con comparadores y realimentación | 78 | 3 ms | 30 s |
| `anillo-de-seis-placas` | Seis microcontroladores y puertos serie | 38 | 90 ms | 10 s |
| `emisora-y-receptor-am` | Resonador, radiofrecuencia y válvulas | 66 | 8 ms | 25 s |
| `adquisidor-de-16-canales` | Sensores, multiplexores y siete fuentes | 102 | 9 ms | 25 s |
| `multiplicador-serie` | Aritmética secuencial y enlace serie | 60 | 5,2 ms | 10 s |
| `banco-de-contadores` | Veinte tipos de contadores en cascada | 90 | 30 ms | 30 s |
| `bus-de-datos` | Tres estados, registros y selectores | 105 | 7,5 ms | 10 s |

Mientras calcula, una barra muestra el avance y permite cancelar. Usá la captura única que ya viene elegida: el modo en vivo no alcanza el tiempo real con estos circuitos. Los componentes son modelos genéricos, así que sirven para estudiar, no para construir.

---

# Fuente conmutada de 240 W

Tiene 134 componentes en nueve hojas.

| Hoja | Etapa |
|---|---|
| 1 | Red de 220 V eficaces, fusible, NTC, varistor, filtro y puente rectificador |
| 2 | Corrección del factor de potencia con un TL494 a 100 kHz, lazo de corriente y de tensión, bus de 380 V |
| 3 | Fuente auxiliar flyback: 12 V para el primario y 12 V aislados para el secundario |
| 4 | Puente completo con SG3525, dos drivers con bootstrap y transformador con punto medio |
| 5 | Rectificación sincrónica, filtro de salida y carga con escalón |
| 6 | Aisladores digitales y drivers de los rectificadores |
| 7 | Realimentación aislada con TL431 y optoacoplador |
| 8 | Protección de sobrecorriente y de sobretensión con traba |
| 9 | Arduino: mide, puentea la NTC con el relé, regula el ventilador e informa por serie |

## Qué mirar

La captura guardada es de 5 ms y tarda alrededor de un minuto en calcularse. La carga pasa de 10 A a 20 A a los 3,5 ms.

- **R22** es la salida de 12 V (canal A), la corriente de **L2** es la de salida (canal B) y **C4** es el bus de 380 V.
- **WM1** y **WM2** miden la potencia de entrada y de salida.
- **M1**, la llave de la corrección de potencia, conmuta desde los 0,1 ms: 0,3 ms con 2000 muestras alcanzan para verla. El puente (**M2** a **M5**, **T3**) empieza a los 0,92 ms, después del arranque suave: usá 1,2 ms con 2000 muestras.
- El monitor serie de **U22** muestra tensión y corriente.

Usá el paso fijo y la captura única. El modo en vivo no alcanza el tiempo real con este circuito.

## Valores medidos con el simulador

Con 20 A de carga, en el semiciclo de red de 10 a 20 ms:

| Medida | Valor |
|---|---|
| Potencia de salida | 238 W |
| Rendimiento, descontando la energía que entrega C4 | 89,5 % |
| Factor de potencia | 0,987 |
| Salida | entre 11,98 V y 12,28 V |
| Bus | entre 376 V y 388 V |
| Pico de arranque | 12,9 V |
| Mínimo en el escalón de 10 A a 20 A | 11,8 V |

El bus arranca precargado a 380 V y las dos auxiliares a 12,6 V, para no simular los cientos de milisegundos de la carga inicial. Los componentes son modelos genéricos: sirve para estudiar la fuente, no para construirla.

---

# Variador trifásico para motor de 400 V

| Hoja | Etapa |
|---|---|
| 1 | Red trifásica de 400 V, rectificador de seis diodos, precarga, contactor y bus de continua |
| 2 | Alimentación de mando y Arduino: secuencia, rampa y lectura del bus |
| 3 | Consigna filtrada, integrador de fase y tres senoides con tercera armónica |
| 4 a 6 | Una fase cada una: comparador, tiempo muerto, driver con bootstrap y dos IGBT |
| 7 | Medición de corriente, corte por sobrecorriente y motor |

Secuencia que se ve en la captura:

1. El bus se carga por la resistencia de 68 Ω y a los 65 ms cierra el contactor.
2. 15 ms después el Arduino habilita el inversor y sube la frecuencia hasta 49 Hz.
3. El motor llega a 1450 rpm. El pico de corriente en el arranque es de 3,5 A.

**Para probar:** subí `loadTorque` del motor (**M1**) o bajá **R53**, que fija el límite de corriente. La protección corta el inversor y el monitor serie pasa al estado 3. **RV1** es la consigna de velocidad.

---

# Computadora de 8 bits con chips lógicos

Un procesador microprogramado de bus único, con la ALU formada por dos 74181 y el microcódigo en tres memorias.

| Hoja | Etapa |
|---|---|
| 1 a 3 | Reloj con 555, reset, contador de programa, registro de direcciones y RAM |
| 4 y 5 | Registro de instrucción, contador de pasos y microcódigo |
| 6 a 8 | Acumulador, registro B, unidad aritmética y banderas |
| 9 y 10 | Registro de salida, decodificador y display de tres dígitos |

El programa de la RAM (**U10**) calcula la serie de Fibonacci: 0, 1, 1, 2, 3, 5… 233. Cuando la suma desborda, prueba la resta, XOR, OR y AND, muestra 89, 201 y 16, y se detiene cerca de los 45 ms. **D3** indica que terminó.

| Código | Instrucción | | Código | Instrucción |
|---|---|---|---|---|
| 0 | NOP | | 7 | XOR dirección |
| 1 | LDI valor | | 8 | OR dirección |
| 2 | LDA dirección | | 9 | JMP destino |
| 3 | STA dirección | | 10 | JZ destino |
| 4 | ADD dirección | | 11 | JC destino |
| 5 | SUB dirección | | 12 | OUT |
| 6 | AND dirección | | 15 | HLT |

Las instrucciones con operando ocupan dos bytes. Para escribir otro programa, cambiá el contenido de **U10** en hexadecimal.

---

# Estación de medición con dos microcontroladores

| Hoja | Etapa |
|---|---|
| 1 | Alimentación, masa de campo aislada y referencia de 2,5 V |
| 2 a 4 | PT100, lazo de 4 a 20 mA, vibración con filtro activo, celda de carga y conversores |
| 5 | Arduino Uno de campo y enlace aislado de tres hilos |
| 6 y 7 | Arduino Mega, reloj, EEPROM y puerto de expansión |
| 8 a 11 | Barra de LED, display, salidas de 4 a 20 mA y 0 a 10 V, alarma con relé y zumbador |

El monitor serie de **U11** muestra, por trama: número, errores, temperatura, presión (en centésimas de bar), vibración (en mV), peso (en cuentas) y estado.

- La PT100 de 138,5 Ω se lee como 99,7 °C, y el lazo de salida entrega 11,89 mA.
- El peso da 0 en la captura guardada, porque un HX711 tarda 50 ms en dar su primer dato. Para verlo, poné 65 ms y 1300 muestras: el cálculo lleva alrededor de un minuto.
- **R4** es la PT100 y **RV1** el límite de alarma, de 0 a 200 °C.

---

# Amplificador de audio con previo a válvulas

| Hoja | Etapa |
|---|---|
| 1 | Fuente de ±40 V, 12 V y alta tensión desde 220 V |
| 2 y 3 | Dos triodos ECC83, control de graves y agudos, volumen y seguidor catódico ECC82 |
| 4 a 6 | Entrada diferencial, etapa de tensión, polarización y salida clase AB con realimentación |
| 7 | Relé con retardo y detector de continua para el parlante |
| 8 | Vúmetro de cinco LED |

Con 0,1 V de entrada a 1 kHz entrega 13 V de pico sobre 8 Ω, unos 10 W, con 1,1 % de distorsión. Casi toda viene de las válvulas. El relé conecta el parlante a los 16 ms.

**Para probar:** **RV3** es el volumen, **RV1** y **RV2** los tonos y **RV4** la corriente de reposo. Con más volumen se ve cómo satura la segunda válvula.

---

# Sintetizador PLL con frecuencímetro

| Hoja | Etapa |
|---|---|
| 1 | Reloj de 10 kHz, divisores hasta 1 kHz y ventana de medición de 10 ms |
| 2 | CD4046: comparador de fase, filtro del lazo y oscilador controlado |
| 3 | Divisor programable con dos 74HC192 y selección entre dos números |
| 4 y 5 | Control de la medición, contadores y memoria |
| 6 | Decodificadores y displays |
| 7 | Registro Johnson de ocho etapas, suma ponderada y filtro |

El lazo multiplica 1 kHz por 47 y, a los 40 ms, por 62. La tensión de control se asienta en 2,425 V y en 3,20 V. El frecuencímetro mide en cientos de hertz: muestra 471 y después 619, con el ±1 propio de contar pulsos.

**Para probar:** los contactos de **S1** cambian las unidades del primer número. El osciloscopio muestra la tensión del filtro (**C4**) al engancharse. Para ver la senoide elegí **U25** con 100 µs por división: antes del filtro tiene 9 % de distorsión y después, 0,1 %.

---

# Cargador solar con seguimiento de máxima potencia

| Hoja | Etapa |
|---|---|
| 1 | Dos paneles de 5 A, uno con 60 % de luz, protección y medición de tensión y corriente |
| 2 | Reductor sincrónico de 31 kHz |
| 3 | Batería de 12 V con protección de polaridad, lámpara y salida USB |
| 4 | ESP32 y su alimentación |
| 5 | Conversores ADS1115 y MCP4725, sensor Si7021 e indicadores con PCF8574 |

El programa mueve el ciclo de trabajo y se queda con lo que aumenta la potencia. Los dos paneles juntos pueden dar 128,2 W a 17,15 V, y el lazo llega a ese punto en unos 30 ms. El monitor serie de **U6** muestra tensión, corriente, potencia, batería y temperatura.

**Para probar:** cambiá `irradiance` en **PV1** o **PV2** y volvé a simular: el punto de trabajo se corre solo.

---

# Tablero de control de potencia en CA

| Hoja | Etapa |
|---|---|
| 1 | Red de 220 V, fusible, varistor, vatímetro y fuentes de 12 V y 5 V |
| 2 | Atenuador clásico con diac y triac |
| 3 | Control de fase con ATtiny85, detector de cruce por cero y optotriac |
| 4 | Rectificador semicontrolado con dos SCR y un transistor uniunión |
| 5 | Arranque de un motor con contactor y enclavamiento |
| 6 | Temporizador con transistor uniunión programable y electroválvula |
| 7 | Termostato con relé de estado sólido |

| Medida | Simulación | Cálculo |
|---|---|---|
| Disparo del calefactor | 4,817 ms | 4,82 ms |
| Tensión eficaz del calefactor | 158,9 V | 161 V, sin la caída del triac |
| Tensión eficaz de la lámpara del atenuador | 209 V | 210 V, sin la caída del triac |

**Para probar:** **RP2** mueve el ángulo de disparo del calefactor y **RP1**, el del atenuador. **S2** es la parada del motor.

---

# Mesa posicionadora con Raspberry Pi Pico

| Hoja | Etapa |
|---|---|
| 1 | Alimentación y Raspberry Pi Pico |
| 2 | Eje X: motor bipolar con L293D |
| 3 | Eje Y: motor unipolar con 74HC595 y ULN2003 |
| 4 | Fin de carrera, sensor Hall, interruptores y ultrasonido |
| 5 | Acelerómetro, termómetro y memoria SPI |
| 6 | Luz, barrera óptica, fotodiodo y termistor por un multiplexor |
| 7 | Servo, pinza con relé de enclavamiento y alarma |

El programa lee todo, guarda un registro en la memoria y mueve los dos ejes 36 pasos. El monitor serie de **U3** muestra 2915 µs de eco para 50 cm, 0,98 g, 36,5 °C y el dato que recuperó de la memoria, 5042.

---

# Amplificador clase D realimentado

| Hoja | Etapa |
|---|---|
| 1 | Alimentación de 24 V y referencia |
| 2 | Entrada, amplificador de error y medición de la salida |
| 3 | Triangular de 100 kHz |
| 4 | Modulador y tiempo muerto |
| 5 y 6 | Medio puente cada una |
| 7 | Filtro LC y carga de 8 Ω |
| 8 | Corte por sobrecorriente con memoria |

Con 0,8 V de entrada a 1 kHz entrega 15,9 V de pico, unos 16 W, con 0,5 % de distorsión y 94 % de rendimiento.

**Para probar:** bajá **RL1** a 2 Ω: la protección corta la salida a los 125 µs.

---

# Anillo de seis placas por puerto serie

| Hoja | Etapa |
|---|---|
| 1 | Fuentes de 12 V, 5 V y 3,3 V |
| 2 | ATmega328P: sonda DS18B20, DHT22 y potenciómetro |
| 3 | ESP8266: sensor de luz |
| 4 | Blue Pill: LED RGB |
| 5 | ESP32-C3: relé que invierte un actuador lineal y tensión de la batería |
| 6 | ESP32-S3: llave de modo |
| 7 | Arduino Micro: muestra todo y cierra el anillo |

La placa 1 mide y manda un mensaje. Cada placa controla la suma, agrega su dato y lo pasa a la siguiente a 115 200 baudios. El monitor serie de **U6** muestra todas las mediciones y el de **U1**, la vuelta completa en 13,6 ms. El osciloscopio muestra la línea serie entre las dos primeras y el actuador.

**Para probar:** cambiá la velocidad en el programa de **U3**. La vuelta no termina y **U4** avisa que no entiende las tramas.

---

# Emisora y receptor de AM con válvulas

| Hoja | Etapa |
|---|---|
| 1 | Alta tensión con dos diodos de vacío |
| 2 | Oscilador con JFET y resonador cerámico de 100 kHz |
| 3 | Modulador con CD4053 y antena |
| 4 | Receptor sintonizado y detector |
| 5 | Audio con LM386 |
| 6 | Audio con triodo y pentodo |

El oscilador arranca solo en medio milisegundo y queda en 101 kHz. El audio de 1 kHz llega a los dos parlantes. Al principio se ve el transitorio del transformador de salida.

**Para probar:** poné **X1** en 95 kHz. La emisora queda fuera de sintonía y el audio cae más de veinte veces.

---

# Adquisidor analógico de 16 canales

| Hoja | Etapa |
|---|---|
| 1 | Fuentes de ±12 V y 5 V, e inversor ICL7660 |
| 2 y 3 | Elevador de 24 V con UC3842 y elevador integrado de 9 V |
| 4 | Puente de galgas con amplificador de instrumentación y PT100 |
| 5 | Fuentes de corriente con JFET y MOSFET de empobrecimiento |
| 6 | Lazo de 4 a 20 mA leído de tres maneras |
| 7 y 8 | Multiplexores CD4052, CD4053 y CD4067 |
| 9 | Retención, conversor de 4 bits y su salida analógica |

Los 16 canales pasan de a uno cada 0,5 ms. Todos quedan a menos de 0,25 % del valor calculado.

**Para probar:** cambiá **R11**, la galga, de 353,5 Ω a 357 Ω. El canal 0 pasa de 1,24 V a 2,47 V.

---

# Multiplicador secuencial de 8 bits con enlace serie

| Hoja | Etapa |
|---|---|
| 1 | Reloj de 100 kHz y secuencia de cuatro etapas |
| 2 | Dos generadores pseudoaleatorios para los operandos |
| 3 y 4 | Control, sumador y registros |
| 5 | Envío y recepción en serie del producto |
| 6 | Comparación, paridad y alarma |

Multiplica sumando y desplazando, un bit por vez, y manda el resultado por un cable. El osciloscopio muestra los datos en serie y el comienzo de cada operación. **D1** se enciende si lo recibido no coincide.

**Para probar:** borrá el cable que llega a la pata SER de **U39**: la alarma se enciende.

---

# Banco de contadores en cascada

| Hoja | Etapa |
|---|---|
| 1 | Oscilador RC con CD4060 y cambio de sentido cada 128 pulsos |
| 2 y 3 | Binarios que suben y reversibles |
| 4 y 5 | Décadas reversibles, que suben, y displays |
| 6 | Divisores con flip-flops JK y contador Johnson |
| 7 | Decodificadores y display de ánodo común |
| 8 | Comparación y alarma |

Sirve para ver las formas de encadenar contadores: por acarreo, por flanco y con dos relojes. El osciloscopio muestra el sentido de la cuenta y el acarreo de la primera década.

**Para probar:** poné **R2** en 15 kΩ: el reloj pasa de 10 a 20 kHz.

---

# Bus de datos de tres estados

| Hoja | Etapa |
|---|---|
| 1 | Reloj y decodificador de 16 estados |
| 2 y 3 | Doce chips que escriben en el mismo bus |
| 4 | Cuatro registros y un transceptor |
| 5 | Memoria 74HC670 y puertos de salida |
| 6 y 7 | Cinco multiplexores y ocho decodificadores que hacen lo mismo |
| 8 | Salida en serie por un optoacoplador y alarma |

En cada estado escribe un solo chip. El osciloscopio muestra los datos que salen del optoacoplador y la carga del registro. **D1** se enciende si un multiplexor no coincide con los demás.

**Para probar:** borrá el cable de la pata 1C0 de **U45**: la alarma se enciende.
