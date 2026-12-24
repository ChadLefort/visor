import Testing

@testable import VisorKit

@Test func theMacAsksForNoticesAsTheDesktopApp() {
  #expect(VisorClient.deskNoticesPath == "/api/push/notices?desktop=1")
}

@Test func theMacShowsOnlyTheNoticesItsNeedsLeaveOut() throws {
  let request = try #require(
    DeskNotice(
      ServerSentEvent(
        event: "notice",
        data: #"{"title":"Studio wants to link","body":"Code 1","path":"/settings/instances","tag":"link request"}"#)))
  let reply = try #require(
    DeskNotice(
      ServerSentEvent(event: "notice", data: #"{"title":"Chat","body":"Done","path":"/chat/chat-1","tag":"chat-1"}"#)))

  #expect(request.missingFromNeeds)
  #expect(request.link == .settings)
  #expect(!reply.missingFromNeeds)
  #expect(DeskNotice(ServerSentEvent(event: "ping", data: "{}")) == nil)
}
