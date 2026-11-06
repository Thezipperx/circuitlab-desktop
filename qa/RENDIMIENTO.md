# Rendimiento de CircuitLab Desktop

Comparación local contra la copia original `circuitlab-remoto-015` (CircuitLab 0.15.5), sin modificarla. Windows x64, Node 24.19.0. Mediana de cinco ejecuciones después de una ejecución de calentamiento; recolección de memoria fuera del tiempo medido. Los tiempos dependen del equipo y de la carga de otros procesos.

| Trabajo | Original | Desktop | Aceleración |
| --- | ---: | ---: | ---: |
| Filtro RC, 6400 muestras | 120,62 ms | 65,70 ms | 1,84× |
| Rectificador, 3200 muestras | 84,33 ms | 44,98 ms | 1,87× |
| Cadena de 32 nodos, 2000 muestras | 193,75 ms | 110,31 ms | 1,76× |
| Motor, 2000 muestras | 47,16 ms | 40,22 ms | 1,17× |
| Historial de 96 000 filas, 100 anexados | 175,25 ms | 23,57 ms | 7,44× |

Estas cifras corresponden al cálculo y al manejo de historial medidos, no a una promesa sobre la velocidad total de la interfaz. Los resultados sin redondeo de presentación están en `PERFORMANCE-desktop.json`.

## Cambios

- Las matrices del sistema se reutilizan durante una simulación; se limpian completamente antes de cada iteración.
- Los dispositivos básicos evitan la construcción de contextos destinados a otros modelos.
- Sólo los dispositivos que pueden necesitar amortiguación de Newton pasan por ese cálculo.
- Los límites eléctricos y térmicos se calculan una vez por simulación y se actualizan al iniciar cada nuevo bloque, incluidas las ediciones durante una ejecución en vivo.
- El historial localiza por búsqueda binaria la ventana temporal y copia una sola vez las muestras retenidas. Conserva cada muestra consecutiva y los eventos con tiempos duplicados; no introduce submuestreo.
- La animación de corriente evita cálculos cuando está desactivada y evita reescribir atributos SVG que no cambiaron.

## Verificación

`compare-engine.mjs` realizó **327 comparaciones exactas** contra el motor original en los **109 ejemplos**: DC, transitorio y continuación de estado, incluyendo errores esperados. Compara muestras, corrientes, tensiones, estados de dispositivos, daños, advertencias y topologías; únicamente excluye la función no serializable del índice de topología.

Pasaron **46 pruebas dirigidas** de historial, corrientes, memoria térmica, eventos MCU y protocolo WS2812, incluidas las cinco regresiones agregadas en `desktop-performance.test.mjs`. La validación general de la entrega se registra por separado en `VALIDACION-desktop-final.txt`.

Para reproducir desde el proyecto:

```text
node qa/compare-engine.mjs ../circuitlab-remoto-015
node --expose-gc qa/benchmark-performance.mjs ../circuitlab-remoto-015
```
