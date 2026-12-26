import Foundation

// oxlint-disable-next-line visor/comments -- server uses jira CLI sign-in and JIRA_API_TOKEN
/// The Jira site and account the server reads Jira as, through the jira CLI's sign-in and
/// `JIRA_API_TOKEN` on the Mac.
public struct JiraConnection: Decodable, Sendable, Hashable {
  public struct Account: Decodable, Sendable, Hashable {
    public let name: String
    public let email: String?
    public let avatar: String?
  }

  public let connected: Bool
  public let site: String?
  public let account: Account?
  public let error: String?

  public var host: String? { site.flatMap { URL(string: $0)?.host() } }
  public var text: String { connected ? "Connected" : "Not connected" }
}

extension Sentences {
  public struct JiraDisconnected: Decodable, Sendable {
    public let title: String
    public let about: String
  }
}
