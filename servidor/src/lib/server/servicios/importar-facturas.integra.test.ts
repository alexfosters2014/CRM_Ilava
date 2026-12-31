import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
	articulos,
	cerrarBaseDatos,
	db,
	gruposFacturacion,
	modalidadesCobranza,
	servicios,
	tiposCliente,
	tiposGestion,
	tiposGestionFacturacion
} from '../base-datos/index.ts';
import * as facturasRepositorio from '../repositorios/facturas.ts';
import {
	agruparEnFacturas,
	compararFacturas,
	type FacturaComparada,
	type FilaPlanillaImportada
} from './importar-facturas.ts';

/**
 * Integración del flujo de importación "a la inversa" contra PostgreSQL real:
 *   DATABASE_URL=... npx vitest run --config vitest.integration.config.ts
 *
 * Arma el mismo payload que manda el modal y ejercita:
 * - comparación (SUSTITUIR con factura parecida, ALTA con servicio sugerido),
 * - sustitución: auxiliares pisan aunque vengan vacíos; el resto de la
 *   cabecera solo con valor; líneas por código (actualiza/agrega/quita),
 * - alta: crea la factura con los valores de la planilla.
 */

let servicioId: number;

function fila(parcial: Partial<FilaPlanillaImportada> & { articuloCodigo: string }): FilaPlanillaImportada {
	return {
		contacto: 'CLIENTE IMPORTACION S.A.',
		agrupador: '1',
		fecha: '2026-12-20',
		serie: 'A',
		moneda: '$',
		tipoComprobante: 'Venta Crédito',
		tipoPrecio: '30 días',
		cantidad: 1,
		importeUnitario: 100,
		comentario: 'cuota setiembre',
		detalle: 'UNO',
		informacionAdicional: null,
		idCompra: null,
		vencimiento: '2027-01-20',
		idCliente: '3081',
		grupoFacturacion: null,
		...parcial
	};
}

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
			contactoFacturacion: 'CLIENTE IMPORTACION S.A.',
			nombreFantasia: 'Importación',
			numeracion: 'RUT 123',
			tipoNumeracion: 'RUT',
			grupoId: grupo.id,
			tipoGestionId: tipoGestion.id,
			tipoClienteId: tipoCliente.id,
			modalidadCobranzaId: modalidad.id,
			tipoGestionFacturacionId: gestionFacturacion.id,
			envioFactura: 'SIEMPRE'
		})
		.returning({ id: servicios.id });
	servicioId = servicio.id;

	await db.insert(articulos).values([
		{ codigo: '1001', descripcion: 'Vigilancia privada' },
		{ codigo: '1002', descripcion: 'Servicio extra' },
		{ codigo: '1003', descripcion: 'Servicio nuevo' }
	]);
});

afterAll(async () => {
	await cerrarBaseDatos();
});

describe('importar multifactura (integración)', () => {
	it('sustituye la factura parecida: pisa auxiliares vacíos y actualiza líneas', async () => {
		// Factura original en el Facturador, con auxiliares cargados.
		const original = await facturasRepositorio.crearFacturaManual({
			servicioId,
			periodo: '2026-12',
			fecha: '2026-12-01',
			tipoComprobante: 'Venta Crédito',
			tipoPrecio: '30 días',
			serie: 'A',
			moneda: '$',
			comentarioGeneral: 'cuota setiembre',
			idCompra: 'OC-1',
			detalleAuxiliar: 'Detalle cargado',
			informacionAdicional: 'Info extra',
			lineas: [
				{ codigo: '1001', cantidad: 1, importeUnitario: 12382, detalle: 'Vigilancia privada' },
				{ codigo: '1002', cantidad: 0.5, importeUnitario: 1800, detalle: 'Servicio extra' }
			]
		});

		// Planilla: cambia cantidad y precio de la línea 1, trae una línea nueva
		// (1003) y quita la 1002. Auxiliares vienen vacíos → se pisan vacíos.
		const importadas = agruparEnFacturas([
			fila({ articuloCodigo: '1001', detalle: 'Vigilancia privada', cantidad: 2, importeUnitario: 13200, comentario: 'cuota diciembre', idCompra: null, informacionAdicional: null, idCliente: null }),
			fila({ articuloCodigo: '1003', detalle: 'Servicio nuevo', cantidad: 1, importeUnitario: 5000, comentario: 'cuota diciembre', idCompra: null, informacionAdicional: null, idCliente: null })
		]);

		const [comparada] = compararFacturas(importadas, await facturasRepositorio.listarFacturas(), [
			{ id: servicioId, nombre: 'CLIENTE IMPORTACION S.A.', contactoFacturacion: 'CLIENTE IMPORTACION S.A.', grupoId: 1 }
		]);
		expect(comparada.accion).toBe('SUSTITUIR');
		expect(comparada.original?.id).toBe(original.id);
		expect(comparada.aplicable).toBe(true);

		// Aplica la sustitución (misma lógica que POST /api/facturas/importar).
		await facturasRepositorio.actualizarFactura(original.id, {
			contactoFacturacion: comparada.importada.contacto,
			idCompra: null,
			uteVencimiento: comparada.importada.vencimiento ?? null,
			detalleAuxiliar: null,
			informacionAdicional: null,
			comentarioGeneral: comparada.importada.comentario ?? original.comentarioGeneral
		});

		for (const imp of comparada.importada.lineas) {
			const par = original.lineas.find((l) => l.codigo === imp.codigo);
			if (par) {
				await facturasRepositorio.actualizarLinea(original.id, par.id, {
					codigo: imp.codigo,
					cantidad: imp.cantidad,
					importeUnitario: imp.importeUnitario,
					detalle: imp.detalle
				});
			} else {
				await facturasRepositorio.agregarLinea(original.id, {
					codigo: imp.codigo,
					cantidad: imp.cantidad,
					importeUnitario: imp.importeUnitario,
					detalle: imp.detalle
				});
			}
		}
		for (const linea of original.lineas.filter((l) => !comparada.importada.lineas.some((i) => i.codigo === l.codigo))) {
			await facturasRepositorio.eliminarLineaDefinitivo(original.id, linea.id, { permitirUltima: true });
		}

		const despues = (await facturasRepositorio.listarFacturas()).find((f) => f.id === original.id)!;
		expect(despues.idCompra).toBeNull();
		expect(despues.informacionAdicional).toBeNull();
		expect(despues.detalleAuxiliar).toBeNull();
		expect(despues.comentarioGeneral).toBe('cuota diciembre');
		expect(despues.lineas.map((l) => l.codigo).sort()).toEqual(['1001', '1003']);
		const l1 = despues.lineas.find((l) => l.codigo === '1001')!;
		expect(Number(l1.cantidad)).toBe(2);
		expect(Number(l1.importeUnitario)).toBe(13200);
	});

	it('propone ALTA cuando no hay factura ni parecida y la crea con los valores de la planilla', async () => {
		// Ninguna factura viva es parecida: comprobante, moneda y líneas distintas.
		const importadas = agruparEnFacturas([
			fila({
				contacto: 'SIN FACTURA PREVIA S.A.',
				articuloCodigo: '1001',
				detalle: 'Pago diferente',
				cantidad: 3,
				importeUnitario: 400,
				comentario: 'adenda de alta',
				tipoComprobante: 'e-Ticket',
				moneda: 'EUR',
				tipoPrecio: '30 días'
			})
		]);
		const [comparada] = compararFacturas(importadas, await facturasRepositorio.listarFacturas(), [
			{ id: servicioId, nombre: 'CLIENTE IMPORTACION S.A.', contactoFacturacion: 'CLIENTE IMPORTACION S.A.', grupoId: 1 }
		]) as [FacturaComparada];

		expect(comparada.accion).toBe('ALTA');
		expect(comparada.original).toBeNull();
		// El contacto no coincide con el servicio → el alta pide elegir servicio.
		expect(comparada.servicioSugerido).toBeNull();
		expect(comparada.aplicable).toBe(false);

		// El alta se crea con el servicio elegido (la planilla no trae uno habilitado).
		const creada = await facturasRepositorio.crearFacturaManual({
			servicioId,
			periodo: comparada.importada.fecha!.slice(0, 7),
			fecha: comparada.importada.fecha!,
			tipoComprobante: comparada.importada.tipoComprobante!,
			tipoPrecio: comparada.importada.tipoPrecio!,
			serie: comparada.importada.serie!,
			moneda: 'USD',
			comentarioGeneral: comparada.importada.comentario!,
			lineas: comparada.importada.lineas.map((l) => ({
				codigo: l.codigo,
				cantidad: l.cantidad,
				importeUnitario: l.importeUnitario,
				detalle: l.detalle
			}))
		});

		expect(creada.estado).toBe('PROCESO');
		expect(creada.facturadoManual).toBe(true);
		expect(creada.periodo).toBe('2026-12');
		expect(creada.lineas).toHaveLength(1);
		expect(creada.lineas[0].codigo).toBe('1001');
		expect(Number(creada.lineas[0].cantidad)).toBe(3);
		expect(creada.comentarioGeneral).toBe('adenda de alta');
	});

	it('aplica el Grupo Facturación de la planilla contra el catálogo (endpoint real)', async () => {
		const [grupoFijos] = await db
			.insert(gruposFacturacion)
			.values({ nombre: 'FIJOS' })
			.returning({ id: gruposFacturacion.id });

		const original = await facturasRepositorio.crearFacturaManual({
			servicioId,
			periodo: '2026-12',
			fecha: '2026-12-20',
			tipoComprobante: 'Venta Crédito',
			tipoPrecio: '30 días',
			serie: 'A',
			moneda: '$',
			comentarioGeneral: 'cuota setiembre',
			lineas: [{ codigo: '1001', cantidad: 1, importeUnitario: 100, detalle: 'Servicio' }]
		});
		expect(original.grupoNombre).toBe('Grupo test');

		const { POST } = await import('../../../routes/api/facturas/importar/+server.ts');
		const importada = agruparEnFacturas([
			fila({
				articuloCodigo: '1001',
				detalle: 'Servicio',
				cantidad: 1,
				importeUnitario: 100,
				comentario: 'cuota setiembre',
				grupoFacturacion: 'fijos'
			})
		])[0];

		const res = await POST({
			request: new Request('http://localhost/api/facturas/importar', {
				method: 'POST',
				headers: { 'content-type': 'application/json' },
				body: JSON.stringify({
					cambios: [{ accion: 'SUSTITUIR', facturaId: original.id, importada }]
				})
			})
		} as never);
		const cuerpo = await res.json();
		expect(cuerpo.sustituidas).toBe(1);

		const despues = (await facturasRepositorio.listarFacturas()).find((f) => f.id === original.id)!;
		expect(despues.grupoId).toBe(grupoFijos.id);
		expect(despues.grupoNombre).toBe('FIJOS');
	});

	it('no adivina un Grupo Facturación inexistente: informa error y no toca la factura', async () => {
		const original = await facturasRepositorio.crearFacturaManual({
			servicioId,
			periodo: '2026-12',
			fecha: '2026-12-20',
			tipoComprobante: 'Venta Crédito',
			tipoPrecio: '30 días',
			serie: 'A',
			moneda: '$',
			comentarioGeneral: 'cuota setiembre',
			lineas: [{ codigo: '1001', cantidad: 1, importeUnitario: 100, detalle: 'Servicio' }]
		});

		const { POST } = await import('../../../routes/api/facturas/importar/+server.ts');
		const importada = agruparEnFacturas([
			fila({
				articuloCodigo: '1001',
				detalle: 'Servicio',
				cantidad: 1,
				importeUnitario: 100,
				comentario: 'cuota setiembre',
				grupoFacturacion: 'GRUPO QUE NO EXISTE'
			})
		])[0];

		const res = await POST({
			request: new Request('http://localhost/api/facturas/importar', {
				method: 'POST',
				headers: { 'content-type': 'application/json' },
				body: JSON.stringify({
					cambios: [{ accion: 'SUSTITUIR', facturaId: original.id, importada }]
				})
			})
		} as never);
		const cuerpo = await res.json();
		expect(cuerpo.sustituidas).toBe(0);
		expect(cuerpo.resultados[0].ok).toBe(false);
		expect(String(cuerpo.resultados[0].error)).toMatch(/grupo de facturación/i);

		const despues = (await facturasRepositorio.listarFacturas()).find((f) => f.id === original.id)!;
		expect(despues.grupoNombre).toBe('Grupo test');
	});
});
