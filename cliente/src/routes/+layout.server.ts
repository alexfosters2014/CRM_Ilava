import { esPreset, type Preset } from '#lib/estilos/presets.ts';
import type { LayoutServerLoad } from './$types';

/**
 * Carga la paleta global (un preset) para inyectar sus tokens como variables
 * CSS en el layout raíz. El modo claro/oscuro es local del navegador y lo fija
 * `app.html` antes del primer paint.
 *
 * El fetch va a la Web API en otro origen (contenedor `backend`), así que hay
 * que reenviar la cookie de sesión a mano: `event.fetch` no propaga cookies a
 * orígenes distintos. Sin ella la API responde 403 y el layout caería siempre
 * en Bonanza.
 */
const PRESET_POR_DEFECTO: Preset = 'bonanza';
const apiBase = () => process.env.API_URL ?? 'http://localhost:8080';

export const load: LayoutServerLoad = async ({ fetch, request }) => {
	const cookie = request.headers.get('cookie');

	try {
		const res = await fetch(`${apiBase()}/api/configuracion/apariencia`, {
			headers: cookie ? { cookie } : {}
		});
		if (!res.ok) return { preset: PRESET_POR_DEFECTO };
		const datos = (await res.json()) as { preset?: unknown };
		return { preset: esPreset(datos?.preset) ? datos.preset : PRESET_POR_DEFECTO };
	} catch {
		return { preset: PRESET_POR_DEFECTO };
	}
};
