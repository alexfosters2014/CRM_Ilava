import { hashDestino, type GrupoEnvio } from './agrupar.ts';

/**
 * Capa: Servicios — ajustes manuales de un borrador de envío de comprobantes.
 *
 * Al regenerar los grupos desde Servicios se conservan las decisiones del
 * usuario: destinatarios editados a mano, asunto/mensaje por fila y filas
 * excluidas del envío. También se compara el resultado efectivo para no
 * reescribir el borrador en cada consulta si nada cambió.
 */

export interface GrupoEnvioPrevio {
	id: number;
	servicioId: number;
	etiqueta: string | null;
	destinatarios: string[];
	destinatariosBase: string[] | null;
	destinatariosOverride: boolean;
	excluidaManual: boolean;
	asunto: string | null;
	mensaje: string | null;
}

export function aplicarAjustesExistentes(
	grupos: GrupoEnvio[],
	anteriores: GrupoEnvioPrevio[]
): void {
	const usados = new Set<number>();
	for (const grupo of grupos) {
		const hashNuevo = hashDestino(grupo.destinatarios);
		let anterior = anteriores.find(
			(item) =>
				!usados.has(item.id) &&
				item.servicioId === grupo.servicioId &&
				hashDestino(item.destinatarios) === hashNuevo &&
				(item.etiqueta ?? null) === (grupo.etiqueta ?? null)
		);
		if (!anterior) {
			anterior = anteriores.find(
				(item) =>
					!usados.has(item.id) &&
					item.servicioId === grupo.servicioId &&
					(item.destinatariosOverride ||
						item.excluidaManual ||
						item.asunto !== null ||
						item.mensaje !== null) &&
					((item.etiqueta ?? null) === (grupo.etiqueta ?? null) || grupo.etiqueta === null)
			);
		}
		if (!anterior) continue;
		usados.add(anterior.id);

		if (anterior.destinatariosOverride && anterior.destinatarios.length > 0) {
			grupo.destinatariosBase = [...grupo.destinatarios];
			grupo.destinatarios = [...anterior.destinatarios];
			grupo.destinatariosOverride = true;
			grupo.destinoHash = hashDestino(grupo.destinatarios);
		}
		if (anterior.asunto !== null) grupo.asunto = anterior.asunto;
		if (anterior.mensaje !== null) grupo.mensaje = anterior.mensaje;
		if (anterior.excluidaManual) {
			grupo.excluidaManual = true;
			grupo.incluida = false;
			grupo.estadoInicial = 'OMITIDO';
			grupo.motivo = null;
		}
	}
}

function mailsCanonicos(mails: string[] | null | undefined): string {
	return [...new Set((mails ?? []).map((mail) => mail.trim().toLowerCase()))].sort().join(',');
}

function firmaGrupo(grupo: {
	servicioId: number;
	etiqueta: string | null;
	destinatarios: string[];
	destinatariosBase?: string[] | null;
	destinatariosOverride?: boolean;
	excluidaManual?: boolean;
	asunto?: string | null;
	mensaje?: string | null;
}): string {
	const override = Boolean(grupo.destinatariosOverride);
	return JSON.stringify([
		grupo.servicioId,
		grupo.etiqueta ?? null,
		mailsCanonicos(grupo.destinatarios),
		override,
		override ? mailsCanonicos(grupo.destinatariosBase) : '',
		Boolean(grupo.excluidaManual),
		grupo.asunto ?? null,
		grupo.mensaje ?? null
	]);
}

/** ¿El resultado de regenerar con ajustes es igual al borrador actual? */
export function mismosGruposEfectivos(
	grupos: GrupoEnvio[],
	actuales: GrupoEnvioPrevio[]
): boolean {
	const esperados = grupos.map(firmaGrupo).sort();
	const vigentes = actuales.map(firmaGrupo).sort();
	return JSON.stringify(esperados) === JSON.stringify(vigentes);
}
