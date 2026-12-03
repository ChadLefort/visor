import Foundation
import Testing

@testable import VisorKit

@Test func aStageReportReadsItsOwnFields() {
  let report = Message(
    id: "m1", role: .tool, text: "", toolName: "stage_report", toolPhase: "call",
    toolArguments: #"{"stage":"validate","outcome":"blocked","summary":"Tests fail."}"#
  ).stageReport

  #expect(report == StageReport(stage: "validate", outcome: "blocked", summary: "Tests fail."))
  #expect(report?.blocked == true)
  #expect(Message(id: "m2", role: .tool, text: "", toolName: "bash", toolArguments: "{}").stageReport == nil)
}
