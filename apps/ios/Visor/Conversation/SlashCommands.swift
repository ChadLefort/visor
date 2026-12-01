import SwiftUI
import VisorKit

/// Mirrors `composerCommands` in the web app's `composer/commands.ts`;
/// commands that open desktop panes stay there.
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

enum SlashCommands {
  @MainActor
  static func all(for model: ConversationModel, app: AppModel, btw: @escaping (String) -> Void) -> [SlashCommand] {
    guard let ticket = model.ticket, let agent = model.agent else { return [] }

    var commands: [SlashCommand] = []

    if !ticket.isChat {
      if ticket.status == .approval {
        commands.append(
          .init(name: "approve", description: "Approve the \(ticket.stageName) stage") { _ in model.approve() })
      }

      let auto = ticket.mode == .auto

      commands.append(.init(auto ? "manual" : "auto") { _ in model.setMode(auto ? .manual : .auto) })
    }

    commands += [
      .init("todo") { text in
        if !text.isEmpty { model.addTodo(text) }
      },
      .init("btw") { text in
        if !text.isEmpty { btw(text) }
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

    commands.append(
      .init("copy") { _ in
        if let reply = model.snapshot?.messages.last(where: { $0.role == .assistant && !$0.text.isEmpty }) {
          UIPasteboard.general.string = reply.text
        }
      })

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
