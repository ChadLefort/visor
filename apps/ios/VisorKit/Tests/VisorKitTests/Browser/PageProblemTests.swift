import Testing

@testable import VisorKit

struct PageProblemTests {
  @Test func runningOutOfMemoryReadsDifferentlyFromACrash() {
    #expect(PageProblem.ended(PageEnd(status: 2)).line == "It crashed or ran out of memory.")
    #expect(PageProblem.ended(PageEnd(status: 3)).line == "It ran out of memory.")
  }

  @Test func aStatusNewerThanTheAppStillSaysThePageStopped() {
    let problem = PageProblem.ended(PageEnd(status: 99))

    #expect(problem.title == "This page stopped working")
    #expect(problem.line == "It quit unexpectedly.")
  }

  @Test func aPageThatNeverOpenedKeepsChromiumsReason() {
    #expect(PageProblem.unopened("ERR_NAME_NOT_RESOLVED").line == "ERR_NAME_NOT_RESOLVED")
  }
}
