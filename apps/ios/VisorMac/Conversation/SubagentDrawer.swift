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
  func agentDrawer(_ agent: Binding<StageAgent?>) -> some View {
    modifier(AgentDrawerHost(agent: agent))
  }
}

private struct AgentDrawerHost: ViewModifier {
  @Binding var agent: StageAgent?
  @Environment(\.accessibilityReduceMotion) private var still

  func body(content: Content) -> some View {
    content
      .environment(\.openAgent, OpenAgent(shown: agent?.id) { agent = $0 })
      .overlay(alignment: .trailing) {
        ZStack(alignment: .trailing) {
          if agent != nil {
            Color.black.opacity(0.12)
              .ignoresSafeArea()
              .contentShape(.rect)
              .onTapGesture { agent = nil }
              .accessibilityHidden(true)
              .transition(DeskMotion.scrim)
          }

          if let shown = agent {
            SubagentDrawer(agent: shown) {
              agent = $0
            } close: {
              agent = nil
            }
            .id(shown.id)
            .containerRelativeFrame(.horizontal) { width, _ in min(max(width * 0.36, 560), 900) }
            .padding(10)
            .transition(DeskMotion.sheet(from: .trailing, still: still))
          }
        }
        .animation(DeskMotion.fade, value: agent == nil)
      }
  }
}

private struct SubagentDrawer: View {
  @Environment(ConversationModel.self) private var model
  @Environment(\.windowVisibility) private var window
  @State private var feed: SubagentFeed
  @State private var showing = Showing.transcript
  let open: (StageAgent) -> Void
  let close: () -> Void

  private enum Showing: Hashable {
    case transcript, result
  }

  init(agent: StageAgent, open: @escaping (StageAgent) -> Void, close: @escaping () -> Void) {
    _feed = State(initialValue: SubagentFeed(agent: agent))
    self.open = open
    self.close = close
  }

  var body: some View {
    let current = feed.current(model)

    VStack(spacing: 0) {
      header(current)

      Divider().overlay(Palette.borderSubtle)

      if showing == .result, let summary = current.summary {
        ScrollView {
          MarkdownText(text: summary)
            .textSelection(.enabled)
            .padding(.horizontal, SubagentLook.side)
            .padding(.vertical, SubagentLook.top)
            .frame(maxWidth: .infinity, alignment: .leading)
        }
      } else {
        SubagentTranscript(feed: feed)
      }

      footer(current)
    }
    .floatingPanel(radius: 22, fill: Palette.bg).composerControls()
    .environment(\.mediaClient, .resolved(model.client))
    .task(id: feed.pollKey(model)) { await feed.poll(model, in: window) }
    .presentsArtifacts()
    .keepsTranscriptRows()
    .accessibilityElement(children: .contain)
    .accessibilityLabel("Subagent \(current.name)")
    .accessibilityAddTraits(.isModal)
  }

  private func header(_ current: StageAgent) -> some View {
    HStack(spacing: 14) {
      SubagentIcon(icon: current.icon, role: current.role, color: current.color, size: 18)
        .frame(width: 36, height: 36)
        .background(Palette.named(current.tone).opacity(0.16), in: .rect(cornerRadius: 11))

      VStack(alignment: .leading, spacing: 2) {
        title(current)

        HStack(spacing: 6) {
          Text(current.statusLabel).foregroundStyle(current.blocked ? Palette.red : Palette.muted)

          if current.background == true { Text("· Background") }

          if current.model != nil || current.thinking != nil {
            Text("·")
            AgentRuntime(agent: current)
          }
        }
        .font(.system(size: 12.5))
        .foregroundStyle(Palette.muted)
        .lineLimit(1)
      }
      .frame(maxWidth: .infinity, alignment: .leading)

      if current.summary != nil {
        DeskSegments(
          label: "Show", selection: $showing, choices: [(.transcript, "Transcript"), (.result, "Result")])
      }

      Button("Close", systemImage: "xmark", action: close)
        .labelStyle(.iconOnly)
        .font(.system(size: 13, weight: .semibold))
        .foregroundStyle(Palette.muted)
        .frame(width: 34, height: 34)
        .background(Palette.text.opacity(0.08), in: .circle)
        .contentShape(.circle)
        .buttonStyle(.plain)
        .keyboardShortcut(.cancelAction)
        .help("Close (Esc)")
    }
    .padding(.leading, 26)
    .padding(.trailing, 22)
    .frame(height: 72)
  }

  @ViewBuilder private func title(_ current: StageAgent) -> some View {
    let agents = model.snapshot?.helpers ?? []
    let name = Text(current.name).font(.system(size: 16, weight: .semibold)).foregroundStyle(Palette.text)
      .lineLimit(1)

    if agents.count > 1 {
      Menu {
        ForEach(agents) { item in
          Toggle(isOn: Binding(get: { item.id == current.id }, set: { _ in open(item) })) {
            Text(item.name)
            Text(item.statusLabel)
          }
        }
      } label: {
        HStack(spacing: Space.xs - 2) {
          name
          Image(systemName: "chevron.down").font(.system(size: 10, weight: .bold)).foregroundStyle(Palette.muted)
        }
        .contentShape(.rect)
      }
      .menuStyle(.button)
      .buttonStyle(.plain)
      .menuIndicator(.hidden)
      .fixedSize()
      .help("Switch to another subagent")
    } else {
      name
    }
  }

  @ViewBuilder private func footer(_ current: StageAgent) -> some View {
    let steerable = current.running || current.council == nil
    let field = steerable && showing == .transcript

    if current.summary != nil || !steerable {
      HStack(spacing: Space.xs) {
        Text(
          steerable
            ? "Esc or a click outside closes it."
            : "This council member has finished. Message the primary agent to follow up."
        )
        .font(.system(size: 13))
        .foregroundStyle(Palette.dim)
        .frame(maxWidth: .infinity, alignment: .leading)

        if let summary = current.summary {
          Button("Copy result") { Clipboard.copy(summary) }

          Button("Ask a follow-up") {
            model.quote = summary
            close()
          }
          .help("Quote the result in your next message to Visor")
        }
      }
      .buttonStyle(BoardButtonStyle())
      .padding(.horizontal, 26)
      .padding(.top, field ? 0 : Space.md)
      .padding(.bottom, Space.lg)
      .overlay(alignment: .top) {
        if !field { Rectangle().fill(Palette.text.opacity(0.07)).frame(height: 1) }
      }
    }
  }
}
