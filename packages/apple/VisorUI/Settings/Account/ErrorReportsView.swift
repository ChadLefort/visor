import SwiftUI
import VisorKit

/// Visor decides whether reports can run, since a missing DSN or environment variable overrides the toggle.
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
      .listRowBackground(Palette.panel)

      Section {
        ForEach(ErrorReportsStatus.offVariables, id: \.self) { OffLine(line: "export \($0)=1") }
      } header: {
        Text("Force reports off")
      } footer: {
        Text("Add either line to your shell profile and restart Visor.")
      }
      .listRowBackground(Palette.panel)

      Section("A report has") { FactList(facts: ErrorReportFacts.shared.has) }
        .listRowBackground(Palette.panel)

      Section("A report never has") { FactList(facts: ErrorReportFacts.shared.never) }
        .listRowBackground(Palette.panel)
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

private struct OffLine: View {
  let line: String

  var body: some View {
    #if canImport(UIKit)
      Text(line).font(.mono(13)).textSelection(.enabled)
    #else
      HStack(spacing: Space.md) {
        Text(line).font(.mono(13)).foregroundStyle(Palette.text).textSelection(.enabled)
        Spacer(minLength: Space.md)
        Button("Copy", systemImage: "doc.on.doc") { Clipboard.copy(line) }.buttonStyle(BoardButtonStyle())
      }
    #endif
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
