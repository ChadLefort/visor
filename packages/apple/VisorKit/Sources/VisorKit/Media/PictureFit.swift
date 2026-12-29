import CoreGraphics
import Foundation

public struct PictureFit: Sendable, Equatable {
  public static let modalFill: CGFloat = 0.92
  public static let maxPixelUpscale: CGFloat = 2
  public static let maxZoom: CGFloat = 8
  public static let zoomStep: CGFloat = 1.25
  public static let chromeInset: CGFloat = 12
  public static let fullScreenChromeInset: CGFloat = 16
  public static let aboveImageGap: CGFloat = 10
  public static let minOverlayHeight: CGFloat = 160
  public static let minOverlaySidePadding: CGFloat = 24
  public static let chromeEdgeMargin: CGFloat = 16

  public static func fittedSize(pixels: CGSize, viewport: CGSize, fullScreen: Bool) -> CGSize {
    guard pixels.width > 0, pixels.height > 0, viewport.width > 0, viewport.height > 0 else { return .zero }

    let fill: CGFloat = fullScreen ? 1 : modalFill
    let scale = min(viewport.width * fill / pixels.width, viewport.height * fill / pixels.height, maxPixelUpscale)

    return CGSize(width: max(1, (pixels.width * scale).rounded()), height: max(1, (pixels.height * scale).rounded()))
  }

  public static func actualZoom(pixels: CGSize, fitted: CGSize, backingScale: CGFloat) -> CGFloat {
    guard pixels.width > 0, fitted.width > 0 else { return 2 }

    let scale = max(backingScale, 1)
    let physicalWidth = pixels.width / scale

    if physicalWidth > fitted.width * 1.15 { return physicalWidth / fitted.width }

    if pixels.width > fitted.width * 1.15 { return pixels.width / fitted.width }

    return 2
  }

  public static func clampedZoom(_ zoom: CGFloat, actual: CGFloat) -> CGFloat {
    let ceiling = max(maxZoom, actual * 2)

    if zoom <= 1.01 { return 1 }

    return min(max(zoom, 1), ceiling)
  }

  public static func clampedPan(_ pan: CGSize, fitted: CGSize, zoom: CGFloat, viewport: CGSize) -> CGSize {
    let scaledWidth = fitted.width * zoom
    let scaledHeight = fitted.height * zoom
    let limitX = max(0, (scaledWidth - viewport.width) / 2)
    let limitY = max(0, (scaledHeight - viewport.height) / 2)

    return CGSize(
      width: min(max(pan.width, -limitX), limitX),
      height: min(max(pan.height, -limitY), limitY))
  }

  public static func anchoredPan(
    currentPan: CGSize, currentZoom: CGFloat, nextZoom: CGFloat, anchor: CGPoint, viewport: CGSize, fitted: CGSize
  ) -> CGSize {
    let center = CGPoint(x: viewport.width / 2, y: viewport.height / 2)
    let offset = CGSize(width: anchor.x - center.x, height: anchor.y - center.y)
    let ratio = nextZoom / max(currentZoom, 0.001)
    let raw = CGSize(
      width: offset.width * (1 - ratio) + currentPan.width * ratio,
      height: offset.height * (1 - ratio) + currentPan.height * ratio)

    return clampedPan(raw, fitted: fitted, zoom: nextZoom, viewport: viewport)
  }

  public static func chromeCenter(
    imageRect: CGRect, viewport: CGSize, barSize: CGSize, fullScreen: Bool, zoomed: Bool
  ) -> CGPoint {
    let halfWidth = barSize.width / 2
    let halfHeight = barSize.height / 2
    let minX = min(viewport.width / 2, halfWidth + chromeEdgeMargin)
    let maxX = max(viewport.width / 2, viewport.width - halfWidth - chromeEdgeMargin)

    if fullScreen || zoomed {
      return CGPoint(x: viewport.width / 2, y: fullScreenChromeInset + halfHeight)
    }

    let fitsInside = imageRect.width >= barSize.width + minOverlaySidePadding && imageRect.height >= minOverlayHeight
    let clampedX = min(max(imageRect.midX, minX), maxX)

    if fitsInside {
      return CGPoint(x: clampedX, y: imageRect.minY + chromeInset + halfHeight)
    }

    let aboveY = imageRect.minY - aboveImageGap - halfHeight

    return CGPoint(x: clampedX, y: max(chromeInset + halfHeight, aboveY))
  }
}

public struct ConversationPicture: Sendable, Hashable, Identifiable {
  public enum Content: Sendable, Hashable {
    case attached(ImageAttachment)
    case served(String)
  }

  public let id: String
  public let messageID: String
  public let content: Content

  public init(id: String, messageID: String, content: Content) {
    self.id = id
    self.messageID = messageID
    self.content = content
  }

  public static func collect(from items: [TimelineItem]) -> [Self] {
    var result: [Self] = []

    for item in items {
      switch item {
      case .run(let run): result += collect(from: run.items)
      case .tool(let call):
        append(call.result?.images, messageID: call.result?.id ?? call.message.id, kind: "tool", into: &result)
      case .batch(_, let calls):
        for call in calls {
          append(call.result?.images, messageID: call.result?.id ?? call.message.id, kind: "tool", into: &result)
        }
      case .message(let message):
        collect(message, into: &result)
      }
    }

    return result
  }

  private static func collect(_ message: Message, into result: inout [Self]) {
    switch message.role {
    case .user:
      guard message.council == nil, message.shell == nil, !message.isInstructions else { return }

      if message.isReport {
        appendMarkdown(message.text, messageID: message.id, into: &result)
        append(message.images, messageID: message.id, kind: "img", into: &result)
      } else {
        let split = MessagePick.split(text: message.text, images: message.images ?? [])
        let files = UploadedFile.messageFiles(split.text)

        appendMarkdown(files.text, messageID: message.id, into: &result)
        appendServed(
          files.files.filter { $0.kind == .image }.map(\.source), messageID: message.id, kind: "file", into: &result)
        append(split.images, messageID: message.id, kind: "img", into: &result)
        append(split.picks.compactMap(\.image), messageID: message.id, kind: "pick", into: &result)
      }
    case .assistant:
      guard message.thinking == nil else { return }

      appendMarkdown(message.text, messageID: message.id, into: &result)
      append(message.images, messageID: message.id, kind: "img", into: &result)
    case .system:
      if message.error != true { appendMarkdown(message.text, messageID: message.id, into: &result) }

      append(message.images, messageID: message.id, kind: "img", into: &result)
    case .tool:
      append(message.images, messageID: message.id, kind: "tool", into: &result)
    }
  }

  private static func appendMarkdown(_ text: String, messageID: String, into result: inout [Self]) {
    guard text.contains("![") else { return }

    let sources = MarkdownBlocks.read(text).compactMap { block -> String? in
      guard case .picture(_, let source) = block else { return nil }

      return ImagePolicy.local.source(source)
    }

    appendServed(sources, messageID: messageID, kind: "md", into: &result)
  }

  private static func append(_ images: [ImageAttachment]?, messageID: String, kind: String, into result: inout [Self]) {
    guard let images, !images.isEmpty else { return }

    for (slot, image) in images.enumerated() {
      result.append(Self(id: "\(messageID):\(kind):\(slot)", messageID: messageID, content: .attached(image)))
    }
  }

  private static func appendServed(_ sources: [String], messageID: String, kind: String, into result: inout [Self]) {
    for (slot, source) in sources.enumerated() {
      result.append(Self(id: "\(messageID):\(kind):\(slot)", messageID: messageID, content: .served(source)))
    }
  }
}
