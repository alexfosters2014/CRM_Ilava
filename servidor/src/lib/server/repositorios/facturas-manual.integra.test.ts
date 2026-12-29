import { eq, sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
	articulos,
	cerrarBaseDatos,
	db,
	facturaLineas,
	facturas,
	gruposFacturacion,
	modalidadesCobranza,
	servicios,
	tiposCliente,
	tiposGestion,
	tiposGestionFacturacion
} from '../base-datos/index.ts';
import { ErrorArticuloInexistente, crearFacturaManual, type DatosFacturaManual } from './facturas.ts';

/**
 * Prueba de integración de crearFacturaManual contra PostgreSQL real:
 *   DATABASE_URL=... npx vitest run --config vitest.integration.config.ts
 */

let servicioId: number;

const base: DatosFacturaManual = {
	servicioId: 0,
	periodo: '2026-12',
	fecha: '2026-12-31',
	tipoComprobante: 'Venta Crédito',
	tipoPrecio: '30 días',
	serie: 'A',
	moneda: '$',
	comentarioGeneral: 'Servicios prestados en diciembre',
	lineas: [{ codigo: '1001', cantidad: 2, importeUnitario: 150.5, detalle: 'Honorarios' }]
};

beforeAll(async () => {
	await db.execute(
		sql`truncate table factura_lineas, facturas, plantillas, servicios, articulos, grupos_facturacion, tipos_gestion, tipos_cliente, modalidades_cobranza, tipos_gestion_facturacion restart identity cascade`
	);

	const [grupo] = await db
		.insert(gruposFacturacion)
		.values({ nombre: 'Grupo test' })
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

	const [servicio] = await db
		.insert(servicios)
		.values({
			contactoFacturacion: 'Cliente Manual SA',
			nombreFantasia: 'Manual',
			numeracion: 'RUT 999',
			tipoNumeracion: 'RUT',
			grupoId: grupo.id,
			tipoGestionId: tipoGestion.id,
			tipoClienteId: tipoCliente.id,
			modalidadCobranzaId: modalidad.id,
			tipoGestionFacturacionId: gestionFacturacion.id,
			envioFactura: 'NUNCA'
		})
		.returning({ id: servicios.id });
	servicioId = servicio.id;

	await db
		.insert(articulos)
		.values([
			{ codigo: '1001', descripcion: 'Honorarios' },
			{ codigo: '1002', descripcion: 'Otros servicios' }
		]);
});

afterAll(async () => {
	await cerrarBaseDatos();
});

describe('crearFacturaManual', () => {
	it('rechaza adenda vacía', async () => {
		await expect(
			crearFacturaManual({ ...base, servicioId, comentarioGeneral: '   ' })
		).rejects.toThrow(/adenda/i);
	});

	it('rechaza sin líneas', async () => {
		await expect(crearFacturaManual({ ...base, servicioId, lineas: [] })).rejects.toThrow(
			/al menos una línea/i
		);
	});

	it('rechaza si ninguna línea tiene importe mayor a 0', async () => {
		await expect(
			crearFacturaManual({
				...base,
				servicioId,
				lineas: [
					{ codigo: '1001', cantidad: 2, importeUnitario: 0 },
					{ codigo: '1002', cantidad: 0, importeUnitario: 0 }
				]
			})
		).rejects.toThrow(/importe unitario mayor a 0/i);
	});

	it('rechaza cantidad negativa', async () => {
		await expect(
			crearFacturaManual({
				...base,
				servicioId,
				lineas: [{ codigo: '1001', cantidad: -1, importeUnitario: 10 }]
			})
		).rejects.toThrow(/cantidad/i);
	});

	it('rechaza código inexistente en artículos', async () => {
		await expect(
			crearFacturaManual({
				...base,
				servicioId,
				lineas: [{ codigo: 'XXXX', cantidad: 1, importeUnitario: 10 }]
			})
		).rejects.toBeInstanceOf(ErrorArticuloInexistente);
	});

	it('rechaza servicio inexistente', async () => {
		await expect(crearFacturaManual({ ...base, servicioId: 9999 })).rejects.toThrow(
			/servicio/i
		);
	});

	it('crea la factura manual con snapshot, líneas y sin plantilla', async () => {
		const creada = await crearFacturaManual({
			...base,
			servicioId,
			moneda: 'USD',
			idCliente: 1234,
			idCompra: 'OC-1',
			detalleAuxiliar: 'Detalle aux',
			uteVencimiento: '2026-12-30',
			informacionAdicional: 'Info extra',
			lineas: [
				{ codigo: '1001', cantidad: 2, importeUnitario: 150.5, detalle: 'Honorarios', comentario: 'c1' },
				{ codigo: '1002', cantidad: 0, importeUnitario: 0 }
			]
		});

		expect(creada.plantillaId).toBeNull();
		expect(creada.estado).toBe('PROCESO');
		expect(creada.servicioId).toBe(servicioId);
		expect(creada.contactoFacturacion).toBe('Cliente Manual SA');
		expect(creada.nombreFantasia).toBe('Manual');
		expect(creada.numeracion).toBe('RUT 999');
		expect(creada.tipoNumeracion).toBe('RUT');
		expect(creada.tipoGestion).toBe('NORMAL');
		expect(creada.tipoCliente).toBe('EMPRESA');
		expect(creada.modalidadCobranza).toBe('TRANSFERENCIA');
		expect(creada.tipoGestionFacturacion).toBe('NORMAL');
		expect(creada.moneda).toBe('USD');
		expect(creada.tipoComprobante).toBe('Venta Crédito');
		expect(creada.tipoPrecio).toBe('30 días');
		expect(creada.serie).toBe('A');
		expect(creada.idCliente).toBe(1234);
		expect(creada.fecha).toBe('2026-12-31');
		expect(creada.periodo).toBe('2026-12');
		expect(creada.comentarioGeneral).toBe('Servicios prestados en diciembre');
		expect(creada.idCompra).toBe('OC-1');
		expect(creada.detalleAuxiliar).toBe('Detalle aux');
		expect(creada.uteVencimiento).toBe('2026-12-30');
		expect(creada.informacionAdicional).toBe('Info extra');
		expect(creada.envioFactura).toBe('NUNCA');
		expect(creada.facturadoManual).toBe(true);
		expect(creada.llevaAdjuntos).toBe(false);
		expect(creada.lineas).toHaveLength(2);
		expect(creada.lineas[0].codigo).toBe('1001');
		expect(creada.lineas[0].cantidad).toBe('2.000');
		expect(creada.lineas[0].importeUnitario).toBe('150.50');
		expect(creada.lineas[0].detalle).toBe('Honorarios');
		expect(creada.lineas[0].comentario).toBe('c1');
		expect(creada.lineas[1].codigo).toBe('1002');
		expect(creada.lineas[1].cantidad).toBe('0.000');
		expect(creada.lineas[1].importeUnitario).toBe('0.00');

		const [fila] = await db
			.select({
				plantillaId: facturas.plantillaId,
				facturaOrigenId: facturas.facturaOrigenId,
				facturadoManual: facturas.facturadoManual
			})
			.from(facturas)
			.where(eq(facturas.id, creada.id));
		expect(fila).toEqual({ plantillaId: null, facturaOrigenId: null, facturadoManual: true });

		const lineas = await db
			.select({ id: facturaLineas.id })
			.from(facturaLineas)
			.where(eq(facturaLineas.facturaId, creada.id));
		expect(lineas).toHaveLength(2);
	});
});
