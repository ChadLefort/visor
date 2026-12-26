import SwiftUI
import VisorKit

struct SetupJira: View {
  @Environment(AppModel.self) private var app
  let store: SettingsStore
  @State private var checking = false

  private var connection: Cached<JiraConnection> { app.queries[JiraService.connection] }

  var body: some View {
    Group {
      if connection.value?.connected == true {
        connected
      } else if connection.loading {
        LoadingRing().frame(maxWidth: .infinity, minHeight: 120).boardCard()
      } else {
        disconnected
      }
    }
    .task { await connection.load() }
  }

  private var disconnected: some View {
    HStack(spacing: Space.md) {
      BrandMark.jira.image.resizable().renderingMode(.template).scaledToFit()
        .frame(width: 22, height: 22).foregroundStyle(Palette.muted)

      SettingsLabel(
        title: Sentences.shared.jiraDisconnected.title,
        detail: connection.problem ?? Sentences.shared.jiraDisconnected.about)

      Button("Check again", systemImage: "arrow.clockwise") { Task { await checkAgain() } }
        .buttonStyle(BoardButtonStyle())
        .disabled(checking)
    }
    .padding(.horizontal, Space.xl)
    .padding(.vertical, Space.lg)
    .boardCard()
  }

  private var connected: some View {
    VStack(spacing: Space.xl) {
      JiraSettingsView(store: store)

      if (try? store.value(.jiraBoard)?.decode(JiraBoard.self))?.startsWork == true {
        SettingsList {
          Section {
            Toggle(isOn: startsTickets) {
              Text(Sentences.shared.jiraIntake)
              Text("New tickets assigned to you start on their own. Agents start work on them without asking.")
            }
          }
        }
      }
    }
    .settingsInline()
  }

  private var startsTickets: Binding<Bool> {
    Binding(
      get: { store.value(.jiraEnabled)?.bool ?? false },
      set: { on in Task { await store.save(app.queries, now: [.jiraEnabled: .bool(on)]) } })
  }

  // oxlint-disable-next-line visor/comments -- refreshing setup makes the backend read the login shell again
  /// The backend reads the login shell first, so a `JIRA_API_TOKEN` added since it started counts.
  private func checkAgain() async {
    checking = true
    defer { checking = false }

    await app.attempt("Couldn't check Jira") { try await $0.refreshSetup() }
    await connection.refresh()
  }
}
