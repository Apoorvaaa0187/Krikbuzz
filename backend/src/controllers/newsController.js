import { Router } from 'express';
import { newsService } from '../services/newsService.js';

export function createNewsRouter({ service = newsService } = {}) {
  const router = Router();
  router.get('/', async (request, response) => {
    const result = await service.getNews({ forceRefresh: request.query.refresh === '1' });
    response.set('Cache-Control', 'no-store');
    return response.json(result);
  });
  return router;
}

export default createNewsRouter();
