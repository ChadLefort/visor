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
        Text(icon)
          .font(.custom(Fonts.glyphs, size: size))
      } else {
        Image(systemName: Self.fallbackSymbol(for: role))
          .font(.system(size: size * 0.9, weight: .medium))
      }
    }
    .foregroundStyle(Palette.named(StageAgent.tone(color)))
    .accessibilityHidden(true)
  }

  private static func fallbackSymbol(for role: String?) -> String {
    switch role {
    case "reviewer": "magnifyingglass"
    case "implementer": "hammer"
    case "investigator": "safari"
    default: "cpu"
    }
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
  }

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
        ProgressView().controlSize(.mini).tint(featured.map { Palette.named($0.tone) } ?? Palette.accent)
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

      Image(systemName: trailing).font(.caption2.weight(.bold)).foregroundStyle(Palette.muted)
    }
    .font(.caption.weight(.semibold))
    .padding(.horizontal, 11)
    .frame(height: 32)
    .glassEffect(Palette.glass.interactive(), in: .capsule)
  }

  private static func detail(_ agent: StageAgent) -> String {
    let preview = agent.running ? agent.assignment : (agent.summary ?? agent.assignment)

    return [agent.statusLabel, preview].filter { !$0.isEmpty }.joined(separator: " · ")
  }
}

struct RunningSubagentsTail: View {
  let agents: [StageAgent]
  let onOpen: (StageAgent) -> Void

  var body: some View {
    VStack(alignment: .leading, spacing: 8) {
      ForEach(agents) { agent in
        Button {
          onOpen(agent)
        } label: {
          HStack(spacing: 8) {
            ProgressView().controlSize(.mini).tint(Palette.named(agent.tone))
            SubagentIcon(icon: agent.icon, role: agent.role, color: agent.color, size: 13)
            Text("\(agent.name) is working")
              .font(.footnote.weight(.medium))
              .foregroundStyle(Palette.named(agent.tone))
              .lineLimit(1)
            Spacer(minLength: 4)
            Image(systemName: "chevron.right")
              .font(.caption2.weight(.semibold))
              .foregroundStyle(Palette.dim)
          }
          .padding(.horizontal, 12)
          .padding(.vertical, 9)
          .background(Palette.panel, in: .rect(cornerRadius: 12))
          .overlay(
            RoundedRectangle(cornerRadius: 12)
              .strokeBorder(Palette.named(agent.tone).opacity(0.25), lineWidth: 1))
        }
        .buttonStyle(.plain)
      }
    }
  }
}

struct SubagentSheet: View {
  @Environment(ConversationModel.self) private var model
  @Environment(\.dismiss) private var dismiss
  let agent: StageAgent

  @State private var transcript: AgentTranscript?
  @State private var items: [TimelineItem] = []
  @State private var loading = true
  @State private var loadError: String?
  @State private var sendError: String?
  @State private var sending = false
  @State private var reply = ""
  @State private var refreshNonce = 0
  @State private var showAssignment = false
  @State private var atLatest = true

  private let bottomAnchor = "subagent-latest"

  private var snapshotAgent: StageAgent? { model.snapshot?.agents?.first { $0.id == agent.id } }

  private var current: StageAgent { transcript?.agent ?? snapshotAgent ?? agent }

  private var active: Bool { current.running || snapshotAgent?.running == true }

  private var canMessage: Bool { current.running || current.council == nil }

  private var lastBatchId: String? {
    items.last.flatMap { item in
      guard case .batch = item else { return nil }

      return item.id
    }
  }

  private var pollKey: String {
    "\(agent.id):\(snapshotAgent?.status ?? agent.status):\(model.client == nil):\(refreshNonce)"
  }

  private var tailKey: String {
    "\(items.count):\(items.last?.id ?? ""):\(transcript?.partial.count ?? 0):\(current.status)"
  }

  var body: some View {
    NavigationStack {
      ScrollViewReader { proxy in
        ScrollView {
          LazyVStack(alignment: .leading, spacing: 16) {
            assignmentCard

            if let loadError {
              errorCard(loadError) { refreshNonce += 1 }
            }

            if loading && transcript == nil {
              HStack(spacing: 8) {
                ProgressView().controlSize(.small).tint(Palette.named(current.tone))
                Text("Loading conversation…").font(.footnote).foregroundStyle(Palette.muted)
              }
              .padding(.vertical, 8)
            } else if items.isEmpty && (transcript?.partial.isEmpty ?? true) {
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
              ForEach(items) { item in
                TimelineRow(item: item, lastBatch: item.id == lastBatchId).id(item.id)
              }

              if let partial = transcript?.partial, !partial.isEmpty {
                AssistantMessage(text: partial, assistantName: current.name) {
                  SubagentBadge(agent: current, side: 26)
                }
              } else if current.running, transcript?.tools.isEmpty ?? true {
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
          .padding(.horizontal, 16)
          .padding(.vertical, 12)
        }
        .defaultScrollAnchor(.bottom, for: .initialOffset)
        .defaultScrollAnchor(atLatest ? .bottom : .top, for: .sizeChanges)
        .scrollDismissesKeyboard(.immediately)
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
      .screenBackground()
      .pinnedBar(.bottom, inset: false) { composerBar }
      .navigationBarTitleDisplayMode(.inline)
      .toolbar {
        ToolbarItem(placement: .topBarLeading) {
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
            Text(headerSubtitle)
              .font(.caption2)
              .foregroundStyle(Palette.muted)
              .lineLimit(1)
          }
        }
      }
    }
    .environment(\.mediaClient, .resolved(model.client))
    .task(id: pollKey) { await pollTranscript() }
    .presentationDetents([.large])
  }

  private var headerSubtitle: String {
    [
      current.statusLabel,
      current.background == true ? "Background" : "Foreground",
      current.model,
      current.thinking,
    ]
    .compactMap { $0 }
    .joined(separator: " · ")
  }

  private var assignmentCard: some View {
    DisclosureGroup(isExpanded: $showAssignment) {
      MarkdownText(text: current.assignment)
        .padding(.top, 6)
    } label: {
      Text("Assignment")
        .font(.footnote.weight(.semibold))
        .foregroundStyle(Palette.muted)
    }
    .tint(Palette.muted)
    .padding(14)
    .frame(maxWidth: .infinity, alignment: .leading)
    .background(Palette.panelDark, in: .rect(cornerRadius: 14))
  }

  @ViewBuilder
  private var composerBar: some View {
    if canMessage {
      VStack(alignment: .leading, spacing: 6) {
        if let sendError {
          Text(sendError)
            .font(.caption)
            .foregroundStyle(Palette.red)
            .padding(.horizontal, 8)
        }

        HStack {
          TextField(current.running ? "Message \(current.name)" : "Resume \(current.name)", text: $reply)
            .padding(.horizontal, 16)
            .padding(.vertical, 12)
            .glassEffect(Palette.glass.interactive(), in: .capsule)
            .disabled(sending)
          Button("Send", systemImage: "arrow.up") {
            Task { await sendMessage() }
          }
          .labelStyle(.iconOnly)
          .buttonStyle(.glassProminent)
          .foregroundStyle(Palette.onAccent)
          .buttonBorderShape(.circle)
          .disabled(sending || reply.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty)
        }
      }
      .padding(.horizontal, 16)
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

  private func pollTranscript() async {
    guard let client = model.client else { return }

    while !Task.isCancelled {
      await fetchOnce(from: client)

      guard active else { return }

      try? await Task.sleep(for: .milliseconds(1500))
    }
  }

  private func fetchOnce(from client: VisorClient) async {
    do {
      let next = try await client.agentTranscript(agent.id, in: model.key)

      transcript = next
      items = Timeline.items(next.logMessages, tools: next.tools)
      loadError = nil

      if loading && items.isEmpty && next.partial.isEmpty { showAssignment = true }
    } catch is CancellationError {
      return
    } catch {
      loadError = error.localizedDescription
    }

    loading = false
  }

  private func sendMessage() async {
    let text = reply.trimmingCharacters(in: .whitespacesAndNewlines)

    guard !text.isEmpty, let client = model.client else { return }

    sending = true
    sendError = nil
    reply = ""

    do {
      try await client.messageAgent(agent.id, text, in: model.key)
      refreshNonce += 1
    } catch {
      reply = text
      sendError = error.localizedDescription
    }

    sending = false
  }
}
