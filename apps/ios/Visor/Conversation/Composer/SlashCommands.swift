import SwiftUI
import VisorKit

// oxlint-disable-next-line visor/comments
/// Mirrors the web's `composer/commands.ts`, leaving out /code, /diff, /fork, /keys, /vim and /progress.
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
  let skills: [SkillInfo]
  let links: TicketLinks?
  let openURL: OpenURLAction
  let btw: (String) -> Void
  let showContext: () -> Void
  let voice: ChatVoiceSwitch?
}

enum SlashCommands {
  @MainActor
  static func all(for model: ConversationModel, app: AppModel, sources: ComposerCommandSources) -> [SlashCommand] {
    guard let ticket = model.ticket, let agent = model.agent else { return [] }

    var commands: [SlashCommand] = [
      .init("new") { _ in
        app.compose = NewChatRequest(folder: ticket.repository.map(Project.init(path:)), instance: model.instance)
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
      commands.append(
        .init(name: "fast", description: "Turn fast mode \(agent.fast ? "off" : "on")") { _ in
          model.choose(fast: !agent.fast)
        })
    }

    if ticket.status == .running {
      commands.append(.init("stop") { _ in model.stopTurn() })
    }

    return commands + open(ticket, model: model, app: app, sources: sources)
      + sources.skills.map { skill in
        SlashCommand(
          name: "skill:\(skill.name)", argument: "[request]", description: skill.description, searchOnly: true
        ) { request in
          model.send("/skill:\(skill.name)" + (request.isEmpty ? "" : " \(request)"))
        }
      }
  }

  @MainActor
  private static func workflow(_ ticket: Ticket, model: ConversationModel) -> [SlashCommand] {
    guard !ticket.isChat else {
      guard ticket.repository != nil, ticket.workspace == nil else { return [] }

      return [
        .init(name: "worktree", argument: "<branch>", description: "Move this chat into its own worktree") { branch in
          guard BranchName.accepts(branch) else { return }

          model.send(
            "Move into a worktree now: call prepare_workspace with branch \"\(branch)\" and no services, then keep working there."
          )
        }
      ]
    }

    var commands: [SlashCommand] = []

    if ticket.status == .approval {
      commands.append(
        .init(name: "approve", description: "Approve the \(ticket.stageName) stage") { _ in model.approve() })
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
          UIPasteboard.general.string = reply.text
        }
      },
      .init(name: "context", description: "Show what's in the context window") { _ in sources.showContext() },
    ]

    if let url = sources.links?.github.available {
      commands.append(
        .init(name: "pr", description: "Open the pull request") { _ in
          if inApp, let pull = PullRequestURL.parts(url.absoluteString) {
            app.path.append(.pull("\(pull.owner)/\(pull.name)", pull.number))
          } else {
            sources.openURL(url)
          }
        })
    }

    if let url = sources.links?.jira.available {
      commands.append(
        .init(name: "jira", description: "Open the Jira ticket") { _ in
          if inApp, let key = ticket.shownKey { app.path.append(.jiraIssue(key)) } else { sources.openURL(url) }
        })
    }

    commands.append(.init(name: "resume", description: "Find another conversation") { _ in app.paletteOpen = true })

    if let voice = sources.voice {
      let words = SlashCommandWords.of("voice")?.description ?? ""

      commands.append(
        .init(name: "voice", description: "\(voice.on ? "Hide" : "Show") \(words)") { _ in voice.toggle() })
    }

    return commands
  }

  @MainActor
  static func newChat(
    model: ModelOption?, thinking now: ThinkingLevel, app: AppModel, setModel: @escaping (ModelOption) -> Void,
    setThinking: @escaping (ThinkingLevel) -> Void
  ) -> [SlashCommand] {
    [thinking(levels: model?.thinkingLevels ?? [], now: now, app: app, set: setThinking)]
      + self.model(now: model?.shortName, app: app, set: setModel)
  }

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

    return [
      .init(name: "model", argument: "<model>", description: "Switch the model" + (now.map { " (now \($0))" } ?? "")) {
        text in
        let typed = text.lowercased()
        let exact = app.catalog.models.first { $0.id.lowercased() == typed || $0.name.lowercased() == typed }
        let found =
          exact
          ?? app.catalog.models.first { $0.name.lowercased().contains(typed) || $0.id.lowercased().contains(typed) }

        if let found, !typed.isEmpty { set(found) }
      }
    ]
  }

  @MainActor
  private static func showThinking(_ on: Bool?, app: AppModel) {
    guard let client = app.client else { return }

    Task {
      let store = SettingsStore()

      do {
        await store.load(client)

        let next = on ?? !(store.value(.showThinking)?.bool ?? false)

        try await store.write(
          client, now: next ? [.showThinking: .bool(true)] : [:], remove: next ? [] : [.showThinking])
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
  @Binding var text: String
  let commands: [SlashCommand]
  let mentions: MentionSearch?

  var body: some View {
    let matches = SlashMatching.matching(text, in: commands, name: \.name, searchOnly: \.searchOnly)

    if !matches.isEmpty {
      SlashPanel(commands: matches) { command in
        if command.argument == nil {
          command.run("")
          text = ""
        } else {
          text = command.text + " "
        }
      }
    } else if let mentions, let query = MentionSearch.query(in: text) {
      MentionPanel(search: mentions) { token in
        text = MentionSearch.replacing(query: query, in: text, with: token)
      }
    }
  }
}

private struct SlashPanel: View {
  let commands: [SlashCommand]
  let pick: (SlashCommand) -> Void

  var body: some View {
    ScrollView {
      VStack(spacing: 2) {
        ForEach(commands) { command in
          Button {
            pick(command)
          } label: {
            HStack(spacing: 14) {
              Text(command.text + (command.argument == nil ? "" : " …"))
                .font(.mono(16))
                .foregroundStyle(command.id == commands.first?.id ? Palette.accent : Palette.text)
                .frame(width: 110, alignment: .leading)
              Text(command.description).font(.subheadline).foregroundStyle(Palette.muted).lineLimit(1)
              Spacer(minLength: 0)
            }
            .padding(.horizontal, 12)
            .padding(.vertical, 10)
            .background(command.id == commands.first?.id ? Palette.accentSoft : .clear, in: .rect(cornerRadius: 12))
            .contentShape(.rect)
          }
          .buttonStyle(.plain)
        }
      }
      .padding(6)
    }
    .frame(maxHeight: 300)
    .fixedSize(horizontal: false, vertical: true)
    .glassEffect(Palette.glass, in: .rect(cornerRadius: 22))
  }
}
