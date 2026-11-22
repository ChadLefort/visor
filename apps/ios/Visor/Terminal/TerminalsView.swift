import SwiftUI
import VisorKit

/// The terminals the phone can open: a shell in Visor's home folder, and the terminals in the Rex
/// sessions on Visor's machine.
struct TerminalsView: View {
  @Environment(AppModel.self) private var app
  @State private var list = RexList.shared

  var body: some View {
    List {
      Section("Visor") {
        NavigationLink(value: Route.terminal("home")) {
          HStack(spacing: 12) {
            Image(systemName: "house").foregroundStyle(Palette.accent).frame(width: 24)

            VStack(alignment: .leading, spacing: 2) {
              Text("Home").font(.body.weight(.medium)).foregroundStyle(Palette.text)
              Text("A shell in your home folder").font(.caption).foregroundStyle(Palette.muted)
            }
          }
        }
      }
      .listRowBackground(Palette.panel)

      if let rex = list.sessions, rex.available {
        ForEach(rex.sessions) { session in
          Section(session.heading) {
            ForEach(Array(session.windows.enumerated()), id: \.element.id) { index, window in
              if let block = window.shown {
                NavigationLink(value: Route.rexTerminal(session: session.id, block: block)) {
                  tab(window, number: index + 1)
                }
              }
            }
          }
          .listRowBackground(Palette.panel)
        }
      } else if list.sessions == nil && list.failure == nil {
        Section("Rex") {
          ForEach(0..<3, id: \.self) { index in
            HStack(spacing: 12) {
              RoundedRectangle(cornerRadius: 5).fill(Palette.border).frame(width: 44, height: 30)

              VStack(alignment: .leading, spacing: 2) {
                Text("Tab \(index + 1) · build").font(.body.weight(.medium))
                Text("2 panes").font(.caption)
              }
            }
            .ghostRow(index, label: "Loading Rex's terminals")
          }
        }
        .listRowBackground(Palette.panel)
      } else {
        Section("Rex") {
          Text(list.failure ?? "Rex isn't running on Visor's machine.").font(.subheadline).foregroundStyle(
            Palette.muted)
        }
        .listRowBackground(Palette.panel)
      }
    }
    .listScreen()
    .navigationTitle("Terminals")
    .toolbar { ToolbarItem(placement: .topBarTrailing) { NewAgentMenu() } }
    .task { await load() }
    .refreshable { await load() }
  }

  private func load() async {
    guard let client = app.client else { return }

    await list.load(client)
  }

  /// A Rex tab: its panes drawn small, its number and label, and how many panes it has.
  private func tab(_ window: RexSessions.Window, number: Int) -> some View {
    HStack(spacing: 12) {
      RexLayoutPreview(window: window).frame(width: 44)

      VStack(alignment: .leading, spacing: 2) {
        Text(window.name(number))
          .font(.body.weight(.medium))
          .foregroundStyle(Palette.text)
        Text(window.paneCount)
          .font(.caption)
          .foregroundStyle(Palette.muted)
      }
    }
  }
}
