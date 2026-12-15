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
  @State private var asked: ConversationAsk.What?
  @FocusState private var composing: Bool
  @State private var composerOpen = false
  @State private var draftImages: [ImageAttachment] = []
  @State private var scroll = TranscriptScroll()
  @State private var commitLinks: CommitLinks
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
    let current = ConversationTab(rawValue: panelTab) ?? .details

    panelTab = (tab != .details && current != .details ? current : tab).rawValue
    showsPanel = true
  }

  private var helpers: [StageAgent] { (model.snapshot?.agents ?? []).filter { $0.council == nil } }

  private var runningHelpers: [StageAgent] { helpers.filter(\.running) }

  var body: some View {
    transcript
      .environment(voiceOn == true ? voice : nil)
      .onChange(of: model.newVoiceReply) { _, reply in speak(reply) }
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

          if let question = model.question {
            QuestionPrompt(
              items: [
                .init(
                  question: question.question,
                  options: question.options.map { .init(label: $0.label, description: $0.description) },
                  command: question.command)
              ],
              sending: model.answering == question.id
            ) { answers in
              let answer = answers.first

              model.answer(
                answer?.custom ?? answer?.selected.first.map { question.options[$0].label } ?? "", to: question.id)
            }
            .id(question.id)
          } else if let request = model.permission {
            PermissionPrompt(request: request, sending: model.answering == request.id) {
              model.answerPermission($0, to: request)
            }
            .id(request.id)
          } else {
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
      .onChange(of: draft) { _, next in
        DraftStore.shared.set(next, for: draftKey)
      }
      .onChange(of: draftImages) { _, next in
        DraftStore.shared.setImages(next, for: draftKey)
      }
      .onChange(of: model.quote) { _, next in
        DraftStore.shared.setQuote(next, for: draftKey)
      }
      .task(id: app.conversationAsk) {
        guard let ask = app.conversationAsk, ask.key == model.key, model.instance == nil else { return }

        app.conversationAsk = nil
        asked = ask.what
      }
      .task(id: model.ticket == nil ? nil : asked) {
        guard model.ticket != nil, let asked else { return }

        self.asked = nil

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
          draft = [draft, restored.content].filter { !$0.isEmpty }.joined(separator: "\n\n")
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
      .pinnedBar(.top, inset: false) { ConnectionBanner(trouble: model.status.trouble) { model.reconnect() } }
      .animation(.snappy, value: model.status.trouble == nil)
      .onChange(of: app.wakes) { model.reconnect() }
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
      .environment(commitLinks)
      .environment(
        \.openURL,
        OpenURLAction { url in
          guard let commit = commitLinks.commit(url) else { return app.openLink(url) }

          openedCommit = commit

          return .handled
        }
      )
      .task(id: [String(model.snapshot?.messages.count ?? 0), model.snapshot?.messages.last?.id ?? ""]) {
        if hasCheckout {
          await commitLinks.resolve(
            (model.snapshot?.messages ?? []).filter { $0.toolName == nil }.map(\.text), model.client)
        }
      }
      .navigationDestination(item: $openedCommit) { commit in
        if let client = model.client {
          GitCommitScreen(git: commitLinks.git, client: client, commit: commit)
            .gitPrompts(commitLinks.git, client: client)
        }
      }
      .onChange(of: commitLinks.git.asked) {
        guard commitLinks.git.asked != nil else { return }

        commitLinks.git.asked = nil
        openedCommit = nil
      }
      .navigationDestination(isPresented: $showsPanel) {
        ConversationPanelScreen(key: model.key, directory: checkout)
          .environment(model)
      }
      // The side chat said it was on screen while it was open, so this one says so again once it's gone.
      .sheet(
        item: Binding(get: { sideChat.map(SideQuestion.init) }, set: { sideChat = $0?.text }),
        onDismiss: { app.presence.show(onScreen, as: model.key, on: model.client) }
      ) { question in
        SideChatSheet(question: question.text, parent: model.ticket)
      }
      .sheet(item: $openedAgent) { SubagentSheet(agent: $0) }
      .sheet(isPresented: $splitting) { SplitSheet() }
      .presentsArtifacts()
      .keepsTranscriptRows()
      .environment(model)
      .task { await model.start(app) }
      .overlay {
        if let problem = model.unreachable, let instance = model.instance {
          ContentUnavailableView {
            Label("Can't open \(instance.name)", systemImage: "network.slash")
          } description: {
            Text(problem)
          } actions: {
            Button("Try again") {
              app.forgetLinked(instance)
              Task { await model.start(app) }
            }
            .buttonStyle(.glassProminent)
          }
          .screenBackground()
        }
      }
      #if DEBUG
        .task {
          switch DemoMode.panel {
          case "progress": showsProgress = true
          case "details": openPanel(.details)
          default: break
          }
        }
      #endif
      .task(id: model.client == nil) {
        await app.presence.follow { sideChat == nil ? (screen: onScreen, key: model.key, client: model.client) : nil }
      }
      .onDisappear {
        app.presence.leave(onScreen, on: model.client)
        model.stop()
        voice.stop()
      }
  }

  private var voiceOn: Bool? {
    guard model.instance == nil, let speech = app.dashboard?.speech, speech.speaking else { return nil }

    return voice.choice ?? speech.listen
  }

  private func speak(_ reply: String?) {
    guard voiceOn == true, let reply, let client = model.client,
      let message = model.snapshot?.messages.last(where: { $0.id == reply })
    else { return }

    voice.listen(message.text, in: reply, client: client)
  }

  private var onScreen: OnScreen { OnScreen(.chat(model.key), on: model.instance?.url ?? app.viewing?.url) }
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
        .font(.subheadline.weight(.semibold))
        .foregroundStyle(Palette.text)
        .lineLimit(1)

      if let ticket {
        HStack(spacing: 4) {
          if working {
            LoadingRing(size: .mini)
          }

          Text(subtitle(ticket))
            .font(.caption2)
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

private struct SideQuestion: Identifiable {
  let text: String
  var id: String { text }
}

struct ApprovalBar: View {
  let ticket: Ticket
  let approve: () -> Void
  @State private var approved = 0

  var body: some View {
    HStack {
      VStack(alignment: .leading, spacing: 2) {
        Text("\(ticket.stageName) is ready to start").font(.subheadline.weight(.semibold))
        Text(ticket.statusLine).font(.caption).foregroundStyle(Palette.muted)
      }

      Spacer()

      Button("Approve") {
        approved += 1
        approve()
      }
      .sensoryFeedback(.success, trigger: approved)
      .fontWeight(.semibold)
      .buttonStyle(.glassProminent)
      .foregroundStyle(Palette.onAccent)
    }
    .padding(.horizontal, 16)
    .padding(.vertical, 10)
    .glassEffect(Palette.glass, in: .rect(cornerRadius: 22))
    .padding(.horizontal, 12)
  }
}

struct FailureBar: View {
  let failure: Ticket.Failure

  var body: some View {
    VStack(alignment: .leading, spacing: 4) {
      Label("Visor's last response failed", systemImage: "exclamationmark.triangle")
        .font(.subheadline.weight(.semibold))
        .foregroundStyle(Palette.red)
      Text(failure.message).font(.caption).lineLimit(4).textSelection(.enabled)
      Text("Send a message to try again.").font(.caption).foregroundStyle(Palette.muted)
    }
    .frame(maxWidth: .infinity, alignment: .leading)
    .padding(.horizontal, 16)
    .padding(.vertical, 10)
    .glassEffect(Palette.glass, in: .rect(cornerRadius: 22))
    .padding(.horizontal, 12)
  }
}
