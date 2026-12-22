import SwiftUI
import VisorKit

struct OpenAgent {
  var shown: String?
  let open: (StageAgent) -> Void

  func callAsFunction(_ agent: StageAgent) { open(agent) }
}

extension EnvironmentValues {
  @Entry var openAgent = OpenAgent { _ in }
}

extension View {
  func opensAgents(_ agent: Binding<StageAgent?>) -> some View {
    environment(\.openAgent, OpenAgent(shown: agent.wrappedValue?.id) { agent.wrappedValue = $0 })
  }
}

struct SubagentDrawer: View {
  @Environment(AppModel.self) private var app
  @Environment(ConversationModel.self) private var model
  @Environment(\.windowVisibility) private var window
  @State private var feed: SubagentFeed
  @State private var showing = Showing.transcript
  @State private var switching = false
  private let close = DetailDismiss()
  let open: (StageAgent) -> Void

  private enum Showing: Hashable {
    case transcript, result
  }

  init(agent: StageAgent, open: @escaping (StageAgent) -> Void) {
    _feed = State(initialValue: SubagentFeed(agent: agent))
    self.open = open
  }

  var body: some View {
    let current = feed.current(model)

    VStack(spacing: 0) {
      header(current)

      if current.summary != nil {
        DeskSegments(
          label: "Show", selection: $showing, choices: [(.transcript, "Transcript"), (.result, "Result")]
        )
        .frame(maxWidth: .infinity)
        .padding(.vertical, Space.sm)

        SidebarDivider()
      }

      if showing == .result, let summary = current.summary {
        ScrollView {
          MarkdownText(text: summary)
            .textSelection(.enabled)
            .padding(.horizontal, SubagentLook.side)
            .padding(.vertical, SubagentLook.top)
            .frame(maxWidth: .infinity, alignment: .leading)
        }
        .scrollEdgeFades()
      } else {
        SubagentTranscript(feed: feed)
      }

      if current.council != nil, !current.running {
        Text("This council member has finished. Message the primary agent to follow up.")
          .font(.system(size: 13))
          .foregroundStyle(Palette.dim)
          .frame(maxWidth: .infinity, alignment: .leading)
          .padding(.horizontal, SubagentLook.side)
          .padding(.vertical, Space.sm)
          .overlay(alignment: .top) { Rectangle().fill(Palette.borderSubtle).frame(height: 1) }
      }

      footer(current)
    }
    .frame(minWidth: 0, maxWidth: .infinity, maxHeight: .infinity, alignment: .top)
    .floatingPanel()
    .padding([.horizontal, .bottom], Space.floatInset)
    .focusSection()
    .composerControls()
    .environment(\.mediaClient, .resolved(model.client))
    .task(id: feed.pollKey(model)) { await feed.poll(model, in: window, model.client.map { app.queries(for: $0) }) }
    .presentsArtifacts()
    .keepsTranscriptRows()
    .accessibilityElement(children: .contain)
    .accessibilityLabel("Subagent \(current.name)")
  }

  private func header(_ current: StageAgent) -> some View {
    DrawerHeader {
      SubagentIcon(icon: current.icon, role: current.role, color: current.color, size: 18)
        .frame(width: 36, height: 36)
        .background(Palette.named(current.tone).opacity(0.16), in: .rect(cornerRadius: 11))
    } title: {
      VStack(alignment: .leading, spacing: 2) {
        title(current)

        ViewThatFits(in: .horizontal) {
          status(current, places: true, runtime: true)
          status(current, places: false, runtime: true)
          status(current, places: false, runtime: false)
        }
        .font(.system(size: 14))
        .foregroundStyle(Palette.muted)
        .lineLimit(1)
      }
    } actions: {
      EmptyView()
    }
  }

  private func status(_ current: StageAgent, places: Bool, runtime: Bool) -> some View {
    HStack(spacing: 6) {
      Text(current.statusLabel).foregroundStyle(statusColor(current))

      if places, let stage = current.stage { Text("· \(model.ticket?.stageName(stage) ?? stage)") }

      if places, current.background == true { Text("· Background") }

      if runtime, current.model != nil || current.thinking != nil {
        Text("·")
        AgentRuntime(model: current.model, thinking: current.thinking)
      }
    }
  }

  @ViewBuilder private func title(_ current: StageAgent) -> some View {
    let agents = model.snapshot?.helpers ?? []
    let name = Text(current.name).font(.system(size: 16, weight: .semibold)).foregroundStyle(Palette.text)
      .lineLimit(1)

    if agents.count > 1 {
      Button {
        switching.toggle()
      } label: {
        HStack(spacing: Space.xs - 2) {
          name
          Image(systemName: "chevron.down").font(.system(size: 10, weight: .bold)).foregroundStyle(Palette.muted)
        }
        .contentShape(.rect)
      }
      .buttonStyle(.plain)
      .fixedSize()
      .anchoredPopover(isPresented: $switching, arrowEdge: .bottom) {
        SubagentList(agents: agents, shown: current.id, open: open) { switching = false }
      }
      .help("Switch to another subagent")
    } else {
      name
    }
  }

  private func footer(_ current: StageAgent) -> some View {
    DrawerFooter {
      if let summary = current.summary {
        Button("Copy result") { Clipboard.copy(summary) }

        Button("Ask a follow-up") {
          model.quote = summary
          close()
        }
        .help("Quote the result in your next message to Visor")
      }
    }
  }

  private func statusColor(_ current: StageAgent) -> Color {
    if current.running { return Palette.yellow }

    return current.blocked ? Palette.red : Palette.accent
  }
}
