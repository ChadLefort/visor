import Testing

@testable import VisorKit

private struct LinkCases: Decodable {
  let opens: [String]
  let plain: [String]
}

struct InlineMarkdownTests {
  private let cases: LinkCases

  init() throws { cases = try sharedFixture("apps/app/src/web/shared/markdown/links.fixtures.json") }

  @Test func linksOnlyToWhatTheWebDoes() {
    for address in cases.opens { #expect(links("[it](\(address))") == [address]) }

    for address in cases.plain { #expect(links("[it](\(address))").isEmpty, "\(address)") }
  }

  @Test func readsAddressesInAngleBracketsTheSameWay() {
    #expect(links("<https://example.test/a>") == ["https://example.test/a"])
    #expect(links("<file:///tmp/report.command>").isEmpty)
  }

  @Test func keepsTheWordsOfALinkThatDoesNotOpen() {
    let text = InlineMarkdown.read("Open [the **report**](file:///tmp/report.command) or [the todos](/todos)")

    #expect(String(text.characters) == "Open the report or the todos")
    #expect(text.runs.compactMap(\.link?.absoluteString) == ["/todos"])
  }

  private func links(_ line: String) -> [String] {
    InlineMarkdown.read(line).runs.compactMap(\.link?.absoluteString)
  }
}
