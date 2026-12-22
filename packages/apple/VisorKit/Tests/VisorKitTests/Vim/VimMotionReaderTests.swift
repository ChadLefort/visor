import Testing

@testable import VisorKit

struct VimMotionReaderTests {
  private func press(_ key: String, control: Bool = false) -> VimPress {
    VimPress(key: key, control: control, at: .zero)
  }

  @Test func aCountBeforeAKeyThatIsNoMotionStaysForItsCommand() {
    var reader = VimMotionReader()

    _ = reader.read(press("1"))
    _ = reader.read(press("2"))

    let read = reader.read(press("e", control: true))

    #expect(read == nil)
    #expect(reader.unusedCount == 12)
  }

  @Test func aCountIsSpentOnce() {
    var reader = VimMotionReader()

    _ = reader.read(press("5"))
    _ = reader.read(press("e", control: true))
    _ = reader.read(press("e", control: true))

    #expect(reader.unusedCount == nil)
  }
}
