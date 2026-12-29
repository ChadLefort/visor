import SwiftUI
import VisorKit

// oxlint-disable-next-line visor/comments
/// Collection view cells don't inherit the SwiftUI environment, so everything the rows read is handed to each one here.
struct ConversationRows: View {
  @Environment(AppModel.self) private var app
  @Environment(ReplyVoice.self) private var voice: ReplyVoice?
  @Environment(CommitLinks.self) private var commitLinks: CommitLinks?
  @Environment(TranscriptRowState.self) private var rows
  @Environment(\.openURL) private var openURL
  @Environment(\.openArtifact) private var openArtifact
  @Environment(\.mediaClient) private var mediaClient
  @Environment(\.windowVisibility) private var window
  #if os(macOS)
    @Environment(\.dynamicTypeSize) private var typeSize
    @Environment(MentionLists.self) private var mentions: MentionLists?
    @State private var prewarmer = TranscriptPrewarmer()
    @State private var reuseKinds = ReuseKindCache()
  #endif
  let model: ConversationModel
  let scroll: TranscriptScroll
  let tapped: () -> Void
  let restore: (WithdrawnMessage) -> Void

  var body: some View {
    #if os(macOS)
      let prepared = preparedEntries
    #endif

    GeometryReader { safe in
      GeometryReader { full in
        let shown = safe.frame(in: .global)
        let whole = full.frame(in: .global)
        let insets = EdgeInsets(
          top: shown.minY - whole.minY, leading: 0, bottom: whole.maxY - shown.maxY, trailing: 0)

        #if os(macOS)
          TranscriptList(
            entries: prepared,
            scroll: scroll,
            heights: rows.heights,
            placed: rows.inlinePages.openSeen,
            insets: insets,
            seen: window.visible,
            hasEarlier: model.canLoadEarlier,
            loadingEarlier: model.loadingEarlier,
            outlineMarkIDs: model.outlineMarkIDs,
            reuseKind: \.reuseKind,
            loadEarlier: { model.loadEarlier() },
            prewarm: { prewarm(ids: $0) },
            tapped: tapped
          ) { prepared in
            rowContent(prepared.entry)
          }
          .onDisappear { prewarmer.cancel() }
          .task(id: model.itemsRevision) {
            prewarm(items: Array(model.items.suffix(48)))
          }
        #else
          TranscriptList(
            entries: entries, scroll: scroll, placed: rows.inlinePages.openSeen, insets: insets, tapped: tapped
          ) { entry in
            rowContent(entry)
          }
        #endif
      }
      .ignoresSafeArea(edges: .vertical)
    }
  }

  private func rowContent(_ entry: TranscriptEntry) -> some View {
    TranscriptEntryView(entry: entry, model: model, restore: restore)
      #if os(macOS)
        .sceneObjects(app)
        .environment(mentions)
      #else
        .environment(app)
      #endif
      .environment(model)
      .environment(scroll)
      .environment(voice)
      .environment(commitLinks)
      .environment(rows)
      .environment(\.openURL, openURL)
      .environment(\.openArtifact, openArtifact)
      .environment(\.mediaClient, mediaClient)
      #if os(iOS)
        .environment(\.windowVisibility, window)
      #endif
  }

  #if os(macOS)
    private func prewarm(ids: [String]) {
      let idSet = Set(ids)
      let slice = model.items.filter { idSet.contains($0.id) }

      prewarm(items: slice)
    }

    private func prewarm(items: [TimelineItem]) {
      prewarmer.prewarm(
        items: items, commits: commitLinks?.ids ?? [:], client: mediaClient.client(or: app.client),
        typeSize: typeSize)
    }
  #endif

  private var entries: [TranscriptEntry] {
    if let starting = model.starting {
      return [.item(.message(Message(id: "starting", role: .user, text: starting.message)))]
        + (starting.error == nil ? [.activity] : [])
    }

    guard model.loaded else { return [] }

    var entries: [TranscriptEntry] = []

    entries.reserveCapacity(model.items.count + model.pending.count + 4)

    #if os(macOS)
      if model.loadingEarlier {
        entries.append(.earlier(loading: true, failed: false))
      } else if model.earlierFailed && model.hasEarlier {
        entries.append(.earlier(loading: false, failed: true))
      }
    #else
      if model.hasEarlier || model.loadingEarlier {
        entries.append(.earlier(loading: model.loadingEarlier, failed: false))
      }
    #endif

    entries += model.items.map(TranscriptEntry.item)
    entries += model.pending.map(TranscriptEntry.pending)

    if model.isThinking { entries.append(.thinking) }

    if model.replies?.partial != nil && model.hasPartial {
      entries.append(.typing)
    } else if model.awaitsReply {
      entries.append(.activity)
    }

    #if os(iOS)
      if let proposal = model.council?.proposal { entries.append(.proposal(proposal)) }
    #endif

    // oxlint-disable-next-line visor/comments
    // Sites come from this phone's own Visor, so a linked instance's worktree has none here.
    if model.instance == nil, model.ticket?.workspace != nil { entries.append(.sites) }

    return entries
  }

  #if os(macOS)
    private var preparedEntries: [PreparedTranscriptEntry] {
      let current = entries
      var seen: Set<String> = []
      seen.reserveCapacity(current.count)

      let prepared = current.map { entry in
        seen.insert(entry.id)
        return PreparedTranscriptEntry(entry: entry, reuseKind: reuseKinds.kind(for: entry))
      }

      reuseKinds.prune(keeping: seen)

      return prepared
    }
  #endif
}

#if os(macOS)
  private struct PreparedTranscriptEntry: Identifiable, Equatable {
    let entry: TranscriptEntry
    let reuseKind: String

    var id: String { entry.id }

    static func == (lhs: Self, rhs: Self) -> Bool { lhs.entry == rhs.entry }
  }

  @MainActor
  private final class ReuseKindCache {
    private struct Cached {
      let entry: TranscriptEntry
      let kind: String
    }

    private var storage: [String: Cached] = [:]

    func kind(for entry: TranscriptEntry) -> String {
      let id = entry.id

      if let hit = storage[id], hit.entry == entry { return hit.kind }

      let kind = entry.reuseKind
      storage[id] = Cached(entry: entry, kind: kind)

      return kind
    }

    func prune(keeping ids: Set<String>) {
      if storage.count > ids.count {
        storage = storage.filter { ids.contains($0.key) }
      }
    }
  }
#endif

private enum TranscriptEntry: Identifiable, Equatable {
  case earlier(loading: Bool, failed: Bool)
  case item(TimelineItem)
  case pending(PendingMessage)
  case thinking
  case typing
  case activity
  #if os(iOS)
    case proposal(CouncilProposal)
  #endif
  case sites

  var id: String {
    switch self {
    case .earlier: "earlier"
    case .item(let item): item.id
    case .pending(let pending): "pending:\(pending.id)"
    case .thinking: "partial-thinking"
    case .typing: "partial-reply"
    case .activity: "activity"
    #if os(iOS)
      case .proposal: "council-proposal"
    #endif
    case .sites: "sites"
    }
  }

  #if os(macOS)
    var reuseKind: String {
      switch self {
      case .earlier: return "earlier"
      case .pending: return "pending"
      case .thinking: return "thinking-live"
      case .typing: return "typing"
      case .activity: return "activity"
      case .sites: return "sites"
      case .item(.batch): return "tool-batch"
      case .item(.tool): return "tool-single"
      case .item(.run): return "run-steps"
      case .item(.message(let message)): return message.reuseKind
      }
    }
  #endif
}

#if os(macOS)
  extension Message {
    fileprivate var reuseKind: String {
      switch role {
      case .user:
        if council != nil { return "user-council" }

        if shell != nil { return "user-shell" }

        if isReport { return "note" }

        if isInstructions { return "instructions" }

        return (images ?? []).isEmpty ? "user-text" : "user-media"
      case .assistant:
        if thinking != nil { return "thinking" }

        if !(images ?? []).isEmpty { return "assistant-media" }

        let rich = text.contains("```") || text.contains("\n|") || text.contains("![")

        return rich ? "assistant-rich" : "assistant-prose"
      case .system: return "note"
      case .tool: return "tool-message"
      }
    }
  }
#endif

private struct TranscriptEntryView: View {
  let entry: TranscriptEntry
  let model: ConversationModel
  let restore: (WithdrawnMessage) -> Void

  var body: some View {
    switch entry {
    case .earlier(let loading, let failed):
      #if os(macOS)
        if loading {
          LoadingRing(size: .small)
            .frame(maxWidth: .infinity)
            .padding(.vertical, Space.sm)
            .accessibilityLabel("Loading earlier messages")
        } else if failed {
          HStack(spacing: Space.sm) {
            Text("Couldn't load earlier messages").font(ChatFont.footnote).foregroundStyle(Palette.muted)
            Button("Try again") { model.loadEarlier() }
              .font(ChatFont.footnote.weight(.medium))
              .foregroundStyle(Palette.accent)
              .buttonStyle(.plain)
          }
          .frame(maxWidth: .infinity)
          .padding(.vertical, Space.sm)
        }
      #else
        Button {
          model.loadEarlier()
        } label: {
          Group {
            if loading { MascotDashes(color: Palette.muted) } else { Text("Show earlier") }
          }
          .font(ChatFont.subheadline.weight(.medium))
          .frame(maxWidth: .infinity, minHeight: 20)
        }
        .glassButton()
        .disabled(loading)
      #endif
    case .item(let item):
      TimelineRow(item: item).transcriptActions(item)
    case .pending(let pending):
      PendingBubble(pending: pending) {
        model.sendNow(pending)
      } withdraw: {
        model.withdraw(pending, restore: restore)
      }
    case .thinking:
      if let thinking = model.partialThinking {
        ThinkingTrace(id: entry.id, text: thinking, streaming: true)
      }
    case .typing:
      PartialReplyRow(model: model)
    case .activity:
      if let activity = model.shownActivity { ThinkingRow(activity: activity) }
    #if os(iOS)
      case .proposal(let proposal):
        CouncilProposalCard(proposal: proposal)
    #endif
    case .sites:
      SiteChips(key: model.key)
    }
  }
}

private struct PartialReplyRow: View {
  let model: ConversationModel

  var body: some View {
    if let reply = model.replies?.partial, !model.partial.isEmpty {
      LiveTypingRow(typing: model.typing(reply), text: model.partial)
    }
  }
}
