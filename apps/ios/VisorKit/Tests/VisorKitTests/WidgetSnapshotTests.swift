import Foundation
import Testing

@testable import VisorKit

private func makeNeeds(_ rows: [[String: Any]]) throws -> Needs {
  let filled = rows.map { ["id": UUID().uuidString, "detail": "", "actions": []].merging($0) { _, new in new } }

  return try JSONDecoder().decode(
    Needs.self, from: JSONSerialization.data(withJSONObject: ["rows": filled, "loading": false]))
}

@Test func snapshotMapsApprovalAndQuestionActionsAndLinks() throws {
  let needs = try makeNeeds([
    [
      "id": "TEST-428",
      "kind": "approval",
      "title": "Fix the login redirect loop",
      "ref": "TEST-428",
      "detail": "Research completed",
      "conversation": "TEST-428",
      "actions": [
        ["id": "approve", "label": "Start Branch", "primary": true],
        ["id": "snooze", "label": "Snooze 1 hr"],
      ],
    ],
    [
      "id": "chat-1",
      "kind": "question",
      "title": "Draft changelog",
      "detail": "How should I group entries?",
      "conversation": "chat-1",
      "actions": [
        ["id": "reply:0", "label": "By area", "answer": "Group them by area."],
        ["id": "reply:1", "label": "No answer"],
        ["id": "reply:2", "label": "Flat list", "answer": "Keep a flat list."],
        ["id": "snooze", "label": "Snooze 1 hr"],
      ],
    ],
  ])

  let snapshot = WidgetSnapshot.from(needs: needs, dashboard: nil)

  #expect(snapshot.needCount == 2)

  let approval = try #require(snapshot.needs.first)

  #expect(approval.conversation == "TEST-428")
  #expect(approval.kind == .approval)
  #expect(approval.detail == "TEST-428 · Research completed")
  #expect(approval.link == .chat("TEST-428"))
  #expect(approval.approvalLabel == "Start Branch")
  #expect(approval.replies.isEmpty)
  #expect(!approval.canAnswer)

  let question = snapshot.needs[1]

  #expect(question.kind == .question)
  #expect(question.canAnswer)
  #expect(question.approvalLabel == nil)
  #expect(
    question.replies == [
      WidgetSnapshot.Need.Reply(id: "reply:0", label: "By area", answer: "Group them by area."),
      WidgetSnapshot.Need.Reply(id: "reply:2", label: "Flat list", answer: "Keep a flat list."),
    ])
}

@Test func snapshotMapsBlockedTodosAndLinkedInstanceRows() throws {
  let needs = try makeNeeds([
    [
      "id": "TEST-431",
      "kind": "blocked",
      "title": "Add greeting banner",
      "ref": "TEST-431",
      "detail": "Dismissible?",
      "conversation": "TEST-431",
    ],
    [
      "id": "todo-1",
      "kind": "todo",
      "title": "Review release notes",
      "ref": "1:00 PM",
      "detail": "Due",
      "page": "/todos",
    ],
    [
      "id": "linked-1",
      "kind": "approval",
      "title": "Remote work",
      "page": "/github/aperture/test-chambers/pull/7",
      "instance": ["url": "https://other.test", "name": "Other"],
      "actions": [["id": "approve", "label": "Start Review", "primary": true]],
    ],
  ])

  let snapshot = WidgetSnapshot.from(needs: needs, dashboard: nil)
  let blocked = snapshot.needs[0]
  let todo = snapshot.needs[1]
  let linked = snapshot.needs[2]

  #expect(blocked.kind == .blocked)
  #expect(blocked.canAnswer)

  #expect(todo.kind == .todo)
  #expect(todo.link == .todos)
  #expect(todo.destination == .todos)
  #expect(!todo.canAnswer)

  // A linked instance's row opens Needs you on this phone rather than a local page.
  #expect(linked.link == nil)
  #expect(linked.destination == .needs)
  #expect(linked.approvalLabel == nil)
  #expect(linked.replies.isEmpty)
}

@Test func snapshotCapsRowsAndPreservesRunningStartedTimestamps() throws {
  let rows = (0..<8).map { index in
    ["id": "todo-\(index)", "kind": "todo", "title": "Todo \(index)", "page": "/todos"] as [String: Any]
  }
  let needs = try makeNeeds(rows)
  let running = try [
    demoTicket([
      "key": "TEST-1", "status": "running", "stage": "implement", "updatedAt": "2026-11-21T03:00:00.000Z",
    ]),
    demoTicket([
      "key": "chat-1", "kind": "chat", "status": "running", "summary": "Investigate latency",
      "updatedAt": "2026-11-21T02:59:00.000Z",
    ]),
    demoTicket([
      "key": "TEST-2", "status": "running", "stage": "validate", "updatedAt": "2026-11-21T02:58:00.000Z",
    ]),
    demoTicket([
      "key": "TEST-3", "status": "running", "stage": "review", "updatedAt": "2026-11-21T02:57:00.000Z",
    ]),
  ]
  let dashboard = Dashboard(tickets: running)
  let t0 = Date(timeIntervalSince1970: 1_700_000_000)
  let t1 = Date(timeIntervalSince1970: 1_700_000_120)

  let first = WidgetSnapshot.from(needs: needs, dashboard: dashboard, now: t0)

  #expect(first.needCount == 8)
  #expect(first.needs.count == WidgetSnapshot.maxNeeds)
  #expect(first.runningCount == 4)
  #expect(first.running.count == WidgetSnapshot.maxRunning)
  #expect(first.running[0].key == "TEST-1")
  #expect(first.running[0].run.stage == "Implement")
  #expect(first.running[0].run.stageIndex == 3)
  #expect(first.running[0].run.stageCount == 8)
  #expect(first.running[0].run.startedAt == t0.timeIntervalSince1970)
  #expect(first.running[1].run.isChat)

  let added = try demoTicket([
    "key": "TEST-4", "status": "running", "stage": "branch", "updatedAt": "2026-11-21T03:05:00.000Z",
  ])
  let second = WidgetSnapshot.from(
    needs: needs, dashboard: Dashboard(tickets: [added] + running), previous: first, now: t1)

  #expect(second.running[0].key == "TEST-4")
  #expect(second.running[0].run.startedAt == t1.timeIntervalSince1970)
  // Previously running items keep their original start time across snapshot updates.
  #expect(second.running[1].key == "TEST-1")
  #expect(second.running[1].run.startedAt == t0.timeIntervalSince1970)
}

@Test func snapshotPartialRefreshPreservesOtherSide() throws {
  let initialNeeds = try makeNeeds([
    ["id": "todo-1", "kind": "todo", "title": "First todo", "page": "/todos"],
    ["id": "todo-2", "kind": "todo", "title": "Second todo", "page": "/todos"],
  ])
  let initialRunning = try [
    demoTicket(["key": "TEST-1", "status": "running", "stage": "implement", "updatedAt": "2026-11-21T03:00:00.000Z"])
  ]
  let t0 = Date(timeIntervalSince1970: 1_700_000_000)
  let t1 = Date(timeIntervalSince1970: 1_700_000_060)
  let previous = WidgetSnapshot.from(
    needs: initialNeeds, dashboard: Dashboard(tickets: initialRunning), now: t0)

  // Dashboard refresh succeeds while needs fails: previous needs stay, running updates.
  let nextRunning = try [
    demoTicket(["key": "TEST-2", "status": "running", "stage": "validate", "updatedAt": "2026-11-21T03:05:00.000Z"]),
    initialRunning[0],
  ]
  let onlyDashboard = WidgetSnapshot.from(
    needs: nil, dashboard: Dashboard(tickets: nextRunning), previous: previous, now: t1)

  #expect(onlyDashboard.needs == previous.needs)
  #expect(onlyDashboard.needCount == 2)
  #expect(onlyDashboard.runningCount == 2)
  #expect(onlyDashboard.running.map(\.key) == ["TEST-2", "TEST-1"])
  #expect(onlyDashboard.running[1].run.startedAt == t0.timeIntervalSince1970)

  // Needs refresh succeeds while dashboard fails: previous running stays, needs updates.
  let nextNeeds = try makeNeeds([
    ["id": "todo-3", "kind": "todo", "title": "Third todo", "page": "/todos"]
  ])
  let onlyNeeds = WidgetSnapshot.from(needs: nextNeeds, dashboard: nil, previous: onlyDashboard, now: t1)

  #expect(onlyNeeds.needCount == 1)
  #expect(onlyNeeds.needs.map(\.id) == ["todo-3"])
  #expect(onlyNeeds.running == onlyDashboard.running)
  #expect(onlyNeeds.runningCount == 2)
}

@Test func snapshotRoundTripsThroughJSON() throws {
  let fixed = Date(timeIntervalSince1970: 1_700_000_000)
  let preview = WidgetSnapshot.preview(now: fixed)
  let data = try JSONEncoder().encode(preview)
  let decoded = try JSONDecoder().decode(WidgetSnapshot.self, from: data)

  #expect(decoded == preview)
  #expect(WidgetSnapshot.empty.needs.isEmpty)
  #expect(WidgetSnapshot.empty.running.isEmpty)
  #expect(WidgetSnapshot.empty.needCount == 0)
  #expect(WidgetSnapshot.empty.runningCount == 0)
}
