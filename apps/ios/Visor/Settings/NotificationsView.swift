import SwiftUI
import UserNotifications
import VisorKit

struct NotificationsView: View {
  @Environment(AppModel.self) private var app
  let store: SettingsStore
  @State private var status: UNAuthorizationStatus = .notDetermined
  @State private var push = Resource<PushSettings>()
  @State private var switched: Bool?
  @Environment(\.openURL) private var openURL

  var body: some View {
    CardList {
      if let settings = push.value {
        SwipeCard(inset: 16) {
          Toggle(
            "iPhone notifications",
            isOn: Binding(get: { switched ?? (settings.apns == true) }, set: { setEnabled($0) })
          )
          .disabled(settings.apnsSwitch != .available || switched != nil)
          .cardRowSurface()
        }

        Text(Self.apnsNote(settings.apnsSwitch)).cardFooter()
      }

      if !RelayAttest.isSupported {
        unavailable(
          "Visor's Cloudflare Worker relay only sends to iPhones that pass Apple's App Attest check, and this one can't. Simulators and some older iPhones lack it."
        )
      } else if push.value?.apnsSwitch != .noRelay {
        SwipeCard(inset: 16) {
          LabeledContent(
            "Notifications", value: status == .authorized ? "On" : status == .denied ? "Off" : "Not asked yet"
          )
          .cardRowSurface()

          if status != .authorized, let settings = URL(string: UIApplication.openNotificationSettingsURLString) {
            Button("Turn on in iOS Settings") { openURL(settings) }.foregroundStyle(Palette.accent)
              .buttonStyle(CardRowStyle())
          }

          if let error = push.value?.error ?? push.problem {
            Text(error).font(.footnote).foregroundStyle(Palette.red).cardRowSurface()
          }
        }

        Text(
          "Approvals, blockers, questions and finished chats arrive with Approve, Reply and Stop, and Approve and Stop unlock the phone first. Visor skips the chat you're looking at."
        )
        .cardFooter()
      }

      ReminderSection(store: store)

      if let settings = push.value { PushDevicesSection(push: settings, changed: push.set) }
    }
    .pageTitle("Notifications")
    .task {
      status = await UNUserNotificationCenter.current().notificationSettings().authorizationStatus

      async let settings: Void = store.load(app.client)
      async let devices: Void = load()

      _ = await (settings, devices)
    }
    .mascotRefreshable { await load() }
  }

  private func load() async { await push.load(app.homeClient) { try await $0.pushSettings() } }

  private func setEnabled(_ on: Bool) {
    guard let client = app.homeClient else { return }

    switched = on

    Task {
      if let answer = await app.attempt(
        "Couldn't turn \(on ? "on" : "off") iPhone notifications", on: client, { try await $0.setPushEnabled(on) })
      {
        push.set(answer)
      }

      switched = nil
    }
  }

  private static func apnsNote(_ apnsSwitch: ApnsSwitch) -> String {
    switch apnsSwitch {
    case .noRelay: "Off on this Visor because it has no push relay."
    case .managed(let host): "Managed on \(host). Turn it on there."
    case .available:
      "Sends alerts and Live Activities to your iPhone through Visor's Cloudflare Worker relay and Apple. Alerts are encrypted for your phone, but the relay and Apple can read what a Live Activity shows: chat and ticket titles and run progress. The relay stores nothing, and Visor first hides what looks like a password, key or token."
    }
  }

  @ViewBuilder
  private func unavailable(_ why: String) -> some View {
    SwipeCard(inset: 16) { LabeledContent("Notifications", value: "Unavailable").cardRowSurface() }

    Text(why).cardFooter()
  }
}

struct ReminderSection: View {
  @Environment(AppModel.self) private var app
  let store: SettingsStore

  var body: some View {
    Text("Reminders").cardTitle()

    SwipeCard(inset: 16) {
      LabeledContent("Default event reminder") {
        Picker(
          "Default event reminder",
          selection: Binding(
            get: { store.value(.eventReminder)?.string.flatMap(EventReminder.init) ?? .standard },
            set: { reminder in
              Task { await store.save(app.client, now: [.eventReminder: .string(reminder.rawValue)]) }
            }
          )
        ) {
          ForEach(EventReminder.allCases, id: \.self) { Text($0.label).tag($0) }
        }
        .labelsHidden()
      }
      .cardRowSurface()

      toggle("Event reminders", .eventNotifications).cardRowSurface()
      toggle("Todo reminders", .todoNotifications).cardRowSurface()
    }

    Text(
      "The default is for events without their own. Reminders come before calendar events and when todos come due, and Needs you still lists both."
    )
    .cardFooter()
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

  private var mine: String? { Notifications.listedDevice }

  private var footer: String? {
    if let forward = push.forward.flatMap(URL.init(string:))?.host() {
      return "This Visor sends its notifications through \(forward), which lists the devices."
    }

    return push.devices.isEmpty ? "No devices get notifications yet." : nil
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
