let ggbApplet;
let port = null;
let reader = null;
let dataPoints = [];
let isReading = false;

function initGeogebra() {
    var parameters = {
        "id": "ggbApplet",
        "width":750,
        "height":400,
        "showMenuBar":false,
        "showAlgebraInput":false,
        "showToolBar":false,
        "customToolBar":"0 73 62 | 1 501 67 , 5 19 , 72 75 76 | 2 15 45 , 18 65 , 7 37 | 4 3 8 9 , 13 44 , 58 , 47 | 16 51 64 , 70 | 10 34 53 11 , 24  20 22 , 21 23 | 55 56 57 , 12 | 36 46 , 38 49  50 , 71  14  68 | 30 29 54 32 31 33 | 25 17 26 60 52 61 | 40 41 42 , 27 28 35 , 6",
        "showToolBarHelp":false,
        "showResetIcon":false,
        "enableLabelDrags":false,
        "enableShiftDragZoom":false,
        "enableRightClick":false,
        "errorDialogsActive":false,
        "useBrowserForJS":false,
        "allowStyleBar":false,
        "preventFocus":false,
        "showZoomButtons":false,
        "perspective": "G",
        "capturingThreshold":3,
        // add code here to run when the applet starts
        "appletOnLoad":function(api){ /* api.evalCommand('Segment((1,2),(3,4))');*/ },
        "showFullscreenButton":false,
        "scale":1,
        "disableAutoScale":false,
        "allowUpscale":false,
        "clickToLoad":false,
        "appName":"classic",
        "buttonRounding":0.7,
        "buttonShadows":false,
        "language":"es",
        "appletOnLoad": function(api) {
            ggbApplet = api;
            ggbApplet.setCoordSystem(0, 1, 0, 12);
            ggbApplet.setAxisLabels(1, "Tiempo (s)", "Velocidad (m/s)");
            ggbApplet.evalCommand("polilinea = PolyLine({})");

            // --- GRAFICAR PUNTOS ---
            function plotPoints(data) {
                console.log(data);
                
                if (!ggbApplet || data.length === 0) return;
                ggbApplet.evalCommand('Delete[polilinea]');
                const points = data.map(p => `(${p.time}, ${p.speed})`).join(', ');
                ggbApplet.evalCommand(`polilinea = PolyLine({${points}})`);
                // Crear la linea
                ggbApplet.setColor('polilinea', 255, 0, 0);
                ggbApplet.setLineThickness('polilinea', 6);
                ggbApplet.setVisible('polilinea', true);
                ggbApplet.refreshViews();

                // Escribir los datos finales en la pantalla
                const last = data[dataPoints.length - 1];
                document.getElementById('tiempo_total').innerText = last.time.toFixed(3) + ' s';
                document.getElementById('velocidad_final').innerText = last.speed.toFixed(2) + ' m/s';
            }

            // --- PROCESAR LÍNEAS SERIAL ---
            function procesarLinea(linea) {
                linea = linea.trim();
                if (linea === "START") {
                    dataPoints = [];
                    plotPoints(dataPoints);
                    console.log("Nueva medición iniciada");
                }
                else if (linea.startsWith("DATA:")) {
                    const [t, v] = linea.substring(5).split(",").map(parseFloat);
                    if (!isNaN(t) && !isNaN(v)) {
                        dataPoints.push({ time: t, speed: v });
                        plotPoints(dataPoints);
                    }
                }
                else if (linea === "END") {
                    console.log("Medición completa. Gráfica lista.");
                }
            }

            // --- TRANSFORMAR LOS DATOS DEL ESP32 ---
            class LineBreakTransformer {
                constructor() { this.container = ''; }
                transform(chunk, controller) {
                    this.container += chunk;
                    const lines = this.container.split(/\r?\n/);
                    this.container = lines.pop();
                    lines.forEach(line => controller.enqueue(line));
                }
                flush(controller) { if (this.container) controller.enqueue(this.container); }
            }

            // ---  DATOS DE PRUEBA ---
            function useTestData() {
                dataPoints = [];
                for (let t = 0; t <= 1; t += 0.09) {
                    dataPoints.push({ time: t, speed: 9.8 * t });
                }
                plotPoints(dataPoints);
            }

            // --- INICIAR: CONECTAR ESP32 O DATOS DE PRUEBA ---
            async function iniciarTodo() {

                if (isReading) return;  // ← EVITA DOBLE CLICK
                isReading = true;
                // Primero intenta conectar ESP32
                try {
                    if (port) await port.close().catch(() => {});
                    if (reader) await reader.cancel().catch(() => {});

                    let ports = await navigator.serial.getPorts();
                    console.log("Puertos autorizados:", ports.length);
                    
                    if (ports.length > 0){
                        port = ports[0];  // ← ¡TOMA EL PRIMERO (tu ESP32)!
                        await port.open({ baudRate: 115200 });
                        alert("¡Conectado DIRECTO a " + ports[0].getInfo().usbProductId + "!");
                    }
                    else{
                        port = await navigator.serial.requestPort();
                        await port.open({ baudRate: 115200 });
                        alert("¡Conectado a " + port.getInfo().usbProductId + "! (Teléfono o ESP32)");
                    }         

                    const textDecoder = new TextDecoderStream();
                    port.readable.pipeTo(textDecoder.writable);
                    const inputStream = textDecoder.readable.pipeThrough(new TransformStream(new LineBreakTransformer()));
                    reader = inputStream.getReader();

                    dataPoints = [];
                    plotPoints(dataPoints);

                    while (true) {
                        const { value, done } = await reader.read();
                        if (done) break;
                        procesarLinea(value);
                    }
                } catch (err) {
                    // Si falla o cancelas → usa datos de prueba
                    console.warn("No se conectó ESP32 o cancelado:", err);
                    alert("Sin ESP32 → Usando datos de prueba");
                    useTestData();
                }
                finally {
                    isReading = false;
                }
            }

            // --- FUNCIÓN: REINICIAR TODO ---
            function reiniciarSistema() {

                if (reader) {
                    reader.releaseLock();
                    reader = null;
                }
                if (port) {
                    port.close();
                    port = null;
                }
                // Limpiar gráfica en GeoGebra
                if (ggbApplet) {
                    ggbApplet.evalCommand('Delete[polilinea]');
                    ggbApplet.evalCommand('Delete[All]'); // opcional: borra todo
                    ggbApplet.reset();
                }

                // Limpiar info en HTML
                document.getElementById('tiempo_total').innerText = '—';
                document.getElementById('velocidad_final').innerText = '—';

                console.log("Sistema reiniciado. Listo para nueva medición.");
            }

            // BOTÓN INICIAR
            document.getElementById('iniciar').addEventListener('click', iniciarTodo);
            // BOTÓN REINICIAR
            document.getElementById('reiniciar').addEventListener('click', reiniciarSistema);
        },
        "ggbBase64":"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",
    };
    var views = {'is3D': 0,'AV': 1,'SV': 0,'CV': 0,'EV2': 0,'CP': 0,'PC': 0,'DA': 0,'FI': 0,'macro': 0};
    var applet = new GGBApplet(parameters, '5.0', views);
    window.onload = function() {applet.inject('ggbApplet')};
}

initGeogebra()
