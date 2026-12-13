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
    case .off, .on, .unknown, nil:
      "Setting \(ErrorReportsStatus.offVariables.joined(separator: " or ")) keeps it off."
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
        Text("Sends a report to Sentry (sentry.io) on each error or crash.")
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
    .pageTitle("Error reports")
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
