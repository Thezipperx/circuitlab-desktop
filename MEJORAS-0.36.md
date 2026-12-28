# CircuitLab Studio 0.36

## Sin publicar · Simular una placa completa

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

- **Los símbolos propios** de una toma de red, una fuente cerrada (LRS, HLK), un módulo reductor, una OLED, un encoder, un fusible o un interruptor se reconocen por sus terminales y por lo que dicen.
- **Los límites que dice el esquema** llegan a cada parte: los 50 V de un capacitor, los 3 W de una resistencia, los VA de un transformador y los de la hoja de datos de un transistor o un diodo conocido. Antes se juzgaban como partes chicas y aparecían avisos falsos.
- **Una pantalla OLED** muestra su imagen también dentro del símbolo de KiCad, y en grande en Lecturas.
- **Un transformador con su potencia escrita** trae la resistencia de sus devanados, y un fusible lento («250 mA T») deja pasar el arranque.

**Correcciones**

- **En un circuito sin tierra,** el 0 V es la red de retorno más usada de la placa, como GND_P o AGND. Antes era un terminal de la primera fuente, y V(+15V) podía leerse como 10 V.
- **El osciloscopio** muestra las escalas sin pisarse y el menú Ajustes completo en una ventana chica.
- **Un chip de un bus con una alimentación que sube de a poco** ya no detiene el cálculo con «El circuito no converge».

## 0.36.2 · Los 20 issues de la 0.36.1

**Osciloscopio**

- **La operación entre canales y el CSV** usan lo que deja pasar cada canal: con acople CA, sin el nivel continuo.
- **Acercar la captura o volver a la escala automática** ya no mueve los cursores ni cambia lo que dicen.
- **+ Ref** guarda el tramo que estás mirando, también al recorrer el historial en pausa.
- **Centrar el disparo** deja el nivel dentro de la señal, aunque sea un rizado de milivoltios sobre una tensión continua.
- **Única** ya no queda esperando un flanco que no puede llegar.
- **En Normal,** no hay medidas hasta el primer disparo, y el estado ya no pasa por EN VIVO mientras espera.
- **En FFT y XY,** la lectura se ve entera aunque la ventana sea chica. Los dos ejes de XY tienen las mismas divisiones.
- **La lista de señales** entra completa en una ventana chica: el botón **Quitar** ya no queda tapado por la barra de arriba.

**Archivos y Ajustes**

- **Guardar como:** si volvés al circuito con Deshacer antes de que termine, `Ctrl+S` guarda en el archivo nuevo. Antes podía pisar el original.
- **Dos cambios rápidos** de la aceleración por hardware dejan la última elección.

**KiCad**

- **Un tramo angosto en cobre más fino** ya no impide leer la placa, y conserva su límite de corriente.
- **Un valor que nombra otro campo del símbolo** se lee bien también en los archivos de KiCad 6.
- **«5 V», con espacio,** se lee igual que «5V» en `Sim.Params`. Antes daba 0 V.

**Netlists de SPICE (`.ic`)**

- **Dentro de un subcircuito,** vale para la red de cada copia, y no para otra de afuera con el mismo nombre.
- **Acepta espacios** en la expresión, y avisa lo que no entiende.
- **Un capacitor flotante** conserva la tensión inicial de cada uno de sus nodos.

**Placas con programa**

- **ESP32:** mandar el texto pendiente no suelta un pin retenido, y un temporizador LEDC desconfigurado no se reanuda sin configurarlo otra vez.
- **NVS:** dos espacios con barras en el nombre o en la clave ya no se confunden.
- **AVR:** un temporizador apagado con `power_timer1_disable` deja de contar.

**Puede dar distinto que en la 0.36.1:** una netlist con `.ic`, un programa que apague temporizadores o desconfigure LEDC, y las medidas entre canales con acople CA. Los 371 ejemplos dan lo mismo, dígito por dígito.

Corrige #156 a #175.

## 0.36.1 · El osciloscopio, más completo

**Lo nuevo del osciloscopio**

- **La rueda depende de dónde está el puntero:** sobre los números de la izquierda cambia los V/div, y sobre los de abajo, el tiempo. Sobre las ondas hace lo que diga el botón **Rueda ↔ / ↕**, y `Shift` usa el otro eje. Un cartel dice qué cambió. `Ctrl` ya no cambia a V/div.
- **Disparo:** modos **Auto** y **Normal**, y el botón **Única**, que captura un disparo y se detiene. Si la señal no llegaba al nivel, lo mueve y avisa. La marca **T** de arriba mueve el flanco en la pantalla. Con disparo, el tiempo se cuenta desde el flanco, y el estado dice DISPARADO, ESPERANDO, AUTO o CAPTURADO.
- **Perillas:** un panel a la derecha con V/div, s/div, posición vertical y horizontal, nivel, **Marcha**, **Única** y **Autoset**.
- **Vista general al pausar:** una tira muestra toda la captura, y la ventana se arrastra.
- **+ Ref** deja la onda elegida punteada en el fondo, y dice qué valor tenía lo que cambiaste. No se guarda con el proyecto.
- **En Ajustes, Manejo** reúne «La rueda cambia», «Disparo en (%)», «Panel con perillas» y «Vista general al pausar».

**Arreglos del osciloscopio**

- **El esquema vuelve a su lugar** al minimizar o separar el osciloscopio que estaba a pantalla completa. Antes quedaba oculto.
- **Con acople CC o CA, las ondas ya no se pierden** al acercarte, y se pueden mover. Mover una señal en automático cambia solo su lugar: la escala sigue a la onda.
- **Al cambiar el acople,** una onda que quedaba cortada se corre lo justo para verse entera.
- **En pausa,** lo capturado antes de cambiar s/div también se vuelve a calcular al acercarte.
- **FFT y XY** muestran todos los números de sus ejes.
- **Si la señal no llega al nivel de disparo,** se avisa: «Sin disparo: A no llega a 99 V».
- **Una señal nula** se muestra a 1 V/div, y no a 1 µV/div.

**En vivo**

- **La ventana dibuja solo lo que cambia.** En una PC con Windows, su trabajo bajó del 85 al 50 % de un núcleo en el Bus de datos, y del 83 al 53 % en el Amplificador de audio.
- **Los circuitos digitales grandes se calculan más rápido:** un chip que ve lo mismo que antes no se vuelve a calcular. Los resultados son los mismos, dígito por dígito.

| Circuito | Tiempo de cálculo |
|---|---|
| Banco de contadores | 24 % menos |
| Computadora de 8 bits | 23 % menos |
| Multiplicador serie | 13 % menos |
| Bus de datos | 10 % menos |

En los circuitos que no son digitales, el cálculo puede tardar entre 1 y 2 % más.

**Ajustes**

- **Ver → Ajustes…** (`Ctrl+,`) permite desactivar la aceleración por hardware, por si la placa de video da problemas. El cambio en la ventana vale desde la próxima vez que abras el programa.

**Diálogos y placas**

- **Un diálogo se cierra aunque la ventana esté tapada o minimizada.** Antes podía quedar abierto, con el circuito nuevo ya cargado detrás.
- **Una placa de KiCad donde casi toda la corriente va por un plano** se lee entera. Antes se descartaba con «La corriente que admite una pista no es válida».

## 0.36.0 · El osciloscopio se maneja como uno real

**Escala y posición**

- **La pantalla tiene 8 divisiones verticales,** en vez de 4, y el gráfico ya no se aplasta al abrir Cursores o Medidas.
- **Cada canal tiene su escala, su posición y su acople:** CC muestra la señal completa, y CA le quita su nivel continuo para ver de cerca un rizado o un ruido. Se guardan con el circuito.
- **Las ondas se arrastran.** También el cero de cada canal y el nivel de disparo. En Ajustes, **Mover todas las señales juntas** las mueve a la vez.
- **En automático, una tensión continua** queda en el medio de la pantalla, con el 0 V a la vista.

**En pausa**

- **La rueda y s/div cambian la escala de tiempo de la curva.** Antes solo cambiaba el número. La rueda acerca donde está el puntero.
- **Al acercarte, el tramo se vuelve a calcular** y la curva gana detalle.
- **Se puede volver hacia atrás** hasta diez pantallas.

**Cursores**

- **Los de tiempo y los de nivel se ven a la vez,** y se arrastran.

## Una pieza dañada se ve, y se repara ahí mismo

Cuando algo se rompe, un aviso sobre el esquema dice qué pieza fue y por qué, con el botón **Reparar y repetir**. Antes había que buscarlo al final del menú Simulación.

## Más rápido, con los mismos resultados

| Circuito | Menos tiempo de cálculo |
|---|---|
| Estación de medición | 32 % |
| Anillo de seis placas | 9 % |
| Bus de datos | 8 % |
| Banco de contadores | 7 % |
| Computadora de 8 bits | 3 % |
| Multiplicador serie | 3 % |

En el anillo de seis placas la mejora se nota después de la primera corrida.

Los 371 ejemplos dan lo mismo que en la 0.35.2, dígito por dígito: 1113 comparaciones en continua, transitorio y continuación.

## Para tener en cuenta

- Un proyecto con una escala vertical guardada a mano muestra el doble de rango, por las 8 divisiones.
- El centro de tensión salió de Ajustes: ahora se arrastra la onda. Los proyectos que lo tenían guardado lo conservan.
- En una ventana chica, el aviso de pieza dañada puede tapar la etiqueta de una pieza que esté muy arriba.

Lo que trajo la versión anterior está en [MEJORAS-0.35.md](MEJORAS-0.35.md).
