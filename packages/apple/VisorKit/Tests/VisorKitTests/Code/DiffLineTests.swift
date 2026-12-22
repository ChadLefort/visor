import Testing

@testable import VisorKit

@Test func diffsAFileAgainstHead() {
  let lines = DiffLine.diff(from: "a\nb\nc", to: "a\nB\nc\nd")

  #expect(lines.map(\.kind) == [.context, .removed, .added, .context, .added])
  #expect(lines.map(\.text) == ["a", "b", "B", "c", "d"])
  #expect(lines.compactMap(\.number) == [1, 2, 3, 4])
}
