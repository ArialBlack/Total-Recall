/** The authorization request's parameters, repeated by the "Allow" form */
export const AUTHORIZE_FIELDS = ['response_type', 'client_id', 'redirect_uri', 'code_challenge', 'code_challenge_method', 'state', 'scope', 'resource'] as const;

/** "claude.ai" — where the browser goes back to, as the person should see it */
export function returnHost(redirectUri: string) {
  const url = new URL(redirectUri);
  return url.host || url.protocol.replace(/:$/, '');
}
