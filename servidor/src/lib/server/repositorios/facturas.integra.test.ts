import { and, asc, eq, sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
	articulos,
	cerrarBaseDatos,
	db,
	documentos,
	facturaLineas,
	facturas,
	gruposFacturacion,
	modalidadesCobranza,
	plantillas,
	servicios,
	tiposCliente,
	tiposGestion,
	tiposGestionFacturacion
} from '../base-datos/index.ts';
import { driveCarpetas, driveConexiones } from '../base-datos/esquemas/index.ts';
import { copiarFactura } from './facturas.ts';

/**
 * Prueba de integración de la copia de facturas del Facturador contra
 * PostgreSQL real:
 *   DATABASE_URL=... npx vitest run --config vitest.integration.config.ts
 *
 * Verifica que la copia conserva todos los datos y líneas, mantiene la misma
 * plantilla, queda en PROCESO y no arrastra documentos/adjuntos.
 */

let origenId: number;

beforeAll(async () => {
	await db.execute(
		sql`truncate table documentos, drive_carpetas, drive_conexiones, factura_lineas, facturas, plantillas, servicios, articulos, grupos_facturacion, tipos_gestion, tipos_cliente, modalidades_cobranza, tipos_gestion_facturacion restart identity cascade`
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
			contactoFacturacion: 'Cliente Original SA',
			grupoId: grupo.id,
			tipoGestionId: tipoGestion.id,
			tipoClienteId: tipoCliente.id,
			modalidadCobranzaId: modalidad.id,
			tipoGestionFacturacionId: gestionFacturacion.id
		})
		.returning({ id: servicios.id });

	const [plantilla] = await db
		.insert(plantillas)
		.values({ servicioId: servicio.id, agrupador: 'AGR-ORIGEN' })
		.returning({ id: plantillas.id });

	const [articuloUno, articuloDos] = await db
		.insert(articulos)
		.values([
			{ codigo: '1001', descripcion: 'Artículo uno' },
			{ codigo: '1002', descripcion: 'Artículo dos' }
		])
		.returning({ id: articulos.id });

	const [origen] = await db
		.insert(facturas)
		.values({
			grupoId: grupo.id,
			plantillaId: plantilla.id,
			periodo: '2026-11',
			servicioId: servicio.id,
			contactoFacturacion: 'Cliente Original SA',
			nombreFantasia: 'Original',
			numeracion: 'RUT 123',
			tipoNumeracion: 'RUT',
			tipoGestion: 'NORMAL',
			tipoCliente: 'EMPRESA',
			modalidadCobranza: 'TRANSFERENCIA',
			tipoGestionFacturacion: 'NORMAL',
			comentarioGestionFacturacion: 'Comentario gestión',
			moneda: 'USD',
			tipoComprobante: 'e-Factura',
			tipoPrecio: 'Precio lista',
			idCliente: 42,
			fecha: '2026-11-15',
			estado: 'PROCESO',
			llevaAdjuntos: true,
			etiquetaEnvio: 'MELO',
			correoEnvio: 'cliente@example.com',
			envioFactura: 'NUNCA',
			serie: 'A',
			comentarioGeneral: 'Comentario general',
			novedad: 'Novedad interna',
			idCompra: 'COMPRA-1',
			detalleAuxiliar: 'Detalle auxiliar',
			uteVencimiento: '2026-12-15',
			informacionAdicional: 'Info adicional'
		})
		.returning({ id: facturas.id });
	origenId = origen.id;

	await db.insert(facturaLineas).values([
		{
			facturaId: origen.id,
			articuloId: articuloUno.id,
			codigo: '1001',
			descripcion: 'Artículo uno',
			cantidad: '2.5',
			importeUnitario: '150.25',
			detalle: 'Detalle línea uno',
			comentario: 'Comentario línea uno'
		},
		{
			facturaId: origen.id,
			articuloId: articuloDos.id,
			codigo: '1002',
			descripcion: 'Artículo dos',
			cantidad: '1',
			importeUnitario: '99.99',
			detalle: null,
			comentario: null
		}
	]);

	const [conexion] = await db
		.insert(driveConexiones)
		.values({ nombre: 'Drive test', rootFolderId: 'root-test' })
		.returning({ id: driveConexiones.id });
	const [carpeta] = await db
		.insert(driveCarpetas)
		.values({
			conexionId: conexion.id,
			modulo: 'FACTURACION',
			clave: 'facturacion/2026/11',
			ruta: 'CRM/Facturacion/2026/11',
			driveFolderId: 'folder-test'
		})
		.returning({ id: driveCarpetas.id });
	await db.insert(documentos).values({
		conexionId: conexion.id,
		carpetaId: carpeta.id,
		modulo: 'FACTURACION',
		entidadTipo: 'FACTURA',
		entidadId: origen.id,
		periodo: '2026-11',
		driveFileId: 'drive-file-origen',
		nombreOriginal: 'adjunto.pdf',
		nombreDrive: 'adjunto.pdf',
		bytes: 100,
		sha256: 'sha-origen'
	});
});

afterAll(async () => {
	await cerrarBaseDatos();
});

describe('copiarFactura', () => {
	it('copia todos los datos y líneas, conserva la plantilla y no copia adjuntos', async () => {
		const copia = await copiarFactura(origenId);

		expect(copia.id).not.toBe(origenId);
		expect(copia.plantillaId).toBe(1);
		expect(copia.estado).toBe('PROCESO');
		expect(copia.contactoFacturacion).toBe('Cliente Original SA');
		expect(copia.nombreFantasia).toBe('Original');
		expect(copia.numeracion).toBe('RUT 123');
		expect(copia.tipoNumeracion).toBe('RUT');
		expect(copia.tipoGestion).toBe('NORMAL');
		expect(copia.tipoCliente).toBe('EMPRESA');
		expect(copia.modalidadCobranza).toBe('TRANSFERENCIA');
		expect(copia.tipoGestionFacturacion).toBe('NORMAL');
		expect(copia.comentarioGestionFacturacion).toBe('Comentario gestión');
		expect(copia.moneda).toBe('USD');
		expect(copia.tipoComprobante).toBe('e-Factura');
		expect(copia.tipoPrecio).toBe('Precio lista');
		expect(copia.idCliente).toBe(42);
		expect(copia.fecha).toBe('2026-11-15');
		expect(copia.llevaAdjuntos).toBe(true);
		expect(copia.etiquetaEnvio).toBe('MELO');
		expect(copia.correoEnvio).toBe('cliente@example.com');
		expect(copia.envioFactura).toBe('NUNCA');
		expect(copia.serie).toBe('A');
		expect(copia.comentarioGeneral).toBe('Comentario general');
		expect(copia.novedad).toBe('Novedad interna');
		expect(copia.idCompra).toBe('COMPRA-1');
		expect(copia.detalleAuxiliar).toBe('Detalle auxiliar');
		expect(copia.uteVencimiento).toBe('2026-12-15');
		expect(copia.informacionAdicional).toBe('Info adicional');
		expect(copia.periodo).toBe('2026-11');
		expect(copia.lineas).toHaveLength(2);
		expect(copia.lineas.map((linea) => linea.codigo)).toEqual(['1001', '1002']);
		expect(copia.lineas.map((linea) => linea.cantidad)).toEqual(['2.500', '1.000']);
		expect(copia.lineas.map((linea) => linea.importeUnitario)).toEqual(['150.25', '99.99']);
		expect(copia.lineas[0].detalle).toBe('Detalle línea uno');
		expect(copia.lineas[0].comentario).toBe('Comentario línea uno');

		const [fila] = await db
			.select({ facturaOrigenId: facturas.facturaOrigenId, plantillaId: facturas.plantillaId })
			.from(facturas)
			.where(eq(facturas.id, copia.id));
		expect(fila.facturaOrigenId).toBe(origenId);
		expect(fila.plantillaId).toBe(1);

		const lineasCopia = await db
			.select()
			.from(facturaLineas)
			.where(eq(facturaLineas.facturaId, copia.id))
			.orderBy(asc(facturaLineas.id));
		expect(lineasCopia).toHaveLength(2);
		expect(lineasCopia.every((linea) => linea.id > 2)).toBe(true);

		const docsCopia = await db
			.select({ id: documentos.id })
			.from(documentos)
			.where(
				and(
					eq(documentos.modulo, 'FACTURACION'),
					eq(documentos.entidadTipo, 'FACTURA'),
					eq(documentos.entidadId, copia.id)
				)
			);
		expect(docsCopia).toHaveLength(0);

		const docsOrigen = await db
			.select({ id: documentos.id })
			.from(documentos)
			.where(eq(documentos.entidadId, origenId));
		expect(docsOrigen).toHaveLength(1);
	});
});
