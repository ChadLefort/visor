import Testing

@testable import VisorKit

@Test func readsTildeFencesAsCode() {
  #expect(MarkdownBlocks.read("~~~\nlet a = 1\n~~~\nAfter") == [.code("let a = 1"), .paragraph("After")])
}

@Test func keepsTheLanguageFromAFencedCodeBlock() {
  #expect(
    MarkdownBlocks.read("```ts title=\"login.ts\"\nconst x = 1;\n```") == [
      .code("const x = 1;", language: "ts")
    ])
  #expect(MarkdownBlocks.read("~~~swift\nlet y = 2\n~~~") == [.code("let y = 2", language: "swift")])
}

@Test func keepsAFenceOpenUntilABareCloserAsLongAsItsOpener() {
  let text = "````\n```swift\n```\n````"

  #expect(MarkdownBlocks.read(text) == [.code("```swift\n```")])
}

@Test func showsAFenceStillOpenAsCodeSoFar() {
  #expect(MarkdownBlocks.read("Look:\n\n```\nbun test") == [.paragraph("Look:"), .code("bun test")])
}

@Test func splitsTypingAndDrawingAtTheSameFences() {
  let text = "~~~\nOne\n\nTwo\n~~~\n\nAfter"

  #expect(MarkdownBlocks.read(String(text.prefix(TypingUnits.settled(text)))) == [.code("One\n\nTwo")])
}

@Test func joinsWrappedLinesToTheirListItem() {
  let blocks = MarkdownBlocks.read("- [x] First\n  goes on\n\n2. Second")

  #expect(
    blocks == [
      .list([
        MarkdownListItem(marker: "☑", text: "First goes on", depth: 0),
        MarkdownListItem(marker: "2.", text: "Second", depth: 0),
      ])
    ])
}

@Test func nestsBulletsUnderANumberedItem() {
  let blocks = MarkdownBlocks.read("1. Build\n   - check the logs\n2. Ship")

  #expect(
    blocks == [
      .list([
        MarkdownListItem(marker: "1.", text: "Build", depth: 0),
        MarkdownListItem(marker: "◦", text: "check the logs", depth: 1),
        MarkdownListItem(marker: "2.", text: "Ship", depth: 0),
      ])
    ])
}

@Test func standsAPictureApartFromItsParagraph() {
  #expect(
    MarkdownBlocks.read("Before ![chart](/p/chart.png) after") == [
      .paragraph("Before"), .picture(alt: "chart", source: "/p/chart.png"), .paragraph(" after"),
    ])
}
