# Documentos en Google Drive

**Estado:** backend y UI implementados. Falta la prueba real contra una unidad
compartida de Workspace.

Los PDFs de facturas y comprobantes se guardan en una **unidad compartida** de
Google Drive. El CRM es la única puerta: el service account es el único miembro
operativo y todas las subidas, vistas y descargas pasan por la API del CRM. Los
archivos nunca se exponen con links públicos de Drive.

## Por qué una unidad compartida

Los service accounts **no tienen cuota de almacenamiento y no pueden ser dueños
de archivos**. Google exige que suban los archivos a una unidad compartida (o
que actúen con OAuth en nombre de una persona). Por eso el diseño usa una unidad
compartida de la organización: los archivos pertenecen a la empresa, sobreviven
a la baja de un usuario y no dependen de una cuenta personal.

No hace falta domain-wide delegation ni OAuth por casilla.

## Configuración en Google Cloud y Workspace

1. Usar un proyecto de Google Cloud **dentro de la organización** del Workspace.
2. Habilitar **Google Drive API**.
3. Crear un **service account** y descargar su clave JSON. El JSON tiene
   `client_email`, `private_key` y `private_key_id`.
4. Crear una **unidad compartida** (por ejemplo `CRM Documentos`) y agregar el
   `client_email` del service account como miembro con permiso para administrar
   contenido.
5. Dentro de la unidad, crear una carpeta raíz (por ejemplo `CRM`) y copiar:
   - el **ID de la unidad compartida**;
   - el **ID de la carpeta raíz**. Se ve en la URL de Drive:
     `https://drive.google.com/drive/folders/<id>`.

El service account usa el scope `https://www.googleapis.com/auth/drive`, acotado
por su membresía a esa unidad. No se le comparte ninguna otra carpeta.

## Configuración en el CRM

1. Entrar como **ADMIN** a **Configuración → Documentos**.
2. Pegar el JSON completo del service account.
3. Completar el ID de la unidad y el ID de la carpeta raíz.
4. **Guardar y verificar**. El panel muestra el nombre de la unidad y de la
   carpeta si Google responde bien; si falla, muestra el error de Google.

La clave privada se guarda cifrada con AES-256-GCM usando `CORREO_CLAVE`, igual
que los tokens de Gmail y las claves SMTP. Nunca se devuelve al navegador ni se
escribe en logs.

### Rotar la clave

1. Crear una conexión nueva con el JSON nuevo.
2. Verificarla.
3. **Desactivar la conexión vieja**. La app usa la primera conexión activa por
   ID; si la vieja sigue activa, se sigue usando esa.

## Estructura de carpetas

La app crea la estructura sola y cachea cada `drive_folder_id` en
`drive_carpetas`. Los nombres son solo para humanos; la app nunca resuelve una
carpeta por nombre.

```text
CRM/                              <- carpeta raíz configurada
├── Facturacion/
│   └── 2026/11/
├── Cobranza/
│   └── 2026/11/
├── OrdenesCompra/                <- cuando exista el módulo
│   └── 2026/11/
└── Reportes/
    └── <codigo-servicio>/2026/11/
```

Cada archivo se sube con nombre seguro derivado del original, se calcula su
SHA-256 y se guarda la metadata en `documentos`. Repetir la misma subida
devuelve el documento existente en vez de duplicarlo.

## Flujos

### Subir

- Desde el modal de una factura: **Documentos → Subir PDF**.
- Solo PDF real (firma `%PDF-`), hasta **20 MB**.
- Queda ligado a `FACTURACION` + `FACTURA` + ID de la factura.
- El backend resuelve la carpeta, sube el archivo y recién entonces registra la
  metadata. Si el registro falla, borra el archivo recién subido.

### Ver y descargar

- **Ver** abre un visor con `GET /api/documentos/:id/archivo` (inline).
- **Descargar** usa el mismo endpoint con `?descargar=1` (attachment).
- El backend pide el PDF a Drive con el service account y lo devuelve con la
  sesión del CRM. No se usa `webViewLink`.

### Eliminar

- Es una baja lógica: el documento deja de mostrarse en el CRM.
- El archivo sigue en Drive para conservar el historial.
- Solo el autor o un ADMIN pueden eliminarlo.

## API

| Método | Ruta | Uso |
|---|---|---|
| `POST` | `/api/documentos` | Subir PDF multipart |
| `GET` | `/api/documentos?modulo=&entidadTipo=&entidadId=` | Listar documentos activos |
| `GET` | `/api/documentos/:id/archivo` | Ver inline o descargar con `?descargar=1` |
| `DELETE` | `/api/documentos/:id` | Baja lógica |
| `GET` | `/api/configuracion/drive` | Listar conexiones (sin secretos) |
| `POST` | `/api/configuracion/drive` | Crear conexión y verificar |
| `PATCH` | `/api/configuracion/drive/:id` | Nombre, credenciales o activo |
| `POST` | `/api/configuracion/drive/:id/verificar` | Verificar unidad y raíz |

Los permisos se validan por módulo: Facturación exige `multifacturador`,
Cobranza exige `cobranza`. La configuración de Drive es solo para ADMIN.

## Tablas

- `drive_conexiones`: service account, unidad, carpeta raíz y estado. La clave
  privada vive cifrada en `private_key_cifrada`.
- `drive_carpetas`: caché de carpetas por conexión y clave lógica.
- `documentos`: metadata, entidad, hash, versión y estado del archivo.

## Operación

- **Cuota:** los archivos consumen el almacenamiento pooled de la organización.
  Una unidad compartida soporta hasta 500.000 elementos y 100 niveles de
  carpetas.
- **Backup:** Drive no es un backup. Si las facturas son registro legal, hay que
  exportarlas o copiarlas a otro destino según la retención.
- **Clave comprometida:** rotar la clave, quitar el service account de la
  unidad y crear una conexión nueva.
- **Sin conexión activa:** las rutas de documentos responden `503`.

## Verificación manual

1. Configurar la conexión y verificar.
2. Abrir una factura existente y subir un PDF.
3. Verlo en el visor y descargarlo.
4. Subir el mismo PDF de nuevo: debe devolver el mismo documento.
5. Subir un archivo que no sea PDF: `400 PDF_INVALIDO`.
6. Subir uno de más de 20 MB: `413`.
7. Eliminar el documento: desaparece del CRM y sigue en Drive.
