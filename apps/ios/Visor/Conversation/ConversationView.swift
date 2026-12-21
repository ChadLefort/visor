import SwiftUI
import VisorKit

struct ConversationView: View {
  @Environment(AppModel.self) private var app
  @State private var model: ConversationModel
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
  @State private var commitLinks: CommitLinks
  // swiftlint:disable:next unused_declaration - read only through its $ binding, which the analyzer misses
  @State private var openedCommit: GitCommitRef?
  @State private var voice: ReplyVoice

  private let draftKey: String

  init(key: String, instance: LinkMember? = nil) {
    let draftKey = DraftStore.chatKey(key, instance: instance?.id)
    let saved = DraftStore.shared.draft(for: draftKey)
    let savedImages = DraftStore.shared.images(for: draftKey)
    let model = ConversationModel(key: key, instance: instance)

    model.quote = DraftStore.shared.quote(for: draftKey)
    self.draftKey = draftKey
    _model = State(initialValue: model)
    _commitLinks = State(initialValue: CommitLinks(key: key))
    _voice = State(initialValue: ReplyVoice(chat: key))
    _draft = State(initialValue: saved)
    _draftImages = State(initialValue: savedImages)
    _composerOpen = State(initialValue: !saved.isEmpty || !savedImages.isEmpty || model.quote != nil)
  }

  private var checkout: String? { model.ticket?.checkout }

  private var hasCheckout: Bool { checkout != nil }

  private func openPanel(_ tab: ConversationTab) {
    panelTab = tab.opening(over: panelTab).rawValue
    showsPanel = true
  }

  private var helpers: [StageAgent] { model.snapshot?.helpers ?? [] }

  private var runningHelpers: [StageAgent] { helpers.filter(\.running) }

  var body: some View {
    transcript
      .speaksReplies(model, voice: voice)
      .onChange(of: model.sendRevision) { scroll.toLatest() }
      .safeAreaInset(edge: .bottom) {
        VStack(spacing: 10) {
          if let failure = model.ticket?.failure, !composerOpen {
            FailureBar(failure: failure)
          }

          if let ticket = model.ticket, ticket.status == .approval, !composerOpen, draft.isEmpty {
            ApprovalBar(ticket: ticket) { model.approve() }
          }

          if model.instance == nil, let split = model.snapshot?.split, let lines = split.proposal?.lines,
            !lines.isEmpty,
            !composerOpen
          {
            SplitBar(split: split, count: lines.count) { splitting = true }
          }

          ConversationReplies(model: model) {
            Composer(
              text: $draft, focused: $composing, open: $composerOpen, images: $draftImages, atLatest: scroll.atLatest,
              toLatest: { scroll.toLatest() },
              voice: voiceOn.map { on in ChatVoiceSwitch(on: on) { voice.choose(!on) } }
            ) { sideChat = $0 }
            .environment(model)
          }
        }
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
      .savesDraft(draftKey, text: draft, images: draftImages, quote: model.quote)
      .takesAsks(model) { asked in
        switch asked {
        case .prompt(let next): prompt = next
        case .git: openPanel(.changes)
        }
      }
  }

  private var transcript: some View {
    Color.clear
      .background {
        ConversationRows(model: model, scroll: scroll, tapped: { composing = false }) { restored in
          draft = restored.appended(to: draft)
          draftImages += restored.images
          composerOpen = true
          composing = true
        }
      }
      .overlay {
        if model.snapshot == nil {
          TranscriptGhost()
            .padding(.horizontal, 16)
            .padding(.top, 12)
            .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .top)
        }
      }
      .overlay(alignment: .topTrailing) {
        if !helpers.isEmpty {
          ConversationAgentPill(agents: helpers) { openedAgent = $0 }
            .padding(.trailing, 12)
            .padding(.top, 8)
            .opacity(scroll.userScrolling || showsProgress ? 0 : 1)
            .animation(.easeOut(duration: 0.18), value: scroll.userScrolling || showsProgress)
        }
      }
      .pinnedBar(.top, inset: true) {
        if model.instance == nil, let vmFolder = model.ticket?.vmFolder {
          HStack {
            PhoneVmChip(folder: vmFolder)
            Spacer()
          }
          .padding(.horizontal, 12)
          .padding(.vertical, 4)
        }
      }
      .pinnedBar(.top, inset: false) { ConnectionBanner(trouble: model.status.trouble) { model.reconnect() } }
      .animation(.snappy, value: model.status.trouble == nil)
      .screenBackground()
      .navigationBarTitleDisplayMode(.inline)
      .toolbar {
        ToolbarItem(placement: .principal) {
          Button {
            withAnimation(.snappy) { showsProgress.toggle() }
          } label: {
            ConversationTitlePill(
              summary: model.ticket?.summary
                ?? (model.instance == nil ? app.conversation(model.key)?.summary : nil)
                  ?? "Conversation",
              ticket: model.ticket,
              instanceName: model.instance?.name,
              working: model.working,
              runningAgentCount: runningHelpers.count,
              todos: model.snapshot?.todos ?? [])
          }
          .buttonStyle(.plain)
        }
        if hasCheckout {
          ToolbarItem(placement: .topBarTrailing) {
            Button("Git", systemImage: "arrow.triangle.branch") { openPanel(.changes) }
          }
        }
        ToolbarItem(placement: .topBarTrailing) {
          Button("Details", systemImage: "sidebar.right") { openPanel(.details) }
        }
        if model.instance == nil, let ticket = model.ticket {
          ToolbarItem(placement: .topBarTrailing) { ConversationActionsMenu(item: ticket, prompt: $prompt) }
        }
      }
      .overlay(alignment: .top) {
        if showsProgress, let snapshot = model.snapshot {
          ProgressPanel(snapshot: snapshot, close: { withAnimation(.snappy) { showsProgress = false } }) {
            draft = Split.addingRun(to: draft)
            showsProgress = false
            composerOpen = true
            composing = true
          }
          .padding(.horizontal, 12)
          .transition(.move(edge: .top).combined(with: .opacity))
        }
      }
      .opensCommits(commitLinks, model: model, opened: $openedCommit)
      .navigationDestination(isPresented: $showsPanel) {
        ConversationPanelScreen(key: model.key, directory: checkout)
          .environment(model)
      }
      .sheet(item: $openedAgent) { SubagentSheet(agent: $0) }
      .sheet(isPresented: $splitting) { SplitSheet() }
      .presentsArtifacts()
      .keepsTranscriptRows()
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
      .followsConversation(model, voice: voice, sideChat: $sideChat)
  }

  private var voiceOn: Bool? { model.voiceOn(app, voice: voice) }
}

private struct ConversationTitlePill: View {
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
        .foregroundStyle(Palette.text)
        .lineLimit(1)

      if let ticket {
        HStack(spacing: 4) {
          if working {
            LoadingRing(size: .mini)
          }

          Text(subtitle(ticket))
            .font(ChatFont.caption2)
            .foregroundStyle(working ? Palette.accent : Palette.muted)
            .lineLimit(1)
        }
      }
    }
    .padding(.horizontal, 18)
    .padding(.vertical, 6)
    .frame(maxWidth: 250)
    .glassEffect(Palette.glass.interactive(), in: .capsule)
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
