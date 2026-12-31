// What the help says, topic by topic. It is only text: help.mjs draws it, looks for words in it and says where each button goes.
// In a text, **this** goes in bold, `this` is code, {Ctrl K} is a key and [these words](topic) lead to another topic.
//   ['h',title]  ['p',text]  ['steps',[text]]  ['list',[[name,text]]]  ['tip',text]  ['warn',text]  ['faq',[[question,answer]]]
//   ['keys',[[key,text]]]  ['map',[[x,y,name,text]]]  ['img',file,alt]  ['do',[[label,kind,value]]]  ['models']
export const groups=[
 ['Primeros pasos',['start','window','trouble']],
 ['El circuito',['build','values','blocks','wires','files']],
 ['Simular y medir',['run','scope','timed','analysis','protocol','parts']],
 ['Modelos',['models','kicad','components']],
 ['Programación',['firmware','chip']],
 ['La aplicación',['assistants','settings','keys']],
];
export const topics={
 start:{title:'Empezar acá',lead:'Un circuito se hace en cuatro pasos. Las guías te acompañan sobre la ventana de verdad, señalando cada botón.',words:'inicio principiante tutorial guía bienvenida aprender',body:[['home']]},

 window:{title:'La ventana',lead:'Qué hay en cada lugar. La guía **Conocer la ventana** hace este mismo recorrido, en un minuto.',words:'interfaz pantalla paneles zonas barra',body:[
  ['map',[[1.8,36,'Herramientas','Seleccionar, conectar, medir y mover el lienzo; más abajo tierra, etiqueta de red, sonda y nota.'],[12,45,'Componentes','La biblioteca: buscá, arrastrá al esquema o hacé clic y después otro clic donde va.'],[52,36,'Esquema','Tu circuito. La rueda acerca y aleja; con el botón central apretado se mueve.'],[89.5,36,'Propiedades','Los valores de lo que esté seleccionado. Sin nada seleccionado, las variables del proyecto.'],[45.3,5,'Simular','Pone el circuito en marcha y lo pausa. A su lado, **Simulación** tiene los ajustes del cálculo.'],[38,82,'Panel inferior','Osciloscopio, análisis, mediciones, problemas y registro, cada uno en su pestaña.']]],
  ['do',[['Hacer el recorrido','guide','window']]],
  ['h','Acomodar el espacio'],
  ['p','Arrastrá el borde de Componentes, el de Propiedades o el de arriba del panel inferior. Los botones de los extremos de la barra muestran y ocultan los paneles de los costados. Los tamaños se recuerdan.'],
  ['p','A la derecha del panel inferior hay tres botones: lo separan como ventana, lo pliegan y lo llevan a pantalla completa.'],
  ['do',[['Restablecer tamaños','action','layout-reset']]],
  ['h','Encontrar cualquier cosa'],
  ['p','{Ctrl K} busca comandos, componentes, ejemplos y partes del circuito abierto. Es el camino más corto cuando no sabés dónde está algo.'],
  ['h','En una pantalla chica o en el teléfono'],
  ['p','Los paneles se superponen al esquema, y el menú **Más** reúne lo que no entra en la barra. Con un dedo sobre el fondo se mueve el lienzo; con dos se acerca y se aleja. Sobre una pieza, un dedo la arrastra.'],
 ]},

 trouble:{title:'Si algo no anda',lead:'Lo que más suele pasar y cómo se arregla. La pestaña **Problemas** del panel inferior revisa el esquema mientras editás, y un clic en cada renglón muestra dónde está.',words:'error falla no funciona ayuda problema arreglar solución',body:[
  ['faq',[
   ['No pasa corriente, o todo da cero','Mirá que el circuito cierre: la corriente tiene que poder volver a la fuente. Dos cables que se cruzan **sin un punto** no están unidos, y un cable tiene que terminar justo sobre el terminal. **Verificar** marca los terminales sueltos.'],
   ['El LED no prende','Un LED deja pasar la corriente en un solo sentido, el de la flecha: del más al menos. Si está al revés, borrá sus dos cables y unilo por la otra punta: al girarlo, los cables lo siguen. También necesita una resistencia en serie: con 5 V, entre 220 Ω y 1 kΩ.'],
   ['Una pieza se quemó','Pasó más corriente, tensión o potencia de la que aguanta. El aviso de arriba del esquema dice cuál y por qué, y **Reparar y repetir** empieza de nuevo. Los límites de cada pieza están en Propiedades → Avanzadas. Para que nada se queme, apagá **Daños por sobrecarga** en Simulación.'],
   ['«Circuito singular» o «no converge»','El cálculo no encuentra una solución. Lo más común son dos fuentes de tensión unidas entre sí, una parte del circuito que no está unida al resto o un lazo hecho solo de cables y fuentes. Si el circuito está bien, probá con la precisión **Fina** en Simulación → Qué incluye.'],
   ['La onda se ve aplastada o es una mancha','Tocá **Autoset** en el osciloscopio: elige las escalas solo. A mano, la rueda sobre la pantalla cambia el tiempo por división, y con {Shift} los volts.'],
   ['Va muy rápido o muy lento','En Simulación, **Velocidad del trazado** elige cuánto tiempo del circuito pasa por segundo. **Automática** frena lo que sería demasiado rápido para verlo.'],
   ['Tarda mucho en calcular','Bajá la duración o la cantidad de muestras, elegí una fidelidad menor, o usá [Por tiempo](timed), que calcula todo de una vez. Un circuito grande avanza a la velocidad que da la computadora, y la barra de estado la dice.'],
   ['Un campo no acepta lo que escribo','Queda marcado en rojo y dice qué espera. El circuito no cambia hasta que el valor es válido, y {Esc} devuelve el anterior. Los valores se pueden escribir como `4k7`, `100n`, `3V3` o `4,7 kΩ`.'],
   ['Perdí un circuito','Está en **Proyectos**: de cada uno quedan las últimas doce copias, con su fecha.'],
   ['La ventana parpadea o queda en negro','Suele ser la placa de video. En Ajustes, desactivá **Aceleración por hardware**. Si la ventana no llega a verse, abrí CircuitLab Studio una vez con `--disable-gpu`.'],
  ]],
  ['do',[['Verificar el esquema','action','check'],['Abrir Ajustes','action','settings']]],
 ]},

 build:{title:'Armar un circuito',lead:'Poner piezas, unirlas y acomodarlas.',words:'colocar conectar cable alambre rotar etiqueta tierra gnd nodo seleccionar mover borrar',body:[
  ['h','Poner una pieza'],
  ['steps',['Buscala en **Componentes** por su nombre, por lo que hace o por su número, como `74HC161` o `LM386`.','Arrastrala al esquema, o hacé clic en ella y otro clic donde va. Antes de soltarla, {R} la gira.','Un doble clic sobre la pieza abre sus Propiedades.']],
  ['tip','La estrella de cada pieza la guarda en **Favoritos**, y **Recientes** reúne las últimas que usaste. El botón de información muestra su ficha y su ejemplo.'],
  ['h','Unir terminales'],
  ['steps',['Hacé clic en un terminal: el cable empieza ahí.','Cada clic en el fondo agrega una esquina; {Backspace} saca la última.','Terminá con un clic en otro terminal o sobre un cable.']],
  ['p','Donde hay un punto, los cables están unidos. **Un cruce sin punto no conecta.** Al arrastrar una pieza, sus cables la siguen.'],
  ['h','La tierra y las etiquetas'],
  ['list',[['Tierra','Es el 0 V desde el que se miden las tensiones. Si no la ponés, se elige un punto de referencia solo.'],['Etiqueta de red','Dos etiquetas con el mismo nombre quedan unidas sin dibujar el cable. Sirven para la alimentación y para esquemas grandes.']]],
  ['h','Acomodar y corregir'],
  ['list',[['Seleccionar varias','Arrastrá en el fondo. Hacia la izquierda toma todo lo que toque, y {Shift} + clic suma o quita.'],['Rotar y espejar','{R} y {X}.'],['Borrar','{Supr}. Al borrar una pieza, sus cables quedan.'],['Mover los nombres','El botón **Aa** deja arrastrar las etiquetas de las piezas; con doble clic vuelven a su lugar.'],['Deshacer','{Ctrl Z}, todo lo que haga falta.']]],
  ['p','Con clic derecho sobre una pieza o un cable aparece todo lo que se le puede hacer.'],
  ['do',[['Hacer la guía «Tu primer circuito»','guide','first']]],
 ]},

 values:{title:'Valores y variables',lead:'Cómo se escribe un valor, y cómo hacer que varias piezas compartan el mismo.',words:'unidades kilo mili micro nano parámetro fórmula expresión variable rload propiedad',body:[
  ['h','Escribir un valor'],
  ['p','Valen `4,7 kΩ`, `4k7`, `4k7ohm`, `3V3`, `0R22`, `R47`, `10u` y `100n`. {Enter} o salir del campo confirma; {Esc} devuelve el valor anterior.'],
  ['tip','Debajo del valor hay un control para moverlo mientras el circuito anda. Las perillas de potenciómetros, NTC y LDR también se giran en el esquema: arrastrando, con la rueda o con las flechas. Con {Shift} el ajuste es más fino.'],
  ['h','Variables del proyecto'],
  ['steps',['Hacé clic en el fondo, para que no quede nada seleccionado. Propiedades muestra **Variables del proyecto**.','Agregá una, por ejemplo `Rload` con el valor `100`.','En el campo de cada pieza que la use escribí `{Rload}`, o una cuenta como `{2*Rload}`.']],
  ['p','Al cambiar la variable cambian todas a la vez, y en [Análisis](analysis) se puede barrer por su nombre. Una variable puede salir de otras. Si le cambiás a mano el valor a una pieza, esa deja de seguirla.'],
  ['h','Partes reales'],
  ['p','Diodos, transistores, MOSFET, amplificadores y reguladores tienen un selector **Modelo** con partes que se compran, como 1N4148, 2N3904, IRF540N o TL072. Cada una trae sus parámetros y sus límites. Sin elegir ninguna se usa una genérica.'],
 ]},

 blocks:{title:'Bloques propios',lead:'Varias piezas que pasan a ser un componente tuyo, con sus terminales, para copiarlo y usarlo en otros proyectos.',words:'subcircuito agrupar reutilizar jerarquía componente',body:[
  ['steps',['Seleccioná las piezas arrastrando en el fondo.','Elegí **Convertir en bloque** en Propiedades, o {Ctrl G}.','Ponele nombre y decí de qué lado va cada terminal.']],
  ['p','Un doble clic lo abre por dentro. **Lo que cambies ahí vale para todas sus copias**, y mientras el circuito anda se ve lo que mide cada pieza de adentro.'],
  ['list',[['Valores propios de cada copia','Las variables que tenga adentro aparecen en sus Propiedades, y cada copia puede darles otro valor.'],['Terminales','Adentro, una etiqueta de red es un terminal del bloque si lo dice en Propiedades.'],['Usarlo en otro proyecto','Guardalo en **Mis bloques**, en la lista de la biblioteca.'],['Volver atrás','**Desarmar** devuelve las piezas al esquema.']]],
 ]},

 wires:{title:'Cables reales y ruido',lead:'Un cable del dibujo es perfecto. Uno de cobre tiene resistencia, se calienta y toma ruido de afuera.',words:'resistencia caída calor sección largo pista cobre inductancia blindado trenzado interferencia emi zumbido',body:[
  ['h','Darle medidas a un cable'],
  ['steps',['Seleccioná el cable.','En Propiedades → **Tipo**, elegí cable suelto o pista de placa.','Escribí su largo y su sección, o el ancho en mils o milímetros si es una pista.']],
  ['p','De ahí salen su resistencia, la tensión que cae, lo que se pierde en calor y si la corriente es demasiada. **Igual en todos los cables** copia los datos al resto.'],
  ['p','Con **inductancia y capacidad** aparecen también los rebotes de los flancos rápidos y los picos de una fuente conmutada. La construcción (suelto, trenzado o blindado) decide cuánto ruido toma.'],
  ['h','Ruido que llega de afuera'],
  ['p','El componente **Ruido electromagnético externo**, en Fuentes, imita el zumbido de la red, las chispas de un motor, una fuente conmutada cercana, una radio o un ruido de banda ancha.'],
  ['list',[['Suelto en el plano','Alcanza a todo el circuito, más cuanto más cerca lo dibujes. Se nota en los nodos de alta impedancia y en los cables reales largos.'],['Unido a un nodo','Solo perturba ese.']]],
  ['tip','Probá qué lo reduce: bajar la impedancia, un capacitor a masa, un cable trenzado o uno blindado.'],
 ]},

 files:{title:'Proyectos, archivos y ejemplos',lead:'Dónde queda cada circuito y cómo sacarlo de acá.',words:'guardar abrir exportar imagen pdf png svg spice copia respaldo recuperar json importar',body:[
  ['list',[['Guardar','{Ctrl S} escribe el circuito en un archivo `.circuitlab`. Con {Ctrl Shift S} se guarda otra copia.'],['Abrir','{Ctrl O} abre un `.circuitlab` o el JSON de la versión web.'],['Proyectos','Guarda sola una copia con su fecha cada vez que guardás un archivo, abrís otro circuito o el programa se recupera de una falla. De cada circuito quedan las últimas doce, y eliminar una se puede deshacer.'],['Ejemplos','Todos los circuitos con su dibujo y un buscador. Los de **Circuitos grandes** dicen cuánto tardan en calcularse.'],['Exportar','El esquema como PNG, SVG o PDF, o copiado para pegarlo en otro programa; el circuito como netlist SPICE; y la lista de materiales.']]],
  ['tip','Proyectos vive en esta computadora. Para respaldar un circuito o llevarlo a otra, guardá el archivo.'],
  ['do',[['Ver ejemplos','action','examples'],['Abrir Proyectos','action','projects']]],
 ]},

 run:{title:'Simular',lead:'**Simular** pone el circuito en marcha; el mismo botón lo pausa y lo sigue. También con {Espacio} o {F5}.',words:'vivo pausar correr velocidad corriente partículas electrones reiniciar duración muestras',body:[
  ['img','./help/editor.png','Un rectificador en marcha: la corriente por los cables y las ondas en el osciloscopio'],
  ['h','Qué se ve'],
  ['list',[['Los puntos sobre los cables','La corriente: hacia dónde va y cuánta hay en cada tramo. Es una ilustración, no la velocidad real de las cargas. Sin corriente no hay puntos.'],['Los números azules','Lo que mide cada pieza en ese momento.'],['Pasar el puntero','Por una pieza o un cable: tensión, corriente y potencia.']]],
  ['p','En Simulación se eligen el sentido de los puntos (del más al menos, o el de los electrones), y si los cables se colorean según su tensión.'],
  ['h','En vivo o Por tiempo'],
  ['list',[['En vivo','El circuito corre hasta que lo pausás. Podés cambiar valores en el momento, y los capacitores y las bobinas siguen con lo que tenían.'],['Por tiempo','Calcula entera la duración que pidas y la muestra. Ver [Simular un tiempo elegido](timed).']]],
  ['p','A 1× pasa un segundo del circuito por segundo real, si la computadora alcanza. **Reiniciar y reparar** vuelve al instante cero y arregla lo que se haya quemado.'],
  ['h','Punto de operación'],
  ['p','En **Tipo de análisis** se puede pedir el punto de operación DC: dónde queda el circuito cuando todo se estabiliza, sin mirar el tiempo.'],
  ['do',[['Probar una carga RC de 1 segundo','example','charge-real'],['Hacer la guía «Tu primer circuito»','guide','first']]],
 ]},

 scope:{title:'Osciloscopio',lead:'Dibuja cómo cambian las señales en el tiempo. Hasta cuatro a la vez.',words:'canal onda señal cursor disparo trigger medidas rms frecuencia fft xy escala volts división perilla autoset captura única referencia expresión',body:[
  ['img','./help/scope.png','El osciloscopio con dos señales, sus perillas y la tabla de medidas'],
  ['h','Elegir qué mirar'],
  ['p','Arriba hay un botón por señal. Un clic en él la cambia: buscala en la lista, o tocá directamente un cable, un terminal o una pieza del esquema, y elegí tensión o corriente. **Señal** suma otra y **Quitar** la saca.'],
  ['h','Acercarse'],
  ['list',[['Rueda sobre las ondas','Cambia el tiempo por división. Con {Shift}, los volts de la señal elegida. El botón **Rueda** invierte las dos.'],['Rueda sobre los números','A la izquierda, siempre los volts; abajo, siempre el tiempo.'],['Arrastrar una onda','La sube o la baja.'],['Arrastrar la pantalla, en pausa','Recorre lo que ya pasó. La tira de arriba muestra toda la captura y qué parte estás viendo.'],['Autoset','Elige todas las escalas.']]],
  ['p','En pausa, si te acercás a un tramo con pocas muestras, se vuelve a calcular solo con más detalle.'],
  ['h','Medir'],
  ['list',[['Medidas','Una tabla con RMS, pico a pico, media, frecuencia, ciclo útil, tiempos de subida y bajada y THD de cada señal.'],['Cursores','Dos de tiempo (T1 y T2) y dos de nivel (Y1 e Y2), con sus diferencias. Se arrastran o se mueven con las flechas.'],['Acople CA','Saca el nivel continuo: así se ve de cerca el rizado de una fuente de 5 V.'],['Referencia','**Ref** deja la onda punteada en el fondo, para comparar con lo que pase después de cambiar algo.']]],
  ['h','Disparo: que la onda se quede quieta'],
  ['p','Con **Flanco ↑** o **Flanco ↓**, cada pantalla empieza en el mismo punto de la señal. Aparecen el canal y el nivel, que también se arrastra desde la marca T de la derecha. La marca T de arriba dice en qué lugar de la pantalla cae el flanco.'],
  ['list',[['Auto','La señal se ve aunque no haya disparo.'],['Normal','Queda la última pantalla que disparó, hasta la siguiente.'],['Única','Espera un solo disparo, lo captura y se detiene. Sirve para un arranque o un pulso que no se repite.']]],
  ['h','XY, espectro y cuentas'],
  ['p','La lista **Ondas** cambia a XY o a espectro FFT. En **Ajustes** están las operaciones entre señales, incluida una expresión libre con A, B, C, D y t: `A*B` da la potencia si una es tensión y la otra corriente. Ahí también se guardan las señales en CSV.'],
  ['do',[['Hacer la guía «Medir una señal»','guide','scope'],['Abrir el osciloscopio','pane','scope']]],
 ]},

 timed:{title:'Simular un tiempo elegido',lead:'La pestaña **Por tiempo** calcula entera la duración que pidas, hasta una hora, sin correr en vivo.',words:'duración programar acción cambio momento registro evento',body:[
  ['steps',['Abrí la pestaña **Por tiempo** y escribí cuánto dura.','Con **Agregar acción**, algo cambia en un momento exacto: a los 500 ms, RV1 de 100 % a 25 %. En **Tarda** va cuánto demora en llegar; vacío, es de golpe.','Tocá **Calcular**. El resultado queda en el osciloscopio.']],
  ['p','**Detener y ver** muestra lo calculado hasta ahí. Si después volvés a En vivo, el circuito sigue desde ese punto.'],
  ['tip','Clic derecho sobre una pieza → **Programar un cambio…** agrega la acción con esa pieza ya elegida.'],
  ['do',[['Abrir Por tiempo','pane','timed']]],
 ]},

 analysis:{title:'Análisis',lead:'Las cuentas que no se ven en un osciloscopio: respuesta en frecuencia, pérdidas, tolerancias, ruido. Cada una corre aparte y se puede cancelar.',words:'bode ac filtro ganancia fase margen barrido monte carlo ruido fourier thd sensibilidad peor caso thévenin norton eficiencia rendimiento paramétrico',body:[
  ['p','Elegí el análisis en la lista, completá los campos y tocá **Calcular**. Con clic derecho sobre una pieza → **Barrer este valor** se entra directo con ella.'],
  ['h','¿Cuál necesito?'],
  ['list',[
   ['Respuesta en frecuencia','Cómo responde un filtro o un amplificador a cada frecuencia. Dice la ganancia, los cortes de −3 dB y el margen de fase.'],
   ['Eficiencia y pérdidas','Cuánta potencia entra, cuánta llega a la carga y en qué piezas se pierde el resto. De cada transistor separa lo que pierde conduciendo de lo que pierde al conmutar.'],
   ['Barrido DC','La salida mientras cambia una fuente o un valor. Con un segundo barrido dibuja una familia de curvas.'],
   ['Paramétrico','La misma simulación con varios valores de una pieza, una curva encima de otra.'],
   ['Monte Carlo','Qué pasa con las tolerancias: repite el cálculo con valores al azar y resume cuánto se dispersa.'],
   ['Sensibilidad y peor caso','Qué pieza pesa más en el resultado, y hasta dónde puede irse si todas se desvían para el mismo lado.'],
   ['Ruido','Cuánto ruido propio tiene el circuito, y quién lo aporta.'],
   ['Fourier y THD','Los armónicos de una señal y su distorsión.'],
   ['Thévenin','El equivalente entre dos nodos: VTH, RTH, Norton y la potencia máxima que puede entregar.'],
   ['Punto de operación','Todas las tensiones y corrientes con el circuito estabilizado.'],
  ]],
  ['h','En el gráfico'],
  ['p','El puntero lee los valores. La rueda o un arrastre acercan, y un doble clic vuelve a mostrar todo. Un clic en la leyenda oculta una curva. **CSV** y **SVG** guardan el resultado.'],
  ['h','Para tener en cuenta'],
  ['list',[['Frecuencia','El circuito se linealiza alrededor de su punto de operación, con una fuente de 1 V. El ancho de banda de un operacional sale de su GBW, en Propiedades → Avanzadas.'],['Eficiencia','Sigue el circuito hasta que cada ciclo es igual al anterior y mide ciclos enteros. La carga se elige sola, y un clic en **Carga** o **Pérdida** la cambia. Un circuito grande puede no estabilizarse a tiempo: el resultado lo avisa, y con más segundos se lo sigue más. No cuenta lo que se pierde en el núcleo de bobinas y transformadores.'],['Thévenin','Con semiconductores, RTH es el valor de pequeña señal. Se puede sacar la carga antes de calcular.']]],
  ['do',[['Hacer la guía «Analizar un filtro»','guide','filter'],['Abrir Análisis','pane','analysis']]],
 ]},

 protocol:{title:'Leer un protocolo',lead:'Si el circuito tiene un puerto serie, I²C o SPI, la pestaña **Protocolo** dice qué se mandaron las partes.',words:'uart serie i2c spi bus byte decodificar analizador lógico dirección ack',body:[
  ['p','Cada byte aparece con su instante, sus direcciones y sus confirmaciones, y con lo que haya salido mal. Encuentra sola los pines y la velocidad, y también se eligen a mano.'],
  ['p','Los bytes se ven además debajo de las ondas del osciloscopio. Un clic en uno acerca la vista a ese momento. La lista se busca y se guarda en CSV.'],
  ['tip','La pestaña aparece sola cuando hay algo que leer. También está en {Ctrl K}: «Leer un protocolo».'],
 ]},

 parts:{title:'Componentes reales',lead:'Con qué piezas que se compran se arma tu circuito, y si aguantan.',words:'comprar bom materiales recomendar margen hoja de datos transistor diodo sustituto equivalente',body:[
  ['steps',['Abrí la pestaña **Componentes reales**: dice qué reconoce en las conexiones, como un rectificador, un filtro o un convertidor.','Tocá **Analizar el circuito**: simula y mide cuánta tensión, corriente y potencia soporta cada pieza.','De las partes que propone, un clic en una la pone en el esquema con su modelo y sus límites.','Volvé a simular para comprobar que resiste.']],
  ['p','Si ninguna de las comunes alcanza, quedan escritas las características que hay que buscar, como la tensión inversa o la Rds(on). La pieza trae también su velocidad: un diodo de red tarda en cortar, y el osciloscopio lo muestra.'],
  ['warn','Los valores salen de esa captura. Simulá también el arranque y la peor carga, y confirmá con la hoja de datos antes de comprar.'],
  ['do',[['Abrir Componentes reales','pane','advice']]],
 ]},

 models:{title:'Fidelidad y modelos',lead:'Qué tan cerca de la realidad se calcula, y qué hay detrás de cada pieza.',words:'ideal físico shockley ebers moll precisión paso gear trapezoidal euler calentamiento temperatura curva daño tolerancia spice',body:[
  ['h','Niveles de fidelidad'],
  ['p','Se eligen en Simulación → **Fidelidad**, y el nivel se guarda con el circuito.'],
  ['list',[['Ideal','Para entender una idea: umbrales fijos, cables perfectos y nada se quema.'],['Estándar','El de siempre.'],['Detallada','Las piezas genéricas tienen los defectos comunes de su tipo, y los semiconductores cambian al calentarse.'],['Máxima','Además cuenta los cables sin medidas y acorta mucho los pasos.']]],
  ['p','**Qué incluye** muestra cada cosa por separado. Si cambiás una, el nivel pasa a **Personalizada**. Con el calentamiento activo, cada semiconductor dice a qué temperatura está, a cuál llegaría y si se embala.'],
  ['h','La curva de una pieza'],
  ['p','Un diodo, un transistor, un sensor, un capacitor, una bobina o un operacional tienen la pestaña **Curva** en Propiedades: la característica que usa el cálculo, con el punto donde trabajó. En **Ajustar a una hoja de datos** pegás puntos y busca los valores que pasan por ellos.'],
  ['h','Qué ecuaciones se usan'],
  ['list',[['Diodos','Shockley con resistencia serie. El valor es la tensión directa a 10 mA.'],['Transistores','Ebers-Moll con efecto Early.'],['MOSFET','Nivel 1 (Shichman-Hodges), con el diodo entre surtidor y drenador. Ese diodo conduce cuando la tensión se invierte, y en Avanzadas se puede sacar para comparar.'],['Reguladores conmutados','Simulan cada ciclo de conmutación: conviene capturar pocos milisegundos.'],['Motores, relés, transformadores, 555 y displays','Un modelo propio que se comporta como la pieza. Su ficha dice qué incluye y qué no.']]],
  ['h','Cómo avanza el cálculo'],
  ['list',[['Paso adaptativo','Controla el error entre muestras y cae justo en los flancos de las fuentes. **Fijo** hace una integración por muestra.'],['Gear-2','La integración de siempre: precisa y sin oscilaciones inventadas.'],['Trapezoidal','Conserva mejor la energía de un LC, pero puede oscilar con pasos grandes.'],['Euler implícito','Amortigua de más. Queda para comparar.']]],
  ['warn','Los tiempos en que algo se quema son aproximados. Comprobá los diseños importantes con hojas de datos y mediciones reales.'],
 ]},

 kicad:{title:'KiCad y la placa',lead:'Abrí un esquema de KiCad y simulalo. Tu archivo no se modifica.',words:'kicad_sch kicad_pcb importar placa pcb pista campo magnético emisión radiada fcc cispr',body:[
  ['steps',['Archivo → **Abrir esquema de KiCad…** y elegí el `.kicad_sch`. Vienen todas sus hojas.','Mirá la pestaña **Registro**: dice qué partes quedaron sin modelo, cuáles usan valores genéricos y qué alimentaciones necesitan una fuente.','Poné lo que falte y simulá. Las partes sin modelo quedan abiertas; el resto anda igual.']],
  ['h','La placa del proyecto'],
  ['p','Si al lado del esquema está su `.kicad_pcb`, también se lee: los cables toman el largo, el ancho y el cobre de sus pistas. Después de simular en el tiempo, la pestaña **Placa** muestra:'],
  ['list',[['Corriente en las pistas','Cuánto lleva cada una de lo que admite su ancho.'],['Campo magnético','A la altura que elijas. Un clic en un punto dice qué piezas lo producen.'],['Ondas alrededor','Cómo se aleja de la placa lo que irradia.'],['Emisión radiada','Junto al límite de FCC o de CISPR 32. No cuenta los cables que se le conecten, que en un ensayo suelen ser los que más irradian.']]],
  ['p','Si cambiaste la placa en KiCad, **Actualizar…** la lee de nuevo. Las medidas que escribiste vos se conservan.'],
 ]},

 components:{title:'Lista de componentes',lead:'Todo lo que hay en la biblioteca y con qué modelo se calcula.',words:'biblioteca catálogo modelo disponible',body:[['models']]},

 firmware:{title:'Arduino y otras placas',lead:'Escribís el programa, y la placa lo ejecuta unida a tu circuito.',words:'sketch código arduino uno mega esp32 esp8266 pico stm32 attiny serial biblioteca librería monitor pwm adc interrupción uart',body:[
  ['steps',['Poné una placa y alimentala, o abrí un ejemplo de **Microcontroladores**.','Con la placa seleccionada, tocá **Código**.','Escribí el sketch. **Verificar** dice los errores con su línea; **Programar** ({Ctrl Enter}) lo carga y reinicia la placa.','Simulá, y mirá los pines en el osciloscopio y lo que escribe en el monitor serie.']],
  ['p','Hay Arduino Uno, Mega y Leonardo, ATmega328P, ATtiny85, ESP32, ESP32-C3, ESP32-S3, ESP8266, Raspberry Pi Pico y STM32F103. Todos con la numeración de pines de Arduino; en el STM32 se llaman PA0, PB1 o PC13. El programa se guarda con el circuito.'],
  ['h','Qué entiende'],
  ['p','Los programas comunes andan sin cambios: `String`, `char[]`, `sprintf`, `struct`, `enum`, `switch`, arrays de dos dimensiones, referencias, `PROGMEM` y el preprocesador. También `pulseIn`, `shiftOut`, `attachInterrupt`, y en ESP32 LEDC y el DAC.'],
  ['h','Unir dos placas por el puerto serie'],
  ['p','Uní TX de una con RX de la otra, y sus GND. Las que lo tienen ofrecen `Serial1`, `Serial2` y `Serial3`; en ESP32 se eligen las patas con `Serial1.begin(9600, SERIAL_8N1, rx, tx)`, y para otras dos cualesquiera está `SoftwareSerial.h`. Si las velocidades no coinciden, llega basura y aparece un aviso. Entre 5 V y 3,3 V poné un divisor.'],
  ['h','Bibliotecas'],
  ['p','Con `#include` se usan `Wire.h`, `SPI.h`, `SoftwareSerial.h`, `OneWire.h`, `DallasTemperature.h`, `DHT.h`, `Servo.h`, `Stepper.h`, `EEPROM.h`, `LiquidCrystal.h`, `LiquidCrystal_I2C.h`, `TimerOne.h` y `MsTimer2.h`, sin cargar nada. **Bibliotecas** importa otros archivos `.h`.'],
  ['tip','Las de bus mueven los pines bit por bit: se ven en el osciloscopio, y una dirección equivocada falla como en la realidad. Cada bit agrega cálculo, así que capturá decenas de milisegundos, no minutos.'],
  ['h','Qué no hace'],
  ['p','Es un intérprete: no admite clases propias, plantillas ni memoria dinámica, y no hay Wi-Fi ni Bluetooth. No sigue la CPU instrucción por instrucción; para eso está [C y ensamblador](chip). Si el programa haría algo distinto en la placa, lo avisa.'],
  ['do',[['Hacer la guía «Programar un Arduino»','guide','arduino'],['ESP32: ADC y PWM','example','mcu-esp-adc-ledc']]],
 ]},

 chip:{title:'C y ensamblador',lead:'Programar el chip mismo: sus registros, sus instrucciones o un programa ya compilado.',words:'avr gcc registros ddrb isr hex asm esp-idf freertos pico pio dma sdk timer sleep',body:[
  ['p','En **Código**, la lista **Lenguaje** cambia cómo se escribe el programa. Cada lenguaje guarda su borrador, y la placa sigue con el que tenía hasta que tocás **Programar**. **Abrir…** trae un `.ino`, `.c`, `.asm`, `.S` o `.hex`, y la extensión dice el lenguaje.'],
  ['h','C con registros · AVR'],
  ['p','Para los Arduino, el ATmega328P y el ATtiny85. Es el C de avr-gcc y avr-libc: `DDRB |= (1 << PB5)`, `ISR(TIMER1_OVF_vect)`, `_delay_ms()`, `PROGMEM`, `struct`, punteros y `malloc`. Temporizadores, PWM, conversor, puertos serie, SPI, I²C, comparador, EEPROM, perro guardián y modos de sueño son los del chip, con sus tiempos. Lo que tarda cada cuenta es aproximado: lo que tomaría avr-gcc con `-Os`.'],
  ['h','Ensamblador y .hex · AVR'],
  ['p','Admite la sintaxis de Microchip (`.include "m328pdef.inc"`, `.org`, `.def`) y la de avr-gcc (`.global main`, `_SFR_IO_ADDR(PORTB)`). Un `.hex` sale del IDE de Arduino con Programa → Exportar binario compilado, y corre tal cual. Los dos van instrucción por instrucción, con sus ciclos exactos. **Exportar .hex** guarda el ensamblador para grabar un chip de verdad.'],
  ['h','C con ESP-IDF · ESP32, C3 y S3'],
  ['p','Para ESP-IDF 5, con `app_main()`. Están FreeRTOS, GPIO y sus interrupciones, LEDC, ADC, DAC, UART, I²C, SPI, RMT con `led_strip`, contador de pulsos, `gptimer`, `esp_timer`, NVS, el sueño liviano y el profundo. Las tareas se reparten un solo núcleo a 160 MHz. I²C funciona como maestro.'],
  ['h','C con el SDK · Raspberry Pi Pico'],
  ['p','Con `main()`. Están GPIO, PWM, el conversor, UART, I²C, SPI, temporizadores y alarmas, y las dos partes que hacen especial al RP2040: **PIO**, instrucción por instrucción, y **DMA**. El programa del PIO va en un archivo `.pio`: cargalo en **Bibliotecas** e incluilo como `#include "seno.pio.h"`. No están el segundo núcleo, la radio de la Pico W ni el conversor en modo continuo.'],
  ['h','Registros dentro de un sketch'],
  ['p','Un sketch también puede escribir `TCCR1B = …` o tener una `ISR()`. En una placa AVR pasa a correr sobre el chip: `analogWrite`, `millis`, `tone` y `Serial` usan los mismos temporizadores que cambia tu programa, como en la placa.'],
  ['h','Mirar el procesador'],
  ['p','Después de simular, **Procesador** muestra los ciclos, los registros, la pila y la línea por la que va el programa; en un ESP32, sus tareas. Cuando el chip duerme, su consumo baja al de la hoja de datos.'],
  ['do',[['ATmega328P: PWM en C','example','fw-avr-pwm'],['ATtiny85: ensamblador','example','fw-avr-asm'],['ATtiny85: baliza que duerme','example','fw-avr-sleep'],['ESP32: tareas','example','fw-esp-tasks'],['Raspberry Pi Pico: seno por PIO y DMA','example','fw-pico-dds'],['Uno: sketch con registros','example','fw-uno-registers']]],
 ]},

 assistants:{title:'Trabajar con un asistente',lead:'Un asistente como Claude o Codex puede usar esta misma ventana: arma circuitos, los simula, los mide y busca piezas.',words:'claude codex mcp inteligencia artificial ia automatizar conectar',body:[
  ['steps',['En el menú Ayuda, elegí **Conectar un asistente**.','Elegí el tuyo y copiá lo que muestra. Se hace una sola vez.','Pedile algo. Si CircuitLab Studio estaba cerrado, se abre solo.']],
  ['h','Qué le podés pedir'],
  ['list',[['Diseñar','«Diseñá un filtro pasabajos de 1 kHz para audio y mostrame su respuesta».'],['Revisar','«Revisá el circuito que tengo abierto y decime qué está exigido de más».'],['Medir','«Abrí este esquema de KiCad y medí la salida».'],['Corregir','«Cambiá R3 para que el LED reciba 10 mA».']]],
  ['h','Seguís teniendo el control'],
  ['p','Mientras hay un asistente conectado, la barra de estado lo dice y muestra en qué está. Sus cambios se deshacen con {Ctrl Z}, el circuito que estaba abierto queda en Proyectos, y no reemplaza un archivo tuyo si no se lo pedís. Un clic en esa marca le corta el acceso.'],
  ['p','Para usarlo desde un guion u otro programa está `AUTOMATIZACION.md`.'],
 ]},

 settings:{title:'Ajustes',lead:'Lo que es del programa y no de cada circuito.',words:'idioma inglés tema oscuro claro actualización versión placa de video gpu',body:[
  ['list',[['Tema','El botón de la luna o el sol, en el encabezado, cambia entre claro y oscuro.'],['Idioma','Español o inglés. La ventana se abre de nuevo con el mismo circuito, y lo que escribiste vos queda como estaba.'],['Aceleración por hardware','Usa la placa de video para dibujar la ventana y calcular el campo de la pestaña Placa. Desactivala si algo parpadea o se ve mal; la ventana cambia al volver a abrir el programa.'],['Versiones nuevas','Una vez por día le pregunta a GitHub si hay una más nueva, y lo dice abajo del esquema. No envía ningún dato tuyo ni descarga nada.']]],
  ['p','CircuitLab Studio funciona sin conexión. Ajustes también está en el menú Ver, con {Ctrl ,}.'],
  ['do',[['Abrir Ajustes','action','settings'],['Restablecer tamaños','action','layout-reset']]],
 ]},

 keys:{title:'Atajos de teclado',lead:'{?} muestra esta lista en cualquier momento.',words:'teclas atajo mouse rueda clic',body:[
  ['h','Trabajar'],
  ['keys',[['Ctrl K','Buscar comandos, componentes y ejemplos'],['Espacio · F5','Simular o pausar'],['Ctrl Z · Ctrl Y','Deshacer, rehacer'],['Ctrl S · Ctrl Shift S','Guardar, guardar como'],['Ctrl O · Ctrl N','Abrir, empezar otro circuito'],['Ctrl E','Exportar'],['F1','Esta ayuda']]],
  ['h','Dibujar'],
  ['keys',[['V · W · M · H','Seleccionar, conectar, medir, mover el lienzo'],['R · X','Rotar, espejar'],['Ctrl C · X · V · D','Copiar, cortar, pegar, duplicar'],['Ctrl A','Seleccionar todo'],['Ctrl G','Convertir en bloque'],['Flechas','Mover la selección una cuadrícula; con Shift, cinco'],['Supr · Esc','Eliminar, cancelar'],['/','Buscar en la biblioteca']]],
  ['h','Con el mouse'],
  ['keys',[['Rueda','Acercar o alejar'],['Botón central sostenido','Mover el lienzo'],['Arrastrar en el fondo','Seleccionar por área; hacia la izquierda, todo lo que toque'],['Shift + clic','Sumar o quitar de la selección'],['Doble clic','Propiedades de la pieza, o abrir un bloque por dentro'],['Clic derecho','Todo lo que se le puede hacer a la pieza']]],
  ['h','Paneles'],
  ['keys',[['Ctrl Shift O','Osciloscopio'],['Ctrl Shift A','Análisis'],['Ctrl ,','Ajustes']]],
 ]},
};
