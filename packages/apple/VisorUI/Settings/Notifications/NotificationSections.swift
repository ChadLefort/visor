import SwiftUI
import VisorKit

struct ReminderSection: View {
  @Environment(AppModel.self) private var app
  let store: SettingsStore

  var body: some View {
    Text("Reminders").cardTitle()

    SwipeCard(inset: 16) {
      LabeledContent("Default event reminder") {
        Picker("Default event reminder", selection: reminders.reminder) {
          ForEach(EventReminder.allCases, id: \.self) { Text($0.label).tag($0) }
        }
        .labelsHidden()
      }
      .cardRowSurface()

      Toggle("Event reminders", isOn: reminders.on(.eventNotifications)).cardRowSurface()
      Toggle("Todo reminders", isOn: reminders.on(.todoNotifications)).cardRowSurface()
    }

    Text(Reminders.footer).cardFooter()
  }

  private var reminders: Reminders { Reminders(app: app, store: store) }
}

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

struct PushDevicesSection: View {
  @Environment(AppModel.self) private var app
  let push: PushSettings
  let mine: String?
  let changed: (PushSettings) -> Void
  @State private var removing: PushDevice?

  var body: some View {
    Text("Devices").cardTitle()

    SwipeCard(inset: 16) {
      ForEach(push.devices) { device in
        HStack {
          VStack(alignment: .leading, spacing: 2) {
            Text(device.name)
            if let added = device.addedAt {
              Text("Added \(BotTime.text(added))").font(.footnote).foregroundStyle(Palette.muted)
            }
          }

          Spacer()

          if device.id == mine { Text("This iPhone").font(.footnote).foregroundStyle(Palette.accent) }
        }
        .cardRowSurface()
        .iconSwipeActions {
          Button("Remove", systemImage: "trash") { removing = device }.swipe(.destroy)
        }
        .contextMenu {
          Button("Remove", systemImage: "trash", role: .destructive) { removing = device }
        }
        .confirmationDialog(
          device.id == mine ? "Remove this iPhone?" : "Remove this device?", isPresented: $removing.presents(device),
          titleVisibility: .visible
        ) {
          Button("Remove", role: .destructive) { Task { await remove(device) } }
        } message: {
          Text(
            device.id == mine
              ? "It stops getting notifications until it signs in again." : "It stops getting notifications from Visor."
          )
        }
      }
    }

    if let footer { Text(footer).cardFooter() }
  }

  private var footer: String? { push.footer }

  private func remove(_ device: PushDevice) async {
    if let answer = await push.remove(device, app: app) { changed(answer) }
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
