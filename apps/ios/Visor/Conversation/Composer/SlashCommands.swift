import SwiftUI
import VisorKit

struct SlashCommand: Identifiable {
  let name: String
  var typed: String?
  var argument: String?
  let description: String
  var searchOnly = false
  let run: (String) -> Void

  var text: String { typed ?? "/" + name }
  var id: String { text }
}

extension SlashCommand {
  init(_ name: String, run: @escaping (String) -> Void) {
    let words = SlashCommandWords.of(name)

    self.init(name: name, argument: words?.argument, description: words?.description ?? "", run: run)
  }
}

struct ComposerCommandSources {
  let skills: [Capabilities.Skill]
  let links: TicketLinks?
  let openURL: OpenURLAction
  let btw: (String) -> Void
  let showContext: () -> Void
  let voice: ChatVoiceSwitch?
  var openCode: (() -> Void)? = nil
  var showDiff: (() -> Void)? = nil
  var showFork: (() -> Void)? = nil
  var showKeys: (() -> Void)? = nil
  var toggleProgress: (() -> Void)? = nil
}

enum SlashCommands {
  @MainActor
  static func all(for model: ConversationModel, app: AppModel, sources: ComposerCommandSources) -> [SlashCommand] {
    guard let ticket = model.ticket, let agent = model.agent else { return [] }

    var commands: [SlashCommand] = [
      .init("new") { _ in
        app.compose = NewChatRequest(directory: ticket.repository.map(Project.init(path:)), instance: model.instance)
      }
    ]

    commands += workflow(ticket, model: model)
    commands += [
      .init("todo") { text in
        if !text.isEmpty { model.addTodo(text) }
      },
      .init("btw") { text in
        if !text.isEmpty { sources.btw(text) }
      },
      .init("compact") { text in model.compact(text) },
    ]

    commands.append(
      thinking(levels: agent.model.thinkingLevels, now: agent.thinkingLevel, app: app) { model.choose(thinking: $0) })
    commands += self.model(now: agent.model.shortName, app: app) { model.choose(model: $0) }

    if agent.model.fast == true {
      let description = SlashCommandWords.of("fast")?.described(["state": agent.fast ? "off" : "on"]) ?? ""

      commands.append(.init(name: "fast", description: description) { _ in model.choose(fast: !agent.fast) })
    }

    if ticket.status == .running {
      commands.append(.init("stop") { _ in model.stopTurn() })
    }

    return commands + open(ticket, model: model, app: app, sources: sources)
      + sources.skills.map { skill in
        let name = SlashCommandWords.skill(skill.name)

        return SlashCommand(
          name: name, argument: "[request]", description: skill.description, searchOnly: true
        ) { request in
          model.send("/\(name)" + (request.isEmpty ? "" : " \(request)"))
        }
      }
  }

  @MainActor
  private static func workflow(_ ticket: Ticket, model: ConversationModel) -> [SlashCommand] {
    guard !ticket.isChat else {
      guard ticket.repository != nil, ticket.workspace == nil else { return [] }

      return [
        .init("worktree") { branch in
          guard BranchName.accepts(branch), let prompt = SlashCommandWords.of("worktree")?.prompt else { return }

          model.send(SlashCommandWords.fill(prompt, ["branch": branch]))
        }
      ]
    }

    var commands: [SlashCommand] = []

    if ticket.status == .approval {
      let description = SlashCommandWords.of("approve")?.described(["stage": ticket.stageName]) ?? ""

      commands.append(.init(name: "approve", description: description) { _ in model.approve() })
    }

    let auto = ticket.mode == .auto

    commands.append(.init(auto ? "manual" : "auto") { _ in model.setMode(auto ? .manual : .auto) })

    return commands
  }

  @MainActor
  private static func open(
    _ ticket: Ticket, model: ConversationModel, app: AppModel, sources: ComposerCommandSources
  ) -> [SlashCommand] {
    let inApp = model.instance == nil
    var commands: [SlashCommand] = [
      .init("copy") { _ in
        if let reply = model.snapshot?.messages.last(where: { $0.role == .assistant && !$0.text.isEmpty }) {
          Clipboard.copy(reply.text)
        }
      },
      .init("context") { _ in sources.showContext() },
    ]

    if let openCode = sources.openCode, ticket.checkout != nil {
      commands.append(.init(name: "code", description: "Open the code view in this directory") { _ in openCode() })
    }

    if let showDiff = sources.showDiff, ticket.checkout != nil {
      commands.append(.init(name: "diff", description: "Show the diff") { _ in showDiff() })
    }

    if let showFork = sources.showFork, ticket.repository != nil {
      commands.append(.init(name: "fork", description: "Fork this conversation to Visor") { _ in showFork() })
    }

    if let url = sources.links?.github.available {
      commands.append(
        .init("pr") { _ in
          if inApp, let pull = PullRequestURL.parts(url.absoluteString) {
            app.path.append(.pull("\(pull.owner)/\(pull.name)", pull.number))
          } else {
            sources.openURL(url)
          }
        })
    }

    if let url = sources.links?.jira.available {
      commands.append(
        .init("jira") { _ in
          if inApp, let key = ticket.shownKey { app.path.append(.jiraIssue(key)) } else { sources.openURL(url) }
        })
    }

    commands.append(.init("resume") { _ in app.paletteOpen = true })

    if let showKeys = sources.showKeys {
      commands.append(.init(name: "keys", description: "Show all keyboard shortcuts") { _ in showKeys() })
    }

    if let toggleProgress = sources.toggleProgress {
      commands.append(
        .init(name: "progress", description: "Show or hide the todos, agents and review checklist") { _ in
          toggleProgress()
        })
    }

    #if os(macOS)
      if app.viewing == nil { commands.append(vim(app: app)) }
    #endif

    if let voice = sources.voice {
      let words = SlashCommandWords.of("voice")?.description ?? ""

      commands.append(
        .init(name: "voice", description: "\(voice.on ? "Hide" : "Show") \(words)") { _ in voice.toggle() })
    }

    return commands
  }

  @MainActor
  static func newChat(
    model: ModelOption?, thinking now: ThinkingLevel, app: AppModel,
    setModel: @escaping (ModelOption) -> Void, setThinking: @escaping (ThinkingLevel) -> Void,
    setMode: ((WorkspaceMode) -> Void)? = nil, skills: [Capabilities.Skill] = [],
    runSkill: ((String, String) -> Void)? = nil
  ) -> [SlashCommand] {
    var commands: [SlashCommand] = []

    if let setMode {
      commands += [
        .init(name: "worktree", description: "Start this chat in its own worktree") { _ in setMode(.worktree) },
        .init(name: "folder", description: "Start this chat in the project directory") { _ in setMode(.folder) },
      ]
    }

    commands +=
      [thinking(levels: model?.thinkingLevels ?? [], now: now, app: app, set: setThinking)]
      + self.model(now: model?.shortName, app: app, set: setModel)

    #if os(macOS)
      if app.viewing == nil { commands.append(vim(app: app)) }
    #endif

    if let runSkill {
      commands += skills.map { skill in
        let name = SlashCommandWords.skill(skill.name)

        return SlashCommand(
          name: name, argument: "[request]", description: skill.description, searchOnly: true
        ) { request in
          runSkill(skill.name, request)
        }
      }
    }

    return commands
  }

  #if os(macOS)
    @MainActor
    private static func vim(app: AppModel) -> SlashCommand {
      .init("vim") { _ in
        Task { await Keyboard.shared.setVim(!Keyboard.shared.preferences.vim, app: app) }
      }
    }
  #endif

  @MainActor
  static func terminal(
    harness: String?, skills: [TerminalMenuItem], app: AppModel, type: @escaping (String) -> Void,
    show: @escaping () -> Void = {}
  ) -> [SlashCommand] {
    (TerminalChatSnapshot.menu(harness: harness) + skills).map { item in
      SlashCommand(
        name: item.name, typed: item.typed, argument: item.argument, description: item.description,
        searchOnly: item.searchOnly == true
      ) { given in
        if item.thinking == true { return terminalThinking(harness: harness, given, app: app, type: type, show: show) }

        type(given.isEmpty ? item.typed : "\(item.typed) \(given)")

        if item.showsInTerminal == true, given.isEmpty { show() }
      }
    }
  }

  @MainActor
  static func terminalThinking(
    harness: String?, _ argument: String, app: AppModel, type: (String) -> Void, show: () -> Void
  ) {
    switch TerminalChatSnapshot.thinkingCommand(harness: harness, argument: argument) {
    case .command(let command)?:
      type(command)

      if argument.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty { show() }
    case .error(let message)?: app.failure = message
    case nil: break
    }
  }

  @MainActor
  private static func thinking(
    levels: [ThinkingLevel], now: ThinkingLevel, app: AppModel, set: @escaping (ThinkingLevel) -> Void
  ) -> SlashCommand {
    let words = SlashCommandWords.of("thinking")

    return .init(
      name: "thinking", argument: words?.argument, description: "\(words?.description ?? "") (now \(now.rawValue))"
    ) { text in
      switch ThinkingCommand(text, levels: levels) {
      case .toggle: showThinking(nil, app: app)
      case .show(let on): showThinking(on, app: app)
      case .level(let level): set(level)
      case .unknown(let message): app.failure = message
      }
    }
  }

  @MainActor
  private static func model(now: String?, app: AppModel, set: @escaping (ModelOption) -> Void) -> [SlashCommand] {
    guard app.catalog.models.count > 1 else { return [] }

    let words = SlashCommandWords.of("model")

    return [
      .init(
        name: "model", argument: words?.argument,
        description: (words?.description ?? "") + (now.map { " (now \($0))" } ?? "")
      ) { text in
        if let found = ModelSearch.find(app.catalog.models, typed: text) { set(found) }
      }
    ]
  }

  @MainActor
  private static func showThinking(_ on: Bool?, app: AppModel) {
    Task {
      let store = SettingsStore()

      do {
        await store.load(app.queries)

        let next = on ?? !(store.value(.showThinking)?.bool ?? false)

        try await store.write(
          app.queries, now: next ? [.showThinking: .bool(true)] : [:], remove: next ? [] : [.showThinking])
      } catch {
        app.failure = "Couldn't change whether chats show thinking: \(error.localizedDescription)"
      }
    }
  }

  static func run(_ text: String, in commands: [SlashCommand]) -> Bool {
    guard text.hasPrefix("/") else { return false }

    let parts = text.dropFirst().split(separator: " ", maxSplits: 1).map(String.init)

    guard let name = parts.first, let command = commands.first(where: { $0.text == "/" + name.lowercased() }) else {
      return false
    }

    command.run(parts.count > 1 ? parts[1].trimmingCharacters(in: .whitespaces) : "")

    return true
  }
}

struct ComposerMenus: View {
  let textSource: ComposerTextSource
  let commands: [SlashCommand]
  let mentions: MentionSearch?
  var focused = true
  var onPickFile: ((String) -> Void)? = nil
  @State private var chosen = 0
  @State private var closedAt: String?

  init(
    textSource: ComposerTextSource, commands: [SlashCommand], mentions: MentionSearch?, focused: Bool = true,
    onPickFile: ((String) -> Void)? = nil
  ) {
    self.textSource = textSource
    self.commands = commands
    self.mentions = mentions
    self.focused = focused
    self.onPickFile = onPickFile
  }

  init(text: Binding<String>, commands: [SlashCommand], mentions: MentionSearch?, focused: Bool = true) {
    self.init(textSource: .binding(text), commands: commands, mentions: mentions, focused: focused)
  }

  var body: some View {
    let text = textSource.text
    let matches = SlashMatching.matching(text, in: commands, name: \.name, searchOnly: \.searchOnly)

    if closedAt == text {
      EmptyView()
    } else if !matches.isEmpty {
      SlashPanel(commands: matches, chosen: chosen, note: note(for: text), pick: pick)
        .menuKeys(focused: focused, count: matches.count, chosen: $chosen) {
          pick(matches[$0])
        } close: {
          closedAt = textSource.text
        }
        .onChange(of: matches.map(\.id)) { chosen = 0 }
    } else if let mentions, MenuKeys.allowsMentions, let query = textSource.activeMention {
      let options = mentions.ordered
      let highlighted = MenuKeys.highlights && options.indices.contains(chosen) ? options[chosen].id : nil

      MentionPanel(search: mentions, chosen: highlighted) { option in
        pickMention(option, replacing: query)
      }
      .menuKeys(focused: focused, count: options.count, chosen: $chosen) {
        if options.indices.contains($0), !options[$0].disabled { pickMention(options[$0], replacing: query) }
      } close: {
        closedAt = textSource.text
      }
      .onChange(of: options.map(\.id)) { chosen = 0 }
    }
  }

  private func note(for text: String) -> String? {
    let query = text.dropFirst()

    return query.isEmpty ? nil : "Matching “\(query)”"
  }

  private func pick(_ command: SlashCommand) {
    if command.argument == nil {
      command.run("")
      textSource.setText("")
    } else {
      textSource.setText(command.text + " ")
    }
  }

  private func pickMention(_ option: MentionSearch.Option, replacing query: MentionQuery) {
    if let path = option.filePath { onPickFile?(path) }

    let suffix = option.addsSpace ? " " : ""

    textSource.replaceMention(query, with: "@" + option.token + suffix)
  }
}

private struct SlashPanel: View {
  let commands: [SlashCommand]
  let chosen: Int
  let note: String?
  let pick: (SlashCommand) -> Void

  var body: some View {
    ScrollViewReader { reader in
      ScrollView {
        VStack(spacing: 2) {
          ForEach(Array(commands.enumerated()), id: \.element.id) { index, command in
            Button {
              pick(command)
            } label: {
              HStack(spacing: 14) {
                name(command, chosen: index == chosen)
                Text(command.description).font(ComposerLook.menuDetail).foregroundStyle(Palette.muted).lineLimit(1)
                Spacer(minLength: 0)
              }
              .composerMenuRow(chosen: index == chosen)
              .contentShape(.rect)
            }
            .buttonStyle(.plain)
            .id(command.id)
          }
        }
        .padding(ComposerLook.menuInset)
      }
      .onChange(of: chosen) {
        if commands.indices.contains(chosen) { reader.scrollTo(commands[chosen].id) }
      }
    }
    .frame(maxHeight: 240)
    .fixedSize(horizontal: false, vertical: true)
    .scrollEdgeFades()
    .composerMenuChrome("Commands", note: note, returns: "run")
  }

  private func name(_ command: SlashCommand, chosen: Bool) -> some View {
    #if os(macOS)
      let argument = Text(command.argument.map { " \($0)" } ?? "").foregroundStyle(Palette.dim)

      return Text("\(Text(command.text))\(argument)").composerMenuName(chosen: chosen)
    #else
      return Text(command.text + (command.argument == nil ? "" : " …")).composerMenuName(chosen: chosen)
    #endif
  }
}
