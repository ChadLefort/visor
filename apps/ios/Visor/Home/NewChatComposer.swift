import SwiftUI
import VisorKit

/// Home's composer, the same as a conversation's: a slim field at rest that opens into the glass card.
/// A new chat's folder, links and model ride as chips along the card's bottom, since it needs its
/// folder before it starts.
struct NewChatComposer: View {
  @Environment(AppModel.self) private var app
  var focused: FocusState<Bool>.Binding
  /// What's typed, as it changes, for Sentinel to watch.
  var typed: (String) -> Void = { _ in }
  @State private var open = false
  @State private var text = ""
  @State private var folder: Project?
  @State private var model: ModelOption?
  @State private var thinking: ThinkingLevel = .off
  @State private var links = NewChatDraft()
  @State private var linking = false
  @State private var picking = false
  @State private var sending = false
  @State private var dictation = Dictation()

  var body: some View {
    VStack(spacing: 8) {
      if open || !text.isEmpty {
        ComposerCard(
          text: $text, focused: focused, placeholder: "Ask Visor anything", dictation: dictation,
          canSend: !text.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty, attach: { linking = true },
          chips: AnyView(chips), send: send)
      } else {
        ComposerInput(placeholder: "Ask Visor anything", asks: false) {
          compose()
        } dictate: {
          compose()
          dictation.toggle(into: $text)
        }
      }
    }
    .animation(.snappy, value: open)
    .disabled(sending)
    .sheet(isPresented: $linking, onDismiss: { if !links.isEmpty { compose() } }) {
      LinkPicker(offer: links.offer(app.dashboard?.todos), client: app.client, rules: links.rules) { choice, set in
        links.change(choice, set: set)

        return true
      }
    }
    .sheet(isPresented: $picking) {
      ModelPickerSheet(current: current, thinking: thinking) { picked in
        model = picked
        thinking = picked.settings(thinking: thinking).thinkingLevel
      } pickThinking: {
        thinking = $0
      }
      .failureAlert()
    }
    .onChange(of: text) { _, now in typed(now) }
    // The palette's New chat, or New chat in a project, opens the composer here, also when it
    // switched to Home's tab to ask.
    .onChange(of: app.compose) { _, request in take(request) }
    .onAppear { take(app.compose) }
    .onChange(of: focused.wrappedValue) { _, isFocused in
      if !isFocused && text.isEmpty && links.isEmpty && !dictation.listening { open = false }
    }
  }

  private var chips: some View {
    ComposerChips {
      Button {
        picking = true
      } label: {
        ModelChipLabel(model: current, thinking: thinking)
      }
      .accessibilityLabel(current.map { "Model \($0.name), thinking \(thinking.rawValue)" } ?? "Choose a model")

      Menu {
        Button("No folder") { folder = nil }

        ForEach(app.dashboard?.projects ?? []) { project in
          Button(project.name) { folder = project }
        }
      } label: {
        ChipLabel(folder?.name ?? "No folder", systemImage: "folder", active: folder != nil)
      }

      ForEach(links.chosen) { choice in
        Button {
          links.change(choice, set: false)
        } label: {
          ChipLabel(choice.name, systemImage: "xmark", active: true)
        }
        .accessibilityLabel("Remove \(choice.name)")
      }
    }
  }

  private var current: ModelOption? { model ?? app.catalog.defaultModel }

  private func take(_ request: NewChatRequest?) {
    guard let request else { return }

    if let project = request.folder { folder = project }

    compose()
    app.compose = nil
  }

  private func compose() {
    open = true
    focused.wrappedValue = true
  }

  private func send() {
    let content = text.trimmingCharacters(in: .whitespacesAndNewlines)

    guard !content.isEmpty else { return }

    if dictation.listening { dictation.toggle(into: $text) }

    sending = true

    Task {
      defer { sending = false }

      let agent = current?.settings(thinking: thinking)
      let chat = NewChat(
        content: content, links: links.request, planningSource: links.source, folder: folder?.path, agent: agent)

      guard let key = await app.attempt("Couldn't start the chat", { _ in try await app.newChat(chat) }) else { return }

      text = ""
      links = NewChatDraft()
      open = false
      focused.wrappedValue = false
      app.path.append(.conversation(key))
    }
  }
}

/// What a new chat starts linked to, as the web's new chat links it: tickets and pull requests that
/// join the ones picked, and one todo or event, which take each other's place.
private struct NewChatDraft {
  var tickets: [TicketResult] = []
  var pulls: [PullResult] = []
  var about: LinkChoice?

  var isEmpty: Bool { tickets.isEmpty && pulls.isEmpty && about == nil }

  var chosen: [LinkChoice] { tickets.map(LinkChoice.ticket) + pulls.map(LinkChoice.pull) + [about].compactMap { $0 } }

  func offer(_ todos: [OwnerTodo]?) -> LinkOffer {
    LinkOffer(work: true, events: true, todos: (todos ?? []).filter { !$0.done }.map(LinkTodo.init))
  }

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
