import Testing

@testable import VisorKit

struct PageKeysTests {
  private func chord(_ key: String) -> KeyChord {
    KeyChord(mod: false, ctrl: false, alt: false, shift: false, key: key)
  }

  private func page(typing: Bool) -> PageKeys {
    var keys = PageKeys()

    _ = keys.heard(PageReport(typing: typing, settled: true))

    return keys
  }

  @Test func aPageThatHasntSaidWhereTheFocusIsGetsItsKeys() {
    var keys = PageKeys()

    #expect(!keys.scrolls)

    let answer = keys.answer(chord("i"))

    #expect(answer == nil)
  }

  @Test func aFieldGetsEveryKeyAndIDoesNothingThere() {
    var keys = page(typing: true)

    #expect(!keys.scrolls)

    let answer = keys.answer(chord("i"))

    #expect(answer == nil)
    #expect(keys.mode == .insert)
  }

  @Test func afterAKeyThePageGotItGetsTheNextUntilItAnswers() {
    var keys = page(typing: false)

    keys.passed()
    #expect(!keys.scrolls)

    _ = keys.heard(PageReport(typing: false))
    #expect(!keys.scrolls, "a focus change alone doesn't say the key is dealt with")

    _ = keys.heard(PageReport(typing: false, settled: true))
    #expect(keys.scrolls)
  }

  @Test func iHandsThePageItsKeysUntilEscape() {
    var keys = page(typing: false)

    let handing = keys.answer(chord("i"))

    #expect(handing == .take)
    #expect(!keys.scrolls)

    let plain = keys.answer(chord("j"))

    #expect(plain == nil)
    #expect(keys.mode == .insert)

    let escape = keys.answer(chord("Escape"))

    #expect(escape == .take)
    #expect(keys.scrolls)
  }

  @Test func escapeInNormalModeStillReachesThePage() {
    var keys = page(typing: false)

    let answer = keys.answer(chord("Escape"))

    #expect(answer == .pass)
  }

  @Test(arguments: [true, false]) func escapeLeavesAFieldOnlyWhenThePageHadNoUseForIt(unused: Bool) {
    var keys = page(typing: true)

    let answer = keys.answer(chord("Escape"))

    #expect(answer == .pass)
    keys.passed()

    let leaves = keys.heard(PageReport(typing: true, settled: true, unusedEscape: unused))

    #expect(leaves == unused)
  }

  @Test func anEscapeTheAppDidntPressLeavesTheFieldAlone() {
    var keys = page(typing: true)

    let leaves = keys.heard(PageReport(typing: true, settled: true, unusedEscape: true))

    #expect(!leaves)
  }

  @Test func paneKeysLeadBetweenTheBarAndThePageAndThenOut() {
    #expect(BrowserStop.page.next(.up, hasPage: true) == .bar)
    #expect(BrowserStop.bar.next(.down, hasPage: true) == .page)
    #expect(BrowserStop.bar.next(.down, hasPage: false) == nil)
    #expect(BrowserStop.bar.next(.up, hasPage: true) == nil)
    #expect(BrowserStop.page.next(.down, hasPage: true) == nil)
    #expect(BrowserStop.page.next(.left, hasPage: true) == nil)
  }
}
