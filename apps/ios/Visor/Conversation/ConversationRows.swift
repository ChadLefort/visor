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
  let model: ConversationModel
  let scroll: TranscriptScroll
  let tapped: () -> Void
  let restore: (WithdrawnMessage) -> Void

  var body: some View {
    GeometryReader { safe in
      GeometryReader { full in
        let shown = safe.frame(in: .global)
        let whole = full.frame(in: .global)

        TranscriptList(
          entries: entries, scroll: scroll,
          insets: EdgeInsets(top: shown.minY - whole.minY, leading: 0, bottom: whole.maxY - shown.maxY, trailing: 0),
          tapped: tapped
        ) { entry in
          TranscriptEntryView(entry: entry, model: model, scroll: scroll, restore: restore)
            .environment(app)
            .environment(model)
            .environment(voice)
            .environment(commitLinks)
            .environment(rows)
            .environment(\.openURL, openURL)
            .environment(\.openArtifact, openArtifact)
            .environment(\.mediaClient, mediaClient)
            .environment(\.windowVisibility, window)
        }
      }
      .ignoresSafeArea(edges: .vertical)
    }
  }

  private var entries: [TranscriptEntry] {
    guard let snapshot = model.snapshot else { return [] }

    var entries: [TranscriptEntry] = []

    entries.reserveCapacity(model.items.count + snapshot.pending.count + 4)

    if model.hasEarlier || model.loadingEarlier { entries.append(.earlier(loading: model.loadingEarlier)) }

    entries += model.items.map(TranscriptEntry.item)
    entries += snapshot.pending.map(TranscriptEntry.pending)

    if snapshot.partialThinking != nil { entries.append(.thinking) }

    if model.replies?.partial != nil && model.hasPartial {
      entries.append(.typing)
    } else if snapshot.responseActivity != nil && snapshot.tools.isEmpty {
      entries.append(.activity)
    }

    if let proposal = snapshot.council?.proposal { entries.append(.proposal(proposal)) }

    // oxlint-disable-next-line visor/comments
    // Sites come from this phone's own Visor, so a linked instance's worktree has none here.
    if model.instance == nil, model.ticket?.workspace != nil { entries.append(.sites) }

    return entries
  }
}

private enum TranscriptEntry: Identifiable, Equatable {
  case earlier(loading: Bool)
  case item(TimelineItem)
  case pending(PendingMessage)
  case thinking
  case typing
  case activity
  case proposal(CouncilProposal)
  case sites

  var id: String {
    switch self {
    case .earlier: "earlier"
    case .item(let item): item.id
    case .pending(let pending): "pending:\(pending.id)"
    case .thinking: "partial-thinking"
    case .typing: "partial-reply"
    case .activity: "activity"
    case .proposal: "council-proposal"
    case .sites: "sites"
    }
  }
}

private struct TranscriptEntryView: View {
  let entry: TranscriptEntry
  let model: ConversationModel
  let scroll: TranscriptScroll
  let restore: (WithdrawnMessage) -> Void

  var body: some View {
    row
      .environment(\.followsLatest, scroll.atLatest)
      .environment(\.typingVisible, scroll.typingVisible)
  }

  @ViewBuilder
  private var row: some View {
    switch entry {
    case .earlier(let loading):
      Button {
        model.loadEarlier()
      } label: {
        Group {
          if loading { MascotDashes(color: Palette.muted) } else { Text("Show earlier") }
        }
        .font(ChatFont.subheadline.weight(.medium))
        .frame(maxWidth: .infinity, minHeight: 20)
      }
      .buttonStyle(.glass)
      .disabled(loading)
    case .item(let item):
      TimelineRow(item: item).transcriptActions(item)
    case .pending(let pending):
      PendingBubble(pending: pending) {
        model.sendNow(pending)
      } withdraw: {
        model.withdraw(pending, restore: restore)
      }
    case .thinking:
      if let thinking = model.snapshot?.partialThinking {
        ThinkingTrace(id: entry.id, text: thinking, streaming: true)
      }
    case .typing:
      PartialReplyRow(model: model)
    case .activity:
      if let activity = model.snapshot?.responseActivity { ThinkingRow(activity: activity) }
    case .proposal(let proposal):
      CouncilProposalCard(proposal: proposal)
    case .sites:
      SiteChips(key: model.key)
    }
  }
}

private struct PartialReplyRow: View {
  let model: ConversationModel

  var body: some View {
    if let reply = model.replies?.partial, !model.partial.isEmpty {
      TypingReply(typing: model.typing(reply), text: model.partial)
    }
  }
}
