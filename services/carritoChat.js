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
      tipo: 'agregar',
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

// ============================================================
//  Segunda herramienta: proponer CAMBIAR la cantidad de algo que ya está
//  en el carrito, o quitarlo (cantidadNueva = 0).
//
//  Se valida contra el carrito que mandó el navegador (contexto.carrito):
//  solo se puede cambiar una línea que de verdad esté ahí. Igual que al
//  agregar, el frontend muestra una tarjeta y nada cambia hasta que el
//  cliente toca el botón.
// ============================================================
const HERRAMIENTA_CAMBIO = {
  type: 'function',
  function: {
    name: 'proponer_cambio_en_carrito',
    description:
      'Muestra al cliente una tarjeta con un botón para cambiar la cantidad de un producto que YA está en su carrito, ' +
      'o para quitarlo (cantidadNueva = 0). Úsala SOLO cuando el cliente lo pida en su último mensaje ' +
      '("déjalo en 2 metros", "quita el forro", "baja la bayetilla a 3"). ' +
      'Para sumar más de algo que ya tiene ("agrega 3 metros más") usa proponer_agregar_al_carrito. ' +
      'No cambia nada por sí sola: el cliente tiene que tocar el botón.',
    parameters: {
      type: 'object',
      properties: {
        lineas: {
          type: 'array',
          description: `Líneas del carrito a cambiar (máximo ${MAX_LINEAS}).`,
          items: {
            type: 'object',
            properties: {
              productoId: { type: 'string', description: 'El ID del producto, como aparece en el carrito del CONTEXTO ACTUAL.' },
              nombre: { type: 'string', description: 'El nombre del producto tal como aparece en el carrito.' },
              variante: { type: 'string', description: 'El color o diseño de esa línea del carrito, si tiene.' },
              cantidadNueva: { type: 'integer', description: 'La cantidad TOTAL que debe quedar (no la diferencia). 0 = quitarlo del carrito.' },
            },
            required: ['productoId', 'nombre', 'cantidadNueva'],
          },
        },
      },
      required: ['lineas'],
    },
  },
}

// Revisa una línea de cambio. `enCarrito` = líneas del carrito del navegador
// ya cruzadas con el catálogo: [{ producto, variante, cantidad }].
function validarCambio(linea, porId, catalogo, enCarrito) {
  const p = porId.get(String(linea?.productoId ?? ''))
  if (!p) return { error: `El producto con ID "${linea?.productoId}" no existe en el catálogo.` }
  if (!nombreCoincide(linea.nombre, p)) {
    return { error: `El ID "${p.id}" es de "${p.nombre}", no de "${linea.nombre}". Revisa el ID en el carrito del contexto.` }
  }

  const delProducto = enCarrito.filter((l) => l.producto.id === p.id)
  if (delProducto.length === 0) return { error: `"${p.nombre}" no está en el carrito del cliente.` }

  // Con variante: tiene que ser una de las que están en el carrito. Sin
  // variante: vale solo si el producto está en una única línea.
  let actual
  if (linea.variante) {
    actual = delProducto.find((l) => l.variante?.nombre === linea.variante)
    if (!actual) {
      return { error: `En el carrito no hay "${p.nombre}" en ${linea.variante}. Está en: ${delProducto.map((l) => l.variante?.nombre || 'sin opción').join(', ')}.` }
    }
  } else if (delProducto.length === 1) {
    actual = delProducto[0]
  } else {
    return { error: `"${p.nombre}" está en el carrito en varias opciones (${delProducto.map((l) => l.variante?.nombre).join(', ')}): pregunta cuál.` }
  }

  const cantidadNueva = Number(linea.cantidadNueva)
  if (!Number.isInteger(cantidadNueva) || cantidadNueva < 0 || cantidadNueva > MAX_CANTIDAD) {
    return { error: `La cantidad nueva de "${p.nombre}" tiene que ser un número entero entre 0 y ${MAX_CANTIDAD}.` }
  }
  if (cantidadNueva === actual.cantidad) {
    return { error: `"${p.nombre}" ya está en el carrito con ${cantidadNueva}; no hay nada que cambiar.` }
  }

  const v = actual.variante
  return {
    propuesta: {
      tipo: 'cambiar',
      producto: {
        id: p.id,
        nombre: p.nombre,
        precio: p.precio,
        unidad: p.unidad || '',
        imagen: v?.imagenes?.[0]?.url || p.imagenes?.[0]?.url || p.imagen || '',
        categoria: p.categoria || '',
      },
      variante: v ? { id: v.id, nombre: v.nombre, hex: v.hex || null } : null,
      cantidadActual: actual.cantidad,
      cantidad: cantidadNueva,
      subtotal: p.precio * cantidadNueva,
    },
  }
}

// Cruza el carrito del navegador ([{ productoId, cantidad, variante: nombre }])
// con el catálogo. Lo que no se pueda verificar se ignora.
function lineasDelCarrito(carrito, porId) {
  if (!Array.isArray(carrito)) return []
  const lineas = []
  for (const l of carrito.slice(0, 30)) {
    const producto = porId.get(String(l?.productoId ?? ''))
    const cantidad = Number(l?.cantidad)
    if (!producto || !Number.isInteger(cantidad) || cantidad < 1) continue
    let variante = null
    if (l.variante) {
      variante = producto.variantes?.find((v) => v.nombre === l.variante)
      if (!variante) continue
    }
    lineas.push({ producto, variante, cantidad })
  }
  return lineas
}

function procesarCambio(argumentos, catalogo, carrito) {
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
    return { propuestas: [], resultado: 'Error: el catálogo no está disponible ahora; no se puede proponer nada. Invita a cambiarlo desde el carrito.' }
  }

  const porId = new Map(catalogo.map((p) => [String(p.id), p]))
  const enCarrito = lineasDelCarrito(carrito, porId)
  if (enCarrito.length === 0) return { propuestas: [], resultado: 'El carrito del cliente está vacío: no hay nada que cambiar.' }

  const propuestas = []
  const notas = []
  for (const linea of lineas.slice(0, MAX_LINEAS)) {
    const r = validarCambio(linea, porId, catalogo, enCarrito)
    if (r.error) notas.push(`NO propuesto: ${r.error}`)
    else {
      propuestas.push(r.propuesta)
      const { producto, variante, cantidadActual, cantidad } = r.propuesta
      const nombre = `${producto.nombre}${variante ? ` (${variante.nombre})` : ''}`
      notas.push(cantidad === 0
        ? `Tarjeta mostrada: quitar ${nombre} del carrito (tiene ${cantidadActual}).`
        : `Tarjeta mostrada: ${nombre} de ${cantidadActual} a ${cantidad} = ${money(r.propuesta.subtotal)}.`)
    }
  }
  if (lineas.length > MAX_LINEAS) notas.push(`Solo se aceptan ${MAX_LINEAS} cambios por propuesta; el resto se ignoró.`)

  notas.push(propuestas.length
    ? 'Dile al cliente que toque "Aplicar cambio" (o "Quitar del carrito") en la tarjeta si está de acuerdo. ' +
      'NO digas que ya quedó cambiado. Nombra los productos exactamente como en las tarjetas.'
    : 'No se mostró ninguna tarjeta. Explícale al cliente el motivo y pregúntale lo que falte.')
  return { propuestas, resultado: notas.join('\n') }
}

module.exports = { HERRAMIENTA_CARRITO, procesarPropuesta, HERRAMIENTA_CAMBIO, procesarCambio }
