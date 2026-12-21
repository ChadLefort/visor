import SwiftUI
import VisorKit

struct MacAgentPill: View {
  let agents: [StageAgent]
  let onOpen: (StageAgent) -> Void
  @State private var menuOpen = false
  @State private var highlighted: String?

  private var running: [StageAgent] { agents.filter(\.running) }

  private var featured: StageAgent? {
    running.count == 1 ? running.first : (agents.count == 1 ? agents.first : nil)
  }

  private var shownBadges: [StageAgent] {
    Array((running.isEmpty ? agents : running).prefix(2))
  }

  private var title: String {
    if let featured { return featured.name }

    return running.isEmpty ? "Agents" : "\(running.count) working"
  }

  private var titleColor: Color {
    if let featured { return Palette.named(featured.tone) }

    return running.isEmpty ? Palette.text : Palette.accent
  }

  private var countText: String? {
    guard agents.count > 1 else { return nil }

    if running.isEmpty { return "\(agents.count)" }

    let rest = agents.count - running.count

    return rest > 0 ? "+\(rest)" : nil
  }

  private var accessibilityText: String {
    running.isEmpty
      ? "\(agents.count) subagent\(agents.count == 1 ? "" : "s")"
      : "\(running.count) subagent\(running.count == 1 ? "" : "s") working"
  }

  var body: some View {
    if agents.count == 1, let only = agents.first {
      Button {
        onOpen(only)
      } label: {
        chipLabel(trailing: "chevron.right")
      }
      .buttonStyle(.plain)
      .help("Open \(only.name)")
      .accessibilityLabel(accessibilityText)
    } else {
      Button {
        menuOpen.toggle()
      } label: {
        chipLabel(trailing: "chevron.down")
      }
      .buttonStyle(.plain)
      .help("Subagents")
      .accessibilityLabel(accessibilityText)
      .anchoredPopover(isPresented: $menuOpen, arrowEdge: .bottom) {
        menu
      }
      #if DEBUG
        .showsForCapture("agents", ready: agents.count > 1) { menuOpen = true }
      #endif
    }
  }

  private func chipLabel(trailing: String) -> some View {
    HStack(spacing: 8) {
      if !running.isEmpty {
        LoadingRing(size: .small, tint: featured.map { Palette.named($0.tone) } ?? Palette.accent)
      }

      HStack(spacing: -6) {
        ForEach(shownBadges) { agent in
          SubagentBadge(agent: agent, side: 22)
            .overlay { Circle().stroke(Palette.panel, lineWidth: 2) }
        }
      }

      Text(title)
        .font(.system(size: 13.5, weight: .medium))
        .foregroundStyle(titleColor)
        .lineLimit(1)

      if let countText {
        Text(countText)
          .font(.mono(12, weight: .medium))
          .foregroundStyle(Palette.dim)
      }

      Image(systemName: trailing)
        .font(.system(size: 11, weight: .semibold))
        .foregroundStyle(Palette.muted)
    }
    .padding(.leading, 10)
    .padding(.trailing, 12)
    .frame(height: 34)
    .controlGlass(in: .capsule, tint: menuOpen ? Palette.accent.opacity(0.18) : nil)
    .contentShape(.capsule)
    .fixedSize()
  }

  private var menu: some View {
    PopoverPanel(width: 380) {
      PopoverHeading("Subagents")

      ForEach(agents) { agent in
        PopoverRow(
          agent.name, detail: Self.detail(agent), highlighted: highlighted == agent.id
        ) {
          open(agent)
        } lead: {
          SubagentBadge(agent: agent, side: 22)
        } trailing: {
          statusMark(agent)
        }
        .itemActions {
          Button("Open", systemImage: "sidebar.right") { open(agent) }
          Button("Copy Assignment", systemImage: "doc.on.doc") { Clipboard.copy(agent.assignment) }

          if let summary = agent.summary {
            Button("Copy Result", systemImage: "doc.on.clipboard") { Clipboard.copy(summary) }
          }
        }
      }

      Text("↩ opens its drawer · esc closes")
        .font(.mono(12))
        .foregroundStyle(Palette.dim)
        .padding(.horizontal, Space.sm)
        .padding(.top, 6)
        .padding(.bottom, 4)
    }
    .popoverKeys(
      agents.map(\.id), highlighted: $highlighted, vim: true, close: { menuOpen = false },
      choose: { id in
        if let agent = agents.first(where: { $0.id == id }) { open(agent) }
      })
  }

  @ViewBuilder
  private func statusMark(_ agent: StageAgent) -> some View {
    if agent.running {
      LoadingRing(size: .small, tint: Palette.named(agent.tone))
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

  private func open(_ agent: StageAgent) {
    menuOpen = false
    onOpen(agent)
  }

  private static func detail(_ agent: StageAgent) -> String {
    let preview = agent.running ? agent.assignment : (agent.summary ?? agent.assignment)
    let firstLine = String(preview.prefix { !$0.isNewline })

    return [agent.statusLabel, firstLine].filter { !$0.isEmpty }.joined(separator: " · ")
  }
}
