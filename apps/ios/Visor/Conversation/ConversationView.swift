import SwiftUI
import VisorKit

struct ConversationView: View {
  @Environment(AppModel.self) private var app
  let key: String
  var instance: LinkMember?

  var body: some View {
    ConversationPage(chat: RecentChats.shared.chat(key, on: instance, in: app.queries))
  }
}

private struct ConversationPage: View {
  // oxlint-disable-next-line visor/comments -- the bar gives its buttons their room first and leaves the title the rest
  /// What a pane's bar needs for a few words of the title beside its back button and menu. Git and Details stay out of
  /// the menu only in the room past it.
  private static let leastBar: CGFloat = 336
  private static let barButton: CGFloat = 52

  @Environment(AppModel.self) private var app
  @Environment(\.paneCue) private var paneCue
  @State private var barWidth = CGFloat.infinity
  @State private var widened = 0
  @State private var chat: OpenChat
  @State private var draft = ""
  @State private var showsProgress = false
  @State private var showsPanel = false
  @AppStorage(ConversationTab.storageKey) private var panelTab = ConversationTab.details.rawValue
  @State private var sideChat: String?
  @State private var openedAgent: StageAgent?
  @State private var splitting = false
  @State private var prompt: ConversationPrompt?
  @FocusState private var composing: Bool
  @State private var composerOpen = false
  @State private var draftImages: [ImageAttachment] = []
  @State private var scroll = TranscriptScroll()
  // swiftlint:disable:next unused_declaration - read only through its $ binding, which the analyzer misses
  @State private var openedCommit: GitCommitRef?

  init(chat: OpenChat) {
    let saved = DraftStore.shared.draft(for: chat.key)
    let savedImages = DraftStore.shared.images[chat.key] ?? []

    _chat = State(initialValue: chat)
    _draft = State(initialValue: saved)
    _draftImages = State(initialValue: savedImages)
    _composerOpen = State(initialValue: !saved.isEmpty || !savedImages.isEmpty || chat.model.quote != nil)
  }

  private var model: ConversationModel { chat.model }

  private var checkout: String? { model.ticket?.checkout }

  private var hasCheckout: Bool { checkout != nil }

  private func openPanel(_ tab: ConversationTab) {
    panelTab = tab.opening(over: panelTab).rawValue
    showsPanel = true
  }

  private var runningHelpers: [StageAgent] { model.helpers.filter(\.running) }

  var body: some View {
    transcript
      .speaksReplies(model, voice: chat.voice)
      .onChange(of: model.sendRevision) { scroll.toLatest() }
      .safeAreaInset(edge: .bottom) {
        VStack(spacing: 10) {
          if let failure = model.ticket?.failure, !composerOpen {
            FailureBar(failure: failure)
          }

          if let ticket = model.ticket, ticket.status == .approval, !composerOpen, draft.isEmpty {
            ApprovalBar(ticket: ticket) { model.approve() }
          }

          if model.instance == nil, let split = model.split, let lines = split.proposal?.lines,
            !lines.isEmpty,
            !composerOpen
          {
            SplitBar(split: split, count: lines.count) { splitting = true }
          }

          ConversationReplies(model: model) {
            Composer(
              text: $draft, focused: $composing, open: $composerOpen, images: $draftImages, atLatest: scroll.atLatest,
              toLatest: { scroll.toLatest() },
              voice: voiceOn.map { on in ChatVoiceSwitch(on: on) { chat.voice.choose(!on) } }
            ) { sideChat = $0 }
            .environment(model)
          }
        }
        .animation(Motion.handover, value: model.starting == nil)
        .composerFade()
      }
      // A Live Activity's Reply: an intent there can't take text, so the composer opens here.
      .task(id: app.replying) {
        guard app.replying?.key == model.key else { return }

        app.replying = nil
        composerOpen = true
        composing = true
      }
      .environment(\.mediaClient, .resolved(model.client))
      .savesDraft(chat.key, text: $draft, images: $draftImages, quote: model.quote)
      .takesAsks(model) { asked in
        switch asked {
        case .prompt(let next): prompt = next
        case .git: openPanel(.changes)
        }
      }
  }

  private var ownTicket: Ticket? { model.instance == nil ? model.ticket : nil }

  private var panelButtons: [ConversationTab] { hasCheckout ? [.changes, .details] : [.details] }

  private var tucked: [ConversationTab] {
    guard ownTicket != nil, paneCue != nil else { return [] }

    let spare = barWidth - Self.leastBar

    return Array(panelButtons.dropFirst(Int(min(max(spare / Self.barButton, 0), 2))))
  }

  private var transcript: some View {
    Color.clear
      .onSettledBarWidth { width in
        if width > barWidth { widened += 1 }

        barWidth = width
      }
      .background {
        ConversationRows(model: model, scroll: scroll, tapped: { composing = false }) { restored in
          draft = restored.appended(to: draft)
          draftImages += restored.images
          composerOpen = true
          composing = true
        }
      }
      .overlay { if model.opening { TranscriptGhost().transcriptRoom() } }
      .overlay(alignment: .topTrailing) {
        if !model.helpers.isEmpty {
          ConversationAgentPill(agents: model.helpers) { openedAgent = $0 }
            .padding(.trailing, 12)
            .padding(.top, 8)
            .opacity(scroll.userScrolling || showsProgress ? 0 : 1)
            .animation(.easeOut(duration: 0.18), value: scroll.userScrolling || showsProgress)
        }
      }
      .pinnedBar(.top, inset: false) { ConnectionBanner(trouble: model.trouble) { model.reconnect() } }
      .animation(.snappy, value: model.trouble == nil)
      .screenBackground()
      .navigationBarTitleDisplayMode(.inline)
      .toolbar { bar }
      .overlay(alignment: .top) {
        if showsProgress, model.loaded {
          ProgressPanel(close: { withAnimation(.snappy) { showsProgress = false } }, addRun: addRun)
            .padding(.horizontal, 12)
            .transition(.move(edge: .top).combined(with: .opacity))
        }
      }
      .opensCommits(chat.commitLinks, model: model, opened: $openedCommit)
      .navigationDestination(isPresented: $showsPanel) {
        ConversationPanelScreen(
          key: model.key, directory: checkout, opening: ConversationTab(rawValue: panelTab) ?? .details, addRun: addRun
        )
        .environment(model)
        .ignoresOtherPanesKeyboard()
      }
      .sheet(item: $openedAgent) { SubagentSheet(agent: $0) }
      .sheet(isPresented: $splitting) { SplitSheet() }
      .presentsArtifacts()
      .keepsTranscriptRows(in: chat.rows)
      .environment(model)
      .overlay { UnreachableInstance(model: model) }
      #if DEBUG
        .task {
          switch DemoMode.panel {
          case "progress": showsProgress = true
          case "details": openPanel(.details)
          default: break
          }
        }
      #endif
      .followsConversation(chat, sideChat: $sideChat)
      .onDisappear { RecentChats.shared.keep(chat) }
  }

  @ToolbarContentBuilder private var bar: some ToolbarContent {
    ToolbarItem(placement: .principal) {
      Button {
        if let paneCue { paneCue.change() } else { toggleProgress() }
      } label: {
        ConversationTitlePill(
          summary: model.summary(in: app) ?? "Conversation",
          ticket: model.ticket,
          instanceName: model.instance?.name,
          working: model.working,
          runningAgentCount: runningHelpers.count,
          todos: model.todos)
      }
      // oxlint-disable-next-line visor/comments -- the bar never measures a title it cut short again, even with more room
      .id(widened)
      .buttonStyle(.plain)
      .accessibilityHint(paneCue == nil ? "" : "Changes what this pane shows")
    }
    if hasCheckout, !tucked.contains(.changes) {
      ToolbarItem(placement: .topBarTrailing) { ConversationPanelButton(tab: .changes, open: openPanel) }
    }
    if !tucked.contains(.details) {
      ToolbarItem(placement: .topBarTrailing) { ConversationPanelButton(tab: .details, open: openPanel) }
    }
    if let ticket = ownTicket {
      ToolbarItem(placement: .topBarTrailing) {
        ConversationActionsMenu(
          item: ticket, prompt: $prompt, tucked: tucked, toggleProgress: toggleProgress, openPanel: openPanel)
      }
    } else if model.instance != nil, paneCue != nil {
      ToolbarItem(placement: .topBarTrailing) { ConversationProgressButton(toggle: toggleProgress) }
    }
  }

  private func toggleProgress() { withAnimation(.snappy) { showsProgress.toggle() } }

  private func addRun() {
    draft = Split.addingRun(to: draft)
    showsProgress = false
    showsPanel = false
    composerOpen = true
    composing = true
  }

  private var voiceOn: Bool? { model.voiceOn(app, voice: chat.voice) }
}

private struct ConversationTitlePill: View {
  @Environment(\.paneCue) private var paneCue
  let summary: String
  let ticket: Ticket?
  let instanceName: String?
  let working: Bool
  let runningAgentCount: Int
  let todos: [ConversationTodo]

  var body: some View {
    VStack(spacing: 1) {
      Text(summary)
        .font(ChatFont.subheadline.weight(.semibold))
        .lineLimit(1)
        .paneTitle()

      if let ticket {
        HStack(spacing: 4) {
          if working {
            LoadingRing(size: .mini)
          }

          Text(subtitle(ticket))
            .font(ChatFont.caption2)
            .foregroundStyle(working ? Palette.accent : Palette.muted)
            .lineLimit(1)

          VmMark(vm: ticket.vm)
        }
      }
    }
    .padding(.horizontal, paneCue == nil ? 18 : 12)
    .padding(.vertical, 6)
    .frame(maxWidth: 250)
    .controlGlass(in: .capsule)
  }

  private func subtitle(_ ticket: Ticket) -> String {
    var parts: [String] = []

    if let instanceName { parts.append(instanceName) }

    if !ticket.isChat, ticket.isLocal {
      parts.append("Local · \(ticket.kind.label)")
    } else if let key = ticket.shownKey {
      parts.append(key)
    }

    if !ticket.isChat { parts.append(ticket.stageName) }

    switch ticket.status {
    case .approval: parts.append("Approve")
    case .blocked: parts.append("Blocked")
    case .running: if ticket.isChat { parts.append("Working") }
    default: break
    }

    if runningAgentCount > 0 {
      parts.append(runningAgentCount == 1 ? "1 agent" : "\(runningAgentCount) agents")
    }

    if !todos.isEmpty {
      parts.append("\(todos.filter(\.done).count)/\(todos.count)")
    }

    return parts.isEmpty ? "Chat" : parts.joined(separator: " · ")
  }
}
