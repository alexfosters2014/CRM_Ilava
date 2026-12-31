import { json } from '@sveltejs/kit';
import { catalogosRepositorio, facturasRepositorio } from '#lib/server/repositorios/index.ts';
import { resolverGrupoFacturacion } from '#lib/server/servicios/importar-facturas.ts';
import type { RequestHandler } from './$types';

/** Factura importada (agrupada) que viaja desde el modal. */
export interface FacturaImportadaPayload {
	clave: string;
	contacto: string;
	agrupador: string;
	fecha: string | null;
	serie: string | null;
	moneda: string | null;
	tipoComprobante: string | null;
	tipoPrecio: string | null;
	comentario: string | null;
	detalleAuxiliar?: string | null;
	informacionAdicional: string | null;
	idCompra: string | null;
	vencimiento: string | null;
	idCliente: string | null;
	grupoFacturacion: string | null;
	lineas: Array<{ codigo: string; detalle: string; cantidad: number; importeUnitario: number }>;
}

export interface CambioImportacion {
	/** Sustituye una factura original existente. */
	accion: 'SUSTITUIR';
	facturaId: number;
	importada: FacturaImportadaPayload;
}

export interface AltaImportacion {
	/** Da de alta una factura nueva porque no había original parecida. */
	accion: 'ALTA';
	importada: FacturaImportadaPayload;
	servicioId: number;
}

export type CambioDeImportacion = CambioImportacion | AltaImportacion;

export interface ResultadoCambio {
	accion: 'SUSTITUIR' | 'ALTA';
	clave: string;
	ok: boolean;
	facturaId?: number;
	error?: string;
}

/**
 * POST /api/facturas/importar
 *
 * Aplica los cambios marcados en el modal de importación:
 * - `SUSTITUIR`: pisa la factura original con los valores de la planilla.
 * - `ALTA`: crea una factura nueva (con el servicio elegido/sugerido) con los
 *   valores de la planilla.
 *
 * Regla de piso: en una sustitución, los CAMPOS AUXILIARES (EFactura: ID Compra,
 * UTE fecha vencimiento, Detalle, Información Adicional) se pisan aunque la
 * planilla venga vacía; el resto de la cabecera solo se pisa si tiene valor.
 *
 * Body: { cambios: CambioDeImportacion[] }
 */
export const POST: RequestHandler = async ({ request }) => {
	let cuerpo: unknown;
	try {
		cuerpo = await request.json();
	} catch {
		return json({ error: 'El cuerpo debe ser JSON válido' }, { status: 400 });
	}

	const cambios = (cuerpo as { cambios?: CambioDeImportacion[] })?.cambios;
	if (!Array.isArray(cambios) || cambios.length === 0) {
		return json({ error: 'No hay facturas marcadas para aplicar' }, { status: 400 });
	}

	const resultados: ResultadoCambio[] = [];
	let sustituidas = 0;
	let creadas = 0;

	for (const cambio of cambios) {
		try {
			if (cambio.accion === 'ALTA') {
				const nueva = await darDeAlta(cambio.importada, cambio.servicioId);
				creadas++;
				resultados.push({ accion: 'ALTA', clave: cambio.importada.clave, ok: true, facturaId: nueva.id });
			} else {
				await sustituir(cambio.facturaId, cambio.importada);
				sustituidas++;
				resultados.push({ accion: 'SUSTITUIR', clave: cambio.importada.clave, ok: true, facturaId: cambio.facturaId });
			}
		} catch (error) {
			const mensaje = error instanceof Error ? error.message : 'Error al aplicar el cambio';
			resultados.push({
				accion: cambio.accion,
				clave: cambio.importada?.clave ?? '',
				ok: false,
				error: mensaje
			});
		}
	}

	return json(
		{ sustituidas, creadas, resultados },
		{ status: sustituidas + creadas > 0 ? 200 : 400 }
	);
};

/** Alta nueva: arma los datos de la factura manual y la crea. */
async function darDeAlta(importada: FacturaImportadaPayload, servicioId: number): Promise<{ id: number }> {
	if (!importada?.lineas?.length) throw new Error('La planilla no trae líneas para esta factura');
	const moneda = importada.moneda === '$' || importada.moneda === 'USD' ? importada.moneda : null;
	if (!moneda) throw new Error('La planilla no trae una moneda válida ($ o USD)');
	if (!importada.fecha) throw new Error('La planilla no trae fecha');
	if (!importada.tipoComprobante) throw new Error('La planilla no trae tipo de comprobante');
	if (!importada.tipoPrecio) throw new Error('La planilla no trae tipo de precio');
	if (!importada.serie) throw new Error('La planilla no trae serie');
	if (!importada.comentario?.trim()) throw new Error('La planilla no trae adenda / comentario general');
	if (!Number.isInteger(servicioId) || servicioId <= 0) throw new Error('Elegí el servicio de la factura');

	const creada = await facturasRepositorio.crearFacturaManual({
		servicioId,
		periodo: importada.fecha.slice(0, 7),
		fecha: importada.fecha,
		tipoComprobante: importada.tipoComprobante,
		tipoPrecio: importada.tipoPrecio,
		serie: importada.serie,
		moneda,
		comentarioGeneral: importada.comentario,
		idCliente: importada.idCliente && /^\d+$/.test(importada.idCliente) ? Number(importada.idCliente) : null,
		idCompra: importada.idCompra ?? null,
		detalleAuxiliar: importada.detalleAuxiliar ?? null,
		uteVencimiento: importada.vencimiento ?? null,
		informacionAdicional: importada.informacionAdicional ?? null,
		envioFactura: 'SIEMPRE',
		lineas: importada.lineas.map((l) => ({
			codigo: l.codigo,
			cantidad: l.cantidad,
			importeUnitario: l.importeUnitario,
			detalle: l.detalle
		}))
	});
	return { id: creada.id };
}

async function sustituir(facturaId: number, importada: FacturaImportadaPayload): Promise<void> {
	const facturas = await facturasRepositorio.listarFacturas();
	const original = facturas.find((f) => f.id === facturaId);
	if (!original) throw new Error('La factura no existe');
	if (original.estado !== 'PROCESO' && original.estado !== 'PENDIENTE') {
		throw new Error('La factura ya no es editable');
	}
	if (!importada?.lineas?.length) {
		throw new Error('La planilla no trae líneas para esta factura');
	}

	// 0) Validar el Grupo Facturación ANTES de tocar nada: la planilla lo trae
	//    por nombre (exportador de 20 columnas). Se resuelve contra el catálogo
	//    vigente; si no existe o está desactivado no se adivina y no se aplica
	//    un cambio a medias.
	const grupoNombre = (importada.grupoFacturacion ?? '').trim();
	let grupoId: number | undefined;
	if (grupoNombre) {
		const catalogos = await catalogosRepositorio.listarCatalogos();
		const grupo = resolverGrupoFacturacion(grupoNombre, catalogos.grupos);
		if (!grupo) {
			throw new Error(`El grupo de facturación "${grupoNombre}" no existe o está desactivado`);
		}
		grupoId = grupo.id;
	}

	// 1) Líneas primero (la factura nunca queda vacía):
	//    a) emparejar por código y actualizar;
	//    b) las importadas sin par se agregan como nuevas;
	//    c) las originales sin par se quitan (hasta la última, ya hay nuevas).
	const usadas = new Set<number>();
	const lineasOriginales = [...original.lineas];
	for (const imp of importada.lineas) {
		const par = lineasOriginales.find((l) => !usadas.has(l.id) && String(l.codigo).trim() === imp.codigo.trim());
		if (par) {
			usadas.add(par.id);
			await facturasRepositorio.actualizarLinea(facturaId, par.id, {
				codigo: imp.codigo,
				cantidad: imp.cantidad,
				importeUnitario: imp.importeUnitario,
				detalle: imp.detalle
			});
		} else {
			await facturasRepositorio.agregarLinea(facturaId, {
				codigo: imp.codigo,
				cantidad: imp.cantidad,
				importeUnitario: imp.importeUnitario,
				detalle: imp.detalle
			});
		}
	}
	for (const linea of lineasOriginales.filter((l) => !usadas.has(l.id))) {
		await facturasRepositorio.eliminarLineaDefinitivo(facturaId, linea.id, { permitirUltima: true });
	}

	// 2) Cabecera:
	//    - Campos auxiliares (ID Compra, UTE fecha vencimiento, Detalle,
	//      Información Adicional): se PISAN aunque la planilla venga vacía.
	//    - Resto de la cabecera: solo se pisa si la planilla trae valor.
	const cabecera: Record<string, unknown> = {
		contactoFacturacion: importada.contacto || original.contactoFacturacion,
		idCompra: importada.idCompra ?? null,
		uteVencimiento: importada.vencimiento ?? null,
		detalleAuxiliar: importada.detalleAuxiliar ?? null,
		informacionAdicional: importada.informacionAdicional ?? null
	};
	if (importada.comentario != null) cabecera.comentarioGeneral = importada.comentario;
	if (importada.tipoComprobante != null) cabecera.tipoComprobante = importada.tipoComprobante;
	if (importada.tipoPrecio != null) cabecera.tipoPrecio = importada.tipoPrecio;
	if (importada.serie != null) cabecera.serie = importada.serie;
	if (importada.fecha != null) cabecera.fecha = importada.fecha;
	if (importada.moneda != null) cabecera.moneda = importada.moneda;
	if (importada.idCliente && /^\d+$/.test(importada.idCliente)) {
		cabecera.idCliente = Number(importada.idCliente);
	}
	if (grupoId != null) cabecera.grupoId = grupoId;
	await facturasRepositorio.actualizarFactura(facturaId, cabecera);
}
