import Foundation

public enum FrameService {
  public static let settings = Query<FrameSettingsView>.get(
    QueryKey("frame-settings"), "/api/frame-settings")

  public static let albums = Query<FrameAlbumsResponse>.get(
    QueryKey("frame-settings", "albums"), "/api/frame-settings/albums")

  public static let entities = Query<FrameEntityCatalog>.get(
    QueryKey("frame-settings", "entities"), "/api/frame-settings/entities")

  public static func save(_ update: FrameSettingsUpdate) -> Mutation<FrameSettingsView> {
    Mutation { try await $0.saveFrameSettings(update) }.settling { $0.set(settings, $1) }
  }

  public static func rename(_ id: String, name: String) -> Mutation<FrameDevice> {
    Mutation { try await $0.renameFrame(id, name: name) }.invalidating(settings.key)
  }

  public static func revoke(_ id: String) -> Mutation<Void> {
    Mutation { try await $0.revokeFrame(id) }.invalidating(settings.key)
  }

  public static func uploadApp(_ file: URL) -> Mutation<FrameSettingsView> {
    Mutation { try await $0.uploadFrameApp(file) }.settling { $0.set(settings, $1) }
  }

  public static func sendUpdate(_ id: String, reinstall: Bool) -> Mutation<FrameSettingsView> {
    Mutation { try await $0.sendFrameUpdate(id, reinstall: reinstall) }.settling { $0.set(settings, $1) }
  }
}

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
