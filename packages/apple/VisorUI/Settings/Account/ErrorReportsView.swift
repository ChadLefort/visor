import SwiftUI
import VisorKit

struct ErrorReportsView: View {
  @Environment(AppModel.self) private var app
  let store: SettingsStore
  @State private var status = Resource<ErrorReportsStatus>()

  private var available: Bool {
    status.value?.state == .off || status.value?.state == .on
  }

  private var note: String {
    switch status.value?.state {
    case .unavailable: ErrorReportFacts.shared.unavailable
    case .blocked: ErrorReportFacts.shared.blocked(by: status.value?.variable ?? "A variable")
    case .off, .on, .unknown, nil: ErrorReportFacts.shared.canStop
    }
  }

  var body: some View {
    SettingsList {
      Section {
        Toggle(
          isOn: Binding(
            get: { available && (store.value(.errorReports)?.bool ?? false) },
            set: { on in Task { await change(on) } }
          )
        ) {
          Text("Send error reports")
          Text("Sends a report to Sentry (sentry.io) on each error or crash.")
        }
        .disabled(!available)
      } footer: {
        Text(note)
      }

      Section {
        ForEach(ErrorReportsStatus.offVariables, id: \.self) { CopyableCommand(command: "export \($0)=1") }
      } header: {
        Text("Force reports off")
      } footer: {
        Text("Add either line to your shell profile and restart Visor.")
      }

      Section("A report has") { FactList(facts: ErrorReportFacts.shared.has) }

      Section("A report never has") { FactList(facts: ErrorReportFacts.shared.never) }
    }
    .pageTitle("Error reports")
    .task {
      await store.load(app.queries)
      await status.load(app.client) { try await $0.errorReports() }
    }
  }

  private func change(_ on: Bool) async {
    await store.save(app.queries, now: [.errorReports: .bool(on)])
    await status.load(app.client) { try await $0.errorReports() }

    if let answer = status.value { ErrorReporting.apply(answer) }
  }
}

private struct FactList: View {
  let facts: [String]

  var body: some View {
    #if canImport(UIKit)
      ForEach(facts, id: \.self) { Text($0) }
    #else
      VStack(alignment: .leading, spacing: Space.xs) {
        ForEach(facts, id: \.self) { fact in
          HStack(alignment: .firstTextBaseline, spacing: Space.xs) {
            Text("•").foregroundStyle(Palette.dim)
            Text(fact).foregroundStyle(Palette.text).fixedSize(horizontal: false, vertical: true)
          }
        }
      }
      .padding(.vertical, Space.xxs)
    #endif
  }
}
