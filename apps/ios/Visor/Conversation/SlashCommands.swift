import SwiftUI
import VisorKit

/// Mirrors `composerCommands` in the web app's `composer/commands.ts`;
/// commands that open desktop panes stay there.
struct SlashCommand: Identifiable {
  let name: String
  var argument: String?
  let description: String
  let run: (String) -> Void

  var id: String { name }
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

    let thinking = SlashCommandWords.of("thinking")

    commands.append(
      .init(
        name: "thinking", argument: thinking?.argument,
        description: "\(thinking?.description ?? "") (now \(agent.thinkingLevel.rawValue))"
      ) { text in
        switch ThinkingCommand(text, levels: agent.model.thinkingLevels) {
        case .toggle: showThinking(nil, app: app)
        case .show(let on): showThinking(on, app: app)
        case .level(let level): model.choose(thinking: level)
        case .unknown(let message): app.failure = message
        }
      })

    if app.catalog.models.count > 1 {
      commands.append(
        .init(name: "model", argument: "<model>", description: "Switch the model (now \(agent.model.shortName))") {
          text in
          let typed = text.lowercased()
          let exact = app.catalog.models.first { $0.id.lowercased() == typed || $0.name.lowercased() == typed }
          let found =
            exact
            ?? app.catalog.models.first { $0.name.lowercased().contains(typed) || $0.id.lowercased().contains(typed) }

          if let found, !typed.isEmpty { model.choose(model: found) }
        })
    }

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

  /// Shows or hides thinking in every chat, through the server setting Appearance in Settings switches; nil flips it.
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

  static func matching(_ text: String, in commands: [SlashCommand]) -> [SlashCommand]? {
    guard text.hasPrefix("/"), !text.contains(" ") else { return nil }

    let typed = text.dropFirst().lowercased()

    return commands.filter { typed.isEmpty || $0.name.hasPrefix(typed) }
  }

  static func run(_ text: String, in commands: [SlashCommand]) -> Bool {
    guard text.hasPrefix("/") else { return false }

    let parts = text.dropFirst().split(separator: " ", maxSplits: 1).map(String.init)

    guard let name = parts.first, let command = commands.first(where: { $0.name == name.lowercased() }) else {
      return false
    }

    command.run(parts.count > 1 ? parts[1].trimmingCharacters(in: .whitespaces) : "")

    return true
  }
}

struct SlashPanel: View {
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
              Text("/" + command.name + (command.argument == nil ? "" : " …"))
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
