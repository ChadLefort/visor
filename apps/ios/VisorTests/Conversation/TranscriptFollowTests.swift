import SwiftUI
import Testing

@testable import Visor

@Suite @MainActor
struct TranscriptFollowTests {
  @Test func aFingerRestingOnTheLatestKeepsFollowing() async throws {
    let transcript = try OpenTranscript()

    await transcript.settle()
    transcript.list.scrollViewWillBeginDragging(transcript.scroll)
    transcript.grow(to: 600)
    await transcript.settle()
    transcript.list.scrollViewDidEndDragging(transcript.scroll, willDecelerate: false)
    await transcript.settle()

    #expect(transcript.fromEnd <= 1)
  }

  @Test func draggingAwayStopsFollowing() async throws {
    let transcript = try OpenTranscript()

    await transcript.settle()
    transcript.list.scrollViewWillBeginDragging(transcript.scroll)
    transcript.scroll.contentOffset.y -= 200
    transcript.list.scrollViewDidEndDragging(transcript.scroll, willDecelerate: false)
    transcript.grow(to: 600)
    await transcript.settle()

    #expect(transcript.fromEnd > 100)
  }
}

@MainActor
private final class OpenTranscript {
  let list = TranscriptController(scroll: TranscriptScroll())
  let scroll: UIScrollView
  private let window: UIWindow
  private let rows = (0..<30).map(String.init)
  private var last: CGFloat = 80

  init() throws {
    let scene = try #require(UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }.first)

    window = UIWindow(windowScene: scene)
    window.rootViewController = list
    window.isHidden = false
    window.layoutIfNeeded()
    scroll = try #require(list.view.subviews.compactMap { $0 as? UIScrollView }.first)
    list.content = { [unowned self] id in
      AnyView(Color.clear.frame(height: id == rows.last ? last : 80))
    }
    list.show(rows, changed: [])
  }

  isolated deinit { window.isHidden = true }

  var fromEnd: CGFloat {
    scroll.contentSize.height + scroll.adjustedContentInset.bottom - scroll.bounds.height - scroll.contentOffset.y
  }

  func grow(to height: CGFloat) {
    last = height
    list.show(rows, changed: [rows[rows.count - 1]])
  }

  func settle() async { try? await Task.sleep(for: .milliseconds(300)) }
}
