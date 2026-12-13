import SwiftUI
import VisorKit

struct WorkflowView: View {
  @Environment(AppModel.self) private var app
  let store: SettingsStore

  var body: some View {
    List {
      if store.restartRequired { RestartNotice() }

      Section {
        Picker(
          "New work starts in",
          selection: Binding(
            get: { WorkflowMode(rawValue: store.value(.workflowDefaultMode)?.string ?? "") ?? .manual },
            set: { mode in Task { await store.save(app.client, now: [.workflowDefaultMode: .string(mode.rawValue)]) } }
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
        Text("Manual pauses after each stage for your approval. Applies now.")
      }

      Section("Jira") {
        Toggle(
          "Start assigned tickets automatically",
          isOn: Binding(
            get: { store.value(.jiraEnabled)?.bool ?? false },
            set: { on in Task { await store.save(app.client, now: [.jiraEnabled: .bool(on)]) } }
          ))

        Stepper(
          value: Binding(
            get: { jiraMinutes },
            set: {
              store.stage(.jiraIntervalMs, .number(Double(max(JiraInterval.server.minutes.lowerBound, $0)) * 60_000))
            }
          ), in: JiraInterval.server.minutes
        ) {
          HStack {
            Text("Check Jira every")
            Spacer()
            Text(jiraMinutes == 0 ? "Off" : "\(jiraMinutes) min").foregroundStyle(Palette.muted)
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
    .listScreen()
    .pageTitle("Workflow")
    .onDisappear { store.discard() }
    .pinnedBar(.bottom, inset: false) {
      if !store.pending.isEmpty {
        SaveBar(count: store.pending.count, discard: store.discard) { await store.save(app.client) }
      }
    }
  }

  private var stages: [JSONValue] { store.value(.workflow)?["stages"]?.array ?? [] }

  private var jiraMinutes: Int {
    Int((store.value(.jiraIntervalMs)?.number ?? Double(JiraInterval.server.defaultMs)) / 60_000)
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
                app.client, now: paused ? [.automaticRunsPaused: .bool(true)] : [:],
                remove: paused ? [] : [.automaticRunsPaused])
            }
          }
        ))

      LabeledContent("Daily spend cap") {
        TextField("No cap", value: cap, format: .currency(code: "USD"))
          .keyboardType(.decimalPad)
          .multilineTextAlignment(.trailing)
      }
    } header: {
      Text("Automatic runs")
    } footer: {
      Text(
        "While paused, scheduled crons and heartbeat checks skip, but Run now still works. Once today's cron and heartbeat chats cost the cap, they skip until tomorrow."
      )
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
      Text(
        "Days after the last message. Bot chats are crons, Discord and voice. Busy or unsaved chats stay, and 0 keeps them all."
      )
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
        format: .number.grouping(.never)
      )
      .keyboardType(.numberPad)
      .multilineTextAlignment(.trailing)
    }
  }
}
