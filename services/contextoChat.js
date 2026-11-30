// ============================================================
//  services/contextoChat.js
//
//  Arma el bloque "# CONTEXTO ACTUAL" del prompt de Rusti: qué página
//  está viendo el cliente, qué lleva en el carrito y quién es.
//
//  Regla de oro: al prompt solo entra texto que escribe ESTE archivo.
//  Del navegador se aceptan ids, claves y cantidades; los nombres, los
//  precios y los datos del cliente salen del catálogo (Alegra + Supabase)
//  y de la sesión verificada. Si alguien manda texto inventado, no
//  coincide con nada y se descarta.
//
//  Cada función devuelve una línea de texto, o null si no hay nada que
//  decir o algo falló: el chat sigue funcionando sin esa parte.
// ============================================================
const { CATEGORIAS } = require('./categorias')
const pedidosSrv = require('./pedidos')
const { estadoParaCliente } = require('../routes/pedidos')

const MAX_LINEAS_CARRITO = 30
const MAX_CANTIDAD = 999
const PEDIDOS_EN_CONTEXTO = 3

const money = (n) => `$${Math.round(Number(n) || 0).toLocaleString('es-CO')}`
// La unidad puede venir como "Metro" o como "Por metro".
const conUnidad = (p) => {
  const u = String(p.unidad || '').trim().toLowerCase()
  if (!u) return ''
  return u.startsWith('por ') ? ` ${u}` : ` por ${u}`
}

// Páginas conocidas. Cualquier otro "tipo" se trata como 'otra'.
const PAGINAS = {
  inicio:    'la página de inicio',
  catalogo:  'el catálogo',
  producto:  'la ficha de un producto',
  carrito:   'su carrito de compras',
  checkout:  'el formulario de pago (checkout)',
  cuenta:    'su cuenta (Mi cuenta)',
  asesoria:  'la página de asesoría personalizada',
  contacto:  'la página de contacto',
  faq:       'las preguntas frecuentes',
  otra:      'otra página de la tienda',
}

// ------------------------------------------------------------
// Página actual: { tipo, productoId?, categoria? }
// ------------------------------------------------------------
function textoPagina(pagina, catalogo) {
  const tipo = Object.hasOwn(PAGINAS, pagina?.tipo) ? pagina.tipo : 'otra'

  if (tipo === 'producto' && catalogo) {
    const p = catalogo.find((x) => x.id === String(pagina.productoId))
    if (p) {
      const cat = CATEGORIAS[p.categoria] ? `, categoría ${CATEGORIAS[p.categoria]}` : ''
      const agotado = p.disponible === false ? ' (AGOTADO)' : ''
      return `Está viendo la ficha del producto "${p.nombre}"${agotado}: ${money(p.precio)}${conUnidad(p)}${cat}. ` +
        'Si dice "esto" o "este", probablemente se refiere a este producto.'
    }
    return `Está viendo ${PAGINAS.producto}.`
  }

  if (tipo === 'catalogo' && Object.hasOwn(CATEGORIAS, pagina?.categoria)) {
    return `Está viendo el catálogo, filtrado en la categoría ${CATEGORIAS[pagina.categoria]}.`
  }

  return `Está viendo ${PAGINAS[tipo]}.`
}

// ------------------------------------------------------------
// Carrito: [{ productoId, variante, cantidad }]
// Igual que armarCarrito (routes/pagos.js) pero tolerante: una línea
// inválida se descarta en vez de detener todo. Precios del catálogo.
// ------------------------------------------------------------
function textoCarrito(carrito, catalogo) {
  if (!Array.isArray(carrito) || carrito.length === 0) return 'El carrito está vacío.'
  if (!catalogo) return null   // sin catálogo no se puede verificar nada

  const porId = new Map(catalogo.map((p) => [String(p.id), p]))
  const lineas = []
  let total = 0

  for (const linea of carrito.slice(0, MAX_LINEAS_CARRITO)) {
    const p = porId.get(String(linea?.productoId))
    if (!p) continue

    const cantidad = Number(linea.cantidad)
    if (!Number.isInteger(cantidad) || cantidad < 1 || cantidad > MAX_CANTIDAD) continue

    // Si trae variante, tiene que ser una de las del producto; si no, la
    // línea se descarta (igual que al pagar).
    let variante = ''
    if (linea.variante) {
      const v = p.variantes?.find((x) => x.nombre === linea.variante)
      if (!v) continue
      variante = ` (${v.nombre}${v.disponible ? '' : ', agotado'})`
    }

    const subtotal = p.precio * cantidad
    total += subtotal
    const agotado = p.disponible === false ? ' [AGOTADO]' : ''
    // El ID es para la herramienta proponer_cambio_en_carrito.
    lineas.push(`  - ${cantidad} × ${p.nombre}${variante}${agotado} [ID ${p.id}${p.unidad ? `, se vende${conUnidad(p)}` : ''}]: ${money(subtotal)}`)
  }

  if (lineas.length === 0) return 'El carrito está vacío.'
  return `El carrito tiene:\n${lineas.join('\n')}\n  Total de productos: ${money(total)} (sin envío).`
}

// ------------------------------------------------------------
// Cliente: lo da la sesión verificada (usuarioDesdeToken), nunca el
// navegador. Se arma con una lista de campos PERMITIDOS: nombre de pila,
// y fecha/productos/estado de los últimos pedidos. Nada de correo,
// teléfono, dirección, documento, totales ni datos de pago.
// ------------------------------------------------------------
const fecha = (iso) => new Date(iso).toLocaleDateString('es-CO', {
  day: 'numeric', month: 'long', year: 'numeric', timeZone: 'America/Bogota',
})

const EN_CURSO = new Set(['pago_aprobado', 'en_preparacion', 'enviado'])

function resumenPedido(p) {
  const estado = estadoParaCliente(p)
  const productos = (p.carrito || [])
    // Con la unidad ("se vende por metro"): sin ella el modelo dice "10 unidades de Bayetilla".
    .map((l) => `${l.cantidad} × ${l.nombre}${l.variante ? ` (${l.variante})` : ''}${l.unidad ? ` [se vende${conUnidad(l)}]` : ''}`)
    .join(', ')
  const envio = estado.envio && estado.envio !== estado.texto ? ` — ${estado.envio}` : ''
  return { texto: `  - ${fecha(p.creadoEn)}: ${productos || 'sin detalle'}. Estado: ${estado.texto}${envio}.`, clave: estado.clave }
}

async function textoCliente(usuario) {
  if (!usuario) return 'Cliente sin sesión iniciada.'

  const nombre = String(usuario.nombre || '').trim().split(/\s+/)[0]
  let texto = nombre ? `Cliente con sesión iniciada. Se llama ${nombre}.` : 'Cliente con sesión iniciada.'

  // Los pedidos se buscan por correo: solo si está confirmado, igual que en
  // "Mis pedidos" (si no, alguien con el correo de otro vería sus pedidos).
  if (!usuario.emailConfirmado) return texto

  const pedidos = (await pedidosSrv.listarPorEmail(usuario.email))
    .filter((p) => p.estado === 'APROBADO')
    .slice(0, PEDIDOS_EN_CONTEXTO)

  if (pedidos.length === 0) return texto + ' No tiene pedidos pagados todavía.'

  const resumenes = pedidos.map(resumenPedido)
  texto += `\nSus últimos pedidos:\n${resumenes.map((r) => r.texto).join('\n')}`
  if (resumenes.some((r) => EN_CURSO.has(r.clave))) {
    texto += '\nTiene un pedido en curso (pagado y aún no entregado). El detalle y la guía están en Mi cuenta > Mis pedidos.'
  }
  return texto
}

module.exports = { textoPagina, textoCarrito, textoCliente }
