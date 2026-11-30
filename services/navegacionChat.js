// ============================================================
//  services/navegacionChat.js
//
//  Tercera herramienta de Rusti: llevar al cliente a una página de la
//  tienda cuando lo pide ("vamos a pagar", "abre los botones").
//
//  El modelo solo PIDE una ruta. Acá se revisa contra una lista
//  permitida: las mismas páginas que Rusti puede enlazar (services/guiaWeb.js
//  y RUTA_CHAT en el frontend). Nada de administrador, para nadie: esas
//  páginas no están en la lista. (Igual el panel está protegido en el
//  backend con soloAdmin; esto solo evita que el bot lleve allá.)
// ============================================================

const { CATEGORIAS, CLAVES_CATEGORIA } = require('./categorias')

// 'botones = Botones y cremalleras; tizas = Tizas; ...' para que el modelo
// sepa qué clave usar cuando el cliente nombra una sección ("abre los botones").
const LISTA_CATEGORIAS = Object.entries(CATEGORIAS).map(([clave, titulo]) => `${clave} = ${titulo}`).join('; ')

const RUTAS_FIJAS = new Set([
  '/catalogo', '/carrito', '/checkout', '/login',
  '/mi-cuenta', '/mi-cuenta/pedidos', '/mi-cuenta/direcciones', '/mi-cuenta/detalles',
  '/asesoria', '/contacto', '/preguntas-frecuentes', '/politica-de-envios', '/cambios-y-devoluciones',
])

const HERRAMIENTA_NAVEGAR = {
  type: 'function',
  function: {
    name: 'ir_a_pagina',
    description:
      'Lleva al cliente a una página de la tienda. Úsala SOLO cuando en su último mensaje pida que lo lleves o ' +
      'que abras una página ("llévame al carrito", "vamos a pagar", "abre los botones", "muéstrame la ficha del forro"). ' +
      'Si solo pregunta dónde está algo o cómo hacer algo, NO la uses: responde con un enlace.',
    parameters: {
      type: 'object',
      properties: {
        ruta: {
          type: 'string',
          description:
            'Una de las rutas de la sección ENLACES: /catalogo, /catalogo?cat=<clave>, /producto/<ID>, /carrito, ' +
            '/checkout, /login, /mi-cuenta, /mi-cuenta/pedidos, /mi-cuenta/direcciones, /mi-cuenta/detalles, ' +
            '/asesoria, /contacto, /preguntas-frecuentes, /politica-de-envios, /cambios-y-devoluciones. ' +
            `Si nombra una sección o tipo de producto ("los botones", "las tizas"), es /catalogo?cat=<clave>. Claves: ${LISTA_CATEGORIAS}.`,
        },
      },
      required: ['ruta'],
    },
  },
}

// ¿La ruta es una de las permitidas? Las fichas, solo de productos que existen.
function rutaValida(ruta, catalogo) {
  if (typeof ruta !== 'string') return false
  if (RUTAS_FIJAS.has(ruta)) return true
  const cat = ruta.match(/^\/catalogo\?cat=([a-z]+)$/)
  if (cat) return CLAVES_CATEGORIA.includes(cat[1])
  const prod = ruta.match(/^\/producto\/(\d+)$/)
  if (prod) return !catalogo || catalogo.some((p) => String(p.id) === prod[1])
  return false
}

// Devuelve { ruta } (null si no vale) y el resultado para el modelo.
function procesarNavegacion(argumentos, catalogo) {
  let ruta
  try {
    ruta = String(JSON.parse(argumentos || '{}').ruta || '').trim()
  } catch {
    return { ruta: null, resultado: 'Error: los datos de la herramienta no son JSON válido.' }
  }
  if (!rutaValida(ruta, catalogo)) {
    return {
      ruta: null,
      resultado: `No se navegó: "${ruta}" no es una página a la que puedas llevar al cliente. ` +
        'Dile que no puedes llevarlo ahí y, si aplica, ofrécele un enlace de la sección ENLACES.',
    }
  }
  return {
    ruta,
    resultado: `Listo: el cliente está siendo llevado a ${ruta}. Dile en una frase corta a dónde lo llevaste ` +
      '(sin repetir la ruta ni poner el enlace) y, si sirve, qué puede hacer ahí.',
  }
}

module.exports = { HERRAMIENTA_NAVEGAR, procesarNavegacion, rutaValida }
