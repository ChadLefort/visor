import Foundation

public struct ModelLoginStatus: Decodable, Sendable, Equatable {
  public let providers: [ModelLoginProvider]
  public let login: ModelLoginState?
  public let piDefault: ImplicitModel?

  public var shown: [ModelLoginProvider] { providers.filter { $0.id != ModelLoginRules.server.imageLogin } }
  public var images: ModelLoginProvider? { providers.first { $0.id == ModelLoginRules.server.imageLogin } }
  public var connected: [ModelLoginProvider] { shown.filter(\.configured) }
  public var usable: Bool { shown.contains { $0.defaultModel != nil } }
  public var addable: [ModelLoginProvider] {
    let featured = ModelLoginRules.server.featured
    let left = shown.filter { !$0.configured }

    return featured.compactMap { id in left.first { $0.id == id } } + left.filter { !featured.contains($0.id) }
  }

  // oxlint-disable-next-line visor/comments -- ported from the web's setup rule, which reads the same fixture
  /// The model setup saves when the owner hasn't picked one that works, ported from `apps/app/src/web/setup/providers.ts`.
  public func implicitModel(current provider: String?) -> ImplicitModel? {
    if let provider, !provider.isEmpty {
      let known = providers.first { $0.id == provider }

      if known == nil || known?.defaultModel != nil { return nil }
    }

    return piDefault
      ?? providers.lazy.compactMap { provider in
        provider.defaultModel.map { ImplicitModel(provider: provider.id, model: $0, thinkingLevel: nil) }
      }.first
  }
}

public struct ImplicitModel: Decodable, Sendable, Equatable {
  public let provider: String
  public let model: String
  public let thinkingLevel: String?

  public var reference: ModelReference { ModelReference(provider: provider, modelId: model) }
}

public struct ModelLoginProvider: Decodable, Sendable, Hashable, Identifiable {
  public let id: String
  public let name: String
  public let signIn: String?
  public let apiKey: Bool
  public let configured: Bool
  public let signOut: Bool?
  public let defaultModel: String?

  public var method: LoginMethod { signIn == nil ? .apiKey : .oauth }

  public var canSignIn: Bool { signIn != nil || apiKey }

  // oxlint-disable-next-line visor/comments -- its provider's login only throws
  /// Claude Code signs in by itself, so Visor shows how instead of starting a sign-in that always fails.
  public var signsItselfIn: Bool { id == ClaudePlan.shared.id }
}

public struct ProviderCopy: Decodable, Sendable, Hashable {
  let tile: String
  let row: String
  public let note: String?
  public let docs: URL?
}

extension ModelLoginProvider {
  public var copy: ProviderCopy? { ModelLoginRules.server.copy[id] }

  public var tileCaption: String { copy?.tile ?? (signIn == nil ? "API key" : "Your account") }

  public var rowCaption: String { copy?.row ?? (signIn == nil ? "API key" : "Account") }
}

public struct ClaudePlan: Decodable, Sendable {
  let id: String
  public let about: String
  public let install: String
  public let installCommand: String
  public let signIn: String
  public let command: String
  public let after: String
  public let missing: String

  public static var shared: ClaudePlan { ModelLoginRules.server.claudeCode }
}

public enum LoginMethod: OpenEnum, Sendable, Hashable, CaseIterable {
  case oauth, apiKey
  case unknown(String)

  public static let allCases: [LoginMethod] = [.oauth, .apiKey]

  public init?(rawValue: String) {
    switch rawValue {
    case "oauth": self = .oauth
    case "api_key": self = .apiKey
    default: return nil
    }
  }

  public init(unknown: String) { self = .unknown(unknown) }

  public var rawValue: String {
    switch self {
    case .oauth: "oauth"
    case .apiKey: "api_key"
    case .unknown(let raw): raw
    }
  }
}

public struct ModelLoginState: Decodable, Sendable, Equatable {
  public enum Status: OpenEnum, Sendable, Hashable, CaseIterable {
    case waiting, done, failed
    case unknown(String)

    public static let allCases: [Status] = [.waiting, .done, .failed]

    public init?(rawValue: String) {
      switch rawValue {
      case "waiting": self = .waiting
      case "done": self = .done
      case "failed": self = .failed
      default: return nil
      }
    }

    public init(unknown: String) { self = .unknown(unknown) }

    public var rawValue: String {
      switch self {
      case .waiting: "waiting"
      case .done: "done"
      case .failed: "failed"
      case .unknown(let raw): raw
      }
    }
  }

  public struct DeviceCode: Decodable, Sendable, Equatable {
    public let userCode: String
    public let verificationUri: String
  }

  // oxlint-disable-next-line visor/comments -- ASWebAuthenticationSession has no http callback and doesn't show a failed load's address
  /// Where the owner signs in. The browser sheet can neither show nor return a failed redirect to
  /// the Mac's loopback address, while Safari leaves it in the address bar to copy.
  public enum Browser: Equatable, Sendable {
    case authSession(URL)
    case safari(URL)
  }

  public let provider: String
  public let method: LoginMethod
  public let status: Status
  public let url: String?
  public let code: DeviceCode?
  public let message: String?
  public let prompt: LoginPrompt?
  public let error: String?

  public var browser: Browser? {
    if let page = Self.webPage(url) { return redirectsToTheMac ? .safari(page) : .authSession(page) }

    return Self.webPage(code?.verificationUri).map(Browser.authSession)
  }

  private var redirectsToTheMac: Bool {
    guard prompt?.kind == .manualCode, let host = Self.webPage(prompt?.placeholder)?.host() else { return false }

    return Contract.shared.loopbackHosts.contains(host.lowercased())
  }

  private static func webPage(_ address: String?) -> URL? {
    guard let address, let url = URL(string: address), let scheme = url.scheme?.lowercased(),
      ["https", "http"].contains(scheme)
    else { return nil }

    return url
  }
}

public struct LoginPrompt: Decodable, Sendable, Equatable {
  public enum Kind: OpenEnum, Sendable, Hashable, CaseIterable {
    case text, secret, manualCode, select
    case unknown(String)

    public static let allCases: [Kind] = [.text, .secret, .manualCode, .select]

    public init?(rawValue: String) {
      switch rawValue {
      case "text": self = .text
      case "secret": self = .secret
      case "manual_code": self = .manualCode
      case "select": self = .select
      default: return nil
      }
    }

    public init(unknown: String) { self = .unknown(unknown) }

    public var rawValue: String {
      switch self {
      case .text: "text"
      case .secret: "secret"
      case .manualCode: "manual_code"
      case .select: "select"
      case .unknown(let raw): raw
      }
    }
  }

  public struct Option: Decodable, Sendable, Hashable, Identifiable {
    public let id: String
    public let label: String
  }

  public let kind: Kind
  public let message: String
  public let placeholder: String?
  public let options: [Option]?

  enum CodingKeys: String, CodingKey {
    case kind = "type"
    case message, placeholder, options
  }
}

public struct ModelLoginRules: Decodable, Sendable {
  let imageLogin: String
  let pollMs: Int
  let copy: [String: ProviderCopy]
  let featured: [String]
  let claudeCode: ClaudePlan

  static var server: ModelLoginRules { Contract.shared.modelLogin }

  public static var poll: Duration { .milliseconds(server.pollMs) }

  // oxlint-disable-next-line visor/comments -- a provider page only ever redirects to its own registered callback
  /// The app's own scheme, which no provider's page opens, so a browser sheet given it as its
  /// callback stays until the owner closes it.
  public static var neverCalledBack: String { Contract.shared.appUrlScheme }
}

extension VisorClient {
  public func modelLogins() async throws -> ModelLoginStatus { try await get("/api/setup/models") }

  public func startModelLogin(_ provider: String, _ method: LoginMethod) async throws -> ModelLoginState {
    try await post("/api/setup/models/login", ["provider": provider, "method": method.rawValue])
  }

  public func answerModelLogin(_ value: String) async throws {
    try await send("/api/setup/models/answer", ["value": value])
  }

  public func signOutModelLogin(_ provider: String) async throws {
    try await send("/api/setup/models/logout", ["provider": provider])
  }

  public func cancelModelLogin() async throws { try await send("/api/setup/models/cancel") }
}
