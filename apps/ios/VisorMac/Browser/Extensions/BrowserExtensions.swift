import Foundation
import Observation
import VisorKit
import os

@Observable
final class BrowserExtensions {
  static let shared = BrowserExtensions()

  enum Download: Equatable {
    case running
    case failed(String)
  }

  private struct Refused: LocalizedError {
    let status: Int

    var errorDescription: String? { "The download server answered \(status)." }
  }

  private(set) var downloads: [ChromiumExtension.ID: Download] = [:]
  private var chosen: [ChromiumExtension.ID: Bool] = [:]
  private var started: [ChromiumExtension.ID: URL]?

  private init() {
    for item in ChromiumExtension.all {
      chosen[item.id] = UserDefaults.standard.object(forKey: Self.key(item.id)) as? Bool
    }
  }

  func isOn(_ item: ChromiumExtension) -> Bool { chosen[item.id] ?? item.onByDefault }

  func turn(_ item: ChromiumExtension, on: Bool) {
    chosen[item.id] = on
    UserDefaults.standard.set(on, forKey: Self.key(item.id))

    if on { fetch(item) }
  }

  func waitsForRelaunch(_ item: ChromiumExtension) -> Bool {
    guard let started, downloads[item.id] == nil else { return false }

    return (started[item.id] != nil) != isOn(item)
  }

  func fetchMissing() {
    for item in ChromiumExtension.all where isOn(item) { fetch(item) }
  }

  func fetch(_ item: ChromiumExtension) {
    let folder = Self.folder(item)

    guard downloads[item.id] != .running, !folder.isReady else { return }

    downloads[item.id] = .running

    Task {
      do {
        let archive = try item.archive(from: try await Self.download(item.address))

        try await folder.add(archive, unpack: Self.unpack)
        downloads[item.id] = nil
      } catch {
        Log.browser.error("\(item.id.rawValue, privacy: .public) didn't download: \(error, privacy: .public)")
        downloads[item.id] = .failed(Self.explain(error))
      }
    }
  }

  func origin(of item: ChromiumExtension) throws -> String? {
    try started?[item.id].map { "chrome-extension://\(try ExtensionFolder.id(of: $0))" }
  }

  func check(_ item: ChromiumExtension) {
    Task {
      do {
        guard let origin = try origin(of: item) else { return }

        _ = try await ExtensionPage.run("chrome.runtime.id", at: "\(origin)/manifest.json")
      } catch {
        Log.browser.error("\(item.id.rawValue, privacy: .public) didn't start: \(error, privacy: .public)")
        didNotStart(item)
      }
    }
  }

  func didNotStart(_ item: ChromiumExtension) {
    Self.folder(item).distrust()
    started?[item.id] = nil
    downloads[item.id] = .failed("The browser couldn't start it. Try again to download a new copy.")
  }

  func foldersAtStart() -> [ChromiumExtension.ID: URL] {
    var folders: [ChromiumExtension.ID: URL] = [:]

    for item in ChromiumExtension.all where isOn(item) { folders[item.id] = try? Self.folder(item).folderAtStart() }

    started = folders

    return folders
  }

  private static func key(_ id: ChromiumExtension.ID) -> String { "browser.extension.\(id.rawValue)" }

  private static func folder(_ item: ChromiumExtension) -> ExtensionFolder {
    let support = URL.applicationSupportDirectory
      .appending(path: Bundle.main.bundleIdentifier ?? "com.visor.ios.mac", directoryHint: .isDirectory)
      .appending(path: "browser-extensions", directoryHint: .isDirectory)

    return ExtensionFolder(for: item, in: support)
  }

  private static func explain(_ error: any Error) -> String {
    switch error {
    case ChromiumExtension.Damage.checksum: "The download didn't match the release Visor trusts, so it wasn't used."
    case ChromiumExtension.Damage.archive: "The download couldn't be unpacked."
    default: error.localizedDescription
    }
  }

  private static func download(_ address: String) async throws -> Data {
    guard let url = URL(string: address) else { throw URLError(.badURL) }

    var request = URLRequest(url: url)

    // oxlint-disable-next-line visor/comments -- URLSession fills these in from the Mac
    // Without these, URLSession sends this Mac's languages and system version.
    request.setValue("Visor", forHTTPHeaderField: "User-Agent")
    request.setValue("en", forHTTPHeaderField: "Accept-Language")

    let (data, response) = try await URLSession(configuration: .ephemeral).data(for: request)
    let status = (response as? HTTPURLResponse)?.statusCode ?? 0

    guard status == 200 else { throw Refused(status: status) }

    return data
  }

  private static func unpack(_ archive: URL, into folder: URL) async throws {
    let done = try await LocalBackendProcess.run(
      executable: URL(filePath: "/usr/bin/ditto"), arguments: ["-x", "-k", archive.path, folder.path],
      workingDirectory: folder, environment: [:])

    guard done.exitCode == 0 else { throw ChromiumExtension.Damage.archive }
  }
}
