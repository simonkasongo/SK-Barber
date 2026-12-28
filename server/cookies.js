// Mini-middleware cookies (évite une dépendance supplémentaire)
export default function cookieParser(req, res, next) {
  req.cookies = {}
  for (const part of (req.headers.cookie ?? '').split(';')) {
    const i = part.indexOf('=')
    if (i > 0) req.cookies[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim())
  }
  res.setCookie = (name, value, o = {}) => {
    res.append('Set-Cookie', `${name}=${encodeURIComponent(value)}; Path=${o.path ?? '/'}${o.httpOnly ? '; HttpOnly' : ''}${o.sameSite ? `; SameSite=${o.sameSite}` : ''}${o.maxAge ? `; Max-Age=${o.maxAge}` : ''}${o.secure ? '; Secure' : ''}`)
  }
  res.clearCookie = (name) => res.append('Set-Cookie', `${name}=; Path=/; Max-Age=0; HttpOnly; SameSite=Strict`)
  next()
}
