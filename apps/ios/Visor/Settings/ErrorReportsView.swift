import SwiftUI
import VisorKit

/// The switch for sending crash and error reports to Sentry, and what a report has. Visor says whether
/// reports can run at all, since a build without an address or a variable in its environment overrules the switch.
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
    case .off, .on, .unknown, nil:
      "\(ErrorReportFacts.shared.canStop) Setting \(ErrorReportsStatus.offVariables.joined(separator: " or ")) in the environment Visor runs in keeps it off."
    }
  }

  var body: some View {
    List {
      Section {
        Toggle(
          "Send error reports",
          isOn: Binding(
            get: { available && (store.value(.errorReports)?.bool ?? false) },
            set: { on in Task { await change(on) } }
          )
        )
        .disabled(!available)
      } header: {
        Text(
          "Off until you turn it on. When it's on, Visor sends a report to Sentry (sentry.io) each time it hits an error or crashes."
        )
        .textCase(nil)
        .font(.subheadline)
        .foregroundStyle(Palette.muted)
        .padding(.bottom, 8)
      } footer: {
        Text(note)
      }
      .listRowBackground(Palette.panel)

      Section("A report has") {
        ForEach(ErrorReportFacts.shared.has, id: \.self) { Text($0) }
      }
      .listRowBackground(Palette.panel)

      Section("A report never has") {
        ForEach(ErrorReportFacts.shared.never, id: \.self) { Text($0) }
      }
      .listRowBackground(Palette.panel)
    }
    .listScreen()
    .navigationTitle("Error reports")
    .task {
      await store.load(app.client)
      await status.load(app.client) { try await $0.errorReports() }
    }
  }

  private func change(_ on: Bool) async {
    await store.save(app.client, now: [.errorReports: .bool(on)])
    await status.load(app.client) { try await $0.errorReports() }

    if let answer = status.value { ErrorReporting.apply(answer) }
  }
}
