import SwiftUI
import VisorKit

struct ConnectorsView: View {
  @Environment(AppModel.self) private var app
  @State private var forms = Connector.allCases.map { ConnectorForm($0) }

  private var changed: [ConnectorForm] { forms.filter { $0.changes > 0 } }

  var body: some View {
    SettingsList {
      BotHeading(
        title: "Connectors", about: "Where Visor talks with you outside the app, and what else it can reach.")

      ForEach(forms) { form in
        if form.connector == .homeAssistant {
          ServiceConnector(form: form) { HomeAssistantVoice(form: form) }
          HomepageConnector()
        } else {
          ServiceConnector(form: form)
        }

        if form.connector == .immich { JiraConnector() }
      }
    }
    .pinnedBar(.bottom, inset: false) {
      if !changed.isEmpty {
        SaveBar(
          count: changed.reduce(0) { $0 + $1.changes }, canSave: !forms.contains(where: \.busy),
          discard: { for form in changed { form.reset() } }, save: save)
      }
    }
  }

  // oxlint-disable-next-line visor/comments -- each connector has its own route, so a save is several requests
  /// One at a time, so a failure leaves the earlier ones saved and the rest still typed.
  private func save() async {
    for form in changed {
      guard await form.save(app) else { return }
    }
  }
}

private struct JiraConnector: View {
  @Environment(AppModel.self) private var app
  @State private var read = Resource<JiraConnection>()

  var body: some View {
    let saved = read.value

    ConnectorCard(
      name: "Jira", mark: "Brand-Jira", about: "Set it up with the jira CLI and JIRA_API_TOKEN on the Mac.",
      connection: saved.map { Connection(state: $0.connected ? .on : $0.error == nil ? .off : .error, text: $0.text) },
      facts: [saved?.host, saved?.account?.name, saved?.account?.email].compactMap { $0 },
      problem: saved?.error ?? read.problem
    ) {}
    .task { await read.load(app.client) { _ in try await app.queries.fetch(JiraService.connection) } }
  }
}
