import { and, eq, inArray, sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

vi.mock('../../repositorios/correo.ts', async (importOriginal) => {
	const actual = await importOriginal<typeof import('../../repositorios/correo.ts')>();
	return {
		...actual,
		// Solo se reemplaza el transporte: la resolución de identidades y la
		// validación de cuenta/alias siguen siendo las reales contra la base.
		enviarConCuenta: vi.fn(async () => 'msg-test-1'),
		ErrorEnvioCorreo: class ErrorEnvioCorreo extends Error {}
	};
});

vi.mock('../drive.ts', () => ({
	clienteDriveActivo: vi.fn(async () => ({
		cliente: {
			descargarArchivo: vi.fn(async () => ({ contenido: Buffer.from('%PDF-1.4') }))
		}
	}))
}));

import {
	cerrarBaseDatos,
	cuentasCorreo,
	cuentasCorreoAlias,
	db,
	documentos,
	emisionFacturas,
	emisiones,
	enviosFacturacion,
	facturas,
	gruposFacturacion,
	loteCapturaFilas,
	lotesCaptura,
	modalidadesCobranza,
	plantillas,
	servicios,
	serviciosEmails,
	serviciosEmailsEtiquetas,
	serviciosEtiquetas,
	tiposCliente,
	tiposGestion,
	tiposGestionFacturacion
} from '../../base-datos/index.ts';
import { driveCarpetas, driveConexiones } from '../../base-datos/esquemas/index.ts';
import { enviarConCuenta } from '../../repositorios/correo.ts';
import * as enviosRepo from '../../repositorios/envios-facturacion.ts';
import { enviarGrupo } from './enviar.ts';
import { prepararEnvio } from './preparar.ts';

/**
 * Prueba de integración del envío de comprobantes contra PostgreSQL real.
 *
 * Se corre aparte de la suite normal:
 *   DATABASE_URL=... npx vitest run --config vitest.integration.config.ts
 *
 * Drive y SMTP están mockeados: se verifica el flujo completo de datos, la
 * agrupación, los estados de la cola y el armado del mail.
 */

let catalogo: {
	grupoId: number;
	tipoGestionId: number;
	tipoClienteId: number;
	modalidadCobranzaId: number;
	tipoGestionFacturacionId: number;
};
let conexionId: number;
let carpetaId: number;
let cuentaId: number;
let aliasId: number;
let loteCapturaId: number;
let emisionId: number;

async function crearServicio(
	nombre: string,
	mails: string[],
	envioFactura: 'SIEMPRE' | 'NUNCA' = 'SIEMPRE'
): Promise<number> {
	const [servicio] = await db
		.insert(servicios)
		.values({
			contactoFacturacion: nombre,
			grupoId: catalogo.grupoId,
			tipoGestionId: catalogo.tipoGestionId,
			tipoClienteId: catalogo.tipoClienteId,
			modalidadCobranzaId: catalogo.modalidadCobranzaId,
			tipoGestionFacturacionId: catalogo.tipoGestionFacturacionId,
			envioFactura
		})
		.returning({ id: servicios.id });

	const [general] = await db
		.insert(serviciosEtiquetas)
		.values({ servicioId: servicio.id, nombre: 'General', orden: 0 })
		.returning({ id: serviciosEtiquetas.id });

	if (mails.length > 0) {
		const insertados = await db
			.insert(serviciosEmails)
			.values(
				mails.map((email) => ({
					servicioId: servicio.id,
					email,
					uso: 'FACTURACION' as const
				}))
			)
			.returning({ id: serviciosEmails.id });
		await db.insert(serviciosEmailsEtiquetas).values(
			insertados.map((fila) => ({ emailId: fila.id, etiquetaId: general.id }))
		);
	}
	return servicio.id;
}

async function crearEtiqueta(servicioId: number, nombre: string): Promise<number> {
	const [etiqueta] = await db
		.insert(serviciosEtiquetas)
		.values({ servicioId, nombre, orden: 10 })
		.onConflictDoNothing()
		.returning({ id: serviciosEtiquetas.id });
	if (etiqueta) return etiqueta.id;
	const [existente] = await db
		.select({ id: serviciosEtiquetas.id })
		.from(serviciosEtiquetas)
		.where(and(eq(serviciosEtiquetas.servicioId, servicioId), eq(serviciosEtiquetas.nombre, nombre)))
		.limit(1);
	return existente.id;
}

async function crearFactura(datos: {
	servicioId: number;
	nombre: string;
	numero: string;
	etiqueta?: string;
	correo?: string;
	envioFactura?: 'SIEMPRE' | 'NUNCA';
}): Promise<number> {
	const etiquetaId = datos.etiqueta ? await crearEtiqueta(datos.servicioId, datos.etiqueta) : null;
	const [plantilla] = await db
		.insert(plantillas)
		.values({
			servicioId: datos.servicioId,
			agrupador: `AGR-${datos.numero}`,
			etiquetaEnvio: datos.etiqueta ?? null,
			etiquetaId,
			correoEnvio: datos.correo ?? null
		})
		.returning({ id: plantillas.id });

	const [factura] = await db
		.insert(facturas)
		.values({
			grupoId: catalogo.grupoId,
			plantillaId: plantilla.id,
			periodo: '2026-11',
			servicioId: datos.servicioId,
			contactoFacturacion: datos.nombre,
			tipoGestion: 'NORMAL',
			tipoCliente: 'EMPRESA',
			modalidadCobranza: 'TRANSFERENCIA',
			tipoGestionFacturacion: 'NORMAL',
			moneda: '$',
			estado: 'EMITIDA',
			serie: 'A',
			numero: datos.numero,
			etiquetaEnvio: datos.etiqueta ?? null,
			etiquetaId,
			correoEnvio: datos.correo ?? null,
			envioFactura: datos.envioFactura ?? 'SIEMPRE'
		})
		.returning({ id: facturas.id });

	return factura.id;
}

let secuencia = 0;

async function crearDocumento(
	facturaId: number,
	opciones: { enviar?: boolean; manual?: boolean } = {}
): Promise<number> {
	secuencia += 1;
	const [documento] = await db
		.insert(documentos)
		.values({
			conexionId,
			carpetaId,
			modulo: 'FACTURACION',
			entidadTipo: 'FACTURA',
			entidadId: facturaId,
			driveFileId: `drive-${secuencia}`,
			nombreOriginal: `doc-${secuencia}.pdf`,
			nombreDrive: `doc-${secuencia}.pdf`,
			mime: 'application/pdf',
			bytes: 100,
			sha256: `sha-${secuencia}`,
			enviarPorCorreo: opciones.enviar ?? true,
			origen: opciones.manual ? 'MANUAL' : 'CAPTURA'
		})
		.returning({ id: documentos.id });
	return documento.id;
}

beforeAll(async () => {
	await db.execute(
		sql`truncate table envios_facturacion, lotes_envio_facturacion, lote_captura_filas, lotes_captura, emision_facturas, emisiones, documentos, drive_carpetas, drive_conexiones, facturas, plantillas, servicios_emails, servicios, cuentas_correo, grupos_facturacion, tipos_gestion, tipos_cliente, modalidades_cobranza, tipos_gestion_facturacion, configuracion_facturacion restart identity cascade`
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

	catalogo = {
		grupoId: grupo.id,
		tipoGestionId: tipoGestion.id,
		tipoClienteId: tipoCliente.id,
		modalidadCobranzaId: modalidad.id,
		tipoGestionFacturacionId: gestionFacturacion.id
	};

	const [conexion] = await db
		.insert(driveConexiones)
		.values({ nombre: 'Drive test', rootFolderId: 'root-test' })
		.returning({ id: driveConexiones.id });
	conexionId = conexion.id;

	const [carpeta] = await db
		.insert(driveCarpetas)
		.values({
			conexionId,
			modulo: 'FACTURACION',
			clave: 'facturacion/2026/11',
			ruta: 'CRM/Facturacion/2026/11',
			driveFolderId: 'folder-test'
		})
		.returning({ id: driveCarpetas.id });
	carpetaId = carpeta.id;

	const [cuenta] = await db
		.insert(cuentasCorreo)
		.values({
			nombre: 'Cuenta test',
			email: 'envios@vector.test',
			host: 'localhost',
			usuario: 'test',
			claveCifrada: 'x'
		})
		.returning({ id: cuentasCorreo.id });
	cuentaId = cuenta.id;

	const [alias] = await db
		.insert(cuentasCorreoAlias)
		.values({
			cuentaId,
			email: 'finanzas@vector.test',
			nombreVisible: 'Finanzas Alexis'
		})
		.returning({ id: cuentasCorreoAlias.id });
	aliasId = alias.id;

	const polkof = await crearServicio('POLKOF SA', [
		'admin@polakof.com.uy',
		'facturas@polakof.com.uy'
	]);
	const utec = await crearServicio('UTEC SA', ['facturas@utec.edu.uy']);
	const noEnvia = await crearServicio('INTENDENCIA DE MONTEVIDEO', ['compras@imm.gub.uy'], 'NUNCA');
	const sinPdf = await crearServicio('SIN PDF SA', ['pagos@sinpdf.test']);

	const p1 = await crearFactura({ servicioId: polkof, nombre: 'POLKOF SA', numero: '41080' });
	const p2 = await crearFactura({ servicioId: polkof, nombre: 'POLKOF SA', numero: '41081' });
	const p3 = await crearFactura({ servicioId: polkof, nombre: 'POLKOF SA', numero: '41082' });
	const u1 = await crearFactura({
		servicioId: utec,
		nombre: 'UTEC SA',
		numero: '41071',
		etiqueta: 'MELO',
		correo: 'melo@utec.edu.uy'
	});
	const u2 = await crearFactura({
		servicioId: utec,
		nombre: 'UTEC SA',
		numero: '41072',
		etiqueta: 'MONTEVIDEO',
		correo: 'montevideo@utec.edu.uy'
	});
	const u3 = await crearFactura({
		servicioId: utec,
		nombre: 'UTEC SA',
		numero: '41073',
		etiqueta: 'RIVERA',
		correo: 'rivera@utec.edu.uy'
	});
	const n1 = await crearFactura({
		servicioId: noEnvia,
		nombre: 'INTENDENCIA DE MONTEVIDEO',
		numero: '41101',
		envioFactura: 'NUNCA'
	});
	const s1 = await crearFactura({ servicioId: sinPdf, nombre: 'SIN PDF SA', numero: '41120' });

	const pdfP1 = await crearDocumento(p1);
	const pdfP2 = await crearDocumento(p2);
	await crearDocumento(p2, { manual: true });
	await crearDocumento(p2, { enviar: false, manual: true });
	const pdfP3 = await crearDocumento(p3);
	const pdfU1 = await crearDocumento(u1);
	const pdfU2 = await crearDocumento(u2);
	const pdfU3 = await crearDocumento(u3);
	const pdfN1 = await crearDocumento(n1);

	const [emision] = await db
		.insert(emisiones)
		.values({ cantidad: 8, via: 'MULTIFACTURACION' })
		.returning({ id: emisiones.id });
	emisionId = emision.id;

	await db.insert(emisionFacturas).values(
		[p1, p2, p3, u1, u2, u3, n1, s1].map((facturaId, indice) => ({
			emisionId,
			facturaId,
			orden: indice + 1
		}))
	);

	const [lote] = await db
		.insert(lotesCaptura)
		.values({ emisionId, estado: 'CERRADO' })
		.returning({ id: lotesCaptura.id });
	loteCapturaId = lote.id;

	await db.insert(loteCapturaFilas).values([
		{ loteId: lote.id, facturaId: p1, serie: 'A', numero: '41080', estadoDescarga: 'DESCARGADO', documentoId: pdfP1 },
		{ loteId: lote.id, facturaId: p2, serie: 'A', numero: '41081', estadoDescarga: 'DESCARGADO', documentoId: pdfP2 },
		{ loteId: lote.id, facturaId: p3, serie: 'A', numero: '41082', estadoDescarga: 'DESCARGADO', documentoId: pdfP3 },
		{ loteId: lote.id, facturaId: u1, serie: 'A', numero: '41071', estadoDescarga: 'DESCARGADO', documentoId: pdfU1 },
		{ loteId: lote.id, facturaId: u2, serie: 'A', numero: '41072', estadoDescarga: 'DESCARGADO', documentoId: pdfU2 },
		{ loteId: lote.id, facturaId: u3, serie: 'A', numero: '41073', estadoDescarga: 'DESCARGADO', documentoId: pdfU3 },
		{ loteId: lote.id, facturaId: n1, serie: 'A', numero: '41101', estadoDescarga: 'DESCARGADO', documentoId: pdfN1 },
		{ loteId: lote.id, facturaId: s1, serie: 'A', numero: '41120', estadoDescarga: 'NO_ENCONTRADA', documentoId: null }
	]);
});

afterAll(async () => {
	await cerrarBaseDatos();
});

describe('envío de comprobantes de punta a punta', () => {
	let loteEnvioId = 0;

	it('agrupa por servicio y destino, con sus estados iniciales', async () => {
		const resultado = await prepararEnvio({
			loteCapturaId,
			cuentaId,
			aliasId,
			asunto: 'Comprobantes {{periodo}} — test',
			mensaje: 'Hola {{contacto}}: van {{cantidad}} comprobantes.',
			usuarioId: null
		});
		loteEnvioId = resultado.loteId;

		const lote = await enviosRepo.obtenerLote(resultado.loteId);
		expect(lote?.cuentaId).toBe(cuentaId);
		expect(lote?.aliasId).toBe(aliasId);

		expect(resultado.grupos).toBe(6);
		expect(resultado.comprobantes).toBe(8);

		const grupos = await enviosRepo.gruposDelLote(loteEnvioId);
		const polkof = grupos.find((grupo) => grupo.servicio === 'POLKOF SA')!;
		expect(polkof.estado).toBe('PENDIENTE');
		expect(polkof.comprobantes).toHaveLength(3);
		expect(polkof.destinatarios).toEqual([
			'admin@polakof.com.uy',
			'facturas@polakof.com.uy'
		]);
		// 3 PDFs capturados + 1 manual marcado; el manual sin marcar no viaja.
		expect(polkof.adjuntos).toHaveLength(4);

		const utec = grupos.filter((grupo) => grupo.servicio === 'UTEC SA');
		expect(utec).toHaveLength(3);
		expect(utec.map((grupo) => grupo.etiqueta).sort()).toEqual([
			'MELO',
			'MONTEVIDEO',
			'RIVERA'
		]);

		const intendencia = grupos.find((grupo) => grupo.servicio === 'INTENDENCIA DE MONTEVIDEO')!;
		expect(intendencia.estado).toBe('OMITIDO');
		expect(intendencia.incluible).toBe(false);

		const sinPdf = grupos.find((grupo) => grupo.servicio === 'SIN PDF SA')!;
		expect(sinPdf.estado).toBe('INCOMPLETO');

		const filas = await db
			.select({ envioId: loteCapturaFilas.envioId, incluida: loteCapturaFilas.incluidaEnvio })
			.from(loteCapturaFilas)
			.where(eq(loteCapturaFilas.loteId, loteCapturaId));
		expect(filas.filter((fila) => fila.envioId !== null)).toHaveLength(8);
		expect(filas.some((fila) => fila.incluida === false)).toBe(true);
	});

	it('edita y restaura el override de un envío', async () => {
		const grupos = await enviosRepo.gruposDelLote(loteEnvioId);
		const polkof = grupos.find((grupo) => grupo.servicio === 'POLKOF SA')!;

		await enviosRepo.actualizarOverride(polkof.id, {
			destinatarios: ['nuevo@polakof.com.uy'],
			asunto: 'Asunto propio',
			mensaje: 'Mensaje propio'
		});
		const editado = (await enviosRepo.gruposDelLote(loteEnvioId)).find(
			(grupo) => grupo.id === polkof.id
		)!;
		expect(editado.destinatariosOverride).toBe(true);
		expect(editado.destinatarios).toEqual(['nuevo@polakof.com.uy']);
		expect(editado.asunto).toBe('Asunto propio');

		await enviosRepo.actualizarOverride(polkof.id, {
			resetDestinatarios: true,
			asunto: null,
			mensaje: null
		});
		const restaurado = (await enviosRepo.gruposDelLote(loteEnvioId)).find(
			(grupo) => grupo.id === polkof.id
		)!;
		expect(restaurado.destinatariosOverride).toBe(false);
		expect(restaurado.destinatarios).toEqual(polkof.destinatarios);
		expect(restaurado.asunto).toBeNull();
	});

	it('envía un grupo con sus adjuntos y congela el mail', async () => {
		expect(await enviosRepo.marcarLoteEnviando(loteEnvioId)).toBe(true);

		const envioId = await enviosRepo.reclamarSiguienteGrupo();
		expect(envioId).not.toBeNull();

		const resultado = await enviarGrupo(envioId!);
		expect(resultado.estado).toBe('ENVIADO');

		const llamada = vi.mocked(enviarConCuenta).mock.calls[0][0];
		expect(llamada.adjuntos ?? []).toHaveLength(4);
		expect(llamada.asunto).toContain('2026-11');
		expect(llamada.texto).toContain('POLKOF SA');
		expect(llamada.html).toContain('POLKOF SA');
		expect(llamada.html).toContain('<div style=');
		expect(llamada.para).toEqual(['admin@polakof.com.uy', 'facturas@polakof.com.uy']);
		// El From es el alias; las respuestas vuelven a la casilla que envía.
		expect(llamada.aliasId).toBe(aliasId);
		expect(llamada.replyTo).toBe('envios@vector.test');

		const grupo = (await enviosRepo.gruposDelLote(loteEnvioId)).find(
			(item) => item.id === envioId
		)!;
		expect(grupo.estado).toBe('ENVIADO');
		expect(grupo.error).toBeNull();
	});

	it('marca el fallo y lo reintenta', async () => {
		vi.mocked(enviarConCuenta).mockRejectedValueOnce(new Error('SMTP caído'));

		const envioId = await enviosRepo.reclamarSiguienteGrupo();
		expect(envioId).not.toBeNull();

		const fallido = await enviarGrupo(envioId!);
		expect(fallido.estado).toBe('FALLIDO');

		const grupoFallido = (await enviosRepo.gruposDelLote(loteEnvioId)).find(
			(item) => item.id === envioId
		)!;
		expect(grupoFallido.estado).toBe('FALLIDO');
		expect(grupoFallido.error).toContain('SMTP caído');

		const reencolado = await enviosRepo.reintentar(envioId!, ['FALLIDO', 'INCIERTO']);
		expect(reencolado).toBe(true);

		const deNuevo = await enviosRepo.reclamarSiguienteGrupo();
		expect(deNuevo).toBe(envioId);
		expect((await enviarGrupo(deNuevo!)).estado).toBe('ENVIADO');
	});

	it('pasa a incierto lo que quedó en vuelo al reiniciar', async () => {
		const enVuelo = await enviosRepo.reclamarSiguienteGrupo();
		expect(enVuelo).not.toBeNull();
		await enviosRepo.marcarEstado(enVuelo!, 'ENVIANDO');

		const reanudado = await enviosRepo.reanudarEnvios();
		expect(reanudado.inciertos).toBe(1);

		const grupo = (await enviosRepo.gruposDelLote(loteEnvioId)).find(
			(item) => item.id === enVuelo
		)!;
		expect(grupo.estado).toBe('INCIERTO');
	});

	it('detecta comprobantes ya enviados y cierra el lote', async () => {
		const enviados = await enviosRepo.comprobantesYaEnviados();
		expect(enviados.has('A-41080')).toBe(true);

		await db
			.update(enviosFacturacion)
			.set({ estado: 'ENVIADO' })
			.where(
				and(
					eq(enviosFacturacion.loteEnvioId, loteEnvioId),
					inArray(enviosFacturacion.estado, ['PENDIENTE', 'INCIERTO'])
				)
			);

		expect(await enviosRepo.cerrarLoteSiCorresponde(loteEnvioId)).toBe(true);
		const lote = await enviosRepo.obtenerLote(loteEnvioId);
		expect(lote?.estado).toBe('CERRADO');
	});
});
