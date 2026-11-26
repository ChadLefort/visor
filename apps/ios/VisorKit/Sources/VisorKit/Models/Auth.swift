import Foundation

/// Auth API paths shared between server and iOS via `contract.json`.
struct AuthEndpoints: Decodable, Sendable {
  let authMethods: String
  let signIn: String
  let legacySignIn: String
  let twoFactorVerifyTotp: String
  let twoFactorVerifyBackup: String
  let oidcMobileStart: String
  let mobileRedeem: String
}

/// Visual metadata for one built-in OIDC provider preset, from `packages/shared/src/oidc.ts`.
public struct OidcPreset: Decodable, Sendable, Hashable, Identifiable {
  public let id: String
  public let name: String
  public let color: String
  public let ink: String

  public static var all: [OidcPreset] { Contract.shared.oidcPresets }

  public static func named(_ id: String) -> OidcPreset? {
    all.first { $0.id == id }
  }
}

/// Public SSO button details returned by `GET /api/auth/methods`.
public struct OidcMethod: Decodable, Sendable, Hashable {
  public let preset: String
  public let displayName: String
  public let color: String
  public let ink: String

  public init(preset: String, displayName: String, color: String, ink: String) {
    self.preset = preset
    self.displayName = displayName
    self.color = color
    self.ink = ink
  }
}

/// Available sign-in methods returned by `GET /api/auth/methods`.
public struct AuthMethods: Decodable, Sendable, Hashable {
  public let password: Bool
  public let passkey: Bool
  public let oidc: OidcMethod?

  public static let passwordOnly = AuthMethods(password: true, passkey: false, oidc: nil)

  public init(password: Bool, passkey: Bool, oidc: OidcMethod?) {
    self.password = password
    self.passkey = passkey
    self.oidc = oidc
  }
}

/// Second-factor methods the server accepts for a pending sign-in challenge.
public enum TwoFactorMethod: String, Codable, Sendable, Hashable, CaseIterable {
  case totp
  case backupCode = "backup-code"
}

/// Outcome of a username/password sign-in attempt.
public enum SignInResult: Sendable, Hashable {
  case signedIn(session: SessionCookie, trustDevice: SessionCookie?)
  case twoFactorRequired(pendingCookie: SessionCookie, methods: [TwoFactorMethod])
}

extension VisorClient {
  /// Browser entry point for OIDC mobile sign-in (`ASWebAuthenticationSession`).
  public var oidcMobileStartURL: URL? {
    URL(string: Contract.shared.authEndpoints.oidcMobileStart, relativeTo: server.origin)?.absoluteURL
  }

  /// Probes `GET /api/auth/methods`. Older servers without the route fall back to password-only.
  public func authMethods() async throws -> AuthMethods {
    do {
      return try await get(Contract.shared.authEndpoints.authMethods, as: AuthMethods.self)
    } catch let error as VisorError where error.status == 404 {
      return .passwordOnly
    }
  }

  /// Signs in with username and password, sending `rememberMe: true` and any saved `trust_device`
  /// cookie so trusted devices skip 2FA. Falls back to `/api/auth/sign-in/username` on 404 for
  /// older Visors.
  public func signIn(
    username: String, password: String, trustDeviceCookie: SessionCookie? = nil
  ) async throws -> SignInResult {
    struct SignInBody: Encodable {
      let username: String
      let password: String
      let rememberMe: Bool
    }

    struct ChallengeBody: Decodable {
      let twoFactorRedirect: Bool?
      let twoFactorMethods: [String]?
    }

    let endpoints = Contract.shared.authEndpoints
    let body = try Self.encoder.encode(SignInBody(username: username, password: password, rememberMe: true))
    let extra = trustDeviceCookie.map { [$0] } ?? []
    let responseData: Data
    let response: HTTPURLResponse

    do {
      (responseData, response) = try await data(
        for: request(endpoints.signIn, method: "POST", body: body, extraCookies: extra))
    } catch let error as VisorError where error.status == 404 {
      let legacyBody = try Self.encoder.encode(["username": username, "password": password])

      (responseData, response) = try await data(
        for: request(endpoints.legacySignIn, method: "POST", body: legacyBody))
    }

    if let challenge = try? Self.decoder.decode(ChallengeBody.self, from: responseData),
      challenge.twoFactorRedirect == true
    {
      guard let pending = cookie(endingWith: Contract.shared.twoFactorCookieSuffix, in: response) else {
        throw VisorError(status: 401, message: "Visor asked for two-factor verification without a challenge cookie.")
      }

      let methods = (challenge.twoFactorMethods ?? []).compactMap(TwoFactorMethod.init(rawValue:))

      return .twoFactorRequired(pendingCookie: pending, methods: methods.isEmpty ? [.totp, .backupCode] : methods)
    }

    return .signedIn(
      session: try sessionCookie(response),
      trustDevice: cookie(endingWith: Contract.shared.trustDeviceCookieSuffix, in: response)
    )
  }

  /// Completes a pending two-factor challenge with a TOTP or backup code.
  public func verifyTwoFactor(
    code: String, isBackupCode: Bool, trustDevice: Bool, pendingCookie: SessionCookie
  ) async throws -> (session: SessionCookie, trustDevice: SessionCookie?) {
    struct VerifyBody: Encodable {
      let code: String
      let trustDevice: Bool
    }

    let endpoints = Contract.shared.authEndpoints
    let path = isBackupCode ? endpoints.twoFactorVerifyBackup : endpoints.twoFactorVerifyTotp
    let trimmed = code.trimmingCharacters(in: .whitespacesAndNewlines)
    let body = try Self.encoder.encode(VerifyBody(code: trimmed, trustDevice: trustDevice))
    let (_, response) = try await data(
      for: request(path, method: "POST", body: body, extraCookies: [pendingCookie]))

    return (
      session: try sessionCookie(response),
      trustDevice: cookie(endingWith: Contract.shared.trustDeviceCookieSuffix, in: response)
    )
  }

  /// Redeems a one-time OIDC mobile sign-in claim from `visor://auth?claim=…` for a session cookie.
  public func redeemMobileClaim(_ claim: String) async throws -> SessionCookie {
    struct RedeemBody: Encodable {
      let claim: String
    }

    let body = try Self.encoder.encode(RedeemBody(claim: claim))
    let (_, response) = try await data(
      for: request(Contract.shared.authEndpoints.mobileRedeem, method: "POST", body: body))

    return try sessionCookie(response)
  }
}
