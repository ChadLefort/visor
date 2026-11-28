import Foundation

/// One server-sent event: its name, "message" when it had none, and its data.
public struct ServerSentEvent: Sendable, Equatable {
  public let event: String
  public let data: String

  public init(event: String, data: String) {
    self.event = event
    self.data = data
  }
}

/// The events the app reads from Visor's streams, named as the server names them.
public enum StreamEvent: String, Sendable, CaseIterable {
  case dashboard, snapshot, patch, ping, data, exit, resize, needs, status, program
}

extension ServerSentEvent {
  public var kind: StreamEvent? { StreamEvent(rawValue: event) }
}

/// Reads the `text/event-stream` format a chunk of bytes at a time. Lines end in LF, CR or CRLF.
public struct ServerSentEventParser: Sendable {
  private var line: [UInt8] = []
  private var lastWasCR = false
  private var event = ""
  private var data: [String] = []
  private var hasData = false

  public init() {}

  /// The events the bytes complete, in order.
  public mutating func feed<Bytes: Sequence>(_ bytes: Bytes) -> [ServerSentEvent]
  where Bytes.Element == UInt8 {
    var events: [ServerSentEvent] = []

    for byte in bytes {
      if byte == 0x0A, lastWasCR {
        lastWasCR = false

        continue
      }

      lastWasCR = byte == 0x0D

      if byte == 0x0A || byte == 0x0D {
        if let event = endLine() { events.append(event) }
      } else {
        line.append(byte)
      }
    }

    return events
  }

  private mutating func endLine() -> ServerSentEvent? {
    let text = String(decoding: line, as: UTF8.self)

    line.removeAll(keepingCapacity: true)

    if text.isEmpty { return dispatch() }

    if text.hasPrefix(":") { return nil }

    let field: Substring
    var value: Substring

    if let colon = text.firstIndex(of: ":") {
      field = text[..<colon]
      value = text[text.index(after: colon)...]

      if value.hasPrefix(" ") { value = value.dropFirst() }
    } else {
      field = text[...]
      value = ""
    }

    switch field {
    case "event": event = String(value)
    case "data":
      data.append(String(value))
      hasData = true
    default: break
    }

    return nil
  }

  private mutating func dispatch() -> ServerSentEvent? {
    defer {
      event = ""
      data = []
      hasData = false
    }

    guard hasData else { return nil }

    return ServerSentEvent(event: event.isEmpty ? "message" : event, data: data.joined(separator: "\n"))
  }
}
