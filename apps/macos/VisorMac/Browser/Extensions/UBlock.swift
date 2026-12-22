import Foundation
import Observation
import VisorKit

@Observable
final class UBlock {
  static let shared = UBlock()

  private(set) var sites: UBlockSites?

  private init() {}

  func follow(isOn: Bool) async throws {
    if isOn { try await ask(try UBlockRules.start()) } else { sites = nil }
  }

  func turn(_ host: String, on: Bool) async throws {
    try await ask(try UBlockRules.turn(host, on: on))
  }

  private func ask(_ script: String) async throws {
    let page = "chrome-extension://\(StoreExtension.ublock)/web_accessible_resources/noop.html"

    sites = try JSONDecoder().decode(UBlockSites.self, from: try await ExtensionPage.run(script, at: page))
  }
}
