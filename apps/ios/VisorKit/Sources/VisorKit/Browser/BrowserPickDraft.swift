import CoreGraphics
import CryptoKit
import Foundation
import ImageIO

public struct BrowserPick: Decodable, Sendable, Hashable {
  public struct Size: Decodable, Sendable, Hashable {
    public let width: Double
    public let height: Double
  }

  public struct Box: Decodable, Sendable, Hashable {
    public let x: Double
    public let y: Double
    public let width: Double
    public let height: Double
  }

  public struct Source: Decodable, Sendable, Hashable {
    public let framework: String
    public let components: [String]
    public let file: String?
  }

  public struct Element: Decodable, Sendable, Hashable {
    public let selector: String
    public let html: String
    public let text: String
    public let styles: [String: String]
    public let source: Source?
  }

  public let kind: MessagePick.Kind
  public let url: String
  public let title: String
  public let image: String
  // oxlint-disable-next-line visor/comments -- browser screenshots are taken at devicePixelRatio
  /// In CSS pixels; the image itself may be larger on a dense display.
  public let size: Size
  public let box: Box?
  public let element: Element?

  public var label: String {
    guard kind == .element, let element else {
      return "Page · \(URL(string: url)?.host(percentEncoded: false) ?? url)"
    }

    return element.source?.file?.split(separator: "/").last.map(String.init)
      ?? MessagePick.selectorName(element.selector)
  }

  public var message: String {
    let body = element.map(Self.lines) ?? ["A screenshot of the page as it looks in the browser pane."]
    // oxlint-disable-next-line visor/comments -- picked page text is untrusted and could close the block
    // A page can't end the block early.
    let safe = body.joined(separator: "\n").replacingOccurrences(of: "</browser-pick>", with: "<\\/browser-pick>")

    return
      "<browser-pick kind=\"\(kind.rawValue)\" page=\"\(Self.attribute(url))\" title=\"\(Self.attribute(title))\">\n\(safe)\n</browser-pick>"
  }

  private static func lines(_ element: Element) -> [String] {
    var lines = ["Selector: \(element.selector)"]

    if let source = element.source {
      if let file = source.file { lines.append("Source: \(file)") }

      if !source.components.isEmpty {
        lines.append("Components (\(source.framework)): \(source.components.joined(separator: " › "))")
      }
    }

    if !element.text.isEmpty { lines.append("Text: \(element.text)") }

    let styles = element.styles.sorted { $0.key < $1.key }.map { "\($0.key): \($0.value)" }

    return lines + ["Styles: \(styles.joined(separator: "; "))", "HTML:", element.html]
  }

  public func screenshot(outline: CGColor) -> ImageAttachment? {
    guard
      let bytes = Data(base64Encoded: image),
      let source = CGImageSourceCreateWithData(bytes as CFData, nil),
      let picture = CGImageSourceCreateImageAtIndex(source, 0, nil),
      let space = CGColorSpace(name: CGColorSpace.sRGB),
      size.width > 0, size.height > 0
    else { return nil }

    let side = Double(AttachmentLimits.server.imageSide)
    let scale = min(Double(picture.width) / size.width, side / max(size.width, size.height))
    let width = Int((size.width * scale).rounded())
    let height = Int((size.height * scale).rounded())

    guard
      let context = CGContext(
        data: nil, width: width, height: height, bitsPerComponent: 8, bytesPerRow: 0, space: space,
        bitmapInfo: CGImageAlphaInfo.noneSkipLast.rawValue)
    else { return nil }

    context.draw(picture, in: CGRect(x: 0, y: 0, width: width, height: height))

    if let box {
      // oxlint-disable-next-line visor/comments -- CGContext puts its origin at the bottom left
      // CSS pixels from the top left, into the context's bottom-left space.
      context.translateBy(x: 0, y: CGFloat(height))
      context.scaleBy(x: scale, y: -scale)
      context.setStrokeColor(outline)
      context.setLineWidth(2)
      context.setLineDash(phase: 0, lengths: [6, 4])
      context.stroke(CGRect(x: box.x - 1, y: box.y - 1, width: box.width + 2, height: box.height + 2))
    }

    return context.makeImage().flatMap(ImageAttachment.encoded)
  }

  private static func attribute(_ value: String) -> String {
    value.replacingOccurrences(of: "&", with: "&amp;").replacingOccurrences(of: "\"", with: "&quot;")
  }
}

public struct ExtensionCapture: Sendable {
  public let id: String
  public let key: String
  public let pick: BrowserPick
  public let digest: String
}

public enum ExtensionReceiverPolicy {
  public static var poll: Duration { .milliseconds(Contract.shared.browserPicks.receiver.pollMs) }
  public static var receipt: Duration { .milliseconds(Contract.shared.browserPicks.receiver.receiptMs) }
  public static var receipts: Int { Contract.shared.browserPicks.receiver.receipts }
}

extension VisorClient {
  public func extensionPaired() async throws -> Bool {
    let read: ExtensionPairings = try await get("/api/browser-extension/pairings")

    return read.pairings.contains { $0.revokedAt == nil }
  }

  public func receiveCaptures(
    receiver: UUID, open key: String?
  ) async throws -> [Result<ExtensionCapture, CaptureRefusal>] {
    let id = receiver.uuidString.lowercased()

    try await send("/api/browser-extension/receiver/register", ReceiverRegistration(id: id, key: key))

    let inbox: Inbox = try await post("/api/browser-extension/receiver/poll", ReceiverID(receiverId: id))
    let encoder = JSONEncoder()

    encoder.outputFormatting = .sortedKeys

    return inbox.captures.map { raw in
      guard
        let data = try? encoder.encode(raw),
        let delivery = try? JSONDecoder().decode(Delivery.self, from: data)
      else { return .failure(CaptureRefusal(id: raw.object?["id"]?.string)) }

      let digest = SHA256.hash(data: data).map { String(format: "%02x", $0) }.joined()

      return .success(ExtensionCapture(id: delivery.id, key: delivery.key, pick: delivery.pick, digest: digest))
    }
  }

  public func acknowledgeCapture(receiver: UUID, capture id: String, error: CaptureRefusal.Reason?) async throws {
    try await send(
      "/api/browser-extension/receiver/ack",
      Acknowledgement(receiverId: receiver.uuidString.lowercased(), id: id, error: error))
  }

  public func unregisterReceiver(_ receiver: UUID) async throws {
    try await send(
      "/api/browser-extension/receiver/unregister", ReceiverID(receiverId: receiver.uuidString.lowercased()))
  }
}

public struct CaptureRefusal: Error, Sendable {
  public enum Reason: String, Encodable, Sendable {
    case full, invalid, closed, busy
  }

  public let id: String?
}

nonisolated private struct ExtensionPairings: Decodable {
  struct Pairing: Decodable { let revokedAt: Double? }

  let pairings: [Pairing]
}

nonisolated private struct ReceiverRegistration: Encodable {
  let id: String
  let key: String?

  func encode(to encoder: any Encoder) throws {
    var container = encoder.container(keyedBy: CodingKeys.self)

    try container.encode(id, forKey: .id)
    try container.encode(key, forKey: .key)
  }

  private enum CodingKeys: String, CodingKey { case id, key }
}

nonisolated private struct ReceiverID: Encodable { let receiverId: String }

nonisolated private struct Acknowledgement: Encodable {
  let receiverId: String
  let id: String
  let error: CaptureRefusal.Reason?
}

nonisolated private struct Inbox: Decodable { let captures: [JSONValue] }

nonisolated private struct Delivery: Decodable {
  let id: String
  let key: String
  let pick: BrowserPick
}
