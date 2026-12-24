# Circuitos de ejemplo grandes

Cinco proyectos para exigir el simulador. Se abren con Archivo → Abrir y se calculan con el botón Simular. Necesitan la versión 0.27.0 o una posterior: las anteriores acortan la captura, no llegan al final o miden mal la corriente del variador.

| Archivo | Qué exige | Componentes | Captura | Tiempo de cálculo |
|---|---|---|---|---|
| `fuente-conmutada-240w` | Conmutación rápida y lazos de control | 134 | 5 ms | 40 s |
| `variador-trifasico` | Potencia y electromecánica | 125 | 250 ms | 2 min |
| `computadora-8-bits` | Lógica digital y memorias | 62 | 50 ms | 40 s |
| `estacion-de-medicion` | Firmware, buses y sensores | 98 | 25 ms | 35 s |
| `amplificador-de-audio` | Analógica lineal y válvulas | 131 | 60 ms | 5 s |

Mientras calcula, una barra muestra el avance y permite cancelar. Usá la captura única que ya viene elegida: el modo en vivo no alcanza el tiempo real con estos circuitos. Los componentes son modelos genéricos, así que sirven para estudiar, no para construir.

---

# Fuente conmutada de 240 W

`fuente-conmutada-240w.circuitlab` se abre con Archivo → Abrir. Tiene 134 componentes en nueve hojas y necesita la versión 0.24.1 o una posterior.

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
3. El motor llega a 1460 rpm. El pico de corriente en el arranque es de 7,2 A.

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
