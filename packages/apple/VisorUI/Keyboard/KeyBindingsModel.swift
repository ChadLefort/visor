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

  enum AddedMapping {
    case refused(String)
    case takesOver(String)
    case added
  }

  func takeover(_ mapping: VimMapping) -> String? {
    let actions = bindings.leaderKeysTaken(by: mapping)

    guard !actions.isEmpty else { return nil }

    let described = actions.map { action in
      let label = bindings.keys(action).first.map(KeyAction.label) ?? ""

      return label.isEmpty ? action.label : "\(label), \(action.label)"
    }

    return "Takes over \(described.joined(separator: "; "))."
  }

  /// A mapping that takes over a shortcut is added only once its warning, `seen`, was shown.
  func add(_ mapping: VimMapping, seen: String?, app: AppModel) -> AddedMapping {
    switch VimMappingValidator.check(mapping) {
    case .problem(let message): return .refused(message)
    case .valid(let checked):
      if let warning = takeover(checked), warning != seen { return .takesOver(warning) }

      change(app: app) { $0.setting(vimMappings: $0.vimMappings.filter { $0.id != checked.id } + [checked]) }

      return .added
    }
  }

  func remove(_ mapping: VimMapping, app: AppModel) {
    change(app: app) { $0.setting(vimMappings: $0.vimMappings.filter { $0.id != mapping.id }) }
  }
}
