import SwiftUI
import VisorKit

struct WorkflowView: View {
  @Environment(AppModel.self) private var app
  let store: SettingsStore
  // swiftlint:disable:next unused_declaration - read only through its $ binding, which the analyzer misses
  @State private var askingJira = false

  var body: some View {
    let intake = JiraIntake(app: app, store: store, asking: $askingJira)

    SettingsList {
      if store.restartRequired { RestartNotice() }

      Section {
        Picker(
          "New work starts in",
          selection: Binding(
            get: { WorkflowMode(rawValue: store.value(.workflowDefaultMode)?.string ?? "") ?? .manual },
            set: { mode in Task { await store.save(app.queries, now: [.workflowDefaultMode: .string(mode.rawValue)]) } }
          )
        ) {
          Text("Manual").tag(WorkflowMode.manual)
          Text("Auto").tag(WorkflowMode.auto)
        }
        .segmentedTabs(store.value(.workflowDefaultMode))
        .listRowBackground(Color.clear)
      } header: {
        Text("New work starts in")
      } footer: {
        Text("Manual pauses after each stage for your approval.")
      }

      Section("Jira") {
        Toggle("Start assigned tickets automatically", isOn: intake.isOn)
          .asksBefore(intake)

        Stepper(
          value: Binding(
            get: { jiraMs / 60_000 },
            set: {
              store.stage(.jiraIntervalMs, .number(Double(max(JiraInterval.server.minutes.lowerBound, $0)) * 60_000))
            }
          ), in: JiraInterval.server.minutes
        ) {
          HStack {
            Text("Check Jira every")
            Spacer()
            Text(JiraInterval.label(ms: jiraMs)).foregroundStyle(Palette.muted)
          }
        }
      }
      .listRowBackground(Palette.panel)

      AutomaticRunsSection(store: store)
      ChatCleanupSection(store: store)

      Section("Stages") {
        ForEach(Array(stages.enumerated()), id: \.offset) { index, stage in
          HStack {
            Text("\(index + 1)").font(.footnote).foregroundStyle(Palette.dim).frame(width: 22, alignment: .leading)
            Text(stage["name"]?.string ?? "")
            Spacer()
            let badges = [
              stage["readOnly"]?.bool == true ? "Read-only" : nil,
              stage["requiresApproval"]?.bool == true ? "Approval" : nil,
            ].compactMap(\.self)

            if !badges.isEmpty {
              Text(badges.joined(separator: " · ")).font(.footnote).foregroundStyle(Palette.muted)
            }
          }
        }
      }
      .listRowBackground(Palette.panel)
    }
    .pageTitle("Workflow")
    .onDisappear { store.discard() }
    .pinnedBar(.bottom, inset: false) {
      if !store.pending.isEmpty {
        SaveBar(count: store.pending.count, discard: store.discard) { await store.save(app.queries) }
      }
    }
  }

  private var stages: [JSONValue] { store.value(.workflow)?["stages"]?.array ?? [] }

  private var jiraMs: Int {
    store.value(.jiraIntervalMs)?.number.map(Int.init) ?? JiraInterval.server.defaultMs
  }
}

struct AutomaticRunsSection: View {
  @Environment(AppModel.self) private var app
  let store: SettingsStore

  var body: some View {
    Section {
      Toggle(
        "Pause automatic runs",
        isOn: Binding(
          get: { store.value(.automaticRunsPaused)?.bool ?? false },
          set: { paused in
            Task {
              await store.save(
                app.queries, now: paused ? [.automaticRunsPaused: .bool(true)] : [:],
                remove: paused ? [] : [.automaticRunsPaused])
            }
          }
        ))

      LabeledContent("Daily spend cap") {
        TextField("No cap", value: cap, format: .currency(code: "USD"), prompt: Text("No cap"))
          .keyboardKeys(.decimalPad)
          .multilineTextAlignment(.trailing)
      }
    } header: {
      Text("Automatic runs")
    } footer: {
      Text("Run now still works while paused or over the cap.")
    }
    .listRowBackground(Palette.panel)
  }

  private var cap: Binding<Double?> {
    Binding(
      get: { store.value(.automaticSpendCap)?.number },
      set: { cap in
        store.stage(
          .automaticSpendCap, cap.map(JSONValue.number) ?? .null)
      }
    )
  }
}

struct ChatCleanupSection: View {
  let store: SettingsStore

  var body: some View {
    Section {
      days("Keep bot chats", .botChatRetentionDays)
      days("Keep project chats", .projectChatRetentionDays)
    } header: {
      Text("Clean up chats")
    } footer: {
      Text("Days since the last message, and 0 keeps them all.")
    }
    .listRowBackground(Palette.panel)
  }

  private func days(_ title: String, _ key: SettingKey) -> some View {
    LabeledContent(title) {
      TextField(
        "Days",
        value: Binding(
          get: { store.value(key)?.number.map(Int.init) },
          set: { days in if let days { store.stage(key, .number(Double(days))) } }
        ),
        format: .number.grouping(.never),
        prompt: Text("Days")
      )
      .keyboardKeys(.numberPad)
      .multilineTextAlignment(.trailing)
    }
  }
}
