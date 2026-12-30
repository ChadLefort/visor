import Foundation
import Observation
import VisorKit

#if canImport(UIKit)
  import UIKit
#else
  import AppKit
#endif

@Observable
final class FrameSettingsModel {
  enum SaveBanner: Equatable {
    case saving
    case saved(String)
    case failed(String)
  }

  private struct PendingChange {
    let id = UUID()
    let update: FrameSettingsUpdate
    let done: String?
    let undo: FrameSettingsUpdate?
  }

  private(set) var savedView: FrameSettingsView?
  private var pending: [PendingChange] = []
  private var draining = false
  private(set) var catalog: FrameEntityCatalog?
  private(set) var albums: [FrameAlbum] = []
  private(set) var live = FrameLive()
  private(set) var photoImages: [String: PlatformImage] = [:]
  private var loadingPhotos: Set<String> = []
  private(set) var loading = false
  private(set) var problem: String?
  private(set) var albumsProblem: String?
  private(set) var saveState: SaveBanner?
  private(set) var undoUpdate: FrameSettingsUpdate?
  private(set) var uploadingApp = false
  private(set) var uploadProblem: String?
  private(set) var updatingDeviceId: String?
  private(set) var updateProblems: [String: String] = [:]
  private(set) var setup: FrameSetupCreated?
  private(set) var creatingSetup = false
  private(set) var setupProblem: String?

  var editingScreen: String?
  var editingPage = 0
  var pickedCardId: String?

  private var stream: LiveStream?
  private var clearBannerTask: Task<Void, Never>?

  var view: FrameSettingsView? {
    guard let savedView else { return nil }

    return pending.reduce(savedView) { current, change in current.applying(change.update) }
  }

  func openScreens(_ screen: String? = nil) {
    let layout = view?.layout
    let fallback = layout?.tabs.first?.id ?? FrameEditor.idleScreen

    if let screen,
      screen == FrameEditor.idleScreen || screen == FrameEditor.nightScreen
        || layout?.tabs.contains(where: { $0.id == screen }) == true
    {
      editingScreen = screen
    } else {
      editingScreen = fallback
    }

    editingPage = 0
    pickedCardId = nil
  }

  func closeScreens() {
    editingScreen = nil
    editingPage = 0
    pickedCardId = nil
  }

  func showScreen(_ screen: String, page: Int = 0) {
    editingScreen = screen
    editingPage = max(0, page)
    pickedCardId = nil
  }

  func pickCard(_ id: String?) {
    pickedCardId = id
  }

  func pickCardOnTab(_ id: String, tab: FrameScreen?) {
    if let tab, let pageIndex = tab.pages.firstIndex(where: { $0.cards.contains { $0.id == id } }) {
      editingPage = pageIndex
    }

    pickedCardId = id
  }

  func startStream(_ app: AppModel) {
    guard stream == nil, let client = app.homeClient else { return }

    let next = client.frameStream()
    stream = next

    next.start { [weak self] event in
      await MainActor.run {
        guard let self else { return }

        if self.live.apply(event), event.event == "photos" {
          self.prefetchPhotos(client)
        }
      }
    }
  }

  func stopStream() {
    stream?.stop()
    stream = nil
  }

  func load(_ app: AppModel) async {
    guard let client = app.homeClient else { return }

    let firstLoad = savedView == nil
    if firstLoad { loading = true }
    defer { loading = false }

    do {
      let fetched = try await client.frameSettings()
      savedView = fetched
      problem = nil

      async let entitiesLoad: Void = loadEntities(client)
      async let albumsLoad: Void = loadAlbumsIfNeeded(fetched, client)
      _ = await (entitiesLoad, albumsLoad)
    } catch {
      if savedView == nil { problem = error.localizedDescription }
    }
  }

  func prefetchPhotos(_ client: VisorClient) {
    let ids = Array((live.photos?.photos ?? []).prefix(24).map(\.id))

    photoImages = photoImages.filter { ids.contains($0.key) }

    for id in ids where photoImages[id] == nil && !loadingPhotos.contains(id) {
      loadingPhotos.insert(id)
      Task {
        defer { loadingPhotos.remove(id) }

        guard let data = try? await client.framePhotoData(id),
          let image = PlatformImage(data: data)
        else { return }

        photoImages[id] = image
      }
    }
  }

  private func loadEntities(_ client: VisorClient) async {
    if let fetched = try? await client.frameEntities() {
      catalog = fetched
    }
  }

  private func loadAlbumsIfNeeded(_ fetched: FrameSettingsView, _ client: VisorClient) async {
    guard fetched.immich.configured else {
      albums = []
      albumsProblem = nil
      return
    }

    do {
      albums = try await client.frameAlbums().albums
      albumsProblem = nil
    } catch {
      albumsProblem = error.localizedDescription
    }
  }

  func change(_ update: FrameSettingsUpdate, done: String?, _ app: AppModel) {
    guard let client = app.homeClient else { return }

    let undo = view.flatMap { done == nil ? nil : Self.undoOf($0, update) }

    pending.append(PendingChange(update: update, done: done, undo: undo))
    saveState = .saving

    if !draining {
      Task { await drain(client) }
    }
  }

  func undo(_ app: AppModel) {
    guard let undoUpdate else { return }

    self.undoUpdate = nil
    saveState = nil
    change(undoUpdate, done: nil, app)
  }

  private func drain(_ client: VisorClient) async {
    draining = true
    defer { draining = false }

    while let next = pending.first {
      do {
        let saved = try await client.saveFrameSettings(next.update)
        savedView = saved
        problem = nil
        pending.removeAll { $0.id == next.id }

        if pending.isEmpty {
          if let done = next.done {
            saveState = .saved(done)
            undoUpdate = next.undo
          } else {
            saveState = .saved("Saved. The frame changed just now.")
            undoUpdate = nil
          }

          scheduleBannerClear()
        }
      } catch {
        pending.removeAll { $0.id == next.id }
        saveState = .failed("Couldn't save that change to the frame: \(error.localizedDescription)")
        undoUpdate = nil
      }
    }
  }

  private func scheduleBannerClear() {
    clearBannerTask?.cancel()
    clearBannerTask = Task {
      try? await Task.sleep(for: .seconds(8))
      guard !Task.isCancelled else { return }

      if case .saved = saveState {
        saveState = nil
        undoUpdate = nil
      }
    }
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

  func rename(_ device: FrameDevice, to raw: String, _ app: AppModel) async -> String? {
    guard let client = app.homeClient else { return nil }

    let next = raw.trimmingCharacters(in: .whitespacesAndNewlines)
    guard !next.isEmpty, next.count <= FrameRules.server.limits.deviceName, next != device.name else {
      return nil
    }

    do {
      _ = try await client.renameFrame(device.id, name: next)
      await load(app)
      return nil
    } catch {
      return error.localizedDescription
    }
  }

  func revoke(_ device: FrameDevice, _ app: AppModel) async -> String? {
    guard let client = app.homeClient else { return nil }

    do {
      try await client.revokeFrame(device.id)
      await load(app)
      return nil
    } catch {
      return error.localizedDescription
    }
  }

  func uploadApp(_ url: URL, _ app: AppModel) async {
    guard let client = app.homeClient else { return }

    let scoped = url.startAccessingSecurityScopedResource()
    defer { if scoped { url.stopAccessingSecurityScopedResource() } }

    uploadProblem = nil

    if let size = (try? url.resourceValues(forKeys: [.fileSizeKey]))?.fileSize,
      size > FrameRules.server.limits.apkMaxBytes
    {
      uploadProblem = "That APK is larger than Visor accepts."
      return
    }

    uploadingApp = true
    defer { uploadingApp = false }

    do {
      savedView = try await client.uploadFrameApp(url)
    } catch {
      uploadProblem = error.localizedDescription
    }
  }

  func sendUpdate(_ device: FrameDevice, reinstall: Bool, _ app: AppModel) async {
    guard let client = app.homeClient else { return }

    updatingDeviceId = device.id
    updateProblems[device.id] = nil
    defer { updatingDeviceId = nil }

    do {
      savedView = try await client.sendFrameUpdate(device.id, reinstall: reinstall)
    } catch {
      updateProblems[device.id] = error.localizedDescription
    }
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
