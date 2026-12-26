import { Router } from 'express';
import { authenticate } from '../middleware/authenticate.js';
import { authorizeRole } from '../middleware/authorizeRole.js';

const adminRouter = Router();

adminRouter.get('/', authenticate, authorizeRole('admin'), (_request, response) => {
  response.json({ message: 'Admin access granted.' });
});

export default adminRouter;
