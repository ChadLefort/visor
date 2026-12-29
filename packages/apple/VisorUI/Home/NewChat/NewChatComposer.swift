import SwiftUI
import VisorKit

struct NewChatComposer: View {
  private let docked: Bool
  private let project: Project?
  @Environment(AppModel.self) private var app
  @Environment(\.desktopLayout) private var desktopLayout
  @FocusState private var focused: Bool
  @State private var macFocused = false
  @State private var focusRequest = 0
  @State private var blurRequest = 0
  @State private var draft: ComposerDraft
  @State private var line: String
  @Environment(\.greetingDate) private var greetingDate
  @State private var directory: Project?
  @State private var picked: AgentSettings?
  @State private var links = NewChatDraft()
  @State private var linking = false
  @State private var attaching = false
  @State private var choosingDirectory = false
  @State private var place: NewChatPlace = .directory
  @State private var choosingPlace = false
  @State private var runsInPick: RunsIn.Pick?
  @State private var runsInBefore: RunsIn?
  @State private var choosingRunsIn = false
  @State private var picking = false
  @State private var sending = false
  @State private var dictation = Dictation()
  @State private var mentions = MentionSearch()
  #if os(macOS)
    @State private var mentionLists = MentionLists()
    @State private var hold = ComposerHold()
    @State private var fade = PageFade()
    @Environment(\.paneFocused) private var paneFocused
    @Environment(\.vimCovered) private var covered
    private var leads: Bool { paneFocused && !covered }
  #else
    private let leads = true
  #endif

  init(docked: Bool = false, project: Project? = nil, draft: ComposerDraft = ComposerDraft()) {
    self.docked = docked
    self.project = project
    _draft = State(initialValue: draft)
    _directory = State(initialValue: project)
    _line = State(initialValue: ComposerPlaceholder.newChat(project: project?.name))
  }

  var body: some View {
    Group {
      if docked {
        card
          .composerControls()
          #if os(macOS)
            .readingWidth()
          #else
            .frame(maxWidth: desktopLayout.pageWidth)
            .frame(maxWidth: .infinity)
          #endif
          .onChange(of: leads, initial: true) { was, now in
            if project == nil {
              if now { NewChatDock.shared.shown += 1 } else if was { NewChatDock.shared.shown -= 1 }
            }

            if now { take(app.compose) }
          }
          .onDisappear { if leads, project == nil { NewChatDock.shared.shown -= 1 } }
      } else {
        ComposerOverlay(shown: app.compose.map(answers) ?? false, dismiss: dismiss) { card }
      }
    }
    .attachmentPickers(
      $attaching, images: $draft.images, files: $draft.files, client: app.client, link: { linking = true },
      directory: project == nil ? (directory?.name, { choosingDirectory = true }) : nil
    ) {
      #if os(macOS)
        focusRequest += 1
      #else
        focused = true
      #endif
    }
    #if os(macOS)
      .environment(\.composerHold, hold)
      .background { PageFadeAnchor(fade: fade) }
      .onAppear { hold.release = { refocus in if refocus { focusRequest += 1 } } }
    #else
      .sheet(isPresented: $choosingDirectory, onDismiss: { focused = true }) { directoryPicker }
      .sheet(isPresented: $choosingPlace, onDismiss: { focused = true }) { placePicker }
      .sheet(isPresented: $choosingRunsIn, onDismiss: { focused = true }) { runsInPicker }
      .sheet(isPresented: $linking, onDismiss: { focused = true }) { linkPicker }
      .onChange(of: picking) { if !picking { focused = true } }
    #endif
    .onChange(of: app.compose, initial: true) { _, request in take(request) }
    .onChange(of: directory) {
      runsInPick = nil
      runsInBefore = nil
      move(to: .directory)
      ask()
    }
    .task(id: draft.buffer.mentionQuery) {
      if let query = draft.buffer.mentionQuery {
        let mentionedCount = MentionQuery.mentionedFiles(in: draft.buffer.text, from: draft.fileMentions).count

        await mentions.search(
          query, app: app, client: app.client, instances: instances, directory: directory?.path, ticket: nil,
          fileLimitReached: mentionedCount >= ServerLimits.server.fileMentions)
      }
    }
    #if os(macOS)
      .readsMentions(
        into: mentionLists,
        of: MentionPlace(
          client: app.client, chat: nil, instances: { instances }, agents: { [] },
          mentions: { draft.buffer.text.contains("@") }))
    #endif
    .task(id: runsInQuery?.key) { await runsInAnswer?.watch() }
    .onChange(of: runsInAnswer?.value) { _, answer in if let answer { runsInBefore = answer } }
    .task(id: app.client?.server.origin) { await capabilities?.load() }
    .task(id: app.client?.server.origin) { await defaults?.watch() }
    .onChange(of: app.client?.server.origin) { picked = nil }
    .onDisappear { dictation.cancel() }
  }

  private var placeAbove: Bool { ComposerLook.newChatPlaceAbove || directory != nil }

  private var isFocused: Bool {
    #if os(macOS)
      macFocused
    #else
      focused
    #endif
  }

  private var card: some View {
    VStack(spacing: 8) {
      if app.catalog.signedOut { NoModelNote() }

      if ComposerLook.menusInStack { menus }

      ComposerCard(
        textSource: .buffer(draft.buffer), focused: $focused,
        placeholder: placeholder,
        dictation: dictation, canSend: canSend, attach: { attaching = true }, tray: tray,
        lead: placeAbove ? AnyView(ComposerChips { placeChips }) : nil, chips: chips, send: send,
        mentions: named,
        macFocused: $macFocused, focusRequest: focusRequest, blurRequest: blurRequest,
        removeLastClip: removeLastClip
      )
      .composerMenus(menus)
    }
    .disabled(sending)
    .composerPlace(docked ? "home" : "new-chat")
    .environment(\.composerCaret, app.homeEye)
  }

  private var named: MentionSources {
    #if os(macOS)
      mentionLists.sources(files: draft.fileMentions.map(\.path))
    #else
      MentionSources()
    #endif
  }

  @ViewBuilder private var menus: some View {
    if draft.buffer.isSlashQuery || draft.buffer.activeMention != nil {
      ComposerMenus(
        textSource: .buffer(draft.buffer), commands: commands, mentions: mentions, focused: isFocused,
        onPickFile: addFileMention)
    }
  }

  private func addFileMention(_ path: String) {
    guard let folder = directory?.path else { return }

    let kept = MentionQuery.mentionedFiles(in: draft.buffer.text, from: draft.fileMentions).filter { $0.path != path }

    draft.fileMentions = kept + [FileMention(folder: folder, path: path)]
  }

  private var capabilities: Cached<Capabilities>? {
    app.client.map { app.queries(for: $0)[CapabilitiesService.capabilities] }
  }

  private var commands: [SlashCommand] {
    SlashCommands.newChat(
      model: current, thinking: thinking, app: app,
      setModel: choose, setThinking: think,
      setMode: directory == nil ? nil : { mode in move(to: mode == .worktree ? .newWorktree : .directory) },
      skills: capabilities?.value?.skills ?? [],
      runSkill: { name, request in
        draft.buffer.replaceAll(with: "/\(SlashCommandWords.skill(name))" + (request.isEmpty ? "" : " \(request)"))
        send(runCommands: false)
      })
  }

  private var defaults: Cached<ChatAgent>? { app.client.map { app.queries(for: $0)[ChatAgentService.defaults] } }

  private var placeholder: String {
    greetingDate.map {
      ComposerPlaceholder.newChat(hour: Calendar.current.component(.hour, from: $0), project: directory?.name, roll: 0)
    } ?? line
  }

  private func ask() { line = ComposerPlaceholder.newChat(project: directory?.name) }

  private var agent: AgentSettings? {
    picked ?? defaults?.value?.settings ?? app.catalog.defaultModel?.settings(thinking: .medium)
  }

  private var current: ModelOption? {
    agent.flatMap { app.catalog.option(for: ModelReference(provider: $0.provider, modelId: $0.modelId)) }
  }

  private var thinking: ThinkingLevel { agent?.thinkingLevel ?? .medium }

  private var fast: Bool { agent?.fast == true }

  private func choose(_ model: ModelOption) {
    if let next = model.settings(thinking: thinking, fast: fast) { picked = next }
  }

  private func think(_ level: ThinkingLevel) { picked = current?.settings(thinking: level, fast: fast) }

  private func hurry(_ on: Bool) { picked = current?.settings(thinking: thinking, fast: on) }

  private var chips: some View {
    ComposerChips {
      if !placeAbove { placeChips }

      if !ComposerLook.clipsInTray {
        ForEach(draft.files) { file in
          Button {
            draft.files.removeAll { $0.id == file.id }
          } label: {
            ChipLabel(file.name, systemImage: "xmark", active: true)
          }
          .accessibilityLabel("Remove \(file.name)")
        }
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
        ModelChipLabel(model: current, thinking: ThinkingChip.inModelChip(thinking), open: picking)
      }
      .accessibilityLabel(current.map { "Model \($0.name), thinking \(thinking.rawValue)" } ?? "Choose a model")
      .modelPopover(
        isPresented: $picking, current: current, thinking: thinking, fast: fast, inVm: vm != nil, pick: choose,
        pickThinking: think, pickFast: hurry
      )

      ThinkingChip(levels: current?.thinkingLevels ?? [], level: thinking, choose: think)

      FastChip(available: current?.fast == true, fast: fast, toggle: hurry)

      #if os(macOS)
        if current != nil {
          NewChatUsageChip(model: picked.map { ModelReference(provider: $0.provider, modelId: $0.modelId) })
        }
      #endif
    }
  }

  @ViewBuilder private var placeChips: some View {
    #if os(macOS)
      if project == nil {
        NewChatProjectChip(directory: $directory, choosing: $choosingDirectory, projects: app.dashboard?.projects ?? [])
      }
    #else
      NewChatProjectChip(directory: $directory)
    #endif

    if directory != nil {
      Button {
        choosingPlace = true
      } label: {
        ChipLabel(place.label, systemImage: place.symbol, mono: place.mono, open: choosingPlace)
      }
      .accessibilityLabel("Where Visor edits: \(place.label)")
      #if os(macOS)
        .chipPopover(isPresented: $choosingPlace) { placePicker }
      #endif

      if let runsIn, !runsIn.choices.isEmpty {
        let label = runsIn.label(of: vm)

        Button {
          choosingRunsIn = true
        } label: {
          ChipLabel(label, systemImage: (vm == nil ? WorkspaceRuntime.host : .vm).symbol, open: choosingRunsIn)
        }
        .accessibilityLabel("\(VmWords.shared.runsIn): \(label)")
        #if os(macOS)
          .chipPopover(isPresented: $choosingRunsIn) { runsInPicker }
        #endif
      }
    }

    #if os(macOS)
      Button {
        linking = true
      } label: {
        ChipLabel("Link", systemImage: "plus", open: linking)
      }
      .help("Link a ticket, pull request, todo or event")
      .chipPopover(isPresented: $linking) { linkPicker }
    #endif
  }

  private var runsInQuery: Query<RunsIn>? {
    directory.map { VmsService.runsIn(folder: $0.path, place: place, usual: app.project(at: $0.path)?.vm) }
  }

  private var runsInAnswer: Cached<RunsIn>? {
    runsInQuery.flatMap { query in app.client.map { app.queries(for: $0)[query] } }
  }

  private var runsIn: RunsIn? { directory == nil ? nil : runsInAnswer?.value ?? runsInBefore }

  private var vm: String? { runsIn?.resolved(runsInPick) }
  private var instances: [LinkMember] { app.group.link?.mentioned(inVm: vm) ?? [] }

  private var runsInPicker: some View {
    RunsInPicker(choices: runsIn?.choices ?? [], selected: vm) { runsInPick = $0 }
  }

  @ViewBuilder private var placePicker: some View {
    if let directory { NewChatWhere(project: directory, place: place) { move(to: $0) } }
  }

  private var linkPicker: some View {
    LinkPicker(offer: .own(app.dashboard?.todos ?? []), client: app.client, rules: links.rules) { choice, set in
      links.change(choice, set: set)

      return true
    }
  }

  #if !os(macOS)
    private var directoryPicker: some View {
      NavigationStack {
        List {
          Button("No directory") { pick(nil) }

          ForEach(app.dashboard?.projects ?? []) { project in
            Button(project.name) { pick(project) }
          }
        }
        .navigationTitle("Directory")
        .inlineBarTitle()
      }
      .drawer()
    }

    private func pick(_ project: Project?) {
      directory = project
      choosingDirectory = false
    }
  #endif

  private func move(to next: NewChatPlace) {
    place = next
    links.follow(next)
  }

  private func take(_ request: NewChatRequest?) {
    guard let request else {
      if !docked, dictation.active { dictation.cancel() }

      return
    }

    guard answers(request) else { return }

    if !docked { ask() }

    Task { await defaults?.load() }

    if let project = request.directory { directory = project } else if request.general { directory = nil }

    if let link = request.link {
      links = NewChatDraft()
      links.change(link, set: true)
    }

    if let instance = request.instance {
      let mentioned = app.group.link?.mentioned(inVm: nil) ?? []
      let lead = mentioned.map { MentionHandle.token($0.name) + " " }.first { draft.buffer.text.hasPrefix($0) }

      draft.buffer.text = MentionHandle.token(instance.name) + " " + draft.buffer.text.dropFirst(lead?.count ?? 0)
    }

    if let text = request.text, !text.isEmpty {
      draft.buffer.text = draft.buffer.text.isEmpty ? text : draft.buffer.text + "\n\n" + text
    }

    #if os(macOS)
      focusRequest += 1
    #else
      focused = true
    #endif
    // oxlint-disable-next-line visor/comments -- SwiftUI puts the caret near the start on focus
    // SwiftUI puts the caret near the start as the field takes focus, so it moves to the end after.
    draft.buffer.moveCaretToEnd()

    if docked { app.compose = nil }
  }

  private func send() { send(runCommands: true) }

  private func send(runCommands: Bool) {
    let content = draft.buffer.text.trimmingCharacters(in: .whitespacesAndNewlines)

    guard canSend, !sending else { return }

    if dictation.active { dictation.cancel() }

    if runCommands, SlashCommands.run(content, in: commands) {
      draft.buffer.replaceAll(with: "")

      return
    }

    if VmModels.refusal(agent?.reference, listed: current, inVm: vm != nil) != nil {
      picking = true

      return
    }

    sending = true

    let navigation = app.navigation
    let mentioned = MentionQuery.mentionedFiles(in: content, from: draft.fileMentions)

    Task {
      defer { sending = false }

      let agent = current?.settings(thinking: thinking, fast: current?.fast == true ? fast : nil)
      var chat = NewChat(
        content: UploadedFile.withFiles(content, draft.files), links: links.request, planningSource: links.source,
        images: draft.images.isEmpty ? nil : draft.images, fileMentions: mentioned.isEmpty ? nil : mentioned,
        folder: directory?.path, agent: agent)

      chat.readMentions = true

      if let client = app.client, let query = runsInQuery {
        chat.mode = place.mode
        chat.worktree = place.worktree

        let runsIn = try? await app.queries(for: client).known(query)
        let picked = runsInPick.map { pick in runsIn.map { RunsIn.Pick($0.resolved(pick)) } ?? pick }

        guard case .start(let place) = await app.askBeforeStart(runsIn, picked: picked) else { return }

        chat.vm = place
      }

      guard let key = await app.attempt("Couldn't start the chat", { try await $0.startChat(chat).key }) else { return }

      await open(key, with: chat.content)

      #if os(macOS)
        fade.armed = docked
        show(key, in: navigation)

        if docked { try? await Task.sleep(for: .seconds(Motion.handoverDuration)) }

        fade.armed = false
      #else
        show(key, in: navigation)
      #endif

      draft.clear()
      links = NewChatDraft()
      place = .directory
      runsInPick = nil
      picked = nil
      ask()
      dismiss()
    }
  }
}

extension NewChatComposer {
  fileprivate var canSend: Bool {
    draft.buffer.hasContent || !draft.images.isEmpty || !draft.files.isEmpty
  }

  fileprivate func answers(_ request: NewChatRequest) -> Bool {
    guard request.page == project?.path else { return false }

    return docked ? leads : !NewChatDock.shared.answers
  }

  fileprivate func dismiss() {
    if dictation.active { dictation.cancel() }

    focused = false
    blurRequest += 1
    app.compose = nil
  }

  fileprivate func open(_ key: String, with message: String) async {
    if app.conversation(key) == nil { await app.live.refresh() }

    let chat = RecentChats.shared.chat(key, on: nil, in: app.queries)

    chat.model.open(with: message, from: app)
    RecentChats.shared.keep(chat)

    #if os(macOS)
      app.startedChat = key
    #endif
  }

  fileprivate var tray: AttachmentTray? {
    let trayFiles = ComposerLook.clipsInTray ? draft.files : []

    guard !draft.images.isEmpty || !trayFiles.isEmpty else { return nil }

    return AttachmentTray(
      items: draft.images.enumerated().map { AttachmentThumb(id: "image-\($0.offset)", picture: .encoded($0.element)) },
      remove: { index in
        withAnimation(ComposerLook.clipChange) {
          if draft.images.indices.contains(index) { draft.images.remove(at: index) }
        }
      },
      markUp: { if draft.images.indices.contains($0) { draft.images[$0] = $1 } },
      files: trayFiles,
      removeFile: { file in withAnimation(ComposerLook.clipChange) { draft.files.removeAll { $0.id == file.id } } })
  }

  fileprivate func removeLastClip() -> Bool {
    guard ComposerLook.clipsInTray else { return false }

    return withAnimation(ComposerLook.clipChange) {
      if !draft.files.isEmpty {
        draft.files.removeLast()
        return true
      }

      if !draft.images.isEmpty {
        draft.images.removeLast()
        return true
      }

      return false
    }
  }

  fileprivate func show(_ key: String, in navigation: Navigation) {
    let shown = navigation.shown(among: app.tabs)
    var path = navigation.paths[shown, default: []]

    #if os(macOS)
      if let project, path.last == .newChat(project.path) { path.removeLast() }
    #endif

    navigation.paths[shown] = path + [.conversation(key)]
  }
}

@Observable
private final class NewChatDock {
  static let shared = NewChatDock()
  var shown = 0

  var answers: Bool { shown > 0 }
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
