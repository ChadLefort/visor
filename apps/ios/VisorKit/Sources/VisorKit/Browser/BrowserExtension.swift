import Foundation

public struct ExtensionPairing: Decodable, Sendable, Hashable, Identifiable {
  public let id: String
  public let extensionId: String
  public let createdAt: Double
  public let revokedAt: Double?
}

public struct ExtensionCode: Decodable, Sendable, Hashable {
  public let code: String
  public let expiresAt: Double
}

public struct ControlledTab: Decodable, Sendable, Hashable {
  public let sourceOrigin: String?

  public var host: String? { sourceOrigin.flatMap(URL.init(string:))?.host(percentEncoded: false) }
}

extension VisorClient {
  public func newExtensionCode() async throws -> ExtensionCode {
    try await post("/api/browser-extension/pairings", ["approve": true])
  }

  public func revokeExtension(_ id: String) async throws {
    try await data(for: request("/api/browser-extension/pairings/\(id)", method: "DELETE"))
  }
}

public enum BrowserExtensionService {
  private nonisolated struct Tabs: Decodable, Sendable { let tabs: [ControlledTab] }

  private nonisolated struct Pairings: Decodable, Sendable { let pairings: [ExtensionPairing] }

  public static let pairings = Query<[ExtensionPairing]>.get(
    QueryKey(Contract.shared.queryRoots.extensionPairings), "/api/browser-extension/pairings", as: Pairings.self,
    fresh: Contract.shared.queryTiming.streamed.fresh, saved: false
  ) { $0.pairings }

  public static var pairingPoll: Duration? { Contract.shared.queryTiming.extensionPairing.every }

  public nonisolated static func changesTabs(_ event: ServerSentEvent) -> Bool {
    event.event == Contract.shared.controlledTabsNotice
  }

  public static func tabs(of conversation: String) -> Query<[ControlledTab]> {
    let path =
      conversation.addingPercentEncoding(withAllowedCharacters: .urlPathAllowed.subtracting(["/"])) ?? conversation

    return .get(
      ChatsService.conversation(conversation).appending("tabs"),
      "/api/browser-extension/tabs/\(path)", as: Tabs.self, fresh: Contract.shared.queryTiming.conversation.fresh,
      saved: false
    ) { $0.tabs }
  }
}
