import SwiftUI
import VisorKit

struct TodoComposer: View {
  @Environment(AppModel.self) private var app
  @Environment(\.accessibilityReduceMotion) private var reduceMotion
  @Binding var shown: Bool
  @FocusState private var focused: Bool
  @State private var text = ""
  @State private var links = TodoLinks()
  @State private var linking = false
  @State private var dictation = Dictation()

  var body: some View {
    ZStack(alignment: .bottom) {
      if shown {
        Palette.bg.opacity(0.55)
          .ignoresSafeArea()
          .onTapGesture { dismiss() }
          .accessibilityHidden(true)
          .transition(.opacity)

        ComposerCard(
          text: $text, focused: $focused, placeholder: "Add a todo", dictation: dictation, canSend: !title.isEmpty,
          attach: { linking = true }, chips: chips, send: add
        )
        .padding(.horizontal, MascotButton.inset)
        .padding(.bottom, 8)
        .composerFade()
        .transition(reduceMotion ? .opacity : .move(edge: .bottom).combined(with: .opacity))
        .accessibilityAddTraits(.isModal)
        .accessibilityAction(.escape) { dismiss() }
        .onAppear { focused = true }
      }
    }
    .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .bottom)
    .animation(reduceMotion ? .easeInOut(duration: 0.2) : .snappy, value: shown)
    .sheet(isPresented: $linking, onDismiss: { focused = true }) {
      LinkPicker(offer: offer, client: app.client, rules: rules) { choice, set in
        change(choice, set: set)

        return true
      }
    }
    .onDisappear { dictation.cancel() }
  }

  private var chips: some View {
    ComposerChips {
      ForEach(linked) { choice in
        Button {
          change(choice, set: false)
        } label: {
          ChipLabel(choice.name, systemImage: "xmark", active: true)
        }
        .accessibilityLabel("Remove \(choice.name)")
      }
    }
  }

  private var linked: [LinkChoice] {
    let conversations = app.dashboard?.conversations ?? []
    let projects = app.dashboard?.projects ?? []
    let ticket = links.ticket.map { LinkChoice.ticket(TicketResult(key: $0)) }
    let project = links.project.map { path in
      LinkChoice.project(projects.first { $0.path == path } ?? Project(path: path))
    }
    let chats = links.conversationKeys.map { key in
      LinkChoice.chat(conversations.first { $0.key == key }.map(LinkChat.init) ?? LinkChat(key: key))
    }

    return [ticket, project].compactMap { $0 } + chats + links.urls.map(LinkChoice.url)
  }

  private var offer: LinkOffer {
    LinkOffer(
      work: true, pulls: false, events: false, projects: true, web: true,
      chats: (app.dashboard?.conversations ?? []).map(LinkChat.init))
  }

  private var rules: LinkRules {
    LinkRules(
      linked: Set(linked.map(\.id)), single: [.ticket, .project],
      full: LinkRules.full([.chat: links.conversationKeys.count]))
  }

  private func change(_ choice: LinkChoice, set: Bool) {
    switch choice {
    case .ticket(let ticket): links.ticket = set ? ticket.key : nil
    case .project(let project): links.project = set ? project.path : nil
    case .chat(let chat): links.conversationKeys = TodoLinks.with(links.conversationKeys, chat.key, set: set)
    case .url(let url): links.urls = TodoLinks.with(links.urls, url, set: set)
    case .todo, .pull, .event: break
    }
  }

  private var lines: [Substring] {
    text.trimmingCharacters(in: .whitespacesAndNewlines).split(
      separator: "\n", maxSplits: 1, omittingEmptySubsequences: false)
  }

  private var title: String { String(lines.first ?? "").trimmingCharacters(in: .whitespaces) }

  private func add() {
    guard !title.isEmpty else { return }

    let (title, notes, links) = (
      title, lines.count > 1 ? String(lines[1]).trimmingCharacters(in: .whitespacesAndNewlines) : "", links
    )

    if dictation.active { dictation.cancel() }

    app.perform("Couldn't add the todo") { try await $0.addTodo(title, notes: notes, links: links) }
    text = ""
    self.links = TodoLinks()
    dismiss()
  }

  private func dismiss() {
    if dictation.active { dictation.cancel() }

    focused = false
    shown = false
  }
}
