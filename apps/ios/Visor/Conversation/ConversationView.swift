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
  /// Opened to reply, so the composer opens once it shows.
  @State private var replying: Bool

  init(key: String, instance: LinkMember? = nil, replying: Bool = false) {
    _model = State(initialValue: ConversationModel(key: key, instance: instance))
    _replying = State(initialValue: replying)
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

            // An open question takes the composer's place, as on the web; the draft waits for it.
            if let question = model.question {
              QuestionPrompt(question: question, sending: model.answering == question.id) {
                model.answer($0, to: question.id)
              }
              .id(question.id)
            } else {
              Composer(
                text: $draft, focused: $composing, open: $composerOpen, images: $draftImages, atLatest: atLatest,
                toLatest: { withAnimation(.snappy) { proxy.scrollTo(latest, anchor: .bottom) } }
              ) { sideChat = $0 }
              .environment(model)
            }
          }
          .composerFade()
        }
        // A Live Activity's Reply: an intent there can't take text, so the composer opens here.
        .task {
          guard replying else { return }

          replying = false
          composerOpen = true
          composing = true
        }
    }
    // The composer takes the tab bar's place; Back returns to the tab.
    .toolbar(.hidden, for: .tabBar)
  }

  private var transcript: some View {
    ScrollView {
      LazyVStack(alignment: .leading, spacing: 18) {
        if model.snapshot == nil {
          TranscriptGhost()
        } else if model.hasEarlier {
          Button {
            model.loadEarlier()
          } label: {
            Group {
              if model.loadingEarlier { SentinelDashes(color: Palette.muted) } else { Text("Show earlier") }
            }
            .font(.subheadline.weight(.medium))
            .frame(maxWidth: .infinity, minHeight: 20)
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

          if let reply = model.replies?.partial, !snapshot.partial.isEmpty {
            TypingReply(typing: model.typing(reply), text: snapshot.partial)
          } else if let activity = snapshot.responseActivity, snapshot.tools.isEmpty {
            ThinkingRow(activity: activity)
          }
        }
      }
      .padding(.horizontal, 16)
      .padding(.vertical, 12)

      Color.clear.frame(height: 1).id(latest)
    }
    // A new scroll view once the rows replace the ghost: rows coming into the ghost's lazy stack left a
    // transcript a little taller than the screen at the bottom with nothing drawn until it scrolled.
    .id(model.snapshot == nil)
    .defaultScrollAnchor(.bottom)
    .scrollDismissesKeyboard(.immediately)
    .safeAreaInset(edge: .top) { ConnectionBanner(trouble: model.status.trouble) { model.reconnect() } }
    .animation(.snappy, value: model.status.trouble == nil)
    .onChange(of: app.wakes) { model.reconnect() }
    .simultaneousGesture(TapGesture().onEnded { composing = false })
    .screenBackground()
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
    .navigationDestination(isPresented: $showsChanges) {
      if let folder = model.ticket?.workspace ?? model.ticket?.repository {
        DiffScreen(folder: folder).environment(model)
      }
    }
    .navigationDestination(isPresented: $showsDetails) {
      if let ticket = model.ticket { TicketDetailsView(ticket: ticket).environment(model) }
    }
    // The side chat said it was on screen while it was open, so this one says so again once it's gone.
    .sheet(
      item: Binding(get: { sideChat.map(SideQuestion.init) }, set: { sideChat = $0?.text }),
      onDismiss: { if model.instance == nil { Presence.show(model.key) } }
    ) { question in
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
        .screenBackground()
      }
    }
    #if DEBUG
      // Screenshots open a state without tapping: a `VisorDraft` environment variable types into the
      // composer, since arguments would mangle its newlines, and `-VisorShow progress` or `details`
      // opens a panel.
      .task {
        if let draft = ProcessInfo.processInfo.environment["VisorDraft"] {
          self.draft = draft
          composing = true
        }

        switch UserDefaults.standard.string(forKey: "VisorShow") {
        case "progress": showsProgress = true
        case "details": showsDetails = true
        default: break
        }
      }
    #endif
    .task(id: model.key) {
      // The server forgets a page that stops saying what it shows, so this repeats while open, as
      // often as the server asks, and every 15 s until it answers.
      // Presence tells this Visor what's on screen; a linked conversation is another's to know.
      var every = Duration.seconds(15)

      while !Task.isCancelled, model.instance == nil {
        every = await Presence.report(model.key) ?? every
        try? await Task.sleep(for: every)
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

  // The batch Visor is working in is the transcript's last entry.
  private func isLast(_ item: TimelineItem) -> Bool {
    guard case .batch = item else { return false }

    return model.items.last?.id == item.id
  }
}

private struct SideQuestion: Identifiable {
  let text: String
  var id: String { text }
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
