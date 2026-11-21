import SwiftUI
import VisorKit

/// Home's composer, the same as a conversation's: a slim field at rest that opens into the glass card.
/// A new chat's folder, link and model ride as chips above the card, since it needs its folder before
/// it starts.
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
  @State private var link: ItemLinks?
  @State private var linking = false
  @State private var picking = false
  @State private var sending = false
  @State private var dictation = Dictation()

  var body: some View {
    VStack(spacing: 8) {
      if open || !text.isEmpty {
        chips

        ComposerCard(
          text: $text, focused: focused, placeholder: "Ask Visor anything", dictation: dictation,
          canSend: !text.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty, attach: { linking = true },
          send: send)
      } else {
        ComposerInput(placeholder: "Ask Visor anything") {
          compose()
        } dictate: {
          compose()
          dictation.toggle(into: $text)
        }
      }
    }
    .animation(.snappy, value: open)
    .disabled(sending)
    .linkPrompt(isPresented: $linking) {
      link = $0
      compose()
    }
    .sheet(isPresented: $picking) {
      ModelPickerSheet(current: current, thinking: thinking) { picked in
        model = picked
        if !picked.thinkingLevels.contains(thinking) { thinking = picked.thinkingLevels.first ?? .off }
      } pickThinking: {
        thinking = $0
      }
      .failureAlert()
    }
    .onChange(of: text) { _, now in typed(now) }
    // The palette's New chat, or New chat in a project, opens the composer here.
    .onChange(of: app.compose) { _, request in
      guard let request else { return }

      if let project = request.folder { folder = project }

      compose()
      app.compose = nil
    }
    .onChange(of: focused.wrappedValue) { _, isFocused in
      if !isFocused && text.isEmpty && link == nil && !dictation.listening { open = false }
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

      if let link {
        Button {
          self.link = nil
        } label: {
          ChipLabel(link.label, systemImage: "xmark", active: true)
        }
      }
    }
  }

  private var current: ModelOption? { model ?? app.catalog.defaultModel }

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

      let agent = current.map { AgentSettings(provider: $0.provider, modelId: $0.id, thinkingLevel: thinking) }
      let chat = NewChat(content: content, links: link, folder: folder?.path, agent: agent)

      guard let key = await app.attempt("Couldn't start the chat", { _ in try await app.newChat(chat) }) else { return }

      text = ""
      link = nil
      open = false
      focused.wrappedValue = false
      app.path.append(.conversation(key))
    }
  }
}
