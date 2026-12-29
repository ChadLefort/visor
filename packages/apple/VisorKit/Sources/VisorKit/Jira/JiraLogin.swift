import Foundation

public struct JiraLoginUpdate: Encodable, Sendable {
  let url: String?
  let email: String?
  let token: String?
  let remove: Bool?

  public static func connect(url: String, email: String, token: String?) -> JiraLoginUpdate {
    JiraLoginUpdate(url: url, email: email, token: token, remove: nil)
  }

  public static let disconnect = JiraLoginUpdate(url: nil, email: nil, token: nil, remove: true)
}

public struct JiraLoginDraft: Sendable, Hashable {
  public var url: String
  public var email: String
  public var token = ""

  public init(_ login: JiraConnection.Login? = nil) {
    url = login.map { Self.host(of: $0.url) } ?? ""
    email = login?.email ?? ""
  }

  public func keepsToken(of login: JiraConnection.Login?) -> Bool {
    guard let login, login.tokenSet else { return false }

    return Self.site(of: url) == login.url && Self.trimmed(email) == login.email
  }

  public func canSave(over connection: JiraConnection?) -> Bool {
    let hasToken = keepsToken(of: connection?.login) || !Self.trimmed(token).isEmpty
    let changed = self != JiraLoginDraft(connection?.login)

    return hasToken && !Self.trimmed(url).isEmpty && !Self.trimmed(email).isEmpty
      && (changed || connection?.connected != true)
  }

  public var update: JiraLoginUpdate {
    let typed = Self.trimmed(token)

    return .connect(url: Self.trimmed(url), email: Self.trimmed(email), token: typed.isEmpty ? nil : typed)
  }

  private static func site(of address: String) -> String? {
    let typed = trimmed(address)

    guard let parts = URLComponents(string: typed.contains("://") ? typed : "https://\(typed)"),
      parts.scheme?.lowercased() == "https", parts.user == nil, parts.password == nil,
      parts.port == nil || parts.port == 443, let host = parts.host?.lowercased(), host.contains(".")
    else { return nil }

    return "https://\(host)"
  }

  private static func host(of address: String) -> String {
    let typed = trimmed(address).lowercased()

    return URL(string: typed.contains("://") ? typed : "https://\(typed)")?.host() ?? typed
  }

  private static func trimmed(_ text: String) -> String { text.trimmingCharacters(in: .whitespacesAndNewlines) }
}

extension Sentences {
  public struct JiraLogin: Decodable, Sendable {
    public let address: String
    public let addressExample: String
    public let email: String
    public let emailExample: String
    public let token: String
    public let tokenSaved: String
    public let tokenAbout: String
    public let tokenLink: String
    public let tokenUrl: URL
    public let connect: String
    public let save: String
    public let checking: String
    public let disconnect: String
    public let disconnectAsk: String
    public let disconnectAbout: String
  }
}
