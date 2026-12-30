import SwiftUI
import VisorKit

struct ConnectorView: View {
  @Environment(AppModel.self) private var app
  let connector: Connector
  @State private var typed: Connector.Draft?
  @State private var busy = false
  @State private var disconnecting = false

  private var read: Cached<Connector.Settings> { app.queries[ConnectorService.settings(connector)] }

  var body: some View {
    SettingsList {
      if let settings = read.value {
        status(settings)

        ForEach(connector.fields) { field($0, settings) }

        if connector == .homeAssistant { HomeAssistantVoiceSection(settings: settings) }

        if settings.connection.state != .off { disconnectSection(settings) }
      } else if read.loading {
        GhostSections(
          label: "Loading \(connector.name)",
          sections: [GhostSection([.value("Status")])]
            + connector.fields.map { GhostSection(connector.words($0).title, [.value("Value")]) })
      }
    }
    .pageTitle(connector.name)
    .overlay { ResourceStatus(resource: read, failure: "Couldn't load", ghosted: true) }
    .disabled(busy)
    .pinnedBar(.bottom, inset: false) {
      if let typed, let settings = read.value, case let count = changes(typed, settings), count > 0 {
        SaveBar(count: count, canSave: !busy && connector.canSave(typed, over: settings), discard: { self.typed = nil })
        {
          await send(connector.update(typed), "Couldn't save \(connector.name)")
        }
      }
    }
    .task { await read.load() }
    .ringRefreshable { await read.refresh() }
  }

  private func draft(_ settings: Connector.Settings) -> Connector.Draft {
    typed ?? Connector.Draft(connector, settings)
  }

  private func changes(_ typed: Connector.Draft, _ settings: Connector.Settings) -> Int {
    let saved = Connector.Draft(connector, settings)

    return connector.fields.count { typed.text[$0.key] != saved.text[$0.key] }
  }

  private func status(_ settings: Connector.Settings) -> some View {
    Section {
      LabeledContent("Status", value: settings.connection.text)

      if !settings.facts.isEmpty {
        Text(settings.facts.joined(separator: " · ")).font(.footnote).foregroundStyle(Palette.muted)
      }

      if let expires = settings.values["expiresAt"]?.string.flatMap(ISO8601.date) {
        LabeledContent("Token good until", value: expires.formatted(date: .abbreviated, time: .omitted))
      }

      if let error = settings.status?.error { Text(error).font(.footnote).foregroundStyle(Palette.red) }
    }
    .listRowBackground(Palette.panel)
  }

  private func field(_ field: Connector.Field, _ settings: Connector.Settings) -> some View {
    let words = connector.words(field)
    let text = Binding {
      draft(settings).text[field.key] ?? ""
    } set: {
      var next = draft(settings)

      next.text[field.key] = $0
      typed = next
    }

    return Section {
      Group {
        if field.kind == .secret {
          SecureField(
            connector.keeps(field, at: draft(settings), from: settings)
              ? "Saved. Type a new one to replace it." : words.title, text: text)
        } else {
          TextField(words.prompt ?? words.title, text: text).keyboardKeys(.url).textContentType(.URL)
        }
      }
      .verbatimInput()
      .accessibilityLabel(words.title)
    } header: {
      Text(words.title)
    } footer: {
      Text(LocalizedStringKey(words.note))
    }
    .listRowBackground(Palette.panel)
  }

  private func disconnectSection(_ settings: Connector.Settings) -> some View {
    Section {
      Button("Disconnect", systemImage: "powerplug", role: .destructive) { disconnecting = true }
        .confirmationDialog(
          "Disconnect \(connector.name)?", isPresented: $disconnecting, titleVisibility: .visible
        ) {
          Button("Disconnect", role: .destructive) {
            Task { await send(connector.removal(settings), "Couldn't disconnect \(connector.name)") }
          }
        } message: {
          Text("Visor forgets the login you saved. Nothing changes in \(connector.name) itself.")
        }
    }
    .listRowBackground(Palette.panel)
  }

  private func send(_ update: [String: JSONValue], _ failed: String) async {
    busy = true
    defer { busy = false }

    if await app.attempt(failed, ConnectorService.save(connector, update)) != nil { typed = nil }
  }
}
