import SwiftUI
import VisorKit

struct SubagentIcon: View {
  let icon: String?
  let role: String?
  let color: String?
  var size: CGFloat = 15

  var body: some View {
    Group {
      if let icon, !icon.isEmpty {
        let _ = Fonts.registerGlyphs()

        Text(icon)
          .font(.custom(Fonts.glyphs, size: size))
      } else {
        Image(systemName: role.flatMap(StageAgent.symbol(role:)) ?? "cpu")
          .font(.system(size: size * 0.9, weight: .medium))
      }
    }
    .foregroundStyle(Palette.named(StageAgent.tone(color)))
    .accessibilityHidden(true)
  }
}

struct SubagentBadge: View {
  let agent: StageAgent
  var side: CGFloat = 34

  var body: some View {
    let tint = Palette.named(agent.tone)

    SubagentIcon(icon: agent.icon, role: agent.role, color: agent.color, size: side * 0.48)
      .frame(width: side, height: side)
      .background(tint.opacity(0.14), in: .circle)
  }
}

struct ConversationAgentPill: View {
  let agents: [StageAgent]
  let onOpen: (StageAgent) -> Void

  var body: some View {
    #if os(macOS)
      MacAgentPill(agents: agents, onOpen: onOpen)
    #else
      if agents.count == 1, let only = agents.first {
        Button {
          onOpen(only)
        } label: {
          pillLabel(trailing: "chevron.right")
        }
        .buttonStyle(.plain)
        .accessibilityLabel(accessibilityText)
      } else {
        Menu {
          Section("Subagents") {
            ForEach(agents) { agent in
              Button {
                onOpen(agent)
              } label: {
                Text(agent.name)
                Text(Self.detail(agent))
              }
            }
          }
        } label: {
          pillLabel(trailing: "chevron.down")
        }
        .accessibilityLabel(accessibilityText)
      }
    #endif
  }

  #if !os(macOS)
    private var running: [StageAgent] { agents.filter(\.running) }

    private var featured: StageAgent? { running.count == 1 ? running.first : (agents.count == 1 ? agents.first : nil) }

    private var title: String {
      if let featured { return featured.name }

      return running.isEmpty ? "Agents" : "\(running.count) working"
    }

    private var countText: String? {
      guard agents.count > 1 else { return nil }

      return featured != nil ? "+\(agents.count - 1)" : "\(agents.count)"
    }

    private var accessibilityText: String {
      running.isEmpty
        ? "\(agents.count) subagent\(agents.count == 1 ? "" : "s")"
        : "\(running.count) subagent\(running.count == 1 ? "" : "s") working"
    }

    private func pillLabel(trailing: String) -> some View {
      HStack(spacing: 6) {
        if !running.isEmpty {
          LoadingRing(size: .mini, tint: featured.map { Palette.named($0.tone) } ?? Palette.accent)
        }

        if let featured {
          SubagentIcon(icon: featured.icon, role: featured.role, color: featured.color, size: 13)
        } else {
          Image(systemName: "point.3.connected.trianglepath.dotted")
            .foregroundStyle(running.isEmpty ? Palette.text : Palette.accent)
        }

        Text(title)
          .foregroundStyle(featured.map { Palette.named($0.tone) } ?? Palette.text)
          .lineLimit(1)

        if let countText { Text(countText).foregroundStyle(Palette.dim) }

        Image(systemName: trailing).font(ChatFont.caption2.weight(.bold)).foregroundStyle(Palette.muted)
      }
      .font(ChatFont.caption.weight(.semibold))
      .padding(.horizontal, 11)
      .frame(height: 32)
      .glassEffect(Palette.glass.interactive(), in: .capsule)
    }

    private static func detail(_ agent: StageAgent) -> String {
      let preview = agent.running ? agent.assignment : (agent.summary ?? agent.assignment)

      return [agent.statusLabel, preview].filter { !$0.isEmpty }.joined(separator: " · ")
    }
  #endif
}

@Observable
final class SubagentFeed {
  let agent: StageAgent
  private(set) var transcript: AgentTranscript?
  private(set) var items: [TimelineItem] = []
  private(set) var loading = true
  private(set) var loadError: String?
  var refreshNonce = 0
  var showAssignment = false

  init(agent: StageAgent) { self.agent = agent }

  func snapshotAgent(_ model: ConversationModel) -> StageAgent? {
    model.snapshot?.agents?.first { $0.id == agent.id }
  }

  func current(_ model: ConversationModel) -> StageAgent { transcript?.agent ?? snapshotAgent(model) ?? agent }

  func pollKey(_ model: ConversationModel) -> String {
    "\(agent.id):\(snapshotAgent(model)?.status ?? agent.status):\(model.client == nil):\(refreshNonce)"
  }

  func subtitle(_ model: ConversationModel) -> String {
    let current = current(model)

    return [
      current.statusLabel,
      current.background == true ? "Background" : "Foreground",
      current.model,
      current.thinking,
    ]
    .compactMap { $0 }
    .joined(separator: " · ")
  }

  func poll(_ model: ConversationModel, in window: WindowVisibility, _ queries: QueryStore?) async {
    guard let queries else { return }

    let read = queries[ChatsService.agentTranscript(agent.id, in: model.key)]

    await read.load()

    while !Task.isCancelled {
      show(read)

      guard current(model).running || snapshotAgent(model)?.running == true else { return }

      try? await Task.sleep(for: .milliseconds(1500))
      await window.seen()
      await read.refresh()
    }
  }

  private func show(_ read: Cached<AgentTranscript>) {
    if let next = read.value {
      transcript = next
      items = Timeline.items(next.messages, tools: next.tools)
      loadError = nil

      if loading && items.isEmpty && next.partial.isEmpty { showAssignment = true }
    } else if let problem = read.problem {
      loadError = problem
    }

    loading = false
  }
}

struct SubagentSheet: View {
  @Environment(AppModel.self) private var app
  @Environment(ConversationModel.self) private var model
  @Environment(\.windowVisibility) private var window
  @Environment(\.dismiss) private var dismiss
  @State private var feed: SubagentFeed

  init(agent: StageAgent) { _feed = State(initialValue: SubagentFeed(agent: agent)) }

  var body: some View {
    let current = feed.current(model)

    NavigationStack {
      SubagentTranscript(feed: feed)
        .inlineBarTitle()
        .toolbar {
          ToolbarItem(placement: .barClose) {
            Button("Close", systemImage: "xmark") { dismiss() }
          }
          ToolbarItem(placement: .principal) {
            VStack(spacing: 1) {
              HStack(spacing: 5) {
                SubagentIcon(icon: current.icon, role: current.role, color: current.color, size: 14)
                Text(current.name)
                  .font(.headline)
                  .foregroundStyle(Palette.named(current.tone))
                  .lineLimit(1)
              }
              Text(feed.subtitle(model))
                .font(.caption2)
                .foregroundStyle(Palette.muted)
                .lineLimit(1)
            }
          }
        }
    }
    .environment(\.mediaClient, .resolved(model.client))
    .task(id: feed.pollKey(model)) { await feed.poll(model, in: window, model.client.map { app.queries(for: $0) }) }
    .presentsArtifacts()
    .keepsTranscriptRows()
    .drawer([.large])
  }
}

struct SubagentTranscript: View {
  @Environment(ConversationModel.self) private var model
  @Bindable var feed: SubagentFeed
  @State private var sendError: String?
  @State private var sending = false
  @State private var reply = ""
  @State private var atLatest = true

  private let bottomAnchor = "subagent-latest"

  private var current: StageAgent { feed.current(model) }

  private var canMessage: Bool { current.running || current.council == nil }

  private var tailKey: String {
    "\(feed.items.count):\(feed.items.last?.id ?? ""):\(feed.transcript?.partial.count ?? 0):\(current.status)"
  }

  var body: some View {
    Group {
      if feed.loading && feed.transcript == nil {
        VStack(alignment: .leading, spacing: SubagentLook.gap) {
          assignmentCard
          TranscriptGhost()
        }
        .padding(.horizontal, SubagentLook.side)
        .padding(.vertical, SubagentLook.top)
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .top)
      } else {
        ScrollViewReader { proxy in
          ScrollView {
            // oxlint-disable-next-line visor/comments -- SwiftUI's LazyVStack opens blank under a bottom initial anchor until scrolled, since it estimates unrendered row heights
            VStack(alignment: .leading, spacing: SubagentLook.gap) {
              assignmentCard

              if let loadError = feed.loadError {
                errorCard(loadError) { feed.refreshNonce += 1 }
              }

              if feed.items.isEmpty && (feed.transcript?.partial.isEmpty ?? true) {
                if let summary = current.summary {
                  AssistantMessage(text: summary, assistantName: current.name) {
                    SubagentBadge(agent: current, side: 26)
                  }
                } else if current.running {
                  Label("Working", systemImage: "circle.fill")
                    .labelStyle(WorkingLabel())
                    .foregroundStyle(Palette.muted)
                }
              } else {
                ForEach(feed.items) { item in
                  TimelineRow(item: item).id(item.id)
                }

                if let partial = feed.transcript?.partial, !partial.isEmpty {
                  AssistantMessage(text: partial, assistantName: current.name) {
                    SubagentBadge(agent: current, side: 26)
                  }
                } else if current.running, feed.transcript?.tools.isEmpty ?? true {
                  Label("Working", systemImage: "circle.fill")
                    .labelStyle(WorkingLabel())
                    .foregroundStyle(Palette.muted)
                }
              }

              Text("\(current.name) reports to the conversation, not to you.")
                .font(.footnote)
                .foregroundStyle(Palette.dim)
                .frame(maxWidth: .infinity)
                .padding(.top, 4)

              Color.clear.frame(height: 1).id(bottomAnchor)
            }
            .padding(.horizontal, SubagentLook.side)
            .padding(.vertical, SubagentLook.top)
          }
          .defaultScrollAnchor(.bottom, for: .initialOffset)
          .defaultScrollAnchor(atLatest ? .bottom : .top, for: .sizeChanges)
          .scrollDismissesKeyboard(.immediately)
          .scrollEdgeFades()
          .onScrollGeometryChange(for: Bool.self) { geometry in
            geometry.contentSize.height <= geometry.visibleRect.height + 24
              || geometry.visibleRect.maxY >= geometry.contentSize.height - 120
          } action: { _, near in
            atLatest = near
          }
          .onChange(of: tailKey) { _, _ in
            guard atLatest else { return }

            Task { @MainActor in
              await Task.yield()
              proxy.scrollTo(bottomAnchor, anchor: .bottom)
            }
          }
        }
      }
    }
    .screenBackground()
    .pinnedBar(.bottom, inset: false) { composerBar }
  }

  private var assignmentCard: some View {
    SubagentTask(assignment: current.assignment, expanded: $feed.showAssignment)
  }

  @ViewBuilder
  private var composerBar: some View {
    if canMessage {
      SubagentReplyField(
        prompt: current.running ? "Message \(current.name)" : "Resume \(current.name)", text: $reply,
        sending: sending, error: sendError
      ) {
        await sendMessage()
      }
    }
  }

  private func errorCard(_ message: String, retry: @escaping () -> Void) -> some View {
    HStack(spacing: 10) {
      Image(systemName: "exclamationmark.triangle").foregroundStyle(Palette.red)
      Text(message).font(.footnote).foregroundStyle(Palette.text)
      Spacer()
      Button("Retry", action: retry).font(.footnote.weight(.semibold)).buttonStyle(.glass)
    }
    .padding(12)
    .background(Palette.panelDark, in: .rect(cornerRadius: 12))
  }

  private func sendMessage() async {
    let text = reply.trimmingCharacters(in: .whitespacesAndNewlines)

    guard !text.isEmpty, let client = model.client else { return }

    sending = true
    sendError = nil
    reply = ""

    do {
      try await client.messageAgent(feed.agent.id, text, in: model.key)
      feed.refreshNonce += 1
    } catch {
      reply = text
      sendError = error.localizedDescription
    }

    sending = false
  }
}
