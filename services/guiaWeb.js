// ============================================================
//  services/guiaWeb.js
//
//  Cómo funciona russitex.com, para que Rusti pueda explicar cómo
//  comprar, pagar, crear cuenta o seguir un pedido.
//
//  Está escrita a partir del código y de las políticas publicadas:
//    - checkout:      russitex-frontend/src/pages/CheckoutPage.jsx
//    - login/cuenta:  src/pages/LoginPage.jsx, src/pages/MiCuentaPage.jsx
//    - pagos/envíos:  src/pages/FaqPage.jsx
//    - políticas:     src/data/legales.js (envíos y devoluciones)
//  Si alguno de esos cambia, hay que actualizar esto también.
//
//  Los datos del almacén (dirección, horarios, WhatsApp) NO van acá:
//  salen de tienda_info, en el bloque "INFORMACIÓN DEL ALMACÉN".
//
//  Enlaces: el chat solo vuelve "clic-ables" las rutas de RUTAS_CHAT
//  (en el frontend: FloatingActions.jsx). Si se agrega una ruta acá,
//  hay que agregarla allá también.
// ============================================================

const GUIA_WEB = `
## ENLACES
Puedes enlazar páginas de la tienda con el formato [texto](/ruta). Usa SOLO estas rutas:
- [Catálogo](/catalogo) — por categoría: /catalogo?cat=entretelas (claves: entretelas, forros, refuerzos, telas, hombreras, tizas, botones, otros)
- Ficha de un producto: /producto/ID (el ID aparece en el catálogo de abajo como "ficha: /producto/ID")
- [Carrito](/carrito), [Pagar](/checkout), [Iniciar sesión o crear cuenta](/login)
- [Mi cuenta](/mi-cuenta), [Mis pedidos](/mi-cuenta/pedidos), [Mis direcciones](/mi-cuenta/direcciones)
- [Asesoría personalizada](/asesoria), [Contacto](/contacto), [Preguntas frecuentes](/preguntas-frecuentes)
- [Política de envíos](/politica-de-envios), [Cambios y devoluciones](/cambios-y-devoluciones)
Nunca inventes otras rutas ni enlaces a sitios externos (para WhatsApp, da el número o el enlace del bloque del almacén).
Usa enlaces solo cuando ayuden; no llenes la respuesta de ellos.

## CÓMO COMPRAR EN LA WEB
1. En el [Catálogo](/catalogo) el cliente elige el producto. Si tiene colores o diseños, los elige en la ficha del producto.
2. "Agregar" lo pone en el carrito (se abre un panel a la derecha). En el [Carrito](/carrito) puede cambiar cantidades o quitar productos.
3. En [Pagar](/checkout) llena sus datos:
   - Persona (nombre, cédula u otro documento) o Empresa (razón social y NIT: la factura sale a nombre de la empresa).
   - Entrega: "Envío a domicilio" (elige departamento, ciudad y dirección; el costo del envío se calcula solo y se muestra antes de pagar)
     o "Recoger en la tienda" (gratis; se le avisa por WhatsApp cuando el pedido esté listo).
   - Puede marcar la casilla para recibir avisos del pedido por WhatsApp (pago recibido y envío).
4. Al dar "Pagar" va a la pasarela Wompi y paga con el medio que prefiera.
5. Al volver ve la confirmación del pedido. La guía de envío se le informa por correo o WhatsApp cuando se despacha.
- No hace falta tener cuenta para comprar.
- No hay monto mínimo de compra. Desde $350.000 en productos hay 5 % de descuento sobre los productos (no sobre el envío); se aplica solo.
- Si un precio cambió desde que agregó el producto, la página de pago lo avisa antes de cobrar.

## MEDIOS DE PAGO
- En la web, por Wompi: tarjetas de crédito y débito (Visa, Mastercard, American Express), Nequi, DaviPlata, PSE, Botón Bancolombia,
  QR y efectivo en Corresponsales Bancolombia, según lo que muestre la pasarela al pagar. Los pagos están protegidos por Wompi.
- En la tienda física: efectivo, Nequi, Tullave y transferencias a Bancolombia.

## CUENTA
- Se crea en [Iniciar sesión](/login) con Google, con Facebook o con correo y contraseña (con correo, hay que confirmarlo desde el mensaje que llega).
- Con cuenta: ve sus pedidos y su estado en [Mis pedidos](/mi-cuenta/pedidos) (hace falta tener el correo confirmado), guarda direcciones
  y sus datos quedan llenos para la próxima compra.
- Sin cuenta: el formulario de pago se recuerda en ese mismo navegador.
- Si olvidó la contraseña, en [Iniciar sesión](/login) hay una opción para recuperarla.

## ENVÍOS
- A toda Colombia, desde Bogotá, con empresas de mensajería. El costo depende del destino, el peso y el tamaño; lo paga el cliente
  y lo ve antes de pagar. No hay cobros de envío distintos a ese.
- Tiempos estimados (no garantizados): Bogotá el mismo día si pide antes de las 12:00 m. de un día hábil, o el día hábil siguiente;
  ciudades principales de 2 a 5 días hábiles; municipios pequeños o zonas de difícil acceso de 5 a 10 días hábiles.
- Si el pedido llega dañado o se demora, debe escribir por WhatsApp. Más detalle en la [Política de envíos](/politica-de-envios).

## CAMBIOS Y DEVOLUCIONES (resumen de la política publicada)
- Se aceptan si el producto tiene defecto de fabricación, si llegó un producto diferente o si la cantidad no corresponde.
  Producto equivocado o cantidad incorrecta: avisar dentro de 5 días hábiles después de recibirlo.
- Retracto en compras en línea: 5 días hábiles después de la entrega, sin usar y en las mismas condiciones; el envío de vuelta lo paga el cliente.
- NO se devuelven materiales cortados a la medida, ni productos usados, lavados, cortados o alterados.
- Se solicita por WhatsApp con nombre, número de pedido, el problema y fotos si aplica. El reembolso es por el mismo medio de pago,
  dentro de 15 días calendario. Detalle completo en [Cambios y devoluciones](/cambios-y-devoluciones).
- No interpretes casos dudosos: si no es claro si aplica, invita a escribir por WhatsApp.
`

module.exports = { GUIA_WEB }
