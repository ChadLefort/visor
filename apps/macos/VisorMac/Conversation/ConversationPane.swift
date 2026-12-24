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
  @Environment(\.isEnabled) private var enabled
  @Binding var commit: GitCommitRef?
  var composing: FocusState<Bool>.Binding

  private var model: ConversationModel { chat.model }
  private var scroll: TranscriptScroll { chat.scroll }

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
      .overlay { if model.opening { TranscriptGhost().transcriptRoom() } }
      .overlay(alignment: .topTrailing) {
        AgentPillOverlay(helpers: model.helpers, scroll: scroll, showsChecklist: showsChecklist, openAgent: openAgent)
      }
      .overlay {
        ConversationOutlineOverlay(model: model, scroll: scroll)
      }
      .pinnedBar(.top, inset: false) { ConnectionBanner(trouble: model.trouble) { model.reconnect() } }
      .animation(DeskMotion.enter, value: model.trouble == nil)
      .safeAreaInset(edge: .bottom) { bottom }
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

  private var bottom: some View {
    VStack(spacing: Space.sm) {
      if let ticket = model.ticket { StageBanner(ticket: ticket) { model.approve() } }

      ProposalStack(model: model)

      DraftedReply(
        model: model, draft: draft, voice: chat.voice, composing: composing, blurComposer: blurComposer,
        sideChat: $sideChat)
    }
    .animation(DeskMotion.enter, value: model.suggestedReplies?.id)
    .animation(DeskMotion.enter, value: bars)
    .animation(DeskMotion.enter, value: model.vmNotice)
    .overlay(alignment: .topTrailing) {
      LatestButtonOverlay(scroll: scroll)
    }
    .composerColumn()
  }

  private var bars: [Bool] {
    [
      model.ticket?.failure != nil,
      model.ticket?.kind.hasStages == true, model.split?.proposal?.lines.isEmpty == false,
      model.council?.proposal != nil,
    ]
  }
}

private struct ConversationOutlineOverlay: View {
  let model: ConversationModel
  let scroll: TranscriptScroll
  @Environment(Keyboard.self) private var keyboard
  @Environment(\.desktopLayout) private var desktopLayout
  @State private var inset = Space.xxs

  var body: some View {
    let widening = ReadingColumn.widening(focusing: keyboard.focusing)
    let pageWidth = desktopLayout.pageWidth

    Color.clear
      .allowsHitTesting(false)
      .onGeometryChange(for: CGFloat.self) {
        ConversationOutlineRail.inset(in: $0.size.width, widening: widening, pageWidth: pageWidth)
      } action: {
        inset = $0
      }
      .overlay(alignment: .trailing) {
        ConversationOutlineRail(model: model, scroll: scroll).padding(.trailing, inset)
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
  @Bindable var draft: ComposerDraft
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
    .onChange(of: model.quote) { _, next in if let key = draft.key { DraftStore.shared.setQuote(next, for: key) } }
    .onChange(of: model.drafted) { _, next in
      guard let next else { return }

      model.drafted = nil
      draft.text = [next, draft.text].filter { !$0.isEmpty }.joined(separator: "\n\n")
      composing.wrappedValue = true
    }
  }
}
