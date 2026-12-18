import type {
  SignInIdentity,
  SignInProvider,
  SignInSecrets,
} from "../../src/sign-in-provider.ts";

export const FAKE_SIGN_IN_AUTHORIZE = "https://accounts.sign-in.test/authorize";

/**
 * Sign-in provider stand-in (Google in production). `authorizationUrl` records the secrets it was given; a test then
 * "signs in" by choosing the identity the provider will report and calling the callback
 * with `?code=…&state=…`. `finishSignIn` checks the state and code like the real
 * client would, so a mismatch still fails.
 */
export class FakeSignInProvider implements SignInProvider {
  /** Who signs in next. */
  identity: SignInIdentity = {
    email: "alice@example.com",
    emailVerified: true,
    name: "Alice Moreno",
  };
  readonly started: SignInSecrets[] = [];

  async authorizationUrl(secrets: SignInSecrets): Promise<URL> {
    this.started.push(secrets);
    const url = new URL(FAKE_SIGN_IN_AUTHORIZE);
    url.searchParams.set("state", secrets.state);
    return url;
  }

  async finishSignIn(
    callbackUrl: URL,
    secrets: SignInSecrets,
  ): Promise<SignInIdentity> {
    const params = callbackUrl.searchParams;
    if (params.get("error")) throw new Error(`sign-in: ${params.get("error")}`);
    if (params.get("state") !== secrets.state)
      throw new Error("state mismatch");
    if (params.get("code") !== "google-code") throw new Error("bad code");
    return this.identity;
  }
}
