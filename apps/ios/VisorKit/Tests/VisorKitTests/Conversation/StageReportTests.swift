import Foundation
import Testing

@testable import VisorKit

@Test func aStageReportReadsItsOwnFields() {
  let report = Message(
    id: "m1", role: .tool, text: "", toolName: "stage", toolPhase: "call",
    toolArguments: #"{"action":"finish","stage":"validate","outcome":"blocked","summary":"Tests fail."}"#
  ).stageReport

  #expect(report == StageReport(stage: "validate", outcome: "blocked", summary: "Tests fail."))
  #expect(report?.blocked == true)
  #expect(Message(id: "m2", role: .tool, text: "", toolName: "bash", toolArguments: "{}").stageReport == nil)
  #expect(
    Message(
      id: "m3", role: .tool, text: "", toolName: "stage", toolPhase: "call",
      toolArguments: #"{"action":"return","stage":"implement","reason":"Missed a case."}"#
    ).stageReport == nil)
}
