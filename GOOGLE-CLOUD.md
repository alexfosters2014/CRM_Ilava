# Google Cloud: habilitar Gmail API y Google Drive API

Guía única para configurar OAuth 2.0 desde cero. Sirve para **Gmail**
(seguimientos y tickets) y **Google Drive** (documentos de facturas y
comprobantes).

> **Respuesta corta:** sí, la URL de redireccionamiento es obligatoria en Google
> Cloud. Tiene que coincidir **exactamente** con la que usa el CRM: mismo
> protocolo, host, puerto, ruta y mayúsculas. Google no acepta comodines.
> `localhost` y `127.0.0.1` son destinos distintos.
>
> **No pegues la redirect URI en “Dominio autorizado”.** Ese campo es para el
> dominio raíz de producción y no acepta puerto, path, protocolo ni una IP. La
> redirect va en **Credenciales → tu cliente OAuth → URIs de redireccionamiento
> autorizados**.

## 1. Qué redirect URI registrar

Con los contenedores de producción de este repo, el CRM se abre en
`http://127.0.0.1:4173`. Entonces las dos URIs que hay que registrar hoy son:

| Servicio | Redirect URI exacta |
|---|---|
| Gmail | `http://127.0.0.1:4173/api/gmail/oauth/callback` |
| Google Drive | `http://127.0.0.1:4173/api/drive/oauth/callback` |

Si abrís el CRM con otro host o puerto, registrá también esas variantes y
cambiá la variable de entorno correspondiente:

| Entorno | Gmail | Google Drive |
|---|---|---|
| Contenedores en `127.0.0.1:4173` | `http://127.0.0.1:4173/api/gmail/oauth/callback` | `http://127.0.0.1:4173/api/drive/oauth/callback` |
| Contenedores en `localhost:4173` | `http://localhost:4173/api/gmail/oauth/callback` | `http://localhost:4173/api/drive/oauth/callback` |
| Vite en `localhost:5173` | `http://localhost:5173/api/gmail/oauth/callback` | `http://localhost:5173/api/drive/oauth/callback` |
| Producción | `https://crm.tudominio.com/api/gmail/oauth/callback` | `https://crm.tudominio.com/api/drive/oauth/callback` |

Reglas importantes:

- La URL de redirección va al **frontend** (4173/5173/dominio), no a la API
  `8080`. El proxy de SvelteKit reenvía `/api/*` y mantiene la cookie de sesión
  en el mismo origen.
- Si abrís el CRM en `localhost` pero la redirect está en `127.0.0.1`, Google
  vuelve a `127.0.0.1` y el navegador no manda la cookie de sesión de
  `localhost`: el callback falla. Usá siempre el mismo host para abrir el CRM y
  para configurar la redirect.
- En producción la redirect debe ser **HTTPS**. En desarrollo, `http://` con
  loopback (`localhost`/`127.0.0.1`) está permitido.
- Podés cargar varias redirect URIs en el mismo cliente OAuth. Es lo recomendado
  para no duplicar clientes entre desarrollo y producción.

### Dominios autorizados vs redirect URIs

No son lo mismo, y Google los pide en lugares distintos:

- **Dominios autorizados** (pantalla de consentimiento): solo se usan si la app
  es **Externa**. Ahí va el dominio raíz, sin protocolo ni path: en producción,
  `tudominio.com`. Si la app es **Interna** de Workspace, no hace falta cargar
  ninguno. En desarrollo **no se agrega nada**: `localhost` y `127.0.0.1` no son
  dominios autorizables; Google los permite como redirect de loopback.
- **URIs de redireccionamiento autorizadas** (cliente OAuth): las URLs exactas
  de la tabla anterior. Acá sí van `http://127.0.0.1:4173`,
  `http://localhost:5173` y `https://crm.tudominio.com` con su path.
- **Orígenes de JavaScript autorizados** (cliente OAuth): **no se usan** en este
  flujo, porque el OAuth lo hace el servidor. No hace falta cargarlos.
- **`TRUSTED_ORIGINS`** (variable del backend): no es de Google. Es la lista de
  orígenes que Better Auth acepta para el navegador.

Resumen por entorno:

| Entorno | App / `BETTER_AUTH_URL` | `TRUSTED_ORIGINS` | Dominio autorizado en Google |
|---|---|---|---|
| Contenedores (actual) | `http://127.0.0.1:4173` | `http://localhost:4173,http://127.0.0.1:4173` | ninguno |
| Vite en host | `http://localhost:5173` | `http://localhost:5173,http://127.0.0.1:5173` | ninguno |
| Producción | `https://crm.tudominio.com` | `https://crm.tudominio.com` | `tudominio.com` (solo app Externa; Interna no lo pide) |

En producción, si también abrís el CRM por `https://www.tudominio.com`, agregá
ese origen a `PUBLIC_ORIGIN_TRUSTED` y su redirect URI al cliente OAuth. No
mezcles hosts distintos para el login y el callback.

### De dónde sale cada URI en el CRM

- Gmail: `GMAIL_REDIRECT_URI`; si falta,
  `<BETTER_AUTH_URL>/api/gmail/oauth/callback`.
- Drive: `GOOGLE_DRIVE_REDIRECT_URI`; si falta,
  `<BETTER_AUTH_URL>/api/drive/oauth/callback`.
- En los contenedores de producción, `BETTER_AUTH_URL` se toma de
  `PUBLIC_ORIGIN`. Si no se define, el compose usa `http://127.0.0.1:4173`.
- En el modo host (`npm run dev`), `BETTER_AUTH_URL` sale de `servidor/.env`.
  Ese archivo trae `http://localhost:5173`, pero **hoy `GMAIL_REDIRECT_URI`
  apunta a `127.0.0.1:4173`**. Si vas a usar Vite en 5173, cambiá también
  `GMAIL_REDIRECT_URI` a `http://localhost:5173/api/gmail/oauth/callback` y
  registrá esa URI en Google Cloud.

## 2. Crear el proyecto y habilitar las APIs

1. Entrar a <https://console.cloud.google.com/> con la cuenta administradora.
2. Crear un proyecto nuevo (por ejemplo `facturapro-crm`) o elegir uno
   existente.
3. Ir a **APIs y servicios → Biblioteca** y habilitar:
   - **Gmail API**
   - **Google Drive API**
   - Opcional: **Cloud Pub/Sub API** solo si vas a usar notificaciones push de
     Gmail. El sondeo funciona sin Pub/Sub.
4. Verificar que las APIs queden habilitadas **en el mismo proyecto** donde vas
   a crear el cliente OAuth.

No hace falta habilitar Google Docs API, Google Sheets API ni Google People
API para el funcionamiento actual.

## 3. Configurar la pantalla de consentimiento

En la consola nueva esto puede aparecer como **Google Auth Platform**; en la
consola anterior, como **Pantalla de consentimiento OAuth**. Los pasos son los
mismos:

1. Definir **tipo de usuario**:
   - **Interno**: recomendado si el CRM es solo para usuarios del mismo
     Workspace. No requiere verificación pública de Google y permite usar
     scopes restringidos dentro de la organización.
   - **Externo**: necesario si usás cuentas Gmail personales o de otra
     organización. En modo **Testing** hay que agregar usuarios de prueba y los
     refresh tokens vencen a los 7 días. Para producción hay que publicar y,
     con scopes restringidos, pasar la verificación de Google.
2. Completar nombre de la app, correo de asistencia y datos de contacto.
3. Si la app es Externa y va a producción, agregar el dominio del CRM en
   **Dominios autorizados**.
4. En **Acceso a datos / Scopes**, agregar:

   ```text
   https://www.googleapis.com/auth/gmail.send
   https://www.googleapis.com/auth/gmail.readonly
   https://www.googleapis.com/auth/drive
   openid
   email
   profile
   ```

   `gmail.send`, `gmail.readonly` y `drive` son scopes restringidos. Para una
   app **Interna** de Workspace no requieren la verificación pública. Para una
   app **Externa** publicada, sí.

## 4. Crear el cliente OAuth

1. Ir a **Credenciales → Crear credenciales → ID de cliente de OAuth** (o
   **Clientes → Crear cliente** en Google Auth Platform).
2. Tipo de aplicación: **Aplicación web**.
3. Nombre: por ejemplo `CRM FacturaPro`.
4. En **URIs de redireccionamiento autorizados**, agregar las dos URIs de la
   tabla del punto 1 (Gmail y Drive) para cada entorno que uses.
5. **No hace falta** cargar “Orígenes de JavaScript autorizados” para este
   flujo: el CRM hace OAuth del lado del servidor. Ese campo es para SDKs de
   navegador.
6. Guardar y copiar **Client ID** y **Client secret**.

El mismo cliente OAuth sirve para Gmail y Drive. No es necesario crear dos. Si
querés separarlos, el CRM permite credenciales específicas de Drive; si no las
definís, reutiliza las de Gmail.

## 4.1 Guardar las credenciales desde el CRM

Un ADMIN puede guardar el Client ID y el Client secret desde
**Configuración → Google**, sin editar el `.env`:

- El **Client ID** se guarda tal cual; el **Client secret** se cifra con
  AES-256-GCM usando `CORREO_CLAVE`.
- El secret **nunca se vuelve a mostrar**: el formulario solo informa si ya hay
  uno guardado. Para reemplazarlo, se escribe uno nuevo.
- Si hay credenciales guardadas en la base, tienen prioridad sobre
  `GMAIL_CLIENT_ID/SECRET` y `GOOGLE_OAUTH_CLIENT_ID/SECRET`.
- La misma pantalla muestra las dos redirect URIs exactas para copiar en Google
  Cloud.
- Si cambiás de cliente OAuth, las cuentas de Gmail y Drive ya conectadas piden
  reconexión: sus tokens pertenecen al cliente anterior.
- No hace falta reiniciar el backend al guardar: el CRM actualiza su cache en
  memoria.

`CORREO_CLAVE` sigue siendo obligatoria: es la clave maestra que cifra el
secret y los tokens.

## 5. Variables de entorno

Si guardaste las credenciales desde **Configuración → Google**, esta sección es
opcional; la base tiene prioridad. Si no hay fila guardada, se usan estas
variables.

En `servidor/.env` (desarrollo y contenedores):

```env
GMAIL_CLIENT_ID=xxxxx.apps.googleusercontent.com
GMAIL_CLIENT_SECRET=xxxxx
GMAIL_REDIRECT_URI=http://127.0.0.1:4173/api/gmail/oauth/callback

# Opcionales. Si no se definen, Drive reutiliza las credenciales de Gmail.
# GOOGLE_OAUTH_CLIENT_ID=xxxxx.apps.googleusercontent.com
# GOOGLE_OAUTH_CLIENT_SECRET=xxxxx
# GOOGLE_DRIVE_REDIRECT_URI=http://127.0.0.1:4173/api/drive/oauth/callback
```

`CORREO_CLAVE` sigue siendo obligatoria: cifra los tokens OAuth y las claves
SMTP con AES-256-GCM.

Para producción, en el entorno del compose:

```env
PUBLIC_ORIGIN=https://crm.tudominio.com
PUBLIC_ORIGIN_TRUSTED=https://crm.tudominio.com
```

`PUBLIC_ORIGIN` se pasa al backend como `BETTER_AUTH_URL`; de ahí sale la
redirect por defecto de Drive y la URL pública que usa Google Docs Viewer.

Después de cambiar variables, **recrear** el backend (no alcanza con un
`restart` si cambió el archivo de entorno):

```powershell
cd infra
docker compose --env-file ../servidor/.env -f compose-backend.yml up -d --force-recreate backend
```

En desarrollo con Vite (`npm run dev`), reiniciar el proceso del servidor.

## 6. Conectar desde el CRM

1. Entrar con un usuario ADMIN.
2. **Configuración → Correo → Conectar Gmail**:
   - Autorizar la casilla.
   - Google muestra el selector de cuentas (`prompt=select_account`), así se
     pueden conectar varias casillas.
3. **Configuración → Documentos → Conectar Google Drive**:
   - Autorizar la cuenta que va a guardar los documentos.
   - El CRM crea la carpeta `CRM` en el My Drive si no existe.
   - Solo puede haber una conexión de Drive activa a la vez.

Si el botón de conexión no aparece o falla, revisar que `GMAIL_CLIENT_ID` y
`GMAIL_CLIENT_SECRET` estén cargados y que el backend se haya recreado.

## 7. Alias de Gmail (después de OAuth)

Esto **no** se configura en Google Cloud; se configura en Gmail:

1. Entrar a la casilla dueña del alias.
2. **Configuración → Cuentas e importación → Enviar como → Añadir otra
   dirección de correo**.
3. Verificar la dirección.
4. En el CRM, **Configuración → Correo → Alias y remitentes**, sincronizar el
   buzón y asignar qué usuarios pueden usar cada identidad.

El CRM solo lee `sendAs.list` con `gmail.readonly`; no modifica la
configuración de Gmail ni necesita `gmail.settings.basic`.

## 8. Errores típicos

| Error | Causa probable | Solución |
|---|---|---|
| `redirect_uri_mismatch` | La URI de Google Cloud no coincide exacto con la que envía el CRM | Copiar la URI desde la barra del navegador/consola y comparar protocolo, host, puerto y ruta. Registrar también `localhost` y `127.0.0.1` si usás ambos. |
| `invalid_client` | Client ID/secret de otro proyecto o mal copiados | Revisar que las credenciales sean del mismo proyecto donde habilitaste las APIs. |
| `access_denied` | Usuario no autorizado en app Externa/Testing, consentimiento incompleto o admin de Workspace bloqueó la app | Agregar el usuario como test user o publicar la app; revisar políticas de Workspace. |
| `invalid_scope` / `insufficientPermissions` | Falta un scope o la API no está habilitada | Agregar los scopes en la pantalla de consentimiento y habilitar Gmail API/Drive API. |
| `invalid_grant` o tokens que dejan de funcionar | App Externa en Testing (7 días) o acceso revocado | Volver a conectar; para producción, publicar/verificar la app. |
| Drive responde 403 por scope restringido | App Externa sin verificación | Usar app Interna de Workspace o completar la verificación de Google. |
| El callback vuelve a otro host y falla la sesión | `GMAIL_REDIRECT_URI`/`PUBLIC_ORIGIN` no coinciden con el host usado para abrir el CRM | Usar el mismo host en navegador, redirect y variables de entorno. |
| “Abrir en Google” falla | `PUBLIC_ORIGIN` es local o Cloudflare Access bloquea a Google | Configurar dominio público y bypass de `/api/publico/documentos/*`; ver `GOOGLE-DRIVE.md`. |

## 9. Checklist

- [ ] Proyecto de Google Cloud creado.
- [ ] Gmail API habilitada.
- [ ] Google Drive API habilitada.
- [ ] Pantalla de consentimiento configurada (Interna para Workspace).
- [ ] Scopes de Gmail, Drive, `openid`, `email` y `profile` declarados.
- [ ] Cliente OAuth de tipo **Aplicación web** creado.
- [ ] Redirect de Gmail registrada y copiada a `GMAIL_REDIRECT_URI`.
- [ ] Redirect de Drive registrada y copiada a `GOOGLE_DRIVE_REDIRECT_URI` (o
      `BETTER_AUTH_URL` correcto).
- [ ] `GMAIL_CLIENT_ID`, `GMAIL_CLIENT_SECRET` y `CORREO_CLAVE` cargados.
- [ ] Backend recreado después de cambiar variables.
- [ ] Gmail conectado desde Configuración → Correo.
- [ ] Drive conectado desde Configuración → Documentos.
- [ ] Alias de Gmail configurados como “Enviar como” y sincronizados en el CRM.

## Referencias

- `GMAIL-API.md`: arquitectura, envío, recepción, Pub/Sub y alias.
- `GOOGLE-DRIVE.md`: conexión de Drive, carpetas, documentos y Google Docs
  Viewer.
- `servidor/.env.example`: variables disponibles.
