import Foundation

public enum MentionService {
  private static let root = QueryKey("mentions")

  public static let definitions = Query(root.appending("definitions")) { try await $0.agentDefinitions() }

  public static let workflows = Query(root.appending("workflows")) { try await RunWorkflows.load($0).choices }

  public static let councils = Query(root.appending("councils")) { try await $0.allCouncils() }

  public static func remoteChats(_ key: String) -> Query<[RemoteChat]> {
    Query(ChatsService.conversation(key).appending("remote-chats")) { try await $0.remoteChats(key) }
  }
}
