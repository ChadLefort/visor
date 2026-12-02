import Foundation
import Testing

@testable import VisorKit

private func dismissal(_ fields: [String: String]) throws -> NeedDismissal {
  let base = [
    "key": "dismiss:1", "mode": "dismiss", "kind": "approval", "label": "TEST-1", "title": "Banner",
    "action": "Approve",
  ]

  return try JSONDecoder().decode(
    NeedDismissal.self, from: JSONSerialization.data(withJSONObject: base.merging(fields) { $1 }))
}

@Test func aCalendarRowLeadsWithItsLabelNotItsStaleAction() throws {
  let event = try dismissal(["kind": "event", "label": "Standup", "action": "In 10 min"])

  #expect(event.lead == "Standup")
  #expect(event.reference == nil)

  let ticket = try dismissal(["action": "Approve plan"])

  #expect(ticket.lead == "Approve plan")
  #expect(ticket.reference == "TEST-1")
}

@Test func saysHowLongARowStaysHidden() throws {
  #expect(try dismissal(["mode": "mute"]).status == "Not suggesting")
  #expect(try dismissal([:]).status == "Dismissed until it changes")
  #expect(try dismissal(["until": "2026-12-03T05:00:00.000Z"]).status.hasPrefix("Dismissed until "))
}
