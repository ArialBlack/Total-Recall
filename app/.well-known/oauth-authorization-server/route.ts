import { metadataJson, preflight } from '@/server/oauth-http';
import { authorizationServerMetadata, publicOrigin } from '@/server/services/oauth';

/** RFC 8414: the authorization server's endpoints and what it supports */
export const dynamic = 'force-dynamic';
export const GET = (req: Request) => metadataJson(authorizationServerMetadata(publicOrigin(req)));
export const OPTIONS = preflight;
