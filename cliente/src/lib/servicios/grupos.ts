/**
 * Fondo de cabecera/preview de un grupo: degradado desde el color elegido
 * hasta el color final del tema (gris oscuro en oscuro, blanco en claro).
 */
const FIN_GRADIENTE = 'var(--grupo-degrade-fin, #1f2937)';

export function fondoGrupo(colorFondo: string | null | undefined): string {
	const color = colorFondo?.trim() || '#3346b8';
	return `linear-gradient(90deg, ${color} 0%, ${FIN_GRADIENTE} 100%)`;
}
