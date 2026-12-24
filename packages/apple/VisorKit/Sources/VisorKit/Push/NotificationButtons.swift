import Foundation

public struct NotificationButtons: Decodable, Sendable {
  struct Placeholder: Decodable, Sendable {
    let title: String
  }

  struct Envelope: Decodable, Sendable {
    let info: String
    let aad: String
    let field: String
  }

  struct RunMac: Decodable, Sendable {
    let info: String
    let bytes: Int
  }

  struct Relay: Decodable, Sendable {
    let challengePath: String
    let registerPath: String
    let renewAfterS: Int
  }

  public struct Actions: Decodable, Sendable {
    public let approve: String
    public let reply: String
    public let stop: String
    public let rexAllow: String
    public let rexDeny: String
    public let rexOption1: String
    public let rexOption2: String
    public let rexOption3: String
    public let rexReply: String
  }

  public let actions: Actions
  public let categories: [String: [String]]
  public let approvalCategory: String
  let placeholder: Placeholder
  let unreadableBody: String
  let envelope: Envelope
  let runMac: RunMac
  let verifiedKey: String
  let linkRequest: String
  let relay: Relay

  public static var server: NotificationButtons { Contract.shared.notifications }
}
