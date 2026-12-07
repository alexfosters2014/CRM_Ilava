# Plan de implementación — Envío de comprobantes por mail (Fase 2b)

**Estado:** implementado en la rama `Envio-facturas-mail` · **Fecha:** 06/12/2026

El envío de comprobantes hoy corre escondido dentro del job de captura, con asunto fijo y sin control
por cliente. Este plan lo convierte en una fase propia: un mail por servicio y destino, con asunto y
mensaje globales, overrides por fila, estados en vivo y reintento de fallidos.

## Estado de implementación (06/12/2026)

- **Implementado:** migración `0061` (+ `0062` del alias del remitente), esquemas, agrupación por
  servicio + destino, borrador de envío, cola con estados y reintentos, endpoints, componente de envío
  en Captura, chips de destino en Plantillas y switch "Enviar por mail" en Servicios. El remitente es
  configurable por envío con default global y `Reply-To` a la casilla que envía.
- **Verificado:** `svelte-check` sin errores en servidor y cliente, 227 tests del servidor (14 nuevos),
  72 tests del cliente, build de producción de ambos, migración `0061` aplicada sobre PostgreSQL 17
  (62 migraciones) y prueba de integración 6/6 contra base real con Drive y SMTP mockeados.
- **Sin verificar todavía:** un envío real por SMTP/Drive.
- **Prueba de integración:** `npx vitest run --config vitest.integration.config.ts` con `DATABASE_URL`
  apuntando a una base de prueba (el archivo `envio.integra.test.ts` está excluido de `npm test`).
- **Supuesto vigente:** los comprobantes de UTEC son 3 plantillas distintas. Si fueran una plantilla con
  3 líneas, el destino tendría que bajar a la línea.

## Camino rápido

1. Aprobar las decisiones de la sección **Decisiones a confirmar**.
2. Implementar en el orden de **Unidades de trabajo** (cada una es un commit reviewable).
3. Validar con el **Checklist de aceptación** sobre un lote de prueba, antes de producción.

---

## Qué existe hoy (verificado en código)

| Premisa | Estado | Evidencia |
|---|---|---|
| Los archivos de cada factura se marcan para envío | ✅ | `documentos.enviar_por_correo` + toggle en `DocumentosEntidad.svelte` |
| Los archivos manuales nacen sin marcar | ✅ | default `false` en `esquemas/documentos.ts` |
| El PDF de Zureo se marca por defecto | ✅ | `job.ts` archiva con `enviarPorCorreo: true` y `origen: 'CAPTURA'` |
| La plantilla puede decir "no enviar" | ❌ | `plantillas` solo tiene `lleva_adjuntos` |
| El envío masivo con estados existe | ⚠️ Parcial | `servicios/captura/envio.ts`: asunto fijo, sin intentos ni reintento |

### El bug a corregir

`job.ts` marca `NO_ENVIA` cuando `matchTipo === 'RUT'`. Ese valor significa "la numeración del servicio
(maestro) matcheó una fila del diario por RUT", no "el comprobante es e-Factura que va por DGI".
Es un proxy implícito: omite envíos que se querían y envía otros que no, sin control visible.
Se elimina esa regla y la inclusión pasa a depender del flag del servicio.

---

## Alcance

**Entra:** flag de envío por servicio, destino por plantilla, agrupación por servicio + destino,
composer global (asunto/mensaje), overrides por fila, cola con estados, reintentos, faltantes de mail
y de PDF, dedupe, migración y pantalla.

**No entra (para después):** resumen PDF adjunto cuando hay varios comprobantes, envío por Gmail API
(se mantiene SMTP), reintento automático de estados inciertos, envío parcial de grupos incompletos.

---

## Decisiones a confirmar

| # | Decisión | Recomendación | Si se cambia |
|---|---|---|---|
| D1 | UTEC: ¿3 plantillas (3 agrupadores) o 1 plantilla con 3 líneas? | Asumir **3 plantillas** | Si es 1 plantilla, el destino baja a la línea y cambia el modelo |
| D2 | ¿Dónde vive "NO ENVIAR"? | **Servicio** (`envio_factura`) | En plantilla se pueden partir grupos del mismo cliente |
| D3 | Default del cliente | **SIEMPRE** (se envía salvo que se marque NUNCA) | Con AUTO por tipo de comprobante hay que definir eF/eT |
| D4 | Grupo con un PDF faltante | **No se envía**; queda en "Pendientes de resolver" | Enviar los que están y avisar la diferencia |
| D5 | Unidad del lote | **Un lote de envío por lote de captura** | Envíos sueltos por factura agregan otra cola |
| D6 | Ritmo y corte | Secuencial, `ENVIOS_DELAY_MS`, corte por `AUTENTICACION`/`LIMITE` | — |

---

## Modelo de datos (migración `0061_envio_facturas.sql`)

### Cambios en tablas existentes

```sql
-- Cliente: decide si recibe comprobantes por mail.
ALTER TABLE servicios ADD COLUMN envio_factura varchar(20) NOT NULL DEFAULT 'SIEMPRE';
-- CHECK (envio_factura IN ('SIEMPRE','NUNCA'))

-- Destino propio del comprobante (hereda del servicio si es NULL).
ALTER TABLE plantillas ADD COLUMN etiqueta_envio varchar(40);
ALTER TABLE plantillas ADD COLUMN correo_envio text;      -- mails separados por ';'

-- Snapshot al crear la factura (mismo patrón que lleva_adjuntos).
ALTER TABLE facturas ADD COLUMN etiqueta_envio varchar(40);
ALTER TABLE facturas ADD COLUMN correo_envio text;

-- Defaults del composer.
ALTER TABLE configuracion_facturacion ADD COLUMN asunto_envio text;
ALTER TABLE configuracion_facturacion ADD COLUMN mensaje_envio text;
```

### Tablas nuevas

`lotes_envio_facturacion` (uno por lote de captura): `emision_id`, `lote_captura_id`, `cuenta_id`,
`alias_id`, `asunto`, `mensaje`, `estado` (`BORRADOR`/`ENVIANDO`/`CERRADO`), `total`, `creado_por`,
`creado_en`, `iniciado_en`, `finalizado_en`.

`envios_facturacion` (un mail = un servicio + destino):

| Columna | Para qué |
|---|---|
| `lote_envio_id`, `servicio_id` | Pertenencia |
| `destino_hash` | Hash de los mails normalizados y ordenados |
| `etiqueta` | Copia de `etiqueta_envio` para mostrar (`UTEC · MELO`) |
| `destinatarios` jsonb | Destino vigente del envío |
| `destinatarios_base` jsonb | Destino heredado al preparar (permite "volver al servicio") |
| `destinatarios_override` | `true` si se editaron en pantalla |
| `excluida_manual` | Excluido a mano de este lote |
| `asunto`, `mensaje` nullable | Override de la fila; `null` = global |
| `asunto_final`, `mensaje_final` | Snapshot al enviar (auditoría) |
| `estado` | `PENDIENTE`/`CONFECCIONANDO`/`ENVIANDO`/`ENVIADO`/`FALLIDO`/`INCIERTO`/`SIN_MAIL`/`INCOMPLETO`/`OMITIDO` |
| `mensaje_id`, `intentos`, `error`, `error_tipo` | Resultado y reintento |
| — | UNIQUE (`lote_envio_id`, `servicio_id`, `destino_hash`) |

`envios_facturacion_comprobantes`: `envio_id`, `factura_id`, `serie`, `numero`, `documento_id`,
`incluida` (bool), `motivo_omision`. UNIQUE (`envio_id`, `factura_id`). Permite auditar qué viajó
en cada mail y detectar duplicados contra envíos `ENVIADO` de otros lotes.

`envios_facturacion_adjuntos`: `envio_id`, `documento_id`, `nombre`, `mime`, `bytes`.
Congela los archivos que viajan: el PDF capturado de cada comprobante y los manuales marcados
(`documentos.enviar_por_correo`). UNIQUE (`envio_id`, `documento_id`).

### Cambio de semántica en `lote_captura_filas`

`estado_envio` hoy mezcla transporte e inclusión. Se reemplaza por:

```sql
ALTER TABLE lote_captura_filas ADD COLUMN envio_id integer;   -- FK a envios_facturacion
ALTER TABLE lote_captura_filas ADD COLUMN incluida_envio boolean NOT NULL DEFAULT true;
-- backfill: NO_ENVIA -> incluida=false; el resto -> incluida=true
-- DROP COLUMN estado_envio
```

Antes de aplicarlo en producción: `SELECT estado_envio, count(*) FROM lote_captura_filas GROUP BY 1;`
Si no hay filas (la captura no se usó), el cambio es trivial.

### Reglas de negocio

1. **Agrupación:** `servicioId + destino efectivo` (mails normalizados y ordenados). Dos plantillas del
   mismo servicio con el mismo mail se juntan; con mails distintos, se separan.
2. **Destino efectivo:** `factura.correo_envio` → `servicios_emails` con uso `FACTURACION`/`COMPARTIDO`.
3. **Inclusión:** si `servicio.envio_factura = 'NUNCA'` → grupo `OMITIDO` (aparece en "No se envían").
   Notas de crédito sin factura original → `incluida = false` con motivo.
4. **Incompleto:** si algún comprobante incluido no tiene PDF archivado → grupo `INCOMPLETO`, no se envía.
5. **Dedupe:** un comprobante ya `ENVIADO` no se vuelve a enviar aunque se cree otro lote.
6. **Incierto:** un grupo que quedó `ENVIANDO` por reinicio pasa a `INCIERTO`; no se reintenta solo.

---

## Remitente global y por envío (implementado)

- El remitente se compone de **cuenta SMTP + alias opcional**. La cuenta autentica; el alias es el
  `From` visible. Las respuestas van a la **casilla que autenticó** (`Reply-To`).
- Default **global** en Configuración → Facturación (`correo_cuenta_id` + `correo_alias_id`).
- En la pantalla de envío, el selector **“Enviar desde”** lista las cuentas y alias activos; el cambio
  vale solo para ese lote y queda congelado en él.
- Dos identidades pueden compartir el mismo `From` (por ejemplo `finanzas@`) si están en cuentas
  distintas: se distinguen por `cuentaId + aliasId`, nunca por el email.

## Backend

### Servicios nuevos (`servidor/src/lib/server/servicios/envio-facturas/`)

- `agrupar.ts` — puro: facturas + destinos → grupos. Tests unitarios.
- `preparar.ts` — crea el lote (`BORRADOR`) y los grupos con snapshot de destinatarios.
- `enviar.ts` — por grupo: `CONFECCIONANDO` (bajar adjuntos de Drive y validar) → `ENVIANDO` (SMTP) →
  `ENVIADO`/`FALLIDO`, con clasificación de errores e `intentos`.
- `cola.ts` — claim atómico con `FOR UPDATE SKIP LOCKED`, reanudación al reiniciar, delay y corte,
  reutilizando el patrón de `repositorios/cola-envios.ts`.
- `preflight.ts` — `verificarCuentaCorreo` antes de encolar.

### Cambios

- `servicios/captura/job.ts`: se elimina `procesarEnvios` y la regla `matchTipo === 'RUT'`. Al cerrar el
  lote archiva los PDFs y crea el borrador de envío con los defaults de configuración.
- `hooks.server.ts`: arranca la cola de envío de facturas junto a la de cobranza.
- `crearDesdePlantillas` (`repositorios/facturas.ts`): sumar `etiqueta_envio` y `correo_envio` al
  `select` y al `insert` (regla de los tres lugares).

### API

| Método y ruta | Uso |
|---|---|
| `GET /api/captura/lotes/:id/envio` | Borrador: grupos, estados, contadores |
| `POST /api/captura/lotes/:id/envio/preparar` | Valida y crea/recalcula el borrador |
| `PATCH /api/envios-facturacion/:id` | Override de asunto, mensaje o destinatarios |
| `POST /api/envios-facturacion/:id/reintentar` | Reintento individual |
| `POST /api/envios-facturacion/lote/:id/enviar` | Encola todo lo pendiente |
| `POST /api/envios-facturacion/lote/:id/reintentar-fallidos` | Reintento masivo |

Los mails faltantes se agregan con los endpoints existentes de `servicios_emails` (uso `FACTURACION`).

---

## Frontend

Componente nuevo `cliente/src/lib/componentes/EnvioComprobantes.svelte`, embebido en Captura cuando el
lote está `CERRADO`. El prototipo local `PROTOTIPO-ENVIO-FACTURAS.html` (no versionado) define la UX.

- **Composer global:** asunto, mensaje con variables (reutiliza `servicios/variables.ts`), cuenta SMTP,
  CC/CCO opcional. Prefilleado desde `configuracion_facturacion`.
- **Tabla agrupada:** `✓ · Cliente · Comp. · Mail · Asunto/Mensaje · Estado · Ver/Editar Mail`.
  - Badges de Mail: `Servicio` / `Plantilla` / `Editado` / `Sin mail`.
  - Badge Asunto/Mensaje: `Global` / `Editado`; el contador de filas editadas en la cabecera.
  - Avisos: `Envío dividido` (servicio con más de un destino) y `Sin destino propio`.
- **Ver/Editar Mail:** vista previa del mail con botón **Editar**; permite cambiar destinatarios, asunto
  y mensaje. Al guardar, solo se marca `Editado` lo que difiere del global. Reset: "Volver a asunto y
  mensaje globales" / "Volver a la plantilla".
- **Pendientes de resolver:** `SIN_MAIL` (agregar mail al servicio) e `INCOMPLETO` (resolver PDF y
  reencolar); no frenan al resto.
- **No se envían:** servicios `NUNCA`, con sus comprobantes.
- **En vivo:** polling de 2,5 s (mismo patrón que Captura) mientras el lote está `ENVIANDO`.

Además: chips de `etiqueta_envio` y `correo_envio` en Plantillas, y el toggle "Enviar factura por mail"
en Servicios.

---

## Migración y despliegue

1. Revisar el `SELECT` de `estado_envio` en producción.
2. Aplicar `0061` (aditiva, salvo el reemplazo de `estado_envio`).
3. Backfill: `servicios.envio_factura = 'SIEMPRE'`; copiar `etiqueta_envio`/`correo_envio` a las facturas
   vivas desde su plantilla.
4. Desplegar backend y frontend juntos; la cola arranca en `hooks.server.ts`.
5. Primera corrida controlada: un lote de prueba, revisar la lista antes de enviar.

**Atención:** al corregir la regla del RUT, facturas que antes se omitían pasarán a enviarse. Por eso el
paso de revisión previa es obligatorio y conviene auditar los últimos lotes capturados.

---

## Pruebas

- **Unitarias (vitest):** agrupación por servicio + destino; herencia y override; inclusión por `NUNCA`;
  NC sin original; dedupe; máquina de estados; clasificación de errores SMTP.
- **Integración:** preparar → enviar con Drive y SMTP simulados; reintento individual y masivo;
  reanudación tras reinicio (`ENVIANDO` → `INCIERTO`); grupo `SIN_MAIL` e `INCOMPLETO`.
- **Manual:** el flujo del prototipo sobre un lote real de 5–10 comprobantes.

---

## Unidades de trabajo (commits)

| # | Commit | Contenido | Líneas aprox. |
|---|---|---|---|
| 1 | `feat(facturacion): flag de envío por servicio y destino por plantilla` | Migración, esquemas, snapshot en `crearDesdePlantillas`, chips en Plantillas, toggle en Servicios, tests | ~220 |
| 2 | `feat(captura): agrupar comprobantes por servicio y destino` | `agrupar.ts` puro + tests | ~160 |
| 3 | `feat(captura): cola de envío con estados y reintentos` | Repositorio, `enviar.ts`, `cola.ts`, API, tests; quita el envío inline y la regla RUT | ~380 |
| 4 | `feat(captura): composer y tabla de envíos` | Componente UI, endpoints consumidos, polling | ~380 |
| 5 | `docs(captura): plan y decisiones de envío` | Este documento + nota en `SEGUIMIENTOS-DECISIONES.md` | ~200 |

Cada unidad deja el repo funcionando y es candidata a PR encadenado si el total supera las 400 líneas.

---

## Riesgos y mitigaciones

| Riesgo | Mitigación |
|---|---|
| Envío duplicado por corte entre SMTP y el update | `ENVIANDO` huérfano → `INCIERTO`, no reintento automático |
| Cambio de comportamiento de la regla RUT | Revisión previa obligatoria + auditar lotes anteriores |
| Mail del servicio mal cargado | Vista previa por fila y badge de origen del destino |
| Adjuntos pesados o muchos PDFs | Tamaño visible en el detalle; límite de proveedor como error clasificado |
| Regresión en `lote_captura_filas` | Migración con backfill y verificación previa de datos |

---

## Checklist de aceptación

- [ ] Un servicio con 5 comprobantes y un destino genera **un solo** mail con los 5 adjuntos.
- [ ] UTEC con 3 destinos genera **3 mails** con su etiqueta, y el comprobante sin destino propio avisa.
- [ ] Un servicio `NUNCA` no envía y aparece en "No se envían".
- [ ] Editar asunto y mensaje de una fila la marca `Editado`; guardar sin cambios la deja `Global`.
- [ ] Un grupo sin mail o sin PDF queda pendiente y no frena al resto.
- [ ] Los estados avanzan en vivo y el fallido se puede reintentar.
- [ ] Un comprobante ya enviado no se reenvía al crear otro lote.
- [ ] No queda ninguna referencia a `matchTipo === 'RUT'` para decidir envíos.

---

## Próximo paso

Aprobar o marcar cambios en **Decisiones a confirmar**. Con eso se arranca por la unidad 1
(migración + flags), que es la única que bloquea al resto.
