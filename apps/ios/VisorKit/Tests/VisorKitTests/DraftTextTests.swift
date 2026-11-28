import Testing

@testable import VisorKit

@Test func keepsWhatWasTypedWhileADraftWasSending() {
  #expect(DraftText.remaining(after: "run the tests", in: "run the tests") == "")
  #expect(DraftText.remaining(after: "run the tests", in: "run the tests\nthen lint") == "then lint")
  #expect(DraftText.remaining(after: "run the tests", in: "run all tests") == "run all tests")
}
