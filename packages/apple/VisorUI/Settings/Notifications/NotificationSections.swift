import SwiftUI
import VisorKit

struct Reminders {
  static let footer = "The default applies to events without their own."

  let app: AppModel
  let store: SettingsStore

  var reminder: Binding<EventReminder> {
    Binding(
      get: { store.value(.eventReminder)?.string.flatMap(EventReminder.init) ?? .standard },
      set: { reminder in Task { await store.save(app.queries, now: [.eventReminder: .string(reminder.rawValue)]) } }
    )
  }

  func on(_ key: SettingKey) -> Binding<Bool> {
    Binding(
      get: { store.value(key)?.bool != false },
      set: { on in
        Task { await store.save(app.queries, now: on ? [:] : [key: .bool(false)], remove: on ? [key] : []) }
      }
    )
  }
}

extension PushSettings {
  var footer: String? {
    if let forward = forward.flatMap(URL.init(string:))?.host() {
      return "This Visor sends its notifications through \(forward), which lists the devices."
    }

    return devices.isEmpty ? "No devices get notifications yet." : nil
  }

  func remove(_ device: PushDevice, app: AppModel) async -> PushSettings? {
    guard let client = app.homeClient else { return nil }

    return await app.attempt("Couldn't remove the device", on: client) { try await $0.removePushDevice(device.id) }
  }
}
