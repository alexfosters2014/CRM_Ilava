import {
	MODULOS_DOCUMENTO,
	type ModuloDocumento
} from '../base-datos/esquemas/documentos.ts';
import { puede, type UsuarioSesion } from '../permisos/reglas.ts';

/**
 * Capa: Documentos — autorización por módulo.
 *
 * El prefijo `/api/documentos` está declarado en varias pantallas para que el
 * guard de la API no lo bloquee. Acá se decide si el usuario puede operar sobre
 * el módulo concreto del documento.
 */

const CLAVE_POR_MODULO: Record<ModuloDocumento, string> = {
	FACTURACION: 'multifacturador',
	COBRANZA: 'cobranza',
	// Todavía no existe la pantalla de órdenes de compra: la clave no está en
	// el catálogo y `puede` devuelve false hasta que se implemente.
	ORDENES_COMPRA: 'ordenes-compra',
	REPORTES: 'servicios'
};

export function puedeAccederModuloDocumento(
	usuario: UsuarioSesion,
	modulo: ModuloDocumento
): boolean {
	return puede(usuario, CLAVE_POR_MODULO[modulo]);
}

/** Los documentos guardan el módulo como texto; validarlo antes de indexar. */
export function esModuloDocumento(valor: string): valor is ModuloDocumento {
	return (MODULOS_DOCUMENTO as readonly string[]).includes(valor);
}
