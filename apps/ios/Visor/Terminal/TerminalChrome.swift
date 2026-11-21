import SwiftUI
import VisorKit

/// What a kind of terminal puts around its screen, which is otherwise the same for all: a Visor
/// shell's title and End shell, or a Rex pane's tabs, panes and actions.
protocol TerminalChrome {
  associatedtype Heading: View
  associatedtype Actions: View
  associatedtype Above: View
  associatedtype Tiles: View

  /// The title in the navigation bar.
  @ViewBuilder var heading: Heading { get }
  /// The terminal menu's own items.
  @ViewBuilder var actions: Actions { get }
  /// What sits over the top of the terminal, and the room the terminal leaves it.
  @ViewBuilder var above: Above { get }
  var aboveRoom: CGFloat { get }
  /// The snippets panel's Rex group, in a terminal that has one.
  var tiles: Tiles? { get }
  /// What the screen says once the program is gone.
  var ended: String { get }
  /// Something to say while the terminal is live, like an action that failed.
  var note: String? { get }
  /// What "here" is for a new agent, when the terminal has somewhere to start one.
  var agentHere: String? { get }
  /// Lets go of the terminal while the app is in the background.
  var pausesInBackground: Bool { get }

  func startAgent(_ agent: AgentCLI, in place: AgentPlace)
  func terminalEnded()
}

/// A Visor shell's: its title and folder, and ending it.
struct ShellChrome: TerminalChrome {
  let session: TerminalSession
  let name: String
  /// The shell Visor runs, or none for the debug build's sample.
  let shell: ShellConnection?
  let app: AppModel

  var heading: some View {
    VStack(spacing: 1) {
      Text(session.title.isEmpty ? name : session.title)
        .font(.subheadline.weight(.semibold))
        .foregroundStyle(Palette.text)
        .lineLimit(1)

      if let folder = session.folder {
        Text(folder).font(.caption2).foregroundStyle(Palette.muted).lineLimit(1).truncationMode(.head)
      }
    }
  }

  @ViewBuilder var actions: some View {
    if let shell {
      Button("Reconnect", systemImage: "arrow.clockwise") { session.reconnect() }
      Button("End shell", systemImage: "power", role: .destructive) { end(shell) }
    }
  }

  var above: EmptyView { EmptyView() }
  var aboveRoom: CGFloat { 0 }
  var tiles: Never? { nil }
  var ended: String { "The shell ended" }
  var note: String? { nil }
  var agentHere: String? { session.folder.map { "Here · \(($0 as NSString).lastPathComponent)" } }
  var pausesInBackground: Bool { false }

  func startAgent(_ agent: AgentCLI, in place: AgentPlace) {
    TerminalAgents.shared.start(agent, in: place, from: shell?.id, app)
  }

  func terminalEnded() {}

  private func end(_ shell: ShellConnection) {
    Task {
      do {
        try await shell.close()
      } catch {
        session.problem = "The shell didn't end: \(error.localizedDescription)"
      }
    }
  }
}
