extension VisorClient {
  public func setWorkspaceRuntime(
    _ runtime: WorkspaceRuntime, vm: String?, of key: String
  ) async throws {
    var body = ["workspaceRuntime": runtime.rawValue]

    if let vm { body["vm"] = vm }

    try await send(Self.conversationPath(key, "workspace-runtime"), body)
  }

  public func startAgain(_ key: String) async throws {
    try await send(Self.conversationPath(key, "start-again"))
  }
}
