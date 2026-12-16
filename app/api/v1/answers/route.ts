import { route } from '@/server/http';
import { saveAnswer } from '@/server/services/answers';

/** POST /api/v1/answers, body: { messageId } → { id } of the "AI answer" memory (the same one if saved already) */
export const POST = route(async ({ req, userId }) => saveAnswer(userId, await req.json()));
