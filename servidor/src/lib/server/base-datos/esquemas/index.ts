/**
 * Barrel de esquemas Drizzle.
 *
 * `drizzle.config.ts` apunta a este archivo (via glob) para conocer todas las
 * tablas y generar las migraciones. Exportá acá cada tabla nueva.
 */
export { clientes } from './clientes.ts';
export type { Cliente, ClienteNuevo } from './clientes.ts';

// Esquema core de Better Auth (user, session, account, verification).
export { user, session, account, verification, ROLES } from './auth.ts';
export type { Rol } from './auth.ts';

// Áreas organizativas y permisos por pantalla de cada usuario.
export { areas, AREA_TODOS } from './areas.ts';
export type { Area } from './areas.ts';
export { permisosUsuario } from './permisos.ts';
export type { PermisoUsuario } from './permisos.ts';

export {
	tiposComprobantes,
	tiposPrecios,
	monedas,
	articulos,
	tiposGestion,
	tiposCliente,
	modalidadesCobranza,
	tiposGestionFacturacion,
	gruposFacturacion,
	gruposCobranza,
	monedasTiposPrecio
} from './catalogos.ts';

// Servicios: el cliente facturable, dueño de los atributos de gestión.
export { servicios, TIPOS_NUMERACION, ENVIOS_FACTURA } from './servicios.ts';
export type { Servicio, ServicioNuevo, TipoNumeracion, EnvioFactura } from './servicios.ts';

// Plantillas de facturación y sus líneas.
export { plantillas, plantillasLineas } from './plantillas.ts';
export type {
	Plantilla,
	PlantillaNueva,
	PlantillaLinea,
	PlantillaLineaNueva
} from './plantillas.ts';

// Facturas del multifacturador (copia de la plantilla) y sus líneas.
export { facturas, facturaLineas, ESTADOS_FACTURA } from './facturas.ts';
export type {
	Factura,
	FacturaNueva,
	FacturaLinea,
	FacturaLineaNueva,
	EstadoFactura
} from './facturas.ts';

// Variables de plantilla: solo nombres, sin valor persistido.
export { variables } from './variables.ts';
export type { Variable, VariableNueva } from './variables.ts';

// Correo: cuentas SMTP con alias e historial de envíos de cobranza.
export {
	cuentasCorreo,
	cuentasCorreoAlias,
	enviosCobranza,
	ESTADOS_ENVIO_COBRANZA
} from './correo.ts';
export type { CuentaCorreo, CuentaCorreoAlias, EnvioCobranza } from './correo.ts';

// Configuración global: colores de filas alternadas y parámetros de facturación.
export { configuracionVisual, configuracionFacturacion } from './configuracion.ts';
export type { ConfiguracionVisual, ConfiguracionFacturacion } from './configuracion.ts';

// Credenciales OAuth de Google (Client ID/Secret) guardadas desde Configuración.
export { googleOauthConfiguracion } from './google-oauth.ts';
export type { GoogleOauthConfiguracion } from './google-oauth.ts';

// Cartera, emails, plantillas y auditoría del módulo Cobranza.
export {
	configuracionCobranza,
	periodosCobranza,
	comprobantesCobranza,
	serviciosEtiquetas,
	serviciosEmails,
	importacionesEmails,
	plantillasCobranza,
	auditoriaCobranza,
	exclusionesCobranza,
	lotesEnvioCobranza,
	lotesEnvioCobranzaItems
} from './cobranzas.ts';
export type {
	PeriodoCobranza,
	ComprobanteCobranza,
	EmailServicio,
	ImportacionEmails,
	PlantillaCobranza
} from './cobranzas.ts';
export type { ExclusionCobranza, LoteEnvioCobranza, LoteEnvioCobranzaItem } from './cobranzas.ts';

// Tickets transversales: conversación, participantes, auditoría, correo y avisos.
export {
	ticketCategorias,
	tickets,
	ticketCorreos,
	ticketCorreoEnvios,
	ticketEnlacesPublicos,
	ticketParticipantes,
	ticketMensajes,
	ticketEventos,
	ticketLecturas,
	ticketNotificaciones
} from './tickets.ts';
export type {
	Ticket,
	TicketNuevo,
	TicketCategoria,
	TicketParticipante,
	TicketMensaje,
	TicketEvento,
	TicketCorreo,
	TicketCorreoEnvio,
	TicketEnlacePublico,
	TicketNotificacion
} from './tickets.ts';

// Centro de seguimiento de cobranza: casos, facturas, historial, tareas,
// promesas, tickets vinculados, correos, lecturas y avisos.
export {
	seguimientos,
	seguimientosParticipantes,
	seguimientosFacturas,
	seguimientosEventos,
	seguimientosTareas,
	seguimientosPromesas,
	seguimientosTickets,
	seguimientosCorreos,
	seguimientosLecturas,
	seguimientosNotificaciones
} from './seguimientos.ts';
export type {
	Seguimiento,
	SeguimientoNuevo,
	SeguimientoParticipante,
	SeguimientoFactura,
	SeguimientoEvento,
	SeguimientoTarea,
	SeguimientoPromesa,
	SeguimientoTicket,
	SeguimientoCorreo,
	SeguimientoNotificacion
} from './seguimientos.ts';

// Conector Gmail API: buzones OAuth, identidades de envío y asignaciones.
export { gmailCuentas, gmailIdentidades, usuariosIdentidades } from './gmail.ts';
export type {
	GmailCuenta,
	GmailCuentaNueva,
	GmailIdentidad,
	GmailIdentidadNueva,
	UsuarioIdentidad,
	UsuarioIdentidadNueva
} from './gmail.ts';

// WhatsApp Web (Baileys): sesión única, mensajes y sus vínculos con casos.
export {
	whatsappSesion,
	whatsappMensajes,
	whatsappMensajesSeguimientos,
	ESTADOS_SESION_WHATSAPP,
	ESTADOS_MENSAJE_WHATSAPP,
	TIPOS_MENSAJE_WHATSAPP,
	DIRECCIONES_MENSAJE_WHATSAPP
} from './whatsapp.ts';
export type {
	WhatsAppSesion,
	WhatsAppMensaje,
	WhatsAppMensajeSeguimiento,
	EstadoSesionWhatsApp,
	EstadoMensajeWhatsApp,
	TipoMensajeWhatsApp,
	DireccionMensajeWhatsApp
} from './whatsapp.ts';

// Documentos en Google Drive: conexiones, caché de carpetas y archivos.
export {
	driveConexiones,
	driveCarpetas,
	documentos,
	TIPOS_CONEXION_DRIVE,
	MODULOS_DOCUMENTO,
	ENTIDADES_DOCUMENTO,
	ESTADOS_DOCUMENTO
} from './documentos.ts';
export type {
	DriveConexion,
	DriveConexionNueva,
	DriveCarpeta,
	DriveCarpetaNueva,
	Documento,
	DocumentoNuevo,
	TipoConexionDrive,
	ModuloDocumento,
	EntidadDocumento,
	EstadoDocumento
} from './documentos.ts';

// Captura de emisión (Fase 2): emisiones, lotes y filas del diario matcheadas.
// Incluye el envío de comprobantes (Fase 2b): lote de envío, envíos y detalle.
export {
	emisiones,
	emisionFacturas,
	lotesCaptura,
	loteCapturaFilas,
	lotesEnvioFacturacion,
	enviosFacturacion,
	enviosFacturacionComprobantes,
	enviosFacturacionAdjuntos,
	VIAS_EMISION,
	ESTADOS_LOTE_CAPTURA,
	MATCH_TIPOS,
	ESTADOS_DESCARGA,
	ESTADOS_LOTE_ENVIO,
	ESTADOS_ENVIO_FACTURA
} from './captura.ts';
export type {
	Emision,
	EmisionNueva,
	EmisionFactura,
	LoteCaptura,
	LoteCapturaNueva,
	LoteCapturaFila,
	LoteCapturaFilaNueva,
	LoteEnvioFacturacion,
	LoteEnvioFacturacionNuevo,
	EnvioFacturacion,
	EnvioFacturacionNuevo,
	EnvioFacturacionComprobante,
	EnvioFacturacionComprobanteNuevo,
	EnvioFacturacionAdjunto,
	EnvioFacturacionAdjuntoNuevo,
	ViaEmision,
	EstadoLoteCaptura,
	MatchTipo,
	EstadoDescarga,
	EstadoLoteEnvio,
	EstadoEnvioFactura
} from './captura.ts';
