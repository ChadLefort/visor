import SwiftUI
import VisorKit

struct ConversationPane: View {
  let chat: OpenChat
  let draft: ComposerDraft
  var showsChecklist = false
  @Environment(\.openAgent) private var openAgent
  @Environment(AppModel.self) private var app
  // swiftlint:disable:next unused_declaration - read only through its $ binding, which the analyzer misses
  @State private var sideChat: String?
  @State private var vimHost = ComposerVimHost()
  @State private var blurComposer = 0
  @State private var filled = false
  @Environment(\.isEnabled) private var enabled
  @Binding var commit: GitCommitRef?
  var composing: FocusState<Bool>.Binding

  private var model: ConversationModel { chat.model }
  private var scroll: TranscriptScroll { chat.scroll }

  var body: some View {
    vimHost.scroll = { (scroll.owner as? TranscriptController)?.scroll(by: $0) }
    vimHost.leave = { (scroll.owner as? TranscriptController)?.focusTranscript() }

    return Color.clear
      .background {
        GhostFirst(skipped: app.startedChat == model.key) {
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
          .onAppear { filled = true }
          .task { if app.startedChat == model.key { app.startedChat = nil } }
        } ghost: {
          TranscriptGhost().transcriptRoom()
        }
      }
      .overlay { if filled, model.opening { TranscriptGhost().transcriptRoom().followsGhost() } }
      .overlay(alignment: .topTrailing) {
        AgentPillOverlay(helpers: model.helpers, scroll: scroll, showsChecklist: showsChecklist, openAgent: openAgent)
      }
      .overlay {
        ConversationOutlineRail(model: model, scroll: scroll)
      }
      .pinnedBar(.top, inset: false) { ConnectionBanner(trouble: model.trouble) { model.reconnect() } }
      .animation(DeskMotion.enter, value: model.trouble == nil)
      .safeAreaInset(edge: .bottom) {
        ReplyStack(chat: chat, draft: draft, composing: composing, blurComposer: blurComposer, sideChat: $sideChat)
      }
      .speaksReplies(model, voice: chat.voice)
      .onChange(of: model.sendRevision) { scroll.toLatest() }
      .onChange(of: showsChecklist) { _, open in if open { blurComposer += 1 } }
      .onChange(of: enabled) { if !enabled { blurComposer += 1 } }
      .environment(\.mediaClient, .resolved(model.client))
      .environment(\.artifactCardWidth, 420)
      .environment(\.composerVimHost, vimHost)
      .opensArtifactsInBrowserPane(model.key, offered: model.instance == nil)
      .opensCommits(chat.commitLinks, model: model, opened: $commit)
      .environment(chat.mentions)
      .readsMentions(into: chat.mentions, of: MentionPlace(messagesOf: model, app: app))
      .presentsArtifacts()
      .keepsTranscriptRows(in: chat.rows)
      .environment(model)
      .overlay { UnreachableInstance(model: model) }
      .followsConversation(chat, sideChat: $sideChat)
  }
}

private struct ReplyStack: View {
  let chat: OpenChat
  let draft: ComposerDraft
  var composing: FocusState<Bool>.Binding
  let blurComposer: Int
  @Binding var sideChat: String?
  @State private var open = false

  private var model: ConversationModel { chat.model }

  var body: some View {
    VStack(spacing: Space.xs) {
      if let ticket = model.ticket { StageBanner(ticket: ticket) { model.approve() }.composerRises(.above) }

      ProposalStack(model: model).composerRises(.above)

      DraftedReply(
        model: model, draft: draft, voice: chat.voice, composing: composing, blurComposer: blurComposer,
        open: $open.transaction(.raisingComposer), sideChat: $sideChat)
    }
    .animation(DeskMotion.enter, value: model.suggestedReplies?.id)
    .animation(DeskMotion.enter, value: bars)
    .animation(DeskMotion.enter, value: model.vmNotice)
    .animation(Motion.handover, value: model.starting == nil)
    .overlay(alignment: .topTrailing) {
      LatestButtonOverlay(scroll: chat.scroll).composerRises(.above)
    }
    .raisesComposer(open)
    .composerColumn()
  }

  private var bars: [Bool] {
    [
      model.ticket?.failure != nil,
      model.ticket?.status == .approval, model.ticket?.status == .waiting, model.ticket?.status == .blocked,
      model.split?.proposal?.lines.isEmpty == false,
      model.council?.proposal != nil,
    ]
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
  @Bindable var draft: ComposerDraft
  let voice: ReplyVoice
  var composing: FocusState<Bool>.Binding
  let blurComposer: Int
  @Binding var open: Bool
  @Binding var sideChat: String?

  var body: some View {
    if draft.buffer.isEmpty, model.quote == nil { OfferedReplies().composerRises(.above) }

    ConversationReplies(model: model) {
      Composer(
        buffer: draft.buffer, dictation: draft.dictation, focused: composing, open: $open, images: $draft.images,
        files: $draft.files,
        fileMentions: $draft.fileMentions,
        voice: model.voiceOn(app, voice: voice).map { on in ChatVoiceSwitch(on: on) { voice.choose(!on) } },
        blurRequest: blurComposer, onStash: { draft.stash() }, onUnstash: { draft.unstash() },
        onPutBack: { draft.putBack($0) }
      ) { sideChat = $0 }
      .environment(model)
    }
    .composerControls()
    .onChange(of: model.quote) { _, next in if let key = draft.key { DraftStore.shared.quotes[key] = next } }
    .onChange(of: model.drafted) { _, next in
      guard let next else { return }

      model.drafted = nil
      draft.text = [next, draft.text].filter { !$0.isEmpty }.joined(separator: "\n\n")
      composing.wrappedValue = true
    }
  }
}
