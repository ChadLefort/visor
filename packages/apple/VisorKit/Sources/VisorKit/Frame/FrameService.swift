import Foundation

private struct FrameRenameBody: Encodable {
  let name: String
}

private struct FrameUpdateSendBody: Encodable {
  let reinstall: Bool?
}

extension VisorClient {
  public func frameSettings() async throws -> FrameSettingsView {
    try await get("/api/frame-settings")
  }

  public func saveFrameSettings(_ update: FrameSettingsUpdate) async throws -> FrameSettingsView {
    try await post("/api/frame-settings", update)
  }

  public func createFrameSetup() async throws -> FrameSetupCreated {
    try await post("/api/frame-settings/setup")
  }

  public func renameFrame(_ id: String, name: String) async throws -> FrameDevice {
    try await post("/api/frame-settings/devices/\(Self.escape(id))", FrameRenameBody(name: name))
  }

  public func revokeFrame(_ id: String) async throws {
    try await delete("/api/frame-settings/devices/\(Self.escape(id))")
  }

  public func frameAlbums() async throws -> FrameAlbumsResponse {
    try await get("/api/frame-settings/albums")
  }

  public func frameEntities() async throws -> FrameEntityCatalog {
    try await get("/api/frame-settings/entities")
  }

  public func framePhotoData(_ id: String) async throws -> Data {
    try await download("\(FrameRules.server.apiPath)/photos/\(Self.escape(id))")
  }

  public func frameStream() -> LiveStream {
    LiveStream(
      client: self,
      path: "\(FrameRules.server.apiPath)/stream",
      staleAfter: .milliseconds(FrameRules.server.stream.silenceMs)
    )
  }

  public func uploadFrameApp(_ file: URL) async throws -> FrameSettingsView {
    try await post(
      "/api/frame-settings/app", bodyFile: file, contentType: "application/vnd.android.package-archive")
  }

  public func sendFrameUpdate(_ id: String, reinstall: Bool) async throws -> FrameSettingsView {
    try await post(
      "/api/frame-settings/devices/\(Self.escape(id))/update",
      FrameUpdateSendBody(reinstall: reinstall ? true : nil))
  }
}
