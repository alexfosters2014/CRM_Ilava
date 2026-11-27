# Documentos en Google Drive

**Estado:** backend y UI implementados con OAuth. Falta la prueba real contra una
cuenta de Google.

> **Configuración desde cero:** seguir `GOOGLE-CLOUD.md`. Ahí están los pasos
> para habilitar Drive API, configurar la pantalla de consentimiento y registrar
> las redirect URIs exactas. Esta guía explica el flujo de documentos y carpetas.

Los documentos (PDF, Excel, Word e imágenes) de facturas y comprobantes se
guardan en la carpeta **`CRM`** del My
Drive de la cuenta de Google que autoriza el CRM. Si la carpeta no existe, la
app la crea. Todas las subidas, vistas y descargas pasan por la API del CRM: los
usuarios nunca entran directo a Drive.

## Cómo funciona

1. Un ADMIN entra a **Configuración → Documentos** y toca **Conectar Google
   Drive**.
2. Google pide elegir una cuenta y aceptar los permisos (`drive`, `openid`,
   `email`).
3. El CRM busca la carpeta `CRM` en la raíz del My Drive de esa cuenta.
4. Si no existe, la crea con `appProperties: { crm_root: true }`.
5. Guarda la conexión y usa esa carpeta como raíz para `Facturacion`,
   `Cobranza`, `OrdenesCompra` y `Reportes`.

No hay service account, no se pega ningún JSON y no hace falta una unidad
compartida. La cuenta que autoriza es la dueña del espacio.

## Configuración en Google Cloud

Se puede reutilizar el mismo proyecto y el mismo cliente OAuth de Gmail.

1. Habilitar **Google Drive API** en el proyecto.
2. En la pantalla de consentimiento OAuth (tipo **Interno** para Workspace),
   agregar los scopes:
   - `https://www.googleapis.com/auth/drive`
   - `openid`
   - `email`
3. En el cliente OAuth de tipo **Aplicación web**, agregar los redirect URI:
   - `http://127.0.0.1:4173/api/drive/oauth/callback` (contenedores de este repo)
   - `http://localhost:5173/api/drive/oauth/callback` (Vite en desarrollo)
   - `https://<dominio>/api/drive/oauth/callback` (producción)
   - Si abrís el CRM con `localhost:4173`, registrá también
     `http://localhost:4173/api/drive/oauth/callback`.
4. Si el proyecto es de otra organización o la app es externa, el scope `drive`
   es restringido y puede requerir verificación de Google. Para el caso interno
   del Workspace no hace falta.

Las credenciales también se pueden guardar desde **Configuración → Google**;
en ese caso la base tiene prioridad sobre el entorno.

Variables opcionales (si no se definen, se reutilizan las de Gmail):

```env
# GOOGLE_OAUTH_CLIENT_ID=tu-client-id.apps.googleusercontent.com
# GOOGLE_OAUTH_CLIENT_SECRET=tu-client-secret
# Debe coincidir exacto con Google Cloud. Default: <BETTER_AUTH_URL>/api/drive/oauth/callback
# GOOGLE_DRIVE_REDIRECT_URI=http://127.0.0.1:4173/api/drive/oauth/callback
```

## Qué cuenta usar

- Ideal: una cuenta de Workspace **dedicada** al CRM, con cuota suficiente.
- Los archivos quedan en el My Drive de esa cuenta, no en una unidad compartida.
- Si la cuenta se desactiva o se le revoca el acceso, el CRM pierde los tokens y
  hay que reconectar o transferir los archivos.
- Se puede usar una cuenta distinta de la de Gmail. El panel pide elegir cuenta
  cada vez (`prompt=select_account consent`).

## Estructura de carpetas

La app crea la estructura sola y cachea cada `drive_folder_id` en
`drive_carpetas`. Los nombres son solo para humanos; la app nunca resuelve una
carpeta por nombre.

```text
CRM/                              <- carpeta creada en el My Drive
├── Facturacion/
│   └── 2026/11/
├── Cobranza/
│   └── 2026/11/
├── OrdenesCompra/                <- cuando exista el módulo
│   └── 2026/11/
└── Reportes/
    └── <codigo-servicio>/2026/11/
```

Cada archivo se sube con nombre seguro, se calcula su SHA-256 y se guarda la
metadata en `documentos`. Repetir la misma subida devuelve el documento
existente.

## Flujos

### Subir

- Desde el modal de una factura: **Documentos → Subir archivo**.
- Acepta PDF, Excel (`.xlsx`/`.xls`), Word (`.docx`/`.doc`) e imágenes
  (JPEG/PNG/WebP/GIF), hasta **20 MB**.
- Valida extensión, MIME y firma del archivo (PDF, ZIP de Office, OLE, imágenes).
- Queda ligado a `FACTURACION` + `FACTURA` + ID de la factura.
- El backend resuelve la carpeta, sube el archivo y recién entonces registra la
  metadata. Si el registro falla, borra el archivo recién subido.

### Ver y descargar

- **Ver** abre un visor inline para PDF e imágenes.
- Excel y Word no tienen vista previa: se descargan.
- **Descargar** usa el mismo endpoint con `?descargar=1` (attachment).
- El backend pide el archivo a Drive con el access token de la conexión y lo
  devuelve con la sesión del CRM.

### Abrir en Google

- **Abrir en Google** está disponible para PDF, Excel y Word.
- El CRM pide `GET /api/documentos/:id/google` y devuelve la URL de
  `docs.google.com/viewer` en una pestaña nueva.
- Google descarga el archivo desde
  `/api/publico/documentos/:id/archivo/:nombre?token=...`: una URL firmada con
  HMAC que vence a los **10 minutos**.
- **No se comparte el archivo en Drive** ni se tocan sus permisos. La cuenta
  conectada sigue siendo la única con acceso permanente.
- La URL es una *capability URL*: quien la tenga durante esos minutos puede ver
  el archivo. No la pegues en lugares públicos.
- Google tiene que poder llegar a esa URL. En local (`127.0.0.1`) no funciona:
  usá el dominio público o un túnel.
- La URL se arma con `PUBLIC_ORIGIN` (que el compose pasa como
  `BETTER_AUTH_URL`). Configuralo con el dominio público real; si queda en
  `localhost`/`127.0.0.1`, el CRM rechaza la apertura con un error claro.
- Si el dominio está detrás de **Cloudflare Access**, dejá un bypass para
  `/api/publico/documentos/*`. Si no, Google recibe el login y el visor falla.

### Eliminar

- Baja lógica: deja de mostrarse en el CRM.
- El archivo sigue en Drive para conservar el historial.
- Solo el autor o un ADMIN pueden eliminarlo.

## API

| Método | Ruta | Uso |
|---|---|---|
| `GET` | `/api/drive/oauth/iniciar` | Inicia el consentimiento (ADMIN) |
| `GET` | `/api/drive/oauth/callback` | Vuelve Google, crea `CRM` y guarda la conexión |
| `GET` | `/api/configuracion/drive` | Lista conexiones sin tokens |
| `PATCH` | `/api/configuracion/drive/:id` | Nombre o activo |
| `POST` | `/api/configuracion/drive/:id/verificar` | Verifica la carpeta raíz |
| `POST` | `/api/documentos` | Subir archivo multipart |
| `GET` | `/api/documentos?modulo=&entidadTipo=&entidadId=` | Listar documentos activos |
| `GET` | `/api/documentos/:id/archivo` | Ver inline o descargar con `?descargar=1` |
| `GET` | `/api/documentos/:id/google` | URL firmada + visor de Google (PDF/Word/Excel) |
| `GET` | `/api/publico/documentos/:id/archivo/:nombre?token=` | Archivo para Google; sin sesión, token obligatorio |
| `DELETE` | `/api/documentos/:id` | Baja lógica |

Los permisos se validan por módulo: Facturación exige `multifacturador`,
Cobranza exige `cobranza`. La conexión de Drive es solo para ADMIN.

## Tablas

- `drive_conexiones`: email de la cuenta, tokens cifrados, carpeta raíz y estado.
  `shared_drive_id` queda nullable para una futura unidad compartida.
- `drive_carpetas`: caché de carpetas por conexión y clave lógica.
- `documentos`: metadata, entidad, hash, versión y estado.

Los tokens se cifran con AES-256-GCM usando `CORREO_CLAVE`, igual que los tokens
de Gmail y las claves SMTP. Nunca se devuelven al navegador.

## Operación

- **Una sola conexión activa:** conectar una cuenta nueva desactiva las demás.
- **Reconectar:** si Google revoca el acceso o la cuenta se desactiva, el panel
  muestra el error y el botón **Reconectar** vuelve a pedir consentimiento.
- **Cuota:** los archivos consumen la cuota del My Drive de la cuenta, no el
  almacenamiento pooled de la organización.
- **Backup:** Drive no es un backup. Si las facturas son registro legal, hay que
  exportarlas o copiarlas a otro destino según la retención.
- **Revocación:** se puede quitar el acceso desde la cuenta de Google
  (`Seguridad → Acceso de terceros`) o desactivando la conexión en el CRM.

## Verificación manual

1. Configurar el cliente OAuth y el redirect en Google Cloud.
2. En el CRM, **Configuración → Documentos → Conectar Google Drive**.
3. Aceptar los permisos con la cuenta elegida.
4. Verificar que exista `CRM` en la raíz del My Drive.
5. Abrir una factura existente y subir un PDF, una imagen y un Excel.
6. Ver PDF/imagen en el visor y descargar el Excel.
7. Desde un dominio público, usar **Abrir en Google** con PDF, Excel y Word:
   debe abrir una pestaña nueva con el visor de Google.
8. Probar el enlace público sin token o con el token vencido: `404`.
9. Subir el mismo archivo de nuevo: debe devolver el mismo documento.
10. Subir un archivo con formato no permitido: `400 ARCHIVO_INVALIDO`.
11. Subir uno de más de 20 MB: `413`.
12. Eliminar el documento: desaparece del CRM y sigue en Drive.
