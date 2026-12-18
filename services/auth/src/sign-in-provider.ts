/**
 * Signing a user in with an outside identity provider, as the flow code sees it. Any
 * OpenID Connect provider fits: the flow needs only a verified email and a display
 * name back. Google's implementation is `createGoogleSignIn` in `google.ts`; tests
 * use a fake.
 */

/** Who signed in, as the provider reports it. */
export type SignInIdentity = {
  email: string;
  /** The provider's `email_verified` claim: only verified emails are accepted. */
  emailVerified: boolean;
  /** The provider's display name, when the profile has one. */
  name: string | undefined;
};

/** The per-sign-in secrets this server keeps between the redirect and the callback. */
export type SignInSecrets = {
  /** Sent to the provider and checked on the way back (here, the request handle). */
  state: string;
  /** Bound into the provider's ID token, so a token from another sign-in is refused. */
  nonce: string;
  /** PKCE verifier for the code this server exchanges with the provider. */
  codeVerifier: string;
};

export type SignInProvider = {
  /** The provider URL to send the browser to, carrying `state`, `nonce` and PKCE. */
  authorizationUrl(secrets: SignInSecrets): Promise<URL>;
  /**
   * Finish sign-in from the provider's redirect back to this server (its full URL):
   * exchange the code and check the ID token. Rejects if the provider reported an
   * error or anything doesn't check out.
   */
  finishSignIn(
    callbackUrl: URL,
    secrets: SignInSecrets,
  ): Promise<SignInIdentity>;
};
