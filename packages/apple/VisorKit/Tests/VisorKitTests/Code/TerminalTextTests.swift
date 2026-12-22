import Foundation
import Testing

@testable import VisorKit

private struct TerminalEscapeCases: Decodable {
  struct Case: Decodable {
    let name: String
    let text: String
    let plain: String
  }

  let cases: [Case]
}

@Test func readsTerminalOutputLikeTypeScript() throws {
  let cases = try sharedFixture(
    "packages/shared/src/terminal/terminal-escapes.fixtures.json", as: TerminalEscapeCases.self
  ).cases

  try #require(!cases.isEmpty)

  for item in cases { #expect(TerminalText.plain(item.text) == item.plain, "\(item.name)") }
}

@Test func asksForAFinishedCommandsTerminalColorsAndNeverShowsItsEscapes() {
  let output = "\u{1B}[32m✓\u{1B}[0m 2 pass"
  let command = Message(
    id: "c", role: .tool, text: "", toolName: "bash", toolCallId: "a", toolPhase: "call",
    toolArguments: #"{"command":"bun test"}"#)
  let result = Message(id: "r", role: .tool, text: output, toolName: "bash", toolCallId: "a", toolPhase: "result")
  let finished = ToolPresentation(ToolCall(message: command, live: nil, result: result))
  let running = ToolPresentation(
    ToolCall(message: command, live: LiveTool(id: "a", name: "bash", arguments: "", output: output), result: nil))

  #expect(finished.outputCode(finished.output) == CodeHighlight.Request(text: output, language: "ansi"))
  #expect(finished.outputCode(finished.output)?.shown == "✓ 2 pass")
  #expect(finished.output == "✓ 2 pass")
  #expect(running.outputCode(running.output) == nil)
  #expect(running.output == "✓ 2 pass")
}

@Test func laysTerminalColorsAndBackgroundsOverTheTextTheServerSendsBack() throws {
  let json = #"""
    {"language":"ansi","theme":"nord","background":"#2e3440","colors":["#d8dee9","#bf616a","#a3be8c","#d8dee980"],
     "lines":[[[3,1],[1,0],[5,0,2,2],[1,0],[3,3]]],"text":"red badge dim"}
    """#
  let highlight = try JSONDecoder().decode(CodeHighlight.self, from: Data(json.utf8))
  let text = try #require(highlight.text)
  let tokens = try #require(highlight.tokens(line: 0, text: text))

  #expect(tokens.map(\.text) == ["red", " ", "badge", " ", "dim"])
  #expect(tokens[0].color == "#bf616a")
  #expect(tokens[2].bold && tokens[2].background == "#a3be8c")
  #expect(tokens[4].color == "#d8dee980")
}

@Test func asksForCodeInTheThemeTheAppWears() throws {
  var request = CodeHighlight.Request(text: "a", path: "a.ts")
  let sent = { try JSONDecoder().decode([String: String].self, from: JSONEncoder().encode(request)) }

  #expect(try sent() == ["text": "a", "path": "a.ts"])

  request.theme = "github-light"

  #expect(try sent()["theme"] == "github-light")
}
