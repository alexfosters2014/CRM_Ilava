<script lang="ts">
	import { Banner, MenuLateral } from '#lib/componentes/index.ts';
	import { salir } from '#lib/servicios-datos-api/index.ts';
	import type { LayoutProps } from './$types';

	/**
	 * Shell autenticado: Banner superior + Menú lateral colapsable + contenido.
	 * Envuelve todas las rutas de (app)/. El estado de expansión del menú vive
	 * acá para que persista al navegar entre pantallas.
	 */
	let { children, data }: LayoutProps = $props();

	let menuExpandido = $state(false);

	async function cerrarSesion() {
		await salir();
		location.href = '/login';
	}
</script>

<Banner usuario={data.usuario} />
<MenuLateral
	expandido={menuExpandido}
	usuario={data.usuario}
	pantallas={data.pantallas}
	onCerrarSesion={cerrarSesion}
	onExpandir={() => (menuExpandido = true)}
	onColapsar={() => (menuExpandido = false)}
/> 

<div class="contenido {menuExpandido ? 'menu-abierto' : ''}">
	{@render children()}
</div>

<style>
	/* Deja espacio para el menú fijo y el banner. El contenido arranca a 10px
	   del menú y termina a 10px del borde derecho en todas las pantallas. */
	.contenido {
		margin-left: calc(var(--menu-izquierda) + var(--menu-colapsado) + var(--menu-separacion));
		padding: 1.75rem var(--contenido-margen) 2.5rem;
		min-height: calc(100dvh - 3.75rem);
		transition: margin-left 250ms cubic-bezier(0.4, 0, 0.2, 1);
	}

	.contenido.menu-abierto {
		margin-left: calc(var(--menu-izquierda) + var(--menu-expandido) + var(--menu-separacion));
	}

	@media (max-width: 48rem) {
		.contenido {
			margin-left: calc(var(--menu-izquierda) + var(--menu-colapsado) + var(--menu-separacion));
			padding: 1.25rem var(--contenido-margen) 2rem;
		}

		/* En pantallas chicas el menú expandido se superpone: no hay ancho
		   útil para correr todo el contenido 270px. */
		.contenido.menu-abierto {
			margin-left: calc(var(--menu-izquierda) + var(--menu-colapsado) + var(--menu-separacion));
		}
	}
</style>
