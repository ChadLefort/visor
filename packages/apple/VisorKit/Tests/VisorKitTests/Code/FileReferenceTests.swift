import Foundation
import Testing

@testable import VisorKit

private struct ReferenceCases: Decodable {
  struct Found: Decodable {
    let text: String
    let file: String
    let line: Int?
  }

  let directory: String
  let files: [String]
  let found: [Found]
  let plain: [String]
}

struct FileReferenceTests {
  private let cases: ReferenceCases

  init() throws { cases = try sharedFixture("apps/app/src/web/shared/markdown/file-reference.fixtures.json") }

  @Test func namesFilesAsTheWebDoes() throws {
    for item in cases.found {
      let named = FileReference.resolve(item.text, in: cases.directory, paths: cases.files)

      #expect(named == FileReference(file: item.file, line: item.line), "\(item.text)")
      #expect(FileReference(try #require(named?.url)) == named)
      #expect(FileReference.candidates("See `\(item.text)`.") == [item.text])
    }

    for text in cases.plain {
      #expect(FileReference.resolve(text, in: cases.directory, paths: cases.files) == nil, "\(text)")
    }
  }
}
