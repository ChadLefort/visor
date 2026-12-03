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

    // oxlint-disable-next-line visor/comments
    // The app can go to the background, or move on, while this report is out; it lands after
    // what was said since, so the server hears again what's true now.
    if let client, away || told?.key != key {
      let current = away ? nil : told.flatMap { $0.client === client ? $0.key : nil }

      Notifications.tell(client) { [page] in try await $0.present(current, page: page) }
    }

    return every
  }

  func leave(_ screen: OnScreen, on client: VisorClient?) {
    if shown == screen {
      shown = nil
      told = nil
    }

    Notifications.tell(client) { [page] in try await $0.present(nil, page: page) }
  }

  // oxlint-disable-next-line visor/comments
  // The server would count a closed app as looking for up to two missed reports, and take what
  // finished meanwhile as seen.
  func background() {
    away = true
    if let told { Notifications.tell(told.client) { [page] in try await $0.present(nil, page: page) } }
  }

  func foreground() {
    away = false
    if let told { Notifications.tell(told.client) { [page, key = told.key] in try await $0.present(key, page: page) } }
  }
}
