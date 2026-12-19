extension VisorClient {
  public func setWorkspaceRuntime(_ runtime: WorkspaceRuntime, of key: String) async throws {
    try await send(Self.conversationPath(key, "workspace-runtime"), ["workspaceRuntime": runtime.rawValue])
  }
}
