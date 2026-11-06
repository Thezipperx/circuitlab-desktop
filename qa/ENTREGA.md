# Validación de entrega — CircuitLab Desktop 0.16.0

- Base: CircuitLab 0.15.5, conservada en su carpeta original.
- Suite completa: 495 pruebas, 495 aprobadas, 0 fallos. Resultado: VALIDACION-desktop-final.txt.
- Comparación del motor: 327 resultados exactos frente al original, en 109 ejemplos (DC, transitorio y continuación).
- Escritorio: aplicación compilada y archivo portátil ejecutados correctamente, con aislamiento de contexto y sandbox habilitados.
- Prueba del portátil final: portable-smoke.json; salida 0, cero errores de consola.
- La acción Simular alcanzó SIMULADO y dibujó 19 rutas del instrumento. También se probó una simulación de 65 muestras en un worker real.
- Escritura/lectura nativa y reemplazo de archivos, cancelación de guardado, errores de disco y cambios durante un guardado cubiertos por pruebas.
- Capturas revisadas en 1440 × 900 (claro y oscuro) y 1280 × 800 con ambos paneles visibles. Se completaron las animaciones antes de capturar la ventana de prueba oculta.
- Instalador NSIS y EXE portátil de Windows x64 generados. El instalador no se instaló en el perfil del usuario durante la revisión.
- Firma digital: no firmados. Hashes finales: ../release/SHA256SUMS.txt.

Los resultados de rendimiento y su metodología están en RENDIMIENTO.md y PERFORMANCE-desktop.json. Los tiempos no representan una aceleración uniforme de toda la interfaz.
