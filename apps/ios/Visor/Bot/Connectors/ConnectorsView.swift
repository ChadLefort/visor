import SwiftUI
import VisorKit

struct ConnectorsView: View {
  var body: some View {
    SettingsList {
      Section {
        HomeAssistantRow()
      } footer: {
        Text("Visor can control your home in chats without a project.")
      }
      .listRowBackground(Palette.panel)

      Section {
        NavigationLink {
          BeszelView().toolbarTitleDisplayMode(.inline).ignoresOtherPanesKeyboard()
        } label: {
          Text("Beszel")
        }
      }
      .listRowBackground(Palette.panel)

      DiscordSection()

      Section { JiraRow() }.listRowBackground(Palette.panel)

      Section {
        ForEach([Connector.google, .immich, .vault]) { ConnectorStatusRow(connector: $0) }
      } footer: {
        Text("Set these up on the desktop.")
      }
      .listRowBackground(Palette.panel)
    }
    .paneTitle("Connectors")
  }
}

private struct ConnectorStatusRow: View {
  @Environment(AppModel.self) private var app
  let connector: Connector
  @State private var read = Resource<Connector.Settings>()

  var body: some View {
    VStack(alignment: .leading, spacing: 4) {
      LabeledContent(connector.name) { ConnectionText(text: state?.text, problem: read.problem) }

      if let fact = state?.fact { Text(fact).font(.footnote).foregroundStyle(Palette.muted) }

      if let problem = state?.problem ?? read.problem {
        Text(problem).font(.footnote).foregroundStyle(Palette.red)
      }
    }
    .task { await read.load(app.client) { try await $0.settings(of: connector) } }
  }

  private var state: Connector.State? { read.value.map(Connector.state) }
}

private struct HomeAssistantRow: View {
  @Environment(AppModel.self) private var app
  @State private var read = Resource<HomeAssistant>()

  var body: some View {
    NavigationLink {
      HomeAssistantView().toolbarTitleDisplayMode(.inline).ignoresOtherPanesKeyboard()
    } label: {
      LabeledContent("Home Assistant") { ConnectionText(text: read.value?.connection.text, problem: read.problem) }
    }
    .task { await read.load(app.client) { try await $0.homeAssistant() } }
  }
}

private struct DiscordSection: View {
  @Environment(AppModel.self) private var app
  @State private var read = Resource<DiscordSettings>()

  var body: some View {
    Section {
      LabeledContent("Status") { ConnectionText(text: read.value?.connection.text, problem: read.problem) }

      if let saved = read.value, saved.tokenSet {
        LabeledContent("Home channel", value: saved.homeChannel == nil ? "Not set" : "Set")
      }

      if let error = read.value?.status?.error ?? read.problem {
        Text(error).font(.footnote).foregroundStyle(Palette.red)
      }
    } header: {
      Text("Discord")
    } footer: {
      Text("Set it up on the desktop.")
    }
    .listRowBackground(Palette.panel)
    .task { await read.load(app.client) { try await $0.discord() } }
  }
}

private struct JiraRow: View {
  @Environment(AppModel.self) private var app

  private var connection: Cached<JiraConnection> { app.queries[JiraService.connection] }

  var body: some View {
    NavigationLink {
      JiraConnectionView().toolbarTitleDisplayMode(.inline).ignoresOtherPanesKeyboard()
    } label: {
      LabeledContent("Jira") { ConnectionText(text: connection.value?.text, problem: connection.problem) }
    }
    .task { await connection.load() }
  }
}

private struct ConnectionText: View {
  let text: String?
  let problem: String?

  var body: some View {
    if let text {
      Text(text)
    } else if problem != nil {
      Text("Can't read it")
    } else {
      LoadingRing()
    }
  }
}
