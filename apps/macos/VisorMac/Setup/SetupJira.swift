import SwiftUI
import VisorKit

struct SetupJira: View {
  @Environment(AppModel.self) private var app
  let store: SettingsStore

  private var connection: Cached<JiraConnection> { app.queries[JiraService.connection] }

  var body: some View {
    Group {
      if let value = connection.value {
        if value.connected { connected } else { form(value) }
      } else if let problem = connection.problem {
        JiraSettingsNotice(text: problem, isError: true, actionTitle: "Try again") {
          Task { await connection.refresh() }
        }
      } else {
        LoadingRing().frame(maxWidth: .infinity, minHeight: 120).boardCard()
      }
    }
    .task { await connection.load() }
  }

  private func form(_ value: JiraConnection) -> some View {
    VStack(alignment: .leading, spacing: Space.lg) {
      HStack(spacing: Space.md) {
        BrandMark.jira.image.resizable().renderingMode(.template).scaledToFit()
          .frame(width: 22, height: 22).foregroundStyle(Palette.muted)

        SettingsLabel(
          title: Sentences.shared.jiraDisconnected.title, detail: value.loggedIn ? value.error : nil)
      }

      JiraLoginFields(connection: value)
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
}
