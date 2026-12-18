import { metadataJson, preflight } from '@/server/oauth-http';
import { protectedResourceMetadata, publicOrigin } from '@/server/services/oauth';

/** RFC 9728: who protects /api/mcp (MCP clients also try the path-suffixed form, ./api/mcp) */
export const dynamic = 'force-dynamic';
export const GET = (req: Request) => metadataJson(protectedResourceMetadata(publicOrigin(req)));
export const OPTIONS = preflight;
