import User from '../models/User.js';
import { verifyToken } from '../utils/tokens.js';

export async function authenticate(request, response, next) {
  const authorization = request.get('authorization') || '';
  const match = authorization.match(/^Bearer\s+(.+)$/i);
  if (!match) {
    return response.status(401).json({ message: 'A valid Bearer token is required.' });
  }

  let payload;
  try {
    payload = verifyToken(match[1]);
  } catch {
    return response.status(401).json({ message: 'The token is invalid or expired.' });
  }

  try {
    const user = await User.findById(payload.sub);
    if (!user) {
      return response.status(401).json({ message: 'The token user no longer exists.' });
    }
    request.user = user;
    return next();
  } catch (error) {
    return next(error);
  }
}
