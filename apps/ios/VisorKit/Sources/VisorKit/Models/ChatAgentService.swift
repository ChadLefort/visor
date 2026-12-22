import Foundation

public enum ChatAgentService {
  private struct Answer: Decodable, Sendable { let settings: AgentSettings }

  /// The model, thinking level and speed a new chat starts with unless others are picked.
  public static let defaults = Query<AgentSettings>.get(
    QueryKey("chat-agent"), "/api/chat-agent", as: Answer.self
  ) { $0.settings }
}
