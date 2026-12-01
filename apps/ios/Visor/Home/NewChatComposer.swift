import SwiftUI
import VisorKit

struct NewChatComposer: View {
  @Environment(AppModel.self) private var app
  @Environment(\.accessibilityReduceMotion) private var reduceMotion
  @FocusState private var focused: Bool
  @State private var text = ""
  @State private var folder: Project?
  @State private var model: ModelOption?
  @State private var thinking: ThinkingLevel = .off
  @State private var links = NewChatDraft()
  @State private var linking = false
  @State private var attaching = false
  @State private var choosingFolder = false
  @State private var images: [ImageAttachment] = []
  @State private var files: [UploadedFile] = []
  @State private var picking = false
  @State private var sending = false
  @State private var dictation = Dictation()
  @State private var mentions = MentionSearch()

  var body: some View {
    // Always here, though empty while it's put away, so the draft and the sheets outlive it.
    ZStack(alignment: .bottom) {
      if app.compose != nil {
        Palette.bg.opacity(0.55)
          .ignoresSafeArea()
          .onTapGesture { dismiss() }
          .accessibilityHidden(true)
          .transition(.opacity)

        VStack(spacing: 8) {
          menus

          ComposerCard(
            text: $text, focused: $focused, placeholder: "Ask Visor anything", dictation: dictation,
            canSend: canSend, attach: { attaching = true }, tray: tray, chips: chips, send: send
          )
        }
        .disabled(sending)
        .environment(\.composerCaret, app.homeEye)
        // The tab bar's edges, measured on an iPhone 17.
        .padding(.horizontal, MascotButton.inset)
        .padding(.bottom, 8)
        .composerFade()
        .transition(reduceMotion ? .opacity : .move(edge: .bottom).combined(with: .opacity))
        .accessibilityAddTraits(.isModal)
        .accessibilityAction(.escape) { dismiss() }
      }
    }
    .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .bottom)
    .simultaneousGesture(
      DragGesture(minimumDistance: 20).onEnded { swipe in
        if swipe.translation.height > 40 && abs(swipe.translation.width) < swipe.translation.height { dismiss() }
      },
      isEnabled: app.compose != nil
    )
    .animation(reduceMotion ? .easeInOut(duration: 0.2) : .snappy, value: app.compose != nil)
    .attachmentPickers(
      $attaching, images: $images, files: $files, client: app.client, link: { linking = true },
      folder: (folder?.name, { choosingFolder = true })
    ) {
      focused = true
    }
    .sheet(isPresented: $choosingFolder, onDismiss: { focused = true }) { folderPicker }
    .sheet(isPresented: $linking, onDismiss: { focused = true }) {
      LinkPicker(offer: .own(app.dashboard?.todos ?? []), client: app.client, rules: links.rules) { choice, set in
        links.change(choice, set: set)

        return true
      }
    }
    .sheet(isPresented: $picking, onDismiss: { focused = true }) {
      ModelPickerSheet(current: current, thinking: thinking) { picked in
        guard let chosen = picked.settings(thinking: thinking) else { return }

        model = picked
        thinking = chosen.thinkingLevel
      } pickThinking: {
        thinking = $0
      }
      .failureAlert()
    }
    .onChange(of: app.compose, initial: true) { _, request in take(request) }
    .task(id: MentionSearch.query(in: text)) {
      if let query = MentionSearch.query(in: text) {
        await mentions.search(query, app: app, client: app.client, folder: folder?.path, ticket: nil)
      }
    }
    .onDisappear { dictation.cancel() }
  }

  @ViewBuilder
  private var menus: some View {
    if let matches = SlashCommands.matching(text, in: commands), !matches.isEmpty {
      SlashPanel(commands: matches) { command in
        if command.argument == nil {
          command.run("")
          text = ""
        } else {
          text = "/\(command.name) "
        }
      }
    } else if let query = MentionSearch.query(in: text) {
      MentionPanel(search: mentions) { token in
        text = MentionSearch.replacing(query: query, in: text, with: token)
      }
    }
  }

  private var commands: [SlashCommand] {
    SlashCommands.newChat(
      model: current, thinking: thinking, app: app,
      setModel: { picked in
        model = picked
        thinking = picked.settings(thinking: thinking)?.thinkingLevel ?? thinking
      },
      setThinking: { thinking = $0 })
  }

  private var chips: some View {
    ComposerChips {
      if let chosen = folder {
        Button {
          folder = nil
        } label: {
          ChipLabel(chosen.name, systemImage: "xmark", active: true)
        }
        .accessibilityLabel("Remove folder \(chosen.name)")
      }

      ForEach(files) { file in
        Button {
          files.removeAll { $0.id == file.id }
        } label: {
          ChipLabel(file.name, systemImage: "xmark", active: true)
        }
        .accessibilityLabel("Remove \(file.name)")
      }

      ForEach(links.chosen) { choice in
        Button {
          links.change(choice, set: false)
        } label: {
          ChipLabel(choice.name, systemImage: "xmark", active: true)
        }
        .accessibilityLabel("Remove \(choice.name)")
      }

      Button {
        picking = true
      } label: {
        ModelChipLabel(model: current, thinking: thinking)
      }
      .accessibilityLabel(current.map { "Model \($0.name), thinking \(thinking.rawValue)" } ?? "Choose a model")
    }
  }

  private var folderPicker: some View {
    NavigationStack {
      List {
        Button("No folder") { pick(nil) }

        ForEach(app.dashboard?.projects ?? []) { project in
          Button(project.name) { pick(project) }
        }
      }
      .navigationTitle("Folder")
      .navigationBarTitleDisplayMode(.inline)
    }
    .presentationDetents([.medium, .large])
  }

  private func pick(_ project: Project?) {
    folder = project
    choosingFolder = false
  }

  private var current: ModelOption? { model ?? app.catalog.defaultModel }

  private var canSend: Bool {
    !text.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty || !images.isEmpty || !files.isEmpty
  }

  private var tray: AttachmentTray? {
    guard !images.isEmpty else { return nil }

    return AttachmentTray(
      items: images.enumerated().map { AttachmentThumb(id: "image-\($0.offset)", picture: .encoded($0.element)) },
      remove: { images.remove(at: $0) },
      markUp: { if images.indices.contains($0) { images[$0] = $1 } })
  }

  private func take(_ request: NewChatRequest?) {
    guard let request else {
      if dictation.active { dictation.cancel() }

      return
    }

    if let project = request.folder { folder = project }

    focused = true
  }

  private func dismiss() {
    if dictation.active { dictation.cancel() }

    focused = false
    app.compose = nil
  }

  private func send() {
    let content = text.trimmingCharacters(in: .whitespacesAndNewlines)

    guard canSend else { return }

    if dictation.active { dictation.cancel() }

    if SlashCommands.run(content, in: commands) {
      text = ""

      return
    }

    sending = true

    Task {
      defer { sending = false }

      let agent = current?.settings(thinking: thinking)
      let chat = NewChat(
        content: UploadedFile.withFiles(content, files), links: links.request, planningSource: links.source,
        images: images.isEmpty ? nil : images, folder: folder?.path, agent: agent)

      guard let key = await app.attempt("Couldn't start the chat", { try await $0.startChat(chat).key }) else { return }

      text = ""
      images = []
      files = []
      links = NewChatDraft()
      dismiss()
      app.path.append(.conversation(key))
    }
  }
}

private struct NewChatDraft {
  var tickets: [TicketResult] = []
  var pulls: [PullResult] = []
  var about: LinkChoice?

  var chosen: [LinkChoice] { tickets.map(LinkChoice.ticket) + pulls.map(LinkChoice.pull) + [about].compactMap { $0 } }

  var rules: LinkRules { LinkRules(linked: Set(chosen.map(\.id)), single: [.todo, .event]) }

  var request: NewChatLinks? {
    NewChatLinks(tickets: tickets.map { ($0.key, $0.summary) }, pulls: pulls.map(\.url))
  }

  var source: PlanningSource? {
    switch about {
    case .todo(let todo): PlanningSource(kind: "todo", id: todo.id)
    case .event(let event): PlanningSource(kind: "event", id: event.id)
    default: nil
    }
  }

  mutating func change(_ choice: LinkChoice, set: Bool) {
    switch choice {
    case .ticket(let ticket):
      tickets.removeAll { $0.key == ticket.key }
      if set { tickets.append(ticket) }
    case .pull(let pull):
      pulls.removeAll { $0.url == pull.url }
      if set { pulls.append(pull) }
    case .todo, .event: about = set ? choice : nil
    case .chat, .project, .url: break
    }
  }
}
