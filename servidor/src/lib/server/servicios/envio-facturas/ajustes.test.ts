import { describe, expect, it } from 'vitest';
import { aplicarAjustesExistentes, mismosGruposEfectivos, type GrupoEnvioPrevio } from './ajustes.ts';
import { hashDestino, type GrupoEnvio } from './agrupar.ts';

function grupoNuevo(destinatarios: string[], extra: Partial<GrupoEnvio> = {}): GrupoEnvio {
	return {
		servicioId: 10,
		servicio: 'CLIENTE SA',
		etiqueta: null,
		destinoHash: hashDestino(destinatarios),
		destinatarios,
		facturas: [],
		incluida: true,
		estadoInicial: 'PENDIENTE',
		motivo: null,
		...extra
	};
}

function previo(destinatarios: string[], extra: Partial<GrupoEnvioPrevio> = {}): GrupoEnvioPrevio {
	return {
		id: 1,
		servicioId: 10,
		etiqueta: null,
		destinatarios,
		destinatariosBase: destinatarios,
		destinatariosOverride: false,
		excluidaManual: false,
		asunto: null,
		mensaje: null,
		...extra
	};
}

describe('aplicarAjustesExistentes', () => {
	it('actualiza destinatarios heredados pero conserva la exclusión manual', () => {
		const grupo = grupoNuevo(['nuevo@cliente.com']);
		aplicarAjustesExistentes(
			[grupo],
			[previo(['viejo@cliente.com'], { excluidaManual: true })]
		);
		expect(grupo.destinatarios).toEqual(['nuevo@cliente.com']);
		expect(grupo.excluidaManual).toBe(true);
		expect(grupo.incluida).toBe(false);
		expect(grupo.estadoInicial).toBe('OMITIDO');
	});

	it('conserva el override manual y actualiza la base heredada', () => {
		const grupo = grupoNuevo(['nuevo@cliente.com']);
		aplicarAjustesExistentes(
			[grupo],
			[
				previo(['manual@cliente.com'], {
					destinatariosBase: ['viejo@cliente.com'],
					destinatariosOverride: true
				})
			]
		);
		expect(grupo.destinatarios).toEqual(['manual@cliente.com']);
		expect(grupo.destinatariosBase).toEqual(['nuevo@cliente.com']);
		expect(grupo.destinatariosOverride).toBe(true);
	});

	it('conserva asunto y mensaje por fila aunque cambien los mails', () => {
		const grupo = grupoNuevo(['nuevo@cliente.com']);
		aplicarAjustesExistentes(
			[grupo],
			[previo(['viejo@cliente.com'], { asunto: 'Propio', mensaje: 'Texto propio' })]
		);
		expect(grupo.asunto).toBe('Propio');
		expect(grupo.mensaje).toBe('Texto propio');
		expect(grupo.destinatarios).toEqual(['nuevo@cliente.com']);
	});
});

describe('mismosGruposEfectivos', () => {
	it('detecta cambio de destinatario', () => {
		const grupos = [grupoNuevo(['nuevo@cliente.com'])];
		const actuales = [previo(['viejo@cliente.com'])];
		expect(mismosGruposEfectivos(grupos, actuales)).toBe(false);
	});

	it('no marca cambios cuando el efecto es el mismo', () => {
		const grupo = grupoNuevo(['cliente@dominio.com']);
		const actual = previo(['cliente@dominio.com']);
		expect(mismosGruposEfectivos([grupo], [actual])).toBe(true);
	});

	it('detecta cuando cambia la base de un override', () => {
		const grupo = grupoNuevo(['cliente@dominio.com']);
		aplicarAjustesExistentes(
			[grupo],
			[
				previo(['manual@dominio.com'], {
					destinatariosBase: ['viejo@dominio.com'],
					destinatariosOverride: true
				})
			]
		);
		expect(
			mismosGruposEfectivos(
				[grupo],
				[
					previo(['manual@dominio.com'], {
						destinatariosBase: ['viejo@dominio.com'],
						destinatariosOverride: true
					})
				]
			)
		).toBe(false);
	});
});
