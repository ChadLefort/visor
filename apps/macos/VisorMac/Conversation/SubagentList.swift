import SwiftUI
import VisorKit

struct SubagentList: View {
  let agents: [StageAgent]
  let open: (StageAgent) -> Void
  let close: () -> Void
  private let shown: String?
  @State private var highlighted: String?

  init(
    agents: [StageAgent], shown: String? = nil, open: @escaping (StageAgent) -> Void, close: @escaping () -> Void
  ) {
    self.agents = agents
    self.shown = shown
    self.open = open
    self.close = close
    _highlighted = State(initialValue: shown)
  }

  var body: some View {
    ScrollViewReader { scroll in
      PopoverPanel(width: 380) {
        PopoverHeading("Subagents")

        ForEach(agents) { agent in
          PopoverRow(agent.name, detail: Self.detail(agent), highlighted: highlighted == agent.id) {
            choose(agent)
          } lead: {
            SubagentBadge(agent: agent, side: 22)
          } trailing: {
            SubagentStatusMark(agent: agent)
          }
          .itemActions {
            Button("Open", systemImage: "sidebar.right") { choose(agent) }
            Button("Copy assignment", systemImage: "doc.on.doc") { Clipboard.copy(agent.assignment) }

            if let summary = agent.summary {
              Button("Copy result", systemImage: "doc.on.clipboard") { Clipboard.copy(summary) }
            }
          }
        }

        Text("↩ opens its drawer · esc closes")
          .font(.mono(.caption))
          .foregroundStyle(Palette.dim)
          .padding(.horizontal, Space.sm)
          .padding(.top, 6)
          .padding(.bottom, 4)
      }
      .onAppear { scroll.scrollTo(shown, anchor: .center) }
      .onChange(of: highlighted) { _, next in scroll.scrollTo(next) }
    }
    .popoverKeys(
      agents.map(\.id), highlighted: $highlighted, vim: true, close: close,
      choose: { id in
        if let agent = agents.first(where: { $0.id == id }) { choose(agent) }
      })
  }

  private func choose(_ agent: StageAgent) {
    close()
    open(agent)
  }

  private static func detail(_ agent: StageAgent) -> String {
    let preview = agent.running ? agent.assignment : (agent.summary ?? agent.assignment)
    let firstLine = String(preview.prefix { !$0.isNewline })

    return [agent.statusLabel, firstLine].filter { !$0.isEmpty }.joined(separator: " · ")
  }
}

struct SubagentStatusMark: View {
  let agent: StageAgent

  var body: some View {
    if agent.running {
      LoadingRing(size: .small, tint: Palette.named(agent.tone), calm: true)
    } else if agent.blocked {
      Image(systemName: "exclamationmark.circle")
        .font(.system(size: 14, weight: .medium))
        .foregroundStyle(Palette.red)
    } else {
      Image(systemName: "checkmark")
        .font(.system(size: 13, weight: .bold))
        .foregroundStyle(Palette.accent)
    }
  }
}
