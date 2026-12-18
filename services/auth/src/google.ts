import * as oidc from "openid-client";
import type { SignInProvider } from "./sign-in-provider.ts";

const GOOGLE_ISSUER = new URL("https://accounts.google.com");

/**
 * Google sign-in with `openid-client`: discovery, PKCE (S256), `state`, `nonce`, and
 * the ID token's issuer, audience, expiry and nonce checks. Google's discovery
 * document is fetched on first use and kept; a failed fetch is retried next time.
 * `prompt=select_account` lets someone with several Google accounts pick one on
 * purpose rather than being signed in with whichever is active.
 *
 * The rest of the service is hand-written, but this side uses `openid-client`, the
 * maintained, certified OpenID client: ID-token checking is the easiest part to get
 * subtly wrong.
 */
export function createGoogleSignIn(options: {
  clientId: string;
  clientSecret: string;
  /** Where Google sends the browser back: `<issuer>/callback/google`. */
  redirectUri: string;
}): SignInProvider {
  let configuration: Promise<oidc.Configuration> | undefined;
  const configure = () => {
    configuration ??= oidc
      .discovery(GOOGLE_ISSUER, options.clientId, options.clientSecret)
      .catch((error: unknown) => {
        configuration = undefined;
        throw error;
      });
    return configuration;
  };

  return {
    async authorizationUrl(secrets) {
      return oidc.buildAuthorizationUrl(await configure(), {
        redirect_uri: options.redirectUri,
        scope: "openid email profile",
        response_type: "code",
        code_challenge: await oidc.calculatePKCECodeChallenge(
          secrets.codeVerifier,
        ),
        code_challenge_method: "S256",
        state: secrets.state,
        nonce: secrets.nonce,
        prompt: "select_account",
      });
    },

    async finishSignIn(callbackUrl, secrets) {
      const tokens = await oidc.authorizationCodeGrant(
        await configure(),
        callbackUrl,
        {
          pkceCodeVerifier: secrets.codeVerifier,
          expectedState: secrets.state,
          expectedNonce: secrets.nonce,
        },
      );
      const claims = tokens.claims();
      if (claims === undefined || typeof claims.email !== "string") {
        throw new Error("Google returned no email");
      }
      return {
        email: claims.email,
        emailVerified: claims.email_verified === true,
        name:
          typeof claims.name === "string" && claims.name.trim() !== ""
            ? claims.name.trim()
            : undefined,
      };
    },
  };
}
