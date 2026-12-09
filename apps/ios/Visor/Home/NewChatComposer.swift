import SwiftUI
import VisorKit

struct NewChatComposer: View {
  @Environment(AppModel.self) private var app
  @FocusState private var focused: Bool
  @State private var text = ""
  @State private var caret: TextSelection?
  @State private var directory: Project?
  @State private var model: ModelOption?
  @State private var thinking: ThinkingLevel = .off
  @State private var links = NewChatDraft()
  @State private var linking = false
  @State private var attaching = false
  @State private var choosingDirectory = false
  @State private var place: NewChatPlace = .directory
  @State private var choosingPlace = false
  @State private var images: [ImageAttachment] = []
  @State private var files: [UploadedFile] = []
  @State private var picking = false
  @State private var sending = false
  @State private var dictation = Dictation()
  @State private var mentions = MentionSearch()

  var body: some View {
    // Always here, though empty while it's put away, so the draft and the sheets outlive it.
    ComposerOverlay(shown: app.compose != nil, dismiss: dismiss) {
      VStack(spacing: 8) {
        menus

        ComposerCard(
          text: $text, focused: $focused, placeholder: "Ask Visor anything", dictation: dictation,
          canSend: canSend, attach: { attaching = true }, tray: tray, chips: chips, send: send,
          caret: $caret
        )
      }
      .disabled(sending)
      .environment(\.composerCaret, app.homeEye)
    }
    .attachmentPickers(
      $attaching, images: $images, files: $files, client: app.client, link: { linking = true },
      directory: (directory?.name, { choosingDirectory = true })
    ) {
      focused = true
    }
    .sheet(isPresented: $choosingDirectory, onDismiss: { focused = true }) { directoryPicker }
    .sheet(isPresented: $choosingPlace, onDismiss: { focused = true }) {
      if let directory { NewChatWhere(project: directory, place: place) { move(to: $0) } }
    }
    .sheet(isPresented: $linking, onDismiss: { focused = true }) {
      LinkPicker(offer: .own(app.dashboard?.todos ?? []), client: app.client, rules: links.rules) { choice, set in
        links.change(choice, set: set)

        return true
      }
    }
    .sheet(isPresented: $picking, onDismiss: { focused = true }) {
      ModelPickerSheet(current: current, thinking: thinking) {
        choose($0)
      } pickThinking: {
        thinking = $0
      }
      .failureAlert()
    }
    .onChange(of: app.compose, initial: true) { _, request in take(request) }
    .onChange(of: directory) { move(to: .directory) }
    .task(id: MentionSearch.query(in: text)) {
      if let query = MentionSearch.query(in: text) {
        await mentions.search(query, app: app, client: app.client, directory: directory?.path, ticket: nil)
      }
    }
    .onDisappear { dictation.cancel() }
  }

  private var menus: some View {
    ComposerMenus(text: $text, commands: commands, mentions: mentions)
  }

  private var commands: [SlashCommand] {
    SlashCommands.newChat(
      model: current, thinking: thinking, app: app,
      setModel: choose, setThinking: { thinking = $0 })
  }

  private func choose(_ picked: ModelOption) {
    guard let chosen = picked.settings(thinking: thinking) else { return }

    model = picked
    thinking = chosen.thinkingLevel
  }

  private var chips: some View {
    ComposerChips {
      if let chosen = directory {
        Button {
          directory = nil
        } label: {
          ChipLabel(chosen.name, systemImage: "xmark", active: true)
        }
        .accessibilityLabel("Remove directory \(chosen.name)")

        Button {
          choosingPlace = true
        } label: {
          ChipLabel(place.label, systemImage: place.symbol, mono: place.mono)
        }
        .accessibilityLabel("Where Visor edits: \(place.label)")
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

  private var directoryPicker: some View {
    NavigationStack {
      List {
        Button("No directory") { pick(nil) }

        ForEach(app.dashboard?.projects ?? []) { project in
          Button(project.name) { pick(project) }
        }
      }
      .navigationTitle("Directory")
      .navigationBarTitleDisplayMode(.inline)
    }
    .presentationDetents([.medium, .large])
  }

  private func move(to next: NewChatPlace) {
    place = next
    links.follow(next)
  }

  private func pick(_ project: Project?) {
    directory = project
    choosingDirectory = false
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

    if let project = request.directory { directory = project }

    if let instance = request.instance {
      let lead = app.group.link?.others.map { MentionHandle.token($0.name) + " " }.first { text.hasPrefix($0) }

      text = MentionHandle.token(instance.name) + " " + text.dropFirst(lead?.count ?? 0)
    }

    focused = true
    // oxlint-disable-next-line visor/comments
    // SwiftUI puts the caret near the start as the field takes focus, so it moves to the end after.
    Task { caret = TextSelection(insertionPoint: text.endIndex) }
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
      var chat = NewChat(
        content: UploadedFile.withFiles(content, files), links: links.request, planningSource: links.source,
        images: images.isEmpty ? nil : images, folder: directory?.path, agent: agent)

      chat.readMentions = true

      if directory != nil {
        chat.mode = place.mode
        chat.worktree = place.worktree
      }

      guard let key = await app.attempt("Couldn't start the chat", { try await $0.startChat(chat).key }) else { return }

      text = ""
      images = []
      files = []
      links = NewChatDraft()
      place = .directory
      dismiss()
      app.path.append(.conversation(key))
    }
  }
}

private struct NewChatDraft {
  var tickets: [TicketResult] = []
  var pulls: [PullResult] = []
  var about: LinkChoice?
  var worktreeTicket: String?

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
      if set { tickets.append(ticket) } else if ticket.key == worktreeTicket { worktreeTicket = nil }
    case .pull(let pull):
      pulls.removeAll { $0.url == pull.url }
      if set { pulls.append(pull) }
    case .todo, .event: about = set ? choice : nil
    case .chat, .project, .url: break
    }
  }

  mutating func follow(_ place: NewChatPlace) {
    if let previous = worktreeTicket { tickets.removeAll { $0.key == previous } }

    worktreeTicket = nil

    guard case .existing(let worktree) = place, let key = worktree.ticket else { return }

    tickets.removeAll { $0.key == key }
    tickets.insert(TicketResult(key: key), at: 0)
    worktreeTicket = key
  }
}
