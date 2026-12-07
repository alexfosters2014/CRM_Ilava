# Multifacturación — plan de ejecución

- [x] 1. Migración 0014: `configuracion_facturacion` (serie) y `facturas.orden_manual`
- [x] 2. Seed de la serie `A` y repositorio de configuración de facturación
- [x] 3. API de serie + pestaña **Facturación** en Configuración
- [x] 4. Orden manual: API, columna **Orden** y bloque **Prioridad** en la Bandeja
- [x] 5. Devolver a Facturador (BANDEJA → PROCESO) batch
- [x] 6. Bandeja solo con estado BANDEJA (sin filtro de estado)
- [x] 7. Barra flotante nueva (Deseleccionar todos, Devolver, Facturar API, Generar Multifacturación)
- [x] 8. Exportador `.xlsx` con las 17 columnas del modelo
- [x] 9. Generar → descarga → `FACTURADO` y salida de la Bandeja
- [x] 10. Variables en los campos auxiliares al pasar a Bandeja
- [x] 11. Tests
- [x] 12. README + openapi

## Fase 2 — Captura de emisión post-multifacturación (diseño, sin código)

**Estado:** diseño para revisión, pendiente de aprobación del usuario. Nada de esto está implementado.

Después de que Zureo emite las facturas del lote exportado desde la Bandeja, falta: descargar el diario de ventas, capturar la numeración real (serie/número), descargar los PDFs fiscales, archivarlos y enviarlos selectivamente. Un lote puede tener 250-400 facturas.

**Regla de alcance (obligatoria):** la captura trabaja SIEMPRE sobre la emisión concreta que salió de la Bandeja. Si salieron 5 facturas, se procesan esas 5; si salieron 200, esas 200. Las filas del diario ajenas a la emisión se ignoran.

**Referencias:** script `zureo_descargar_facturas_v18_visual.py` (fuera del repo, aportado por el usuario, probado y funcionando) y un diario real de ejemplo (`Diario de ventas.xlsx`, 293 filas del 30/11/2026).

### Flujo a golpe de vista

```text
PREVIO · Configuración → Facturación: accesos Zureo (URL, RUT, usuario, contraseña CIFRADA)
                          y carpeta destino de Drive para comprobantes.

BANDEJA (facturas seleccionadas)
   │  Generar Multifacturación
   ▼
EMISIÓN E-001  ── se crea `emisiones` ──►  las facturas entran a la COLA DE CAPTURA (ESPERA)
   │
   │  (Zureo importa el .xlsx y emite; puede ser otro día)
   ▼
[ COLA DE CAPTURA ]  ← pantalla propia (ítem del menú + acceso desde la Bandeja)
   │                     el usuario pide FECHA DESDE/HASTA y pulsa INICIAR
   │                     → job EN SEGUNDO PLANO (el resto de la app no se bloquea)
   │
   │   UNA sola sesión de Zureo (un solo login):
   ├─ 1 · DIARIO      login → Diario de ventas → desde/hasta → Consultar → ⬇ icono
   │                  de descarga → Diario de ventas.xlsx
   ├─ 2 · PARSEAR     293 filas → separar notas de crédito (neto negativo / tipo Ne*)
   ├─ 3 · MATCHEAR    SOLO contra las facturas de E-001 (filas ajenas se ignoran)
   │                  CONTACTO → RUT → COMENTARIO → ORDEN → sin par ⇒ REVISAR
   ├─ 4 · PDFS        misma sesión: Reimprimir → PDF fiscal validado (pypdf)
   │
   │   El CRM (no el worker):
   ├─ 5 · GUARDAR     numeración + IVA + redondeo EN LOTE (inserts multi-fila,
   │                  una transacción por fase) → factura EMITIDA / ANULADA
   │                  PDFs → Drive (carpeta configurada) → doc_id + url + hash
   ├─ 6 · ENVIAR      selectivo: NO_ENVIA (RUT → DGI directo) / ENVIA / AUTO
   │
   └─ 7 · REPORTE     contadores del lote + filas REVISAR para resolver a mano
```

### Diario de ventas de Zureo (formato real)

- **Origen:** el worker lo descarga desde el Diario de ventas de Zureo, sin exportación manual: después de cargar Desde/Hasta y pulsar **Consultar**, se hace clic en el icono de descarga y se captura con `page.expect_download()`. El archivo se guarda en el directorio compartido con el backend. (El selector exacto del icono se confirma en la primera corrida de inspección.)
- **Layout:** fila 1 título (`Diario de ventas | Vector Seguridad`), fila 2 resumen de filtros, fila 3 `Exportado: … desde Zureo Gestión Online`, fila 4 vacía, fila 5 encabezados, datos desde la fila 6. El export respeta los filtros activos (`Expresar en: Moneda original`, `Descuento: No Mostrar`).
- **Columnas (13):** `Fecha` · `Tipo de comprobante` · `Número` · `Sucursal` · `Nombre del contacto` · `Identificador` (RUT del comprador) · `Moneda` · `Imp. neto` · `IVA` · `Redondeo` · `Total Comp.` · `Vendedor` · `Comentario`.
- `Número` viene concatenado (`A-41136`): se separa en `serie` + `numero`.
- `Tipo de comprobante` usa la abreviatura de Zureo (`eF VCre`, `eT VCre`, `eF VCrT`, `eF VtaCrD`, `NeF NCr`, …): se verifica contra la abreviatura del tipo de comprobante de nuestra factura; si no coincide, la fila va a `REVISAR`.
- `IVA` y `Redondeo` se persisten en la fila del lote (auditoría).
- `Identificador`: presente en 283 de 293 filas del ejemplo; las 10 sin RUT son e-Tickets.
- `Comentario` es el texto que nosotros enviamos: sirve como desempate, pero **no es clave única** (25 comentarios repetidos en el diario real, uno hasta 35 veces).

### Hallazgos del script de referencia

- Zureo es una SPA Angular + DevExtreme en `go.zureo.com`. El engine ya está separado de la UI Tkinter: `descargar_facturas(rut, usuario, password, facturas, desde, hasta)` devuelve un resultado por factura.
- Búsqueda en el **Diario de ventas**: fechas `input[type=date][name=desde|hasta]` + botón **Consultar** + grilla `div.dx-datagrid`; filtro `input[placeholder="Filtrar..."]` y celdas `td[role="gridcell"][aria-label^="Columna Comprobante, Valor"]`.
- El PDF **no se descarga**: se abre el comprobante, se pulsa **Reimprimir**, se intercepta `window.print()` y se genera con `page.pdf()` desde la vista fiscal (página nueva, iframe clonado o página principal con medio de impresión), luego se valida el texto con `pypdf` (número presente + al menos 2 marcadores fiscales: Código de Seguridad, Nro CAE, RUT COMPRADOR, e-Factura, «Puede verificar el comprobante»).
- Del texto del PDF extrae cliente, tipo y serie-número y renombra `{cliente} - {tipo} - {serie-numero}.pdf`.
- Robusto contra tours (`.tour-backdrop`), aviso de sesión activa en otro dispositivo y el modal «Visualizador de comprobantes». Secuencial, ~2-4 s por factura → 250 facturas ≈ 15-25 min en una sola sesión.

### Flujo objetivo

```text
[0] Emitir planilla ──► COLA ──► [1] Iniciar (fechas) ──► [2] Diario ──► [3] Matchear ──► [4] PDFs (misma sesión)
                                                                                                          │
[7] Reporte ◄── [6] Enviar ◄── [5] Guardar masivo + Drive
```

0. **Emitir planilla**: cada **Generar Multifacturación** crea una `emision` con sus facturas, que pasan a la **cola de captura** en estado `ESPERA`. La cola es una pantalla propia (ítem del menú, con acceso directo desde la Bandeja).
1. **Iniciar**: en la pantalla de la cola el usuario pide **fecha desde/hasta** y pulsa **Iniciar proceso**. Se dispara un **job en segundo plano** en el servidor: la app sigue usable, cerrar la pestaña NO corta el job, y al volver se ve el progreso. La pantalla muestra la **actividad en vivo** (consola tipo log, igual que en el prototipo).
2. **Diario**: el worker abre Zureo (una sesión), carga las fechas pedidas, Consultar, clic en el icono de descarga → `Diario de ventas.xlsx` en el directorio compartido. El worker **mantiene la sesión abierta**.
3. **Matchear**: el CRM parsea (datos desde la fila 6, NC separadas) y matchea SOLO contra las facturas de la emisión. El resultado vuelve al worker para continuar la misma sesión.
4. **PDFs**: el worker continúa **en la misma sesión** con los números matcheados (mismo engine v18, secuencial, con reintentos).
5. **Guardar masivo + Drive**: el CRM persiste TODO lo recuperado en lote (ver sección Guardado masivo) y sube los PDFs a la carpeta de Drive configurada, guardando `doc_id`/`url`/`hash` por factura.
6. **Enviar**: selectivo (NO_ENVIA/ENVIA/AUTO), job separado.
7. **Reporte**: contadores + filas REVISAR para resolver a mano.

### Ejecución en segundo plano

- **Job de servidor, no del navegador**: el proceso corre en el backend (worker aparte), la UI solo dispara y observa. Se descartan **modal** (bloquea la pantalla y muere con la pestaña) y **pestaña nueva** (el proceso quedaría viviendo en el cliente).
- La pantalla de la cola muestra: estado del lote, barra de progreso, **consola de actividad en vivo** (el estilo que se validó en el prototipo: login, consulta, descargas, errores) y la tabla de resultados. Actualización por sondeo corto (2-3 s) o SSE.
- El usuario puede navegar a cualquier otra pantalla mientras corre; al volver ve el punto exacto donde quedó.

### Guardado masivo (respuesta técnica)

- **Ni uno a uno ni chunks de 10-20**: 300 inserts individuales son ~300 viajes de red y pierden atomicidad; chunks de 10-20 no aportan nada a la base (solo servirían para refrescar la UI).
- **Propuesta: escrituras multi-fila por fase, cada fase en UNA transacción.** Postgres inserta/actualiza miles de filas en milisegundos (`insert(...).values([fila1, fila2, …])` con Drizzle). Ejemplo: 291 filas de numeración = 1 sentencia multi-fila en 1 transacción. Igual para estados de descarga, archivo y envío.
- El progreso se reporta por fila en la UI (lo pide la vista, no la base) y la reanudación usa los estados ya persistidos.

### Matcher (calibrado con el diario real)

| Nivel | Criterio | Resultado |
|---|---|---|
| 1 · CONTACTO | (contacto normalizado, tipo, moneda, neto ±0,01) con cardinalidad 1:1 | directo. Es la identidad de la sucursal. |
| 2 · RUT | (RUT solo dígitos, tipo, moneda, neto ±0,01) con cardinalidad 1:1, **solo si hay un candidato con el nombre del servicio o el RUT no es compartido** | directo. Respaldo cuando el nombre de Zureo difiere del maestro. |
| 3 · COMENTARIO | grupo dudoso: comentario normalizado (mayúsculas, espacios colapsados) contra el comentario general de nuestra factura | desempata cuando difieren |
| 4 · ORDEN | k filas y k facturas idénticas en todos los criterios | biyección determinista: diario ordenado por `Número` ascendente ↔ orden manual de la Bandeja (o el orden vigente del lote); la UI muestra el grupo para intercambiar |
| — · REVISAR | conteos que no cierran, tipos que no coinciden, netos sin par, RUT compartido con nombre distinto, facturas nuestras sin fila en el diario | revisión manual, nunca matcheo silencioso |

**RUT compartido entre sucursales.** Un mismo contribuyente puede tener varios contactos de facturación con el mismo RUT (TATA MALDONADO, TATA TREINTA Y TRES, TATA): el facturador externo lo permite y `contacto_facturacion` sigue siendo único. `numeracionesCompartidas()` detecta esos RUT y el matcher no acepta un RUT compartido si ningún candidato tiene el nombre del servicio: manda a `REVISAR` en vez de adivinar (ni por RUT, ni por comentario, ni por orden). El importe neto es un filtro duro (comparado en centavos): un comprobante de otro importe nunca se acepta.

Evidencia del diario real: 10 grupos con más de una factura de la misma (contacto, tipo, neto). El caso más duro: **CRISTAL VIEW (SOLANAS), 4 e-Tickets de neto 21.168,68 con comentario idéntico** → solo lo resuelve ORDEN (y como son idénticas, cualquier biyección es correcta; la UI permite reordenar por auditoría). En el resto de los grupos el comentario difiere (certificado, sala, casa, local, OC) y desempata.

**Alcance del matcher:** compara SOLO contra las facturas de la emisión. Las filas del diario que no pertenecen al lote se ignoran (no son `REVISAR`). Únicamente las facturas del lote sin fila en el diario (fallaron o se anularon en Zureo) van a `REVISAR`.

**Notas de crédito** (flujo propio): no matchean facturas nuevas. El comentario trae `ANULA FACTURA A-41118` → se parsea la original y se marca `ANULADA` con referencia a la NC. La NC se descarga y archiva igual (es comprobante fiscal). NC sin número parseable → `REVISAR`.

### Estados del lote

```text
ESPERA (en cola) ──► EN_PROCESO ──► MATCHED ──► DESCARGANDO ──► ARCHIVANDO ──► ENVIANDO ──► CERRADO
                          │
                          ├─ ERROR (worker muerto) → reintentar desde el último paso persistido
                          └─ (REVISAR es transversal: filas que no resuelven en ningún paso)
```

### Modelo de datos propuesto (alineado con el esquema real)

**Ya existe y se REUTILIZA (sin cambios):**

- `documentos` + `drive_carpetas` + `drive_conexiones`: el PDF de cada factura se guarda con la infraestructura Drive actual — `documentos` con `modulo='FACTURACION'`, `entidadTipo='FACTURA'`, `entidadId=factura.id`, `periodo='YYYY-MM'`, `drive_file_id`, `sha256` (dedupe por hash ya resuelto), `version`/`reemplaza_a` y visor con URL firmada. **No hacen falta columnas `doc_id`/`url`/`hash` nuevas**: el "link o id para descargar/visualizar" ES la fila de `documentos`. La carpeta destino usa `drive_carpetas` con `clave='facturacion/YYYY/MM'` (la cuenta/carpeta ya se configuran en Configuración → Google).
- Cifrado `autenticacion/cifrado.ts` (AES-256-GCM con `CORREO_CLAVE`), igual que `google_oauth_configuracion.client_secret_cifrado`, los tokens de Drive/Gmail y las claves SMTP.
- `facturas.serie` (varchar 20) y `facturas.numero` (varchar 40) ya existen y hoy se cargan a mano: la captura los completa.
- `configuracion_facturacion` (fila única, id=1) ya existe con `serie`/`periodo`/`fecha_general`.

**Se agrega (migraciones 0050-0054, Drizzle):**

- `0050_emisiones`: `emisiones` (id serial, `creado_por` → users, `cantidad`, `via` varchar, `creado_en`) + `emision_facturas` (id, `emision_id` FK cascade, `factura_id` FK, `orden` integer). Se crean en **Generar Multifacturación** y fijan el alcance.
- `0051_lotes_captura`: `lotes_captura` (id, `emision_id` FK, `estado` varchar 20 — ESPERA/EN_PROCESO/MATCHED/DESCARGANDO/ARCHIVANDO/ENVIANDO/CERRADO/ERROR—, `fecha_desde` date, `fecha_hasta` date, `diario_archivo` varchar, contadores `total`/`matched`/`revisar`/`ok`, `error` text, `creado_por`, `creado_en`, `actualizado_en`).
- `0052_lote_captura_filas`: `lote_captura_filas` (id, `lote_id` FK cascade, `factura_id` FK nullable —las NC del diario no matchean facturas nuevas—, `serie` varchar 20, `numero` varchar 40, `moneda` varchar 3, `iva` numeric(14,2), `redondeo` numeric(14,2), `tipo_zureo` varchar 40, `tipo_verificado` boolean, `match_tipo` varchar 20 — RUT/CONTACTO/COMENTARIO/ORDEN/REVISAR—, `es_nota_credito` boolean, `factura_anulada_id` FK → facturas, `documento_id` FK → documentos, `estado_descarga` varchar 20, `estado_envio` varchar 20 — NO_ENVIA/PENDIENTE/ENVIADO/FALLIDO—, `error` text, `creado_en`, `actualizado_en`).
- `0053_facturas_emision`: `ESTADOS_FACTURA` gana `EMITIDA` (entre `FACTURADO` y `COBRADO`) y `ANULADA`; columnas nuevas `emitido_en` timestamptz, `emitido_por` varchar 20, `anulada_por_nota` varchar 30 (ej. `A-3486`).
- `0054_configuracion_zureo`: `configuracion_facturacion` gana `zureo_url` varchar 200, `zureo_rut` varchar 30, `zureo_usuario` varchar 120 y `zureo_password_cifrada` text (AES-256-GCM; nunca vuelve al navegador; al worker llega por variables de entorno o archivo 0600).

**El "diccionario" por factura** queda: `{ factura.id, facturas.serie, facturas.numero, documentos.drive_file_id → ver/descargar vía CRM, estado_envio }` — todo en tablas existentes o nuevas, sin inventar estructura.

Reglas: reprocesar el mismo diario no duplica (dedupe por serie+número); el job se reanuda relanzando el worker solo con los números pendientes; un solo worker activo por lote; una captura solo procesa facturas de su emisión y una factura pertenece a una sola captura.

### Worker

- **v1 (propuesta):** el engine Python (v18) se amplía con un modo CLI/headless que ejecuta TODO el ciclo en UNA sesión: `exportar-diario(desde, hasta)` (descarga del `.xlsx` con `expect_download`), luego pausa mientras el backend matchea (el worker llama a la API del CRM o espera un archivo de números) y finalmente `descargar-pdfs(numeros, desde, hasta)` **con el mismo navegador abierto**, sin segundo login. Sin Tkinter. El backend orquesta, pasa credenciales por variables de entorno o JSON 0600 (nunca un Excel con la contraseña en claro) y consume archivos + resumen desde un directorio compartido (volumen Docker).
- El worker corre como contenedor `python:3.12` + playwright + chromium, o como servicio en la VM, separado del backend. Corre como **job de fondo**: la app no espera su final, solo observa el progreso.
- **Port a Node** (Playwright en TS, reutilizando el chromium que ya trae la imagen del backend): se evalúa después de estabilizar la v1. Evita duplicar selectores en dos lenguajes, pero reescribe lógica probada.

### Almacenamiento

- **Drive para la v1**: ya está integrado (cuenta central, carpeta `CRM`, visor con URL firmada, permisos solo vía el CRM) y el costo es cero a esta escala.
- Capa de abstracción `almacenamiento` (`guardar(archivo) → {id, url}`) para poder enchufar **Cloudflare R2** después. R2 verificado (pricing 2026): USD 0,015/GB-mes, egress gratis, free tier 10 GB-mes → 400 PDFs/mes (~60 MB) cuesta USD 0. No justifica hoy el costo de integración.

### Envío selectivo

Regla por factura: `NO_ENVIA` (comprador con RUT: la DGI se la entrega directo), `ENVIA`, o `AUTO` (derivada del tipo de comprobante, p. ej. e-Factura con RUT → no enviar; e-Ticket sin RUT → enviar, con override por servicio/factura). El envío sale por la infraestructura Gmail existente, con el PDF del almacén + adjuntos extra, y se registra en el historial.

### Emulación — lote real del 30/11/2026 (293 filas)

Entrada: el 30/11/2026 la Bandeja genera la **emisión E-001 con 293 facturas**; Zureo las emite el mismo día y E-001 queda en la **cola de captura** (`ESPERA`).

1. **Iniciar (t≈0)**: el usuario abre la pantalla de la cola, pide fechas 30/11 → 30/11 y pulsa **Iniciar proceso**. El job arranca en segundo plano; el usuario se va a Cobranza a seguir trabajando.
2. **Diario (t≈20-40 s)**: el worker abre sesión (único login), Diario de ventas, Consultar, icono de descarga → `Diario de ventas.xlsx`. La consola de actividad lo muestra en vivo.
3. **Matchear (t≈1 min, sesión abierta)**: el CRM parsea 293 filas → 280 normales + 13 NC. El CONTACTO resuelve la mayoría 1:1; las filas cuyo nombre en Zureo difiere del maestro caen al RUT (con neto ±0,01); COMENTARIO desempata los grupos duplicados; CRISTAL VIEW ×4 queda en ORDEN (grupo visible en la UI). Las 13 NC se parsean («ANULA FACTURA A-41118») → originales `ANULADA`. Facturas nuestras sin fila en el diario, o con tipo/neto que no coincide, o con RUT compartido y nombre distinto → REVISAR.
4. **PDFs (t≈15-25 min, MISMA sesión)**: el worker continúa con el navegador abierto y descarga los 293 números → OK, reintentos y relanzamiento de fallidas.
5. **Guardar masivo (t≈2-3 s de base)**: 1 transacción con inserts multi-fila para numeración/estados (291 filas), estados de archivo y envío en fases; PDFs a `CRM/Comprobantes/2026-11` con `doc_id`/`url`/`hash`.
6. **Envío (t≈10 min)**: `AUTO` → e-Factura con RUT `NO_ENVIA` (DGI directo); e-Ticket sin RUT `ENVIA` → cola Gmail con el PDF + adjuntos definidos.
7. **Reporte**: el usuario vuelve a la cola, el lote figura CERRADO con contadores; las filas REVISAR se resuelven una a una (intercambiar orden, corregir tipo, marcar anulada, devolver al Facturador).

**Lote chico (caso de control de alcance):** si la emisión hubiera sido de **5 facturas**, el flujo es idéntico: el diario se consulta con las fechas pedidas, el matcher solo mira esas 5 y las otras filas del día (aunque el diario traiga 293) se ignoran por completo. El reporte cierra sobre las 5.

### Decisiones propuestas (a aprobar)

| # | Tema | Propuesta |
|---|---|---|
| 1 | Origen del diario | El worker lo descarga de Zureo (icono de descarga + `expect_download`), sin exportación manual. |
| 2 | Runtime del worker | Engine Python v18 en modo CLI/headless que hace TODO el ciclo en UNA sesión (diario + PDFs, un solo login); proceso/contenedor aparte; port a Node diferido. |
| 3 | Numeración | `facturas.serie`/`facturas.numero` + estado `EMITIDA`; `IVA` y `Redondeo` en la fila del lote. |
| 4 | Notas de crédito | No matchean facturas nuevas; parseo de «ANULA FACTURA X-N» → original `ANULADA`; la NC se descarga y archiva igual. |
| 5 | Almacenamiento | Drive v1 con capa de abstracción; carpeta destino configurable en Configuración; R2 solo si el volumen lo justifica. |
| 6 | Envío | Regla por factura `NO_ENVIA`/`ENVIA`/`AUTO` por tipo de comprobante con override por servicio. |
| 7 | Alcance | La captura siempre se liga a una emisión de la Bandeja (nueva entidad `emisiones`); solo se procesan sus facturas; las filas del diario ajenas se ignoran. |
| 8 | Acceso | **Pantalla propia** de la cola (ítem nuevo en el menú, p. ej. «Captura de emisión») + botón de acceso desde la Bandeja. Sin modal ni pestaña nueva. |
| 9 | Ejecución | **Job en segundo plano** en el servidor; la app no se bloquea; cerrar la pestaña no corta el proceso; actividad en vivo por sondeo corto o SSE. |
| 10 | Guardado | **Masivo por fase**: inserts/updates multi-fila, una transacción por fase. Ni uno a uno (N viajes, sin atomicidad) ni chunks de 10-20 (innecesarios para la base). El progreso por fila es solo de la UI. |

### Pendientes para cerrar el diseño

1. Aprobar las decisiones de la tabla anterior (bloquea la implementación).
2. Confirmar el selector del icono de descarga del diario en la primera corrida de inspección (las capturas enviadas no se pudieron leer en esta sesión).
3. Definir el estado `ANULADA` en `facturas`, la migración de `emisiones`/`emision_facturas` y la equivalencia de abreviaturas de tipos de comprobante entre Zureo y nuestro catálogo.
4. Pantalla de **Configuración → Facturación** ampliada con los accesos Zureo (URL, RUT, usuario, contraseña cifrada) y la carpeta destino de Drive.
