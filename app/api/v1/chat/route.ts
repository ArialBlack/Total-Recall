import { route } from '@/server/http';
import { getChatThread, streamChat } from '@/server/services/chat';

/**
 * GET /api/v1/chat?scope=memory&memoryId= | scope=collection&collectionId= | scope=global[&conversationId=]
 * → ChatThread (the conversation so far; the global chat — the latest one)
 */
export const GET = route(async ({ req, userId }) => getChatThread(userId, Object.fromEntries(new URL(req.url).searchParams)));

/**
 * POST /api/v1/chat, body: ChatInput → text/event-stream of ChatEvent:
 * meta, delta…, searching / web (the web tool), then done (the saved answer) or error.
 * 400 / 404 / 429 / 503 come as JSON before the stream starts.
 */
export const POST = route(async ({ req, userId }) => streamChat(userId, await req.json(), req.signal));

// Answers stream for a while
export const maxDuration = 120;
