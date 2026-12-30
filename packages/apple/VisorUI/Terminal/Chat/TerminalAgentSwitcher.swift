import SwiftUI
import VisorKit

struct TerminalAgentSwitcher: View {
  let snapshot: TerminalChatSnapshot
  let onSelect: (String?) -> Void

  private static let session = "Main session"
  private static let icon = "point.3.connected.trianglepath.dotted"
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
        row(id: nil, title: Self.session, detail: summary)
        menus("Running workflows", runs(active: true))

        if !agents.isEmpty {
          Section("Subagents") {
            ForEach(agents) { agent in
              row(id: agent.id, title: agent.name, detail: Self.detail(agent))
            }
          }
        }

        menus("Past workflows", runs(active: false))
      } label: {
        chip
      }
      .accessibilityLabel("Agent: \(shownName)")
    #endif
  }

  private var agents: [TerminalChatAgent] { snapshot.agents }

  private var shownId: String? { snapshot.agentId }

  private var shownName: String {
    (agents + snapshot.runs.flatMap(\.agents)).first { $0.id == shownId }?.name ?? Self.session
  }

  private var running: Int {
    agents.filter { $0.state == .running }.count + runs(active: true).count
  }

  private var summary: String { running == 0 ? "Nothing running" : "\(running) running" }

  private func runs(active: Bool) -> [TerminalChatWorkflow] {
    snapshot.runs.filter { ($0.state == .running) == active }
  }

  private var chip: some View {
    HStack(spacing: 5) {
      Image(systemName: Self.icon)
        .foregroundStyle(running > 0 ? Palette.accent : Palette.text)
      Text(shownId == nil ? "Main" : shownName).lineLimit(1)
      Text("+\(agents.count + snapshot.runs.count)").foregroundStyle(Palette.dim)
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
        PopoverHeading("Agents", note: summary)
        row(id: nil, title: Self.session, detail: nil, running: false)
        sections(runs(active: true))

        if !agents.isEmpty {
          PopoverHeading("Subagents")
          rows(agents)
        }

        sections(runs(active: false))
      }
      .popoverKeys(order, highlighted: $highlighted, close: { open = false }) {
        pick($0.isEmpty ? nil : $0)
      }
      .onAppear { highlighted = shownId ?? "" }
    }

    private var order: [String] {
      let workflowAgents = { (active: Bool) in runs(active: active).flatMap(\.agents).map(\.id) }

      return [""] + workflowAgents(true) + agents.map(\.id) + workflowAgents(false)
    }

    private func sections(_ runs: [TerminalChatWorkflow]) -> some View {
      ForEach(runs) { run in
        PopoverHeading(run.name, note: run.progress)
        rows(run.agents)
      }
    }

    private func rows(_ agents: [TerminalChatAgent]) -> some View {
      ForEach(agents) { agent in
        row(id: agent.id, title: agent.name, detail: Self.detail(agent), running: agent.state == .running)
      }
    }

    private func row(id: String?, title: String, detail: String?, running: Bool) -> some View {
      PopoverRow(title, detail: detail, selected: id == shownId, highlighted: highlighted == id ?? "") {
        pick(id)
      } lead: {
        if running {
          LoadingRing(size: .small, calm: true)
        } else {
          Image(systemName: id == nil ? "bubble.left.and.text.bubble.right" : Self.icon)
            .foregroundStyle(Palette.muted)
        }
      }
    }

    private func pick(_ id: String?) {
      open = false
      onSelect(id)
    }
  #else
    @ViewBuilder
    private func menus(_ title: String, _ runs: [TerminalChatWorkflow]) -> some View {
      if !runs.isEmpty {
        Section(title) {
          ForEach(runs) { run in
            Menu {
              ForEach(run.agents) { agent in
                row(id: agent.id, title: agent.name, detail: Self.detail(agent))
              }
            } label: {
              Text(run.name)
              Text(run.progress)
            }
          }
        }
      }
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
  #endif

  private static func detail(_ agent: TerminalChatAgent) -> String {
    [agent.state.label, agent.description].compactMap { $0 }.joined(separator: " · ")
  }
}
