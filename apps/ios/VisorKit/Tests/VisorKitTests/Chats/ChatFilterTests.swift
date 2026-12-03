import Foundation
import Testing

@testable import VisorKit

struct ChatFilterTests {
  private func chat(_ key: String, origin: String? = nil, status: String = "completed") throws -> Ticket {
    try demoTicket(["key": key, "kind": "chat", "origin": origin ?? NSNull(), "status": status])
  }

  @Test func sourcesInOneGroupWidenEachOther() throws {
    let items = [try chat("a", origin: "cron"), try chat("b", origin: "discord"), try chat("c")]

    #expect(ChatFilter.apply([.cron, .discord], to: items).map(\.key) == ["a", "b"])
  }

  @Test func separateGroupsNarrow() throws {
    let items = [
      try chat("a", origin: "cron", status: "running"), try chat("b", origin: "cron"), try chat("c", status: "running"),
    ]

    #expect(ChatFilter.apply([.cron, .working], to: items).map(\.key) == ["a"])
  }

  @Test func yoursIsAChatNothingElseStarted() throws {
    let ticket = try demoTicket(["key": "T-1", "kind": "coding", "origin": NSNull()])
    let items = [try chat("a"), try chat("b", origin: "voice"), ticket]

    #expect(ChatFilter.apply([.yours], to: items).map(\.key) == ["a"])
  }

  @Test func workingKeepsRunningTickets() throws {
    let ticket = try demoTicket(["key": "T-1", "kind": "coding", "status": "running"])

    #expect(ChatFilter.apply([.working], to: [ticket, try chat("a")]).map(\.key) == ["T-1"])
  }

  @Test func linkedHasATicketOrPullRequest() throws {
    let bare = try demoTicket(["key": "b", "kind": "chat", "pullRequest": NSNull(), "linkedTicket": NSNull()])

    #expect(ChatFilter.apply([.linked], to: [try chat("a"), bare]).map(\.key) == ["a"])
  }

  @Test func nothingChosenKeepsEverything() throws {
    let items = [try chat("a"), try chat("b", origin: "memory")]

    #expect(ChatFilter.apply([], to: items).count == 2)
  }
}
