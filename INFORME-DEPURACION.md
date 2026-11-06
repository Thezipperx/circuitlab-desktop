# CircuitLab 0.15.0 — depuración y ampliación

3 de octubre de 2026. Base: ZIP proporcionado por el usuario, extraído en una carpeta separada.

## Resultado del barrido

El patrón de barrido del transmisor original funciona: la prueba recibe tres tramas completas y enciende sucesivamente los píxeles 0, 1 y 2. Una corriente total constante durante un barrido de un solo píxel es esperable; la posición cambia, pero sigue encendido el mismo número de LEDs.

Sí había un problema de visualización al medir DATA/DIN: el ejemplo capturaba 103 ms con 400 intervalos, separados por 257,5 µs. Los bits duran 1,25 µs. El motor resolvía internamente los flancos, pero sólo entregaba las muestras ordinarias al gráfico: aparecían tres muestras HIGH de 1728 flancos eléctricos. Ahora se conservan muestras alrededor de los eventos y los presets comparan DATA/DIN. El gráfico reduce puntos por columnas conservando extremos, sin descartar pulsos estrechos.

Además, los cambios GPIO ejecutados entre muestras podían perderse antes de llegar al receptor. Se agregó una agenda de esperas del sketch, PWM y tonos, con una pasada de asentamiento para que la tira vea los nuevos niveles. Una trama WS2812 enviada por GPIO con sólo dos muestras ordinarias se recibe completa, incluso después de guardar/restaurar el estado JSON. Se estabilizaron los flancos PWM/tono ante redondeo numérico.

## Bugs corregidos

- La base de tiempo manual se rechazaba por la frecuencia máxima de todas las fuentes del circuito. Ahora se respeta la ventana solicitada y se adapta la cantidad de muestras, con aviso si se alcanza el presupuesto. La velocidad de trazado permanece independiente.
- La escala común de dos o tres curvas largas podía desbordar la pila al usar expansiones de argumentos. Ahora calcula los extremos por recorrido.
- El historial en vivo descartaba puntos con un salto fijo y podía convertir una señal de 1 kHz en una aparente señal de aproximadamente 81 Hz. Ahora conserva muestras consecutivas; cuando hace falta recorta la parte más vieja y señala historial parcial.
- La FFT de capturas largas analizaba sólo los últimos 4096 puntos y cambiaba silenciosamente la duración efectiva. Ahora usa el período temporal completo y señala remuestreo y Nyquist.
- El zoom manual quedaba limitado a 4000 unidades aunque Encuadrar pudiera mostrar esquemas mayores. El zoom nuevo también conserva la posición bajo el puntero.
- Un motor DC apagado con carga podía adquirir una velocidad inversa falsa. La carga ahora se opone al movimiento y no impulsa el motor; se verificaron reversa y bloqueo bajo carga.
- Cadenas largas de cables válidas podían desbordar la búsqueda recursiva de conectividad. Se reemplazó por búsqueda iterativa con compresión de caminos e índices de nodos en un mapa.
- Una lista de proyectos dañada en el almacenamiento del navegador podía bloquear Proyectos e Importar. Ahora se preserva una copia descargable y se permite abrir el gestor.
- Una URL mal formada podía producir una excepción en el servidor local. Devuelve 400; los intentos de salir de la carpeta servida devuelven 403.

## Componentes y ventana

Se agregaron 11 componentes: WS2811 y diez modelos de electromecánica/electrónica. Todos cuentan con parámetros, validación, símbolos, lecturas y ejemplos. El contactor tiene bobina DC aislada de tres polos de potencia y contactos auxiliares NO/NC; el ejemplo de automantenimiento permite soltar MARCHA y detener con PARADA.

La WS2811 representa 3–360 LEDs físicos agrupados de tres en tres, alimentados a 12 V. Los datos usan un perfil clásico Worldsemi de alta velocidad RGB y lógica de 5 V. El ejemplo tiene alimentación separada para tira y transmisor, y masa común. La ficha explica qué cuenta cada control. Véase [AUDITORIA-LED.md](AUDITORIA-LED.md) para protocolo y fuentes.

El osciloscopio mantiene su DOM, señales y ajustes al cerrar/minimizar. Puede moverse y redimensionarse con puntero o teclado, maximizar/restaurar y volver a acoplarse. Su posición se valida al cambiar de pantalla. En la prueba de navegador, usarlo flotante liberó 312 px verticales de lienzo frente a la disposición acoplada. Se verificó también a 390 px de ancho, sin desbordamiento horizontal y con los cuatro botones accesibles.

## Optimización y límites

- Capturas históricas compactas: mantienen valores, terminales y nodos; las lecturas finales y el estado eléctrico, mecánico y térmico permanecen completos.
- Reducción del SVG por columnas de pantalla, conservando primer/último punto y extremos.
- Sin redibujar el osciloscopio cuando está cerrado o minimizado.
- Búsqueda iterativa y mapa de nodos; mapa de fuentes y clasificación secuencial calculada una vez por simulación.
- Eliminación gaussiana omite filas cuyo factor de eliminación es cero.
- Presupuestos de muestras, eventos e historial ajustados al tamaño del circuito para limitar memoria. Las capturas que alcanzan el presupuesto muestran un aviso y permiten reducir s/div.

Referencia reproducible `node --expose-gc qa/benchmark.mjs full` y `compact`: circuito de 12 componentes, 16000 intervalos. Memoria retenida: 88,56 MB frente a 54,27 MB, aproximadamente 38,7% menos. Tiempos: 419 ms y 427 ms; esta medición verifica una mejora de memoria, sin afirmar una aceleración global. El estado final y las lecturas se comparan íntegramente en las pruebas.

Los modelos AC y de actuadores son equivalentes educativos, con limitaciones descritas en las fichas; no equivalen a motores comerciales ni a dimensionamiento industrial. El intérprete de sketches no simula ciclos de CPU. No hay resolución temporal ilimitada: las capturas extremas indican sus límites en lugar de presentar silenciosamente una frecuencia falsa.

## Verificación final

446 pruebas aprobadas y 0 fallidas, incluidas pruebas anteriores y regresiones de captura, zoom, memoria, GPIO, WS2811 y electromecánica. Todos los módulos pasan comprobación de sintaxis. Los 70 recursos del caché offline existen.

En la interfaz se comprobó: WS2811 ampliada a 60 LEDs/20 píxeles, tres tramas válidas sin advertencias; DATA y DIN; abrir/cerrar/minimizar/maximizar/acoplar; movimiento y tamaño por teclado; ancho móvil de 390 px; zoom manual hasta 18918 unidades; guardado; trazado en vivo a 0,1× con dos canales de datos, avance hasta aproximadamente 950 ms y pausa; consola sin errores ni advertencias. Evidencia: [qa/circuitlab-ws2811-osciloscopio.png](qa/circuitlab-ws2811-osciloscopio.png).

Resultado completo de pruebas: [qa/VALIDACION-final.txt](qa/VALIDACION-final.txt). Detalles de modelos: [MODELOS-ELECTROMECANICOS.md](MODELOS-ELECTROMECANICOS.md).
