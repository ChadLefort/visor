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
}

@Test func keepsEarlierMessagesAboveTheSnapshots() async throws {
  let transcript = ConversationTranscript()

  #expect(await transcript.showEarlier([Message(id: "old", role: .user, text: "Hi")]) == nil)

  let opened = try update(await transcript.receive(demoSnapshot()))

  #expect(opened.items?.first?.id == "old")
}

@Test func aRevisitOpensTheChatAgain() async throws {
  let transcript = ConversationTranscript()
  let old = Message(id: "old", role: .user, text: "Hi")

  _ = await transcript.receive(try demoSnapshot())
  _ = await transcript.showEarlier([old])
  await transcript.revisit()
  await transcript.reset()

  let again = try update(await transcript.receive(demoSnapshot()))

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
