import CoreGraphics
import Testing

@testable import VisorKit

@Suite("Picture fit and conversation collection")
struct PictureFitTests {
  @Test("Wide screenshot fills 92% of modal width or height without clipping")
  func wideFit() {
    let pixels = CGSize(width: 2560, height: 1440)
    let small = PictureFit.fittedSize(
      pixels: pixels, viewport: CGSize(width: 1440, height: 900), fullScreen: false)
    let large = PictureFit.fittedSize(
      pixels: pixels, viewport: CGSize(width: 2560, height: 1410), fullScreen: false)

    #expect(abs(small.width - 1440 * 0.92) <= 1)
    #expect(small.height <= 900 * 0.92 + 0.5)
    #expect(abs(large.height - 1410 * 0.92) <= 1)
    #expect(large.width <= 2560 * 0.92 + 0.5)
  }

  @Test("Tall screenshot fills 92% of modal height when resolution allows")
  func tallFit() {
    let pixels = CGSize(width: 780, height: 1688)
    let fit = PictureFit.fittedSize(
      pixels: pixels, viewport: CGSize(width: 1440, height: 900), fullScreen: false)

    #expect(abs(fit.height - 900 * 0.92) <= 1)
    #expect(abs(fit.width / fit.height - pixels.width / pixels.height) < 0.01)
  }

  @Test("Small images grow to fill the window but never past twice their pixel size")
  func smallCap() {
    let phone = PictureFit.fittedSize(
      pixels: CGSize(width: 360, height: 640), viewport: CGSize(width: 1440, height: 900), fullScreen: false)
    let tiny = PictureFit.fittedSize(
      pixels: CGSize(width: 120, height: 80), viewport: CGSize(width: 2560, height: 1410), fullScreen: false)

    #expect(abs(phone.height - 900 * 0.92) <= 1)
    #expect(tiny == CGSize(width: 240, height: 160))
  }

  @Test("Full screen expands fit to 100% of the viewport")
  func fullScreenFit() {
    let pixels = CGSize(width: 2560, height: 1440)
    let fit = PictureFit.fittedSize(
      pixels: pixels, viewport: CGSize(width: 1440, height: 900), fullScreen: true)

    #expect(fit == CGSize(width: 1440, height: 810))
  }

  @Test("Actual zoom picks true 100% pixels for huge images and 2x for small ones")
  func actualZoomModes() {
    let huge = PictureFit.actualZoom(
      pixels: CGSize(width: 3840, height: 2160), fitted: CGSize(width: 1325, height: 745), backingScale: 2)
    let tiny = PictureFit.actualZoom(
      pixels: CGSize(width: 120, height: 80), fitted: CGSize(width: 120, height: 80), backingScale: 2)

    #expect(abs(huge - 1920 / 1325) < 0.01)
    #expect(tiny == 2)
  }

  @Test("Zoom anchoring preserves the clicked point and clamps pan to image bounds")
  func anchoredPanAndClamp() {
    let viewport = CGSize(width: 1000, height: 800)
    let fitted = CGSize(width: 800, height: 600)
    let pan = PictureFit.anchoredPan(
      currentPan: .zero, currentZoom: 1, nextZoom: 2, anchor: CGPoint(x: 700, y: 500), viewport: viewport,
      fitted: fitted)

    #expect(pan == CGSize(width: -200, height: -100))

    let clamped = PictureFit.clampedPan(
      CGSize(width: 500, height: -500), fitted: fitted, zoom: 2, viewport: viewport)

    #expect(clamped == CGSize(width: 300, height: -200))
  }

  @Test("Floating chrome overlays large images and sits just above tiny images")
  func chromePlacement() {
    let viewport = CGSize(width: 1440, height: 900)
    let bar = CGSize(width: 240, height: 36)
    let largeRect = CGRect(x: 58, y: 78, width: 1324, height: 744)
    let tinyRect = CGRect(x: 660, y: 410, width: 120, height: 80)

    let largeCenter = PictureFit.chromeCenter(
      imageRect: largeRect, viewport: viewport, barSize: bar, fullScreen: false, zoomed: false)
    let tinyCenter = PictureFit.chromeCenter(
      imageRect: tinyRect, viewport: viewport, barSize: bar, fullScreen: false, zoomed: false)

    #expect(largeCenter.y > largeRect.minY)
    #expect(tinyCenter.y + bar.height / 2 < tinyRect.minY)
  }

  @Test("Collects conversation images in transcript order keeping distinct messages with identical pixels")
  func collectConversationPictures() {
    let same = ImageAttachment(mimeType: "image/png", data: "iVBORw0KGgo=")
    let wide = ImageAttachment(mimeType: "image/png", data: "AAAA")
    let call = ToolCall(
      message: Message(id: "c1", role: .tool, text: "", toolName: "read", toolCallId: "t1", toolPhase: "call"),
      live: nil,
      result: Message(
        id: "r1", role: .tool, text: "", toolName: "read", toolCallId: "t1", toolPhase: "result", images: [same]))
    let user = Message(id: "u1", role: .user, text: "Look at this", images: [same, wide])
    let items: [TimelineItem] = [.tool(call), .message(user)]

    let collected = ConversationPicture.collect(from: items)

    #expect(collected.count == 3)
    #expect(collected.map(\.messageID) == ["r1", "u1", "u1"])
    #expect(Set(collected.map(\.id)).count == 3)
  }
}
