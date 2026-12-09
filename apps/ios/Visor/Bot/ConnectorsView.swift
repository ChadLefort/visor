import SwiftUI
import VisorKit

struct ConnectorsView: View {
  var body: some View {
    List {
      Section {
        HomeAssistantRow()
      } footer: {
        Text("Visor can see and control your home in chats without a project, on Discord and in crons.")
      }
      .listRowBackground(Palette.panel)

      Section {
        NavigationLink {
          BeszelView().toolbarTitleDisplayMode(.inline)
        } label: {
          Text("Beszel")
        }
      } footer: {
        Text("Visor reads your servers from Beszel for Servers, Home and Needs you.")
      }
      .listRowBackground(Palette.panel)

      DiscordSection()

      JiraSection()

      Section {
        ForEach(Connector.allCases) { ConnectorStatusRow(connector: $0) }
      } footer: {
        Text("Set these up in Visor's Connectors on the desktop.")
      }
      .listRowBackground(Palette.panel)
    }
    .listScreen()
    .pageTitle("Connectors")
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
      HomeAssistantView().toolbarTitleDisplayMode(.inline)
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
      Text("Crons and the heartbeat post to Discord. Set it up in Visor's Connectors on the desktop.")
    }
    .listRowBackground(Palette.panel)
    .task { await read.load(app.client) { try await $0.discord() } }
  }
}

private struct JiraSection: View {
  @Environment(AppModel.self) private var app
  @State private var read = Resource<JiraConnection>()

  var body: some View {
    Section {
      LabeledContent("Status") { ConnectionText(text: read.value?.text, problem: read.problem) }

      if let host = read.value?.host { LabeledContent("Site", value: host) }

      if let account = read.value?.account {
        VStack(alignment: .leading, spacing: 4) {
          LabeledContent("Account", value: account.name)

          if let email = account.email { Text(email).font(.footnote).foregroundStyle(Palette.muted) }
        }
      }

      if let error = read.value?.error ?? read.problem {
        Text(error).font(.footnote).foregroundStyle(Palette.red)
      }
    } header: {
      Text("Jira")
    } footer: {
      Text("The Jira board reads through this connection. Set it up with the jira CLI and JIRA_API_TOKEN on the Mac.")
    }
    .listRowBackground(Palette.panel)
    .task { await read.load(app.client) { try await $0.jiraConnection() } }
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
      ProgressView()
    }
  }
}
