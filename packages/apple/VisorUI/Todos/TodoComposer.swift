import SwiftUI
import VisorKit

struct TodoComposer: View {
  @Environment(AppModel.self) private var app
  @FocusState private var focused: Bool
  @State private var text = ""
  @State private var links = TodoLinks()
  @State private var linking = false
  @State private var sending = false
  @State private var dictation = Dictation()

  var body: some View {
    ComposerOverlay(shown: app.addingTodo, dismiss: dismiss) {
      ComposerCard(
        textSource: .binding($text), focused: $focused, placeholder: "Add a todo", dictation: dictation,
        canSend: canSend,
        attach: { linking = true }, chips: chips, send: add
      )
      .disabled(sending)
      .onAppear { focused = true }
      #if os(macOS)
        .attachMenuPopover(isPresented: $linking) { linkPicker }
        .onChange(of: linking) { if !linking { focused = true } }
      #endif
    }
    #if !os(macOS)
      .sheet(isPresented: $linking, onDismiss: { focused = true }) { linkPicker }
    #endif
    .onDisappear { dictation.cancel() }
  }

  private var linkPicker: some View {
    LinkPicker(offer: TodoLinks.offer(chats: chats, events: false), client: app.client, rules: links.rules(linked)) {
      choice, set in
      links.change(choice, set: set)

      return true
    }
  }

  private var chips: some View {
    ComposerChips {
      ForEach(linked) { choice in
        Button {
          links.change(choice, set: false)
        } label: {
          ChipLabel(choice.name, systemImage: "xmark", active: true)
        }
        .accessibilityLabel("Remove \(choice.name)")
      }
    }
  }

  private var chats: [LinkChat] { (app.dashboard?.conversations ?? []).map(LinkChat.init) }

  private var linked: [LinkChoice] { links.choices(projects: app.dashboard?.projects ?? [], chats: chats) }

  private var lines: [Substring] {
    text.trimmingCharacters(in: .whitespacesAndNewlines).split(
      separator: "\n", maxSplits: 1, omittingEmptySubsequences: false)
  }

  private var title: String { String(lines.first ?? "").trimmingCharacters(in: .whitespaces) }

  private var notes: String { lines.count > 1 ? String(lines[1]).trimmingCharacters(in: .whitespacesAndNewlines) : "" }

  private var canSend: Bool {
    let limits = ServerLimits.server

    return !title.isEmpty && title.utf16.count <= limits.todoTitle && notes.utf16.count <= limits.todoNotes
  }

  private func add() {
    guard canSend, !sending else { return }

    let todo = NewTodo(title: title, notes: notes, links: links)

    if dictation.active { dictation.cancel() }

    sending = true

    Task {
      defer { sending = false }

      guard await app.attempt("Couldn't add the todo", { try await $0.addTodo(todo) }) != nil else { return }

      text = ""
      links = TodoLinks()
      dismiss()
    }
  }

  private func dismiss() {
    if dictation.active { dictation.cancel() }

    focused = false
    app.addingTodo = false
  }
}
