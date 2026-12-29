extension VisorClient {
  public func carryOnHere(_ key: String) async throws {
    try await send(
      Self.conversationPath(key, "workspace-runtime"), ["workspaceRuntime": WorkspaceRuntime.host.rawValue])
  }

  public func startAgain(_ key: String) async throws {
    try await send(Self.conversationPath(key, "start-again"))
  }
}
