extension VisorClient {
  public func setWorkspaceRuntime(
    _ runtime: WorkspaceRuntime, vm: String? = nil, of key: String
  ) async throws {
    var body = ["workspaceRuntime": runtime.rawValue]

    if runtime == .vm, let vm, !vm.isEmpty { body["vm"] = vm }

    try await send(Self.conversationPath(key, "workspace-runtime"), body)
  }
}
