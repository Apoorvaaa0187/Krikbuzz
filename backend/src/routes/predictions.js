import { Router } from 'express';
import { createPrediction, readMyPrediction } from '../controllers/predictionController.js';
import { authenticate } from '../middleware/authenticate.js';
import { authorizeRole } from '../middleware/authorizeRole.js';

const predictionsRouter = Router({ mergeParams: true });
predictionsRouter.use(authenticate, authorizeRole('fan'));
predictionsRouter.get('/', readMyPrediction);
predictionsRouter.post('/', createPrediction);

export default predictionsRouter;
