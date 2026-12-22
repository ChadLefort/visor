import Foundation

public enum ChatAgentService {
  private struct Answer: Decodable, Sendable { let settings: AgentSettings }

  public static let defaults = Query<AgentSettings>.get(
    QueryKey("chat-agent"), "/api/chat-agent", as: Answer.self
  ) { $0.settings }
}
