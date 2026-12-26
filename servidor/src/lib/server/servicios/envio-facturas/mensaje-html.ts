/**
 * Capa: Servicios — cuerpo HTML del correo de envío de comprobantes.
 *
 * El mensaje se edita como texto plano: los saltos de línea se convierten en
 * <br> y los espacios repetidos o de sangría en &nbsp; para que el cliente de
 * correo no los colapse al renderizar HTML. Primero se escapa el HTML para
 * mostrar el texto tal cual se escribió.
 */
export function mensajeAHtml(texto: string): string {
	const escapado = texto
		.replace(/&/g, '&amp;')
		.replace(/</g, '&lt;')
		.replace(/>/g, '&gt;')
		.replace(/"/g, '&quot;')
		.replace(/'/g, '&#39;');

	const lineas = escapado
		.replace(/\r\n?/g, '\n')
		.split('\n')
		.map((linea) => {
			const conTabs = linea.replace(/\t/g, '    ');
			const sangria = conTabs.match(/^ +/)?.[0] ?? '';
			const resto = conTabs
				.slice(sangria.length)
				.replace(/ {2,}/g, (bloque) => '&nbsp;'.repeat(bloque.length));
			return '&nbsp;'.repeat(sangria.length) + resto;
		});

	return `<div style="font-family: Arial, Helvetica, sans-serif; font-size: 14px; line-height: 1.5;">${lineas.join('<br>')}</div>`;
}
