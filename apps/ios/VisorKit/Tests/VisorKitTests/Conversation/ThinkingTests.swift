import Foundation
import Testing

@testable import VisorKit

private struct ThinkingFixtures: Decodable {
  struct Fold: Decodable {
    let text: String
    let folds: Bool
  }

  struct Command: Decodable {
    struct Result: Decodable {
      let kind: String
      let on: Bool?
      let level: String?
      let message: String?
    }

    let argument: String
    let levels: [String]
    let result: Result
  }

  struct Terminal: Decodable {
    struct Result: Decodable {
      let command: String?
      let error: String?
    }

    let harness: String
    let argument: String
    let result: Result?
  }

  let fold: [Fold]
  let command: [Command]
  let terminal: [Terminal]
}

private func expected(_ result: ThinkingFixtures.Command.Result) -> ThinkingCommand? {
  switch result.kind {
  case "toggle": .toggle
  case "show": result.on.map(ThinkingCommand.show)
  case "level": result.level.flatMap(ThinkingLevel.init(rawValue:)).map(ThinkingCommand.level)
  default: result.message.map(ThinkingCommand.unknown)
  }
}

private func expected(_ result: ThinkingFixtures.Terminal.Result?) -> TerminalThinkingCommand? {
  if let command = result?.command { return .command(command) }

  return result?.error.map(TerminalThinkingCommand.error)
}

@Test func foldsReadsAndTypesThinkingMatchingSharedFixtures() throws {
  let fixtures: ThinkingFixtures = try sharedFixture("packages/shared/src/chats/thinking.fixtures.json")

  try #require(!fixtures.fold.isEmpty && !fixtures.command.isEmpty && !fixtures.terminal.isEmpty)

  for item in fixtures.fold { #expect(ThinkingFold.folds(item.text) == item.folds, "\(item.text)") }

  for item in fixtures.command {
    let levels = item.levels.compactMap(ThinkingLevel.init(rawValue:))

    #expect(ThinkingCommand(item.argument, levels: levels) == expected(item.result), "\(item.argument)")
  }

  for item in fixtures.terminal {
    #expect(
      TerminalChatSnapshot.thinkingCommand(harness: item.harness, argument: item.argument) == expected(item.result),
      "\(item.harness) \(item.argument)")
  }
}

@Test func offersThinkingCommandWordsFromTheContract() {
  #expect(SlashCommandWords.of("thinking")?.argument == "[on|off|level]")
  #expect(TerminalChatSnapshot.thinkingLevels(harness: "claude") == ["low", "medium", "high", "xhigh", "max"])
  #expect(TerminalChatSnapshot.thinkingLevels(harness: "codex") == [])
  #expect(TerminalChatSnapshot.thinkingLevels(harness: "antigravity") == nil)
}

@Test func decodesThinkingWhereTheServerSendsIt() throws {
  let message = try JSONDecoder().decode(
    Message.self, from: Data(#"{"id":"a:0","role":"assistant","text":"","thinking":"Check the tests."}"#.utf8))
  let reply = try JSONDecoder().decode(
    Message.self, from: Data(#"{"id":"a:1","role":"assistant","text":"Done."}"#.utf8))

  #expect(message.thinking == "Check the tests.")
  #expect(reply.thinking == nil)
}
