# Multipad

[English version](README.en.md)

Editor de código que corre en el navegador y se instala como app en computadora, tablet y celular. La idea viene de Notepad++, con dos diferencias: puedes dividir cada ventana en varios paneles y puedes tener varias ventanas de la app abiertas a la vez, cada una con su propio contenido (por ejemplo, una en cada monitor).

No necesita servidor ni base de datos. Es HTML, CSS y JavaScript sin frameworks, y se publica gratis en GitHub Pages.

## Qué hace

- Interfaz en español e inglés (botón ES/EN arriba a la derecha, o Ver → Idioma de la interfaz). Arranca en el idioma del navegador.
- Botón **Ejecutar** (F5) con panel de vista previa y consola. Detalle más abajo.
- Marca errores mientras escribes: subrayado rojo, punto en el margen y contador en la barra de estado (F8 salta al siguiente). Al ejecutar, también marca la línea donde falló Python, JavaScript o el compilador de Java/C/C++.
- Imágenes en la vista previa: las toma de la carpeta del proyecto (si abriste la carpeta) o de la sección Imágenes del panel lateral.
- Menú **Lenguaje** como el de Notepad++: lista todos los lenguajes, marca el del documento y deja cambiarlo. El lenguaje actual también se ve junto a Ejecutar y en la barra de estado.
- Pestañas con indicador de cambios sin guardar, reordenables arrastrando.
- Hasta 4 paneles por ventana, en fila o en columna, con divisores que se arrastran (doble clic en el divisor los empareja).
- Mover una pestaña a otro panel, o clonarla para ver el mismo archivo en dos lugares.
- Varias ventanas de Multipad al mismo tiempo. Cada una recuerda sus pestañas y paneles.
- "Ventana nueva en otra pantalla": abre la ventana directamente en el segundo monitor (Chrome y Edge de escritorio).
- Pasar pestañas entre ventanas: arrastrándolas o con "Enviar a otra ventana…".
- Si el mismo archivo está abierto en dos ventanas, lo que escribes en una aparece en la otra.
- Resaltado de sintaxis para HTML, CSS, JavaScript/TypeScript, JSON, PHP, Python, Java, Kotlin, C#, C/C++, Rust, Go, Ruby, SQL, Markdown, XML, YAML, Shell y PowerShell.
- Buscar y reemplazar (con expresiones regulares), ir a línea, selección múltiple, plegado de código, autocompletado, comentar líneas, ordenar líneas, mayúsculas/minúsculas.
- Respeta el fin de línea del archivo (LF o CRLF) y permite cambiarlo desde la barra de estado.
- Tema oscuro, claro o automático, y tamaño de letra ajustable.
- Barra de teclas extra en pantallas táctiles (tabulación, llaves, paréntesis, flechas, deshacer).
- Panel lateral con carpetas abiertas y la lista de todos los documentos del espacio de trabajo.
- Funciona sin conexión una vez instalada. Python y SQL necesitan internet la primera vez que se usan (se descargan de jsDelivr); Judge0 siempre necesita internet.

## Lenguajes y ejecución

Multipad elige el lenguaje por la extensión. Si no acierta, se cambia desde el menú Lenguaje o con Alt+L. En el menú, los lenguajes con ▶ se pueden ejecutar.

| Lenguaje | Qué pasa al pulsar Ejecutar | Dónde corre |
|---|---|---|
| HTML | Vista previa en vivo. Incluye los .css y .js que enlaza si están abiertos en Multipad con el mismo nombre. | Navegador |
| CSS | Muestra el HTML que lo enlaza; si ninguno lo usa, una página de ejemplo | Navegador |
| JavaScript | Si un HTML lo enlaza, muestra ese HTML; si no, lo ejecuta y `console.log` sale en la consola | Navegador |
| Markdown | Vista previa formateada | Navegador |
| SVG | Vista previa de la imagen | Navegador |
| Python | Ejecuta con Pyodide. input() lee de la caja stdin | Navegador (descarga ~12 MB la primera vez) |
| SQL | Ejecuta en SQLite y muestra las tablas de resultado | Navegador |
| JSON | Revisa que sea válido y lo formatea | Navegador |
| Java, C, C++, C#, Kotlin, Go, Rust, Ruby, PHP, Bash, TypeScript | Compila y ejecuta | Servidor Judge0 |
| YAML, PowerShell, JSX, TSX, texto | Solo edición | — |

### Errores

Mientras escribes, Multipad revisa la sintaxis de JavaScript, JSON, HTML (etiquetas sin cerrar o mal cerradas), CSS, Python, Java, PHP, C/C++, Rust, TypeScript, XML y SQL. El mensaje aparece al pasar el mouse (o tocar) el subrayado. Se desactiva en Ver → Marcar errores al escribir.

Los errores de ejecución se marcan en la línea correcta del archivo: el traceback de Python, los errores de JavaScript (también los de un .js enlazado desde un HTML) y la salida de compilación de Judge0.

### Imágenes

La vista previa resuelve <img src>, srcset, <video poster> y url() de CSS:

1. Si el HTML se abrió desde una carpeta (Abrir carpeta), busca la imagen en esa carpeta respetando la ruta: img/foto.png, ../assets/logo.svg.
2. Si no, la busca por nombre en la sección Imágenes del panel lateral. Ahí se agregan imágenes con el botón de imagen o arrastrándolas a la ventana.

Las imágenes que cargue JavaScript en tiempo de ejecución (new Image(), fetch) no se resuelven; para esas conviene usar URLs completas.

El panel tiene dos pestañas: **Vista previa** y **Consola**. Con "En vivo" activado, la vista previa de HTML, CSS y Markdown se actualiza mientras escribes. El botón ⧉ abre la vista previa en una ventana aparte, que puedes llevar al segundo monitor (también: Ejecutar → Vista previa en otra pantalla).

Si el programa lee del teclado (input(), Scanner cin), escribe las respuestas en **stdin**, una por línea, antes de ejecutar.

### Sobre Judge0

Los lenguajes compilados necesitan un servidor. Por defecto, Multipad usa https://ce.judge0.com, la instancia pública de Judge0. No pude probarla desde mi entorno, así que conviene verificarla en tu dispositivo con un "hola mundo" en Java. Si falla, hay dos opciones en Ejecutar → Servidor para Java, C++, C#…:

- Judge0 por RapidAPI: dirección https://judge0-ce.p.rapidapi.com y tu clave (tiene un plan gratuito con límite diario).
- Tu propio Judge0 (Docker): su dirección y su token.

El código que ejecutas en Judge0 se envía a ese servidor. Python, JavaScript, SQL, HTML y Markdown nunca salen del dispositivo.

En Java, la clase pública debe llamarse Main.

## Dónde se guardan los archivos

Hay dos lugares y conviene tenerlos claros:

1. **Espacio de trabajo (automático).** Todo lo que escribes se guarda solo en el almacenamiento del navegador de ese dispositivo. Si cierras la pestaña o la ventana, el documento sigue en el panel lateral, en "Documentos del espacio".
2. **Archivo en disco (cuando guardas).** Depende del navegador:

| Navegador | Abrir | Guardar (Ctrl+S) | Abrir carpeta |
|---|---|---|---|
| Chrome / Edge en Windows, Mac, Linux, ChromeOS | Sí | Escribe directo en el archivo original | Sí |
| Chrome en Android | Sí | Descarga una copia | No |
| Safari en iPhone / iPad | Sí (desde la app Archivos) | Abre "Compartir" → "Guardar en Archivos" | No |
| Firefox | Sí | Descarga una copia | No |

El espacio de trabajo es local a cada dispositivo: lo que escribes en la tablet no aparece solo en la computadora. Para llevar archivos entre dispositivos, guárdalos en una carpeta sincronizada (OneDrive, Google Drive, iCloud) o en un repositorio.

## Probarlo en tu computadora

El service worker no funciona abriendo index.html con doble clic; hace falta un servidor local. Cualquiera de estas opciones sirve:

```bash
# Python
python -m http.server 8080
# luego abre http://localhost:8080
```

O copia la carpeta a htdocs de XAMPP y abre http://localhost/multipad/.

## Publicación en Hostinger

Multipad vive en `https://multipad.leimbekwebstudio.com`: el sitio en la raíz (repo `gleimbek/Multipad-site`), el editor en `/app` y los instaladores en `/downloads`. Los dos repositorios son privados.

- Hostinger se trae los cambios desde GitHub cada 5 minutos con `~/bin/multipad-sync.sh` (copia en `tools/hostinger/multipad-sync.sh`), que ejecuta un cron de la cuenta. Publica `main` del sitio en la raíz, los archivos de la app web de `main` en `/app` y los instaladores de la última release en `/downloads`.
- El script lee los repositorios privados con un token de GitHub de solo lectura guardado en `~/.multipad-token` en Hostinger. Lo que pasa queda en `~/multipad-sync.log`.
- GitHub Actions no sube nada a Hostinger: Hostinger bloquea las conexiones que vienen de sus máquinas.

### Cuando publiques cambios

Abre sw.js y sube el número de VERSION (por ejemplo `multipad-v1.0.1). Si no lo cambias, los dispositivos que ya instalaron la app siguen usando la versión en caché. Con el número nuevo, cada dispositivo muestra el aviso "Hay una versión nueva" y se actualiza con un toque.

## Instalarlo en cada dispositivo

Abre https://multipad.leimbekwebstudio.com/app/ y:

- **Windows / Mac / Linux (Chrome o Edge):** el ícono de instalar en la barra de direcciones, o menú **Archivo → Instalar Multipad**. Queda como app con su propia ventana y en el menú Inicio/Launchpad. En Windows además aparece en "Abrir con…" para archivos de código.
- **Android (Chrome):** menú ⋮ → **Instalar aplicación** (o "Agregar a la pantalla principal").
- **iPhone / iPad (Safari):** botón Compartir → **Agregar a pantalla de inicio**.

## Dos pantallas

En una computadora con dos monitores:

1. Menú **Ventana → Ventana nueva en otra pantalla** (o el botón con dos monitores en la barra).
2. La primera vez, Chrome/Edge pide permiso de "administración de ventanas". Acéptalo; si no, la ventana se abre igual y la arrastras al otro monitor.
3. Cada ventana tiene nombre ("Ventana 1", "Ventana 2"…). Haz clic en el nombre, arriba a la derecha, para cambiarlo, por ejemplo, a "Monitor izquierdo".
4. Para pasar un archivo de un monitor al otro: arrastra la pestaña a la otra ventana, o clic derecho en la pestaña → **Enviar a otra ventana…**.

Si cierras una ventana, sus pestañas no se pierden: **Ventana → Reabrir ventana cerrada…**.

En tablets, "varias ventanas" depende del sistema: en Android puedes usar pantalla dividida con dos ventanas de Chrome; en iPad, Split View de Safari con dos pestañas de Multipad. La app instalada en la pantalla de inicio del iPad abre una sola instancia, es una limitación de iPadOS.

## Atajos principales

| Acción | Atajo |
|---|---|
| Ejecutar / vista previa | F5 o Ctrl+Enter |
| Detener | Shift+F5 |
| Panel de ejecución | Ctrl+Shift+P |
| Cambiar lenguaje | Alt+L |
| Nuevo | Alt+N |
| Abrir | Ctrl+O |
| Guardar / Guardar como | Ctrl+S / Ctrl+Shift+S |
| Cerrar pestaña | Alt+W |
| Pestaña siguiente | Ctrl+Tab |
| Buscar / Reemplazar | Ctrl+F / Ctrl+H |
| Ir a línea | Ctrl+G |
| Dividir panel | Ctrl+\ |
| Mover pestaña al otro panel | Alt+M |
| Ventana nueva | Alt+Shift+N |
| Panel lateral | Ctrl+B |
| Ajuste de línea | Alt+Z |

En Mac, Cmd en lugar de Ctrl. Los atajos de "nuevo" y "cerrar" usan Alt porque en una pestaña normal del navegador Ctrl+N y Ctrl+W los toma el navegador.

## Estructura

```
index.html              interfaz
css/styles.css          estilos (tema oscuro y claro)
preview.html            ventana aparte para la vista previa
js/app.js               pestañas, paneles, ventanas, archivos, menús
js/runner.js            panel de ejecución y vista previa
js/py-worker.js         Python (Pyodide) en un worker, para poder detenerlo
js/i18n.js              textos en español e inglés
js/util.js              avisos, ventanas modales y utilidades
js/db.js                almacenamiento local (IndexedDB)
js/langs.js             lenguajes y detección por extensión
vendor/codemirror.js    CodeMirror 6 empaquetado en un solo archivo (licencia MIT)
vendor/markdown.js      marked + DOMPurify para la vista previa de Markdown
sw.js                   caché para uso sin conexión
manifest.webmanifest    datos para instalar la app
icons/                  íconos
```

vendor/codemirror.js ya viene compilado, así que no hace falta npm para usar ni publicar la app. Si algún día quieres agregar un lenguaje, el paquete se regenera con esbuild a partir de los paquetes @codemirror/*.

## Instaladores (Windows, Mac, Linux y Android)

Además de instalarse desde el navegador, Multipad se empaqueta como programa:

- **Windows, Mac y Linux:** con Electron (`electron/main.js`). Sirve los mismos archivos de la app desde `app://multipad`, así funcionan las varias ventanas, abrir carpetas y guardar directo en el archivo.
- **Android:** con Capacitor (`capacitor.config.json` y `tools/android-www.js`).

GitHub Actions (`.github/workflows/instaladores.yml`) genera los cuatro archivos, los guarda en un release y los sube a `/downloads` en Hostinger cada vez que subes una etiqueta que empieza con `v`:

```bash
git tag v1.3.1
git push origin v1.3.1
```

Los archivos quedan con nombres fijos (`Multipad-Setup.exe`, `Multipad.dmg`, `Multipad.AppImage`, `Multipad.apk`), así que `https://multipad.leimbekwebstudio.com/downloads/<archivo>` siempre es la versión más reciente.

Para probar la versión de escritorio en tu computadora:

```bash
npm install
npm start          # abre Multipad en una ventana de Electron
npm run dist       # genera el instalador de tu sistema en dist/
```

Notas:

- Windows muestra un aviso de "editor desconocido" la primera vez, porque el instalador no tiene firma de código.
- En Mac el archivo tiene firma ad hoc, no de Apple. La primera vez hay que abrirlo desde Configuración del Sistema → Privacidad y seguridad → Abrir de todos modos.
- El .apk de Android es una compilación de depuración: se instala permitiendo "fuentes desconocidas", pero no sirve para Google Play.
- Al publicar cambios, sube también `version` en package.json además de `VERSION` en sw.js.

## Modo aula

1. El docente activa **Ajustes → Mostrar herramientas para docentes** y abre **Aula → Crear ejercicio**. Escribe las instrucciones y agrega código (Documentos del espacio) e imágenes, audio o video (Imágenes).
2. Descarga el `.mpaula`, que lleva todo dentro, y lo comparte con sus alumnos.
3. El alumno lo abre con **Archivo → Abrir** o arrastrándolo, trabaja y pulsa **Entregar**. Multipad descarga un `.zip` en su dispositivo, lo envía al servidor de entregas y vacía el editor.
4. El docente abre **Aula → Revisar entregas**.

El servidor de entregas es un proyecto de Supabase. Su configuración, incluida la contraseña docente, está en [SUPABASE-SETUP.md](SUPABASE-SETUP.md). Los cambios de cada versión están en [docs/versiones](docs/versiones).
