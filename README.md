# CircuitLab Studio 0.21.0

Aplicación de escritorio para Windows de 64 bits para diseñar, simular y llevar a placa circuitos analógicos, digitales y de potencia, con proyectos compatibles con KiCad: 117 componentes con partes comerciales, osciloscopio de cuatro canales, análisis AC, ruido, Fourier, barridos, Monte Carlo y peor caso, 148 ejemplos, programación de Arduino/ESP32, tiras WS2811/WS2812 y electromecánica. Novedades y límites: [MEJORAS-0.18.md](MEJORAS-0.18.md).

## Abrir la aplicación

- **Instalador:** `release/CircuitLab-0.21.0-Instalador-x64.exe`. Permite elegir carpeta y crea accesos directos.
- **Sin instalación:** `release/CircuitLab-0.21.0-Portable-x64.exe`. Abrir con doble clic; la primera apertura puede tardar mientras extrae el motor.

Ambas variantes incluyen todo lo necesario: no requieren Node.js, terminal, navegador ni un servidor en ejecución. Diseñar y simular funciona sin conexión. Consultar índices de placas o importar una biblioteca desde una URL sí requiere Internet. 

Los ejecutables son compilaciones locales sin certificado de firma digital. La variante portátil guarda las preferencias y copias locales en el perfil de Windows; no transporta esos datos dentro del EXE.

## Placas y KiCad

El selector **Esquema · PCB · 3D** de la cabecera (F6, F7, F8) cambia de vista. **Archivo → Abrir proyecto KiCad** abre `.kicad_pro`, `.kicad_pcb` y `.kicad_sch` de KiCad 6 a 10, y **Exportar proyecto KiCad** escribe una carpeta que KiCad abre con las mismas redes y reglas. La pestaña **Fabricación** genera Gerber, taladros, lista de materiales y posiciones en un ZIP. El detalle, las validaciones y los límites están en [MEJORAS-0.19.md](MEJORAS-0.19.md).

La vista **3D** muestra los modelos reales del proyecto y de la biblioteca de KiCad cuando KiCad está instalado, y modelos propios para el resto. Ver [MEJORAS-0.20.md](MEJORAS-0.20.md).

Las redes llevan los mismos nombres que les da KiCad, y el DRC compara conexiones, no nombres. Ver [MEJORAS-0.21.md](MEJORAS-0.21.md).

## Asistentes de IA y automatización

CircuitLab se puede manejar con comandos desde Claude u otro asistente (MCP), desde un guion o desde otro programa. Cada comando hace lo mismo que un control de la interfaz. **Ayuda → Conectar un asistente (MCP)…** da la configuración. La referencia completa está en [AUTOMATIZACION.md](AUTOMATIZACION.md).

## Archivos y proyectos anteriores

**Archivo → Abrir** (`Ctrl+O`) admite proyectos `.circuitlab` y los `.json` exportados por la versión web. **Guardar** (`Ctrl+S`) crea un archivo o actualiza el que abriste; **Guardar como** (`Ctrl+Shift+S`) crea otra copia. Las exportaciones conservan JSON, SVG, SPICE, CSV y sketches `.ino`.

Las copias automáticas y la colección **Proyectos** pertenecen a esta aplicación. Para trasladar un circuito del navegador, exportalo allí como JSON y abrilo en CircuitLab Desktop. No se importan automáticamente los datos privados del navegador.

El guardado escribe primero un archivo temporal y sustituye el destino al terminar. Cancelar o fallar al guardar no cierra el circuito. Al cambiar de circuito se conserva una copia en **Proyectos**. Al cerrar con cambios, la aplicación permite guardar, descartarlos o cancelar.

## Mejoras de esta edición

- Ventana y menús de Windows, diálogos de archivos y atajos nativos.
- Tipografía local, paneles y herramientas más compactos, mejor contraste y temas claro/oscuro.
- Cálculo separado de la interfaz, matrices reutilizadas y menos trabajo redundante por muestra.
- Historial del osciloscopio más eficiente, conservando muestras consecutivas y eventos.
- Menos trabajo para la animación de corriente y las etiquetas de los canales.
- Simulación en vivo pausada al minimizar; retoma el tiempo simulado al volver.
- Preferencias y tamaño de ventana persistentes; no abre ningún puerto de red local.

En las mediciones de esta PC, el motor fue **1,17–1,87× más rápido** y el anexado de historial de 96 000 muestras **7,44× más rápido**. Son mejoras de esas operaciones, no una medida de toda la aplicación. Detalles y metodología: [qa/RENDIMIENTO.md](qa/RENDIMIENTO.md).

## Validación

- Suite de regresión: [qa/VALIDACION-desktop-final.txt](qa/VALIDACION-desktop-final.txt).
- Comparación con 0.15.5: 327 comparaciones exactas en los 109 ejemplos, incluyendo DC, transitorio y continuación.
- Rendimiento: [qa/PERFORMANCE-desktop.json](qa/PERFORMANCE-desktop.json).
- Se prueban el motor, Arduino/ESP32, LEDs, electromecánica, historial, editor y archivos nativos.

## Desarrollo

Usar Node.js 22.12 o posterior en Windows. Desde esta carpeta:

```powershell
npm install
npm start
npm test
npm run build
```

`npm run start:web` mantiene disponible la variante de navegador para desarrollo. `npm run pack` genera la carpeta ejecutable. El proceso de compilación no publica archivos a Internet.

La aplicación usa un protocolo local para sus recursos, sin acceso de Node.js desde la interfaz, con aislamiento de contexto y sandbox. El puente sólo expone operaciones específicas y valida el origen y los datos. Referencias: [seguridad de Electron](https://www.electronjs.org/docs/latest/tutorial/security), [empaquetado NSIS](https://www.electron.build/docs/nsis/).
