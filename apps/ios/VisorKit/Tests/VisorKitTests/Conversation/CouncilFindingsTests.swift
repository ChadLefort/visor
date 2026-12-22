import Testing

@testable import VisorKit

private struct FindingCases: Decodable {
  struct Report: Decodable {
    let name: String
    let text: String
    let blocks: [Block]
  }

  struct Block: Decodable {
    let text: String?
    let findings: [CouncilFinding]?

    var read: CouncilReportBlock { findings.map(CouncilReportBlock.findings) ?? .markdown(text ?? "") }
  }

  struct Toned: Decodable {
    let severity: String
    let tone: CouncilFinding.Tone
  }

  struct Fix: Decodable {
    let council: String
    let findings: [CouncilFinding]
    let message: String
  }

  let reports: [Report]
  let tones: [Toned]
  let fix: Fix
}

struct CouncilFindingsTests {
  private let cases: FindingCases

  init() throws { cases = try sharedFixture("packages/shared/src/agents/council-findings.fixtures.json") }

  @Test func readsAReportAsTheWebDoes() {
    for item in cases.reports {
      #expect(CouncilReportBlock.read(item.text) == item.blocks.map(\.read), "\(item.name)")
    }
  }

  @Test func tonesAndAsksForAFixAsTheWebDoes() {
    for item in cases.tones { #expect(CouncilFinding.tone(item.severity) == item.tone) }

    #expect(CouncilFinding.fixMessage(cases.fix.council, cases.fix.findings) == cases.fix.message)
  }
}
