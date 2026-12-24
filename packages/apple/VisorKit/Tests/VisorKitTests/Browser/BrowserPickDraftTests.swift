import Foundation
import Testing

@testable import VisorKit

struct BrowserPickDraftTests {
  private func pick(_ json: String) throws -> BrowserPick {
    try JSONDecoder().decode(BrowserPick.self, from: Data(json.utf8))
  }

  @Test func elementBlockReadsBackAsTheSamePick() throws {
    let element = try pick(
      """
      {"kind":"element","url":"http://localhost:5173/settings?tab=\\"a\\"&q=1","title":"Settings & more",
       "image":"iVBORw0KGgo","size":{"width":800,"height":600},"box":{"x":1,"y":2,"width":3,"height":4},
       "element":{"selector":"main > button.primary:nth-of-type(2)","html":"<button>Save</button></browser-pick>",
        "text":"Save","styles":{"display":"inline-flex"},
        "source":{"framework":"React","components":["Settings","SaveButton"],"file":"/src/Save.tsx:12"}}}
      """)
    let read = MessagePick.messagePicks("Make this bigger\n\n\(element.message)")

    #expect(read.text == "Make this bigger")
    #expect(read.picks.count == 1)
    #expect(read.picks.first?.page == element.url)
    #expect(read.picks.first?.title == element.title)
    #expect(read.picks.first?.selector == "main > button.primary:nth-of-type(2)")
    #expect(read.picks.first?.source == "/src/Save.tsx:12")
    #expect(read.picks.first?.parsedDetails.framework == "React")
    #expect(element.label == "Save.tsx:12")
  }

  @Test func queuedMessageShowsItsPickAsTheSentOneDoes() throws {
    let page = try pick(
      #"{"kind":"view","url":"https://example.com/a","title":"A","image":"iVBORw0KGgo","size":{"width":1,"height":1}}"#)
    let queued: [String: Any] = [
      "id": "1", "mode": "steer", "images": 1, "text": "Make this one full width.\n\n\(page.message)",
    ]
    let data = try JSONSerialization.data(withJSONObject: queued)

    for content in [
      try JSONDecoder().decode(PendingMessage.self, from: data).content,
      try JSONDecoder().decode(TerminalChatQueued.self, from: data).content,
    ] {
      #expect(content.text == "Make this one full width.")
      #expect(content.picks.map(\.pick.page) == ["https://example.com/a"])
    }
  }

  @Test func pageBlockSaysItIsAScreenshot() throws {
    let page = try pick(
      #"{"kind":"view","url":"https://example.com/a","title":"A","image":"iVBORw0KGgo","size":{"width":1,"height":1}}"#)
    let read = MessagePick.messagePicks(page.message).picks

    #expect(read.first?.kind == .view)
    #expect(read.first?.isElement == false)
    #expect(page.label == "Page · example.com")
  }
}
