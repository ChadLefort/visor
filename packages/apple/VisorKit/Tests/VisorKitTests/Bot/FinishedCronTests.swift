import Foundation
import Testing

@testable import VisorKit

private func chat(_ key: String, _ status: String, archived: Bool = false) -> [String: Any] {
  [
    "key": key, "source": "local", "kind": "chat", "summary": key, "description": "", "mode": "manual",
    "status": status, "stage": "research", "stages": [Any](), "results": [Any](),
    "createdAt": "2026-11-12T08:00:00.000Z", "updatedAt": "2026-11-12T09:00:00.000Z",
  ].merging(archived ? ["archivedAt": "2026-11-12T10:00:00.000Z"] : [:]) { $1 }
}

@Test func todaysFinishedCronsListTheLatestFirstWithArchivedRuns() throws {
  let now = try #require(ISO8601.date("2026-11-12T18:00:00.000Z"))
  let run = { (hour: Int, status: String, chat: String) in
    ["at": now.addingTimeInterval(Double(hour) * 60).formatted(.iso8601), "status": status, "chat": chat]
  }
  let cron = { (name: String, runs: [[String: String]]) -> [String: Any] in
    [
      "id": name, "name": name, "prompt": "Sum up", "timeZone": "America/Chicago", "enabled": true, "summary": "Daily",
      "runs": runs,
    ]
  }
  let json: [String: Any] = [
    "archivedCount": 1, "tickets": [Any](), "chats": [chat("open", "waiting"), chat("busy", "running")],
    "crons": [
      cron("Early", [run(-3, "started", "gone")]),
      cron("Late", [run(-1, "failed", "open"), run(-2, "started", "open")]),
      cron("Working", [run(-1, "started", "busy")]),
      cron("Old", [run(-60 * 48, "started", "open")]),
    ],
  ]
  let dashboard = try JSONDecoder().decode(Dashboard.self, from: JSONSerialization.data(withJSONObject: json))
  let archived = try JSONDecoder().decode(
    [Ticket].self, from: JSONSerialization.data(withJSONObject: [chat("gone", "completed", archived: true)]))

  #expect(dashboard.archivedCronsToday(now) == ["gone"])
  #expect(dashboard.finishedCrons(archived: [], now: now).map(\.cron.name) == ["Late"])
  #expect(dashboard.finishedCrons(archived: archived, now: now).map(\.cron.name) == ["Late", "Early"])
}
