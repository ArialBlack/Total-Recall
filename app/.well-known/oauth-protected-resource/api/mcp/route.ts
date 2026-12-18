import { metadataJson, preflight } from '@/server/oauth-http';
import { protectedResourceMetadata, publicOrigin } from '@/server/services/oauth';

/** RFC 9728, path-suffixed: the metadata of the resource /api/mcp (the 401 of /api/mcp points here) */
export const dynamic = 'force-dynamic';
export const GET = (req: Request) => metadataJson(protectedResourceMetadata(publicOrigin(req)));
export const OPTIONS = preflight;
