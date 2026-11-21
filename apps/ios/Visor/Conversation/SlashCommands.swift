import Foundation
import UIKit
import VisorKit

/// A `/` command the composer offers, mirroring `composerCommands` in the web app's
/// `apps/app/src/web/conversation/composer/commands.ts`. Commands that open desktop panes stay there.
struct SlashCommand: Identifiable {
  let name: String
  var argument: String?
  let description: String
  let run: (String) -> Void

  var id: String { name }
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

      commands.append(
        .init(name: auto ? "manual" : "auto", description: auto ? "Pause after each stage" : "Continue through stages")
        { _ in
          model.setMode(auto ? .manual : .auto)
        })
    }

    commands += [
      .init(name: "todo", argument: "<text>", description: "Add an item to the checklist") { text in
        if !text.isEmpty { model.addTodo(text) }
      },
      .init(
        name: "btw", argument: "<question>", description: "Ask a side question in a side chat, without interrupting"
      ) { text in
        if !text.isEmpty { btw(text) }
      },
      .init(name: "compact", argument: "[focus]", description: "Summarize the conversation so far to free up context") {
        text in
        model.compact(text)
      },
    ]

    if agent.model.thinkingLevels.count > 1 {
      commands.append(
        .init(
          name: "thinking", argument: agent.model.thinkingLevels.map(\.rawValue).joined(separator: "|"),
          description: "Set the thinking level (now \(agent.thinkingLevel.rawValue))"
        ) { text in
          if let level = ThinkingLevel(rawValue: text.trimmingCharacters(in: .whitespaces)) {
            model.choose(thinking: level)
          }
        })
    }

    if app.models.count > 1 {
      commands.append(
        .init(name: "model", argument: "<model>", description: "Switch the model (now \(agent.model.shortName))") {
          text in
          let typed = text.lowercased()

          if let found = app.models.first(where: { $0.name.lowercased().contains(typed) || $0.id.contains(typed) }),
            !typed.isEmpty
          {
            model.choose(model: found)
          }
        })
    }

    if agent.model.fast == true {
      commands.append(
        .init(name: "fast", description: "Turn fast mode \(agent.fast ? "off" : "on")") { _ in
          model.choose(fast: !agent.fast)
        })
    }

    if ticket.status == .running {
      commands.append(.init(name: "stop", description: "Stop the current response") { _ in model.stopTurn() })
    }

    commands.append(
      .init(name: "copy", description: "Copy Visor's last reply") { _ in
        if let reply = model.snapshot?.messages.last(where: { $0.role == .assistant }) {
          UIPasteboard.general.string = reply.text
        }
      })

    return commands
  }

  /// The commands a typed `/word` matches, before its argument starts.
  static func matching(_ text: String, in commands: [SlashCommand]) -> [SlashCommand]? {
    guard text.hasPrefix("/"), !text.contains(" ") else { return nil }

    let typed = text.dropFirst().lowercased()

    return commands.filter { typed.isEmpty || $0.name.hasPrefix(typed) }
  }

  /// Runs `/name argument` when it names a command, and says whether it did.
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
