import Foundation
import Testing

@testable import VisorKit

private func demoSnapshot() throws -> ServerSentEvent {
  let line = String(decoding: try fixture("conversation.sse"), as: UTF8.self)
    .components(separatedBy: "\n").first { $0.hasPrefix("data: ") }

  return ServerSentEvent(event: "snapshot", data: String(try #require(line).dropFirst(6)))
}

private func update(_ outcome: ConversationTranscript.Outcome?) throws -> ConversationTranscript.Update {
  guard case .updated(let update) = outcome else { throw CancellationError() }

  return update
}

@Test func sendsOnlyWhatChangedAsAReplyStreams() async throws {
  let transcript = ConversationTranscript()
  let opened = try update(await transcript.receive(demoSnapshot()))

  #expect(opened.items != nil)
  #expect(opened.snapshot != nil)
  #expect(opened.replies != nil)

  let started = try update(
    await transcript.receive(.init(event: "patch", data: #"{"revision":1,"set":{"partial":"Hel"}}"#)))

  #expect(started.snapshot?.partial == "Hel")
  #expect(started.items == nil)

  let typed = try update(
    await transcript.receive(.init(event: "patch", data: #"{"revision":2,"text":[["partial",3,"lo"]]}"#)))

  #expect(typed.snapshot == nil)
  #expect(typed.partial == "Hello")
  #expect(typed.items == nil)
  #expect(typed.replies == nil)

  let tool = #"{"id":"t","name":"bash","arguments":"{}","output":"a"}"#
  let patch = #"{"revision":3,"set":{"tools":[\#(tool)]}}"#
  let running = try update(await transcript.receive(.init(event: "patch", data: patch)))
  let same = try update(await transcript.receive(.init(event: "patch", data: patch.replacing("3", with: "4"))))

  #expect(running.items != nil)
  #expect(same.items == nil)

  let printed = try update(
    await transcript.receive(
      .init(event: "patch", data: #"{"revision":5,"grow":[[["tools",0,"output"],1,0,"b"]]}"#)))

  #expect(printed.tools?.map(\.output) == ["ab"])
  #expect(printed.items == nil)
  #expect(printed.snapshot == nil)
  #expect(printed.replies == nil)
  #expect(typed.merging(over: printed).tools == printed.tools)
  #expect(running.merging(over: printed).tools == nil)

  let shell = #"{"command":"ls","output":"a","status":"running"}"#

  _ = try update(
    await transcript.receive(
      .init(event: "patch", data: #"{"revision":6,"set":{"shells":{"7":\#(shell)}}}"#)))

  let listed = try update(
    await transcript.receive(
      .init(event: "patch", data: #"{"revision":7,"grow":[[["shells","7","output"],1,0,"b"]]}"#)))

  #expect(listed.shells?["7"]?.output == "ab")
  #expect(listed.items == nil)
  #expect(typed.merging(over: listed).shells == listed.shells)
}

private struct EarlierCase: Decodable, Sendable {
  struct Step: Decodable, Sendable {
    let latest: [String]?
    let page: [String]?
    let before: String?
  }

  let name: String
  let latest: [String]
  let steps: [Step]
  let shown: [String]
}

private func message(_ text: String) -> Message {
  Message(id: String(text.prefix { $0 != " " }), role: .assistant, text: text)
}

private func snapshot(_ latest: [String]) throws -> ServerSentEvent {
  let opened = try #require(JSONValue.parse(try demoSnapshot().data)?["value"]?.object)
  let messages = latest.map(message).map { message in
    JSONValue.object(["id": .string(message.id), "role": .string("assistant"), "text": .string(message.text)])
  }
  let value = opened.merging(["messages": .array(messages), "before": .string(message(latest[0]).id)]) { $1 }
  let data = try JSONEncoder().encode(JSONValue.object(["revision": .number(0), "value": .object(value)]))

  return ServerSentEvent(event: "snapshot", data: String(decoding: data, as: UTF8.self))
}

@Test(
  arguments: try sharedFixture(
    "packages/shared/src/transcript/earlier-messages.fixtures.json", as: [EarlierCase].self))
private func pagesBackAsTheWebDoes(_ each: EarlierCase) async throws {
  let transcript = ConversationTranscript()
  var items = try update(await transcript.receive(snapshot(each.latest))).items ?? []

  for step in each.steps {
    if let latest = step.latest {
      await transcript.reset()
      items = try update(await transcript.receive(snapshot(latest))).items ?? items
    } else {
      let before = try #require(await transcript.nextEarlier())
      let page = EarlierMessages(messages: (step.page ?? []).map(message), before: step.before)
      let shown = try #require(await transcript.showEarlier(page, before: before))

      #expect(shown.hasEarlier == (step.before != nil), "\(each.name)")
      items = shown.items ?? items
    }
  }

  let texts = items.compactMap { item in
    if case .message(let message) = item { message.text } else { nil }
  }

  #expect(texts == each.shown, "\(each.name)")
}

@Test func leavesOutAnOlderPageThatArrivesAfterItsPlaceIsGone() async throws {
  let transcript = ConversationTranscript()
  let opened = try update(await transcript.receive(snapshot(["c", "d"])))
  let before = try #require(await transcript.nextEarlier())

  #expect(opened.hasEarlier)
  await transcript.reset()
  _ = await transcript.receive(try snapshot(["x", "y"]))

  #expect(await transcript.showEarlier(EarlierMessages(messages: [message("a")]), before: before) == nil)
  #expect(await transcript.nextEarlier() == "x")
}

@Test func aRevisitOpensTheChatAgain() async throws {
  let transcript = ConversationTranscript()
  let old = Message(id: "old", role: .user, text: "Hi")

  _ = await transcript.receive(try snapshot(["c"]))

  let before = try #require(await transcript.nextEarlier())

  _ = await transcript.showEarlier(EarlierMessages(messages: [old]), before: before)
  await transcript.revisit()
  await transcript.reset()

  let again = try update(await transcript.receive(snapshot(["c"])))

  #expect(again.items?.contains { $0.id == old.id } == false)
  #expect(again.replies != nil)
  #expect(again.newVoiceReply == nil)
}

@Test func saysNothingOnceItsStreamHasStopped() async throws {
  let transcript = ConversationTranscript()
  let event = try demoSnapshot()
  let stopped = Task {
    withUnsafeCurrentTask { $0?.cancel() }

    return await transcript.receive(event)
  }

  #expect(await stopped.value == nil)
}
