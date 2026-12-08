import CoreGraphics
import Testing
import UIKit
import WebKit

@testable import Visor

@MainActor
@Suite(.serialized)
struct SiteFrameTests {
  private static let phone = CGSize(width: 393, height: 700)

  @Test func desktopScreenGivesThePageThatSizeAndFitsThePhoneWidth() {
    let screens: [(DesktopScreen, CGSize)] = [
      (.laptop, CGSize(width: 1280, height: 800)),
      (.standard, CGSize(width: 1440, height: 900)),
      (.large, CGSize(width: 1920, height: 1080)),
    ]

    for (choice, expected) in screens {
      let (frame, desktop) = makeFrame(size: Self.phone)

      frame.screen = choice.size
      frame.layoutIfNeeded()

      let shown = frame.web.convert(frame.web.bounds, to: frame)

      #expect(frame.web.bounds.size == expected, "\(choice.title)")
      #expect(desktop.screen == expected, "\(choice.title)")
      #expect(abs(shown.width - Self.phone.width) < 1, "\(choice.title)")
      #expect(shown.height <= Self.phone.height + 1, "\(choice.title)")
      #expect(abs(shown.width / shown.height - expected.width / expected.height) < 0.01, "\(choice.title)")
      #expect(!desktop.zoomedIn, "\(choice.title)")
      #expect(abs(desktop.shown.minX) < 0.01, "\(choice.title)")
      #expect(abs(desktop.shown.minY) < 0.01, "\(choice.title)")
      #expect(abs(desktop.shown.width - 1) < 0.01, "\(choice.title)")
      #expect(abs(desktop.shown.height - 1) < 0.01, "\(choice.title)")
    }
  }

  @Test func zoomingShowsActualSizeAndFitReturnsToWholeWidth() throws {
    let screens: [(DesktopScreen, CGSize)] = [
      (.standard, CGSize(width: 1440, height: 900)),
      (.large, CGSize(width: 1920, height: 1080)),
    ]

    for (choice, expected) in screens {
      let (frame, desktop) = makeFrame(size: Self.phone)

      frame.screen = choice.size
      frame.layoutIfNeeded()

      let zoom = try scrollView(in: frame)
      let wholeWidth = frame.web.convert(frame.web.bounds, to: frame).width

      zoom.zoomScale = 1
      zoom.layoutIfNeeded()

      let zoomed = frame.web.convert(frame.web.bounds, to: frame)

      #expect(desktop.zoomedIn, "\(choice.title)")
      #expect(abs(zoomed.width - expected.width) < 1, "\(choice.title)")
      #expect(abs(zoomed.height - expected.height) < 1, "\(choice.title)")
      #expect(desktop.shown.width < 1, "\(choice.title)")
      #expect(desktop.shown.height < 1, "\(choice.title)")

      UIView.performWithoutAnimation { desktop.fit() }
      zoom.layoutIfNeeded()

      let refit = frame.web.convert(frame.web.bounds, to: frame)

      #expect(!desktop.zoomedIn, "\(choice.title)")
      #expect(abs(refit.width - wholeWidth) < 1, "\(choice.title)")
      #expect(abs(desktop.shown.width - 1) < 0.01, "\(choice.title)")
      #expect(abs(desktop.shown.height - 1) < 0.01, "\(choice.title)")
    }
  }

  @Test func navigatorLookPansTheZoomedScreen() throws {
    let (frame, desktop) = makeFrame(size: Self.phone)

    frame.screen = DesktopScreen.standard.size
    frame.layoutIfNeeded()

    let zoom = try scrollView(in: frame)

    zoom.zoomScale = 1
    zoom.layoutIfNeeded()

    withExtendedLifetime(frame) {
      desktop.look(at: CGPoint(x: 1, y: 1))
      #expect(desktop.shown.minX > 0.5)
      #expect(desktop.shown.minY > 0.1)
      #expect(abs(desktop.shown.maxX - 1) < 0.01)
      #expect(abs(desktop.shown.maxY - 1) < 0.01)

      desktop.look(at: .zero)
      #expect(abs(desktop.shown.minX) < 0.01)
      #expect(abs(desktop.shown.minY) < 0.01)
    }
  }

  @Test func switchingBackToPhoneFillsTheBoundsAndLeavesZoom() throws {
    let (frame, desktop) = makeFrame(size: Self.phone)

    frame.screen = DesktopScreen.large.size
    frame.layoutIfNeeded()

    let zoom = try scrollView(in: frame)

    zoom.zoomScale = 1
    #expect(desktop.zoomedIn)

    frame.screen = nil
    frame.layoutIfNeeded()

    #expect(!desktop.zoomedIn)
    #expect(frame.web.frame == frame.bounds)
    #expect(frame.web.bounds.size == Self.phone)
  }

  @Test func swipeBackStaysOffWhileZoomedAndReturnsOnFitOrLeaving() throws {
    let scene = try #require(UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }.first)
    let root = UIViewController()
    let page = UIViewController()
    let navigation = UINavigationController(rootViewController: root)
    let window = UIWindow(windowScene: scene)
    defer {
      window.isHidden = true
      window.rootViewController = nil
    }

    window.rootViewController = navigation
    window.isHidden = false
    window.layoutIfNeeded()
    navigation.view.layoutIfNeeded()

    let (frame, desktop) = makeFrame(size: page.view.bounds.size)

    frame.autoresizingMask = [.flexibleWidth, .flexibleHeight]
    frame.screen = DesktopScreen.standard.size
    page.view.addSubview(frame)
    navigation.pushViewController(page, animated: false)
    window.layoutIfNeeded()
    navigation.view.layoutIfNeeded()
    page.view.layoutIfNeeded()
    frame.layoutIfNeeded()

    try #require(frame.window != nil)

    let edgePop = try #require(navigation.interactivePopGestureRecognizer)
    let contentPop = try #require(navigation.interactiveContentPopGestureRecognizer)
    let zoom = try scrollView(in: frame)

    #expect(!desktop.zoomedIn)
    #expect(frame.web.allowsBackForwardNavigationGestures)
    #expect(edgePop.isEnabled)
    #expect(contentPop.isEnabled)

    zoom.zoomScale = 1
    #expect(desktop.zoomedIn)
    #expect(!frame.web.allowsBackForwardNavigationGestures)
    #expect(!edgePop.isEnabled)
    #expect(!contentPop.isEnabled)

    UIView.performWithoutAnimation { desktop.fit() }
    #expect(!desktop.zoomedIn)
    #expect(frame.web.allowsBackForwardNavigationGestures)
    #expect(edgePop.isEnabled)
    #expect(contentPop.isEnabled)

    zoom.zoomScale = 1
    #expect(desktop.zoomedIn)
    #expect(!frame.web.allowsBackForwardNavigationGestures)
    #expect(!edgePop.isEnabled)
    #expect(!contentPop.isEnabled)

    #expect(navigation.popViewController(animated: false) === page)
    navigation.view.layoutIfNeeded()
    window.layoutIfNeeded()

    #expect(frame.window == nil)
    #expect(frame.web.allowsBackForwardNavigationGestures)
    #expect(edgePop.isEnabled)
    #expect(contentPop.isEnabled)
  }

  private func makeFrame(size: CGSize) -> (SiteFrame, DesktopZoom) {
    let configuration = WKWebViewConfiguration()

    configuration.websiteDataStore = .nonPersistent()

    let web = WKWebView(frame: .zero, configuration: configuration)
    let desktop = DesktopZoom()
    let frame = SiteFrame(web: web, desktop: desktop)

    frame.frame = CGRect(origin: .zero, size: size)

    return (frame, desktop)
  }

  private func scrollView(in frame: SiteFrame) throws -> UIScrollView {
    try #require(frame.subviews.compactMap { $0 as? UIScrollView }.first)
  }
}
