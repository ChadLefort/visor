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
  private let boundFiles: Binding<[UploadedFile]>?
  private let boundFileMentions: Binding<[FileMention]>?
  private let onStash: (() -> Void)?
  private let onUnstash: (() -> Void)?
  private let onPutBack: ((ComposerStash) -> Void)?
  var blurRequest = 0
  @State private var macFocused = false
  @State private var focusRequest = 0
  @State private var line = ComposerPlaceholder.reply()
  @Environment(\.greetingDate) private var greetingDate
  @State private var shellMode: ShellComposerMode?
  @State private var shellRetry: ShellCommandRetry?
  @State private var sendingShell = false
  @State private var attaching = false
  @State private var ownFiles: [UploadedFile] = []
  @State private var ownFileMentions: [FileMention] = []
  @State private var linking = false
  @State private var mentions = MentionSearch()
  #if os(macOS)
    @State private var mentionLists = MentionLists()
  #endif
  @State private var ownDictation = Dictation()
  private let givenDictation: Dictation?
  @State private var links: TicketLinks?
  @State private var showsContext = false
  @State private var showsFork = false
  @State private var sendingPicks = false
  @State private var holds = 0
  @State private var hold = ComposerHold()

  init(
    buffer: ComposerTextBuffer, dictation: Dictation, focused: FocusState<Bool>.Binding, open: Binding<Bool>,
    images: Binding<[ImageAttachment]>, files: Binding<[UploadedFile]>? = nil,
    fileMentions: Binding<[FileMention]>? = nil, atLatest: Bool = true, toLatest: @escaping () -> Void = {},
    voice: ChatVoiceSwitch? = nil, blurRequest: Int = 0, onStash: (() -> Void)? = nil, onUnstash: (() -> Void)? = nil,
    onPutBack: ((ComposerStash) -> Void)? = nil, onBtw: @escaping (String) -> Void
  ) {
    source = .buffer(buffer)
    givenDictation = dictation
    self.focused = focused
    _open = open
    _images = images
    boundFiles = files
    boundFileMentions = fileMentions
    self.atLatest = atLatest
    self.toLatest = toLatest
    self.voice = voice
    self.blurRequest = blurRequest
    self.onStash = onStash
    self.onUnstash = onUnstash
    self.onPutBack = onPutBack
    self.onBtw = onBtw
  }

  init(
    text: Binding<String>, focused: FocusState<Bool>.Binding, open: Binding<Bool>,
    images: Binding<[ImageAttachment]>, files: Binding<[UploadedFile]>? = nil,
    fileMentions: Binding<[FileMention]>? = nil, atLatest: Bool = true, toLatest: @escaping () -> Void = {},
    voice: ChatVoiceSwitch? = nil, blurRequest: Int = 0, onStash: (() -> Void)? = nil, onUnstash: (() -> Void)? = nil,
    onPutBack: ((ComposerStash) -> Void)? = nil, onBtw: @escaping (String) -> Void
  ) {
    source = .binding(text)
    givenDictation = nil
    self.focused = focused
    _open = open
    _images = images
    boundFiles = files
    boundFileMentions = fileMentions
    self.atLatest = atLatest
    self.toLatest = toLatest
    self.voice = voice
    self.blurRequest = blurRequest
    self.onStash = onStash
    self.onUnstash = onUnstash
    self.onPutBack = onPutBack
    self.onBtw = onBtw
  }

  private var dictation: Dictation { givenDictation ?? ownDictation }

  private var isFocused: Bool {
    #if os(macOS)
      macFocused
    #else
      focused.wrappedValue
    #endif
  }

  private var files: [UploadedFile] {
    get { boundFiles?.wrappedValue ?? ownFiles }
    nonmutating set {
      if let boundFiles { boundFiles.wrappedValue = newValue } else { ownFiles = newValue }
    }
  }

  private var filesBinding: Binding<[UploadedFile]> {
    boundFiles ?? $ownFiles
  }

  private var fileMentions: [FileMention] {
    get { boundFileMentions?.wrappedValue ?? ownFileMentions }
    nonmutating set {
      if let boundFileMentions { boundFileMentions.wrappedValue = newValue } else { ownFileMentions = newValue }
    }
  }

  private var directory: String? { model.ticket?.workspace ?? model.ticket?.repository }

  private var activeMentionedFiles: [FileMention] {
    MentionQuery.mentionedFiles(in: source.text, from: fileMentions)
  }

  var body: some View {
    hold.take = { holds += 1 }
    hold.release = release

    return VStack(spacing: ComposerLook.stack) { content }
      .padding(ComposerLook.outer)
      .animation(ComposerLook.opening, value: open)
      .animation(.snappy, value: atLatest)
      .attachmentPickers(
        $attaching, images: $images, files: filesBinding, client: model.client, link: { linking = true },
        shell: {
          shellMode = shellMode == nil ? .shared : nil
          compose()
        }
      ) {
        compose()
      }
      .onChange(of: isFocused) { _, nowFocused in
        if nowFocused, ComposerLook.restsSlim { open = true }

        rest()
      }
      .onChange(of: source.isEmpty) { wasEmpty, isEmpty in
        if !isEmpty { open = true }

        #if !os(macOS)
          if wasEmpty, !isEmpty, source.text == "!",
            let next = ShellComposerMode.onTextInput("!", isEmpty: true, current: shellMode)
          {
            shellMode = next
            source.setText("")
          }
        #endif
      }
      .onChange(of: model.quote) { _, quote in
        if quote != nil { compose() }
      }
      #if os(macOS)
        .attachMenuPopover(isPresented: $linking) { ChatLinkPicker().environment(model) }
        .chipPopover(isPresented: $showsContext) {
          if let agent = model.agent { ContextPopover(agent: agent).environment(model) }
        }
        .sheet(isPresented: $showsFork) {
          if let ticket = model.ticket { PiForkSheet(ticket: ticket).environment(model) }
        }
      #else
        .sheet(isPresented: $linking) { ChatLinkPicker().environment(model) }
        .sheet(isPresented: $showsContext) {
          if let agent = model.agent { ContextSheet(agent: agent).environment(model) }
        }
      #endif
      .onDisappear { dictation.cancel() }
      .task(id: source.mentionQuery) {
        if shellMode == nil, let query = source.mentionQuery {
          await mentions.search(
            query, app: app, client: model.client, instances: instances, directory: directory,
            ticket: model.ticket?.key,
            runningAgents: model.helpers,
            fileLimitReached: activeMentionedFiles.count >= ServerLimits.server.fileMentions)
        }
      }
      #if os(macOS)
        .readsMentions(
          into: mentionLists,
          of: MentionPlace(
            client: model.client, chat: model.ticket?.key, instances: { instances }, agents: { model.helpers },
            mentions: { source.text.contains("@") }))
      #endif
      .task(id: model.client?.server.origin) { await capabilities?.load() }
      .task(id: linksKey) { if model.ticket != nil { await loadLinks() } }
      .environment(\.composerHold, hold)
  }

  private func rest() {
    if !isFocused && !drafting && !dictation.active && holds == 0 && shellMode == nil {
      open = false
    }
  }

  private func focusField() {
    #if os(macOS)
      focusRequest += 1
    #else
      focused.wrappedValue = true
    #endif
  }

  private func release(refocus: Bool) {
    holds -= 1

    if refocus, open {
      focusField()
    } else {
      // oxlint-disable-next-line visor/comments -- AppKit hands the field its focus back as the popover closes, and the field's report of it is already queued by now
      Task { rest() }
    }
  }

  private var drafting: Bool {
    shellMode != nil || !source.isEmpty || !images.isEmpty || !files.isEmpty || model.quote != nil
      || (picks.waiting && !sendingPicks) || !snippets.isEmpty
  }

  private var picks: ComposerPicks { ComposerPicks(conversation: model.key) }

  private var snippets: [CodeSnippet] {
    WaitingSnippets.shared.items(in: directory, on: model.client?.server.origin)
  }

  private var runningShell: Message.ShellCommand? { model.runningShell }

  private var stopsShell: Bool {
    guard let runningShell, runningShell.requestId != nil else { return false }

    return shellMode != nil || !model.working
  }

  private var canStop: Bool { stopsShell || model.working }

  private var stopLabel: String { stopsShell ? "Stop command" : "Stop response" }

  private func stopActive() {
    if stopsShell, let requestId = runningShell?.requestId {
      model.stopShell(requestId)
    } else {
      model.stopTurn()
    }
  }

  private func handleShellTrigger(_ text: String, isEmpty: Bool) -> Bool {
    guard let next = ShellComposerMode.onTextInput(text, isEmpty: isEmpty, current: shellMode) else {
      return false
    }

    shellMode = next
    open = true

    return true
  }

  private func addFileMention(_ path: String) {
    guard let directory else { return }

    let kept = activeMentionedFiles.filter { $0.path != path }

    fileMentions = kept + [FileMention(folder: directory, path: path)]
  }

  private var named: MentionSources {
    #if os(macOS)
      mentionLists.sources(files: fileMentions.map(\.path))
    #else
      MentionSources()
    #endif
  }

  private var instances: [LinkMember] {
    let link = model.instance == nil ? app.group.link : model.link

    return link?.mentioned(inVm: model.ticket?.workingVm) ?? []
  }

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
    if shellMode == nil && (source.isSlashQuery || source.activeMention != nil) {
      ComposerMenus(
        textSource: source, commands: source.isSlashQuery ? commands : [], mentions: mentions,
        focused: isFocused, onPickFile: addFileMention)
    }
  }

  private var card: some View {
    let inShell = shellMode != nil
    let hasClips =
      !images.isEmpty || !files.isEmpty || (picks.waiting && !sendingPicks)
      || (ComposerLook.clipsInTray && model.quote != nil) || !snippets.isEmpty
    let canSend = inShell ? (source.hasContent && !sendingShell) : (source.hasContent || hasClips)

    return ComposerCard(
      textSource: source, focused: focused, placeholder: placeholder, mode: inShell ? .shell : .message,
      dictation: dictation, canSend: canSend, working: canStop, attach: { attaching = true }, tray: tray,
      chips: inShell || model.agent != nil ? chips : nil, send: submit, stop: stopActive, stopLabel: stopLabel,
      slim: !open && !drafting && !dictation.active, mentions: named,
      onShellTrigger: handleShellTrigger,
      onExitShell: {
        shellMode = nil
        focusField()
      },
      onStopShell: runningShell?.requestId.map { requestId in { model.stopShell(requestId) } },
      onStash: onStash, macFocused: $macFocused, focusRequest: focusRequest, blurRequest: blurRequest,
      removeLastClip: removeLastClip
    )
    .composerMenus(menus)
  }

  private var tray: AttachmentTray? {
    let inShell = shellMode != nil
    let trayFiles = ComposerLook.clipsInTray && !inShell ? files : []
    let trayPicks = ComposerLook.clipsInTray && !inShell && !sendingPicks ? picks.clips : []
    let trayImages = ComposerLook.clipsInTray && inShell ? [] : images
    let trayQuote = ComposerLook.clipsInTray && inShell ? nil : model.quote
    let traySnippets = inShell ? [] : snippets

    guard
      !trayImages.isEmpty || trayQuote != nil || !trayFiles.isEmpty || !trayPicks.isEmpty || !traySnippets.isEmpty
    else { return nil }

    return AttachmentTray(
      items: trayImages.enumerated().map { AttachmentThumb(id: "image-\($0.offset)", picture: .encoded($0.element)) },
      remove: { index in
        withAnimation(ComposerLook.clipChange) { if images.indices.contains(index) { images.remove(at: index) } }
      },
      markUp: { if images.indices.contains($0) { images[$0] = $1 } },
      comment: trayQuote.map { quote in
        AttachedComment(text: quote) { withAnimation(ComposerLook.clipChange) { model.quote = nil } }
      },
      files: trayFiles,
      removeFile: { file in withAnimation(ComposerLook.clipChange) { files.removeAll { $0.id == file.id } } },
      picks: trayPicks,
      snippets: traySnippets,
      removeSnippet: { snippet in withAnimation(ComposerLook.clipChange) { dropSnippets([snippet]) } })
  }

  @ViewBuilder private var chips: some View {
    if let shellMode {
      #if os(macOS)
        HStack(spacing: 8) {
          if let agent = model.agent { StatusChips(agent: agent) }

          Spacer(minLength: 0)

          ShellModeControls(mode: shellMode) {
            self.shellMode = shellMode.toggled
            focusField()
          } exit: {
            self.shellMode = nil
            focusField()
          }
        }
      #else
        ShellModeControls(mode: shellMode) {
          self.shellMode = shellMode.toggled
          focusField()
        } exit: {
          self.shellMode = nil
          focusField()
        }
      #endif
    } else if let agent = model.agent {
      StatusChips(agent: agent)
    }
  }

  private func compose() {
    open = true
    focusField()
  }

  private var placeholder: String {
    if let shellMode { return shellMode.placeholder }

    return greetingDate == nil ? line : ComposerPlaceholder.reply(roll: 0)
  }
}

extension Composer {
  fileprivate func dropSnippets(_ gone: [CodeSnippet]) {
    WaitingSnippets.shared.remove(gone, on: model.client?.server.origin)
  }

  fileprivate func removeLastClip() -> Bool {
    guard ComposerLook.clipsInTray, shellMode == nil else { return false }

    return withAnimation(ComposerLook.clipChange) {
      if !sendingPicks, picks.removeLast() { return true }

      if let last = snippets.last {
        dropSnippets([last])
        return true
      }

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

  fileprivate var commands: [SlashCommand] {
    #if os(macOS)
      let openCode: (() -> Void)? = model.ticket?.checkout.map { checkout in
        {
          let name = (checkout as NSString).lastPathComponent

          app.path.append(.directory(CodeDirectory(path: checkout, name: name)))
        }
      }
      let showDiff = KeyMonitor.shared.commands?.gitKeys?.toggle
      let canFork = model.instance == nil && model.ticket?.canForkToPi == true
      let showFork: (() -> Void)? = canFork ? { showsFork = true } : nil
      let showKeys: () -> Void = { Keyboard.shared.guideOpen = true }
      let toggleProgress = KeyMonitor.shared.commands?.conversationKeys?.toggleChecklist
    #else
      let openCode: (() -> Void)? = nil
      let showDiff: (() -> Void)? = nil
      let showFork: (() -> Void)? = nil
      let showKeys: (() -> Void)? = nil
      let toggleProgress: (() -> Void)? = nil
    #endif

    return SlashCommands.all(
      for: model, app: app,
      sources: ComposerCommandSources(
        skills: skills, links: links, openURL: openURL, btw: onBtw, showContext: { showsContext = true },
        voice: voice, openCode: openCode, showDiff: showDiff, showFork: showFork, showKeys: showKeys,
        toggleProgress: toggleProgress))
  }

  fileprivate var capabilities: Cached<Capabilities>? {
    model.client.map { app.queries(for: $0)[CapabilitiesService.capabilities] }
  }

  fileprivate var skills: [Capabilities.Skill] { capabilities?.value?.skills ?? [] }

  fileprivate var linksKey: [String?] {
    let ticket = model.ticket

    return [
      model.client?.server.origin.absoluteString, ticket?.stage, ticket?.pullRequest?.url, ticket?.linkedTicket?.key,
    ]
  }

  fileprivate func loadLinks() async {
    guard let client = model.client else { return }

    let linked = try? await app.queries(for: client).fetch(ChatsService.links(of: model.key))

    guard !Task.isCancelled else { return }

    links = linked
  }

  fileprivate func submit() {
    let trimmed = source.text.trimmingCharacters(in: .whitespacesAndNewlines)

    if dictation.active { dictation.cancel() }

    if let mode = shellMode {
      guard !trimmed.isEmpty, !sendingShell else { return }

      let retry = ShellCommandRetry.requestId(for: trimmed, shared: mode.isShared, previous: shellRetry)

      shellRetry = retry
      sendingShell = true
      model.runShell(trimmed, shared: mode.isShared, requestId: retry.requestId) { started in
        sendingShell = false

        guard started else { return }

        shellRetry = nil

        if source.text.trimmingCharacters(in: .whitespacesAndNewlines) == trimmed {
          source.setText("")
        }

        shellMode = nil
      }

      return
    }

    if SlashCommands.run(trimmed, in: commands) {
      source.setText("")

      return
    }

    let sentSnippets = snippets
    let server = model.client?.server.origin
    let typed = sentSnippets.message(after: model.quote.map { Quote.message($0, trimmed) } ?? trimmed)
    let carrying = picks.waiting && !sendingPicks
    let message: ComposerPicks.Message

    do {
      message =
        carrying ? try picks.message(typed, images: images) : ComposerPicks.Message(text: typed, images: images) {}
    } catch {
      app.failure = error.localizedDescription

      return
    }

    let sentFiles = files
    let sentMentions = MentionQuery.mentionedFiles(in: message.text, from: fileMentions)
    let sentStash = ComposerStash(content: source.text, images: images, files: sentFiles, fileMentions: fileMentions)

    if carrying { sendingPicks = true }

    dropSnippets(sentSnippets)
    model.quote = nil
    source.setText("")
    images = []
    files = []
    fileMentions = []

    model.send(message.text, images: message.images, files: sentFiles, fileMentions: sentMentions, typed: true) {
      delivered in
      if carrying { sendingPicks = false }

      if delivered {
        message.sent()
        onUnstash?()

        return
      }

      WaitingSnippets.shared.add(sentSnippets, on: server)

      if let onPutBack {
        onPutBack(sentStash)
      } else {
        let joined = ComposerStash.joined(
          sentStash, ComposerStash(content: source.text, images: images, files: files, fileMentions: fileMentions))

        source.setText(joined.content)
        images = joined.images
        files = joined.files
        fileMentions = joined.fileMentions
      }
    }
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
    .controlGlass(in: .circle)
    .hint("Latest message")
    .transition(.scale.combined(with: .opacity))
  }
}
