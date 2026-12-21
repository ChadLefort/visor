import AppKit
import SwiftUI
import UserNotifications
import VisorKit

struct NotificationsView: View {
  @Environment(AppModel.self) private var app
  let store: SettingsStore
  @State private var push = Resource<PushSettings>()
  @State private var alerts: UNAuthorizationStatus?
  @State private var removing: PushDevice?

  var body: some View {
    let reminders = Reminders(app: app, store: store)

    SettingsList {
      Section {
        LabeledContent("Alerts") {
          HStack(spacing: Space.sm) {
            Text(alertsWords).foregroundStyle(Palette.muted)

            if alerts == .notDetermined {
              Button("Allow Alerts") {
                Task {
                  await Notifications.requestPermission()
                  alerts = await UNUserNotificationCenter.current().notificationSettings().authorizationStatus
                }
              }
              .buttonStyle(BoardButtonStyle())
            }

            if alerts == .denied, let url = SystemAlerts.settings {
              Button("Open System Settings") { NSWorkspace.shared.open(url) }.buttonStyle(BoardButtonStyle())
            }
          }
        }
      } header: {
        Text("This Mac")
      } footer: {
        Text("This Mac tells you when something new needs you, and clears it once it's answered anywhere.")
      }
      .listRowBackground(Palette.panel)

      Section {
        LabeledContent {
          BoardPicker(
            title: "Default event reminder", selection: reminders.reminder,
            choices: EventReminder.allCases.map { ($0, $0.label) })
        } label: {
          Text("Default event reminder")
          Text("For events without their own. All-day events show the morning of unless they have one.")
        }

        Toggle(isOn: reminders.on(.eventNotifications)) {
          Text("Event reminders")
          Text("Notify before calendar events, from Visor and Home Assistant.")
        }

        Toggle(isOn: reminders.on(.todoNotifications)) {
          Text("Todo reminders")
          Text("Notify when a todo comes due. Needs you still lists both.")
        }
      } header: {
        Text("Reminders")
      } footer: {
        Text(Reminders.footer)
      }
      .listRowBackground(Palette.panel)

      if let settings = push.value {
        iPhone(settings)
        devices(settings)
      }
    }
    .confirmationDialog(
      "Remove this device?", isPresented: Binding(get: { removing != nil }, set: { if !$0 { removing = nil } }),
      titleVisibility: .visible, presenting: removing
    ) { device in
      Button("Remove", role: .destructive) {
        guard let settings = push.value else { return }

        Task { if let left = await settings.remove(device, app: app) { push.set(left) } }
      }
    } message: { _ in
      Text("It stops getting notifications from Visor.")
    }
    .task {
      async let settings: Void = store.load(app.queries)
      async let devices: Void = push.load(app.homeClient) { try await $0.pushSettings() }

      _ = await (settings, devices)
    }
    .task { alerts = await UNUserNotificationCenter.current().notificationSettings().authorizationStatus }
  }

  private var alertsWords: String {
    switch alerts {
    case .authorized, .provisional: "On"
    case .denied: "Off in System Settings"
    case nil: ""
    default: "Not asked yet"
    }
  }

  private func iPhone(_ settings: PushSettings) -> some View {
    Section {
      Toggle(isOn: Binding(get: { settings.apns == true }, set: { on in setIPhone(on) })) {
        Text("iPhone notifications")
        Text(iPhoneNote(settings))
      }
      .disabled(settings.apnsSwitch != .available)
    }
    .listRowBackground(Palette.panel)
  }

  private func iPhoneNote(_ settings: PushSettings) -> String {
    switch settings.apnsSwitch {
    case .noRelay: "Off on this Visor because it has no push relay."
    case .managed(let host): "Managed on \(host). Turn it on there."
    case .available:
      "Sends alerts and Live Activities to your iPhone through Visor's relay and Apple. Alerts are encrypted for your phone; a Live Activity shows chat and ticket titles and run progress."
    }
  }

  private func setIPhone(_ on: Bool) {
    guard let client = app.homeClient else { return }

    Task {
      if let next = await app.attempt(
        "Couldn't change iPhone notifications", on: client, { try await $0.setPushEnabled(on) })
      {
        push.set(next)
      }
    }
  }

  private func devices(_ settings: PushSettings) -> some View {
    Section {
      ForEach(settings.devices) { device in
        HStack(spacing: Space.sm) {
          VStack(alignment: .leading, spacing: 2) {
            Text(device.name)

            if let added = device.addedAt {
              Text("Added \(BotTime.text(added))").font(.system(size: 12)).foregroundStyle(Palette.muted)
            }
          }

          Spacer(minLength: Space.md)

          Button("Remove") { removing = device }.buttonStyle(.borderless).foregroundStyle(Palette.red)
        }
        .padding(.vertical, Space.xxs)
      }
    } header: {
      Text("Devices")
    } footer: {
      if let footer = settings.footer { Text(footer) }
    }
    .listRowBackground(Palette.panel)
  }
}
