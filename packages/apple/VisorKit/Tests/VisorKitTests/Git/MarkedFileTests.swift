import Testing

@testable import VisorKit

struct MarkedFileTests {
  private let files = PatchFile.parse(
    ["a", "b", "c"].map { "diff --git a/\($0) b/\($0)\n--- a/\($0)\n+++ b/\($0)\n@@ -1 +1 @@\n-old\n+new" }
      .joined(separator: "\n"))

  private func reading(_ shown: String...) -> MarkedFile {
    var marked = MarkedFile()

    for path in shown { marked.header(of: path, visible: true, in: files) }

    return marked
  }

  @Test func followsTheTopmostFileOnScreen() {
    var marked = reading("b", "a")

    #expect(marked.path == "a")

    marked.header(of: "a", visible: false, in: files)

    #expect(marked.path == "b")
  }

  @Test func aPickedFileTooShortToReachTheTopStaysMarkedUntilTheReaderScrolls() {
    var marked = reading("a")

    marked.pick("c")
    marked.header(of: "b", visible: true, in: files)
    marked.header(of: "c", visible: true, in: files)
    marked.header(of: "a", visible: false, in: files)

    #expect(marked.path == "c")

    marked.scrolled(in: files)

    #expect(marked.path == "b")
  }

  @Test func aPickedFileThatLeavesTheScreenNoLongerHoldsTheMark() {
    var marked = reading("a", "b")

    marked.pick("b")
    marked.header(of: "b", visible: false, in: files)

    #expect(marked.path == "a")
  }

  @Test func aNewDiffKeepsTheMarkOnlyWhileItHasTheFile() {
    var marked = reading("a")

    marked.pick("c")
    marked.keep(in: files)

    #expect(marked.path == "c")

    marked.keep(in: Array(files.prefix(2)))

    #expect(marked.path == "a")
  }
}
