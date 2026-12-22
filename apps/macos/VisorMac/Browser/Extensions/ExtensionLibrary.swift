import Foundation
import Observation
import VisorKit
import os

struct AddedExtension: Codable, Equatable, Identifiable {
  let id: String
  let name: String
  var isOn = true
  var inTicketChats = false

  var comesWithVisor: Bool { id == StoreExtension.ublock }
}

// oxlint-disable-next-line visor/comments -- Chromium can forget an extension that DevTools loaded, so it can't own this list
/// Which extensions Visor's browser has. Chromium runs them, and gets back from here any it lost.
@Observable
final class ExtensionLibrary {
  static let shared = ExtensionLibrary()

  enum Work: Equatable {
    case running
    case failed(String)
  }

  private static let key = "browser.extensions"
  // oxlint-disable-next-line visor/comments -- how often Chrome looks for new versions
  private static let updatePause = Duration.seconds(5 * 60 * 60)

  private(set) var added: [AddedExtension] {
    didSet { UserDefaults.standard.set(try? JSONEncoder().encode(added), forKey: Self.key) }
  }
  private(set) var unpacked: [String: UnpackedExtension] = [:]
  private(set) var wantsMore: [String: ExtensionAccess] = [:]
  private(set) var work: [String: Work] = [:]
  @ObservationIgnored private var changes = Task<Void, Never> {}

  private var bridge: ExtensionBridge { .shared }

  private init() {
    added =
      UserDefaults.standard.data(forKey: Self.key).flatMap {
        try? JSONDecoder().decode([AddedExtension].self, from: $0)
      }
      ?? Self.atFirst()
    for item in added { look(at: item.id) }
  }

  private static func atFirst() -> [AddedExtension] {
    let blocks = UserDefaults.standard.object(forKey: "browser.extension.ublock-origin-lite") as? Bool ?? true
    let ublock = AddedExtension(id: StoreExtension.ublock, name: "uBlock Origin Lite", isOn: blocks)

    guard UserDefaults.standard.bool(forKey: "browser.extension.react-developer-tools") else { return [ublock] }

    return [ublock, AddedExtension(id: StoreExtension.react, name: "React Developer Tools")]
  }

  func isOn(_ id: String) -> Bool { item(id)?.isOn == true }

  private func item(_ id: String) -> AddedExtension? { added.first { $0.id == id } }

  private func folder(of id: String) -> ExtensionFolder { ExtensionFolder(of: id, in: ExtensionBridge.support) }

  private func look(at id: String) {
    let folder = folder(of: id)

    unpacked[id] = folder.current
    wantsMore[id] = folder.extra.flatMap { $0.list.isEmpty ? nil : $0 }
  }

  // MARK: - Start and updates

  // oxlint-disable-next-line visor/comments -- Chromium reads an extension's files as soon as it starts
  /// Call before Chromium starts: new versions take over, unless they want more than before.
  func takeUpdates() {
    clearFolders()

    for item in added where folder(of: item.id).extra?.list.isEmpty == true {
      do {
        try folder(of: item.id).useWaiting()
        look(at: item.id)
      } catch {
        Log.browser.error("\(item.id, privacy: .public) keeps its old version: \(error, privacy: .public)")
      }
    }
  }

  private func clearFolders() {
    let kept = Set(added.map(\.id) + [ExtensionBridge.helperFolder])
    let folders = try? FileManager.default.contentsOfDirectory(
      at: ExtensionBridge.support, includingPropertiesForKeys: nil)

    for folder in folders ?? [] where !kept.contains(folder.lastPathComponent) {
      try? FileManager.default.removeItem(at: folder)
    }
  }

  func start() {
    #if DEBUG
      if DemoMode.server != nil { return }
    #endif

    bridge.inTicketChats = Set(added.filter(\.inTicketChats).map(\.id))
    for item in added { change(item.id, as: apply) }

    Task {
      await changes.value
      for extra in bridge.installed where item(extra.id) == nil { remove(extra.id) }

      while true {
        await changes.value
        await update()

        do { try await Task.sleep(for: Self.updatePause) } catch { return }
      }
    }
  }

  private func apply(_ id: String) async throws {
    guard let item = item(id) else { return }

    if !item.isOn || bridge.has(id) {
      try await bridge.turn(id, on: item.isOn)
    } else {
      if folder(of: id).current == nil { try await fetch(id) }

      return try await load(id)
    }

    if item.comesWithVisor { try await UBlock.shared.follow(isOn: item.isOn) }
  }

  private func load(_ id: String) async throws {
    guard let item = item(id), item.isOn, let current = folder(of: id).current else { return }

    try await bridge.add(current.folder, inTicketChats: item.inTicketChats)

    if item.comesWithVisor { try await UBlock.shared.follow(isOn: true) }
  }

  private func fetch(_ id: String) async throws {
    try await StoreDownload.fetch(try await StoreDownload.release(of: id), into: folder(of: id))
    try folder(of: id).useDownload()
  }

  private func update() async {
    let on = added.filter { $0.isOn && unpacked[$0.id] != nil }.map(\.id)

    guard !on.isEmpty else { return }

    do {
      for release in try await StoreDownload.releases(of: on) { await update(to: release) }
    } catch {
      Log.browser.error("The store didn't say which extensions are new: \(error, privacy: .public)")
    }
  }

  private func update(to release: StoreRelease) async {
    let folder = folder(of: release.id)

    guard release.version != folder.current?.manifest.version, release.version != folder.waiting?.manifest.version
    else {
      return
    }

    do {
      try await StoreDownload.fetch(release, into: folder)

      guard item(release.id) != nil else { return folder.delete() }

      try folder.keepDownloadWaiting()
      look(at: release.id)
    } catch {
      Log.browser.error("\(release.id, privacy: .public) didn't update: \(error, privacy: .public)")
    }
  }

  // MARK: - What a person changes

  func offer(_ id: String) async throws -> ExtensionOffer {
    let store = try await StoreDownload.fetch(try await StoreDownload.release(of: id), into: folder(of: id))

    guard let downloaded = folder(of: id).downloaded else { throw StorePackage.Damage.format }

    return ExtensionOffer(
      id: id, name: downloaded.name, question: ExtensionQuestion.adding(store, as: downloaded.manifest))
  }

  func add(_ offer: ExtensionOffer) {
    guard item(offer.id) == nil else { return }

    added.append(AddedExtension(id: offer.id, name: offer.name))

    change(offer.id) { [self] id in
      try folder(of: id).useDownload()
      try await load(id)
    }
  }

  func turn(_ id: String, on: Bool) {
    set(id) { $0.isOn = on }
    change(id, as: apply)
  }

  func retry(_ id: String) { change(id, as: apply) }

  func allow(_ id: String, inTicketChats: Bool) {
    set(id) { $0.inTicketChats = inTicketChats }
    change(id, as: load)
  }

  func acceptUpdate(of id: String) {
    wantsMore[id] = nil

    change(id) { [self] id in
      try folder(of: id).useWaiting()
      try await load(id)
    }
  }

  func remove(_ id: String) {
    added.removeAll { $0.id == id }

    change(id) { [self] id in
      try await bridge.remove(id)
      folder(of: id).delete()
    }
  }

  private func set(_ id: String, _ change: (inout AddedExtension) -> Void) {
    guard let index = added.firstIndex(where: { $0.id == id }) else { return }

    change(&added[index])
  }

  private func change(_ id: String, as act: @escaping (String) async throws -> Void) {
    let before = changes

    work[id] = .running

    changes = Task {
      await before.value

      do {
        try await bridge.ready()
        try await act(id)
        work[id] = nil
      } catch {
        Log.browser.error("\(id, privacy: .public) didn't change: \(error, privacy: .public)")
        work[id] = .failed(StoreDownload.explain(error))
      }

      look(at: id)
    }
  }
}

struct ExtensionOffer: Identifiable, Equatable {
  let id: String
  let name: String
  let question: String
}
