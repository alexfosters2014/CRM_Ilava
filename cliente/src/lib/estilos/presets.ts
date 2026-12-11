/**
 * Presets visuales del CRM.
 *
 * Cada preset define una paleta completa para modo claro y oscuro. El ADMIN
 * elige uno (se guarda en la base y se aplica a todos); cada usuario elige
 * después si lo ve en claro u oscuro, y eso vive en el navegador.
 *
 * `bonanza` no sobreescribe nada: es exactamente la paleta que ya tenía la app,
 * así el preset por defecto no cambia ningún color.
 *
 * Este archivo es la única fuente de verdad de los colores de los presets.
 * `cssPreset()` genera las variables que el layout inyecta en el `<head>`.
 */

export const PRESETS = ['bonanza', 'ambar', 'turquesa', 'cielo-estrellado', 'marfil'] as const;

export type Preset = (typeof PRESETS)[number];
export type Modo = 'claro' | 'oscuro';
export type Tokens = Record<string, string>;

export interface PresetDef {
	id: Preset;
	nombre: string;
	descripcion: string;
}

export const PRESETS_DEF: readonly PresetDef[] = [
	{ id: 'bonanza', nombre: 'Bonanza', descripcion: 'Azul y violeta, la paleta original' },
	{ id: 'ambar', nombre: 'Ámbar', descripcion: 'Cálida, con acentos dorados' },
	{ id: 'turquesa', nombre: 'Turquesa', descripcion: 'Fresca, verde azulada' },
	{ id: 'cielo-estrellado', nombre: 'Cielo Estrellado', descripcion: 'Azul profundo y cian' },
	{ id: 'marfil', nombre: 'Marfil', descripcion: 'Neutra y cálida, con oro suave' }
];

/** Tokens base: los valores actuales de `tema-claro.css` y `tema-oscuro.css`. */
const BASE: Record<Modo, Tokens> = {
	oscuro: {
		'--fondo-app': '#070d1a',
		'--superficie': '#0b1322',
		'--superficie-alta': '#111c31',
		'--superficie-suave': '#0e1729',
		'--superficie-hover': '#16233c',
		'--superficie-panel': 'rgba(11, 19, 34, 0.9)',
		'--modal-fondo': '#16233c',
		'--modal-cabecera-fondo': '#0b1322',
		'--borde': '#1d2a42',
		'--borde-suave': '#16223a',
		'--borde-fuerte': '#2b3b5c',
		'--texto': '#e8eef8',
		'--texto-suave': '#94a3b8',
		'--texto-tenue': '#6b7a94',
		'--texto-inverso': '#ffffff',
		'--indigo-500': '#a78bfa',
		'--indigo-600': '#8b5cf6',
		'--indigo-700': '#7c3aed',
		'--primario': '#8b5cf6',
		'--primario-fuerte': '#7c3aed',
		'--primario-texto': '#c4b5fd',
		'--primario-tenue': '#1e1b4b',
		'--primario-borde': '#4c1d95',
		'--accion-gradiente': 'linear-gradient(135deg, #8b5cf6, #d946ef)',
		'--tabla-gradiente': 'linear-gradient(100deg, #1e4fd8, #0a6bd6)',
		'--detalle-gradiente': 'linear-gradient(105deg, #1e4fd8 0%, #0a6bd6 100%)',
		'--foco': '#a78bfa',
		'--fila-par-fondo': '#16233c',
		'--fila-par-texto': '#e8eef8',
		'--fila-impar-fondo': '#0d1729',
		'--fila-impar-texto': '#e8eef8',
		'--fila-hover-fondo': 'rgba(139, 92, 246, 0.09)',
		'--tabla-linea-color': '#1a2740',
		'--lista-linea-color': '#1a2740',
		'--barra-lotes-fondo': 'linear-gradient(180deg, #1a2947 0%, #141f36 100%)',
		'--barra-lotes-borde': '#3f5680',
		'--barra-lotes-chip': '#0e1729',
		'--barra-lotes-chip-borde': '#2b3b5c',
		'--barra-lotes-info': '#e8eef8',
		'--barra-lotes-tecla': '#0f1b30',
		'--barra-lotes-tecla-borde': '#2b3b5c',
		'--barra-lotes-tecla-texto': '#c3d0e6',
		'--barra-lotes-hover': 'linear-gradient(135deg, #8b5cf6, #d946ef)',
		'--barra-lotes-glow': 'rgba(124, 58, 237, 0.35)'
	},
	claro: {
		'--fondo-app': '#f1f5f9',
		'--superficie': '#ffffff',
		'--superficie-alta': '#f8faff',
		'--superficie-suave': '#f1f5f9',
		'--superficie-hover': '#eef2ff',
		'--superficie-panel': 'rgba(255, 255, 255, 0.78)',
		'--modal-fondo': '#ffffff',
		'--modal-cabecera-fondo': '#f8faff',
		'--borde': '#d1dbf0',
		'--borde-suave': '#e3e8f4',
		'--borde-fuerte': '#c7d2fe',
		'--texto': '#17213d',
		'--texto-suave': '#68758a',
		'--texto-tenue': '#94a3b8',
		'--texto-inverso': '#ffffff',
		'--indigo-500': '#6366f1',
		'--indigo-600': '#4f46e5',
		'--indigo-700': '#4338ca',
		'--primario': '#5048f5',
		'--primario-fuerte': '#4338ca',
		'--primario-texto': '#3730a3',
		'--primario-tenue': '#eef2ff',
		'--primario-borde': '#c7d2fe',
		'--accion-gradiente': 'linear-gradient(135deg, #5048f5, #6d5ef8)',
		'--tabla-gradiente': 'linear-gradient(100deg, #3037b6, #078ddf)',
		'--detalle-gradiente': 'linear-gradient(105deg, #1d2a5c 0%, #24398a 55%, #0d63b8 100%)',
		'--foco': '#4f46e5',
		'--fila-par-fondo': '#e2e9f7',
		'--fila-par-texto': '#111827',
		'--fila-impar-fondo': '#ffffff',
		'--fila-impar-texto': '#111827',
		'--fila-hover-fondo': 'rgba(79, 70, 229, 0.05)',
		'--tabla-linea-color': '#e3e8f4',
		'--lista-linea-color': '#e3e8f4',
		'--barra-lotes-fondo': 'linear-gradient(180deg, #ffffff 0%, #eef2f8 100%)',
		'--barra-lotes-borde': '#b9c4d6',
		'--barra-lotes-chip': '#f1f5f9',
		'--barra-lotes-chip-borde': '#d1dbf0',
		'--barra-lotes-info': '#17213d',
		'--barra-lotes-tecla': '#ffffff',
		'--barra-lotes-tecla-borde': '#d1dbf0',
		'--barra-lotes-tecla-texto': '#334155',
		'--barra-lotes-hover': 'linear-gradient(135deg, #8b5cf6, #d946ef)',
		'--barra-lotes-glow': 'rgba(124, 58, 237, 0.3)'
	}
};

interface Overrides {
	oscuro: Tokens;
	claro: Tokens;
}

const OVERRIDES: Record<Exclude<Preset, 'bonanza'>, Overrides> = {
	ambar: {
		oscuro: {
			'--fondo-app': '#140f08',
			'--superficie': '#1b140b',
			'--superficie-alta': '#241a0f',
			'--superficie-suave': '#1a130b',
			'--superficie-hover': '#2b2013',
			'--superficie-panel': 'rgba(27, 20, 11, 0.9)',
			'--modal-fondo': '#241a0f',
			'--modal-cabecera-fondo': '#1b140b',
			'--borde': '#3a2a18',
			'--borde-suave': '#2e2115',
			'--borde-fuerte': '#4d3821',
			'--texto': '#f5ecdc',
			'--texto-suave': '#c4b096',
			'--texto-tenue': '#9c8a72',
			'--indigo-500': '#fbbf24',
			'--indigo-600': '#f59e0b',
			'--indigo-700': '#d97706',
			'--primario': '#f59e0b',
			'--primario-fuerte': '#d97706',
			'--primario-texto': '#fcd34d',
			'--primario-tenue': '#3a2a08',
			'--primario-borde': '#92400e',
			'--accion-gradiente': 'linear-gradient(135deg, #f59e0b, #ea580c)',
			'--tabla-gradiente': 'linear-gradient(100deg, #92400e, #b45309)',
			'--detalle-gradiente': 'linear-gradient(105deg, #92400e 0%, #b45309 100%)',
			'--foco': '#fbbf24',
			'--fila-par-fondo': '#241a0f',
			'--fila-par-texto': '#f5ecdc',
			'--fila-impar-fondo': '#1a130b',
			'--fila-impar-texto': '#f5ecdc',
			'--fila-hover-fondo': 'rgba(245, 158, 11, 0.08)',
			'--tabla-linea-color': '#3a2a18',
			'--lista-linea-color': '#3a2a18',
			'--barra-lotes-fondo': 'linear-gradient(180deg, #2b2013 0%, #20170d 100%)',
			'--barra-lotes-borde': '#4d3821',
			'--barra-lotes-chip': '#1a130b',
			'--barra-lotes-chip-borde': '#3a2a18',
			'--barra-lotes-info': '#f5ecdc',
			'--barra-lotes-tecla': '#20170d',
			'--barra-lotes-tecla-borde': '#3a2a18',
			'--barra-lotes-tecla-texto': '#d8c6ab',
			'--barra-lotes-hover': 'linear-gradient(135deg, #f59e0b, #ea580c)',
			'--barra-lotes-glow': 'rgba(245, 158, 11, 0.3)'
		},
		claro: {
			'--fondo-app': '#fdf8ef',
			'--superficie': '#fffdf8',
			'--superficie-alta': '#faf3e6',
			'--superficie-suave': '#f6eedf',
			'--superficie-hover': '#f3e7d0',
			'--superficie-panel': 'rgba(255, 253, 248, 0.8)',
			'--modal-fondo': '#fffdf8',
			'--modal-cabecera-fondo': '#faf3e6',
			'--borde': '#e7d8bf',
			'--borde-suave': '#efe4d1',
			'--borde-fuerte': '#d9c4a3',
			'--texto': '#2a2118',
			'--texto-suave': '#6f5f4b',
			'--texto-tenue': '#93826b',
			'--indigo-500': '#d97706',
			'--indigo-600': '#b45309',
			'--indigo-700': '#92400e',
			'--primario': '#b45309',
			'--primario-fuerte': '#92400e',
			'--primario-texto': '#7c2d12',
			'--primario-tenue': '#fef3c7',
			'--primario-borde': '#fcd34d',
			'--accion-gradiente': 'linear-gradient(135deg, #d97706, #f59e0b)',
			'--tabla-gradiente': 'linear-gradient(100deg, #92400e, #b45309)',
			'--detalle-gradiente': 'linear-gradient(105deg, #78350f 0%, #b45309 100%)',
			'--foco': '#b45309',
			'--fila-par-fondo': '#f6eedf',
			'--fila-par-texto': '#2a2118',
			'--fila-impar-fondo': '#fffdf8',
			'--fila-impar-texto': '#2a2118',
			'--fila-hover-fondo': 'rgba(180, 83, 9, 0.06)',
			'--tabla-linea-color': '#efe4d1',
			'--lista-linea-color': '#efe4d1',
			'--barra-lotes-fondo': 'linear-gradient(180deg, #fffdf8 0%, #f6eedf 100%)',
			'--barra-lotes-borde': '#d9c4a3',
			'--barra-lotes-chip': '#f6eedf',
			'--barra-lotes-chip-borde': '#e7d8bf',
			'--barra-lotes-info': '#2a2118',
			'--barra-lotes-tecla': '#fffdf8',
			'--barra-lotes-tecla-borde': '#e7d8bf',
			'--barra-lotes-tecla-texto': '#6f5f4b',
			'--barra-lotes-hover': 'linear-gradient(135deg, #d97706, #f59e0b)',
			'--barra-lotes-glow': 'rgba(180, 83, 9, 0.2)'
		}
	},
	turquesa: {
		oscuro: {
			'--fondo-app': '#04100f',
			'--superficie': '#07181a',
			'--superficie-alta': '#0b2224',
			'--superficie-suave': '#08191b',
			'--superficie-hover': '#0f2b2e',
			'--superficie-panel': 'rgba(7, 24, 26, 0.9)',
			'--modal-fondo': '#0b2224',
			'--modal-cabecera-fondo': '#07181a',
			'--borde': '#14383b',
			'--borde-suave': '#0f2b2e',
			'--borde-fuerte': '#1d4a4e',
			'--texto': '#e0f2f1',
			'--texto-suave': '#93b8b5',
			'--texto-tenue': '#6f9491',
			'--indigo-500': '#2dd4bf',
			'--indigo-600': '#14b8a6',
			'--indigo-700': '#0d9488',
			'--primario': '#14b8a6',
			'--primario-fuerte': '#0d9488',
			'--primario-texto': '#5eead4',
			'--primario-tenue': '#042f2e',
			'--primario-borde': '#115e59',
			'--accion-gradiente': 'linear-gradient(135deg, #14b8a6, #0891b2)',
			'--tabla-gradiente': 'linear-gradient(100deg, #0f766e, #0e7490)',
			'--detalle-gradiente': 'linear-gradient(105deg, #115e59 0%, #0e7490 100%)',
			'--foco': '#2dd4bf',
			'--fila-par-fondo': '#0b2224',
			'--fila-par-texto': '#e0f2f1',
			'--fila-impar-fondo': '#08191b',
			'--fila-impar-texto': '#e0f2f1',
			'--fila-hover-fondo': 'rgba(20, 184, 166, 0.08)',
			'--tabla-linea-color': '#14383b',
			'--lista-linea-color': '#14383b',
			'--barra-lotes-fondo': 'linear-gradient(180deg, #0f2b2e 0%, #0a2022 100%)',
			'--barra-lotes-borde': '#1d4a4e',
			'--barra-lotes-chip': '#08191b',
			'--barra-lotes-chip-borde': '#14383b',
			'--barra-lotes-info': '#e0f2f1',
			'--barra-lotes-tecla': '#0a2022',
			'--barra-lotes-tecla-borde': '#14383b',
			'--barra-lotes-tecla-texto': '#b8d6d3',
			'--barra-lotes-hover': 'linear-gradient(135deg, #14b8a6, #0891b2)',
			'--barra-lotes-glow': 'rgba(20, 184, 166, 0.3)'
		},
		claro: {
			'--fondo-app': '#f0faf9',
			'--superficie': '#ffffff',
			'--superficie-alta': '#f2fbfa',
			'--superficie-suave': '#e6f5f3',
			'--superficie-hover': '#d9f0ed',
			'--superficie-panel': 'rgba(255, 255, 255, 0.8)',
			'--modal-fondo': '#ffffff',
			'--modal-cabecera-fondo': '#f2fbfa',
			'--borde': '#c8e6e2',
			'--borde-suave': '#dcefec',
			'--borde-fuerte': '#a7d8d2',
			'--texto': '#0f2a28',
			'--texto-suave': '#4f736f',
			'--texto-tenue': '#749691',
			'--indigo-500': '#0d9488',
			'--indigo-600': '#0f766e',
			'--indigo-700': '#115e59',
			'--primario': '#0f766e',
			'--primario-fuerte': '#115e59',
			'--primario-texto': '#134e4a',
			'--primario-tenue': '#ccfbf1',
			'--primario-borde': '#99f6e4',
			'--accion-gradiente': 'linear-gradient(135deg, #0d9488, #14b8a6)',
			'--tabla-gradiente': 'linear-gradient(100deg, #115e59, #0e7490)',
			'--detalle-gradiente': 'linear-gradient(105deg, #115e59 0%, #0e7490 100%)',
			'--foco': '#0f766e',
			'--fila-par-fondo': '#e6f5f3',
			'--fila-par-texto': '#0f2a28',
			'--fila-impar-fondo': '#ffffff',
			'--fila-impar-texto': '#0f2a28',
			'--fila-hover-fondo': 'rgba(15, 118, 110, 0.06)',
			'--tabla-linea-color': '#dcefec',
			'--lista-linea-color': '#dcefec',
			'--barra-lotes-fondo': 'linear-gradient(180deg, #ffffff 0%, #e6f5f3 100%)',
			'--barra-lotes-borde': '#a7d8d2',
			'--barra-lotes-chip': '#e6f5f3',
			'--barra-lotes-chip-borde': '#c8e6e2',
			'--barra-lotes-info': '#0f2a28',
			'--barra-lotes-tecla': '#ffffff',
			'--barra-lotes-tecla-borde': '#c8e6e2',
			'--barra-lotes-tecla-texto': '#4f736f',
			'--barra-lotes-hover': 'linear-gradient(135deg, #0d9488, #14b8a6)',
			'--barra-lotes-glow': 'rgba(15, 118, 110, 0.2)'
		}
	},
	'cielo-estrellado': {
		oscuro: {
			'--fondo-app': '#050b1f',
			'--superficie': '#0a1435',
			'--superficie-alta': '#101d4a',
			'--superficie-suave': '#081129',
			'--superficie-hover': '#16234f',
			'--superficie-panel': 'rgba(10, 20, 53, 0.9)',
			'--modal-fondo': '#101d4a',
			'--modal-cabecera-fondo': '#0a1435',
			'--borde': '#1b2b5c',
			'--borde-suave': '#14224a',
			'--borde-fuerte': '#2a3d75',
			'--texto': '#e6ecff',
			'--texto-suave': '#9db0d8',
			'--texto-tenue': '#7590bf',
			'--indigo-500': '#7dd3fc',
			'--indigo-600': '#38bdf8',
			'--indigo-700': '#0ea5e9',
			'--primario': '#38bdf8',
			'--primario-fuerte': '#0ea5e9',
			'--primario-texto': '#7dd3fc',
			'--primario-tenue': '#0b2a3f',
			'--primario-borde': '#075985',
			'--accion-gradiente': 'linear-gradient(135deg, #38bdf8, #6366f1)',
			'--tabla-gradiente': 'linear-gradient(100deg, #1e3a8a, #0369a1)',
			'--detalle-gradiente': 'linear-gradient(105deg, #1e3a8a 0%, #0369a1 100%)',
			'--foco': '#38bdf8',
			'--fila-par-fondo': '#101d4a',
			'--fila-par-texto': '#e6ecff',
			'--fila-impar-fondo': '#081129',
			'--fila-impar-texto': '#e6ecff',
			'--fila-hover-fondo': 'rgba(56, 189, 248, 0.08)',
			'--tabla-linea-color': '#1b2b5c',
			'--lista-linea-color': '#1b2b5c',
			'--barra-lotes-fondo': 'linear-gradient(180deg, #16234f 0%, #0a1435 100%)',
			'--barra-lotes-borde': '#2a3d75',
			'--barra-lotes-chip': '#081129',
			'--barra-lotes-chip-borde': '#1b2b5c',
			'--barra-lotes-info': '#e6ecff',
			'--barra-lotes-tecla': '#0b1733',
			'--barra-lotes-tecla-borde': '#1b2b5c',
			'--barra-lotes-tecla-texto': '#b9c8ea',
			'--barra-lotes-hover': 'linear-gradient(135deg, #38bdf8, #6366f1)',
			'--barra-lotes-glow': 'rgba(56, 189, 248, 0.3)'
		},
		claro: {
			'--fondo-app': '#eef4ff',
			'--superficie': '#ffffff',
			'--superficie-alta': '#f5f9ff',
			'--superficie-suave': '#e8f0fe',
			'--superficie-hover': '#dbe8fd',
			'--superficie-panel': 'rgba(255, 255, 255, 0.8)',
			'--modal-fondo': '#ffffff',
			'--modal-cabecera-fondo': '#f5f9ff',
			'--borde': '#cddcf5',
			'--borde-suave': '#dfe9f8',
			'--borde-fuerte': '#b0c9ee',
			'--texto': '#0f1e3d',
			'--texto-suave': '#52688f',
			'--texto-tenue': '#7b8fb5',
			'--indigo-500': '#2563eb',
			'--indigo-600': '#1d4ed8',
			'--indigo-700': '#1e40af',
			'--primario': '#1d4ed8',
			'--primario-fuerte': '#1e40af',
			'--primario-texto': '#1e3a8a',
			'--primario-tenue': '#dbeafe',
			'--primario-borde': '#bfdbfe',
			'--accion-gradiente': 'linear-gradient(135deg, #2563eb, #0ea5e9)',
			'--tabla-gradiente': 'linear-gradient(100deg, #1e40af, #0369a1)',
			'--detalle-gradiente': 'linear-gradient(105deg, #1e3a8a 0%, #0369a1 100%)',
			'--foco': '#1d4ed8',
			'--fila-par-fondo': '#e8f0fe',
			'--fila-par-texto': '#0f1e3d',
			'--fila-impar-fondo': '#ffffff',
			'--fila-impar-texto': '#0f1e3d',
			'--fila-hover-fondo': 'rgba(29, 78, 216, 0.06)',
			'--tabla-linea-color': '#dfe9f8',
			'--lista-linea-color': '#dfe9f8',
			'--barra-lotes-fondo': 'linear-gradient(180deg, #ffffff 0%, #e8f0fe 100%)',
			'--barra-lotes-borde': '#b0c9ee',
			'--barra-lotes-chip': '#e8f0fe',
			'--barra-lotes-chip-borde': '#cddcf5',
			'--barra-lotes-info': '#0f1e3d',
			'--barra-lotes-tecla': '#ffffff',
			'--barra-lotes-tecla-borde': '#cddcf5',
			'--barra-lotes-tecla-texto': '#52688f',
			'--barra-lotes-hover': 'linear-gradient(135deg, #2563eb, #0ea5e9)',
			'--barra-lotes-glow': 'rgba(29, 78, 216, 0.2)'
		}
	},
	marfil: {
		oscuro: {
			'--fondo-app': '#12100d',
			'--superficie': '#191612',
			'--superficie-alta': '#211d18',
			'--superficie-suave': '#171410',
			'--superficie-hover': '#29241d',
			'--superficie-panel': 'rgba(25, 22, 18, 0.9)',
			'--modal-fondo': '#211d18',
			'--modal-cabecera-fondo': '#191612',
			'--borde': '#332d25',
			'--borde-suave': '#28231d',
			'--borde-fuerte': '#453d32',
			'--texto': '#f3ede2',
			'--texto-suave': '#b8ac99',
			'--texto-tenue': '#8f8474',
			'--indigo-500': '#d6bd8f',
			'--indigo-600': '#c2a878',
			'--indigo-700': '#a8895a',
			'--primario': '#c2a878',
			'--primario-fuerte': '#a8895a',
			'--primario-texto': '#e8d5b0',
			'--primario-tenue': '#2e2717',
			'--primario-borde': '#5c4d33',
			'--accion-gradiente': 'linear-gradient(135deg, #c2a878, #a8895a)',
			'--tabla-gradiente': 'linear-gradient(100deg, #4a3f2a, #6b5a3a)',
			'--detalle-gradiente': 'linear-gradient(105deg, #4a3f2a 0%, #6b5a3a 100%)',
			'--foco': '#d6bd8f',
			'--fila-par-fondo': '#211d18',
			'--fila-par-texto': '#f3ede2',
			'--fila-impar-fondo': '#171410',
			'--fila-impar-texto': '#f3ede2',
			'--fila-hover-fondo': 'rgba(194, 168, 120, 0.08)',
			'--tabla-linea-color': '#332d25',
			'--lista-linea-color': '#332d25',
			'--barra-lotes-fondo': 'linear-gradient(180deg, #29241d 0%, #1d1915 100%)',
			'--barra-lotes-borde': '#453d32',
			'--barra-lotes-chip': '#171410',
			'--barra-lotes-chip-borde': '#332d25',
			'--barra-lotes-info': '#f3ede2',
			'--barra-lotes-tecla': '#1d1915',
			'--barra-lotes-tecla-borde': '#332d25',
			'--barra-lotes-tecla-texto': '#cfc3b0',
			'--barra-lotes-hover': 'linear-gradient(135deg, #c2a878, #a8895a)',
			'--barra-lotes-glow': 'rgba(194, 168, 120, 0.25)'
		},
		claro: {
			'--fondo-app': '#f7f4ec',
			'--superficie': '#fffdf7',
			'--superficie-alta': '#faf7ef',
			'--superficie-suave': '#f2ede1',
			'--superficie-hover': '#ebe4d4',
			'--superficie-panel': 'rgba(255, 253, 247, 0.8)',
			'--modal-fondo': '#fffdf7',
			'--modal-cabecera-fondo': '#faf7ef',
			'--borde': '#e0d8c6',
			'--borde-suave': '#eae3d5',
			'--borde-fuerte': '#cbbfa6',
			'--texto': '#2b2620',
			'--texto-suave': '#6f6658',
			'--texto-tenue': '#948a7a',
			'--indigo-500': '#a8895a',
			'--indigo-600': '#8a6d3b',
			'--indigo-700': '#6f5629',
			'--primario': '#8a6d3b',
			'--primario-fuerte': '#6f5629',
			'--primario-texto': '#5c4720',
			'--primario-tenue': '#f5ecd7',
			'--primario-borde': '#dfcda6',
			'--accion-gradiente': 'linear-gradient(135deg, #a8895a, #c2a878)',
			'--tabla-gradiente': 'linear-gradient(100deg, #6f5629, #8a6d3b)',
			'--detalle-gradiente': 'linear-gradient(105deg, #6f5629 0%, #8a6d3b 100%)',
			'--foco': '#8a6d3b',
			'--fila-par-fondo': '#f2ede1',
			'--fila-par-texto': '#2b2620',
			'--fila-impar-fondo': '#fffdf7',
			'--fila-impar-texto': '#2b2620',
			'--fila-hover-fondo': 'rgba(138, 109, 59, 0.06)',
			'--tabla-linea-color': '#eae3d5',
			'--lista-linea-color': '#eae3d5',
			'--barra-lotes-fondo': 'linear-gradient(180deg, #fffdf7 0%, #f2ede1 100%)',
			'--barra-lotes-borde': '#cbbfa6',
			'--barra-lotes-chip': '#f2ede1',
			'--barra-lotes-chip-borde': '#e0d8c6',
			'--barra-lotes-info': '#2b2620',
			'--barra-lotes-tecla': '#fffdf7',
			'--barra-lotes-tecla-borde': '#e0d8c6',
			'--barra-lotes-tecla-texto': '#6f6658',
			'--barra-lotes-hover': 'linear-gradient(135deg, #a8895a, #c2a878)',
			'--barra-lotes-glow': 'rgba(138, 109, 59, 0.2)'
		}
	}
};

export function esPreset(valor: unknown): valor is Preset {
	return typeof valor === 'string' && (PRESETS as readonly string[]).includes(valor);
}

/** Tokens efectivos de un preset para un modo (base + overrides). */
export function tokensDe(preset: Preset, modo: Modo): Tokens {
	if (preset === 'bonanza') return { ...BASE[modo] };
	return { ...BASE[modo], ...OVERRIDES[preset][modo] };
}

/** Un valor con `}` o `;` rompería el bloque CSS; se descarta. */
function valorSeguro(valor: string): boolean {
	return typeof valor === 'string' && valor.length > 0 && !/[<>{};]/.test(valor);
}

function variables(tokens: Tokens): string {
	return Object.entries(tokens)
		.filter(([, valor]) => valorSeguro(valor))
		.map(([clave, valor]) => `${clave}:${valor};`)
		.join('');
}

/**
 * CSS de un preset. Usa `html[data-tema=...]` para ganarle por especificidad
 * a los temas base, sin depender del orden de los `<style>`.
 */
export function cssPreset(preset: Preset | string): string {
	const id: Preset = esPreset(preset) ? preset : 'bonanza';
	return (
		`html[data-tema="oscuro"]{${variables(tokensDe(id, 'oscuro'))}}` +
		`html[data-tema="claro"]{${variables(tokensDe(id, 'claro'))}}`
	);
}

/** Colores de la mini maqueta de cada tarjeta en la pantalla de Apariencia. */
export function muestraPreset(preset: Preset, modo: Modo) {
	const tokens = tokensDe(preset, modo);
	return {
		fondo: tokens['--fondo-app'],
		superficie: tokens['--superficie'],
		borde: tokens['--borde'],
		texto: tokens['--texto'],
		primario: tokens['--primario'],
		encabezado: tokens['--tabla-gradiente']
	};
}
