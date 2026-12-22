import Foundation
import Testing

@testable import VisorKit

@Test func inlineCodeBoldItalicStrikeAndLinksParseWithCursorVisibility() {
  let codeText = "Run `bun test` now"
  let codeDoc = MarkdownLiveDocument.parse(codeText)

  #expect(codeDoc.inlineSpans.count == 1)

  let span = codeDoc.inlineSpans[0]

  #expect(span.kind == .code)
  #expect((codeText as NSString).substring(with: span.contentRange) == "bun test")
  #expect(!MarkdownLiveDocument.inside(NSRange(location: codeText.utf16.count, length: 0), range: span.fullRange))
  #expect(MarkdownLiveDocument.inside(NSRange(location: 8, length: 0), range: span.fullRange))

  let styledText = "**bold** _it_ ~~gone~~ foo_bar_baz"
  let styledDoc = MarkdownLiveDocument.parse(styledText)

  #expect(styledDoc.inlineSpans.map(\.kind) == [.bold, .italic, .strikethrough])

  let linkText = "see [docs](https://pi.test) at https://pi.test/a"
  let linkDoc = MarkdownLiveDocument.parse(linkText)

  #expect(linkDoc.links.count == 1)
  #expect((linkText as NSString).substring(with: linkDoc.links[0].labelRange) == "docs")
  #expect(linkDoc.bareURLs.count == 1)
  #expect((linkText as NSString).substring(with: linkDoc.bareURLs[0]) == "https://pi.test/a")
}

@Test func headingsCodeFencesQuotesAndListsParseCleanly() {
  let docText = """
    ## Heading
    > quoted line
    - bullet item
    - [x] finished task
    1. numbered item
    ```ts
    const a = 1;
    ```
    after
    """
  let doc = MarkdownLiveDocument.parse(docText)
  let source = docText as NSString

  #expect(doc.headings.count == 1)
  #expect(doc.headings[0].level == 2)
  #expect(source.substring(with: doc.headings[0].contentRange) == "Heading")

  #expect(doc.quotes.count == 1)
  #expect(source.substring(with: doc.quotes[0].contentRange) == "quoted line")

  #expect(doc.listItems.count == 3)
  #expect({ if case .bullet = doc.listItems[0].kind { true } else { false } }())
  #expect({ if case .task(let checked, _, _) = doc.listItems[1].kind { checked } else { false } }())
  #expect({ if case .ordered = doc.listItems[2].kind { true } else { false } }())

  #expect(doc.codeFences.count == 1)
  #expect(doc.codeFences[0].language == "ts")
  #expect(doc.codeFences[0].lineRanges.count == 3)
  #expect(doc.codeFences[0].closeMarker != nil)
  #expect(source.substring(with: doc.codeFences[0].bodyRange) == "const a = 1;")
}
