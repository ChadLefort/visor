import Foundation
import Observation
import VisorKit

@Observable
final class FrameSettingsModel {
  private(set) var view: FrameSettingsView?
  private(set) var albums: [FrameAlbum] = []
  private(set) var loading = false
  private(set) var problem: String?
  private(set) var albumsProblem: String?
  private(set) var saving = false
  private(set) var savedBanner: String?
  private(set) var undoUpdate: FrameSettingsUpdate?
  private(set) var uploadingApp = false
  private(set) var updatingDeviceId: String?
  private(set) var setup: FrameSetupCreated?
  private(set) var creatingSetup = false
  private(set) var setupProblem: String?

  func load(_ app: AppModel) async {
    guard let client = app.homeClient else { return }

    let firstLoad = view == nil
    if firstLoad { loading = true }
    defer { loading = false }

    do {
      let fetched = try await client.frameSettings()
      view = fetched
      problem = nil

      if fetched.immich.configured {
        await loadAlbums(client)
      } else {
        albums = []
        albumsProblem = nil
      }
    } catch {
      if view == nil { problem = error.localizedDescription }
    }
  }

  private func loadAlbums(_ client: VisorClient) async {
    do {
      albums = try await client.frameAlbums().albums
      albumsProblem = nil
    } catch {
      albumsProblem = error.localizedDescription
    }
  }

  func change(_ update: FrameSettingsUpdate, done: String?, _ app: AppModel) async {
    guard let client = app.homeClient else { return }

    let previous = view
    let undo = previous.flatMap { done == nil ? nil : Self.undoOf($0, update) }

    saving = true
    defer { saving = false }

    guard
      let saved = await app.attempt(
        "Couldn't save that change to the frame", on: client, { try await $0.saveFrameSettings(update) })
    else { return }

    view = saved
    problem = nil
    savedBanner = done
    undoUpdate = undo
  }

  func undo(_ app: AppModel) async {
    guard let undoUpdate else { return }

    self.undoUpdate = nil
    savedBanner = nil
    await change(undoUpdate, done: nil, app)
  }

  func createSetup(_ app: AppModel) async {
    guard let client = app.homeClient else { return }

    creatingSetup = true
    setupProblem = nil
    setup = nil
    defer { creatingSetup = false }

    do {
      setup = try await client.createFrameSetup()
      await load(app)
    } catch {
      setupProblem = error.localizedDescription
    }
  }

  func rename(_ device: FrameDevice, to raw: String, _ app: AppModel) async -> Bool {
    guard let client = app.homeClient else { return false }

    let next = raw.trimmingCharacters(in: .whitespacesAndNewlines)
    guard !next.isEmpty, next.count <= FrameRules.server.limits.deviceName, next != device.name else {
      return false
    }

    guard
      await app.attempt(
        "Couldn't rename \(device.name)", on: client, { try await $0.renameFrame(device.id, name: next) })
        != nil
    else { return false }

    await load(app)
    return true
  }

  func revoke(_ device: FrameDevice, _ app: AppModel) async {
    guard let client = app.homeClient else { return }

    guard
      await app.attempt("Couldn't revoke \(device.name)", on: client, { try await $0.revokeFrame(device.id) }) != nil
    else { return }

    await load(app)
  }

  func uploadApp(_ url: URL, _ app: AppModel) async {
    guard let client = app.homeClient else { return }

    let scoped = url.startAccessingSecurityScopedResource()
    defer { if scoped { url.stopAccessingSecurityScopedResource() } }

    if let size = (try? url.resourceValues(forKeys: [.fileSizeKey]))?.fileSize,
      size > FrameRules.server.limits.apkMaxBytes
    {
      app.failure = "That APK is larger than Visor accepts."
      return
    }

    uploadingApp = true
    defer { uploadingApp = false }

    guard
      let saved = await app.attempt("Couldn't upload the frame APK", on: client, { try await $0.uploadFrameApp(url) })
    else { return }

    view = saved
  }

  func sendUpdate(_ device: FrameDevice, reinstall: Bool, _ app: AppModel) async {
    guard let client = app.homeClient else { return }

    updatingDeviceId = device.id
    defer { updatingDeviceId = nil }

    guard
      let saved = await app.attempt(
        "Couldn't send the update to \(device.name)", on: client,
        { try await $0.sendFrameUpdate(device.id, reinstall: reinstall) })
    else { return }

    view = saved
  }

  private static func undoOf(_ view: FrameSettingsView, _ update: FrameSettingsUpdate) -> FrameSettingsUpdate {
    var undo = FrameSettingsUpdate()

    if update.source != nil {
      undo.source = view.immich.source.map(FramePhotoSourceUpdate.set) ?? .clear
    }
    if update.brightness != nil { undo.brightness = view.brightness }
    if update.photoSeconds != nil { undo.photoSeconds = view.photoSeconds }
    if update.photoOrder != nil { undo.photoOrder = view.photoOrder }
    if update.night != nil { undo.night = view.night }
    if update.layout != nil { undo.layout = view.layout }

    return undo
  }
}
