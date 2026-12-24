# CircuitLab 0.17 — motor, análisis y editor

Revisión general comparada con LTspice, Multisim y Falstad. Las fuentes originales de la 0.16.0 quedaron en `backups/`.

## Medido antes y después

| Prueba | 0.16 | 0.17 |
| --- | --- | --- |
| RLC con Q ≈ 31 600: amplitud conservada tras 20 ciclos | 0,3 % | 96 % (Gear-2) |
| Carga RC, 200 pasos: error máximo | 4,6·10⁻³ | 4,1·10⁻⁴ |
| Diodo 1 kΩ / 5 V | caída fija por umbral | Shockley, ≈ 0,66 V |
| Nodo solo capacitivo en DC | error genérico | resuelto, con aviso que nombra los terminales |
| Dos fuentes en paralelo | error genérico | error que nombra las fuentes y las ubica |

Velocidad: similar a la 0.16. En circuitos lineales pequeños es hasta 2,4× más rápida, porque reutiliza la factorización LU; el ejemplo del 555 midió 1,3× más lento con el modelo ideal. No se midió la aplicación completa.

## Motor

- **Integración numérica** a elegir: Gear-2 (por defecto), trapezoidal o Euler implícito. Reinicia con Euler tras un flanco ideal.
- **Semiconductores físicos** a elegir frente a los ideales: Shockley con resistencia serie (forma cerrada con la función omega de Wright), Ebers-Moll con efecto Early y limitación de juntura, MOSFET nivel 1. Por defecto en la interfaz: físico. Los 123 ejemplos se comprobaron con este nivel.
- **Convergencia**: nodo capacitivo con conductancia mínima, *gmin stepping* y *source stepping*.
- **Condición inicial**: componentes descargados, o punto de operación DC. Capacitores e inductores aceptan valor inicial.
- **Solver** LU con reutilización de factores y resolución compleja para AC.

## Análisis nuevos

Respuesta en frecuencia (Bode, cortes, margen de fase, GBW del op-amp), barrido DC con familias de curvas, paramétrico, Monte Carlo con tolerancias, Thévenin/Norton con retiro de carga y punto de operación. Corren en un proceso aparte, se pueden cancelar y exportan CSV y SVG.

## Componentes y medición

- Generador de funciones (seno, cuadrada, triangular, sierra), fuentes controladas E, G, H, F y etiquetas de red.
- Osciloscopio: ciclo de trabajo, tiempos de subida y bajada y THD en las medidas automáticas.
- Netlist SPICE con diodos, BJT, MOSFET, op-amps y fuentes controladas, con sus `.model`.
- Verificación eléctrica: cortocircuitos, LED sin limitación, inductor sobre fuente, nodos sin camino de continua, etiquetas sueltas y polaridad de electrolíticos. Cada hallazgo tiene **Ubicar**.

## Editor

- Selección por área (hacia la izquierda: todo lo que toque), Shift+clic, Ctrl+A. Mover, rotar, copiar, cortar, pegar, duplicar y borrar en grupo.
- **Ctrl+K**: buscador de comandos, componentes y ejemplos. Menú contextual, arrastre desde la biblioteca, flechas para mover y lista de atajos con **?**.
- Lectura de V, I y P al pasar el puntero. Cables coloreados por tensión.
- Biblioteca compacta: entran unas 8 filas donde antes había 5 tarjetas. Pantalla inicial para circuitos vacíos.

## Límites conocidos

- Sin capacitancias de juntura: los transistores no pierden ganancia en alta frecuencia.
- El paso temporal sigue siendo fijo por muestra; no hay control adaptativo por error local.
- Motor, relé, transformador y cristal integran con Euler en el transitorio. En AC, motores y actuadores usan su modelo estático y lo avisan.
- El espejado de símbolos, el osciloscopio de más de dos canales y el analizador lógico no se incorporaron.

## Verificación

- 540 pruebas automáticas aprobadas: las 495 anteriores más 45 nuevas contra soluciones analíticas (RC, RLC, transformador, GBW, BJT, MOSFET, Thévenin) y de editor. Una prueba previa pasó a fijar el nivel ideal, porque su valor exacto proviene de ese modelo.
- `qa/visual-driver.cjs` conduce el renderer real de Electron con eventos de mouse y teclado. Capturas en `qa/visual/`.
- La prueba de humo de escritorio cubre también un análisis AC bajo la política de seguridad real.
