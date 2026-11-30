// ============================================================
//  services/carritoChat.js
//
//  La primera herramienta de Rusti (tool calling): proponer agregar
//  productos al carrito.
//
//  El modelo NO ejecuta nada: solo PIDE "llama a proponer_agregar_al_carrito
//  con { productoId, cantidad, variante }". Este archivo decide si la
//  petición vale, igual que con lo que manda el navegador:
//    - el producto tiene que existir en el catálogo y estar disponible,
//    - la cantidad, ser un entero entre 1 y MAX_CANTIDAD,
//    - el color/diseño, ser uno de los del producto y estar disponible.
//  Nombre, precio e imagen salen del catálogo, nunca del modelo.
//
//  Lo que sale de acá es una PROPUESTA: el frontend la muestra con un
//  botón y el producto entra al carrito solo si el cliente lo toca.
// ============================================================

const MAX_LINEAS = 5
const MAX_CANTIDAD = 999

// Lo que el modelo ve de la herramienta: nombre, para qué sirve y qué datos
// recibe (JSON Schema). La descripción es parte del prompt: le dice CUÁNDO usarla.
const HERRAMIENTA_CARRITO = {
  type: 'function',
  function: {
    name: 'proponer_agregar_al_carrito',
    description:
      'Muestra al cliente una tarjeta con un botón para agregar productos a su carrito. ' +
      'Úsala SOLO cuando el cliente pida en su último mensaje agregar, comprar o llevar productos concretos y ya sepas ' +
      'el producto, la cantidad y (si el producto tiene opciones) el color o diseño. Pon todos los productos en una sola llamada. ' +
      'No re-propongas productos de mensajes anteriores. ' +
      'No agrega nada por sí sola: el cliente tiene que tocar el botón.',
    parameters: {
      type: 'object',
      properties: {
        lineas: {
          type: 'array',
          description: `Productos a proponer (máximo ${MAX_LINEAS}).`,
          items: {
            type: 'object',
            properties: {
              productoId: { type: 'string', description: 'El ID de la ficha del producto (lo que va después de /producto/).' },
              nombre: { type: 'string', description: 'El nombre del producto tal como aparece en el catálogo (sirve para comprobar que el ID es el correcto).' },
              cantidad: { type: 'integer', description: 'Cantidad entera en la unidad del producto (metros, unidades, cajas...).' },
              variante: { type: 'string', description: 'Nombre exacto del color o diseño elegido, si el producto tiene opciones.' },
            },
            required: ['productoId', 'nombre', 'cantidad'],
          },
        },
      },
      required: ['lineas'],
    },
  },
}

const money = (n) => `$${Math.round(Number(n) || 0).toLocaleString('es-CO')}`

// "Forro  Estampado" → "forro estampado" (sin tildes ni mayúsculas).
const normalizar = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\s+/g, ' ').trim()

// ¿El nombre que dio el modelo corresponde al producto de ese ID? Se acepta
// el nombre exacto o uno contenido en el otro ("banrol" ↔ "Banrol").
function nombreCoincide(nombreModelo, producto) {
  const a = normalizar(nombreModelo), b = normalizar(producto.nombre)
  if (a.length < 3) return false
  return a === b || b.includes(a) || a.includes(b)
}

// Revisa una línea pedida por el modelo. Devuelve { propuesta } o { error }
// con un motivo que el modelo le puede explicar al cliente.
function validarLinea(linea, porId, catalogo) {
  const p = porId.get(String(linea?.productoId ?? ''))
  if (!p) return { error: `El producto con ID "${linea?.productoId}" no existe en el catálogo.` }

  // El modelo puede confundir IDs (p. ej. reusar el de un producto anterior de
  // la conversación). Si el nombre no coincide, no se muestra nada y se le
  // dice cuál es el ID correcto, si lo hay.
  if (!nombreCoincide(linea.nombre, p)) {
    const correcto = catalogo.find((x) => normalizar(x.nombre) === normalizar(linea.nombre))
    return {
      error: `El ID "${p.id}" es de "${p.nombre}", no de "${linea.nombre}".` +
        (correcto ? ` El ID de "${correcto.nombre}" es "${correcto.id}": vuelve a proponerlo con ese ID.` : ' Revisa el ID en el catálogo.'),
    }
  }
  if (!(p.precio > 0)) return { error: `"${p.nombre}" no tiene precio en la tienda en línea; que lo consulte por WhatsApp.` }

  const cantidad = Number(linea.cantidad)
  if (!Number.isInteger(cantidad) || cantidad < 1 || cantidad > MAX_CANTIDAD) {
    return { error: `La cantidad de "${p.nombre}" tiene que ser un número entero entre 1 y ${MAX_CANTIDAD}.` }
  }

  let variante = null
  if (p.variantes?.length) {
    const etiqueta = (p.varianteEtiqueta || 'opción').toLowerCase()
    const disponibles = p.variantes.filter((v) => v.disponible).map((v) => v.nombre)
    if (disponibles.length === 0) return { error: `"${p.nombre}" está agotado en todas sus opciones.` }
    const v = p.variantes.find((x) => x.nombre === linea.variante)
    if (!v) {
      const motivo = linea.variante ? `"${p.nombre}" no tiene la opción "${linea.variante}"` : `Falta elegir ${etiqueta} de "${p.nombre}"`
      return { error: `${motivo}. Opciones disponibles: ${disponibles.join(', ')}.` }
    }
    if (!v.disponible) return { error: `"${p.nombre}" en ${v.nombre} está agotado. Disponibles: ${disponibles.join(', ')}.` }
    variante = v
  } else if (p.disponible === false) {
    return { error: `"${p.nombre}" está agotado en este momento.` }
  }

  // Misma forma que usa la ficha del producto al llamar agregar() del carrito.
  return {
    propuesta: {
      producto: {
        id: p.id,
        nombre: p.nombre,
        precio: p.precio,
        unidad: p.unidad || '',
        imagen: variante?.imagenes?.[0]?.url || p.imagenes?.[0]?.url || p.imagen || '',
        categoria: p.categoria || '',
      },
      variante: variante ? { id: variante.id, nombre: variante.nombre, hex: variante.hex || null } : null,
      cantidad,
      subtotal: p.precio * cantidad,
    },
  }
}

// Procesa los argumentos de una llamada a la herramienta. `argumentos` es el
// texto JSON que manda el modelo (puede venir mal formado). Devuelve las
// propuestas válidas y un resumen para contarle al modelo qué pasó.
function procesarPropuesta(argumentos, catalogo) {
  let lineas
  try {
    lineas = JSON.parse(argumentos || '{}').lineas
  } catch {
    return { propuestas: [], resultado: 'Error: los datos de la herramienta no son JSON válido.' }
  }
  if (!Array.isArray(lineas) || lineas.length === 0) {
    return { propuestas: [], resultado: 'Error: no se indicó ningún producto.' }
  }
  if (!catalogo) {
    return { propuestas: [], resultado: 'Error: el catálogo no está disponible ahora; no se puede proponer nada. Invita a escribir por WhatsApp.' }
  }

  const porId = new Map(catalogo.map((p) => [String(p.id), p]))
  const propuestas = []
  const notas = []
  for (const linea of lineas.slice(0, MAX_LINEAS)) {
    const r = validarLinea(linea, porId, catalogo)
    if (r.error) notas.push(`NO propuesto: ${r.error}`)
    else {
      propuestas.push(r.propuesta)
      const { producto, variante, cantidad, subtotal } = r.propuesta
      notas.push(`Tarjeta mostrada: ${cantidad} × ${producto.nombre}${variante ? ` (${variante.nombre})` : ''} = ${money(subtotal)}.`)
    }
  }
  if (lineas.length > MAX_LINEAS) notas.push(`Solo se aceptan ${MAX_LINEAS} productos por propuesta; el resto se ignoró.`)

  notas.push(propuestas.length
    ? 'Dile al cliente que toque "Agregar al carrito" en la tarjeta si está de acuerdo. NO digas que ya quedó agregado. ' +
      'En tu respuesta nombra los productos exactamente como en las tarjetas.'
    : 'No se mostró ninguna tarjeta. Explícale al cliente el motivo y pregúntale lo que falte.')
  return { propuestas, resultado: notas.join('\n') }
}

module.exports = { HERRAMIENTA_CARRITO, procesarPropuesta }
