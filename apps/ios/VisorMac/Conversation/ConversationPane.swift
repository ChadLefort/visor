import SwiftUI
import VisorKit

struct ConversationPane: View {
  let model: ConversationModel
  let draft: ConversationDraft
  @State private var scroll = TranscriptScroll()
  @State private var commitLinks: CommitLinks
  @State private var voice: ReplyVoice
  @State private var openedCommit: GitCommitRef?
  @State private var splitting = false
  @State private var sideChat: String?
  @State private var height: CGFloat = 0
  var composing: FocusState<Bool>.Binding

  init(model: ConversationModel, draft: ConversationDraft, composing: FocusState<Bool>.Binding) {
    self.model = model
    self.draft = draft
    self.composing = composing
    _commitLinks = State(initialValue: CommitLinks(key: model.key))
    _voice = State(initialValue: ReplyVoice(chat: model.key))
  }

  var body: some View {
    Color.clear
      .onGeometryChange(for: CGFloat.self) {
        $0.size.height
      } action: {
        height = $0
      }
      .background {
        ConversationRows(model: model, scroll: scroll, tapped: { composing.wrappedValue = false }) { restored in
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
      .overlay(alignment: .trailing) {
        ConversationOutlineRail(model: model, scroll: scroll).padding(.trailing, Space.md)
      }
      .pinnedBar(.top, inset: false) { ConnectionBanner(trouble: model.status.trouble) { model.reconnect() } }
      .animation(DeskMotion.enter, value: model.status.trouble == nil)
      .safeAreaInset(edge: .bottom) { bottom }
      .speaksReplies(model, voice: voice)
      .onChange(of: model.sendRevision) { scroll.toLatest() }
      .environment(\.mediaClient, .resolved(model.client))
      .environment(\.artifactCardWidth, 420)
      .opensArtifactsInBrowserPane(model.key, offered: model.instance == nil)
      .opensCommits(commitLinks, model: model, opened: $openedCommit)
      #if DEBUG
        .modifier(PaneDemos(model: model, splitting: $splitting, sideChat: $sideChat))
      #endif
      .presentsArtifacts()
      .keepsTranscriptRows()
      .environment(model)
      .overlay { UnreachableInstance(model: model) }
      .followsConversation(model, voice: voice, sideChat: $sideChat)
  }

  private var helpers: [StageAgent] { model.snapshot?.helpers ?? [] }

  private var bottom: some View {
    VStack(spacing: Space.sm) {
      if let failure = model.ticket?.failure { FailureBar(failure: failure) }

      if let ticket = model.ticket, ticket.kind.hasStages { StageBanner(ticket: ticket) { model.approve() } }

      if let todos = model.snapshot?.todos, !todos.isEmpty { ChecklistBar(todos: todos, agents: helpers, pane: height) }

      if !helpers.isEmpty { AgentsBar(agents: helpers, pane: height) }

      if model.instance == nil, let split = model.snapshot?.split, let lines = split.proposal?.lines, !lines.isEmpty {
        if splitting {
          SplitSheet { splitting = false }.transition(.opacity)
        } else {
          SplitBar(split: split, count: lines.count) { splitting = true }
        }
      }

      DraftedReply(model: model, draft: draft, voice: voice, composing: composing, sideChat: $sideChat)
    }
    .animation(DeskMotion.enter, value: model.suggestedReplies?.id)
    .animation(DeskMotion.enter, value: bars)
    .animation(DeskMotion.enter, value: splitting)
    .overlay(alignment: .topTrailing) {
      if !scroll.atLatest {
        // oxlint-disable-next-line visor/comments -- macOS button styles add a bezel; SwiftUI offset takes no part in layout
        // A Mac button would add its bezel behind the glass circle.
        // The offset doesn't take part in layout, so it clears whatever row tops the stack.
        LatestButton { scroll.toLatest() }
          .buttonStyle(.plain)
          .offset(y: -(LatestButton.size + Space.sm))
      }
    }
    .composerColumn()
    .animation(DeskMotion.enter, value: scroll.atLatest)
  }

  private var bars: [Bool] {
    [
      !helpers.isEmpty, !(model.snapshot?.todos ?? []).isEmpty, model.ticket?.failure != nil,
      model.ticket?.kind.hasStages == true, model.snapshot?.split?.proposal?.lines.isEmpty == false,
    ]
  }
}

private struct DraftedReply: View {
  @Environment(AppModel.self) private var app
  let model: ConversationModel
  @Bindable var draft: ConversationDraft
  let voice: ReplyVoice
  var composing: FocusState<Bool>.Binding
  @Binding var sideChat: String?
  @State private var open = false

  var body: some View {
    if draft.text.isEmpty, model.quote == nil { OfferedReplies() }

    ConversationReplies(model: model) {
      Composer(
        text: $draft.text, focused: composing, open: $open, images: $draft.images,
        voice: model.voiceOn(app, voice: voice).map { on in ChatVoiceSwitch(on: on) { voice.choose(!on) } }
      ) { sideChat = $0 }
      .environment(model)
    }
    .composerControls()
    .savesDraft(draft.key, text: draft.text, images: draft.images, quote: model.quote)
  }
}
