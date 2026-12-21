<!--
	Punto amarillo del icono de edición: indica que la plantilla o factura
	tiene al menos un campo auxiliar con datos. Queda tangente a la esquina
	superior derecha del botón, sobresale hacia afuera y pulsa infinitamente
	de 1× a 1.7×.
-->
<span class="punto-auxiliar" aria-hidden="true"></span>

<style>
	.punto-auxiliar {
		position: absolute;
		top: -0.23rem;
		right: -0.23rem;
		width: 0.5rem;
		height: 0.5rem;
		border-radius: 50%;
		background: #fbbf24;
		transform-origin: center;
		animation: pulsoPuntoAuxiliar 1.4s ease-in-out infinite;
		pointer-events: none;
	}

	@keyframes pulsoPuntoAuxiliar {
		0%, 100% {
			transform: scale(1);
		}
		50% {
			transform: scale(1.7);
		}
	}
</style>
