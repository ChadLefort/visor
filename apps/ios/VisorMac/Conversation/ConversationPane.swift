import SwiftUI
import VisorKit

struct ConversationPane: View {
  let model: ConversationModel
  let draft: ConversationDraft
  let showsChecklist: Bool
  @Environment(\.openAgent) private var openAgent
  @State private var scroll = TranscriptScroll()
  @State private var commitLinks: CommitLinks
  @State private var voice: ReplyVoice
  // swiftlint:disable:next unused_declaration - read only through its $ binding, which the analyzer misses
  @State private var openedCommit: GitCommitRef?
  @State private var splitting = false
  // swiftlint:disable:next unused_declaration - read only through its $ binding, which the analyzer misses
  @State private var sideChat: String?
  @State private var vimHost = ComposerVimHost()
  @State private var blurComposer = 0
  var composing: FocusState<Bool>.Binding

  init(
    model: ConversationModel, draft: ConversationDraft, showsChecklist: Bool = false,
    composing: FocusState<Bool>.Binding
  ) {
    self.model = model
    self.draft = draft
    self.showsChecklist = showsChecklist
    self.composing = composing
    _commitLinks = State(initialValue: CommitLinks(key: model.key))
    _voice = State(initialValue: ReplyVoice(chat: model.key))
  }

  var body: some View {
    vimHost.scroll = { (scroll.owner as? any TranscriptShowing)?.scroll(by: $0) }
    vimHost.leave = { (scroll.owner as? any TranscriptShowing)?.focusTranscript() }

    return Color.clear
      .background {
        ConversationRows(
          model: model, scroll: scroll,
          tapped: {
            composing.wrappedValue = false
            blurComposer += 1
          }
        ) { restored in
          draft.restore(restored)
          composing.wrappedValue = true
        }
      }
      .overlay {
        ZStack {
          if model.snapshot == nil {
            TranscriptGhost()
              .readingColumn()
              .padding(.top, Space.lg)
              .frame(maxHeight: .infinity, alignment: .top)
              .transition(.opacity)
          }
        }
        .animation(DeskMotion.enter, value: model.snapshot == nil)
      }
      .overlay(alignment: .topTrailing) {
        AgentPillOverlay(helpers: helpers, scroll: scroll, showsChecklist: showsChecklist, openAgent: openAgent)
      }
      .overlay {
        ConversationOutlineOverlay(model: model, scroll: scroll)
      }
      .pinnedBar(.top, inset: false) { ConnectionBanner(trouble: model.status.trouble) { model.reconnect() } }
      .animation(DeskMotion.enter, value: model.status.trouble == nil)
      .safeAreaInset(edge: .bottom) { bottom }
      .speaksReplies(model, voice: voice)
      .onChange(of: model.sendRevision) { scroll.toLatest() }
      .onChange(of: showsChecklist) { _, open in if open { blurComposer += 1 } }
      .environment(\.mediaClient, .resolved(model.client))
      .environment(\.artifactCardWidth, 420)
      .environment(\.composerVimHost, vimHost)
      .opensArtifactsInBrowserPane(model.key, offered: model.instance == nil)
      .opensCommits(commitLinks, model: model, opened: $openedCommit)
      .presentsArtifacts()
      .keepsTranscriptRows()
      .environment(model)
      .overlay { UnreachableInstance(model: model) }
      .followsConversation(model, voice: voice, sideChat: $sideChat)
  }

  private var helpers: [StageAgent] { model.snapshot?.helpers ?? [] }

  private var bottom: some View {
    VStack(spacing: Space.sm) {
      if let ticket = model.ticket { StageBanner(ticket: ticket) { model.approve() } }

      if model.instance == nil, let split = model.snapshot?.split, let lines = split.proposal?.lines, !lines.isEmpty {
        if splitting {
          SplitCard(split: split) { splitting = false }.transition(.opacity)
        } else {
          SplitBar(split: split, count: lines.count) { splitting = true }
        }
      }

      DraftedReply(
        model: model, draft: draft, voice: voice, composing: composing, blurComposer: blurComposer, sideChat: $sideChat)
    }
    .animation(DeskMotion.enter, value: model.suggestedReplies?.id)
    .animation(DeskMotion.enter, value: bars)
    .animation(DeskMotion.enter, value: splitting)
    .overlay(alignment: .topTrailing) {
      LatestButtonOverlay(scroll: scroll)
    }
    .composerColumn()
  }

  private var bars: [Bool] {
    [
      model.ticket?.failure != nil,
      model.ticket?.kind.hasStages == true, model.snapshot?.split?.proposal?.lines.isEmpty == false,
    ]
  }
}

private struct ConversationOutlineOverlay: View {
  let model: ConversationModel
  let scroll: TranscriptScroll
  @State private var width: CGFloat = 0

  var body: some View {
    Color.clear
      .allowsHitTesting(false)
      .onGeometryChange(for: CGFloat.self) {
        $0.size.width
      } action: {
        width = $0
      }
      .overlay(alignment: .trailing) {
        ConversationOutlineRail(model: model, scroll: scroll, pane: width)
      }
  }
}

private struct AgentPillOverlay: View {
  let helpers: [StageAgent]
  let scroll: TranscriptScroll
  let showsChecklist: Bool
  let openAgent: OpenAgent

  var body: some View {
    if !helpers.isEmpty {
      let hidden = scroll.userScrolling || showsChecklist

      ConversationAgentPill(agents: helpers) { openAgent($0) }
        .padding(.trailing, Space.xl)
        .padding(.top, Space.sm)
        .opacity(hidden ? 0 : 1)
        .allowsHitTesting(!hidden)
        .animation(DeskMotion.enter, value: hidden)
    }
  }
}

private struct LatestButtonOverlay: View {
  let scroll: TranscriptScroll

  var body: some View {
    Group {
      if !scroll.atLatest {
        // oxlint-disable-next-line visor/comments -- macOS button styles add a bezel; SwiftUI offset takes no part in layout
        LatestButton { scroll.toLatest() }
          .buttonStyle(.plain)
          .offset(y: -(LatestButton.size + Space.sm))
      }
    }
    .animation(DeskMotion.enter, value: scroll.atLatest)
  }
}

private struct DraftedReply: View {
  @Environment(AppModel.self) private var app
  let model: ConversationModel
  @Bindable var draft: ConversationDraft
  let voice: ReplyVoice
  var composing: FocusState<Bool>.Binding
  let blurComposer: Int
  @Binding var sideChat: String?
  // swiftlint:disable:next unused_declaration - read only through its $ binding, which the analyzer misses
  @State private var open = false

  var body: some View {
    if draft.buffer.isEmpty, model.quote == nil { OfferedReplies() }

    ConversationReplies(model: model) {
      Composer(
        buffer: draft.buffer, focused: composing, open: $open, images: $draft.images, files: $draft.files,
        fileMentions: $draft.fileMentions,
        voice: model.voiceOn(app, voice: voice).map { on in ChatVoiceSwitch(on: on) { voice.choose(!on) } },
        blurRequest: blurComposer, onStash: { draft.stash() }, onUnstash: { draft.unstash() },
        onPutBack: { draft.putBack($0) }
      ) { sideChat = $0 }
      .environment(model)
    }
    .composerControls()
    .onChange(of: model.quote) { _, next in DraftStore.shared.setQuote(next, for: draft.key) }
  }
}
