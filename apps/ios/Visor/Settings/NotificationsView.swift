import SwiftUI
import UserNotifications
import VisorKit

struct NotificationsView: View {
  @Environment(AppModel.self) private var app
  let store: SettingsStore
  @State private var status: UNAuthorizationStatus = .notDetermined
  @State private var push = Resource<PushSettings>()
  @Environment(\.openURL) private var openURL

  var body: some View {
    List {
      if !RelayAttest.isSupported {
        unavailable(
          "Visor's Cloudflare Worker relay only sends to iPhones that pass Apple's App Attest check, and this one can't. Simulators and some older iPhones lack it."
        )
      } else if let settings = push.value, settings.relayUrl == nil {
        unavailable(
          "This Visor has iPhone notifications turned off. Turn them on under Settings > Notifications on the web.")
      } else {
        Section {
          LabeledContent(
            "Notifications", value: status == .authorized ? "On" : status == .denied ? "Off" : "Not asked yet")

          if status != .authorized, let settings = URL(string: UIApplication.openNotificationSettingsURLString) {
            Button("Turn on in iOS Settings") { openURL(settings) }
          }

          if let error = push.value?.error ?? push.problem { Text(error).font(.footnote).foregroundStyle(Palette.red) }
        } footer: {
          Text(
            "Approvals, blockers, questions and finished chats arrive with Approve, Reply and Stop, and Approve and Stop unlock the phone first. Visor skips the chat you're looking at."
          )
        }
        .listRowBackground(Palette.panel)
      }

      ReminderSection(store: store)

      if let settings = push.value { PushDevicesSection(push: settings, changed: push.set) }
    }
    .listScreen()
    .pageTitle("Notifications")
    .task {
      status = await UNUserNotificationCenter.current().notificationSettings().authorizationStatus

      async let settings: Void = store.load(app.client)
      async let devices: Void = load()

      _ = await (settings, devices)
    }
    .refreshable { await load() }
  }

  private func load() async { await push.load(app.homeClient) { try await $0.pushSettings() } }

  private func unavailable(_ why: String) -> some View {
    Section {
      LabeledContent("Notifications", value: "Unavailable")
    } footer: {
      Text(why)
    }
    .listRowBackground(Palette.panel)
  }
}

struct ReminderSection: View {
  @Environment(AppModel.self) private var app
  let store: SettingsStore

  private static let reminders: [(id: String, label: String)] = [
    ("none", "None"), ("start", "At start"), ("5m", "5 min before"), ("10m", "10 min before"), ("15m", "15 min before"),
    ("30m", "30 min before"), ("1h", "1 hour before"), ("2h", "2 hours before"), ("1d", "1 day before"),
  ]

  var body: some View {
    Section {
      Picker(
        "Default event reminder",
        selection: Binding(
          get: { store.value(.eventReminder)?.string ?? "15m" },
          set: { reminder in Task { await store.save(app.client, now: [.eventReminder: .string(reminder)]) } }
        )
      ) {
        ForEach(Self.reminders, id: \.id) { reminder in
          Text(reminder.label).tag(reminder.id)
        }
      }

      toggle("Event reminders", .eventNotifications)
      toggle("Todo reminders", .todoNotifications)
    } header: {
      Text("Reminders")
    } footer: {
      Text(
        "The default is for events without their own. Reminders come before calendar events and when todos come due, and Needs you still lists both."
      )
    }
    .listRowBackground(Palette.panel)
  }

  private func toggle(_ title: String, _ key: SettingKey) -> some View {
    Toggle(
      title,
      isOn: Binding(
        get: { store.value(key)?.bool != false },
        set: { on in
          Task { await store.save(app.client, now: on ? [:] : [key: .bool(false)], remove: on ? [key] : []) }
        }
      ))
  }
}

struct PushDevicesSection: View {
  @Environment(AppModel.self) private var app
  let push: PushSettings
  let changed: (PushSettings) -> Void
  @State private var removing: PushDevice?

  var body: some View {
    Section {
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
        .swipeActions {
          Button("Remove", systemImage: "trash", role: .destructive) { removing = device }
        }
        .contextMenu {
          Button("Remove", systemImage: "trash", role: .destructive) { removing = device }
        }
      }
    } header: {
      Text("Devices")
    } footer: {
      Text(footer)
    }
    .listRowBackground(Palette.panel)
    .confirmationDialog(
      removing?.id == mine ? "Remove this iPhone?" : "Remove this device?",
      isPresented: Binding(get: { removing != nil }, set: { if !$0 { removing = nil } }),
      titleVisibility: .visible, presenting: removing
    ) { device in
      Button("Remove", role: .destructive) { Task { await remove(device) } }
    } message: { device in
      Text(
        device.id == mine
          ? "It stops getting notifications until it signs in again." : "It stops getting notifications from Visor.")
    }
  }

  private var mine: String? { Notifications.listedDevice }

  private var footer: String {
    if let forward = push.forward.flatMap(URL.init(string:))?.host() {
      return "This Visor sends its notifications through \(forward), which lists the devices."
    }

    return push.devices.isEmpty ? "No devices get notifications yet." : "Swipe a device to remove it."
  }

  private func remove(_ device: PushDevice) async {
    guard let client = app.homeClient else { return }

    if let answer = await app.attempt(
      "Couldn't remove the device", on: client, { try await $0.removePushDevice(device.id) })
    {
      changed(answer)
    }
  }
}
