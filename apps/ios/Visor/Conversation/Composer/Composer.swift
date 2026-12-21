import PhotosUI
import SwiftUI
import VisorKit

struct Composer: View {
  @Environment(AppModel.self) private var app
  @Environment(ConversationModel.self) private var model
  @Environment(\.openURL) private var openURL
  let source: ComposerTextSource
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
  @State private var links: TicketLinks?
  @State private var showsContext = false
  @State private var sendingPicks = false
  @State private var held = false
  @State private var hold = ComposerHold()

  init(
    buffer: ComposerTextBuffer, focused: FocusState<Bool>.Binding, open: Binding<Bool>,
    images: Binding<[ImageAttachment]>, atLatest: Bool = true, toLatest: @escaping () -> Void = {},
    voice: ChatVoiceSwitch? = nil, onBtw: @escaping (String) -> Void
  ) {
    source = .buffer(buffer)
    self.focused = focused
    _open = open
    _images = images
    self.atLatest = atLatest
    self.toLatest = toLatest
    self.voice = voice
    self.onBtw = onBtw
  }

  init(
    text: Binding<String>, focused: FocusState<Bool>.Binding, open: Binding<Bool>,
    images: Binding<[ImageAttachment]>, atLatest: Bool = true, toLatest: @escaping () -> Void = {},
    voice: ChatVoiceSwitch? = nil, onBtw: @escaping (String) -> Void
  ) {
    source = .binding(text)
    self.focused = focused
    _open = open
    _images = images
    self.atLatest = atLatest
    self.toLatest = toLatest
    self.voice = voice
    self.onBtw = onBtw
  }

  var body: some View {
    hold.take = { held = true }
    hold.release = release

    return VStack(spacing: ComposerLook.stack) { content }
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
      .onChange(of: source.isEmpty) { wasEmpty, isEmpty in
        if !isEmpty { open = true }

        if !shell, wasEmpty, !isEmpty, source.text.hasPrefix("!") {
          shell = true
          source.setText(String(source.text.dropFirst()))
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
          .task {
            let panel = DemoMode.panel ?? ""

            if Self.captured.contains(panel) { compose() }

            if ComposerClipDemo.panels.contains(panel) {
              ComposerClipDemo.seed(
                panel: panel, conversation: model.key, files: &files, images: &images, quote: &model.quote)
              compose()
            }
          }
          .showsForCapture("composer-link") { linking = true }
        #endif
      #else
        .sheet(isPresented: $linking) { ChatLinkPicker().environment(model) }
        .sheet(isPresented: $showsContext) {
          if let agent = model.agent { ContextSheet(agent: agent).environment(model) }
        }
      #endif
      .onDisappear { dictation.cancel() }
      .task(id: source.mentionQuery) {
        if let query = source.mentionQuery {
          await mentions.search(
            query, app: app, client: model.client, directory: model.ticket?.workspace ?? model.ticket?.repository,
            ticket: model.ticket?.key)
        }
      }
      .task(id: model.client?.server.origin) { await capabilities?.load() }
      .task(id: linksKey) { if model.ticket != nil { await loadLinks() } }
      .environment(\.composerHold, hold)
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
    !source.isEmpty || !images.isEmpty || !files.isEmpty || model.quote != nil || (picks.waiting && !sendingPicks)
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
      dictation.start(into: source.binding)
    }
  }

  @ViewBuilder
  private var above: some View {
    if ComposerLook.menusInStack { menus }

    if !ComposerLook.clipsInTray, !files.isEmpty {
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
  }

  @ViewBuilder private var menus: some View {
    if !shell && (source.isSlashQuery || source.mentionQuery != nil) {
      ComposerMenus(
        textSource: source, commands: source.isSlashQuery ? commands : [], mentions: mentions,
        focused: focused.wrappedValue)
    }
  }

  private var card: some View {
    let hasClips =
      !images.isEmpty || !files.isEmpty || (picks.waiting && !sendingPicks)
      || (ComposerLook.clipsInTray && model.quote != nil)
    let canSend = source.hasContent || (!shell && hasClips)

    return ComposerCard(
      textSource: source, focused: focused, placeholder: placeholder, mode: shell ? .shell : .message,
      dictation: dictation, canSend: canSend, working: model.working, attach: { attaching = true }, tray: tray,
      chips: shell || model.agent != nil ? chips : nil, send: submit, stop: model.stopTurn,
      slim: !open && !drafting && !dictation.active,
      removeLastClip: removeLastClip
    )
    .composerMenus(menus)
  }

  private var tray: AttachmentTray? {
    let trayFiles = ComposerLook.clipsInTray && !shell ? files : []
    let trayPicks = ComposerLook.clipsInTray && !shell && !sendingPicks ? picks.clips : []
    let trayImages = ComposerLook.clipsInTray && shell ? [] : images
    let trayQuote = ComposerLook.clipsInTray && shell ? nil : model.quote

    guard !trayImages.isEmpty || trayQuote != nil || !trayFiles.isEmpty || !trayPicks.isEmpty else { return nil }

    return AttachmentTray(
      items: trayImages.enumerated().map { AttachmentThumb(id: "image-\($0.offset)", picture: .encoded($0.element)) },
      remove: { index in withAnimation(ComposerLook.clipChange) { _ = images.remove(at: index) } },
      markUp: { if images.indices.contains($0) { images[$0] = $1 } },
      comment: trayQuote.map { quote in
        AttachedComment(text: quote) { withAnimation(ComposerLook.clipChange) { model.quote = nil } }
      },
      files: trayFiles,
      removeFile: { file in withAnimation(ComposerLook.clipChange) { files.removeAll { $0.id == file.id } } },
      picks: trayPicks)
  }

  private func removeLastClip() -> Bool {
    guard ComposerLook.clipsInTray, !shell else { return false }

    return withAnimation(ComposerLook.clipChange) {
      if !sendingPicks, picks.removeLast() { return true }

      if !files.isEmpty {
        files.removeLast()
        return true
      }

      if !images.isEmpty {
        images.removeLast()
        return true
      }

      if model.quote != nil {
        model.quote = nil
        return true
      }

      return false
    }
  }

  private var commands: [SlashCommand] {
    SlashCommands.all(
      for: model, app: app,
      sources: ComposerCommandSources(
        skills: skills, links: links, openURL: openURL, btw: onBtw, showContext: { showsContext = true },
        voice: voice))
  }

  private var capabilities: Cached<Capabilities>? {
    model.client.map { app.queries(for: $0)[CapabilitiesService.capabilities] }
  }

  private var skills: [Capabilities.Skill] { capabilities?.value?.skills ?? [] }

  private var linksKey: [String?] {
    let ticket = model.ticket

    return [
      model.client?.server.origin.absoluteString, ticket?.stage, ticket?.pullRequest?.url, ticket?.linkedTicket?.key,
    ]
  }

  private func loadLinks() async {
    guard let client = model.client else { return }

    let linked = try? await app.queries(for: client).fetch(ChatsService.links(of: model.key))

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
    let trimmed = source.text.trimmingCharacters(in: .whitespacesAndNewlines)

    if dictation.active { dictation.cancel() }

    if shell {
      model.runShell(trimmed)
      source.setText("")

      return
    }

    if SlashCommands.run(trimmed, in: commands) {
      source.setText("")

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
    source.setText("")
    images = []
    files = []
  }
}

@MainActor
final class ComposerHold: Equatable {
  var take: () -> Void
  var release: (_ refocus: Bool) -> Void

  init(take: @escaping () -> Void = {}, release: @escaping (_ refocus: Bool) -> Void = { _ in }) {
    self.take = take
    self.release = release
  }

  static let idle = ComposerHold()

  static func == (lhs: ComposerHold, rhs: ComposerHold) -> Bool { lhs === rhs }
}

extension EnvironmentValues {
  @Entry var composerHold = ComposerHold.idle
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
    .hint("Latest message")
    .transition(.scale.combined(with: .opacity))
  }
}
