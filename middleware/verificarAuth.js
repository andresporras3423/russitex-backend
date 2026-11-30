// ============================================================
//  middleware/verificarAuth.js
//
//  Este middleware protege los endpoints que requieren login.
//  El frontend envía el token JWT de Supabase en cada request,
//  y este middleware verifica que sea válido.
//
//  Uso:
//  router.get('/mis-pedidos', verificarAuth, (req, res) => { ... })
//
//  Para endpoints que funcionan con o sin sesión (como el chat) está
//  usuarioDesdeToken: devuelve el usuario o null, sin cortar la petición.
// ============================================================
const { createClient } = require('@supabase/supabase-js')
const { nombreVisible } = require('../services/usuarios')

const supabase = createClient(
  process.env.SUPABASE_URL,
  process.env.SUPABASE_KEY
)

// Saca el token del header "Authorization: Bearer eyJhbGciOi...".
function tokenDe(req) {
  const authHeader = req.headers.authorization
  if (!authHeader || !authHeader.startsWith('Bearer ')) return null
  return authHeader.split(' ')[1] || null
}

// Le pregunta a Supabase de quién es el token. Devuelve el usuario con los
// campos que usa el backend, o null si no hay token o no es válido.
async function usuarioDesdeToken(token) {
  if (!token) return null
  const { data, error } = await supabase.auth.getUser(token)
  const user = data?.user
  if (error || !user) return null

  return {
    id:     user.id,
    email:  user.email,
    nombre: nombreVisible(user.user_metadata),
    avatar: user.user_metadata?.avatar_url || null,
    proveedor: user.app_metadata?.provider,  // 'google', 'facebook', 'email'
    // Solo con el correo verificado se le puede creer que es suyo (p. ej.
    // para mostrarle los pedidos hechos con ese correo).
    emailConfirmado: Boolean(user.email_confirmed_at || user.confirmed_at),
  }
}

async function verificarAuth(req, res, next) {
  const token = tokenDe(req)
  if (!token) {
    return res.status(401).json({ error: 'No autenticado. Token requerido.' })
  }

  const usuario = await usuarioDesdeToken(token)
  if (!usuario) {
    return res.status(401).json({ error: 'Token inválido o expirado.' })
  }

  // Adjuntamos el usuario al request para usarlo en los endpoints
  // Así cualquier endpoint protegido puede acceder a req.usuario
  req.usuario = usuario
  next()
}

module.exports = verificarAuth
module.exports.tokenDe = tokenDe
module.exports.usuarioDesdeToken = usuarioDesdeToken
