import Foundation

public struct ServerSentEvent: Sendable, Equatable {
  public let event: String
  public let data: String

  public init(event: String, data: String) {
    self.event = event
    self.data = data
  }
}

public enum StreamEvent: String, Sendable, CaseIterable {
  case dashboard, snapshot, patch, ping, change, data, exit, resize, needs, status, sessions, foreground, notice
  case terminalHarness = "terminal-harness"
}

extension ServerSentEvent {
  public var kind: StreamEvent? { StreamEvent(rawValue: event) }
}

public struct ServerSentEventParser: Sendable {
  private var line: [UInt8] = []
  private var lastWasCR = false
  private var event = ""
  private var data: [String] = []
  private var hasData = false

  public init() {}

  public mutating func feed(_ bytes: Data) -> [ServerSentEvent] {
    var events: [ServerSentEvent] = []

    bytes.withUnsafeBytes { raw in
      let buffer = raw.bindMemory(to: UInt8.self)
      var index = buffer.startIndex

      while index < buffer.endIndex {
        let byte = buffer[index]

        if byte == 0x0A, lastWasCR {
          lastWasCR = false
          index = buffer.index(after: index)

          continue
        }

        if byte == 0x0A || byte == 0x0D {
          lastWasCR = byte == 0x0D

          if let event = endLine() { events.append(event) }

          index = buffer.index(after: index)

          continue
        }

        lastWasCR = false

        var end = buffer.index(after: index)

        while end < buffer.endIndex && buffer[end] != 0x0A && buffer[end] != 0x0D {
          end = buffer.index(after: end)
        }

        line.append(contentsOf: buffer[index..<end])
        index = end
      }
    }

    return events
  }

  public mutating func feed<Bytes: Sequence>(_ bytes: Bytes) -> [ServerSentEvent]
  where Bytes.Element == UInt8 {
    if let data = bytes as? Data { return feed(data) }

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
