import Foundation

public enum ConnectorService {
  public static let connectingPoll = Duration.milliseconds(Contract.shared.bot.connectingPollMs)

  private static let root = QueryKey("connectors")

  public static func settings(_ connector: Connector) -> Query<Connector.Settings> {
    Query(root.appending(connector.rawValue)) { try await $0.settings(of: connector) }
  }

  public static func save(_ connector: Connector, _ update: [String: JSONValue]) -> Mutation<Connector.Settings> {
    let saved = Mutation { try await $0.save(connector, update) }.settling { $0.set(settings(connector), $1) }

    return connector == .beszel ? saved.invalidating(ServersService.root) : saved
  }

  // oxlint-disable-next-line visor/comments -- the settings route keeps every field a request leaves out
  /// Saves a choice beside the login as soon as it's made. The server wants the address with every save.
  public static func change(
    _ connector: Connector, _ settings: Connector.Settings, _ update: [String: JSONValue]
  ) -> Mutation<Connector.Settings> {
    save(connector, update.merging(["url": settings.values["url"] ?? .string("")]) { given, _ in given })
      .showing(self.settings(connector)) { $0.changing(update) }
      .inTurn(root.appending(connector.rawValue))
  }

  public static let makeHomepageKey = Mutation { try await $0.makeHomepageKey() }
    .invalidating(settings(.homepage).key)

  public static let removeHomepageKey = Mutation { try await $0.removeHomepageKey() }
    .settling { $0.set(settings(.homepage), $1) }

  public static let makeVoiceKey = Mutation { try await $0.makeVoiceKey() }
    .invalidating(settings(.homeAssistant).key)

  public static let removeVoiceKey = Mutation { try await $0.removeVoiceKey() }
    .invalidating(settings(.homeAssistant).key)
}
