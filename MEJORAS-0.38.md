# CircuitLab Studio 0.38

## 0.38.0 · Bloques, variables, protocolos, eficiencia y la interfaz en inglés

**Lo nuevo**

- **Bloques propios.** Seleccioná varias partes y elegí **Convertir en bloque** (Ctrl+G): pasan a ser una caja con sus terminales, que se copia y se usa como cualquier componente. Un doble clic la abre por dentro y muestra lo que mide cada parte mientras anda todo el circuito. Lo que cambies ahí vale para todas sus copias. Un bloque puede llevar otros adentro, se guarda en **Mis bloques** para otros proyectos y se puede desarmar.
- **Variables del proyecto.** Con nada seleccionado, Propiedades tiene una lista de variables. Con `Rload` en 100, en el campo de una parte se escribe `{Rload}` o `{2*Rload}`, y al cambiarla cambian todas las que la usan. Se pueden barrer por su nombre en Análisis. Adentro de un bloque son sus valores, distintos en cada copia. Los `.param` de una netlist de SPICE llegan como variables.
- **Protocolo.** Esta pestaña lee UART, I²C y SPI de las ondas: cada byte con su instante, su dirección, si le contestaron y lo que salió mal. Encuentra sola los pines y la velocidad. Los bytes aparecen también debajo de las ondas del osciloscopio, y la lista se guarda en CSV. En un circuito grande, el resto de los flancos no le quita lugar a los del bus: se leen todos.
- **Eficiencia y pérdidas.** Un análisis nuevo dice cuánta potencia entra, cuánta llega a la carga y dónde se va el resto. De cada transistor y diodo separa lo que pierde conduciendo de lo que pierde al conmutar. Con **Comparar** dibuja la eficiencia mientras cambia un valor. Un circuito grande puede no llegar a estabilizarse en los 15 segundos de cálculo: el resultado lo avisa, y el tiempo se puede cambiar. No cuenta lo que se pierde en el núcleo de bobinas y transformadores.
- **Inglés.** En **Ajustes** se elige el idioma, y la ventana se abre de nuevo con el mismo circuito. Están traducidos la interfaz, la ayuda, los ejemplos y los mensajes de los compiladores. En inglés la coma separa miles. Quien ya usaba el programa lo sigue viendo en castellano; en una instalación nueva se usa el idioma del sistema. Lo que contesta la automatización a un asistente sigue en castellano.
- **Guías paso a paso.** Cinco recorridos sobre la ventana de verdad: tu primer circuito, recorrer los paneles y las herramientas, medir una señal, analizar un filtro y programar un Arduino. Cada paso señala dónde es, sabe cuándo se hizo y sigue solo; **Hacelo por mí** lo resuelve. En la primera, si el LED queda al revés, lo dice. La primera vez que se abre el programa hay una bienvenida, y una hoja vacía ofrece por dónde empezar.
- **Ayuda nueva.** Son 22 temas cortos con un índice, un buscador y lo que más suele fallar, en lugar de ocho páginas largas. El signo de pregunta del panel inferior abre la página de la pestaña que estés mirando, y Ctrl+K también encuentra los temas.
- **Aviso de versión nueva.** Una vez por día el programa le pregunta a GitHub cuál es la última versión, y si hay una más nueva lo dice abajo del esquema. No envía ningún dato y no descarga nada. Se apaga en Ajustes.
- **Copias con fecha en Proyectos.** De cada circuito quedan las últimas doce, con el motivo por el que se guardó cada una. Eliminar se puede deshacer.
- **Más formas de escribir un valor:** 4k7ohm, 3V3, R47, 220R, 12VDC y 50 %.

**Correcciones**

- **Los MOSFET tienen su diodo de cuerpo.** Sin él, el nodo de un medio puente con una bobina llegaba a miles de millones de voltios negativos en Ideal, y a −8,9 V en Estándar. En Avanzadas se puede sacar para comparar. Los modelos comerciales traen el suyo.
- **Si la ventana falla, el circuito vuelve.** Antes quedaba vacía y, al elegir Guardar, no se podía cerrar más. Ahora se avisa y se abre de nuevo con el circuito, su archivo y lo que faltaba guardar.
- **Una copia de Proyectos ya no pisa a otra.** Al abrir un archivo que ya estaba en Proyectos, la copia anterior se perdía.
- **Programas en C.** Un campo de bits opera con el tipo que le da el compilador: `(r.duty-15)/2` daba 2147483643 en lugar de −5. `a?b:c` toma el tipo de sus dos lados.
- **Sketches.** `char` no tiene signo en el ESP32, el ESP8266, la Pico y el STM32; `sizeof(tipo)` no tiene signo, y `bitRead` conserva el tipo de lo que lee.
- **SPICE.** Se corrigieron siete reportes (issues 315 a 321): `.if` y `.else`, la corriente inicial de dos bobinas acopladas, los comentarios con `$`, los parámetros llamados `v1` y `v2`, el orden de los coeficientes de temperatura, las fuentes `B` con `TC`, y el nodo `gnd!`.
- **La interfaz, pareja.** Los textos quedan centrados en sus botones, los controles de una misma barra miden lo mismo, los signos que eran letras ahora son dibujos, y las ventanas usan los mismos márgenes. Se midió cada panel y cada ventana, en los dos temas, los dos idiomas y cinco tamaños.
- **En una ventana angosta,** las pestañas del panel inferior que no entran se recorren con la rueda, y la que está abierta siempre queda a la vista.
- **Un cable suelto,** sin nada en ninguna punta, ya no impide simular.

**Puede dar distinto que en la 0.37.2:** los circuitos en los que un MOSFET recibe tensión al revés, como los puentes y los reductores sincrónicos, y los programas que usaban los tipos corregidos.

**Para quien trabaja con el código**

- El programa se sigue escribiendo en castellano. `desktop/languages/en.json` es el diccionario de inglés, y cada archivo se traduce cuando la ventana lo pide. `node qa/idioma/textos.mjs en --todo` dice qué falta, y una prueba lo exige. `qa/idioma/ventana.mjs` recorre la ventana en inglés.
- `qa/azar/` compara programas y circuitos hechos al azar con gcc, avr-g++ y ngspice. `eficiencia-ejemplos.mjs` mide todos los ejemplos y los circuitos grandes, con límite de tiempo y de memoria.
- Los asistentes tienen comandos nuevos: `blocks.*`, `project.variables`, `simulation.decode` y `simulation.analyze` con `efficiency`.
- Las medidas de todos los controles están en `dist/measures.css`, que se carga después de las demás hojas. Los signos se dibujan en `dist/icons.mjs`.
- Lo que dice la ayuda está en `dist/help-topics.mjs` y los pasos de las guías en `dist/guides.mjs`, los dos sin código de la ventana. `tests/help.test.mjs` comprueba que cada lugar al que llevan exista.
