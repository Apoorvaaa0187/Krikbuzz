import { Router } from 'express';
import { currentUser, login, signup } from '../controllers/authController.js';
import { authenticate } from '../middleware/authenticate.js';
import { requireDatabase } from '../middleware/requireDatabase.js';

const authRouter = Router();

authRouter.use(requireDatabase);
authRouter.post('/signup', signup);
authRouter.post('/login', login);
authRouter.get('/me', authenticate, currentUser);

export default authRouter;
