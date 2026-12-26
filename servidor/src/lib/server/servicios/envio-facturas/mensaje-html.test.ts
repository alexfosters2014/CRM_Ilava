import { describe, expect, it } from 'vitest';
import { mensajeAHtml } from './mensaje-html.ts';

describe('mensajeAHtml', () => {
	it('respeta saltos de línea y líneas vacías', () => {
		const html = mensajeAHtml('Hola CLEMER SA:\n\nAdjuntamos 3 comprobantes.\nSaludos.');
		expect(html).toContain(
			'Hola CLEMER SA:<br><br>Adjuntamos 3 comprobantes.<br>Saludos.'
		);
	});

	it('normaliza saltos CRLF y CR', () => {
		expect(mensajeAHtml('Línea 1\r\nLínea 2\rLínea 3')).toContain(
			'Línea 1<br>Línea 2<br>Línea 3'
		);
	});

	it('preserva espacios múltiples, sangría y tabulaciones', () => {
		const html = mensajeAHtml('  Hola   mundo\n\tDetalle');
		expect(html).toContain(
			'&nbsp;&nbsp;Hola&nbsp;&nbsp;&nbsp;mundo<br>&nbsp;&nbsp;&nbsp;&nbsp;Detalle'
		);
	});

	it('escapa caracteres HTML para mostrar el texto literal', () => {
		const html = mensajeAHtml('<script>alert("x")</script> & \'fin\'');
		expect(html).toContain(
			'&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt; &amp; &#39;fin&#39;'
		);
		expect(html).not.toContain('<script>');
	});

	it('envuelve el mensaje en un contenedor HTML con tipografía legible', () => {
		const html = mensajeAHtml('Hola');
		expect(html.startsWith('<div style="')).toBe(true);
		expect(html.endsWith('</div>')).toBe(true);
	});
});
