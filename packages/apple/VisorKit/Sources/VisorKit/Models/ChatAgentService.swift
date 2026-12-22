import Foundation

public struct ChatAgent: Decodable, Sendable {
  public let settings: AgentSettings
  public let usage: ProviderUsage?
}

public enum ChatAgentService {
  public static let defaults = agent(for: nil)

  public static func agent(for model: ModelReference?) -> Query<ChatAgent> {
    let key = QueryKey("chat-agent")

    guard let model else { return .get(key, "/api/chat-agent", every: .seconds(30)) }

    return .get(
      key.appending(model.provider, model.modelId),
      VisorClient.path("/api/chat-agent", ["provider": model.provider, "model": model.modelId]), every: .seconds(30))
  }
}
