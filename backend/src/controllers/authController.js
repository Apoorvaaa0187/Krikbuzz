import bcrypt from 'bcryptjs';
import User from '../models/User.js';
import { toPublicUser } from '../utils/publicUser.js';
import { createToken } from '../utils/tokens.js';

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const PASSWORD_MIN_LENGTH = 8;
const PASSWORD_MAX_BYTES = 72;

function validEmail(email) {
  return typeof email === 'string' && email.length <= 254 && EMAIL_PATTERN.test(email.trim());
}

function validPassword(password) {
  return (
    typeof password === 'string' &&
    password.length >= PASSWORD_MIN_LENGTH &&
    Buffer.byteLength(password, 'utf8') <= PASSWORD_MAX_BYTES
  );
}

function getSignupInput(body = {}) {
  const name = typeof body.name === 'string' ? body.name.trim() : '';
  const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
  const password = body.password;

  if (!name || name.length > 80 || !validEmail(email) || !validPassword(password)) {
    return null;
  }
  return { name, email, password };
}

function getLoginInput(body = {}) {
  const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
  const password = body.password;
  if (
    !validEmail(email) ||
    typeof password !== 'string' ||
    password.length === 0 ||
    Buffer.byteLength(password, 'utf8') > PASSWORD_MAX_BYTES
  ) {
    return null;
  }
  return { email, password };
}

export async function signup(request, response, next) {
  const input = getSignupInput(request.body);
  if (!input) {
    return response.status(400).json({ message: 'Enter a valid name, email, and password (8–72 UTF-8 bytes).' });
  }

  try {
    const password = await bcrypt.hash(input.password, 12);
    const user = await User.create({
      name: input.name,
      email: input.email,
      password,
      // Public input can never set a privileged role.
      role: 'fan',
    });

    return response.status(201).json({ token: createToken(user), user: toPublicUser(user) });
  } catch (error) {
    if (error?.code === 11000) {
      return response.status(409).json({ message: 'An account with this email already exists.' });
    }
    return next(error);
  }
}

export async function login(request, response, next) {
  const input = getLoginInput(request.body);
  if (!input) {
    return response.status(400).json({ message: 'Enter a valid email and password.' });
  }

  try {
    const user = await User.findOne({ email: input.email }).select('+password');
    const passwordMatches = user && (await bcrypt.compare(input.password, user.password));
    if (!passwordMatches) {
      return response.status(401).json({ message: 'Email or password is incorrect.' });
    }

    return response.json({ token: createToken(user), user: toPublicUser(user) });
  } catch (error) {
    return next(error);
  }
}

export async function currentUser(request, response) {
  response.json({ user: toPublicUser(request.user) });
}
