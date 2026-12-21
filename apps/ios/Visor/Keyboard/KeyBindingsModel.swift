import SwiftUI
import VisorKit

@MainActor
@Observable
final class KeyBindingsModel {
  private(set) var bindings = KeyBindings(nil)
  private var saved = KeyBindings(nil)
  private var saving = 0
  private var queue: Task<Void, Never>?

  func follow(_ dashboard: KeyBindings) {
    saved = dashboard

    if saving == 0 { bindings = dashboard }
  }

  func change(app: AppModel, _ edit: @escaping @Sendable (KeyBindings) -> KeyBindings) {
    let client: VisorClient

    do {
      client = try app.ownClient()
    } catch {
      app.failure = "Couldn't save the keys: \(error.localizedDescription)"

      return
    }

    bindings = edit(bindings)
    saving += 1

    let previous = queue

    queue = Task {
      await previous?.value

      do {
        saved = try await client.saveKeybindings(edit(saved))
      } catch {
        app.failure = "Couldn't save the keys: \(error.localizedDescription)"
      }

      saving -= 1

      guard saving == 0 else { return }

      bindings = saved
      await app.live.refresh()
    }
  }
}
