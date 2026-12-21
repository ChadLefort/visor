import SwiftUI
import VisorKit

struct WorkflowView: View {
  @Environment(AppModel.self) private var app
  @Environment(\.desktopLayout) private var desktopLayout
  let store: SettingsStore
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

      Section {
        Toggle(isOn: jira) {
          Text("Start assigned Jira tickets automatically")
          Text("Except sub-tasks and epics.")
        }

        if store.value(.jiraEnabled)?.bool == true {
          LabeledContent("Check Jira every") {
            NumberStepper(
              value: jiraSeconds, range: JiraInterval.server.minMs / 1000...JiraInterval.server.maxMs / 1000,
              unit: "seconds")
          }
        }
      } header: {
        HStack(spacing: Space.xs) {
          Image("Brand-Jira").renderingMode(.template).resizable().scaledToFit()
            .frame(width: 16, height: 16).foregroundStyle(Palette.text)
          Text("Jira")
        }
      }

      JiraKeySection(store: store)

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
        days("Keep bot chats", "Crons, Discord and voice. 0 keeps them.", .botChatRetentionDays)
        days("Keep project chats", "Busy or unsaved chats stay. 0 keeps them.", .projectChatRetentionDays)
      } header: {
        Text("Clean up chats")
      }
    }
    .onDisappear { store.discard() }
    .safeAreaInset(edge: .bottom, spacing: 0) {
      if !store.pending.isEmpty {
        SaveBar(count: store.pending.count, discard: store.discard) { await store.save(app.queries) }
          .padding(.bottom, Space.md)
          .frame(maxWidth: desktopLayout.pageWidth)
      }
    }
    .confirmationDialog("Start assigned Jira tickets automatically?", isPresented: $askingJira) {
      Button("Turn On") { Task { await store.save(app.queries, now: [.jiraEnabled: .bool(true)]) } }
    } message: {
      Text("Once Visor's backend restarts, agents start work on new tickets assigned to you without asking.")
    }
  }

  private var mode: Binding<WorkflowMode> {
    Binding(
      get: { WorkflowMode(rawValue: store.value(.workflowDefaultMode)?.string ?? "") ?? .manual },
      set: { mode in Task { await store.save(app.queries, now: [.workflowDefaultMode: .string(mode.rawValue)]) } }
    )
  }

  private var jira: Binding<Bool> {
    Binding(
      get: { store.value(.jiraEnabled)?.bool ?? false },
      set: { on in
        if on {
          askingJira = true
        } else {
          Task { await store.save(app.queries, now: [.jiraEnabled: .bool(false)]) }
        }
      }
    )
  }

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

  private func days(_ title: String, _ about: String, _ key: SettingKey) -> some View {
    LabeledContent {
      NumberStepper(
        value: Binding(
          get: { store.value(key)?.number.map(Int.init) ?? 0 },
          set: { store.stage(key, .number(Double($0))) }
        ), unit: "days")
    } label: {
      Text(title)
      Text(about)
    }
  }
}

struct NumberStepper: View {
  @Binding var value: Int
  var range: ClosedRange<Int>?
  let unit: String

  var body: some View {
    HStack(spacing: Space.xs) {
      TextField(unit, value: $value, format: .number.grouping(.never))
        .labelsHidden()
        .multilineTextAlignment(.trailing)
        .boardField()
        .frame(width: 80)

      if let range {
        Stepper(unit, value: $value, in: range).labelsHidden()
      } else {
        Stepper(unit, value: $value).labelsHidden()
      }

      Text(unit).foregroundStyle(Palette.muted)
    }
  }
}
