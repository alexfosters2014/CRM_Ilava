import { describe, expect, it } from 'vitest';
import {
	agruparEnFacturas,
	calcularDiferencias,
	compararFacturas,
	puntuarSimilitud,
	resolverGrupoFacturacion,
	type FacturaComparada,
	type FilaPlanillaImportada
} from './importar-facturas.ts';
import type { FacturaListado } from '../repositorios/facturas.ts';

function original(parcial: Partial<FacturaListado> & { id: number }): FacturaListado {
	return {
		grupoId: 1,
		grupoNombre: 'INSTITUCIONES',
		grupoColorFondo: '#3346b8',
		grupoColorTexto: '#ffffff',
		plantillaId: parcial.id,
		servicioId: null,
		periodo: '2026-12',
		contactoFacturacion: 'COLEGIO LOS PINOS S.A.',
		nombreFantasia: null,
		numeracion: null,
		tipoNumeracion: 'SIN_NUMERACION',
		tipoGestion: 'NORMAL',
		tipoCliente: 'EMPRESA',
		modalidadCobranza: 'TRANSFERENCIA',
		tipoGestionFacturacion: 'NORMAL',
		comentarioGestionFacturacion: null,
		moneda: '$',
		tipoComprobante: 'Venta Crédito',
		tipoPrecio: '30 dias',
		idCliente: 3081,
		fecha: '2026-12-20',
		estado: 'PROCESO',
		llevaAdjuntos: false,
		etiquetaEnvio: null,
		etiquetaId: null,
		etiquetaNombre: null,
		correoEnvio: null,
		envioFactura: 'SIEMPRE',
		facturadoManual: false,
		motivoPendiente: null,
		facturadoEn: null,
		facturadoPor: null,
		facturadoVisto: false,
		serie: 'A',
		numero: null,
		comentarioGeneral: 'cuota setiembre',
		novedad: null,
		ordenManual: null,
		idCompra: null,
		detalleAuxiliar: null,
		uteVencimiento: '2027-01-20',
		informacionAdicional: null,
		lineas: [],
		...parcial
	};
}

const linea = (id: number, codigo: string, detalle: string, cantidad: string, importe: string) => ({
	id,
	articuloId: id,
	codigo,
	descripcion: `ARTICULO ${codigo}`,
	cantidad,
	importeUnitario: importe,
	detalle,
	comentario: null
});

function fila(parcial: Partial<FilaPlanillaImportada> & { articuloCodigo: string }): FilaPlanillaImportada {
	return {
		contacto: 'COLEGIO LOS PINOS S.A.',
		agrupador: '1',
		fecha: '2026-12-20',
		serie: 'A',
		moneda: '$',
		tipoComprobante: 'Venta Crédito',
		tipoPrecio: '30 dias',
		cantidad: 1,
		importeUnitario: 100,
		comentario: 'cuota setiembre',
		detalle: 'UNO',
		informacionAdicional: null,
		idCompra: null,
		vencimiento: '2027-01-20',
		idCliente: '3081',
		grupoFacturacion: 'INSTITUCIONES',
		...parcial
	};
}

describe('importar-facturas (servidor)', () => {
	it('agrupa filas por contacto + agrupador', () => {
		const facturas = agruparEnFacturas([
			fila({ articuloCodigo: '101', detalle: 'Abono' }),
			fila({ articuloCodigo: '205', detalle: 'Respuesta' }),
			fila({ articuloCodigo: '999', agrupador: '2', contacto: 'OTRO' })
		]);
		expect(facturas).toHaveLength(2);
		expect(facturas[0].lineas.map((l) => l.codigo)).toEqual(['101', '205']);
	});

	it('propone la original más parecida y no la reutiliza', () => {
		const originales = [
			original({ id: 10, lineas: [linea(1, '101', 'Abono monitoreo', '1.000', '12382.00')] }),
			original({
				id: 11,
				contactoFacturacion: 'AUTOMOTRIZ DEL SUR',
				tipoComprobante: 'e-Ticket',
				lineas: [linea(2, '305', 'Venta crédito alarma', '1.000', '2816.00')]
			})
		];
		const importadas = agruparEnFacturas([
			fila({ articuloCodigo: '305', contacto: 'AUTOMOTRIZ DEL SUR', tipoComprobante: 'e-Ticket', detalle: 'Venta crédito alarma', importeUnitario: 2816 })
		]);
		const [res] = compararFacturas(importadas, originales);
		expect(res.original?.id).toBe(11);
		expect(res.nivel).toBe('alta');
		expect(res.puntaje).toBeGreaterThan(85);
	});

	it('propone alta cuando no hay original y sugiere el servicio si coincide exacto', () => {
		const importadas = agruparEnFacturas([
			fila({ articuloCodigo: '999', contacto: 'COLEGIO LOS PINOS S.A.' }),
			fila({ articuloCodigo: '998', contacto: 'SERVICIO QUE NO EXISTE', agrupador: '2' })
		]);
		const resultado = compararFacturas(importadas, [], [
			{ id: 7, nombre: 'Colegio Los Pinos S.A.', contactoFacturacion: 'COLEGIO LOS PINOS S.A.', grupoId: 3 }
		]);
		const conServicio = resultado.find((r) => r.importada.contacto === 'COLEGIO LOS PINOS S.A.')!;
		expect(conServicio).toMatchObject({ accion: 'ALTA', aplicable: true });
		expect(conServicio.servicioSugerido?.id).toBe(7);
		expect(conServicio.original).toBeNull();

		const sinServicio = resultado.find((r) => r.importada.contacto === 'SERVICIO QUE NO EXISTE')!;
		expect(sinServicio).toMatchObject({ accion: 'ALTA', aplicable: false, servicioSugerido: null });
	});

	it('cuando el parecido es de baja confianza no sustituye: propone alta si hay servicio', () => {
		const orig = original({
			id: 10,
			tipoComprobante: 'e-Ticket',
			moneda: 'USD',
			lineas: [linea(1, '999', 'Otra cosa', '2.000', '99.00')]
		});
		const imp = agruparEnFacturas([
			fila({ articuloCodigo: '000', contacto: 'COLEGIO LOS PINOS S.A.', tipoComprobante: 'Factura', moneda: '$', detalle: 'Distinto', importeUnitario: 1 })
		]);
		const [res] = compararFacturas(imp, [orig], [
			{ id: 3, nombre: 'COLEGIO LOS PINOS S.A.', contactoFacturacion: 'COLEGIO LOS PINOS S.A.', grupoId: 1 }
		]);
		expect(res.accion).toBe('ALTA');
		expect(res.original).toBeNull();
		expect(res.servicioSugerido?.id).toBe(3);
		expect(res.aplicable).toBe(true);
	});

	it('marca los auxiliares como diferencia cuando la planilla los trae vacíos y la original tiene valor', () => {
		const orig = original({
			id: 10,
			idCompra: 'OC-1',
			detalleAuxiliar: 'Detalle cargado',
			informacionAdicional: 'Info',
			lineas: [linea(1, '101', 'Abono monitoreo', '1.000', '12382.00')]
		});
		const imp = agruparEnFacturas([
			fila({ articuloCodigo: '101', detalle: 'Abono monitoreo', cantidad: 1, importeUnitario: 12382, idCompra: null, informacionAdicional: null })
		])[0];
		const d = calcularDiferencias(imp, orig);
		const campos = d.auxiliares.map((c) => c.campo);
		expect(campos).toEqual(expect.arrayContaining(['EFactura: ID Compra', 'Detalle', 'Información adicional']));
		expect(d.auxiliares.find((c) => c.campo === 'EFactura: ID Compra')).toMatchObject({
			campo: 'EFactura: ID Compra',
			antes: 'OC-1',
			despues: '',
			cambiado: true
		});
		// "Información adicional" también viene vacía en la planilla: cambia.
		expect(d.auxiliares.find((c) => c.campo === 'Información adicional')?.cambiado).toBe(true);
		// "UTE fecha vencimiento" no cambia: aparece igual con cambiado false.
		expect(d.auxiliares.find((c) => c.campo === 'UTE fecha vencimiento')?.cambiado).toBe(false);
	});

	it('marca el cambio de Grupo Facturación cuando la planilla trae otro grupo', () => {
		const orig = original({ id: 10, grupoNombre: 'INSTITUCIONES', lineas: [linea(1, '101', 'Abono', '1.000', '100.00')] });
		const imp = agruparEnFacturas([
			fila({ articuloCodigo: '101', detalle: 'Abono', cantidad: 1, importeUnitario: 100, grupoFacturacion: 'FIJOS' })
		])[0];
		const d = calcularDiferencias(imp, orig);
		const grupo = d.general.find((c) => c.campo === 'Grupo Facturación')!;
		expect(grupo).toMatchObject({ antes: 'INSTITUCIONES', despues: 'FIJOS', cambiado: true });
	});

	it('un Grupo Facturación vacío en la planilla no cuenta como cambio (no se pisa)', () => {
		const orig = original({ id: 10, grupoNombre: 'INSTITUCIONES', lineas: [linea(1, '101', 'Abono', '1.000', '100.00')] });
		const imp = agruparEnFacturas([
			fila({ articuloCodigo: '101', detalle: 'Abono', cantidad: 1, importeUnitario: 100, grupoFacturacion: null })
		])[0];
		const d = calcularDiferencias(imp, orig);
		const grupo = d.general.find((c) => c.campo === 'Grupo Facturación')!;
		expect(grupo.cambiado).toBe(false);
	});

	it('calcula solo las diferencias: cantidad, precio y adenda', () => {
		const orig = original({
			id: 10,
			lineas: [
				linea(1, '101', 'Abono mensual monitoreo', '1.000', '12382.00'),
				linea(2, '205', 'Servicio de respuesta técnica', '0.500', '1800.00')
			]
		});
		const imp = agruparEnFacturas([
			fila({ articuloCodigo: '101', detalle: 'Abono mensual monitoreo', cantidad: 2, importeUnitario: 13200, comentario: 'cuota diciembre' }),
			fila({ articuloCodigo: '205', detalle: 'Servicio de respuesta técnica', cantidad: 0.5, importeUnitario: 1800, comentario: 'cuota diciembre' })
		])[0];
		const d = calcularDiferencias(imp, orig);
		// General: todos los campos presentes; ninguno cambió en este caso.
		expect(d.general.length).toBeGreaterThan(0);
		expect(d.general.every((c) => c.cambiado === false)).toBe(true);
		expect(d.anda).toMatchObject({ antes: 'cuota setiembre', despues: 'cuota diciembre', cambiado: true });
		expect(d.lineas.find((l) => l.despues?.codigo === '101')?.cambios.sort()).toEqual(['cantidad', 'precio']);
		expect(d.lineas.find((l) => l.despues?.codigo === '205')?.tipo).toBe('igual');
	});

	it('detecta líneas nuevas y líneas que faltan', () => {
		const orig = original({
			id: 10,
			lineas: [linea(1, '101', 'Abono mensual monitoreo', '1.000', '12382.00')]
		});
		const imp = agruparEnFacturas([
			fila({ articuloCodigo: '101', detalle: 'Abono mensual monitoreo', cantidad: 1, importeUnitario: 12382 }),
			fila({ articuloCodigo: '410', detalle: 'Custodia adicional', cantidad: 1, importeUnitario: 1250 })
		])[0];
		const d = calcularDiferencias(imp, orig);
		expect(d.lineas.filter((l) => l.tipo === 'nueva')).toHaveLength(1);
	});

	it('puntuarSimilitud pondera comprobante y moneda', () => {
		const imp = agruparEnFacturas([
			fila({ articuloCodigo: '101', detalle: 'Abono monitoreo', importeUnitario: 12382 })
		])[0];
		const orig = original({ id: 10, lineas: [linea(1, '101', 'Abono monitoreo', '1.000', '12382.00')] });
		expect(puntuarSimilitud(imp, orig)).toBeGreaterThan(80);
	});
});

describe('resolverGrupoFacturacion', () => {
	const grupos = [
		{ id: 1, nombre: 'FIJOS', activo: true },
		{ id: 2, nombre: 'Instituciones', activo: true },
		{ id: 3, nombre: 'Viejos', activo: false }
	];

	it('resuelve el grupo por nombre normalizado entre los activos', () => {
		expect(resolverGrupoFacturacion('fijos', grupos)).toEqual({ id: 1, nombre: 'FIJOS' });
		expect(resolverGrupoFacturacion(' INSTITUCIONES ', grupos)).toEqual({ id: 2, nombre: 'Instituciones' });
	});

	it('devuelve null si el grupo no existe, está inactivo o viene vacío', () => {
		expect(resolverGrupoFacturacion('Viejos', grupos)).toBeNull();
		expect(resolverGrupoFacturacion('No existe', grupos)).toBeNull();
		expect(resolverGrupoFacturacion('', grupos)).toBeNull();
		expect(resolverGrupoFacturacion(null, grupos)).toBeNull();
	});
});
