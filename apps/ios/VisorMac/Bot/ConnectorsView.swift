import SwiftUI
import VisorKit

struct ConnectorsView: View {
  @State private var opened: Opened?

  var body: some View {
    SettingsList {
      HomeAssistantSection { opened = .homeAssistant }
      BeszelSection { opened = .beszel }
      JiraSection()

      Section {
        ForEach(Connector.allCases) { ConnectorStatusRow(connector: $0) }
      } header: {
        Text("More services")
      } footer: {
        Text("Set these up in Visor's web app.")
      }

      DiscordSection()
    }
    .navigationDestination(item: $opened) { page in
      switch page {
      case .homeAssistant: HomeAssistantView()
      case .beszel: BeszelView()
      }
    }
  }

  enum Opened: Hashable {
    case homeAssistant, beszel
  }
}

private struct ServiceTitle: View {
  let name: String
  let mark: String

  var body: some View {
    HStack(spacing: Space.sm) {
      Image(mark).resizable().scaledToFit().frame(width: 20, height: 20).foregroundStyle(Palette.text)
        .accessibilityHidden(true)
      Text(name)
    }
  }
}

private struct OpenRow: View {
  let title: String
  let detail: String
  let connection: String?
  let problem: String?
  let open: () -> Void

  var body: some View {
    Button(action: open) {
      LabeledContent {
        HStack(spacing: Space.sm) {
          ConnectionText(text: connection, problem: problem)
          Image(systemName: "chevron.right").font(.system(size: 11, weight: .semibold)).foregroundStyle(Palette.dim)
        }
      } label: {
        Text(title)
        Text(detail)
      }
      .contentShape(.rect)
    }
    .buttonStyle(.plain)
  }
}

private struct HomeAssistantSection: View {
  @Environment(AppModel.self) private var app
  @State private var read = Resource<HomeAssistant>()
  let open: () -> Void

  var body: some View {
    Section {
      OpenRow(
        title: "Connection", detail: "Address, token and the devices Visor may use",
        connection: read.value?.connection.text, problem: read.problem, open: open)
    } header: {
      ServiceTitle(name: "Home Assistant", mark: "Brand-HomeAssistant")
    } footer: {
      Text("Visor can control your home in chats without a project.")
    }
    .task { await read.load(app.client) { try await $0.homeAssistant() } }
  }
}

private struct BeszelSection: View {
  @Environment(AppModel.self) private var app
  @State private var read = Resource<BeszelSettings>()
  let open: () -> Void

  var body: some View {
    Section {
      OpenRow(
        title: "Hub", detail: read.value?.url ?? "Not set up", connection: read.value?.connection.text,
        problem: read.problem, open: open)
    } header: {
      ServiceTitle(name: "Beszel", mark: "Brand-Beszel")
    } footer: {
      Text("System readings for Servers.")
    }
    .task { await read.load(app.client) { try await $0.beszel() } }
  }
}

private struct ConnectorStatusRow: View {
  @Environment(AppModel.self) private var app
  let connector: Connector
  @State private var read = Resource<Connector.Settings>()

  var body: some View {
    LabeledContent {
      ConnectionText(text: state?.text, problem: read.problem)
    } label: {
      HStack(spacing: Space.sm) {
        Image(mark).resizable().scaledToFit().frame(width: 18, height: 18).foregroundStyle(Palette.text)
          .accessibilityHidden(true)

        VStack(alignment: .leading, spacing: 3) {
          Text(connector.name).font(.system(size: 14.5)).foregroundStyle(Palette.text)

          if let note = state?.problem ?? read.problem ?? state?.fact.map(Self.sentence) {
            Text(note).font(.system(size: 12.5))
              .foregroundStyle(state?.problem ?? read.problem != nil ? Palette.red : Palette.dim)
          }
        }
      }
    }
    .task { await read.load(app.client) { try await $0.settings(of: connector) } }
  }

  private var state: Connector.State? { read.value.map(Connector.state) }

  private var mark: String {
    switch connector {
    case .google: "Brand-Google"
    case .immich: "Brand-Immich"
    case .vault: "Brand-Vaultwarden"
    }
  }

  private static func sentence(_ fact: String) -> String { fact.prefix(1).uppercased() + fact.dropFirst() }
}

private struct DiscordSection: View {
  @Environment(AppModel.self) private var app
  @State private var read = Resource<DiscordSettings>()

  var body: some View {
    Section {
      LabeledContent {
        ConnectionText(text: read.value?.connection.text, problem: read.problem)
      } label: {
        Text("Status")

        if let error = read.value?.status?.error ?? read.problem { Text(error) }
      }

      LabeledContent("Home channel", value: homeChannel)
    } header: {
      ServiceTitle(name: "Discord", mark: "Brand-Discord")
    } footer: {
      Text("Set it up in Visor's web app.")
    }
    .task { await read.load(app.client) { try await $0.discord() } }
  }

  private var homeChannel: String {
    guard let saved = read.value else { return "" }

    guard saved.tokenSet else { return "Needs the bot token" }

    return saved.homeChannel == nil ? "Not set" : "Set"
  }
}

private struct JiraSection: View {
  @Environment(AppModel.self) private var app
  @State private var read = Resource<JiraConnection>()

  var body: some View {
    Section {
      LabeledContent {
        ConnectionText(text: read.value?.text, problem: read.problem)
      } label: {
        Text("Status")

        if let error = read.value?.error ?? read.problem { Text(error) }
      }

      if let host = read.value?.host { LabeledContent("Site", value: host) }

      if let account = read.value?.account {
        LabeledContent {
          Text(account.name)
        } label: {
          Text("Account")
          if let email = account.email { Text(email) }
        }
      }
    } header: {
      ServiceTitle(name: "Jira", mark: "Brand-Jira")
    } footer: {
      Text("Set it up with the jira CLI and JIRA_API_TOKEN on the Mac.")
    }
    .task { await read.load(app.client) { _ in try await app.queries.fetch(JiraService.connection) } }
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
      Text("Connected").ghost(label: "Loading")
    }
  }
}
