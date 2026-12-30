import SwiftUI
import VisorKit

struct WorkflowView: View {
  @Environment(AppModel.self) private var app
  let store: SettingsStore
  // swiftlint:disable:next unused_declaration - read only through its $ binding, which the analyzer misses
  @State private var askingJira = false

  var body: some View {
    SettingsList {
      if store.restartRequired { RestartNotice() }

      Section {
        LabeledContent("Default mode for new tasks") {
          DeskSegments(
            label: "Default mode for new tasks", selection: mode,
            choices: [(WorkflowMode.manual, "Manual"), (WorkflowMode.auto, "Auto")])
        }
      } header: {
        Text("New work")
      } footer: {
        Text(
          "Manual pauses after each stage. Auto runs until Visor needs you. Visor never merges a pull request or pushes the default branch."
        )
      }

      if jira.offered {
        Section {
          Toggle(isOn: jira.isOn) {
            Text(Sentences.shared.jiraIntake)
            Text("Except sub-tasks and epics.")
          }

          if store.value(.jiraEnabled)?.bool == true {
            LabeledContent("Check Jira every") {
              NumberStepper(
                "Check Jira every", value: jiraSeconds,
                in: JiraInterval.server.minMs / 1000...JiraInterval.server.maxMs / 1000, unit: "seconds")
            }
          }
        } header: {
          HStack(spacing: Space.xs) {
            Image("Brand-Jira").renderingMode(.template).resizable().scaledToFit()
              .frame(width: 16, height: 16).foregroundStyle(Palette.text)
            Text("Jira")
          }
        }
      }

      Section {
        Toggle(isOn: paused) {
          Text("Pause automatic runs")
          Text("Scheduled crons and heartbeat checks skip. Run now and Check now still work.")
        }

        LabeledContent {
          TextField("Daily spend cap", value: cap, format: .currency(code: "USD"), prompt: Text("No cap"))
            .labelsHidden()
            .multilineTextAlignment(.trailing)
            .boardField()
            .frame(width: 140)
        } label: {
          Text("Daily spend cap for automatic runs")
          Text("Once reached, scheduled runs skip until tomorrow.")
        }
      } header: {
        Text("Automatic runs")
      }

      Section {
        RetentionRow(
          title: "Keep bot chats", about: "Crons, Discord and voice. 0 keeps them.", key: .botChatRetentionDays,
          store: store)
        RetentionRow(
          title: "Keep project chats", about: "Busy or unsaved chats stay. 0 keeps them.",
          key: .projectChatRetentionDays, store: store)
      } header: {
        Text("Clean up chats")
      }
    }
    .savesStaged(store)
    .asksBefore(jira)
  }

  private var mode: Binding<WorkflowMode> {
    Binding(
      get: { WorkflowMode(rawValue: store.value(.workflowDefaultMode)?.string ?? "") ?? .manual },
      set: { mode in Task { await store.save(app.queries, now: [.workflowDefaultMode: .string(mode.rawValue)]) } }
    )
  }

  private var jira: JiraIntake { JiraIntake(app: app, store: store, asking: $askingJira) }

  private var jiraSeconds: Binding<Int> {
    Binding(
      get: { Int((store.value(.jiraIntervalMs)?.number ?? Double(JiraInterval.server.defaultMs)) / 1000) },
      set: { store.stage(.jiraIntervalMs, .number(Double($0) * 1000)) }
    )
  }

  private var paused: Binding<Bool> {
    Binding(
      get: { store.value(.automaticRunsPaused)?.bool ?? false },
      set: { paused in
        Task {
          await store.save(
            app.queries, now: paused ? [.automaticRunsPaused: .bool(true)] : [:],
            remove: paused ? [] : [.automaticRunsPaused])
        }
      }
    )
  }

  private var cap: Binding<Double?> {
    Binding(
      get: { store.value(.automaticSpendCap)?.number },
      set: { store.stage(.automaticSpendCap, $0.map(JSONValue.number) ?? .null) }
    )
  }
}
