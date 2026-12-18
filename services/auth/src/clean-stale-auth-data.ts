import { and, eq, isNull, lte, notExists, or, sql, gt } from "drizzle-orm";
import {
  oauthAccessTokens,
  oauthAuthorizationCodes,
  oauthAuthorizationRequests,
  oauthClients,
  oauthGrants,
  oauthRefreshTokens,
  type DatabaseClient,
} from "@live-show-tracker/db";
import { before, Lifetime } from "./lifetimes.ts";

/** How many rows of each kind a cleanup deleted. */
export type StaleAuthDataCounts = {
  authorizationRequests: number;
  codes: number;
  accessTokens: number;
  refreshTokens: number;
  grants: number;
  dynamicClients: number;
};

/**
 * Delete rows that can no longer do anything. Safe to run at any time and as often as
 * wanted; the server runs it at start and then hourly. Deletes:
 * - authorization requests past their expiry;
 * - codes a day past expiry (kept that long so a late reuse is still caught);
 * - access and refresh tokens past expiry (a rotated refresh token keeps its own
 *   expiry, so it stays until it would have expired and reuse is still caught);
 * - grants left with no code or token;
 * - DCR clients that never received a token within a day of registering, or whose
 *   last token was issued over 30 days ago and that hold no live refresh token.
 */
export async function cleanStaleAuthDataFromDatabase(
  db: DatabaseClient,
  now: Date,
): Promise<StaleAuthDataCounts> {
  return db.transaction(async (tx) => {
    const count = async (query: PromiseLike<unknown[]>) => (await query).length;

    const authorizationRequests = await count(
      tx
        .delete(oauthAuthorizationRequests)
        .where(lte(oauthAuthorizationRequests.expiresAt, now))
        .returning({ id: oauthAuthorizationRequests.id }),
    );
    const codes = await count(
      tx
        .delete(oauthAuthorizationCodes)
        .where(
          lte(
            oauthAuthorizationCodes.expiresAt,
            before(now, Lifetime.expiredCodeRetention),
          ),
        )
        .returning({ id: oauthAuthorizationCodes.id }),
    );
    const accessTokens = await count(
      tx
        .delete(oauthAccessTokens)
        .where(lte(oauthAccessTokens.expiresAt, now))
        .returning({ id: oauthAccessTokens.id }),
    );
    const refreshTokens = await count(
      tx
        .delete(oauthRefreshTokens)
        .where(lte(oauthRefreshTokens.expiresAt, now))
        .returning({ id: oauthRefreshTokens.id }),
    );

    const referencing = (
      table:
        | typeof oauthAuthorizationCodes
        | typeof oauthAccessTokens
        | typeof oauthRefreshTokens,
    ) =>
      notExists(
        tx
          .select({ one: sql`1` })
          .from(table)
          .where(eq(table.grantId, oauthGrants.id)),
      );
    const grants = await count(
      tx
        .delete(oauthGrants)
        .where(
          and(
            referencing(oauthAuthorizationCodes),
            referencing(oauthAccessTokens),
            referencing(oauthRefreshTokens),
          ),
        )
        .returning({ id: oauthGrants.id }),
    );

    const liveRefreshToken = tx
      .select({ one: sql`1` })
      .from(oauthRefreshTokens)
      .innerJoin(oauthGrants, eq(oauthGrants.id, oauthRefreshTokens.grantId))
      .where(
        and(
          eq(oauthGrants.clientId, oauthClients.id),
          isNull(oauthGrants.revokedAt),
          isNull(oauthRefreshTokens.revokedAt),
          isNull(oauthRefreshTokens.rotatedAt),
          gt(oauthRefreshTokens.expiresAt, now),
        ),
      );
    const dynamicClients = await count(
      tx
        .delete(oauthClients)
        .where(
          and(
            eq(oauthClients.kind, "dynamic"),
            or(
              and(
                isNull(oauthClients.lastIssuedAt),
                lte(
                  oauthClients.createdAt,
                  before(now, Lifetime.unusedDynamicClient),
                ),
              ),
              and(
                lte(
                  oauthClients.lastIssuedAt,
                  before(now, Lifetime.idleDynamicClient),
                ),
                notExists(liveRefreshToken),
              ),
            ),
          ),
        )
        .returning({ id: oauthClients.id }),
    );

    return {
      authorizationRequests,
      codes,
      accessTokens,
      refreshTokens,
      grants,
      dynamicClients,
    };
  });
}
