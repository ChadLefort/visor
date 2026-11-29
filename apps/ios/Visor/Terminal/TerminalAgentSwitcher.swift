import SwiftUI
import VisorKit

/// Switches the chat between the agent's session and the subagents it started.
struct TerminalAgentSwitcher: View {
  let agents: [TerminalChatAgent]
  /// The subagent the chat shows, or nil for the session's own transcript.
  let shownId: String?
  /// Picks a subagent by its id, or the session's own transcript with nil.
  let onSelect: (String?) -> Void

  private static let session = "Main session"

  var body: some View {
    let label = agents.first { $0.id == shownId }?.name ?? Self.session

    Menu {
      row(id: nil, title: Self.session, detail: Self.summary(agents))

      Section("Subagents") {
        ForEach(agents) { agent in
          row(id: agent.id, title: agent.name, detail: Self.detail(agent))
        }
      }
    } label: {
      HStack(spacing: 6) {
        Image(systemName: "point.3.connected.trianglepath.dotted")
        Text(label).lineLimit(1)
        Image(systemName: "chevron.down").font(.caption2.weight(.bold))
      }
      .font(.footnote.weight(.semibold))
      .foregroundStyle(Palette.text)
      .padding(.horizontal, 12)
      .frame(height: 34)
      .glassEffect(Palette.glass.interactive(), in: .capsule)
    }
    .accessibilityLabel("Agent: \(label)")
  }

  // A menu shows a second text as the row's subtitle.
  private func row(id: String?, title: String, detail: String) -> some View {
    Button {
      onSelect(id)
    } label: {
      if id == shownId { Image(systemName: "checkmark") }

      Text(title)
      Text(detail)
    }
  }

  private static func detail(_ agent: TerminalChatAgent) -> String {
    [agent.state == .running ? "Running" : "Done", agent.description].compactMap { $0 }.joined(separator: " · ")
  }

  private static func summary(_ agents: [TerminalChatAgent]) -> String {
    let running = agents.filter { $0.state == .running }.count

    return running == 0 ? "No subagent running" : running == 1 ? "1 subagent running" : "\(running) subagents running"
  }
}
