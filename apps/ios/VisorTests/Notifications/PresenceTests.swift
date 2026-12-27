import Testing
import VisorKit

@testable import Visor

@MainActor
struct PresenceTests {
  private let one = OnScreen(.chat("one"), on: nil)
  private let two = OnScreen(.chat("two"), on: "https://presence-studio.local:3141")

  private func follow(_ screen: OnScreen, in presence: Presence) -> Task<Void, Never> {
    Task.immediate { await presence.follow { (screen: screen, key: "\(screen.link)", client: nil) } }
  }

  @Test func everyPageCountsUntilItsOwnPaneLeaves() async {
    let presence = Presence()
    let top = follow(one, in: presence)
    let bottom = follow(two, in: presence)
    let again = follow(one, in: presence)

    #expect(presence.shows { $0 == one } && presence.shows { $0 == two })

    top.cancel()
    await top.value
    #expect(presence.shows { $0 == one }, "The same chat is still in another pane")

    again.cancel()
    await again.value
    #expect(!presence.shows { $0 == one } && presence.shows { $0 == two })

    bottom.cancel()
    await bottom.value
    #expect(!presence.shows { _ in true }, "Nothing left stays silent")
  }
}
