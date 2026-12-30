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

      Toggle("Event reminders", isOn: store.flag(.eventNotifications, or: true)).cardRowSurface()
      Toggle("Todo reminders", isOn: store.flag(.todoNotifications, or: true)).cardRowSurface()
    }

    Text(Reminders.footer).cardFooter()
  }

  private var reminders: Reminders { Reminders(app: app, store: store) }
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
