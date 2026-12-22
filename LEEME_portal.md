# Portal · Escenarios Incendios Forestales y Capacidades del SNGRD (GitHub Pages)

**Fenómeno El Niño 2026–2027 · UNGRD — Subdirección para el Conocimiento del Riesgo**

Manual operativo de la versión estática. Para **despliegue, estructura de carpetas, dónde
colocar datos y asistente de IA**, vea **[README.md](README.md)**.

> **Punto de entrada:** `index.html` · **Datos:** carpeta `data/` · **Inventario:** `data/index.json`

## 1. Cómo abrirlo

**En línea:** `https://USUARIO.github.io/REPOSITORIO/` (una vez activado GitHub Pages).

**En local** (para probar antes de publicar), sírvalo por HTTP desde esta carpeta:

```bash
python -m http.server 8000
```

y abra **http://localhost:8000/** (recarga forzada **Ctrl + F5**). Con doble clic sobre el
HTML el navegador bloquea la lectura de datos (`fetch`), por eso se sirve por HTTP.

## 2. Pestañas

| Pestaña | Qué muestra | Tecnología |
|---|---|---|
| **Frecuencia de incendios VIIRS** | Puntos de calor VIIRS (2014–2026). Mapa Leaflet con 4 vistas: coropleta · calor · clúster · puntos. Paneles por mes, consolidada, rankings. | D3 + Leaflet (`index.html`) |
| **Frecuencia de incendios WFS** | Detecciones diarias OroraTech (oct–may). Lee `data/wfs/incendios_web.parquet` en el navegador. | nativo (dentro de `index.html`) |
| **Área quemada** | Cicatriz de fuego (MapBiomas Fuego, 30 m). | D3 (`index.html`) |
| **Lluvia antecedente** | Lluvia CHIRPS de los 90 días previos a cada evento. **San Andrés y Providencia**: lluvia de estaciones del IDEAM (CHIRPS no cubre las islas). Overlay opcional de puntos de calor. | D3 (`index.html`) |
| **Estrategias GRD** | Estrategias SRR–UNGRD **sincronizadas al territorio**: a la izquierda, mapa + **matriz de medidas** (línea de acción × plazo); a la derecha, diagnóstico, prioridades, catálogo y **fichas PDF**. Incluye **nota aclaratoria** (medidas orientativas). | D3 + `estrategias.js` |
| **Capacidades de respuesta** | Matriz Nacional de Capacidades Incendios SNGRD. | nativo (dentro de `index.html`; registros en `data/capacidades/capacidades_app.json`) |

En los mapas D3 (Lluvia, Estrategias GRD, Área) **San Andrés** aparece en un **recuadro (inset)** arriba-izquierda, ya que las islas están lejos del continente.

Cada pestaña tiene un **asistente de IA** flotante (ahora **analiza y compara cifras** de todas las pestañas, ver §4) y un botón **⤓ Reporte PDF**. En el **pie** de la página se muestra un **contador de visitas** («👁 Visitas totales: N») con Firebase Firestore; la `firebaseConfig` (pública) se pone en `config.js` y no cuenta en localhost.

## 3. Archivos y datos

| Ruta | Rol |
|---|---|
| `index.html` | **Portal principal** (punto de entrada). |
| `data/capacidades/capacidades_app.json` | Respaldo de los registros de Capacidades (la fuente principal es la base en línea de Firestore). |
| `data/capacidades/capacidades_catalogos.json` | Listas del formulario de actualización (catálogos, DIVIPOLA, entidades). |
| `capacidades_editor.js` | Módulo «✎ Actualizar capacidades»: ingreso con usuario, carga y edición en línea, usuarios y bitácora. |
| `serverless/firestore.rules` | Reglas de seguridad de Firestore (contador de visitas + módulo de capacidades). |
| `estrategias.js` | Módulo nativo de la pestaña **Estrategias GRD**. |
| `asistente_datos.js` | Motor de datos del asistente: calcula cifras de todas las pestañas. |
| `config.js` | Configuración (URL del asistente de IA). |
| `assets/logo/ungrd-horizontal.png` | Logo institucional. |
| `data/viirs/` | `datos_app.json`, `deptos.geojson`, `municipios.geojson`. |
| `data/puntos/`, `data/puntos_mes/` | Puntos de calor VIIRS (municipio / mes). |
| `data/lluvia/` | `lluvia_app.json`, `indice.json`, `eventos.bin`. |
| `data/estrategias/` | `estrategias_incendios.json` (catálogo SRR de Estrategias GRD). |
| `data/area/` | `mb_mes.json` (área quemada por año y mes; la usa el asistente). |
| `data/wfs/` | `incendios.parquet` + 2 geojson simplificados. |
| `data/index.json` | **Manifiesto**: inventario de los datasets. |

> **Dónde colocar datos nuevos:** vea la tabla **«¿Dónde debo colocar nuevos datos?»** del
> [README.md](README.md#eg-dónde-debo-colocar-nuevos-datos-y-en-qué-formato). En resumen:
> todo va bajo `data/`, con el nombre esperado; para un mes nuevo basta con dejar
> `data/puntos_mes/AAAA-MM.json` y actualizar `data/viirs/datos_app.json` — sin tocar código.

## 4. Asistente de IA

El botón del asistente **siempre está visible** (abajo-derecha). Para que **responda** en
GitHub Pages hace falta un **proxy serverless** que guarde las llaves (nunca van en el repo):
vea la **sección L del [README.md](README.md#l-cómo-manejar-las-apis-del-asistente-de-ia)** y la
plantilla `serverless/asistente_worker_ejemplo.js`. La URL del proxy se pone en `config.js`.

El asistente no solo lee el texto de la pestaña abierta: **`asistente_datos.js`** detecta lugares,
período y tema en la pregunta y **calcula las cifras exactas** con los datos del tablero (puntos de
calor, área quemada, lluvia, capacidades, Estrategias GRD); la IA las usa para **responder y comparar**
(p. ej. «compara el área quemada de Meta y Tolima en noviembre de 2021»). Si cambia los límites del
Worker (contexto, tokens), hay que **volver a desplegarlo** (`wrangler deploy` o el panel de Cloudflare).

Sin proxy configurado, el asistente queda **sin conexión** pero el botón sigue ofreciendo las
guías «Cómo leer esta pestaña» de cada sección; el resto del portal funciona igual.

## 5. Reporte PDF (captura de la vista actual)

El botón **⤓ Reporte PDF** captura **lo que está en pantalla** (pestaña, zoom, mapa de calor,
tablas) y lo **descarga automáticamente** en PDF A4 con encabezado y pie institucionales, sin
diálogo de impresión. Si el contenido no cabe en una hoja, se divide en varias páginas.

> Para que las teselas del mapa base salgan en el PDF, el portal debe servirse por HTTP/HTTPS
> (GitHub Pages ya cumple). Los proveedores Esri/OSM/CARTO permiten la captura por CORS.

## 6. Fuentes y créditos

Datos: VIIRS S-NPP (NASA FIRMS) · OroraTech WildFire Solution (WFS) · MapBiomas Fuego ·
CHIRPS · Matriz Nacional de Capacidades SNGRD · Límites DIVIPOLA – DANE.
Mapas base: Esri · OpenStreetMap · CARTO. Librerías (CDN): D3, Leaflet (heat, markercluster),
hyparquet, Chart.js, jsPDF, html2canvas.

> Herramienta de apoyo al conocimiento del riesgo (Ley 1523 de 2012). No reemplaza las
> alertas oficiales del IDEAM, el SGC ni la UNGRD.
