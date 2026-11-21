import Foundation
import Testing

@testable import VisorKit

@Test func anActivitysStatusIsTheServers() throws {
  #expect(ActivityStatus(try demoTicket(["status": "running"])) == .running)
  #expect(ActivityStatus(try demoTicket(["status": "approval"])) == .approval)
  #expect(ActivityStatus(try demoTicket(["status": "blocked"])) == .blocked)
  #expect(ActivityStatus(try demoTicket(["status": "waiting", "question": "Which branch?"])) == .question)
  #expect(ActivityStatus(try demoTicket(["status": "completed", "question": NSNull()])) == .done)
}

@Test func aPushedStatusFromANewerServerStillDecodes() throws {
  let decoded = try JSONDecoder().decode([ActivityStatus].self, from: Data(#"["question","paused"]"#.utf8))

  #expect(decoded == [.question, .other("paused")])
  #expect(decoded.map(\.rawValue) == ["question", "paused"])
}

@Test func anActivitysDetailFitsWhatActivityKitTakes() throws {
  let long = String(repeating: "a", count: 500)
  let detail = try demoTicket(["status": "blocked", "blocker": long]).activityDetail

  #expect(detail.count == 300)
  #expect(detail.hasSuffix("…"))
  #expect(try demoTicket(["status": "waiting", "question": "Which branch?"]).activityDetail == "Which branch?")
}
