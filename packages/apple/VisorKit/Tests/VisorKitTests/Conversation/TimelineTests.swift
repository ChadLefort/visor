import Foundation
import Testing

@testable import VisorKit

private func call(_ id: String, _ name: String, args: String = "{}") -> Message {
  Message(id: "c\(id)", role: .tool, text: "", toolName: name, toolCallId: id, toolPhase: "call", toolArguments: args)
}

private func result(_ id: String, _ name: String, _ text: String = "ok", error: Bool = false) -> Message {
  Message(id: "r\(id)", role: .tool, text: text, toolName: name, toolCallId: id, toolPhase: "result", error: error)
}

@Test func foldsRunsOfToolsTogether() {
  let messages = [
    Message(id: "1", role: .assistant, text: "Looking"),
    call("a", "read"), result("a", "read"),
    call("b", "read"), result("b", "read"),
    call("c", "bash", args: #"{"command":"bun test"}"#), result("c", "bash"),
    Message(id: "2", role: .assistant, text: "Done"),
  ]
  let items = Timeline.items(messages, tools: [])

  #expect(items.count == 3)

  guard case .batch(_, let calls) = items[1] else {
    Issue.record("no batch")
    return
  }

  #expect(calls.count == 3)
  #expect(ToolPresentation(calls[2]).command == "bun test")
}

@Test func keepsStandaloneAndHidesHiddenTools() {
  let messages = [
    call("a", "stage", args: #"{"action":"finish"}"#),
    call("b", "ask", args: #"{"waiting":false,"options":[{"label":"Yes"},{"label":"No"}]}"#),
  ]
  let items = Timeline.items(messages, tools: [])

  #expect(items.count == 1)
  #expect(Message.suggestedReplies(messages)?.replies == ["Yes", "No"])
}

@Test func hidesAnAskThatOffersRepliesAndShowsOneThatWaits() {
  let offer = call("b", "ask", args: #"{"waiting":false,"options":[{"label":"Yes"},{"label":"No"}]}"#)
  let asked = call("q", "ask", args: #"{"question":"Which?","options":[{"label":"A"},{"label":"B"}]}"#)

  #expect(Timeline.items([offer], tools: []).isEmpty)
  #expect(Message.suggestedReplies([offer])?.replies == ["Yes", "No"])
  #expect(Timeline.items([offer, asked], tools: []).map(\.id) == ["tool:q"])
  #expect(Message.suggestedReplies([offer, asked]) == nil)
  #expect(Message.openQuestion([offer, asked])?.question == "Which?")
}

@Test func putsAwayOnlyTheOfferTheOwnerDismissed() {
  let offer = call("b", "ask", args: #"{"waiting":false,"options":[{"label":"Yes"},{"label":"No"}]}"#)

  #expect(Message.suggestedReplies([offer], dismissed: offer.id) == nil)
  #expect(Message.suggestedReplies([offer], dismissed: "an-older-offer")?.replies == ["Yes", "No"])
}

@Test func aQuestionShowsOnItsOwnAndFinishesWithItsResult() {
  let items = Timeline.items(
    [call("a", "read"), result("a", "read"), call("q", "ask"), result("q", "ask", "Asked.")],
    tools: [])

  #expect(items.map(\.id) == ["batch:a", "tool:q"])

  guard case .tool(let asked) = items.last else {
    Issue.record("no question")
    return
  }

  #expect(asked.running == false)
}

@Test func showsLiveToolsBeforeTheyReachTheTranscript() {
  let items = Timeline.items([], tools: [LiveTool(id: "x", name: "bash", arguments: "{}", output: "…")])

  guard case .batch(_, let calls) = items.first else {
    Issue.record("no batch")
    return
  }

  #expect(calls.first?.running == true)
  #expect(Timeline.workingSummary(calls) == "Working")
}

@Test func aCallStandsApartForThePicturesOrVoiceNoteItBroughtBack() {
  let picture = ImageAttachment(mimeType: "image/png", data: "iVBORw0KGgo=")
  let snapshot = Message(
    id: "rb", role: .tool, text: "Front door", toolName: "home_assistant", toolCallId: "b", toolPhase: "result",
    images: [picture])
  let note = result("c", "voice_note", "🎙️ Morning\n\n<!-- voice:0123456789abcdef0123456789abcdef -->")
  let items = Timeline.items(
    [call("a", "read"), result("a", "read"), call("b", "home_assistant"), snapshot, call("c", "voice_note"), note],
    tools: [])

  #expect(items.map(\.id) == ["batch:a", "tool:b", "tool:c"])

  guard case .tool(let shown) = items[1] else {
    Issue.record("no tool")
    return
  }

  #expect(shown.result?.images == [picture])
}

@Test func aReplyDoesntShowAGeneratedImageTwice() {
  let generated = Message(
    id: "rg", role: .tool, text: "Saved the image to /tmp/cat.png.", toolName: "generate_image", toolCallId: "g",
    toolPhase: "result", images: [ImageAttachment(mimeType: "image/png", data: "")])
  let reply = Message(id: "2", role: .assistant, text: "Here it is.\n\n![cat](/tmp/cat.png) ![dog](/tmp/dog.png)")
  let items = Timeline.items([call("g", "generate_image"), generated, reply], tools: [])

  guard case .message(let shown) = items.last else {
    Issue.record("no reply")
    return
  }

  #expect(shown.text == "Here it is.\n\n ![dog](/tmp/dog.png)")
}

private struct ShownImageCase: Decodable {
  let name: String
  let text: String
  let shown: String
}

@Test func keepsWhatAGeneratedImageDoesntShowAsTheWebDoes() throws {
  let cases = try sharedFixture(
    "packages/shared/src/transcript/shown-images.fixtures.json", as: [ShownImageCase].self)
  let generated = Message(
    id: "rg", role: .tool, text: "Saved the image to /tmp/cat.png.", toolName: "generate_image", toolCallId: "g",
    toolPhase: "result", images: [ImageAttachment(mimeType: "image/png", data: "")])

  for item in cases {
    let reply = Message(id: "2", role: .assistant, text: item.text)

    #expect(Timeline.withoutShownImages([generated, reply]).last?.text == item.shown, "\(item.name)")
  }
}

@Test func readsContentParts() {
  #expect(ToolPresentation.readable(#"[{"type":"text","text":"line"}]"#) == "line")
}

@Test func keepsCompactionSystemRowWithoutTreatingItAsAnOwnerAnswer() {
  let asked = call("q", "ask", args: #"{"question":"Continue?","options":[{"label":"Yes"}]}"#)
  let compacted = Message(id: "4:compacted", role: .system, text: "Conversation compacted")
  let offer = call("o", "ask", args: #"{"waiting":false,"options":[{"label":"Ship it"}]}"#)

  let items = Timeline.items(
    [call("a", "read"), result("a", "read"), compacted, call("b", "read"), result("b", "read")],
    tools: [])

  #expect(items.map(\.id) == ["batch:a", "4:compacted", "batch:b"])

  guard case .message(let note) = items[1] else {
    Issue.record("missing compaction row")
    return
  }

  #expect(note.role == .system)
  #expect(note.text == "Conversation compacted")
  #expect(Message.openQuestion([asked, compacted])?.question == "Continue?")
  #expect(Message.suggestedReplies([offer, compacted])?.replies == ["Ship it"])
}

@Test func showsACommandOnOneLineWithSingleSpaces() {
  let message = Message(
    id: "a", role: .tool, text: "", toolName: "bash", toolCallId: "a", toolPhase: "call",
    toolArguments: #"{"command":"  bun\n\trun   test  "}"#)

  #expect(ToolPresentation(ToolCall(message: message, live: nil, result: nil)).subject == "bun run test")
}

@Test func readsAResultsOwnActionWhenItsCallHasNoArguments() {
  let call = Message(id: "c1", role: .tool, text: "", toolName: "hand_off", toolCallId: "1", toolPhase: "call")
  let result = Message(
    id: "r1", role: .tool, text: "Started a chat.", toolName: "hand_off", toolCallId: "1", toolPhase: "result",
    toolArguments: #"{"action":"chat"}"#)
  let items = Timeline.items([call, result], tools: [])

  #expect(items.map(\.id) == ["tool:1"])
}

@Test func keepsItsItemsTheSameAsBuildingThemAfreshAsAConversationGrows() {
  let picture = ImageAttachment(mimeType: "image/png", data: "iVBORw0KGgo=")
  let opening = [
    Message(id: "1", role: .user, text: "Look around"), call("a", "read"), result("a", "read"),
    call("b", "bash", args: #"{"command":"ls"}"#),
  ]
  let shot = Message(
    id: "rs", role: .tool, text: "", toolName: "browser", toolCallId: "s", toolPhase: "result", images: [picture])
  let steps: [([Message], [LiveTool], Bool)] = [
    (opening, [LiveTool(id: "b", name: "bash", arguments: #"{"command":"ls"}"#, output: "a")], true),
    (opening, [LiveTool(id: "b", name: "bash", arguments: #"{"command":"ls"}"#, output: "ab")], false),
    (
      opening,
      [
        LiveTool(id: "b", name: "bash", arguments: #"{"command":"ls"}"#, output: "ab"),
        LiveTool(id: "c", name: "read", arguments: "{}", output: ""),
      ], true
    ),
    (
      opening,
      [
        LiveTool(id: "b", name: "bash", arguments: #"{"command":"ls"}"#, output: "abc"),
        LiveTool(id: "c", name: "read", arguments: "{}", output: "line"),
      ], false
    ),
    (opening + [result("b", "bash"), call("s", "browser", args: #"{"action":"screenshot"}"#), shot], [], true),
    (
      Array(opening.dropFirst(2)) + [result("b", "bash"), Message(id: "2", role: .assistant, text: "Found it")], [],
      true
    ),
  ]
  let silent = { (tools: [LiveTool]) in
    tools.map { LiveTool(id: $0.id, name: $0.name, arguments: $0.arguments, output: "") }
  }
  var builder = TimelineBuilder()

  for (index, (messages, tools, changes)) in steps.enumerated() {
    #expect(builder.update(messages, tools: tools) == changes, "step \(index)")
    #expect(builder.items == Timeline.items(messages, tools: silent(tools)), "step \(index)")
  }
}

@Test func aRunEndsOnceTheOwnerWritesAgain() throws {
  let start = #"{"id":"asked","role":"user","text":"Go.","reportOnly":true}"#
  let next = #"{"id":"next","role":"user","text":"Hi"}"#

  for (json, ended) in [("[\(start)]", false), ("[\(start),\(next)]", true)] {
    let messages = try JSONDecoder().decode([Message].self, from: Data(json.utf8))

    guard case .run(let run) = Timeline.items(messages, tools: []).first else {
      Issue.record("The run isn't folded.")

      return
    }

    #expect(run.ended == ended)
  }
}
