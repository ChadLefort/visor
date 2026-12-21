import SwiftUI
import VisorKit

struct ConnectorsView: View {
  @Environment(AppModel.self) private var app
  @State private var homeAssistant = HomeAssistantForm()
  @State private var beszel = BeszelForm()

  private var changes: Int { homeAssistant.changes + beszel.changes }

  private var canSave: Bool {
    (homeAssistant.changes == 0 || homeAssistant.canSave) && (beszel.changes == 0 || beszel.canSave)
  }

  var body: some View {
    SettingsList {
      HomeAssistantSection(form: homeAssistant)
      BeszelSection(form: beszel)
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
    .pinnedBar(.bottom, inset: false) {
      if changes > 0 { SaveBar(count: changes, canSave: canSave, discard: discard, save: save) }
    }
  }

  private func discard() {
    homeAssistant.reset()
    beszel.reset()
  }

  private func save() async {
    if homeAssistant.changes > 0 { await homeAssistant.save(app) }
    if beszel.changes > 0 { await beszel.save(app) }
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

private struct ConnectionRow: View {
  let connection: String?
  let error: String?
  let problem: String?

  var body: some View {
    LabeledContent {
      ConnectionText(text: connection, problem: problem)
    } label: {
      Text("Status")

      if let note = error ?? problem { Text(note).foregroundStyle(Palette.red) }
    }
  }
}

private struct ConnectorFields: View {
  @Binding var draft: ConnectorDraft
  let address: String
  let token: String
  let tokenSet: Bool
  let note: String

  var body: some View {
    SettingsField(title: "Address") {
      TextField(address, text: $draft.url).textContentType(.URL).verbatimInput()
    }

    VStack(alignment: .leading, spacing: Space.xs) {
      SettingsField(title: token) {
        SecureField(tokenSet ? "Saved. Type a new one to replace it." : token, text: $draft.token).verbatimInput()
      }

      Text(note).font(.system(size: 12.5)).foregroundStyle(Palette.dim)
    }
  }
}

private struct HomeAssistantSection: View {
  @Environment(AppModel.self) private var app
  @Bindable var form: HomeAssistantForm

  var body: some View {
    Section {
      ConnectionRow(
        connection: form.saved?.connection.text, error: form.saved?.status?.error, problem: form.read.problem)

      if let saved = form.saved {
        if saved.tokenSet, let version = saved.status?.version { LabeledContent("Version", value: version) }

        ConnectorFields(
          draft: $form.draft, address: "http://homeassistant.local:8123", token: "Access token",
          tokenSet: saved.tokenSet, note: form.tokenNote)
        voice(saved)

        if let setupCode = form.setupCode { SetupCodeRow(code: setupCode) }
      }
    } header: {
      ServiceTitle(name: "Home Assistant", mark: "Brand-HomeAssistant")
    } footer: {
      Text("Visor can control your home in chats without a project.")
    }
    .disabled(form.busy)
    .task { await form.load(app) }
  }

  private func voice(_ saved: HomeAssistant) -> some View {
    LabeledContent {
      HStack(spacing: Space.xs) {
        if saved.voiceKeySet { Button("Turn off voice") { Task { await form.removeVoiceKey(app) } } }

        Button(saved.voiceKeySet ? "New setup code" : "Set up voice") { Task { await form.createVoiceKey(app) } }
          .disabled(saved.address == nil)
      }
      .buttonStyle(BoardButtonStyle())
    } label: {
      Text(saved.voiceKeySet ? "Voice is on" : "Voice is off")
      Text(form.voiceNote)
    }
  }
}

private struct BeszelSection: View {
  @Environment(AppModel.self) private var app
  @Bindable var form: BeszelForm

  var body: some View {
    Section {
      ConnectionRow(
        connection: form.saved?.connection.text, error: form.saved?.status?.error, problem: form.read.problem)

      if let saved = form.saved {
        if let systems = saved.status?.systems { LabeledContent("Systems", value: "\(systems)") }

        if let expires = saved.expiresAt.flatMap(ISO8601.date) {
          LabeledContent("Token good until", value: expires.formatted(date: .abbreviated, time: .omitted))
        }

        ConnectorFields(
          draft: $form.draft, address: "https://beszel.example.com", token: "API token", tokenSet: saved.tokenSet,
          note: BeszelForm.tokenNote)

        if saved.url != nil { BeszelDisconnectButton(form: form).buttonStyle(BoardButtonStyle()) }
      }
    } header: {
      ServiceTitle(name: "Beszel", mark: "Brand-Beszel")
    } footer: {
      Text("System readings for Servers.")
    }
    .disabled(form.busy)
    .task { await form.load(app) }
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
