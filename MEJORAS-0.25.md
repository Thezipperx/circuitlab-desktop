# CircuitLab Studio 0.25.0

## Avance y cancelación

- **Barra de avance:** un cálculo de más de medio segundo muestra el porcentaje, el tiempo simulado y cuánto falta. La estimación usa los últimos diez segundos, porque el ritmo de un circuito cambia a lo largo de la captura.
- **Cancelar:** corta el cálculo en el momento y deja todo listo para simular otra vez. En vivo, además pausa.
- **Cambios durante un cálculo largo:** si modificás el circuito o las opciones, el cálculo que ya no sirve se corta y empieza el nuevo. Antes había que esperar a que terminara.

## Correcciones

- **Duración:** se respeta la que elegís aunque haya una fuente rápida. Antes el botón Simular la acortaba a cuatro ciclos de esa fuente: el variador de `ejemplos/` mostraba 2 ms en lugar de 250. La ventana automática queda solo para la duración inicial de 20 ms.
- **Circuitos con microcontroladores:** cuando un paso no se asienta, se reintenta con uno más corto, igual que en los demás circuitos. El variador se detenía a los 94 ms al simularlo con el botón.
- **Ventana tapada o minimizada:** los cálculos ya no se frenan cuando otra ventana cubre a CircuitLab. Windows los hacía casi tres veces más lentos. Al minimizar, el modo en vivo se sigue pausando.
- **Aviso de resolución:** aparece cuando quedan menos de 16 muestras por ciclo, y no antes.

## Comprobación

`node qa/circuitos-grandes.mjs` simula los cinco circuitos grandes con las mismas opciones que el botón Simular.

## Límites

- Cancelar descarta lo calculado hasta ese momento: no muestra un resultado parcial.
- Los análisis de Bode, barridos y Monte Carlo tienen su propio botón para cancelar, sin porcentaje.
