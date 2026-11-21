import Testing

@testable import VisorKit

struct ADFTests {
  @Test func jiraRichTextReadsAsMarkdown() {
    let raw = """
      {"type":"doc","version":1,"content":[
        {"type":"paragraph","content":[{"type":"text","text":"Context:","marks":[{"type":"strong"}]}]},
        {"type":"paragraph","content":[{"type":"text","text":" Search and filtering for a family user."}]},
        {"type":"bulletList","content":[
          {"type":"listItem","content":[{"type":"paragraph","content":[{"type":"text","text":"new page"}]},
            {"type":"bulletList","content":[{"type":"listItem","content":[{"type":"paragraph","content":[{"type":"text","text":"no filters"}]}]}]}]},
          {"type":"listItem","content":[{"type":"paragraph","content":[{"type":"text","text":"see "},{"type":"text","text":"docs","marks":[{"type":"link","attrs":{"href":"https://example.test/a"}}]}]}]}
        ]},
        {"type":"mediaSingle","content":[{"type":"media","attrs":{"id":"a0","type":"file"}}]}
      ]}
      """

    #expect(
      ADF.description(raw)
        == "**Context:**\n\nSearch and filtering for a family user.\n\n- new page\n  - no filters\n- see [docs](https://example.test/a)"
    )
  }

  @Test func plainTextStaysAsItIs() {
    #expect(ADF.description("Fix the {login} loop") == "Fix the {login} loop")
    #expect(ADF.description("{not json") == "{not json")
  }
}
