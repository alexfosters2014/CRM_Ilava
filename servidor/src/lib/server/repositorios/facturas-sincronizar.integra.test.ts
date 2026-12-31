import { eq, sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
	articulos,
	cerrarBaseDatos,
	db,
	facturas,
	facturaLineas,
	gruposFacturacion,
	modalidadesCobranza,
	monedas,
	plantillas,
	plantillasLineas,
	servicios,
	tiposCliente,
	tiposComprobantes,
	tiposGestion,
	tiposGestionFacturacion,
	tiposPrecios
} from '../base-datos/index.ts';
import { sincronizarFacturaConPlantilla } from './facturas.ts';

/**
 * Prueba de integración de la sincronización de una factura con su plantilla
 * de origen contra PostgreSQL real:
 *   DATABASE_URL=... npx vitest run --config vitest.integration.config.ts
 */

let facturaProcesoId: number;
let facturaManualId: number;
let facturaBandejaId: number;
let facturaPlantillaEliminadaId: number;
let facturaPlantillaSinLineasId: number;

beforeAll(async () => {
	await db.execute(
		sql`truncate table factura_lineas, facturas, plantillas_lineas, plantillas, servicios, articulos, grupos_facturacion, tipos_gestion, tipos_cliente, modalidades_cobranza, tipos_gestion_facturacion, monedas, tipos_comprobantes, tipos_precios restart identity cascade`
	);

	const [grupoServicio] = await db
		.insert(gruposFacturacion)
		.values({ nombre: 'Grupo servicio' })
		.returning({ id: gruposFacturacion.id });
	const [grupoPlantilla] = await db
		.insert(gruposFacturacion)
		.values({ nombre: 'Grupo plantilla' })
		.returning({ id: gruposFacturacion.id });
	const [tipoGestion] = await db
		.insert(tiposGestion)
		.values({ nombre: 'NORMAL' })
		.returning({ id: tiposGestion.id });
	const [tipoCliente] = await db
		.insert(tiposCliente)
		.values({ nombre: 'EMPRESA' })
		.returning({ id: tiposCliente.id });
	const [modalidad] = await db
		.insert(modalidadesCobranza)
		.values({ nombre: 'TRANSFERENCIA' })
		.returning({ id: modalidadesCobranza.id });
	const [gestionFacturacion] = await db
		.insert(tiposGestionFacturacion)
		.values({ nombre: 'NORMAL' })
		.returning({ id: tiposGestionFacturacion.id });

	const [, monedaDolar] = await db
		.insert(monedas)
		.values([{ codigo: '$' }, { codigo: 'USD' }])
		.returning({ id: monedas.id });
	const [, comprobanteFactura] = await db
		.insert(tiposComprobantes)
		.values([{ nombre: 'Venta Crédito' }, { nombre: 'e-Factura' }])
		.returning({ id: tiposComprobantes.id });
	const [, precioContado] = await db
		.insert(tiposPrecios)
		.values([{ nombre: '30 dias' }, { nombre: 'Contado' }])
		.returning({ id: tiposPrecios.id });

	const [servicio] = await db
		.insert(servicios)
		.values({
			contactoFacturacion: 'Cliente Nuevo SA',
			nombreFantasia: 'Nuevo',
			numeracion: 'RUT 555',
			tipoNumeracion: 'RUT',
			grupoId: grupoServicio.id,
			tipoGestionId: tipoGestion.id,
			tipoClienteId: tipoCliente.id,
			modalidadCobranzaId: modalidad.id,
			tipoGestionFacturacionId: gestionFacturacion.id,
			comentarioGestionFacturacion: 'Gestión nueva'
		})
		.returning({ id: servicios.id });

	const [articuloUno, articuloDos, articuloTres] = await db
		.insert(articulos)
		.values([
			{ codigo: '1001', descripcion: 'Artículo uno' },
			{ codigo: '1002', descripcion: 'Artículo dos' },
			{ codigo: '1003', descripcion: 'Artículo tres' }
		])
		.returning({ id: articulos.id });

	const [plantilla] = await db
		.insert(plantillas)
		.values({
			servicioId: servicio.id,
			grupoId: grupoPlantilla.id,
			agrupador: 'AGR-1',
			serie: 'B',
			monedaId: monedaDolar.id,
			tipoComprobanteId: comprobanteFactura.id,
			tipoPrecioId: precioContado.id,
			idCliente: 99,
			comentarioGeneral: 'Adenda nueva',
			novedad: 'Novedad nueva',
			idCompra: 'OC-2',
			detalleAuxiliar: 'Detalle nuevo',
			uteVencimiento: '2027-02-10',
			informacionAdicional: 'Info nueva',
			llevaAdjuntos: true,
			etiquetaEnvio: 'MELO',
			correoEnvio: 'nuevo@example.com',
			envioFactura: 'NUNCA'
		})
		.returning({ id: plantillas.id });

	await db.insert(plantillasLineas).values([
		{
			plantillaId: plantilla.id,
			articuloId: articuloDos.id,
			cantidad: '3',
			importeUnitario: '120.50',
			detalle: 'Detalle P2',
			comentario: 'Comentario P2'
		},
		{
			plantillaId: plantilla.id,
			articuloId: articuloTres.id,
			cantidad: '1',
			importeUnitario: '50.75',
			detalle: null,
			comentario: null
		}
	]);

	const datosFactura = {
		grupoId: grupoServicio.id,
		plantillaId: plantilla.id,
		servicioId: servicio.id,
		contactoFacturacion: 'Cliente Viejo SA',
		nombreFantasia: 'Viejo',
		numeracion: 'RUT 111',
		tipoNumeracion: 'RUT',
		tipoGestion: 'NORMAL',
		tipoCliente: 'EMPRESA',
		modalidadCobranza: 'TRANSFERENCIA',
		tipoGestionFacturacion: 'NORMAL',
		comentarioGestionFacturacion: 'Gestión vieja',
		moneda: '$',
		tipoComprobante: 'Venta Crédito',
		tipoPrecio: '30 dias',
		idCliente: 42,
		fecha: '2026-11-15',
		estado: 'PROCESO',
		llevaAdjuntos: false,
		etiquetaEnvio: null,
		etiquetaId: null,
		correoEnvio: null,
		envioFactura: 'SIEMPRE' as const,
		serie: 'A',
		comentarioGeneral: 'Adenda vieja',
		novedad: 'Novedad vieja',
		idCompra: 'OC-1',
		detalleAuxiliar: 'Detalle viejo',
		uteVencimiento: '2026-12-15',
		informacionAdicional: 'Info vieja',
		numero: '999',
		ordenManual: 3
	};

	const [fProceso] = await db
		.insert(facturas)
		.values({ ...datosFactura, periodo: '2026-11' })
		.returning({ id: facturas.id });
	facturaProcesoId = fProceso.id;
	await db.insert(facturaLineas).values([
		{
			facturaId: fProceso.id,
			articuloId: articuloUno.id,
			codigo: '1001',
			descripcion: 'Artículo uno',
			cantidad: '1',
			importeUnitario: '10.00',
			detalle: 'Línea vieja uno'
		},
		{
			facturaId: fProceso.id,
			articuloId: articuloDos.id,
			codigo: '1002',
			descripcion: 'Artículo dos',
			cantidad: '9',
			importeUnitario: '20.00',
			detalle: 'Línea vieja dos'
		}
	]);

	const [fManual] = await db
		.insert(facturas)
		.values({
			...datosFactura,
			plantillaId: null,
			facturadoManual: true,
			periodo: '2026-12'
		})
		.returning({ id: facturas.id });
	facturaManualId = fManual.id;
	await db.insert(facturaLineas).values({
		facturaId: fManual.id,
		articuloId: articuloUno.id,
		codigo: '1001',
		descripcion: 'Artículo uno',
		cantidad: '1',
		importeUnitario: '10.00'
	});

	const [fBandeja] = await db
		.insert(facturas)
		.values({ ...datosFactura, estado: 'BANDEJA', periodo: '2026-10' })
		.returning({ id: facturas.id });
	facturaBandejaId = fBandeja.id;

	const [plantillaEliminada] = await db
		.insert(plantillas)
		.values({
			servicioId: servicio.id,
			agrupador: 'AGR-ELIMINADA',
			eliminadoEn: new Date()
		})
		.returning({ id: plantillas.id });
	const [fEliminada] = await db
		.insert(facturas)
		.values({
			...datosFactura,
			plantillaId: plantillaEliminada.id,
			periodo: '2026-09'
		})
		.returning({ id: facturas.id });
	facturaPlantillaEliminadaId = fEliminada.id;

	const [plantillaSinLineas] = await db
		.insert(plantillas)
		.values({ servicioId: servicio.id, agrupador: 'AGR-VACIA' })
		.returning({ id: plantillas.id });
	const [fSinLineas] = await db
		.insert(facturas)
		.values({
			...datosFactura,
			plantillaId: plantillaSinLineas.id,
			periodo: '2026-08'
		})
		.returning({ id: facturas.id });
	facturaPlantillaSinLineasId = fSinLineas.id;
});

afterAll(async () => {
	await cerrarBaseDatos();
});

describe('sincronizarFacturaConPlantilla', () => {
	it('actualiza cabecera, snapshot del servicio y reemplaza líneas, preservando lo propio de la factura', async () => {
		const sincronizada = await sincronizarFacturaConPlantilla(facturaProcesoId);

		expect(sincronizada.id).toBe(facturaProcesoId);
		expect(sincronizada.grupoNombre).toBe('Grupo plantilla');
		expect(sincronizada.contactoFacturacion).toBe('Cliente Nuevo SA');
		expect(sincronizada.nombreFantasia).toBe('Nuevo');
		expect(sincronizada.numeracion).toBe('RUT 555');
		expect(sincronizada.comentarioGestionFacturacion).toBe('Gestión nueva');
		expect(sincronizada.moneda).toBe('USD');
		expect(sincronizada.tipoComprobante).toBe('e-Factura');
		expect(sincronizada.tipoPrecio).toBe('Contado');
		expect(sincronizada.idCliente).toBe(99);
		expect(sincronizada.serie).toBe('B');
		expect(sincronizada.comentarioGeneral).toBe('Adenda nueva');
		expect(sincronizada.novedad).toBe('Novedad nueva');
		expect(sincronizada.idCompra).toBe('OC-2');
		expect(sincronizada.detalleAuxiliar).toBe('Detalle nuevo');
		expect(sincronizada.uteVencimiento).toBe('2027-02-10');
		expect(sincronizada.informacionAdicional).toBe('Info nueva');
		expect(sincronizada.llevaAdjuntos).toBe(true);
		expect(sincronizada.etiquetaEnvio).toBe('MELO');
		expect(sincronizada.correoEnvio).toBe('nuevo@example.com');
		expect(sincronizada.envioFactura).toBe('NUNCA');

		// Lo propio de la factura no se toca.
		expect(sincronizada.periodo).toBe('2026-11');
		expect(sincronizada.fecha).toBe('2026-11-15');
		expect(sincronizada.estado).toBe('PROCESO');
		expect(sincronizada.numero).toBe('999');
		expect(sincronizada.ordenManual).toBe(3);
		expect(sincronizada.plantillaId).toBe(1);

		// Las líneas son las de la plantilla (1002 y 1003), no las viejas.
		expect(sincronizada.lineas.map((linea) => linea.codigo)).toEqual(['1002', '1003']);
		expect(sincronizada.lineas.map((linea) => linea.cantidad)).toEqual(['3.000', '1.000']);
		expect(sincronizada.lineas.map((linea) => linea.importeUnitario)).toEqual(['120.50', '50.75']);
		expect(sincronizada.lineas[0].detalle).toBe('Detalle P2');
		expect(sincronizada.lineas[0].comentario).toBe('Comentario P2');
		expect(sincronizada.lineas[1].detalle).toBeNull();

		const lineasDb = await db
			.select({ codigo: facturaLineas.codigo })
			.from(facturaLineas)
			.where(eq(facturaLineas.facturaId, facturaProcesoId));
		expect(lineasDb.map((linea) => linea.codigo).sort()).toEqual(['1002', '1003']);
	});

	it('rechaza una factura manual (sin plantilla)', async () => {
		await expect(sincronizarFacturaConPlantilla(facturaManualId)).rejects.toThrow(
			/no viene de una plantilla/i
		);
	});

	it('rechaza una factura que ya no es editable', async () => {
		await expect(sincronizarFacturaConPlantilla(facturaBandejaId)).rejects.toThrow(
			/no es editable/i
		);
	});

	it('rechaza cuando la plantilla de origen fue eliminada', async () => {
		await expect(sincronizarFacturaConPlantilla(facturaPlantillaEliminadaId)).rejects.toThrow(
			/ya no existe/i
		);
	});

	it('rechaza cuando la plantilla no tiene líneas', async () => {
		await expect(sincronizarFacturaConPlantilla(facturaPlantillaSinLineasId)).rejects.toThrow(
			/no tiene líneas/i
		);
	});
});
