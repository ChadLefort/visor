import Foundation

public struct JiraConnection: Decodable, Sendable, Hashable {
  public struct Account: Decodable, Sendable, Hashable {
    public let name: String
    public let email: String?
    public let avatar: String?
  }

  public struct Login: Decodable, Sendable, Hashable {
    public let url: String
    public let email: String
    public let tokenSet: Bool
  }

  public let connected: Bool
  public let site: String?
  public let account: Account?
  public let error: String?
  public let login: Login?

  public var host: String? { site.flatMap { URL(string: $0)?.host() } }
  public var text: String { connected ? "Connected" : "Not connected" }
  public var loggedIn: Bool { connected || login?.tokenSet == true }
}

extension Sentences {
  public struct JiraDisconnected: Decodable, Sendable {
    public let title: String
    public let about: String
  }
}
