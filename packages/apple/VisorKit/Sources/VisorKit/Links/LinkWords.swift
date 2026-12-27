import Foundation

public struct Linking: Decodable, Sendable {
  public struct Words: Decodable, Sendable {
    public let title: String
    public let about: String
    public let here: String
    public let leads: String
    public let lead: String
    let leadFailed: String
    public let leave: String
    public let leaveFailed: String
    public let remove: String
    let removeFailed: String
    public let invite: String
    public let inviteFailed: String
    public let inviteHelp: String
    public let backendsFailed: String

    public func leadFailed(_ name: String) -> String { leadFailed.replacingOccurrences(of: "{name}", with: name) }

    public func removeFailed(_ name: String) -> String { removeFailed.replacingOccurrences(of: "{name}", with: name) }
  }

  public struct SyncSwitches: Decodable, Sendable {
    public struct Item: Decodable, Sendable, Identifiable {
      public let key: LinkView.Sync.Key
      public let label: String
      public let what: String

      public var id: LinkView.Sync.Key { key }
    }

    public let switches: [Item]
    public let note: String
  }

  public struct Nearby: Decodable, Sendable {
    public let title: String
    public let about: String
    public let none: String
    public let noneHelp: String
    public let allLinked: String
    public let link: String
  }

  public struct Help: Decodable, Sendable {
    public let label: String
    public let url: URL
  }

  public struct ForVms: Decodable, Sendable {
    public let label: String
    public let description: String
  }

  let words: Words
  let help: Help
  let sync: SyncSwitches
  let nearby: Nearby
  let vms: ForVms
  let pairing: Pairing.Rules

  public static var words: Words { Contract.shared.linking.words }
  public static var help: Help { Contract.shared.linking.help }
  public static var sync: SyncSwitches { Contract.shared.linking.sync }
  public static var nearby: Nearby { Contract.shared.linking.nearby }
  public static var vms: ForVms { Contract.shared.linking.vms }
}
