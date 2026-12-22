import Foundation
import VisorKit

enum StoreDownload {
  enum Problem: LocalizedError {
    case missing
    case refused(Int)

    var errorDescription: String? {
      switch self {
      case .missing: "The Chrome Web Store has no version of it for Visor's browser."
      case .refused(let status): "The Chrome Web Store answered \(status)."
      }
    }
  }

  static func release(of id: String) async throws -> StoreRelease {
    guard let release = try await releases(of: [id]).first else { throw Problem.missing }

    return release
  }

  static func releases(of ids: [String]) async throws -> [StoreRelease] {
    let chromium = try await ExtensionBridge.shared.chromiumVersion()

    guard let question = StoreRelease.question(about: ids, chromium: chromium) else { throw URLError(.badURL) }

    return StoreRelease.read(try await data(from: question))
  }

  @discardableResult
  static func fetch(_ release: StoreRelease, into folder: ExtensionFolder) async throws -> ExtensionManifest {
    let package = try StorePackage(try await data(from: release.address), of: release.id)

    return try await folder.unpack(package, with: unpack)
  }

  static func explain(_ error: any Error) -> String {
    switch error as? StorePackage.Damage {
    case .signature: "The download isn't signed by its maker and the Chrome Web Store, so it wasn't used."
    case .otherExtension: "The Chrome Web Store sent another extension, so it wasn't used."
    case .format: "The download couldn't be unpacked."
    case nil: error.localizedDescription
    }
  }

  private static func data(from address: URL) async throws -> Data {
    var request = URLRequest(url: address)

    // oxlint-disable-next-line visor/comments -- URLSession fills these in from the Mac
    // Without these, URLSession sends this Mac's languages and system version.
    request.setValue("Visor", forHTTPHeaderField: "User-Agent")
    request.setValue("en", forHTTPHeaderField: "Accept-Language")

    let (data, response) = try await URLSession(configuration: .ephemeral).data(for: request)
    let status = (response as? HTTPURLResponse)?.statusCode ?? 0

    guard status == 200 else { throw Problem.refused(status) }

    return data
  }

  private static func unpack(_ archive: URL, into folder: URL) async throws {
    let done = try await LocalBackendProcess.run(
      executable: URL(filePath: "/usr/bin/ditto"), arguments: ["-x", "-k", archive.path, folder.path],
      workingDirectory: folder, environment: [:])

    guard done.exitCode == 0 else { throw StorePackage.Damage.format }
  }
}
