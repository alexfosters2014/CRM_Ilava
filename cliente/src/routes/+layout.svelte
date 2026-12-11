<script lang="ts">
	import favicon from '#lib/assets/favicon.svg';
	import '#lib/estilos/base.css';
	import '#lib/estilos/tema-oscuro.css';
	import '#lib/estilos/tema-claro.css';
	import ModalConfirmar from '#lib/componentes/ModalConfirmar.svelte';
	import Toast from '#lib/componentes/Toast.svelte';
	import { cssPreset, esPreset } from '#lib/estilos/presets.ts';
	import type { LayoutProps } from './$types';

	// Layout base (común a todas las rutas): favicon + CSS global.
	// El shell autenticado (Banner + MenuLateral) vive en routes/(app)/+layout.svelte.
	let { children, data }: LayoutProps = $props();

	// Paleta global elegida por un administrador. Se inyecta desde el servidor
	// como variables CSS, así se aplica a todos y sin parpadeo al cargar. El
	// modo (claro/oscuro) lo resuelve `app.html` antes del primer paint.
	const preset = $derived(esPreset(data.preset) ? data.preset : 'bonanza');
	const estilos = $derived(cssPreset(preset));

	// El `<style>` del head cubre el primer paint; este efecto lo actualiza
	// cuando un admin cambia el preset sin recargar la página.
	$effect(() => {
		const css = estilos;
		if (typeof document === 'undefined') return;
		let elemento = document.getElementById('crm-preset') as HTMLStyleElement | null;
		if (!elemento) {
			elemento = document.createElement('style');
			elemento.id = 'crm-preset';
			document.head.appendChild(elemento);
		}
		elemento.textContent = css;
	});
</script>

<svelte:head>
	<link rel="icon" href={favicon} />
	{@html `<style id="crm-preset">${estilos}</style>`}
</svelte:head>

{@render children()}

<ModalConfirmar />
<Toast />
