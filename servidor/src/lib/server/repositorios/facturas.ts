import { and, asc, eq, inArray, isNull, sql } from 'drizzle-orm';
import {
	articulos,
	db,
	emisionFacturas,
	emisiones,
	facturas,
	facturaLineas,
	gruposFacturacion,
	modalidadesCobranza,
	monedas,
	plantillas,
	plantillasLineas,
	servicios,
	serviciosEtiquetas,
	tiposCliente,
	tiposComprobantes,
	tiposGestion,
	tiposGestionFacturacion,
	tiposPrecios
} from '../base-datos/index.ts';
import { resolverArticulo, ErrorArticuloInexistente } from '../servicios/articulos.ts';
import {
	mensajeConflictoComprobante,
	normalizarNumeroComprobante,
	normalizarSerieComprobante
} from '../servicios/captura/comprobantes.ts';
import { bloquearComprobante, buscarConflictoComprobante } from './comprobantes.ts';
import {
	facturasSinAdjuntoObligatorio,
	mensajeAdjuntosObligatorios
} from '../servicios/adjuntos-facturas.ts';
import {
	sustituirVariables,
	variablesFaltantes,
	crearSnapshotVariables,
	textosDesdeSnapshot
} from '../servicios/variables.ts';
import type { SnapshotVariables } from '../servicios/variables.ts';

/**
 * Repositorio: facturas del multifacturador.
 *
 * La factura es una COPIA de la plantilla: servicios, moneda, importes y
 * comentarios quedan congelados en el momento del envío. La plantilla original
 * no se modifica nunca desde acá.
 */

export interface LineaFacturaListado {
	id: number;
	articuloId: number;
	codigo: string;
	descripcion: string;
	cantidad: string;
	importeUnitario: string;
	detalle: string | null;
	comentario: string | null;
}

export interface FacturaListado {
	id: number;
	grupoId: number;
	grupoNombre: string;
	grupoColorFondo: string;
	grupoColorTexto: string;
	plantillaId: number | null;
	servicioId: number | null;
	periodo: string;
	contactoFacturacion: string;
	nombreFantasia: string | null;
	numeracion: string | null;
	tipoNumeracion: string;
	tipoGestion: string;
	tipoCliente: string;
	modalidadCobranza: string;
	tipoGestionFacturacion: string;
	comentarioGestionFacturacion: string | null;
	moneda: string;
	tipoComprobante: string | null;
	tipoPrecio: string | null;
	idCliente: number | null;
	fecha: string | null;
	estado: string;
	llevaAdjuntos: boolean;
	etiquetaEnvio: string | null;
	/** Etiqueta de destino que resuelve los mails del envío. */
	etiquetaId: number | null;
	/** Nombre de la etiqueta, listo para mostrar. */
	etiquetaNombre: string | null;
	correoEnvio: string | null;
	/** ¿Se envía esta factura por mail? Copia de la plantilla; editable por factura. */
	envioFactura: 'SIEMPRE' | 'NUNCA';
	/** Facturada manualmente: pasa por Bandeja pero no se exporta en la planilla. */
	facturadoManual: boolean;
	motivoPendiente: string | null;
	facturadoEn: string | null;
	facturadoPor: string | null;
	facturadoVisto: boolean;
	serie: string | null;
	numero: string | null;
	comentarioGeneral: string | null;
	/** Nota interna operativa de la factura; no se imprime ni se envía. */
	novedad: string | null;
	ordenManual: number | null;
	idCompra: string | null;
	detalleAuxiliar: string | null;
	uteVencimiento: string | null;
	informacionAdicional: string | null;
	lineas: LineaFacturaListado[];
}

export interface ResumenCopia {
	facturasCreadas: number;
	omitidas: number;
}

/** No se pudo aplicar la operación pedida sobre la factura. */
export class ErrorFactura extends Error {
	constructor(message: string) {
		super(message);
		this.name = 'ErrorFactura';
	}
}

/** El código de artículo tipeado no existe en el catálogo. */
export { ErrorArticuloInexistente } from '../servicios/articulos.ts';

/** Faltan valores de variables para poder sustituir los comentarios. */
export class ErrorVariablesFaltantes extends Error {
	readonly faltantes: string[];

	constructor(faltantes: string[]) {
		super(`Faltan valores para las variables: ${faltantes.join(', ')}`);
		this.name = 'ErrorVariablesFaltantes';
		this.faltantes = faltantes;
	}
}

/** Lista las facturas vivas, opcionalmente filtradas por estado. */
export async function listarFacturas(estados?: string[]): Promise<FacturaListado[]> {
	const filas = await db
		.select({
			factura: facturas,
			grupoNombre: gruposFacturacion.nombre,
			grupoColorFondo: gruposFacturacion.colorFondo,
			grupoColorTexto: gruposFacturacion.colorTexto,
			etiquetaNombre: serviciosEtiquetas.nombre
		})
		.from(facturas)
		.leftJoin(gruposFacturacion, eq(facturas.grupoId, gruposFacturacion.id))
		.leftJoin(serviciosEtiquetas, eq(facturas.etiquetaId, serviciosEtiquetas.id))
		.where(
			and(
				isNull(facturas.eliminadoEn),
				estados && estados.length > 0 ? inArray(facturas.estado, estados) : undefined
			)
		)
		.orderBy(asc(facturas.id));

	if (filas.length === 0) return [];

	const lineas = await db
		.select()
		.from(facturaLineas)
		.where(
			inArray(
				facturaLineas.facturaId,
				filas.map((fila) => fila.factura.id)
			)
		)
		.orderBy(asc(facturaLineas.id));

	const lineasPorFactura = new Map<number, LineaFacturaListado[]>();
	for (const linea of lineas) {
		const lista = lineasPorFactura.get(linea.facturaId) ?? [];
		lista.push({
			id: linea.id,
			articuloId: linea.articuloId,
			codigo: linea.codigo,
			descripcion: linea.descripcion,
			cantidad: linea.cantidad,
			importeUnitario: linea.importeUnitario,
			detalle: linea.detalle,
			comentario: linea.comentario
		});
		lineasPorFactura.set(linea.facturaId, lista);
	}

	return filas.map(({ factura: fila, grupoNombre, grupoColorFondo, grupoColorTexto, etiquetaNombre }) => ({
		id: fila.id,
		grupoId: fila.grupoId,
		grupoNombre: grupoNombre ?? 'Sin grupo',
		grupoColorFondo: grupoColorFondo ?? '#3346b8',
		grupoColorTexto: grupoColorTexto ?? '#ffffff',
		plantillaId: fila.plantillaId,
		servicioId: fila.servicioId,
		periodo: fila.periodo,
		contactoFacturacion: fila.contactoFacturacion,
		nombreFantasia: fila.nombreFantasia,
		numeracion: fila.numeracion,
		tipoNumeracion: fila.tipoNumeracion,
		tipoGestion: fila.tipoGestion,
		tipoCliente: fila.tipoCliente,
		modalidadCobranza: fila.modalidadCobranza,
		tipoGestionFacturacion: fila.tipoGestionFacturacion,
		comentarioGestionFacturacion: fila.comentarioGestionFacturacion,
		moneda: fila.moneda,
		tipoComprobante: fila.tipoComprobante,
		tipoPrecio: fila.tipoPrecio,
		idCliente: fila.idCliente,
		fecha: fila.fecha,
		estado: fila.estado,
		llevaAdjuntos: fila.llevaAdjuntos,
		etiquetaEnvio: fila.etiquetaEnvio,
		etiquetaId: fila.etiquetaId,
		etiquetaNombre,
		correoEnvio: fila.correoEnvio,
		envioFactura: fila.envioFactura,
		facturadoManual: fila.facturadoManual,
		motivoPendiente: fila.motivoPendiente,
		facturadoEn: fila.facturadoEn ? fila.facturadoEn.toISOString() : null,
		facturadoPor: fila.facturadoPor,
		facturadoVisto: fila.facturadoVisto,
		serie: fila.serie,
		numero: fila.numero,
		comentarioGeneral: fila.comentarioGeneral,
		novedad: fila.novedad,
		ordenManual: fila.ordenManual,
		idCompra: fila.idCompra,
		detalleAuxiliar: fila.detalleAuxiliar,
		uteVencimiento: fila.uteVencimiento,
		informacionAdicional: fila.informacionAdicional,
		lineas: lineasPorFactura.get(fila.id) ?? []
	}));
}

/**
 * Copia las plantillas indicadas al Facturador para el período elegido.
 *
 * La cabecera se copia completa (incluida `serie`): si se agrega un campo
 * editable a la plantilla, hay que sumarlo también acá.
 */
export async function crearDesdePlantillas(
	plantillaIds: number[],
	periodo: string,
	fecha: string
): Promise<ResumenCopia> {
	return db.transaction(async (tx) => {
		const cabeceras = await tx
			.select({
				id: plantillas.id,
				grupoId: sql<number>`coalesce(${plantillas.grupoId}, ${servicios.grupoId})`,
				servicioId: plantillas.servicioId,
				contactoFacturacion: servicios.contactoFacturacion,
				nombreFantasia: servicios.nombreFantasia,
				numeracion: servicios.numeracion,
				tipoNumeracion: servicios.tipoNumeracion,
				tipoGestion: tiposGestion.nombre,
				tipoCliente: tiposCliente.nombre,
				modalidadCobranza: modalidadesCobranza.nombre,
				tipoGestionFacturacion: tiposGestionFacturacion.nombre,
				comentarioGestionFacturacion: servicios.comentarioGestionFacturacion,
				moneda: monedas.codigo,
				tipoComprobante: tiposComprobantes.nombre,
				tipoPrecio: tiposPrecios.nombre,
				idCliente: plantillas.idCliente,
				serie: plantillas.serie,
				llevaAdjuntos: plantillas.llevaAdjuntos,
				etiquetaEnvio: plantillas.etiquetaEnvio,
				etiquetaId: plantillas.etiquetaId,
				correoEnvio: plantillas.correoEnvio,
				envioFactura: plantillas.envioFactura,
				comentarioGeneral: plantillas.comentarioGeneral,
				novedad: plantillas.novedad,
				idCompra: plantillas.idCompra,
				detalleAuxiliar: plantillas.detalleAuxiliar,
				uteVencimiento: plantillas.uteVencimiento,
				informacionAdicional: plantillas.informacionAdicional
			})
			.from(plantillas)
			.innerJoin(servicios, eq(plantillas.servicioId, servicios.id))
			.leftJoin(tiposGestion, eq(servicios.tipoGestionId, tiposGestion.id))
			.leftJoin(tiposCliente, eq(servicios.tipoClienteId, tiposCliente.id))
			.leftJoin(modalidadesCobranza, eq(servicios.modalidadCobranzaId, modalidadesCobranza.id))
			.leftJoin(
				tiposGestionFacturacion,
				eq(servicios.tipoGestionFacturacionId, tiposGestionFacturacion.id)
			)
			.leftJoin(monedas, eq(plantillas.monedaId, monedas.id))
			.leftJoin(tiposComprobantes, eq(plantillas.tipoComprobanteId, tiposComprobantes.id))
			.leftJoin(tiposPrecios, eq(plantillas.tipoPrecioId, tiposPrecios.id))
			.where(and(inArray(plantillas.id, plantillaIds), isNull(plantillas.eliminadoEn)));

		if (cabeceras.length === 0) {
			throw new ErrorFactura('Las plantillas seleccionadas ya no existen');
		}

		const lineas = await tx
			.select({
				plantillaId: plantillasLineas.plantillaId,
				articuloId: plantillasLineas.articuloId,
				codigo: articulos.codigo,
				descripcion: articulos.descripcion,
				cantidad: plantillasLineas.cantidad,
				importeUnitario: plantillasLineas.importeUnitario,
				detalle: plantillasLineas.detalle,
				comentario: plantillasLineas.comentario
			})
			.from(plantillasLineas)
			.innerJoin(articulos, eq(plantillasLineas.articuloId, articulos.id))
			.where(inArray(plantillasLineas.plantillaId, plantillaIds))
			.orderBy(asc(plantillasLineas.id));

		// Ya copiadas para ese período: no se duplican. Las copias manuales de
		// una factura no cuentan: tienen su propio origen.
		const existentes = await tx
			.select({ plantillaId: facturas.plantillaId })
			.from(facturas)
			.where(
				and(
					inArray(facturas.plantillaId, plantillaIds),
					eq(facturas.periodo, periodo),
					isNull(facturas.eliminadoEn),
					isNull(facturas.facturaOrigenId)
				)
			);
		const yaCopiadas = new Set(existentes.map((fila) => fila.plantillaId));

		let facturasCreadas = 0;
		let omitidas = 0;

		for (const cabecera of cabeceras) {
			if (yaCopiadas.has(cabecera.id)) {
				omitidas += 1;
				continue;
			}

			const [creada] = await tx
				.insert(facturas)
				.values({
					grupoId: cabecera.grupoId,
					plantillaId: cabecera.id,
					periodo,
					servicioId: cabecera.servicioId,
					contactoFacturacion: cabecera.contactoFacturacion,
					nombreFantasia: cabecera.nombreFantasia,
					numeracion: cabecera.numeracion,
					tipoNumeracion: cabecera.tipoNumeracion ?? 'SIN_NUMERACION',
					tipoGestion: cabecera.tipoGestion ?? 'NORMAL',
					tipoCliente: cabecera.tipoCliente ?? 'EMPRESA',
					modalidadCobranza: cabecera.modalidadCobranza ?? 'TRANSFERENCIA',
					tipoGestionFacturacion: cabecera.tipoGestionFacturacion ?? 'NORMAL',
					comentarioGestionFacturacion: cabecera.comentarioGestionFacturacion,
					moneda: cabecera.moneda ?? '$',
					tipoComprobante: cabecera.tipoComprobante,
					tipoPrecio: cabecera.tipoPrecio,
					idCliente: cabecera.idCliente,
					fecha,
					serie: cabecera.serie,
					llevaAdjuntos: cabecera.llevaAdjuntos,
					etiquetaEnvio: cabecera.etiquetaEnvio,
					etiquetaId: cabecera.etiquetaId,
					correoEnvio: cabecera.correoEnvio,
					envioFactura: cabecera.envioFactura ?? 'SIEMPRE',
					comentarioGeneral: cabecera.comentarioGeneral,
					novedad: cabecera.novedad,
					idCompra: cabecera.idCompra,
					detalleAuxiliar: cabecera.detalleAuxiliar,
					uteVencimiento: cabecera.uteVencimiento,
					informacionAdicional: cabecera.informacionAdicional,
					estado: 'PROCESO'
				})
				.returning({ id: facturas.id });

			const lineasFactura = lineas.filter((linea) => linea.plantillaId === cabecera.id);
			if (lineasFactura.length > 0) {
				await tx.insert(facturaLineas).values(
					lineasFactura.map((linea) => ({
						facturaId: creada.id,
						articuloId: linea.articuloId,
						codigo: linea.codigo,
						descripcion: linea.descripcion,
						cantidad: linea.cantidad,
						importeUnitario: linea.importeUnitario,
						detalle: linea.detalle,
						comentario: linea.comentario
					}))
				);
			}

			facturasCreadas += 1;
		}

		return { facturasCreadas, omitidas };
	});
}

/**
 * Sincroniza una factura con su plantilla de origen: pisa la cabecera, el
 * snapshot del servicio y las líneas con lo que la plantilla tiene hoy,
 * espejando el mismo mapeo que `crearDesdePlantillas`.
 *
 * Solo se permite en facturas editables (PROCESO/PENDIENTE) que vengan de una
 * plantilla viva y con líneas. No toca lo propio de la factura: período,
 * fecha, estado, número, origen, datos de captura ni marcas de facturación.
 */
export async function sincronizarFacturaConPlantilla(facturaId: number): Promise<FacturaListado> {
	await db.transaction(async (tx) => {
		const [factura] = await tx
			.select({
				id: facturas.id,
				plantillaId: facturas.plantillaId,
				estado: facturas.estado
			})
			.from(facturas)
			.where(and(eq(facturas.id, facturaId), isNull(facturas.eliminadoEn)))
			.limit(1);

		if (!factura) throw new ErrorFactura('La factura no existe');
		if (!ESTADOS_EDITABLES.has(factura.estado)) {
			throw new ErrorFactura('La factura ya no es editable');
		}
		if (factura.plantillaId == null) {
			throw new ErrorFactura('La factura no viene de una plantilla');
		}

		const [cabecera] = await tx
			.select({
				id: plantillas.id,
				grupoId: sql<number>`coalesce(${plantillas.grupoId}, ${servicios.grupoId})`,
				servicioId: plantillas.servicioId,
				contactoFacturacion: servicios.contactoFacturacion,
				nombreFantasia: servicios.nombreFantasia,
				numeracion: servicios.numeracion,
				tipoNumeracion: servicios.tipoNumeracion,
				tipoGestion: tiposGestion.nombre,
				tipoCliente: tiposCliente.nombre,
				modalidadCobranza: modalidadesCobranza.nombre,
				tipoGestionFacturacion: tiposGestionFacturacion.nombre,
				comentarioGestionFacturacion: servicios.comentarioGestionFacturacion,
				moneda: monedas.codigo,
				tipoComprobante: tiposComprobantes.nombre,
				tipoPrecio: tiposPrecios.nombre,
				idCliente: plantillas.idCliente,
				serie: plantillas.serie,
				llevaAdjuntos: plantillas.llevaAdjuntos,
				etiquetaEnvio: plantillas.etiquetaEnvio,
				etiquetaId: plantillas.etiquetaId,
				correoEnvio: plantillas.correoEnvio,
				envioFactura: plantillas.envioFactura,
				comentarioGeneral: plantillas.comentarioGeneral,
				novedad: plantillas.novedad,
				idCompra: plantillas.idCompra,
				detalleAuxiliar: plantillas.detalleAuxiliar,
				uteVencimiento: plantillas.uteVencimiento,
				informacionAdicional: plantillas.informacionAdicional
			})
			.from(plantillas)
			.innerJoin(servicios, eq(plantillas.servicioId, servicios.id))
			.leftJoin(tiposGestion, eq(servicios.tipoGestionId, tiposGestion.id))
			.leftJoin(tiposCliente, eq(servicios.tipoClienteId, tiposCliente.id))
			.leftJoin(modalidadesCobranza, eq(servicios.modalidadCobranzaId, modalidadesCobranza.id))
			.leftJoin(
				tiposGestionFacturacion,
				eq(servicios.tipoGestionFacturacionId, tiposGestionFacturacion.id)
			)
			.leftJoin(monedas, eq(plantillas.monedaId, monedas.id))
			.leftJoin(tiposComprobantes, eq(plantillas.tipoComprobanteId, tiposComprobantes.id))
			.leftJoin(tiposPrecios, eq(plantillas.tipoPrecioId, tiposPrecios.id))
			.where(and(eq(plantillas.id, factura.plantillaId), isNull(plantillas.eliminadoEn)))
			.limit(1);

		if (!cabecera) throw new ErrorFactura('La plantilla de origen ya no existe');

		const lineas = await tx
			.select({
				articuloId: plantillasLineas.articuloId,
				codigo: articulos.codigo,
				descripcion: articulos.descripcion,
				cantidad: plantillasLineas.cantidad,
				importeUnitario: plantillasLineas.importeUnitario,
				detalle: plantillasLineas.detalle,
				comentario: plantillasLineas.comentario
			})
			.from(plantillasLineas)
			.innerJoin(articulos, eq(plantillasLineas.articuloId, articulos.id))
			.where(eq(plantillasLineas.plantillaId, cabecera.id))
			.orderBy(asc(plantillasLineas.id));

		if (lineas.length === 0) {
			throw new ErrorFactura('La plantilla no tiene líneas para sincronizar');
		}

		await tx
			.update(facturas)
			.set({
				grupoId: cabecera.grupoId,
				servicioId: cabecera.servicioId,
				contactoFacturacion: cabecera.contactoFacturacion,
				nombreFantasia: cabecera.nombreFantasia,
				numeracion: cabecera.numeracion,
				tipoNumeracion: cabecera.tipoNumeracion ?? 'SIN_NUMERACION',
				tipoGestion: cabecera.tipoGestion ?? 'NORMAL',
				tipoCliente: cabecera.tipoCliente ?? 'EMPRESA',
				modalidadCobranza: cabecera.modalidadCobranza ?? 'TRANSFERENCIA',
				tipoGestionFacturacion: cabecera.tipoGestionFacturacion ?? 'NORMAL',
				comentarioGestionFacturacion: cabecera.comentarioGestionFacturacion,
				moneda: cabecera.moneda ?? '$',
				tipoComprobante: cabecera.tipoComprobante,
				tipoPrecio: cabecera.tipoPrecio,
				idCliente: cabecera.idCliente,
				serie: cabecera.serie,
				llevaAdjuntos: cabecera.llevaAdjuntos,
				etiquetaEnvio: cabecera.etiquetaEnvio,
				etiquetaId: cabecera.etiquetaId,
				correoEnvio: cabecera.correoEnvio,
				envioFactura: cabecera.envioFactura ?? 'SIEMPRE',
				comentarioGeneral: cabecera.comentarioGeneral,
				novedad: cabecera.novedad,
				idCompra: cabecera.idCompra,
				detalleAuxiliar: cabecera.detalleAuxiliar,
				uteVencimiento: cabecera.uteVencimiento,
				informacionAdicional: cabecera.informacionAdicional,
				actualizadoEn: new Date()
			})
			.where(eq(facturas.id, facturaId));

		await tx.delete(facturaLineas).where(eq(facturaLineas.facturaId, facturaId));
		await tx.insert(facturaLineas).values(
			lineas.map((linea) => ({
				facturaId,
				articuloId: linea.articuloId,
				codigo: linea.codigo,
				descripcion: linea.descripcion,
				cantidad: linea.cantidad,
				importeUnitario: linea.importeUnitario,
				detalle: linea.detalle,
				comentario: linea.comentario
			}))
		);
	});

	const sincronizada = (await listarFacturas()).find((factura) => factura.id === facturaId);
	if (!sincronizada) throw new ErrorFactura('No se pudo leer la factura sincronizada');
	return sincronizada;
}

/**
 * Copia una factura del Facturador: cabecera y líneas, con la misma plantilla
 * y período. No copia documentos/adjuntos (viven en `documentos` por entidad).
 * La copia nace en PROCESO para poder editarse antes de enviarla a Bandeja.
 */
export async function copiarFactura(id: number): Promise<FacturaListado> {
	const nuevaId = await db.transaction(async (tx) => {
		const [origen] = await tx
			.select()
			.from(facturas)
			.where(and(eq(facturas.id, id), isNull(facturas.eliminadoEn)))
			.limit(1);

		if (!origen) throw new ErrorFactura('La factura no existe');

		const [creada] = await tx
			.insert(facturas)
			.values({
				grupoId: origen.grupoId,
				plantillaId: origen.plantillaId,
				facturaOrigenId: origen.id,
				periodo: origen.periodo,
				servicioId: origen.servicioId,
				contactoFacturacion: origen.contactoFacturacion,
				nombreFantasia: origen.nombreFantasia,
				numeracion: origen.numeracion,
				tipoNumeracion: origen.tipoNumeracion,
				tipoGestion: origen.tipoGestion,
				tipoCliente: origen.tipoCliente,
				modalidadCobranza: origen.modalidadCobranza,
				tipoGestionFacturacion: origen.tipoGestionFacturacion,
				comentarioGestionFacturacion: origen.comentarioGestionFacturacion,
				moneda: origen.moneda,
				tipoComprobante: origen.tipoComprobante,
				tipoPrecio: origen.tipoPrecio,
				idCliente: origen.idCliente,
				fecha: origen.fecha,
				estado: 'PROCESO',
				llevaAdjuntos: origen.llevaAdjuntos,
				etiquetaEnvio: origen.etiquetaEnvio,
				etiquetaId: origen.etiquetaId,
				correoEnvio: origen.correoEnvio,
				envioFactura: origen.envioFactura,
				facturadoManual: false,
				motivoPendiente: null,
				facturadoEn: null,
				facturadoPor: null,
				facturadoVisto: false,
				serie: origen.serie,
				numero: origen.numero,
				emitidoEn: null,
				emitidoPor: null,
				anuladaPorNota: null,
				comentarioGeneral: origen.comentarioGeneral,
				novedad: origen.novedad,
				ordenManual: null,
				variablesSnapshot: null,
				idCompra: origen.idCompra,
				detalleAuxiliar: origen.detalleAuxiliar,
				uteVencimiento: origen.uteVencimiento,
				informacionAdicional: origen.informacionAdicional
			})
			.returning({ id: facturas.id });

		const lineasOrigen = await tx
			.select()
			.from(facturaLineas)
			.where(eq(facturaLineas.facturaId, origen.id))
			.orderBy(asc(facturaLineas.id));

		if (lineasOrigen.length > 0) {
			await tx.insert(facturaLineas).values(
				lineasOrigen.map((linea) => ({
					facturaId: creada.id,
					articuloId: linea.articuloId,
					codigo: linea.codigo,
					descripcion: linea.descripcion,
					cantidad: linea.cantidad,
					importeUnitario: linea.importeUnitario,
					detalle: linea.detalle,
					comentario: linea.comentario
				}))
			);
		}

		return creada.id;
	});

	const copia = (await listarFacturas()).find((factura) => factura.id === nuevaId);
	if (!copia) throw new ErrorFactura('No se pudo leer la factura copiada');
	return copia;
}

/** Datos para crear una factura manual desde el Facturador (sin plantilla). */
export interface DatosFacturaManual {
	servicioId: number;
	periodo: string;
	fecha: string;
	tipoComprobante: string;
	tipoPrecio: string;
	serie: string;
	moneda: '$' | 'USD';
	comentarioGeneral: string;
	idCliente?: number | null;
	idCompra?: string | null;
	detalleAuxiliar?: string | null;
	uteVencimiento?: string | null;
	informacionAdicional?: string | null;
	etiquetaId?: number | null;
	envioFactura?: 'SIEMPRE' | 'NUNCA';
	lineas: Array<{
		codigo: string;
		cantidad: number;
		importeUnitario: number;
		detalle?: string | null;
		comentario?: string | null;
	}>;
}

/**
 * Crea una factura desde cero, sin plantilla ni factura de origen. Queda en
 * PROCESO marcada como facturada manualmente para el circuito de Bandeja.
 */
export async function crearFacturaManual(datos: DatosFacturaManual): Promise<FacturaListado> {
	const comentario = datos.comentarioGeneral.trim();
	if (!comentario) throw new ErrorFactura('La adenda / comentario general es obligatoria');
	if (!datos.lineas || datos.lineas.length === 0) {
		throw new ErrorFactura('Agregá al menos una línea de facturación');
	}

	let hayImportePositivo = false;
	for (const linea of datos.lineas) {
		const codigo = linea.codigo.trim();
		if (!codigo) throw new ErrorFactura('El código de la línea es obligatorio');
		if (!Number.isFinite(linea.cantidad) || linea.cantidad < 0) {
			throw new ErrorFactura(`La cantidad de la línea ${codigo} debe ser mayor o igual a 0`);
		}
		if (!Number.isFinite(linea.importeUnitario) || linea.importeUnitario < 0) {
			throw new ErrorFactura(`El importe de la línea ${codigo} debe ser mayor o igual a 0`);
		}
		if (linea.importeUnitario > 0) hayImportePositivo = true;
	}
	if (!hayImportePositivo) {
		throw new ErrorFactura('Al menos una línea debe tener un importe unitario mayor a 0');
	}

	const nuevaId = await db.transaction(async (tx) => {
		const [servicio] = await tx
			.select({
				id: servicios.id,
				grupoId: servicios.grupoId,
				contactoFacturacion: servicios.contactoFacturacion,
				nombreFantasia: servicios.nombreFantasia,
				numeracion: servicios.numeracion,
				tipoNumeracion: servicios.tipoNumeracion,
				tipoGestion: tiposGestion.nombre,
				tipoCliente: tiposCliente.nombre,
				modalidadCobranza: modalidadesCobranza.nombre,
				tipoGestionFacturacion: tiposGestionFacturacion.nombre,
				comentarioGestionFacturacion: servicios.comentarioGestionFacturacion,
				envioFactura: servicios.envioFactura
			})
			.from(servicios)
			.leftJoin(tiposGestion, eq(servicios.tipoGestionId, tiposGestion.id))
			.leftJoin(tiposCliente, eq(servicios.tipoClienteId, tiposCliente.id))
			.leftJoin(modalidadesCobranza, eq(servicios.modalidadCobranzaId, modalidadesCobranza.id))
			.leftJoin(
				tiposGestionFacturacion,
				eq(servicios.tipoGestionFacturacionId, tiposGestionFacturacion.id)
			)
			.where(and(eq(servicios.id, datos.servicioId), isNull(servicios.eliminadoEn)))
			.limit(1);

		if (!servicio) throw new ErrorFactura('El servicio elegido no existe');

		let etiquetaEnvio: string | null = null;
		if (datos.etiquetaId != null) {
			const [etiqueta] = await tx
				.select({ id: serviciosEtiquetas.id, nombre: serviciosEtiquetas.nombre, activo: serviciosEtiquetas.activo })
				.from(serviciosEtiquetas)
				.where(
					and(
						eq(serviciosEtiquetas.id, datos.etiquetaId),
						eq(serviciosEtiquetas.servicioId, servicio.id)
					)
				)
				.limit(1);
			if (!etiqueta) throw new ErrorFactura('La etiqueta elegida no pertenece al servicio');
			if (!etiqueta.activo) throw new ErrorFactura('La etiqueta elegida está desactivada');
			etiquetaEnvio = etiqueta.nombre;
		}

		const lineasResueltas: Array<{
			articuloId: number;
			codigo: string;
			descripcion: string;
			cantidad: string;
			importeUnitario: string;
			detalle: string | null;
			comentario: string | null;
		}> = [];
		for (const linea of datos.lineas) {
			const articulo = await resolverArticulo(linea.codigo);
			lineasResueltas.push({
				articuloId: articulo.id,
				codigo: articulo.codigo,
				descripcion: articulo.descripcion,
				cantidad: String(linea.cantidad),
				importeUnitario: String(linea.importeUnitario),
				detalle: linea.detalle?.trim() || null,
				comentario: linea.comentario?.trim() || null
			});
		}

		const [creada] = await tx
			.insert(facturas)
			.values({
				grupoId: servicio.grupoId,
				plantillaId: null,
				facturaOrigenId: null,
				periodo: datos.periodo,
				servicioId: servicio.id,
				contactoFacturacion: servicio.contactoFacturacion,
				nombreFantasia: servicio.nombreFantasia,
				numeracion: servicio.numeracion,
				tipoNumeracion: servicio.tipoNumeracion,
				tipoGestion: servicio.tipoGestion ?? 'NORMAL',
				tipoCliente: servicio.tipoCliente ?? 'EMPRESA',
				modalidadCobranza: servicio.modalidadCobranza ?? 'TRANSFERENCIA',
				tipoGestionFacturacion: servicio.tipoGestionFacturacion ?? 'NORMAL',
				comentarioGestionFacturacion: servicio.comentarioGestionFacturacion,
				moneda: datos.moneda,
				tipoComprobante: datos.tipoComprobante.trim(),
				tipoPrecio: datos.tipoPrecio.trim(),
				idCliente: datos.idCliente ?? null,
				fecha: datos.fecha,
				estado: 'PROCESO',
				llevaAdjuntos: false,
				etiquetaEnvio,
				etiquetaId: datos.etiquetaId ?? null,
				correoEnvio: null,
				envioFactura: datos.envioFactura ?? servicio.envioFactura ?? 'SIEMPRE',
				facturadoManual: true,
				motivoPendiente: null,
				facturadoEn: null,
				facturadoPor: null,
				facturadoVisto: false,
				serie: datos.serie.trim(),
				numero: null,
				comentarioGeneral: comentario,
				novedad: null,
				ordenManual: null,
				variablesSnapshot: null,
				idCompra: datos.idCompra?.trim() || null,
				detalleAuxiliar: datos.detalleAuxiliar?.trim() || null,
				uteVencimiento: datos.uteVencimiento ?? null,
				informacionAdicional: datos.informacionAdicional?.trim() || null
			})
			.returning({ id: facturas.id });

		await tx.insert(facturaLineas).values(
			lineasResueltas.map((linea) => ({
				facturaId: creada.id,
				...linea
			}))
		);

		return creada.id;
	});

	const creada = (await listarFacturas()).find((factura) => factura.id === nuevaId);
	if (!creada) throw new ErrorFactura('No se pudo leer la factura creada');
	return creada;
}

/** Actualiza la cabecera editable de una factura. */
export async function actualizarFactura(
	id: number,
	cambios: {
		contactoFacturacion?: string;
		comentarioGeneral?: string | null;
		novedad?: string | null;
		moneda?: '$' | 'USD';
		tipoComprobante?: string | null;
		tipoPrecio?: string | null;
		idCliente?: number | null;
		fecha?: string | null;
		serie?: string | null;
		numero?: string | null;
		ordenManual?: number | null;
		idCompra?: string | null;
		detalleAuxiliar?: string | null;
		uteVencimiento?: string | null;
		etiquetaId?: number | null;
		etiquetaEnvio?: string | null;
		informacionAdicional?: string | null;
		envioFactura?: 'SIEMPRE' | 'NUNCA';
		llevaAdjuntos?: boolean;
	}
): Promise<number | undefined> {
	const cambiosFinales = { ...cambios };

	if (cambios.etiquetaId !== undefined) {
		const [factura] = await db
			.select({ servicioId: facturas.servicioId })
			.from(facturas)
			.where(and(eq(facturas.id, id), isNull(facturas.eliminadoEn)))
			.limit(1);
		if (!factura) return undefined;
		if (cambios.etiquetaId !== null && !factura.servicioId) {
			throw new Error('La factura no tiene servicio asignado');
		}

		if (cambios.etiquetaId === null) {
			cambiosFinales.etiquetaEnvio = null;
		} else {
			const [etiqueta] = await db
				.select({ id: serviciosEtiquetas.id, nombre: serviciosEtiquetas.nombre, activo: serviciosEtiquetas.activo })
				.from(serviciosEtiquetas)
				.where(
					and(
						eq(serviciosEtiquetas.id, cambios.etiquetaId),
						eq(serviciosEtiquetas.servicioId, factura.servicioId as number)
					)
				)
				.limit(1);
			if (!etiqueta) throw new Error('La etiqueta elegida no pertenece al servicio');
			if (!etiqueta.activo) throw new Error('La etiqueta elegida está desactivada');
			cambiosFinales.etiquetaEnvio = etiqueta.nombre;
		}
	}

	if (cambios.serie !== undefined || cambios.numero !== undefined) {
		return db.transaction(async (tx) => {
			const [actual] = await tx
				.select({
					id: facturas.id,
					periodo: facturas.periodo,
					serie: facturas.serie,
					numero: facturas.numero
				})
				.from(facturas)
				.where(and(eq(facturas.id, id), isNull(facturas.eliminadoEn)))
				.limit(1);
			if (!actual) return undefined;

			const serieFinal =
				cambios.serie !== undefined
					? cambios.serie === null
						? null
						: normalizarSerieComprobante(cambios.serie) || null
					: actual.serie;
			const numeroFinal =
				cambios.numero !== undefined
					? cambios.numero === null
						? null
						: normalizarNumeroComprobante(cambios.numero) || null
					: actual.numero;

			if (serieFinal && numeroFinal) {
				await bloquearComprobante(tx, serieFinal, numeroFinal);
				const conflicto = await buscarConflictoComprobante(
					{
						serie: serieFinal,
						numero: numeroFinal,
						periodo: actual.periodo,
						excluirFacturaIds: [id]
					},
					tx
				);
				if (conflicto) {
					throw new ErrorFactura(mensajeConflictoComprobante(serieFinal, numeroFinal, conflicto));
				}
			}

			if (cambios.serie !== undefined) cambiosFinales.serie = serieFinal;
			if (cambios.numero !== undefined) cambiosFinales.numero = numeroFinal;

			const [actualizada] = await tx
				.update(facturas)
				.set({ ...cambiosFinales, actualizadoEn: new Date() })
				.where(and(eq(facturas.id, id), isNull(facturas.eliminadoEn)))
				.returning({ id: facturas.id });
			return actualizada?.id;
		});
	}

	const [actualizada] = await db
		.update(facturas)
		.set({ ...cambiosFinales, actualizadoEn: new Date() })
		.where(and(eq(facturas.id, id), isNull(facturas.eliminadoEn)))
		.returning({ id: facturas.id });
	return actualizada?.id;
}

/**
 * Edita una línea de la factura. Si cambia el código, se resuelve contra el
 * catálogo de artículos: un código inexistente no se guarda.
 */
export async function actualizarLinea(
	facturaId: number,
	lineaId: number,
	cambios: {
		codigo?: string;
		cantidad?: number;
		importeUnitario?: number;
		detalle?: string | null;
		comentario?: string | null;
	}
): Promise<LineaFacturaListado | undefined> {
	const cambiosDb: Partial<typeof facturaLineas.$inferInsert> = {};

	if (cambios.codigo !== undefined) {
		const codigo = cambios.codigo.trim();
		const [articulo] = await db
			.select({ id: articulos.id, codigo: articulos.codigo, descripcion: articulos.descripcion })
			.from(articulos)
			.where(eq(articulos.codigo, codigo))
			.limit(1);

		if (!articulo) throw new ErrorArticuloInexistente(codigo);

		cambiosDb.articuloId = articulo.id;
		cambiosDb.codigo = articulo.codigo;
		cambiosDb.descripcion = articulo.descripcion;
	}

	if (cambios.cantidad !== undefined) cambiosDb.cantidad = String(cambios.cantidad);
	if (cambios.importeUnitario !== undefined) cambiosDb.importeUnitario = String(cambios.importeUnitario);
	if (cambios.detalle !== undefined) cambiosDb.detalle = cambios.detalle;
	if (cambios.comentario !== undefined) cambiosDb.comentario = cambios.comentario;

	if (Object.keys(cambiosDb).length === 0) return undefined;

	const [actualizada] = await db
		.update(facturaLineas)
		.set(cambiosDb)
		.where(and(eq(facturaLineas.id, lineaId), eq(facturaLineas.facturaId, facturaId)))
		.returning();

	if (!actualizada) return undefined;

	await db
		.update(facturas)
		.set({ actualizadoEn: new Date() })
		.where(eq(facturas.id, facturaId));

	return {
		id: actualizada.id,
		articuloId: actualizada.articuloId,
		codigo: actualizada.codigo,
		descripcion: actualizada.descripcion,
		cantidad: actualizada.cantidad,
		importeUnitario: actualizada.importeUnitario,
		detalle: actualizada.detalle,
		comentario: actualizada.comentario
	};
}

/** Estados en los que una factura todavía se puede editar. */
const ESTADOS_EDITABLES = new Set(['PROCESO', 'PENDIENTE']);

async function facturaEditable(id: number) {
	const [factura] = await db
		.select({ id: facturas.id, estado: facturas.estado })
		.from(facturas)
		.where(and(eq(facturas.id, id), isNull(facturas.eliminadoEn)))
		.limit(1);

	if (!factura) throw new ErrorFactura('La factura no existe');
	if (!ESTADOS_EDITABLES.has(factura.estado)) {
		throw new ErrorFactura('La factura ya fue enviada a Bandeja y no se puede modificar');
	}
	return factura;
}

/**
 * Agrega una línea de facturación a la factura. La línea nace y muere en la
 * factura: no modifica la plantilla de origen.
 */
export async function agregarLinea(
	facturaId: number,
	datos: {
		codigo: string;
		cantidad: number;
		importeUnitario: number;
		detalle?: string | null;
		comentario?: string | null;
	}
): Promise<LineaFacturaListado> {
	await facturaEditable(facturaId);

	const articulo = await resolverArticulo(datos.codigo);

	const [creada] = await db
		.insert(facturaLineas)
		.values({
			facturaId,
			articuloId: articulo.id,
			codigo: articulo.codigo,
			descripcion: articulo.descripcion,
			cantidad: String(datos.cantidad),
			importeUnitario: String(datos.importeUnitario),
			detalle: datos.detalle ?? null,
			comentario: datos.comentario ?? null
		})
		.returning();

	await db.update(facturas).set({ actualizadoEn: new Date() }).where(eq(facturas.id, facturaId));

	return {
		id: creada.id,
		articuloId: creada.articuloId,
		codigo: creada.codigo,
		descripcion: creada.descripcion,
		cantidad: creada.cantidad,
		importeUnitario: creada.importeUnitario,
		detalle: creada.detalle,
		comentario: creada.comentario
	};
}

/**
 * Elimina una línea de la factura de forma DEFINITIVA. La factura no puede
 * quedar sin líneas.
 */
export async function eliminarLineaDefinitivo(
	facturaId: number,
	lineaId: number,
	opciones?: { permitirUltima?: boolean }
): Promise<void> {
	await facturaEditable(facturaId);

	const lineas = await db
		.select({ id: facturaLineas.id })
		.from(facturaLineas)
		.where(eq(facturaLineas.facturaId, facturaId));

	if (lineas.length <= 1 && !opciones?.permitirUltima) {
		throw new ErrorFactura('La factura tiene que tener al menos una línea');
	}

	const borradas = await db
		.delete(facturaLineas)
		.where(and(eq(facturaLineas.id, lineaId), eq(facturaLineas.facturaId, facturaId)))
		.returning({ id: facturaLineas.id });

	if (borradas.length === 0) throw new ErrorFactura('La línea no existe');

	await db.update(facturas).set({ actualizadoEn: new Date() }).where(eq(facturas.id, facturaId));
}

/**
 * Mueve la factura de estado.
 *
 * - PENDIENTE exige el motivo.
 * - BANDEJA exige fecha y sustituye todas las variables de los comentarios.
 * - FACTURADO y COBRADO no piden datos extra (el facturador real es externo).
 */
export async function cambiarEstado(
	id: number,
	cambio: {
		estado: 'PROCESO' | 'PENDIENTE' | 'BANDEJA' | 'FACTURADO' | 'COBRADO';
		motivo?: string | null;
		fecha?: string | null;
		variables?: Record<string, string>;
		facturadoManual?: boolean;
	}
): Promise<void> {
	const [factura] = await db
		.select()
		.from(facturas)
		.where(and(eq(facturas.id, id), isNull(facturas.eliminadoEn)))
		.limit(1);

	if (!factura) throw new ErrorFactura('La factura no existe');
	if (factura.estado === 'ELIMINADO') throw new ErrorFactura('La factura está eliminada');

	if (cambio.estado === 'PENDIENTE' && !cambio.motivo?.trim()) {
		throw new ErrorFactura('Para pasar a PENDIENTE hay que indicar el motivo');
	}

	if (cambio.estado !== 'BANDEJA') {
		const ahora = new Date();
		await db
			.update(facturas)
			.set({
				estado: cambio.estado,
				motivoPendiente: cambio.estado === 'PENDIENTE' ? cambio.motivo?.trim() : null,
				// El envío a facturar queda sellado para el histórico de la Bandeja.
				...(cambio.estado === 'FACTURADO'
					? { facturadoEn: ahora, facturadoPor: 'MANUAL', facturadoVisto: false }
					: {}),
				actualizadoEn: ahora
			})
			.where(eq(facturas.id, id));
		return;
	}

	const sinAdjunto = await facturasSinAdjuntoObligatorio([id]);
	if (sinAdjunto.length > 0) {
		throw new ErrorFactura(mensajeAdjuntosObligatorios(sinAdjunto));
	}

	// La fecha global se carga al enviar al Facturador y se puede editar ahí; si
	// por algún motivo falta, se exige en el pasaje a Bandeja.
	const fecha = cambio.fecha ?? factura.fecha;
	if (!fecha) throw new ErrorFactura('La factura no tiene fecha: cargala antes de pasarla a Bandeja');

	const lineas = await db.select().from(facturaLineas).where(eq(facturaLineas.facturaId, id));
	const textos = [
		factura.comentarioGeneral,
		factura.detalleAuxiliar,
		factura.informacionAdicional,
		...lineas.flatMap((linea) => [linea.detalle, linea.comentario])
	];
	const valores = cambio.variables ?? {};

	const faltantes = variablesFaltantes(textos, valores);
	if (faltantes.length > 0) throw new ErrorVariablesFaltantes(faltantes);

	// Copia de los textos ANTES de sustituir: permite restaurar los `{{clave}}`
	// exactos si la factura vuelve de la Bandeja al Facturador.
	const snapshot = crearSnapshotVariables(
		{
			comentarioGeneral: factura.comentarioGeneral,
			detalleAuxiliar: factura.detalleAuxiliar,
			informacionAdicional: factura.informacionAdicional
		},
		lineas.map((linea) => ({ id: linea.id, detalle: linea.detalle, comentario: linea.comentario })),
		valores
	);

	await db.transaction(async (tx) => {
		await tx
			.update(facturas)
			.set({
				estado: 'BANDEJA',
				fecha,
				motivoPendiente: null,
				facturadoManual: cambio.facturadoManual === true,
				comentarioGeneral: sustituirVariables(factura.comentarioGeneral, valores),
				detalleAuxiliar: sustituirVariables(factura.detalleAuxiliar, valores),
				informacionAdicional: sustituirVariables(factura.informacionAdicional, valores),
				variablesSnapshot: snapshot,
				actualizadoEn: new Date()
			})
			.where(eq(facturas.id, id));

		for (const linea of lineas) {
			await tx
				.update(facturaLineas)
				.set({
					detalle: sustituirVariables(linea.detalle, valores),
					comentario: sustituirVariables(linea.comentario, valores)
				})
				.where(eq(facturaLineas.id, linea.id));
		}
	});
}

/**
 * Devuelve facturas de la Bandeja al Facturador.
 *
 * Solo las que están en BANDEJA: pasan a PROCESO, pierden el motivo pendiente y
 * el orden manual (si vuelven, entran al final de la cola). Si al pasar a
 * Bandeja se guardó el snapshot de variables, restaura los textos originales
 * con los `{{clave}}` y descarta el snapshot.
 */
export async function devolverAFacturador(ids: number[]): Promise<number> {
	if (ids.length === 0) return 0;

	return db.transaction(async (tx) => {
		const filas = await tx
			.select({ id: facturas.id, variablesSnapshot: facturas.variablesSnapshot })
			.from(facturas)
			.where(
				and(inArray(facturas.id, ids), eq(facturas.estado, 'BANDEJA'), isNull(facturas.eliminadoEn))
			);

		for (const fila of filas) {
			const snapshot = fila.variablesSnapshot as SnapshotVariables | null;
			const textos = snapshot ? textosDesdeSnapshot(snapshot) : null;

			await tx
				.update(facturas)
				.set({
					estado: 'PROCESO',
					motivoPendiente: null,
					facturadoManual: false,
					ordenManual: null,
					...(textos
						? {
								comentarioGeneral: textos.comentarioGeneral,
								detalleAuxiliar: textos.detalleAuxiliar,
								informacionAdicional: textos.informacionAdicional
							}
						: {}),
					variablesSnapshot: null,
					actualizadoEn: new Date()
				})
				.where(eq(facturas.id, fila.id));

			if (!textos) continue;

			for (const linea of textos.lineas) {
				await tx
					.update(facturaLineas)
					.set({ detalle: linea.detalle, comentario: linea.comentario })
					.where(and(eq(facturaLineas.id, linea.id), eq(facturaLineas.facturaId, fila.id)));
			}
		}

		return filas.length;
	});
}

/**
 * Marca como FACTURADO las facturas exportadas. Solo aplica a las que están en
 * BANDEJA, así la operación es idempotente y no toca estados posteriores.
 *
 * Fase 2: en la MISMA transacción crea la `emision` con esas facturas — es la
 * que fija el alcance de la captura posterior y aparece en la cola.
 */
export async function marcarFacturadas(
	ids: number[],
	canal: 'MULTIFACTURACION' | 'API' = 'MULTIFACTURACION'
): Promise<number> {
	if (ids.length === 0) return 0;

	const sinAdjunto = await facturasSinAdjuntoObligatorio(ids);
	if (sinAdjunto.length > 0) {
		throw new ErrorFactura(mensajeAdjuntosObligatorios(sinAdjunto));
	}

	const ahora = new Date();

	return db.transaction(async (tx) => {
		const enBandeja = await tx
			.select({ id: facturas.id, facturadoManual: facturas.facturadoManual })
			.from(facturas)
			.where(
				and(inArray(facturas.id, ids), eq(facturas.estado, 'BANDEJA'), isNull(facturas.eliminadoEn))
			);
		if (enBandeja.length === 0) return 0;

		// Las facturadas manualmente salen por su propia vía (MANUAL) y el
		// resto por el canal del lote; cada grupo genera su emisión.
		const gruposBase: { via: 'MULTIFACTURACION' | 'API' | 'MANUAL'; ids: number[] }[] = [
			{
				via: canal,
				ids: enBandeja.filter((fila) => !fila.facturadoManual).map((fila) => fila.id)
			},
			{
				via: 'MANUAL',
				ids: enBandeja.filter((fila) => fila.facturadoManual).map((fila) => fila.id)
			}
		];
		const grupos = gruposBase.filter((grupo) => grupo.ids.length > 0);

		let total = 0;
		for (const grupo of grupos) {
			const marcadas = await tx
				.update(facturas)
				.set({
					estado: 'FACTURADO',
					motivoPendiente: null,
					facturadoEn: ahora,
					facturadoPor: grupo.via,
					facturadoVisto: false,
					actualizadoEn: ahora
				})
				.where(
					and(
						inArray(facturas.id, grupo.ids),
						eq(facturas.estado, 'BANDEJA'),
						isNull(facturas.eliminadoEn)
					)
				)
				.returning({ id: facturas.id });

			if (marcadas.length === 0) continue;

			// La emisión nace acá: define qué facturas (y en qué orden) salieron.
			const [emision] = await tx
				.insert(emisiones)
				.values({ cantidad: marcadas.length, via: grupo.via })
				.returning({ id: emisiones.id });

			await tx.insert(emisionFacturas).values(
				marcadas.map((fila, indice) => ({
					emisionId: emision.id,
					facturaId: fila.id,
					orden: indice + 1
				}))
			);
			total += marcadas.length;
		}

		return total;
	});
}

/**
 * Marca como "vistos" los envíos a facturar: dejan de aparecer en el modal.
 * No borra nada, solo oculta el registro del histórico.
 */
export async function marcarEnviosVistos(ids: number[]): Promise<number> {
	if (ids.length === 0) return 0;

	const marcadas = await db
		.update(facturas)
		.set({ facturadoVisto: true })
		.where(and(inArray(facturas.id, ids), isNull(facturas.eliminadoEn)))
		.returning({ id: facturas.id });

	return marcadas.length;
}

/** Borrado lógico por lote: la factura queda como ELIMINADO. */
export async function eliminarFacturas(ids: number[]): Promise<number> {
	if (ids.length === 0) return 0;

	const ahora = new Date();
	const eliminadas = await db
		.update(facturas)
		.set({ estado: 'ELIMINADO', eliminadoEn: ahora, actualizadoEn: ahora })
		.where(and(inArray(facturas.id, ids), isNull(facturas.eliminadoEn)))
		.returning({ id: facturas.id });

	return eliminadas.length;
}
