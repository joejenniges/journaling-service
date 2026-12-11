import type { Response } from "express";
import type { OAuthServerProvider, AuthorizationParams } from "@modelcontextprotocol/sdk/server/auth/provider.js";
import type { OAuthClientInformationFull, OAuthTokens, OAuthTokenRevocationRequest } from "@modelcontextprotocol/sdk/shared/auth.js";
import type { AuthInfo } from "@modelcontextprotocol/sdk/server/auth/types.js";
// WHY: The SDK's token handler and bearer middleware turn any non-OAuthError into a
// 500 server_error. Clients only re-authenticate on invalid_grant / 401 invalid_token,
// so throwing a plain Error for an expired token leaves them stuck on a 500 forever.
import { InvalidGrantError, InvalidTokenError } from "@modelcontextprotocol/sdk/server/auth/errors.js";
import { config } from "../../config.js";
import { logger } from "../../logger.js";
import { extractUserInfo } from "../../middleware/auth.js";
import {
  PostgresClientsStore,
  AuthCodesStore,
  TokensStore,
  PendingAuthorizationsStore,
  ACCESS_TOKEN_TTL_MS,
} from "./store.js";

// --- Google OAuth URL ---

const GOOGLE_AUTH_URL = "https://accounts.google.com/o/oauth2/v2/auth";

// --- Provider Implementation ---

export class GoogleDelegatingOAuthProvider implements OAuthServerProvider {
  readonly clientsStore = new PostgresClientsStore();
  readonly codes = new AuthCodesStore();
  readonly tokens = new TokensStore();
  readonly pendingAuthorizations = new PendingAuthorizationsStore();

  /**
   * Begins authorization by redirecting to Google.
   * The SDK's /authorize handler calls this after validating client_id, redirect_uri, and PKCE params.
   */
  async authorize(
    client: OAuthClientInformationFull,
    params: AuthorizationParams,
    res: Response,
  ): Promise<void> {
    // Store the pending authorization keyed by a random state token.
    // This state goes to Google; when Google calls back, we look it up.
    const stateToken = await this.pendingAuthorizations.create({
      clientId: client.client_id,
      codeChallenge: params.codeChallenge,
      redirectUri: params.redirectUri,
      state: params.state,
      scopes: params.scopes ?? [],
      resource: params.resource?.toString(),
    });

    const googleParams = new URLSearchParams({
      client_id: config.googleClientId,
      redirect_uri: `${config.serverUrl}/auth/google/callback`,
      response_type: "code",
      scope: "openid email profile",
      state: stateToken,
      access_type: "offline",
      prompt: "consent",
    });

    // Hint Google to show only accounts from the allowed domain
    if (config.allowedDomain) {
      googleParams.set("hd", config.allowedDomain);
    }

    const googleAuthUrl = `${GOOGLE_AUTH_URL}?${googleParams.toString()}`;
    logger.debug({ clientId: client.client_id }, "Redirecting to Google for authorization");
    res.redirect(googleAuthUrl);
  }

  /**
   * Returns the PKCE code_challenge stored with the authorization code.
   * Called by the SDK's token handler to verify the code_verifier.
   */
  async challengeForAuthorizationCode(
    _client: OAuthClientInformationFull,
    authorizationCode: string,
  ): Promise<string> {
    const codeData = await this.codes.get(authorizationCode);
    if (!codeData) {
      throw new InvalidGrantError("Invalid or expired authorization code");
    }
    return codeData.codeChallenge;
  }

  /**
   * Exchanges an authorization code for tokens.
   * The SDK already verified PKCE; we just mint tokens.
   */
  async exchangeAuthorizationCode(
    client: OAuthClientInformationFull,
    authorizationCode: string,
    _codeVerifier?: string,
    _redirectUri?: string,
    _resource?: URL,
  ): Promise<OAuthTokens> {
    const codeData = await this.codes.consume(authorizationCode);
    if (!codeData) {
      throw new InvalidGrantError("Invalid or expired authorization code");
    }

    if (codeData.clientId !== client.client_id) {
      throw new InvalidGrantError("Authorization code was not issued to this client");
    }

    const accessToken = await this.tokens.createAccessToken(
      client.client_id,
      codeData.userEmail,
      codeData.scopes,
      codeData.resource,
    );

    const refreshToken = await this.tokens.createRefreshToken(
      client.client_id,
      codeData.userEmail,
      codeData.scopes,
      codeData.resource,
    );

    return {
      access_token: accessToken,
      token_type: "bearer",
      expires_in: Math.floor(ACCESS_TOKEN_TTL_MS / 1000),
      refresh_token: refreshToken,
      scope: codeData.scopes.join(" "),
    };
  }

  /**
   * Exchanges a refresh token for a new access token (+ rotated refresh token).
   */
  async exchangeRefreshToken(
    client: OAuthClientInformationFull,
    refreshToken: string,
    scopes?: string[],
    resource?: URL,
  ): Promise<OAuthTokens> {
    const tokenData = await this.tokens.get(refreshToken);
    if (!tokenData || tokenData.type !== "refresh") {
      throw new InvalidGrantError("Invalid or expired refresh token");
    }

    if (tokenData.clientId !== client.client_id) {
      throw new InvalidGrantError("Refresh token was not issued to this client");
    }

    // Invalidate old refresh token (rotation)
    await this.tokens.delete(refreshToken);

    const effectiveScopes = scopes ?? tokenData.scopes;
    const effectiveResource = resource?.toString() ?? tokenData.resource;

    const newAccessToken = await this.tokens.createAccessToken(
      client.client_id,
      tokenData.userEmail,
      effectiveScopes,
      effectiveResource,
    );

    const newRefreshToken = await this.tokens.createRefreshToken(
      client.client_id,
      tokenData.userEmail,
      effectiveScopes,
      effectiveResource,
    );

    return {
      access_token: newAccessToken,
      token_type: "bearer",
      expires_in: Math.floor(ACCESS_TOKEN_TTL_MS / 1000),
      refresh_token: newRefreshToken,
      scope: effectiveScopes.join(" "),
    };
  }

  /**
   * Verifies an access token and returns AuthInfo.
   * The `extra` field carries user identity for downstream MCP routes.
   * WHY: Uses extractUserInfo to keep userId consistent with REST auth --
   * both use the username part of the email (e.g. "joe.jenniges"), not the full email.
   */
  async verifyAccessToken(token: string): Promise<AuthInfo> {
    const tokenData = await this.tokens.get(token);
    if (!tokenData || tokenData.type !== "access") {
      throw new InvalidTokenError("Invalid or expired access token");
    }

    const user = extractUserInfo(tokenData.userEmail);

    return {
      token,
      clientId: tokenData.clientId,
      scopes: tokenData.scopes,
      expiresAt: Math.floor(tokenData.expiresAt / 1000), // seconds since epoch
      resource: tokenData.resource ? new URL(tokenData.resource) : undefined,
      extra: { email: user.email, userId: user.userId, domain: user.domain },
    };
  }

  /**
   * Revokes an access or refresh token.
   */
  async revokeToken(
    _client: OAuthClientInformationFull,
    request: OAuthTokenRevocationRequest,
  ): Promise<void> {
    await this.tokens.delete(request.token);
  }
}
