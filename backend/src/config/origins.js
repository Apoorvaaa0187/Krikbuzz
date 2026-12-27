const LOCAL_ORIGINS = ['http://localhost:5173', 'http://127.0.0.1:5173'];

export function getAllowedFrontendOrigins(value = process.env.FRONTEND_ORIGINS) {
  const configured = typeof value === 'string'
    ? value.split(',').map((origin) => origin.trim()).filter(Boolean)
    : [];
  if (configured.length) return [...new Set(configured)];
  return process.env.NODE_ENV === 'production' ? [] : LOCAL_ORIGINS;
}

export function createCorsMiddleware(allowedOrigins = getAllowedFrontendOrigins()) {
  const allowed = new Set(allowedOrigins);
  return (request, response, next) => {
    const origin = request.get('origin');
    if (!origin) return next();
    response.vary('Origin');
    if (!allowed.has(origin)) return response.status(403).json({ message: 'This frontend origin is not allowed.' });
    response.setHeader('Access-Control-Allow-Origin', origin);
    response.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    response.setHeader('Access-Control-Allow-Headers', 'Authorization, Content-Type');
    if (request.method === 'OPTIONS') return response.sendStatus(204);
    return next();
  };
}
