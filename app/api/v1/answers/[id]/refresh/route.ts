import { route } from '@/server/http';
import { refreshAnswer } from '@/server/services/answers';

type Params = { id: string };

/** POST /api/v1/answers/:id/refresh → Memory: the saved question answered again from the memories as they are now */
export const POST = route<Params>(async ({ req, userId, params }) => refreshAnswer(userId, params.id, req.signal));

// The model answers for a while
export const maxDuration = 120;
