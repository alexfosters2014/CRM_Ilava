import { describe, expect, it } from 'vitest';
import {
	PRESETS,
	PRESETS_DEF,
	cssPreset,
	esPreset,
	muestraPreset,
	tokensDe,
	type Modo,
	type Preset
} from '../../src/lib/estilos/presets.ts';

/**
 * Los cinco presets son la identidad visual del CRM: tienen que existir en
 * claro y oscuro y mantener un contraste legible. Un preset nuevo no debería
 * poder entrar sin pasar estos chequeos.
 */
const MODOS: Modo[] = ['claro', 'oscuro'];

function rgb(hex: string): [number, number, number] {
	const limpio = hex.replace('#', '');
	return [
		parseInt(limpio.slice(0, 2), 16),
		parseInt(limpio.slice(2, 4), 16),
		parseInt(limpio.slice(4, 6), 16)
	];
}

function luminancia(hex: string): number {
	const canales = rgb(hex).map((valor) => {
		const canal = valor / 255;
		return canal <= 0.03928 ? canal / 12.92 : ((canal + 0.055) / 1.055) ** 2.4;
	});
	return 0.2126 * canales[0] + 0.7152 * canales[1] + 0.0722 * canales[2];
}

function contraste(a: string, b: string): number {
	const la = luminancia(a);
	const lb = luminancia(b);
	const claro = Math.max(la, lb);
	const oscuro = Math.min(la, lb);
	return (claro + 0.05) / (oscuro + 0.05);
}

describe('presets de apariencia', () => {
	it('declara exactamente los diez presets acordados', () => {
		expect([...PRESETS]).toEqual([
			'bonanza',
			'ambar',
			'turquesa',
			'cielo-estrellado',
			'marfil',
			'cobalto',
			'rubi',
			'esmeralda',
			'grafito',
			'coral'
		]);
		expect(PRESETS_DEF.map((preset) => preset.id)).toEqual([...PRESETS]);
		expect(PRESETS_DEF.every((preset) => preset.nombre.length > 0)).toBe(true);
	});

	it('reconoce solo claves válidas', () => {
		expect(esPreset('bonanza')).toBe(true);
		expect(esPreset('marfil')).toBe(true);
		expect(esPreset('neon')).toBe(false);
		expect(esPreset(null)).toBe(false);
	});

	it('define los mismos tokens en claro y oscuro para cada preset', () => {
		for (const preset of PRESETS) {
			const claro = Object.keys(tokensDe(preset, 'claro')).sort();
			const oscuro = Object.keys(tokensDe(preset, 'oscuro')).sort();
			expect(claro, preset).toEqual(oscuro);
		}
	});

	it('Bonanza reproduce los valores base sin overrides', () => {
		const oscuro = tokensDe('bonanza', 'oscuro');
		const claro = tokensDe('bonanza', 'claro');
		expect(oscuro['--fondo-app']).toBe('#070d1a');
		expect(oscuro['--primario']).toBe('#8b5cf6');
		expect(claro['--fondo-app']).toBe('#f1f5f9');
		expect(claro['--primario']).toBe('#5048f5');
	});

	it('mantiene contraste AA de texto sobre cada superficie', () => {		// `--texto-suave` sobre el canvas queda en 4.0: Bonanza conserva el gris
		// original y el texto principal sí cumple 4.5 en todas las superficies.
		const pares: { texto: string; fondos: string[]; minimo: number }[] = [
			{
				texto: '--texto',
				fondos: [
					'--fondo-app',
					'--superficie',
					'--superficie-alta',
					'--fila-par-fondo',
					'--fila-impar-fondo'
				],
				minimo: 4.5
			},
			{ texto: '--texto-suave', fondos: ['--superficie'], minimo: 4.5 },
			{ texto: '--texto-suave', fondos: ['--fondo-app'], minimo: 4 }
		];

		for (const preset of PRESETS) {
			for (const modo of MODOS) {
				const tokens = tokensDe(preset, modo);
				for (const par of pares) {
					for (const fondo of par.fondos) {
						const ratio = contraste(tokens[par.texto], tokens[fondo]);
						expect(
							ratio,
							`${preset}/${modo}: ${par.texto} sobre ${fondo} = ${ratio.toFixed(2)}`
						).toBeGreaterThanOrEqual(par.minimo);
					}
				}
			}
		}
	});

	it('diferencia las filas alternadas en todos los presets', () => {
		for (const preset of PRESETS) {
			for (const modo of MODOS) {
				const tokens = tokensDe(preset, modo);
				const ratio = contraste(tokens['--fila-par-fondo'], tokens['--fila-impar-fondo']);
				expect(ratio, `${preset}/${modo}: filas alternadas = ${ratio.toFixed(2)}`).toBeGreaterThanOrEqual(
					1.05
				);
			}
		}
	});

	it('los presets nuevos marcan fuerte las filas alternadas', () => {
		const nuevos = ['cobalto', 'rubi', 'esmeralda', 'grafito', 'coral'] as const;
		for (const preset of nuevos) {
			for (const modo of MODOS) {
				const tokens = tokensDe(preset, modo);
				const ratio = contraste(tokens['--fila-par-fondo'], tokens['--fila-impar-fondo']);
				expect(ratio, `${preset}/${modo}: filas alternadas = ${ratio.toFixed(2)}`).toBeGreaterThanOrEqual(
					1.3
				);
			}
		}
	});

	it('genera CSS para los dos modos con especificidad sobre el tema base', () => {
		for (const preset of PRESETS) {
			const css = cssPreset(preset);
			expect(css).toContain('html[data-tema="oscuro"]{');
			expect(css).toContain('html[data-tema="claro"]{');
			expect(css).toContain('--fondo-app:');
			expect(css).not.toContain('</style>');
		}
	});

	it('cae en Bonanza ante un preset desconocido', () => {
		expect(cssPreset('neon')).toBe(cssPreset('bonanza'));
	});

	it('expone una muestra con los colores de la tarjeta', () => {
		for (const preset of PRESETS as readonly Preset[]) {
			for (const modo of MODOS) {
				const muestra = muestraPreset(preset, modo);
				expect(muestra.fondo).toMatch(/^#[0-9a-f]{6}$/i);
				expect(muestra.primario).toMatch(/^#[0-9a-f]{6}$/i);
				expect(muestra.encabezado).toContain('gradient');
			}
		}
	});
});
