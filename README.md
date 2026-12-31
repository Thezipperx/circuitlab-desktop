# CircuitLab Studio 0.38.0

Aplicación de escritorio para Windows y Linux de 64 bits para dibujar y simular circuitos analógicos, digitales y de potencia, que también abre esquemas de KiCad: 326 componentes con partes comerciales, recomendación de piezas reales según lo que mide cada circuito, con su velocidad y sus fallas, su curva y su temperatura, cuatro niveles de fidelidad, cables con largo y sección o como pistas de placa, ruido externo, osciloscopio de cuatro canales que lee UART, I²C y SPI, análisis AC, ruido, Fourier, eficiencia, barridos, Monte Carlo y peor caso, bloques propios y variables, 376 ejemplos, programación de Arduino, ESP32, ESP8266, Raspberry Pi Pico y STM32 con sketches, de los AVR y los ESP32 también en C, en ensamblador y con ESP-IDF, y de la Pico en C con su SDK, con PIO y DMA, con interrupciones, puerto serie, SPI, I2C y 1-Wire, pantallas LCD y OLED, tiras WS2811/WS2812 y electromecánica. Un asistente como Claude o Codex puede armar, simular y medir circuitos en su ventana. Novedades: [MEJORAS-0.38.md](MEJORAS-0.38.md); lo que trajo la 0.37: [MEJORAS-0.37.md](MEJORAS-0.37.md); la 0.36: [MEJORAS-0.36.md](MEJORAS-0.36.md); la 0.35 y sus límites: [MEJORAS-0.35.md](MEJORAS-0.35.md).

## Lo nuevo de la 0.38

- **Bloques propios:** una parte del circuito pasa a ser un componente con sus terminales, que se copia, se abre por dentro y se guarda para otros proyectos.
- **Variables del proyecto:** `{Rload}` en el campo de cada parte que lo use, y se barren por su nombre.
- **Protocolo:** los bytes de UART, I²C y SPI, sobre las ondas y en una lista.
- **Eficiencia y pérdidas:** cuánta potencia llega a la carga y en qué partes se va el resto.
- **Guías paso a paso:** la primera arma un circuito y prende un LED en tres minutos, sobre la ventana de verdad. Están en **Ayuda** (F1), junto con los temas y su buscador.
- **Inglés:** la interfaz, la ayuda y los ejemplos, en Ajustes. *The interface is also in English: choose it in Settings (Ver → Ajustes).*

El detalle y las correcciones están en [MEJORAS-0.38.md](MEJORAS-0.38.md).

## Circuitos grandes de ejemplo

En **Ejemplos → Circuitos grandes** hay dieciséis proyectos completos, con su [guía](ejemplos/LEEME.md), entre ellos una fuente conmutada de 240 W, un variador trifásico, una computadora de 8 bits, un sintetizador PLL, un cargador solar, una emisora de AM y un anillo de seis placas que se hablan por sus puertos serie.

## Abrir la aplicación

En Windows:

- **Instalador:** `release/CircuitLab-Studio-0.38.0-Instalador-x64.exe`. Permite elegir carpeta y crea accesos directos.
- **Sin instalación:** `release/CircuitLab-Studio-0.38.0-Portable-x64.exe`. Abrir con doble clic; la primera apertura puede tardar mientras extrae el motor.

En Linux:

- **Ubuntu, Debian y derivadas:** `sudo apt install ./CircuitLab-Studio-0.38.0-Linux-amd64.deb`. Queda en el menú de aplicaciones y abre los archivos `.circuitlab`. Con los paquetes recomendados desactivados, instalá también `xdg-desktop-portal-gtk` si tu escritorio no trae un portal de archivos: sin él, Enter y el doble clic no sirven en los diálogos de abrir y guardar.
- **Cualquier distribución:** `chmod +x CircuitLab-Studio-0.38.0-Linux-x86_64.AppImage` y abrirlo. No se instala.
- **Nix, con flakes:** `nix run github:Thezipperx/circuitlab-desktop` lo abre y `nix profile install github:Thezipperx/circuitlab-desktop` lo instala.

Todas las variantes incluyen todo lo necesario: no requieren Node.js, terminal, navegador ni un servidor en ejecución. Diseñar y simular funciona sin conexión. Consultar índices de placas o importar una biblioteca desde una URL sí requiere Internet. Una vez por día la aplicación instalada le pregunta a GitHub si hay una versión más nueva: no envía ningún dato, no descarga nada y se apaga en Ajustes. 

Los ejecutables son compilaciones locales sin certificado de firma digital. Las variantes sin instalación guardan las preferencias y copias locales en el perfil del usuario; no transportan esos datos dentro del archivo.

## Esquemas de KiCad

**Archivo → Abrir esquema de KiCad** abre un `.kicad_sch` de KiCad 6 a 10 con todas sus hojas, asigna un modelo de simulación a las partes que reconoce y avisa cuáles quedan abiertas. El archivo de KiCad no se modifica.

Si al lado está su `.kicad_pcb`, los cables del esquema toman la medida de sus pistas, y la pestaña **Placa** muestra la corriente de cada una, el campo magnético y la emisión radiada. El detalle está en [MEJORAS-0.35.md](MEJORAS-0.35.md).

Desde la versión 0.22 CircuitLab Studio ya no diseña placas. Un proyecto guardado con una versión anterior conserva su placa dentro del archivo, aunque no se muestre. El detalle y los límites están en [MEJORAS-0.22.md](MEJORAS-0.22.md).

## Asistentes de IA y automatización

Claude, Codex u otro asistente (MCP) puede armar un circuito a partir de sus partes y sus conexiones, cambiarlo, simularlo, medirlo, mirarlo, elegir piezas reales, programar las placas y guardar o exportar el resultado. Trabaja en la ventana que estás viendo: la barra de estado muestra qué hace, sus cambios se deshacen con Ctrl+Z y se le puede cortar el acceso. **Ayuda → Conectar un asistente (MCP)…** da la configuración para cada uno.

Los mismos comandos sirven desde un guion o desde otro programa. La referencia completa está en [AUTOMATIZACION.md](AUTOMATIZACION.md).

## Archivos y proyectos anteriores

**Archivo → Abrir** (`Ctrl+O`) admite proyectos `.circuitlab` y los `.json` exportados por la versión web. **Guardar** (`Ctrl+S`) crea un archivo o actualiza el que abriste; **Guardar como** (`Ctrl+Shift+S`) crea otra copia. Las exportaciones conservan JSON, SVG, SPICE, CSV y los programas de las placas: `.ino`, `.c`, `.asm` y `.hex`.

Las copias automáticas y la colección **Proyectos** pertenecen a esta aplicación. Para trasladar un circuito del navegador, exportalo allí como JSON y abrilo en CircuitLab Studio. No se importan automáticamente los datos privados del navegador.

El guardado escribe primero un archivo temporal y sustituye el destino al terminar. Cancelar o fallar al guardar no cierra el circuito. Al cambiar de circuito se conserva una copia en **Proyectos**. Al cerrar con cambios, la aplicación permite guardar, descartarlos o cancelar.

## Mejoras de esta edición

- Ventana y menús de Windows, diálogos de archivos y atajos nativos.
- Tipografía local, paneles y herramientas más compactos, mejor contraste y temas claro/oscuro.
- Cálculo separado de la interfaz, matrices reutilizadas y menos trabajo redundante por muestra.
- Historial del osciloscopio más eficiente, conservando muestras consecutivas y eventos.
- Menos trabajo para la animación de corriente y las etiquetas de los canales.
- Simulación de un tiempo elegido, sin correr en vivo, con acciones programadas: mover un potenciómetro o cerrar una llave en un momento exacto.
- Simulación en vivo pausada al minimizar; retoma el tiempo simulado al volver.
- Preferencias y tamaño de ventana persistentes; no abre ningún puerto de red local, salvo que conectes un asistente o enciendas la automatización.

En la 0.33 el motor calcula los circuitos grandes **4,7× más rápido** en promedio que en la 0.32, con resultados idénticos: [MEJORAS-0.33.md](MEJORAS-0.33.md).

En las mediciones de la primera edición de escritorio, el motor fue **1,17–1,87× más rápido** y el anexado de historial de 96 000 muestras **7,44× más rápido**. Son mejoras de esas operaciones, no una medida de toda la aplicación. Detalles y metodología: [qa/RENDIMIENTO.md](qa/RENDIMIENTO.md).

## Validación

Versión 0.38.0:

- **Pruebas:** 1685 en total. En Windows x64, con Node.js 24.19, ngspice 47 y KiCad 10, pasan 1682 y ninguna falla. En Linux x64, con Node.js 24.24 y ngspice 42, pasan 1664 y ninguna falla. Las demás se omiten: son de cosas que solo tiene el otro sistema, o necesitan KiCad. Resultado: [qa/VALIDACION-0.38.0.txt](qa/VALIDACION-0.38.0.txt).
- **Comparación del motor con la 0.37.2:** 1117 de 1128 comparaciones exactas en los 376 ejemplos, con DC, transitorio y continuación. Las otras once son las correcciones de esta versión. La copia en inglés da los mismos números en las 1128. Resultado: [qa/COMPARACION-0.38.0.txt](qa/COMPARACION-0.38.0.txt).
- **Al azar:** programas de C, sketches y bloques hechos al azar, contra gcc, avr-g++ y la simulación sin el bloque, y las pérdidas de tres fuentes contra ngspice. Se repiten con los guiones de `qa/azar/`.

Registros de la primera edición de escritorio (0.16), que no describen la versión actual: [495 pruebas](qa/VALIDACION-desktop-final.txt), [327 comparaciones exactas con la 0.15.5 en los 109 ejemplos de entonces](qa/RENDIMIENTO.md) y [rendimiento](qa/PERFORMANCE-desktop.json).

## Idiomas

El programa se escribe en castellano, y `desktop/languages/en.json` lo traduce al inglés cuando la ventana pide cada archivo. `node qa/idioma/textos.mjs en --todo` dice qué textos faltan, y una prueba exige que no falte ninguno.

## Desarrollo

Usar Node.js 22.12 o posterior. Desde esta carpeta:

```powershell
npm install
npm start
npm test
npm run build
```

`npm run start:web` mantiene disponible la variante de navegador para desarrollo. `npm run pack` genera la carpeta ejecutable y `npm run build:linux`, en Linux, los paquetes de Linux. El proceso de compilación no publica archivos a Internet.

Con Nix, `nix develop` abre un entorno con Node.js, ngspice y Electron: `npm start` y `npm test` andan sin instalar nada más. `nix flake check` corre las pruebas y abre el programa armado.

Los paquetes de Linux se arman y se prueban en máquinas de GitHub con `.github/workflows/linux.yml`: autodiagnóstico, archivos y diálogos, y una sesión completa como asistente, en X y en Wayland.

La aplicación usa un protocolo local para sus recursos, sin acceso de Node.js desde la interfaz, con aislamiento de contexto y sandbox. El puente sólo expone operaciones específicas y valida el origen y los datos. Referencias: [seguridad de Electron](https://www.electronjs.org/docs/latest/tutorial/security), [empaquetado NSIS](https://www.electron.build/docs/nsis/).
