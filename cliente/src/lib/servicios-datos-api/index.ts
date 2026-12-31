/**
 * Capa: ServiciosDatosAPI
 *
 * Solicitudes HTTP y transformación de las respuestas.
 * Único punto del frontend que habla con la API (vía el proxy propio /api,
 * ver `src/routes/api/[...ruta]`). Cada servicio expone funciones tipadas que
 * realizan la petición y devuelven ya transformadas/tipadas las respuestas,
 * usando Zod para validar la forma de los datos que llegan del servidor.
 */
export {
	crearLoteCaptura,
	iniciarLoteCaptura,
	intercambiarNumeracion,
	listarBandejaCaptura,
	listarColaCaptura,
	listarFacturasEmision,
	loteActivoCaptura,
	obtenerLoteCaptura,
	reintentarCaptura,
	reprocesarCaptura,
	verificarComprobanteCaptura
} from './captura.ts';
export type {
	BandejaCaptura,
	ConflictoComprobanteCaptura,
	ContextoLote,
	DetalleLote,
	EstadoBandeja,
	FacturaEmisionResumen,
	FacturaLoteVista,
	FilaCaptura,
	LoteActivo,
	LoteBandeja,
	LoteCola,
	VerificacionComprobanteCaptura
} from './captura.ts';

export {
	actualizarEnvio,
	cerrarLoteSinEnvios,
	enviarLoteEnvio,
	guardarMensajeLote,
	guardarRemitenteLote,
	obtenerEnvioDeLote,
	obtenerIdentidadesEnvio,
	obtenerLoteEnvio,
	prepararEnvio,
	reintentarEnvio,
	reintentarFallidosLote
} from './envios-facturacion.ts';
export type {
	CambiosEnvio,
	ComprobanteEnvioVista,
	DatosPrepararEnvio,
	DetalleEnvio,
	EnvioVista,
	EstadoEnvioFactura,
	EstadoLoteEnvio,
	IdentidadEnvio,
	IdentidadesEnvio,
	LoteEnvioVista
} from './envios-facturacion.ts';

export {
	authClient,
	configurarGuardarSesion,
	enviarCodigo,
	entrarConCodigo,
	obtenerSesion,
	salir
} from './auth.ts';

export {
	actualizarLineaPlantilla,
	actualizarPlantilla,
	agregarLineaPlantilla,
	asignarGrupoPlantillas,
	eliminarLineaPlantilla,
	eliminarPlantillas,
	ErrorImportacionPlantillas,
	importarPlantillasDesdeArchivo,
	listarCatalogos,
	listarPlantillas,
	mensajeFaltantes,
	procesarActualizacionPlantillas
} from './plantillas.ts';
export type {
	Catalogos,
	GrupoPlantillas,
	LineaPlantilla,
	PlantillaListado,
	ResumenActualizacionPlantillas,
	ResumenImportacion,
	ResultadoActualizacionPlantillas,
	ServicioOmitido
} from './plantillas.ts';

export {
	actualizarServicio,
	crearServiciosDesdeFilas,
	importarServiciosDesdeArchivo,
	listarServicios
} from './servicios.ts';
export type {
	ResumenImportacionServicios,
	ServicioListado,
	TipoNumeracion
} from './servicios.ts';

export {
	eliminarCuentaCorreo,
	guardarCuentaCorreo,
	listarCuentasCorreo,
	probarCuentaCorreo,
	verificarCuentaCorreo
} from './correo.ts';
export type {
	AliasCorreo,
	CuentaCorreo,
	DatosCuentaCorreo,
	ResultadoVerificacionCorreo
} from './correo.ts';

export {
	actualizarConexionDrive,
	actualizarEnvioDocumento,
	contarDocumentos,
	eliminarDocumento,
	listarConexionesDrive,
	listarDocumentos,
	obtenerUrlGoogleDocumento,
	subirDocumento,
	urlConectarDrive,
	urlDescargarDocumento,
	urlVerDocumento,
	verificarConexionDrive
} from './documentos.ts';
export type {
	ConteoDocumentos,
	DocumentoVista,
	DriveConexionVista,
	EntidadDocumento,
	ModuloDocumento,
	OrigenDocumento,
	VerificacionDrive
} from './documentos.ts';

export {
	actualizarGrupo,
	actualizarGrupoCobranza,
	crearGrupoCobranza,
	listarGruposCobranza,
	actualizarValorCatalogo,
	crearGrupo,
	crearValorCatalogo,
	guardarApariencia,
	guardarConfiguracionFacturacion,
	listarConfiguracion,
	obtenerConfiguracionFacturacion
} from './configuracion.ts';
export type {
	Apariencia,
	CatalogoAdmin,
	CatalogosAdmin,
	Configuracion,
	ConfiguracionFacturacion,
	GrupoAdmin,
	GrupoCobranzaAdmin,
	ValorCatalogo
} from './configuracion.ts';

export {
	guardarConfiguracionGoogle,
	obtenerConfiguracionGoogle
} from './google.ts';

export { obtenerEstadoInicio, obtenerSaludSistema, verificarEstadoInicio } from './inicio.ts';
export type {
	AccionInicio,
	AvisoEstadoInicio,
	EstadoInicio,
	EstadoInicioAdmin,
	EstadoInicioUsuario,
	EstadoItemInicio,
	IdItemInicio,
	ItemEstadoInicio,
	ResumenEstadoInicio,
	SaludSistema
} from './inicio.ts';
export type {
	ConfiguracionGoogle,
	OrigenConfiguracionGoogle
} from './google.ts';

export type {
	CambioCampoImport,
	CambioImportacionFactura,
	CrearFacturaManualDatos,
	DiferenciasFacturaImport,
	FacturaComparadaImport,
	FacturaImportadaComparada,
	FilaPlanillaFactura,
	LineaComparadaImport,
	LineaImportadaFactura,
	OpcionesCambiosImport,
	ResultadoSustitucion
} from './facturas.ts';

export {
	contarCambiosImport,
	tieneCambiosImport
} from './facturas.ts';

export {
	actualizarFactura,
	compararImportacionFacturas,
	sustituirFacturasImportadas,
	actualizarLineaFactura,
	agregarLineaFactura,
	cambiarEstadoFactura,
	copiarFactura,
	crearFacturaManual,
	crearVariable,
	devolverAFacturador,
	eliminarFacturas,
	eliminarLineaFactura,
	eliminarVariable,
	enviarAlFacturador,
	guardarVariables,
	listarFacturas,
	listarVariables,
	marcarEnviosVistos,
	marcarFacturadas,
	sincronizarFacturaConPlantilla
} from './facturas.ts';

export {
	listarHistorialFacturacion,
	obtenerDetalleFacturaHistorial
} from './historial-facturacion.ts';
export type {
	DetalleFacturaHistorial,
	EnvioHistorial,
	FacturaHistorial,
	HistorialFacturacion,
	LineaHistorial
} from './historial-facturacion.ts';

export {
	actualizarArea,
	actualizarUsuario,
	crearArea,
	crearUsuario,
	darDeBajaArea,
	darDeBajaUsuario,
	listarAreas,
	listarCatalogoPermisos,
	listarUsuarios,
	restaurarArea,
	restaurarUsuario
} from './usuarios.ts';
export type {
	AreaAdmin,
	DatosUsuario,
	DatosUsuarioParcial,
	GrupoPermisos,
	UsuarioAdmin
} from './usuarios.ts';

export { ErrorImportacionCobranza, ErrorImportacionEmails, agregarEmailsServicio, alternarExclusionEnvio, asignarGrupoCobranza, cambiarUsoEmail, crearLoteEnvios, eliminarEmailServicio, enviarCobranzaPorWhatsApp, guardarConfiguracionCobranza, guardarPlantillaPredeterminadaCobranza, obtenerConfiguracionCobranza, obtenerEstadoWhatsAppCobranza, obtenerLoteActivo, obtenerLoteEnvios, obtenerPlantillaPredeterminadaCobranza, eliminarComprobanteCobranza, enviarEstadoCuenta, excluirObservacionCobranza, guardarPlantillaCobranza, importarCarteraDesdeArchivo, importarPlanillaEmails, listarCarteraCobranza, listarComprobantesEliminados, listarCuentasCorreoEnvio, listarEmailsServicio, listarEnviosCobranza, listarExclusionesCobranza, listarImportacionesEmails, listarPlantillasCobranza, obtenerPlanillaEmails, quitarEmailDeLista, quitarEtiquetaEmail, restaurarComprobanteCobranza, unificarEmailsServicio, actualizarEtiquetaServicio, crearEtiquetaServicio, cambiarEtiquetaEmail, listarEtiquetasServicio } from './cobranzas.ts';
export type { CambioServicioEmails, CambiosEmails, CarteraCobranza, ComprobanteEliminado, ComprobanteEnvio, ConfiguracionCobranza, DocumentoCartera, EmailServicio, EmailsServicio, EnvioCobranza, EstadoWhatsAppCobranza, EtiquetaServicio, ExclusionCobranza, FilaPlanillaEmails, ImportacionEmails, ItemLoteEnvios, ModoEmails, PlantillaCobranza, ResultadoEnvioWhatsAppCobranza, ResumenAltaEmails, ResumenImportacionEmails, ResumenLoteEnvios, ServicioCartera, UsoEmail } from './cobranzas.ts';
export type {
	EstadoFactura,
	FacturaListado,
	LineaFactura,
	ResumenCopia,
	Variable
} from './facturas.ts';

export {
	ErrorApiNotificaciones,
	listarNotificacionesGenerales,
	marcarNotificacionLeida,
	marcarTodasNotificaciones
} from './notificaciones.ts';
export type {
	NotificacionGeneral,
	NotificacionesGenerales,
	OrigenNotificacion
} from './notificaciones.ts';

export {
	ErrorApiTickets,
	actualizarTicket,
	agregarParticipante,
	buscarServiciosTickets,
	crearTicket,
	enviarCorreoTicket,
	enviarMensaje,
	listarCatalogosTickets,
	listarNotificacionesTickets,
	listarTickets,
	marcarNotificacionesLeidas,
	obtenerTicket,
	quitarParticipante
} from './tickets.ts';
export type {
	ActualizarTicketDatos,
	AreaTicket,
	CatalogosTickets,
	CorreoTicket,
	CorreoTicketDatos,
	EstadoTicket,
	EventoTicket,
	FacturaTicket,
	MensajeTicket,
	MensajeTicketDatos,
	NotificacionTicket,
	NotificacionesTickets,
	NuevoTicketDatos,
	ParticipanteTicket,
	ParticipanteTicketDatos,
	PermisosTicket,
	PrioridadTicket,
	ResultadoMensajeTicket,
	ServicioBuscadoTicket,
	ServicioTicket,
	TicketDetalle,
	TicketResumen,
	TipoOrigenTicket,
	TipoRelacionTicket,
	UsuarioTicket
} from './tickets.ts';

export {
	ErrorApiSeguimientos,
	actualizarPromesa,
	actualizarSeguimiento,
	actualizarTarea,
	agregarFacturas,
	buscarServiciosSeguimiento,
	comprobantesDeServicio,
	crearPromesa,
	crearSeguimiento,
	crearTarea,
	crearTicketSeguimiento,
	desvincularMensajeWhatsApp,
	enviarWhatsAppSeguimiento,
	listarCatalogosSeguimientos,
	listarCorreosSinVincular,
	listarEmailsServicioSeguimiento,
	listarNotificacionesSeguimientos,
	listarSeguimientos,
	marcarNotificacionesSeguimientosLeidas,
	obtenerEstadoWhatsAppSeguimientos,
	obtenerSeguimiento,
	obtenerTicketVinculado,
	registrarAvance,
	responderTicketVinculado,
	retirarFactura,
	verificarWhatsAppSeguimiento,
	vincularCorreo
} from './seguimientos.ts';
export type {
	CanalAvance,
	CatalogosSeguimientos,
	ComprobanteServicio,
	CorreoSinVincular,
	EmailServicioSeguimiento,
	EstadoSeguimiento,
	EstadoWhatsAppSeguimientos,
	NotificacionesSeguimientos,
	NuevoSeguimientoDatos,
	PrioridadSeguimiento,
	ProximaAccionDatos,
	SeguimientoDetalle,
	SeguimientoEvento,
	SeguimientoFactura,
	SeguimientoPermisos,
	SeguimientoPromesa,
	SeguimientoResumen,
	SeguimientoServicio,
	SeguimientoTarea,
	SeguimientoTicket,
	SeguimientoUsuario,
	ServicioBuscadoSeguimiento,
	TipoAccion,
	VerificacionWhatsAppSeguimiento
} from './seguimientos.ts';

export {
	actualizarIdentidadAdmin,
	desconectarCuentaGmail,
	enviarCorreoSeguimiento,
	establecerIdentidadPredeterminada,
	listarCuentasGmail,
	listarIdentidadesAdmin,
	listarMisIdentidades,
	sincronizarCuentaGmail,
	sincronizarIdentidades,
	sincronizarTodasGmail,
	urlConectarGmail,
	verificarCuentaGmail
} from './gmail.ts';
export type {
	GmailCuentaVista,
	IdentidadGmail,
	ResultadoSyncGmail,
	UsuarioIdentidadAdmin
} from './gmail.ts';

export {
	conectarWhatsApp,
	desconectarWhatsApp,
	obtenerEstadoWhatsApp
} from './whatsapp.ts';
export type { EstadoSesionWhatsApp, SesionWhatsAppVista } from './whatsapp.ts';
