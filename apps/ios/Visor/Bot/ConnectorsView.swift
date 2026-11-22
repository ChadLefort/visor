import SwiftUI
import VisorKit

/// The services Visor talks to that the phone can see: Home Assistant to set up, Discord to check on.
struct ConnectorsView: View {
  @Environment(AppModel.self) private var app

  var body: some View {
    List {
      Section {
        NavigationLink {
          HomeAssistantView()
        } label: {
          LabeledContent("Home Assistant", value: ConnectorState.text(app.dashboard?.homeAssistant?.connected))
        }
      } footer: {
        Text("Visor can see and control your home in chats without a project, on Discord and in crons.")
      }
      .listRowBackground(Palette.panel)

      DiscordSection(status: app.dashboard?.discord)
    }
    .listScreen()
    .navigationTitle("Connectors")
  }
}

/// Discord as the dashboard reports it. Setting it up stays on the desktop.
struct DiscordSection: View {
  let status: DiscordStatus?

  var body: some View {
    Section {
      LabeledContent(
        "Status",
        value: ConnectorState.text(status?.connected, as: status?.bot.map { "Connected as \($0)" } ?? "Connected"))

      if let status {
        LabeledContent("Home channel", value: status.home == true ? "Set" : "Not set")
      }

      if let error = status?.error { Text(error).font(.footnote).foregroundStyle(Palette.red) }
    } header: {
      Text("Discord")
    } footer: {
      Text("Crons and the heartbeat post to Discord. Set it up in Visor's Connectors on the desktop.")
    }
    .listRowBackground(Palette.panel)
  }
}
