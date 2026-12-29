/**
 * Capa: Servicios — búsqueda difusa de servicios por partes del texto.
 *
 * El usuario escribe cualquier parte o partes del contacto/nombre de fantasía
 * y el select muestra las coincidencias. Cada palabra se busca por separado y
 * en cualquier orden; la coincidencia exacta y las de inicio de texto pesan más.
 */

export interface ServicioBuscable {
	id: number;
	contactoFacturacion: string;
	nombreFantasia?: string | null;
	habilitado?: boolean;
}

function normalizar(texto: string): string {
	return texto
		.normalize('NFD')
		.replace(/[\u0300-\u036f]/g, '')
		.toLowerCase()
		.trim();
}

function escaparRegex(texto: string): string {
	return texto.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function puntuar(servicio: ServicioBuscable, tokens: string[]): number {
	const contacto = normalizar(servicio.contactoFacturacion);
	const fantasia = normalizar(servicio.nombreFantasia ?? '');
	const haystack = `${contacto} ${fantasia}`;
	let puntaje = 0;

	for (const token of tokens) {
		if (!haystack.includes(token)) return 0;
		if (contacto === token || fantasia === token) puntaje += 100;
		else if (contacto.startsWith(token) || fantasia.startsWith(token)) puntaje += 60;
		else if (new RegExp(`(^|[^a-z0-9])${escaparRegex(token)}`).test(haystack)) puntaje += 35;
		else puntaje += 15;
		if (contacto.includes(token)) puntaje += 5;
	}
	// Preferir habilitados y textos más cortos ante empate.
	if (servicio.habilitado !== false) puntaje += 2;
	puntaje -= contacto.length / 1000;
	return puntaje;
}

export function buscarServicios<T extends ServicioBuscable>(
	servicios: T[],
	consulta: string,
	limite = 30,
	incluirDeshabilitados = false
): T[] {
	const tokens = normalizar(consulta)
		.split(/\s+/)
		.filter(Boolean);
	if (tokens.length === 0) {
		const base = incluirDeshabilitados
			? servicios
			: servicios.filter((servicio) => servicio.habilitado !== false);
		return base.slice(0, limite);
	}

	return servicios
		.filter((servicio) => incluirDeshabilitados || servicio.habilitado !== false)
		.map((servicio) => ({ servicio, puntaje: puntuar(servicio, tokens) }))
		.filter((item) => item.puntaje > 0)
		.sort(
			(a, b) =>
				b.puntaje - a.puntaje ||
				a.servicio.contactoFacturacion.localeCompare(b.servicio.contactoFacturacion)
		)
		.slice(0, limite)
		.map((item) => item.servicio);
}
