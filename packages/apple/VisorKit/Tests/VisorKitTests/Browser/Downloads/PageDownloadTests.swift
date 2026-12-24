import Foundation
import Testing

@testable import VisorKit

struct PageDownloadTests {
  @Test func aFailureSaysWhatThePersonCanDo() {
    #expect(DownloadFailure.line(reason: 3) == "This Mac is out of space.")
    #expect(DownloadFailure.line(reason: 21) == "The connection was lost.")
    #expect(DownloadFailure.line(reason: 99) == "The download stopped.")
    #expect(DownloadFailure.line(POSIXError(.EPERM)).contains("Files & Folders"))
  }

  @Test func aSavedFileIsCalledByTheNameItGot() {
    let saved = PageDownload(
      id: 1, name: DownloadName(suggested: "report.pdf"),
      state: .saved(URL(filePath: "/tmp/report (1).pdf")))

    #expect(saved.line == "Saved report (1).pdf in Downloads.")
    #expect(saved.isOver)
  }
}
