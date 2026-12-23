import Foundation
import VisorKit

final class Presence {
  private let page = "ios-" + UUID().uuidString.lowercased().prefix(18)
  private(set) var shown: OnScreen?
  private var told: (key: String, client: VisorClient)?
  private var away = false

  func show(_ screen: OnScreen, as key: String, on client: VisorClient?) {
    shown = screen
    told = client.map { (key, $0) }
    if !away { Notifications.tell(client) { [page] in try await $0.present(key, page: page) } }
  }

  func report(_ screen: OnScreen, as key: String, on client: VisorClient?) async -> Duration? {
    shown = screen
    told = client.map { (key, $0) }

    guard !away else { return nil }

    let every = try? await client?.present(key, page: page)

    if let client, away || told?.key != key {
      let current = away ? nil : told.flatMap { $0.client === client ? $0.key : nil }

      Notifications.tell(client) { [page] in try await $0.present(current, page: page) }
    }

    return every
  }

  // oxlint-disable-next-line visor/comments -- the server drops presence that stops reporting
  /// The server forgets a page that stops saying what it shows, so this reports what `showing` gives
  /// until cancelled, as often as the server asks. A nil skips that report.
  func follow(_ showing: () -> (screen: OnScreen, key: String, client: VisorClient?)?) async {
    var every = VisorClient.presenceEvery

    while !Task.isCancelled {
      if let now = showing() { every = await report(now.screen, as: now.key, on: now.client) ?? every }
      try? await Task.sleep(for: every)
    }
  }

  func leave(_ screen: OnScreen, on client: VisorClient?) {
    if shown == screen {
      shown = nil
      told = nil
    } else if let told, told.client === client {
      return
    }

    Notifications.tell(client) { [page] in try await $0.present(nil, page: page) }
  }

  // oxlint-disable-next-line visor/comments -- how the server counts a closed app
  // The server counts a closed app as looking for up to two missed reports, taking what finished as seen.
  func background() {
    away = true
    if let told { Notifications.tell(told.client) { [page] in try await $0.present(nil, page: page) } }
  }

  func foreground() {
    away = false
    if let told { Notifications.tell(told.client) { [page, key = told.key] in try await $0.present(key, page: page) } }
  }
}
