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
  @Environment(\.scenePhase) private var scenePhase

  var body: some View {
    CardList {
      if let settings = push.value {
        SwipeCard(inset: 16) {
          Toggle(
            "iPhone notifications",
            isOn: Binding(get: { switched ?? settings.apns }, set: { setEnabled($0) })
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
      }

      ReminderSection(store: store)

      if let settings = push.value {
        PushDevicesSection(push: settings, mine: Notifications.listedDevice, changed: push.set)
      }
    }
    .pageTitle("Notifications")
    .task(id: scenePhase) {
      status = await UNUserNotificationCenter.current().notificationSettings().authorizationStatus
    }
    .task {
      async let settings: Void = store.load(app.queries)
      async let devices: Void = load()

      _ = await (settings, devices)
    }
    .ringRefreshable { await load() }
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
      "Alerts are encrypted, but the relay and Apple can read Live Activity titles and progress."
    }
  }

  @ViewBuilder
  private func unavailable(_ why: String) -> some View {
    SwipeCard(inset: 16) { LabeledContent("Notifications", value: "Unavailable").cardRowSurface() }

    Text(why).cardFooter()
  }
}
