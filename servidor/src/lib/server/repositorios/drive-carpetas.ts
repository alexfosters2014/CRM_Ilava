import { and, eq } from 'drizzle-orm';
import { db } from '../base-datos/conexion.ts';
import { driveCarpetas } from '../base-datos/esquemas/documentos.ts';
import type { AlmacenCarpetas, CarpetaCache } from '../servicios/documentos.ts';

/**
 * Capa: Repositorios — caché de carpetas de Drive.
 *
 * Se mantiene separado del servicio de carpetas para que ese servicio se pueda
 * testear sin importar `$app/env` ni abrir una conexión a PostgreSQL.
 */

function aCache(fila: typeof driveCarpetas.$inferSelect): CarpetaCache {
	return {
		id: fila.id,
		conexionId: fila.conexionId,
		modulo: fila.modulo,
		clave: fila.clave,
		ruta: fila.ruta,
		driveFolderId: fila.driveFolderId
	};
}

export function almacenCarpetasDrizzle(): AlmacenCarpetas {
	return {
		async buscar(conexionId, clave) {
			const [fila] = await db
				.select()
				.from(driveCarpetas)
				.where(and(eq(driveCarpetas.conexionId, conexionId), eq(driveCarpetas.clave, clave)))
				.limit(1);
			return fila ? aCache(fila) : undefined;
		},
		async insertar(datos) {
			const [fila] = await db.insert(driveCarpetas).values(datos).returning();
			return aCache(fila);
		}
	};
}
