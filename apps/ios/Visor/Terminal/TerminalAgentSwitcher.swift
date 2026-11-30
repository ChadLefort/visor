import SwiftUI
import VisorKit

struct TerminalAgentSwitcher: View {
  let agents: [TerminalChatAgent]
  let shownId: String?
  let onSelect: (String?) -> Void

  private static let session = "Main session"

  var body: some View {
    let label = agents.first { $0.id == shownId }?.name ?? Self.session
    let running = agents.contains { $0.state == .running }

    Menu {
      row(id: nil, title: Self.session, detail: Self.summary(agents))

      Section("Subagents") {
        ForEach(agents) { agent in
          row(id: agent.id, title: agent.name, detail: Self.detail(agent))
        }
      }
    } label: {
      HStack(spacing: 5) {
        Image(systemName: "point.3.connected.trianglepath.dotted")
          .foregroundStyle(running ? Palette.accent : Palette.text)
        Text(shownId == nil ? "Main" : label).lineLimit(1).frame(maxWidth: 140)
        Text("+\(agents.count)").foregroundStyle(Palette.dim)
        Image(systemName: "chevron.down").font(.caption2.weight(.bold))
      }
      .font(.caption.weight(.semibold))
      .foregroundStyle(Palette.text)
      .padding(.horizontal, 11)
      .frame(height: 32)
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
