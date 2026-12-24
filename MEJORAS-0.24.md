# CircuitLab Studio 0.24: lo que la 0.23 dejó en «Límites»

La biblioteca pasa de 256 a 319 componentes y de 287 a 350 ejemplos. Lo agregado en la versión anterior está en [MEJORAS-0.23.md](MEJORAS-0.23.md).

## Modelos nuevos

| Grupo | Modelos |
|---|---|
| Aislación | aislador digital de varios canales, optoacoplador lógico (6N137, H11L1, HCPL-3120), optoacoplador de entrada alterna (H11AA1) |
| Movimiento | motor paso a paso bipolar y unipolar (28BYJ-48), con pérdida de pasos |
| Disparo | transistor unijuntura (2N2646) y programable (2N6027) |
| Fuentes | UC3842 a UC3845 y UCC380x, TL494, SG3525, excitador de medio puente (IR2101, IR2104, IR2110), regulador de red con llave integrada (TinySwitch, LinkSwitch, TOPSwitch) |
| Osciladores | CD4046 (PLL) y CD4047 |
| Conversores | MCP3004/3008/3204/3208, ADS1115/1015, HX711, MCP4921/4922, MCP4725 |
| Memorias | serie 24xx por I2C, 25LC, 23LC y W25Q por SPI, y memoria paralela de 32K × 8 |
| Sensores | DS18B20, DHT11/22, LM75/TMP102, Si7021/HTU21D, MPU6050, HC-SR04 |
| Con I2C | DS3231/DS1307, PCF8574, MCP23017 |
| Lógica | 32 circuitos más, entre ellos 74LS181, 74HC590, 74HC670, 74HC169, 74LS121 y las compuertas configurables 74LVC1G57/58/97/98 |

Las memorias aceptan un contenido inicial en hexadecimal, en Propiedades.

## Sketches

- **Interrupciones:** `attachInterrupt` por cambio, flanco o nivel, y temporizadores con TimerOne, MsTimer2 y los del ESP32.
- **Bibliotecas incluidas:** `Wire`, `SPI`, `OneWire`, `DallasTemperature` y `DHT`. Cada bit es una tensión en los pines.
- **Lenguaje:** arrays como parámetros, variables `static` y `volatile`, `pulseIn`, `shiftOut`, `shiftIn`, `random`, `bitRead`.
- **Pulsos cortos:** dos cambios seguidos de un pin ya no se anulan. Entre ellos pasa 1 µs.

## Esquemas de KiCad

Unas 1.040 unidades de símbolos más reciben modelo. Se suman llaves analógicas inversoras, amplificadores de corriente con dos referencias, relés reed y de señal, filtros de modo común y protecciones ESD. En los monoestables como el 74HC123, el capacitor ya puede ir entre los dos terminales de tiempo.

## Precisión

- **74LS181:** coincide con su tabla en las 16 funciones lógicas, la suma y la resta, con todos los operandos.
- **UC3843 y TL494:** los ejemplos regulan 18 V y 5 V con menos de 0,2 V de error.
- **PLL:** el ejemplo engancha una señal de 3 kHz con menos de 2 % de diferencia.

## Límites

- **Buses:** el micro es siempre maestro. Cada bit agrega pasos de cálculo, con un máximo de 100.000 pasos por captura.
- **Interrupciones externas:** se detectan con la resolución del paso de simulación.
- **Controladores PWM:** RT y CT se leen al iniciar la simulación. El control es el de la hoja de datos, sin retardos internos.
- **Excitador de medio puente:** sin tiempo muerto propio.
- **Reguladores de red:** la familia TOPSwitch está simplificada: no usa los terminales de límite y frecuencia.
- **MCP23017, ADS1115 y LM75:** sin interrupciones ni comparador programable.
- **Sin modelo:** BME280 y otros sensores con calibración propia, MCP23008, potenciómetros digitales, conversores de otras familias, memorias dinámicas y NAND, controladores PFC y resonantes, comunicaciones (USB, CAN, Ethernet), radiofrecuencia, FPGA y procesadores.

## Correcciones posteriores a la 0.24.0

Los cinco circuitos grandes de `ejemplos/` reunieron piezas que hasta ahora se probaban por separado, y mostraron estos defectos:

- **TL494:** los amplificadores tienen un ancho de banda (800 kHz, editable) y sueltan COMP de a poco. Antes, dentro de un lazo integrador, el cálculo saltaba entre dos tramos y no convergía.
- **Regulador de red (TinySwitch):** el drenador tiene 50 pF, el límite de corriente ignora el flanco de encendido y la carga de BP no cambia de ley dentro de un paso.
- **Motor:** una parte del circuito que queda aislada detrás de diodos cortados recibe 1 pF por nudo, solo en los pasos que no convergen sin eso. También se acepta el error de redondeo propio de una tensión alta junto a una ganancia alta.
- **Ejemplo del TL494:** usa 120 kΩ y 1 nF en la realimentación.
- **Transistores bipolares:** al entrar en saturación, un paso podía aceptarse antes de tiempo e informar corrientes imposibles, que además marcaban el transistor como dañado.
- **555 con paso adaptativo:** el paso ahora termina justo en el cruce de los umbrales. Con muestras separadas, la frecuencia salía hasta un 20 % baja.
- **Circuitos con buses o memorias:** el paso también se adapta a los capacitores e inductores. Antes quedaba fijo, y un temporizador o un filtro al lado de una memoria se calculaba mal sin aviso.
- **Motor trifásico:** acepta la salida pulsada de un variador, no cambia de sentido por ruido al desconectarlo y puede seguir la frecuencia que le llega.
- **Polos y lados sin usar:** un contactor, relé o aislador con terminales libres ya no corta la simulación con «nodo sin referencia».
- **Arranque desde cero:** el consumo en reposo de reguladores y chips se apaga de forma continua cerca de 0 V. Antes podía trabar el arranque, y un chip sin masa no simulaba.
- **Conmutación de puentes:** cuando un paso no se asienta, el motor decide primero qué diodos conducen. En el variador bajó el cálculo de 7.736 a 1.674 iteraciones en el mismo tramo.
- **Velocidad:** la eliminación saltea los ceros de la matriz y los sketches dormidos no se copian en cada paso.
- **Mensaje de no convergencia:** ahora indica en qué instante ocurrió y cerca de qué piezas.
- **Ruido de redondeo:** se acepta un resultado que ya no mejora y varía menos de 20 µV.
