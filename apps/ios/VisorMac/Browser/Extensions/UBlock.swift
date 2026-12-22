import Foundation
import Observation
import VisorKit
import os

@Observable
final class UBlock {
  static let shared = UBlock()

  private(set) var sites: UBlockSites?
  @ObservationIgnored private var page: String?

  private init() {}

  func start(in folder: URL) {
    Task {
      do {
        page = "chrome-extension://\(try ExtensionFolder.id(of: folder))/web_accessible_resources/noop.html"
        try await ask(try UBlockRules.start())
      } catch {
        Log.browser.error("uBlock Origin Lite didn't take Visor's settings: \(error, privacy: .public)")
        BrowserExtensions.shared.didNotStart(.ublock)
      }
    }
  }

  func turn(_ host: String, on: Bool) async throws {
    try await ask(try UBlockRules.turn(host, on: on))
  }

  private func ask(_ script: String) async throws {
    guard let page else { throw CDPError.unavailable }

    sites = try JSONDecoder().decode(UBlockSites.self, from: try await ExtensionPage.run(script, at: page))
  }
}
