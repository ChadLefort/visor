import PhotosUI
import SwiftUI
import VisorKit

struct Composer: View {
  @Environment(AppModel.self) private var app
  @Environment(ConversationModel.self) private var model
  @Environment(\.openURL) private var openURL
  @Binding var text: String
  var focused: FocusState<Bool>.Binding
  @Binding var open: Bool
  @Binding var images: [ImageAttachment]
  var atLatest = true
  var toLatest: () -> Void = {}
  var voice: ChatVoiceSwitch?
  let onBtw: (String) -> Void
  @State private var shell = false
  @State private var attaching = false
  @State private var files: [UploadedFile] = []
  @State private var linking = false
  @State private var mentions = MentionSearch()
  @State private var dictation = Dictation()
  @State private var skills: [SkillInfo] = []
  @State private var links: TicketLinks?
  @State private var showsContext = false
  @State private var sendingPicks = false
  @State private var held = false

  var body: some View {
    VStack(spacing: ComposerLook.stack) { content }
      .padding(ComposerLook.outer)
      .animation(ComposerLook.opening, value: open)
      .animation(.snappy, value: atLatest)
      .attachmentPickers($attaching, images: $images, files: $files, client: model.client, link: { linking = true }) {
        compose()
      }
      .onChange(of: focused.wrappedValue) { _, isFocused in
        if isFocused, ComposerLook.restsSlim { open = true }

        rest()
      }
      .onChange(of: text) { before, typed in
        if !typed.isEmpty { open = true }

        if !shell, before.isEmpty, typed.hasPrefix("!") {
          shell = true
          text = String(typed.dropFirst())
        }
      }
      .onChange(of: model.quote) { _, quote in
        if quote != nil { compose() }
      }
      #if os(macOS)
        .attachMenuPopover(isPresented: $linking) { ChatLinkPicker().environment(model) }
        .chipPopover(isPresented: $showsContext) {
          if let agent = model.agent { ContextPopover(agent: agent).environment(model) }
        }
        #if DEBUG
          // oxlint-disable-next-line visor/comments -- -VisorShow is passed by the screenshot capture script
          // `-VisorShow` with the composer's own name, or one of its chips' or popovers' names, opens it first.
          .task { if Self.captured.contains(DemoMode.panel ?? "") { compose() } }
          .showsForCapture("composer-link") { linking = true }
        #endif
      #else
        .sheet(isPresented: $linking) { ChatLinkPicker().environment(model) }
        .sheet(isPresented: $showsContext) {
          if let agent = model.agent { ContextSheet(agent: agent).environment(model) }
        }
      #endif
      .onDisappear { dictation.cancel() }
      .task(id: MentionSearch.query(in: text)) {
        if let query = MentionSearch.query(in: text) {
          await mentions.search(
            query, app: app, client: model.client, directory: model.ticket?.workspace ?? model.ticket?.repository,
            ticket: model.ticket?.key)
        }
      }
      .task(id: model.client?.server.origin) { await loadSkills() }
      .task(id: linksKey) { await loadLinks() }
      .environment(\.composerHold, ComposerHold(take: { held = true }, release: release))
  }

  #if os(macOS) && DEBUG
    private static let captured: Set = ["composer", "composer-link", "thinking", "model", "context", "usage"]
  #endif

  private func rest() {
    if !focused.wrappedValue && !drafting && !dictation.active && !held {
      open = false
      shell = false
    }
  }

  private func release(refocus: Bool) {
    held = false

    if refocus, open { focused.wrappedValue = true } else { rest() }
  }

  private var drafting: Bool {
    !text.isEmpty || !images.isEmpty || !files.isEmpty || model.quote != nil || (picks.waiting && !sendingPicks)
  }

  private var picks: ComposerPicks { ComposerPicks(conversation: model.key) }

  @ViewBuilder
  private var content: some View {
    if open || drafting || ComposerLook.restsSlim {
      if open || drafting { above }

      card
    } else {
      OfferedReplies()

      HStack(spacing: 10) {
        dock

        if !atLatest { LatestButton(action: toLatest) }
      }
    }
  }

  private var dock: some View {
    ComposerInput(placeholder: placeholder) {
      compose()
    } dictate: {
      compose()
      dictation.start(into: $text)
    }
  }

  @ViewBuilder
  private var above: some View {
    if ComposerLook.menusInStack { menus }

    if !files.isEmpty {
      ComposerChips {
        ForEach(files) { file in
          Button {
            files.removeAll { $0.id == file.id }
          } label: {
            ChipLabel(file.name, systemImage: "xmark", active: true)
          }
        }
      }
    }

    if !shell { picks.chips }
  }

  private var menus: some View {
    ComposerMenus(
      text: $text, commands: !shell && SlashMatching.isQuery(text) ? commands : [], mentions: shell ? nil : mentions,
      focused: focused.wrappedValue)
  }

  private var card: some View {
    let canSend =
      !text.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty || !images.isEmpty || !files.isEmpty
      || (!shell && picks.waiting && !sendingPicks)

    return ComposerCard(
      text: $text, focused: focused, placeholder: placeholder, mode: shell ? .shell : .message, dictation: dictation,
      canSend: canSend, working: model.working, attach: { attaching = true }, tray: tray,
      chips: shell || model.agent != nil ? chips : nil, send: submit, stop: model.stopTurn,
      slim: !open && !drafting && !dictation.active
    )
    .composerMenus(menus)
  }

  private var tray: AttachmentTray? {
    guard !images.isEmpty || model.quote != nil else { return nil }

    return AttachmentTray(
      items: images.enumerated().map { AttachmentThumb(id: "image-\($0.offset)", picture: .encoded($0.element)) },
      remove: { images.remove(at: $0) },
      markUp: { if images.indices.contains($0) { images[$0] = $1 } },
      comment: model.quote.map { quote in AttachedComment(text: quote) { model.quote = nil } })
  }

  private var commands: [SlashCommand] {
    SlashCommands.all(
      for: model, app: app,
      sources: ComposerCommandSources(
        skills: skills, links: links, openURL: openURL, btw: onBtw, showContext: { showsContext = true },
        voice: voice))
  }

  private func loadSkills() async {
    let found = try? await model.client?.skills()

    guard !Task.isCancelled else { return }

    skills = found ?? []
  }

  private var linksKey: [String?] {
    let ticket = model.ticket

    return [
      model.client?.server.origin.absoluteString, ticket?.stage, ticket?.pullRequest?.url, ticket?.linkedTicket?.key,
    ]
  }

  private func loadLinks() async {
    let linked = try? await model.client?.links(of: model.key)

    guard !Task.isCancelled else { return }

    links = linked
  }

  @ViewBuilder private var chips: some View {
    if shell {
      Button {
        shell = false
        focused.wrappedValue = true
      } label: {
        ChipLabel("shell", systemImage: "xmark", mono: true, active: true)
      }
      .accessibilityLabel("Back to a message")
    } else if let agent = model.agent {
      StatusChips(agent: agent)
    }
  }

  private func compose() {
    open = true
    focused.wrappedValue = true
  }

  private var placeholder: String {
    if shell { return "Run a command in this directory" }

    guard let ticket = model.ticket else { return "Message" }

    if ticket.isChat { return model.working ? "Reply to steer Visor" : "Reply to Visor" }

    return model.working ? "Reply to steer \(ticket.stageName)" : "Reply about \(ticket.stageName)"
  }

  private func submit() {
    let trimmed = text.trimmingCharacters(in: .whitespacesAndNewlines)

    if dictation.active { dictation.cancel() }

    if shell {
      model.runShell(trimmed)
      text = ""

      return
    }

    if SlashCommands.run(trimmed, in: commands) {
      text = ""

      return
    }

    let typed = model.quote.map { Quote.message($0, trimmed) } ?? trimmed
    let carrying = picks.waiting && !sendingPicks
    let message: ComposerPicks.Message

    do {
      message =
        carrying ? try picks.message(typed, images: images) : ComposerPicks.Message(text: typed, images: images) {}
    } catch {
      app.failure = error.localizedDescription

      return
    }

    if carrying { sendingPicks = true }

    model.send(message.text, images: message.images, files: files, typed: true) { delivered in
      if carrying { sendingPicks = false }

      if delivered { message.sent() }
    }
    model.quote = nil
    text = ""
    images = []
    files = []
  }
}

struct ComposerHold {
  var take: () -> Void = {}
  var release: (_ refocus: Bool) -> Void = { _ in }
}

extension EnvironmentValues {
  @Entry var composerHold = ComposerHold()
}

struct OfferedReplies: View {
  @Environment(ConversationModel.self) private var model

  var body: some View {
    if let offer = model.suggestedReplies, model.answering != offer.id {
      ReplyChips(offer: offer, dismiss: { model.dismissReplies(offer.id) }) { model.answer($0, to: offer.id) }
        .id(offer.id)
        .transition(.opacity)
    }
  }
}

struct LatestButton: View {
  static let size: CGFloat = 48
  let action: () -> Void

  var body: some View {
    Button(action: action) {
      Image(systemName: "arrow.down").font(.system(size: 17, weight: .medium)).frame(
        width: Self.size, height: Self.size)
    }
    .foregroundStyle(Palette.text)
    .glassEffect(Palette.glass.interactive(), in: .circle)
    .accessibilityLabel("Latest message")
    .transition(.scale.combined(with: .opacity))
  }
}
