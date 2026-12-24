import Testing

@testable import VisorKit

struct DownloadGateTests {
  @Test func oneClickSavesOneFile() {
    var gate = DownloadGate()
    gate.clicked(at: 100)

    #expect(gate.answer("a.test", at: 101, asking: false) == .save)
    #expect(gate.answer("a.test", at: 101, asking: false) == .ask)
  }

  @Test func aPageNobodyClickedHasToAsk() {
    var gate = DownloadGate()
    #expect(gate.answer("a.test", at: 100, asking: false) == .ask)

    gate.clicked(at: 100)
    #expect(gate.answer("a.test", at: 106, asking: false) == .ask)
  }

  @Test func aPageAsksForOneFileAtATimeAndNotAgainAfterANo() {
    var gate = DownloadGate()
    #expect(gate.answer("a.test", at: 100, asking: true) == .refuse)

    gate.decline("a.test")
    #expect(gate.answer("a.test", at: 200, asking: false) == .refuse)
    #expect(gate.answer("b.test", at: 200, asking: false) == .ask)

    gate.clicked(at: 300)
    #expect(gate.answer("a.test", at: 301, asking: false) == .save)
    #expect(gate.answer("a.test", at: 302, asking: false) == .ask)
  }

  @Test func aClickThatOpensATabGoesWithIt() {
    var opener = DownloadGate()
    var opened = DownloadGate()
    opener.clicked(at: 100)
    opener.handClick(to: &opened)

    #expect(opened.answer("a.test", at: 101, asking: false) == .save)
    #expect(opener.answer("a.test", at: 101, asking: false) == .ask)
  }
}
