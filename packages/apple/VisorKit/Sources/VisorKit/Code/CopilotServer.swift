import Foundation

public struct CopilotServerStatus: Decodable, Equatable, Sendable {
  public enum State: String, Decodable, Sendable {
    case ready, missing, downloading, unsupported
  }

  public let state: State
  public let error: String?
  public let downloaded: Bool?
  public let received: Double?
  public let total: Double?
}

extension VisorClient {
  public func copilotServerStatus() async throws -> CopilotServerStatus {
    try await get("/api/copilot-server")
  }

  public func downloadCopilotServer() async throws -> CopilotServerStatus {
    try await post("/api/copilot-server")
  }

  public func removeCopilotServer() async throws -> CopilotServerStatus {
    let (data, _) = try await data(for: request("/api/copilot-server", method: "DELETE"))

    return try JSONDecoder().decode(CopilotServerStatus.self, from: data)
  }
}
