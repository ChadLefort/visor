import SwiftUI
import VisorKit

struct TerminalAgentSwitcher: View {
  let agents: [TerminalChatAgent]
  let shownId: String?
  let onSelect: (String?) -> Void

  private static let session = "Main session"
  #if os(macOS)
    @State private var open = false
    @State private var highlighted: String?
  #endif

  var body: some View {
    #if os(macOS)
      Button {
        open = true
      } label: {
        chip
      }
      .buttonStyle(.plain)
      .accessibilityLabel("Agent: \(shownName)")
      .anchoredPopover(isPresented: $open, arrowEdge: .bottom) { list }
    #else
      Menu {
        row(id: nil, title: Self.session, detail: Self.summary(agents))

        Section("Subagents") {
          ForEach(agents) { agent in
            row(id: agent.id, title: agent.name, detail: Self.detail(agent))
          }
        }
      } label: {
        chip
      }
      .accessibilityLabel("Agent: \(shownName)")
    #endif
  }

  private var shownName: String { agents.first { $0.id == shownId }?.name ?? Self.session }

  private var chip: some View {
    HStack(spacing: 5) {
      Image(systemName: "point.3.connected.trianglepath.dotted")
        .foregroundStyle(agents.contains { $0.state == .running } ? Palette.accent : Palette.text)
      Text(shownId == nil ? "Main" : shownName).lineLimit(1)
      Text("+\(agents.count)").foregroundStyle(Palette.dim)
      Image(systemName: "chevron.down").font(.caption2.weight(.bold))
    }
    .font(.caption.weight(.semibold))
    .foregroundStyle(Palette.text)
    .padding(.horizontal, 11)
    .frame(height: 32)
    .controlGlass(in: .capsule)
  }

  #if os(macOS)
    private var list: some View {
      PopoverPanel(width: 380) {
        PopoverHeading("Agents", note: Self.summary(agents))
        row(id: nil, title: Self.session, detail: nil, running: false)

        ForEach(agents) { agent in
          row(id: agent.id, title: agent.name, detail: Self.detail(agent), running: agent.state == .running)
        }
      }
      .popoverKeys([""] + agents.map(\.id), highlighted: $highlighted, close: { open = false }) {
        pick($0.isEmpty ? nil : $0)
      }
      .onAppear { highlighted = shownId ?? "" }
    }

    private func row(id: String?, title: String, detail: String?, running: Bool) -> some View {
      PopoverRow(title, detail: detail, selected: id == shownId, highlighted: highlighted == id ?? "") {
        pick(id)
      } lead: {
        if running {
          LoadingRing(size: .small)
        } else {
          Image(systemName: id == nil ? "bubble.left.and.text.bubble.right" : "point.3.connected.trianglepath.dotted")
            .foregroundStyle(Palette.muted)
        }
      }
    }

    private func pick(_ id: String?) {
      open = false
      onSelect(id)
    }
  #else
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
  #endif

  private static func detail(_ agent: TerminalChatAgent) -> String {
    [agent.state == .running ? "Running" : "Done", agent.description].compactMap { $0 }.joined(separator: " · ")
  }

  private static func summary(_ agents: [TerminalChatAgent]) -> String {
    let running = agents.filter { $0.state == .running }.count

    return running == 0 ? "No subagent running" : running == 1 ? "1 subagent running" : "\(running) subagents running"
  }
}
