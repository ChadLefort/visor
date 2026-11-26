import SwiftUI
import VisorKit

/// The switch for sending crash and error reports to Sentry, and what a report has. Visor says whether
/// reports can run at all, since a build without an address or a variable in its environment overrules the switch.
struct ErrorReportsView: View {
  @Environment(AppModel.self) private var app
  let store: SettingsStore
  @State private var status = Resource<ErrorReportsStatus>()

  private static let contains = [
    "The error's message, with file names, paths, links, quoted text and secrets taken out",
    "The stack trace, from Visor's own code",
    "Visor's version and build",
    "Your operating system",
    "For each agent run, its model and provider, how long it took, whether it failed, and the name of each tool it called, except for tools from MCP servers, which are only called \"mcp\"",
  ]

  private static let neverContains = [
    "Your code, file contents, prompts or chat messages",
    "What agents were asked, what they answered, tool arguments, tool results or token counts",
    "Paths to your files and folders",
    "Your IP address or who you are",
    "Usage analytics",
    "Session recordings or screenshots",
  ]

  private var available: Bool {
    status.value?.state == .off || status.value?.state == .on
  }

  private var note: String {
    switch status.value?.state {
    case .unavailable: "This build of Visor has no Sentry address, so it can't send reports."
    case .blocked:
      "\(status.value?.variable ?? "A variable") is set in the environment Visor runs in, so reports stay off. Remove it and restart Visor to turn them on."
    case .off, .on, .unknown, nil:
      "Turn it off any time and Visor stops sending right away. Setting \(ErrorReportsStatus.offVariables.joined(separator: " or ")) in the environment Visor runs in keeps it off."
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
        ForEach(Self.contains, id: \.self) { Text($0) }
      }
      .listRowBackground(Palette.panel)

      Section("A report never has") {
        ForEach(Self.neverContains, id: \.self) { Text($0) }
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
