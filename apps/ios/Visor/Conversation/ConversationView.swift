import SwiftUI
import VisorKit

/// A conversation: its transcript under a glass title, the panels for its progress, and the composer.
struct ConversationView: View {
  @Environment(AppModel.self) private var app
  @State private var model: ConversationModel
  @State private var draft = ""
  @State private var showsProgress = false
  @State private var showsDetails = false
  @State private var showsChanges = false
  @State private var sideChat: String?
  @FocusState private var composing: Bool
  @State private var composerOpen = false
  @State private var draftImages: [ImageAttachment] = []
  @State private var atLatest = true

  init(key: String, instance: LinkMember? = nil) {
    _model = State(initialValue: ConversationModel(key: key, instance: instance))
  }

  var body: some View {
    ScrollViewReader { proxy in
      transcript
        .onChange(of: model.earlierAnchor) { _, anchor in
          if let anchor { proxy.scrollTo(anchor, anchor: .top) }
        }
        .safeAreaInset(edge: .bottom) {
          VStack(spacing: 10) {
            if let ticket = model.ticket, ticket.status == .approval, !composerOpen, draft.isEmpty {
              ApprovalBar(ticket: ticket) { model.approve() }
            }

            Composer(
              text: $draft, focused: $composing, open: $composerOpen, images: $draftImages, atLatest: atLatest,
              toLatest: { withAnimation(.snappy) { proxy.scrollTo(latest, anchor: .bottom) } }
            ) { sideChat = $0 }
            .environment(model)
          }
        }
    }
  }

  private var transcript: some View {
    ScrollView {
      LazyVStack(alignment: .leading, spacing: 18) {
        if model.snapshot == nil {
          ProgressView().frame(maxWidth: .infinity).padding(.top, 80)
        } else if model.hasEarlier {
          Button {
            model.loadEarlier()
          } label: {
            Group {
              if model.loadingEarlier { ProgressView().controlSize(.small) } else { Text("Show earlier") }
            }
            .font(.subheadline.weight(.medium))
            .frame(maxWidth: .infinity)
          }
          .buttonStyle(.glass)
        }

        ForEach(model.items) { item in
          TimelineRow(item: item, lastBatch: isLast(item)).id(item.id)
        }

        if let snapshot = model.snapshot {
          ForEach(snapshot.pending) { pending in
            PendingBubble(pending: pending) {
              model.sendNow(pending)
            } withdraw: {
              model.withdraw(pending) { restored in
                draft = [draft, restored.content].filter { !$0.isEmpty }.joined(separator: "\n\n")
                draftImages += restored.images
                composerOpen = true
                composing = true
              }
            }
          }

          if !snapshot.partial.isEmpty {
            AssistantMessage(text: snapshot.partial, streaming: true)
          } else if model.working {
            Label("Working", systemImage: "circle.fill")
              .font(.subheadline)
              .foregroundStyle(Palette.muted)
              .labelStyle(WorkingLabel())
              .padding(.leading, 38)
          }

          if let question = model.question {
            QuestionCard(question: question.question, options: question.options) { model.send($0) }
          }
        }
      }
      .padding(.horizontal, 16)
      .padding(.vertical, 12)

      Color.clear.frame(height: 1).id(latest)
    }
    .defaultScrollAnchor(.bottom)
    // Scrolling or tapping the transcript puts the keyboard away.
    .scrollDismissesKeyboard(.immediately)
    .simultaneousGesture(TapGesture().onEnded { composing = false })
    .background(Palette.bg)
    // Within a screen of the end counts as at the latest message.
    .onScrollGeometryChange(for: Bool.self) { geometry in
      geometry.contentOffset.y + geometry.containerSize.height >= geometry.contentSize.height - 120
    } action: { _, isNear in
      atLatest = isNear
    }
    .navigationBarTitleDisplayMode(.inline)
    .paletteButton()
    .toolbar {
      ToolbarItem(placement: .principal) {
        Button {
          withAnimation(.snappy) { showsProgress.toggle() }
        } label: {
          title
        }
        .buttonStyle(.plain)
      }
      // Work in a folder has changes to show.
      if model.ticket?.workspace != nil || model.ticket?.repository != nil {
        ToolbarItem(placement: .topBarTrailing) {
          Button("Changes", systemImage: "plus.forwardslash.minus") { showsChanges = true }
        }
      }
      ToolbarItem(placement: .topBarTrailing) {
        Button("Details", systemImage: "sidebar.right") { showsDetails = true }
      }
    }
    .overlay(alignment: .top) {
      if showsProgress, let snapshot = model.snapshot {
        ProgressPanel(snapshot: snapshot, close: { withAnimation(.snappy) { showsProgress = false } })
          .padding(.horizontal, 12)
          .transition(.move(edge: .top).combined(with: .opacity))
      }
    }
    .navigationDestination(isPresented: $showsChanges) { ChangesView().environment(model) }
    .navigationDestination(isPresented: $showsDetails) {
      if let ticket = model.ticket { TicketDetailsView(ticket: ticket).environment(model) }
    }
    .sheet(item: Binding(get: { sideChat.map(SideQuestion.init) }, set: { sideChat = $0?.text })) { question in
      SideChatSheet(question: question.text, parent: model.ticket)
    }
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
        .background(Palette.bg)
      }
    }
    #if DEBUG
      // Screenshots open a state without tapping: `-VisorDraft /` types into the composer, and
      // `-VisorShow progress` or `details` opens a panel.
      .task {
        let defaults = UserDefaults.standard

        // UI tests pass a draft with newlines in the environment, which arguments would mangle.
        if let draft = ProcessInfo.processInfo.environment["VisorDraft"] ?? defaults.string(forKey: "VisorDraft") {
          self.draft = draft
          composing = true
        }

        switch defaults.string(forKey: "VisorShow") {
        case "progress": showsProgress = true
        case "details": showsDetails = true
        default: break
        }
      }
    #endif
    .task(id: model.key) {
      // The server forgets a page that stops saying what it shows, so this repeats while open.
      // Presence tells this Visor what's on screen; a linked conversation is another's to know.
      while !Task.isCancelled, model.instance == nil {
        Presence.show(model.key)
        try? await Task.sleep(for: .seconds(25))
      }
    }
    .onDisappear {
      model.stop()
      Presence.show(nil)
    }
  }

  private let latest = "latest"

  private var title: some View {
    VStack(spacing: 1) {
      Text(
        model.ticket?.summary ?? (model.instance == nil ? app.conversation(model.key)?.summary : nil) ?? "Conversation"
      )
      .font(.subheadline.weight(.semibold))
      .foregroundStyle(Palette.text)
      .lineLimit(1)

      if let ticket = model.ticket {
        Text(subtitle(ticket)).font(.caption2).foregroundStyle(Palette.muted).lineLimit(1)
      }
    }
    .padding(.horizontal, 18)
    .padding(.vertical, 6)
    .frame(maxWidth: 250)
    .glassEffect(Palette.glass.interactive(), in: .capsule)
  }

  private func subtitle(_ ticket: Ticket) -> String {
    var parts: [String] = []

    if let instance = model.instance { parts.append(instance.name) }

    if let key = ticket.shownKey { parts.append(key) }

    if !ticket.isChat { parts.append(ticket.stageName) }

    switch ticket.status {
    case .approval: parts.append("Approve")
    case .blocked: parts.append("Blocked")
    case .running: if ticket.isChat { parts.append("Working") }
    default: break
    }

    if let todos = model.snapshot?.todos, !todos.isEmpty {
      parts.append("\(todos.filter(\.done).count)/\(todos.count)")
    }

    return parts.isEmpty ? "Chat" : parts.joined(separator: " · ")
  }

  private func isLast(_ item: TimelineItem) -> Bool {
    guard case .batch = item else { return false }

    return item.id == model.items.last(where: { if case .batch = $0 { true } else { false } })?.id
      && model.items.last?.id == item.id
  }
}

/// A message waiting for the agent's turn to end, which the owner can send now or take back.
struct PendingBubble: View {
  let pending: PendingMessage
  let sendNow: () -> Void
  let withdraw: () -> Void

  var body: some View {
    VStack(alignment: .trailing, spacing: 6) {
      MessageWithFiles(text: pending.text)
        .foregroundStyle(Palette.muted)
        .padding(.horizontal, 14).padding(.vertical, 10)
        .background(Palette.panel.opacity(0.6), in: .rect(cornerRadius: 18))
        .contextMenu {
          Button("Send now", systemImage: "paperplane", action: sendNow)
          Button("Withdraw", systemImage: "arrow.uturn.backward", action: withdraw)
        }

      HStack(spacing: 14) {
        Text(pending.mode == "steer" ? "Queued to steer" : "Queued for after this turn").foregroundStyle(Palette.dim)
        Button("Send now", action: sendNow).foregroundStyle(Palette.accent)
        Button("Withdraw", action: withdraw).foregroundStyle(Palette.muted)
      }
      .font(.caption)
      .buttonStyle(.plain)
    }
    .frame(maxWidth: .infinity, alignment: .trailing)
  }
}

private struct SideQuestion: Identifiable {
  let text: String
  var id: String { text }
}

/// One entry of the transcript, by what it is.
struct TimelineRow: View {
  @Environment(ConversationModel.self) private var model
  let item: TimelineItem
  let lastBatch: Bool

  var body: some View {
    switch item {
    case .batch(_, let calls):
      ToolBatchView(calls: calls, working: lastBatch && model.working)
    case .tool(let call):
      StandaloneTool(call: call)
    case .message(let message):
      switch message.role {
      case .user where message.shell != nil: ShellMessage(shell: message.shell!)
      case .user where message.source == "agent": NoteMessage(message: message)
      case .user where message.source == "workflow":
        InstructionsRow(message: message, stage: message.workflowStage.map { model.ticket?.stageName($0) ?? $0 })
      case .user: UserBubble(message: message)
      case .assistant:
        if !message.text.isEmpty || !(message.images ?? []).isEmpty {
          AssistantMessage(text: message.text, images: message.images ?? [])
        }
      case .system: NoteMessage(message: message)
      case .tool:
        if message.toolName == "stage_report" {
          StageReportCard(message: message, ticket: model.ticket)
        } else if message.toolPhase == "call" {
          ToolBatchView(calls: [ToolCall(message: message, live: nil, result: nil)], working: false)
        }
      }
    }
  }
}

struct WorkingLabel: LabelStyle {
  func makeBody(configuration: Configuration) -> some View {
    HStack(spacing: 8) {
      configuration.icon.font(.system(size: 6)).foregroundStyle(Palette.accent).symbolEffect(.pulse)
      configuration.title
    }
  }
}

/// What the agent asked, with its answers as buttons.
struct QuestionCard: View {
  let question: String
  let options: [String]
  let answer: (String) -> Void

  var body: some View {
    VStack(alignment: .leading, spacing: 12) {
      Label(question, systemImage: "questionmark.bubble").font(.body.weight(.medium)).foregroundStyle(Palette.text)

      ForEach(options, id: \.self) { option in
        Button(option) { answer(option) }
          .buttonStyle(.glass)
      }
    }
    .padding(14)
    .frame(maxWidth: .infinity, alignment: .leading)
    .panel(radius: 14)
  }
}

/// A stage waiting on the owner, with Approve, above the composer.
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

/// The stage's instructions Visor sent the agent, folded to one line as the web app shows them.
struct InstructionsRow: View {
  let message: Message
  let stage: String?
  @State private var open = false

  var body: some View {
    VStack(alignment: .leading, spacing: 10) {
      Button {
        withAnimation(.snappy) { open.toggle() }
      } label: {
        HStack(spacing: 8) {
          Image(systemName: "list.bullet.rectangle").foregroundStyle(Palette.dim)
          Text(stage.map { "\($0) instructions" } ?? "Instructions").font(.subheadline).foregroundStyle(Palette.muted)
          Image(systemName: open ? "chevron.down" : "chevron.right").font(.caption.weight(.semibold)).foregroundStyle(
            Palette.dim)
        }
      }
      .buttonStyle(.plain)

      if open {
        MarkdownText(text: message.text)
          .padding(14)
          .background(Palette.panelDark, in: .rect(cornerRadius: 14))
      }
    }
    .frame(maxWidth: .infinity, alignment: .leading)
  }
}
