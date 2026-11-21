import SwiftUI
import VisorKit

/// The terminals the phone can open: a shell in Visor's home folder, and the terminals in the Rex
/// sessions on Visor's machine.
struct TerminalsView: View {
  @Environment(AppModel.self) private var app
  @State private var rex: RexSessions?
  @State private var failure: String?

  var body: some View {
    List {
      Section("Visor") {
        NavigationLink(value: Route.terminal("home")) {
          row("Home", detail: "A shell in your home folder", symbol: "house")
        }
      }
      .listRowBackground(Palette.panel)

      if let rex, rex.available {
        ForEach(rex.sessions) { session in
          Section(session.label.isEmpty ? "Rex" : "Rex · \(session.label)") {
            ForEach(Array(session.windows.enumerated()), id: \.element.id) { index, window in
              if let block = window.focused ?? window.panes.first?.id {
                NavigationLink(value: Route.rexTerminal(session: session.id, block: block, label: session.name)) {
                  tab(window, number: index + 1)
                }
              }
            }
          }
          .listRowBackground(Palette.panel)
        }
      } else if rex != nil || failure != nil {
        Section("Rex") {
          Text(failure ?? "Rex isn't running on Visor's machine.").font(.subheadline).foregroundStyle(Palette.muted)
        }
        .listRowBackground(Palette.panel)
      }
    }
    .scrollContentBackground(.hidden)
    .background(Palette.bg)
    .navigationTitle("Terminals")
    .toolbar { ToolbarItem(placement: .topBarTrailing) { NewAgentMenu() } }
    .overlay {
      if rex == nil && failure == nil { ProgressView() }
    }
    .task { await load() }
    .refreshable { await load() }
  }

  private func load() async {
    guard let client = app.client else { return }

    do {
      rex = try await RexConnection.sessions(client)
      failure = nil
    } catch {
      // A Visor from before the Rex bridge doesn't know the route.
      failure =
        (error as? VisorError)?.status == 404
        ? "This Visor can't reach Rex yet. Update Visor on the Mac that runs Rex to open its terminals here."
        : error.localizedDescription
    }
  }

  /// A Rex tab: its panes drawn small, its number and label, and how many panes it has.
  private func tab(_ window: RexSessions.Window, number: Int) -> some View {
    HStack(spacing: 12) {
      RexLayoutPreview(window: window).frame(width: 44)

      VStack(alignment: .leading, spacing: 2) {
        Text(window.label.isEmpty ? "Tab \(number)" : "\(number) · \(window.label)")
          .font(.body.weight(.medium))
          .foregroundStyle(Palette.text)
        Text(window.panes.count == 1 ? "1 pane" : "\(window.panes.count) panes")
          .font(.caption)
          .foregroundStyle(Palette.muted)
      }
    }
  }

  private func row(_ title: String, detail: String?, symbol: String) -> some View {
    HStack(spacing: 12) {
      Image(systemName: symbol).foregroundStyle(Palette.accent).frame(width: 24)

      VStack(alignment: .leading, spacing: 2) {
        Text(title).font(.body.weight(.medium)).foregroundStyle(Palette.text)

        if let detail { Text(detail).font(.caption).foregroundStyle(Palette.muted) }
      }
    }
  }
}
