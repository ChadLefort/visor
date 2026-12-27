import SwiftUI
import VisorKit

struct ConnectorSheet: View {
  let connector: Connector

  var body: some View {
    Group {
      if connector == .homepage { HomepageSheet() } else { LoginSheet(connector: connector) }
    }
    .readsConnectors([connector])
    .failureAlert()
  }
}

struct ConnectorSheetFrame<Parts: View, Actions: View>: View {
  @Environment(AppModel.self) private var app
  @Environment(\.connectorStore) private var store
  let connector: Connector
  @ViewBuilder let parts: (Connector.Settings) -> Parts
  @ViewBuilder let actions: (Connector.Settings) -> Actions

  var body: some View {
    let read = app.read(connector, in: store)
    let connection = read.value?.connection
    let unset = connection?.state == .off

    DeskSheet(
      unset ? "Connect \(connector.name)" : connector.name, subtitle: unset ? nil : connection?.text, width: 620,
      mark: ConnectorMark(connector: connector)
    ) {
      if let settings = read.value {
        SheetScroll(height: 580) { VStack(alignment: .leading, spacing: Space.lg) { parts(settings) } }
      } else if let problem = read.problem {
        SheetNote("", problem: problem)
        Button("Try again") { Task { await read.refresh() } }.buttonStyle(BoardButtonStyle())
      } else {
        GhostRows(label: "Loading \(connector.name)", count: 3)
      }
    } actions: {
      if let settings = read.value { actions(settings) }
    }
  }
}

private struct LoginSheet: View {
  @Environment(AppModel.self) private var app
  @Environment(\.dismiss) private var dismiss
  @Environment(\.connectorStore) private var store
  let connector: Connector
  // oxlint-disable-next-line visor/comments -- a draft is the sheet's only state of what it shows
  /// What's typed while the login is open to change. Without one the sheet shows what's connected.
  @State private var draft: Connector.Draft?
  @State private var saving = false
  @State private var disconnecting = false

  var body: some View {
    ConnectorSheetFrame(connector: connector) { settings in
      if let problem = settings.problem { SheetNote("", problem: problem) }

      Text(connector.about).foregroundStyle(Palette.muted).fixedSize(horizontal: false, vertical: true)

      if let draft {
        ConnectorFields(
          connector: connector, settings: settings,
          draft: Binding(get: { self.draft ?? draft }, set: { self.draft = $0 })
        )
        .disabled(saving)
      } else {
        ConnectorDetails(connector: connector, settings: settings) {
          self.draft = Connector.Draft(connector, settings)
        }
      }

      if connector == .homeAssistant { HomeAssistantVoice(settings: settings) }
    } actions: { settings in
      if let draft { edits(draft, over: settings) } else { links(settings) }
    }
    .onChange(of: saved != nil, initial: true) {
      guard let saved, saved.needsLogin else { return }

      draft = Connector.Draft(connector, saved)
    }
    .confirmationDialog(
      "Disconnect \(connector.name)?", isPresented: $disconnecting, titleVisibility: .visible
    ) {
      Button("Disconnect", role: .destructive, action: disconnect)
    } message: {
      Text("Visor forgets the login you saved. Nothing changes in \(connector.name) itself.")
    }
  }

  private var saved: Connector.Settings? { app.read(connector, in: store).value }

  @ViewBuilder private func edits(_ draft: Connector.Draft, over settings: Connector.Settings) -> some View {
    let unset = settings.connection.state == .off

    if settings.connection.state == .error { disconnectButton }

    Button("Cancel") { if unset { dismiss() } else { self.draft = nil } }.disabled(saving)
    Button(saving ? "Connecting…" : unset ? "Connect" : "Save and reconnect") { connect(draft) }
      .buttonStyle(BoardButtonStyle(prominent: true))
      .keyboardShortcut(.defaultAction)
      .disabled(saving || !connector.canSave(draft, over: settings))
  }

  @ViewBuilder private func links(_ settings: Connector.Settings) -> some View {
    disconnectButton

    if let url = settings.values["url"]?.string.flatMap(URL.init(string:)) {
      Link(destination: url) { Label("Open \(connector.name)", systemImage: "arrow.up.right") }
    }
  }

  private var disconnectButton: some View {
    Button("Disconnect", role: .destructive) { disconnecting = true }.disabled(saving)
  }

  private func connect(_ draft: Connector.Draft) {
    Task {
      guard let answer = await send(connector.update(draft), "Couldn't connect \(connector.name)") else { return }

      self.draft = answer.needsLogin ? Connector.Draft(connector, answer) : nil
    }
  }

  private func disconnect() {
    guard let saved else { return }

    Task {
      if await send(connector.removal(saved), "Couldn't disconnect \(connector.name)") != nil { dismiss() }
    }
  }

  private func send(_ update: [String: JSONValue], _ failed: String) async -> Connector.Settings? {
    saving = true
    defer { saving = false }

    guard let answer = await app.attempt(failed, in: store, ConnectorService.save(connector, update)) else {
      return nil
    }

    if connector == .discord || connector == .homeAssistant { Task { await app.refresh() } }

    return answer
  }
}
