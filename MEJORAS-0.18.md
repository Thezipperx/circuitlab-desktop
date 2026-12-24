# CircuitLab Studio 0.18

Paso de herramienta didáctica a entorno de ingeniería: motor con control de error, partes reales, instrumentos acoplados y documentación del diseño. Las fuentes de la 0.17 quedaron en `backups/`.

## Interfaz

- **Panel inferior acoplado** con pestañas: Osciloscopio, Análisis, Mediciones, Problemas y Registro. Reemplaza a las ventanas flotantes, se pliega, va a pantalla completa y el osciloscopio todavía puede separarse.
- **Una sola fila de comandos**: 106 px menos de cabecera. Simular, Código y Exportar pasaron a la cabecera.
- Inspector abierto por defecto, biblioteca con categorías en un selector y densidad de herramienta de ingeniería.
- Sin lenguaje didáctico: se quitaron la insignia y los textos «educativo» de la interfaz, los modelos y los ejemplos.

## Osciloscopio

Cuatro canales, disparo por flanco con fuente y nivel, operación por expresión libre (`A*B`, `abs(A-B)`), y medidas de ciclo de trabajo, subida, bajada y THD.

## Motor

- **Paso adaptativo** por error local, con rechazo de pasos cuando el circuito lo permite, alineación a flancos y reintento con paso menor si Newton falla.
- **Capacitancias de juntura** en transitorio y AC, con carga de base τF·gm en AC.
- **Temperatura** global: Is(T) según la ley de SPICE y barrido de temperatura.
- **Op-amp con polo dominante y slew rate** también en el transitorio.
- Límite de 400 componentes (antes 150).

## Análisis nuevos

Ruido (térmico y de disparo, con contribuyentes), Fourier y THD, sensibilidad con peor caso, barrido de temperatura. Se suman a Bode, barrido DC, paramétrico, Monte Carlo, Thévenin y punto de operación, ahora elegidos desde un único selector.

## Componentes: 117 (antes 94)

- **Partes reales** en el selector Modelo: 45 modelos de diodos, LED, transistores, MOSFET, op-amps y reguladores.
- **Fuentes**: PWL, trifásica, batería con resistencia interna, panel solar; chirp, AM y ruido en el generador.
- **Potencia y protección**: IGBT, Darlington, varistor, TVS, DIAC, interruptor controlado por tensión.
- **Analógicos**: TL431, LM393, amplificador de instrumentación, fuente de comportamiento B con expresiones.
- **Sensores e instrumentos**: fotodiodo, fototransistor, vatímetro.
- **Digitales**: JK, latch SR, latch D, 74HC138, 74HC283.
- **Plano**: notas de texto.

Ejemplos nuevos: convertidores buck y boost, y uno por cada componente.

## Editor e intercambio

Espejado (X), alinear y distribuir, renumerar referencias, búsqueda de componentes del circuito en Ctrl+K. Plano en PDF con rótulo y lista de materiales. Importación de netlists SPICE, con ida y vuelta verificada. Exportación SPICE con los parámetros de cada parte.

## Corregido

- En la app instalada, **Ctrl+A y Ctrl+X no hacían nada sobre el esquema** en la 0.17: el puente de seguridad descartaba esos comandos. Una prueba nueva verifica que todo comando de menú esté permitido.
- La advertencia de corriente admisible usaba 1 A por defecto en todos los cables y marcaba falsas sobrecargas. Ahora solo aplica a cables con límite declarado.

## Límites conocidos

- Las capacitancias de juntura son constantes; no dependen de la polarización.
- Las partes comerciales aproximan valores típicos: no reemplazan los modelos SPICE completos del fabricante.
- La resistencia no tiene coeficiente de temperatura.
- Motor, relé, transformador y cristal integran con Euler en el transitorio, y los circuitos con esos modelos reducen el paso sin rechazarlo.
- La importación SPICE no lee subcircuitos (`.subckt`).
- No hay jerarquía de hojas ni analizador lógico dedicado.

## Verificación

- 575 pruebas automáticas: 80 nuevas desde la 0.16 en la 0.17 y 0.18, contra valores físicos (kT/C, 4kTR, armónicos de una cuadrada, 2 mV/K, GBW, convertidores). Tres pruebas anteriores cambiaron: una fija el modelo ideal, una usa el límite de 400 componentes y una incorpora la función de canales.
- Todos los ejemplos corren con paso adaptativo y modelos físicos.
- Escenarios en `qa/scenarios/` con eventos reales de mouse y teclado sobre el renderer de Electron.
