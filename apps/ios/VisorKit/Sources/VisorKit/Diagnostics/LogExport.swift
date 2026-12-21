import Foundation
import OSLog

public struct LogEntry: Sendable, Equatable {
  public enum Level: String, Sendable, Equatable {
    case debug = "DEBUG"
    case info = "INFO"
    case notice = "NOTICE"
    case error = "ERROR"
    case fault = "FAULT"

    init(_ level: OSLogEntryLog.Level) {
      switch level {
      case .debug: self = .debug
      case .info: self = .info
      case .notice: self = .notice
      case .error: self = .error
      case .fault: self = .fault
      default: self = .info
      }
    }
  }

  public let date: Date
  public let subsystem: String
  public let category: String
  public let level: Level
  public let message: String

  public init(date: Date, subsystem: String, category: String, level: Level, message: String) {
    self.date = date
    self.subsystem = subsystem
    self.category = category
    self.level = level
    self.message = message
  }
}

public enum LogExport {
  public static let defaultMinutes = 30

  public static func filter(_ entries: [LogEntry], subsystem: String = Log.subsystem) -> [LogEntry] {
    entries.filter { $0.subsystem == subsystem }
  }

  public static func format(
    _ entries: [LogEntry],
    subsystem: String = Log.subsystem,
    minutes: Int = defaultMinutes,
    metadata: [String: String] = [:]
  ) -> String {
    let kept = filter(entries, subsystem: subsystem)
    let iso = ISO8601DateFormatter()

    iso.formatOptions = [.withInternetDateTime, .withFractionalSeconds]

    var lines: [String] = [
      "Visor Diagnostics",
      "Subsystem: \(subsystem)",
      "Window: last \(minutes) minutes",
      "Entries: \(kept.count)",
    ]

    for key in metadata.keys.sorted() {
      if let value = metadata[key], !value.isEmpty { lines.append("\(key): \(value)") }
    }

    lines.append("")

    for entry in kept {
      let time = iso.string(from: entry.date)

      lines.append("[\(time)] [\(entry.level.rawValue)] [\(entry.category)] \(entry.message)")
    }

    return lines.joined(separator: "\n") + "\n"
  }

  public static func collect(minutes: Int = defaultMinutes, subsystem: String = Log.subsystem) throws -> String {
    let store = try OSLogStore(scope: .currentProcessIdentifier)
    let since = Date.now.addingTimeInterval(-Double(max(minutes, 1)) * 60)
    let position = store.position(date: since)
    let raw = try store.getEntries(at: position)

    var entries: [LogEntry] = []

    for case let item as OSLogEntryLog in raw where item.subsystem == subsystem {
      entries.append(
        LogEntry(
          date: item.date,
          subsystem: item.subsystem,
          category: item.category,
          level: LogEntry.Level(item.level),
          message: item.composedMessage
        )
      )
    }

    return format(entries, subsystem: subsystem, minutes: minutes, metadata: runtimeMetadata())
  }

  public static func writeFile(minutes: Int = defaultMinutes, subsystem: String = Log.subsystem) throws -> URL {
    let text = try collect(minutes: minutes, subsystem: subsystem)
    let stamp = fileTimestamp(Date.now)
    let url = FileManager.default.temporaryDirectory.appendingPathComponent("visor-diagnostics-\(stamp).txt")

    try Data(text.utf8).write(to: url, options: .atomic)

    return url
  }

  private static func runtimeMetadata() -> [String: String] {
    var info: [String: String] = [
      "OS": ProcessInfo.processInfo.operatingSystemVersionString
    ]

    if let version = Bundle.main.object(forInfoDictionaryKey: "CFBundleShortVersionString") as? String {
      let build = Bundle.main.object(forInfoDictionaryKey: "CFBundleVersion") as? String

      info["App"] = build.map { "\(version) (\($0))" } ?? version
    }

    return info
  }

  private static func fileTimestamp(_ date: Date) -> String {
    let formatter = DateFormatter()

    formatter.locale = Locale(identifier: "en_US_POSIX")
    formatter.timeZone = TimeZone(secondsFromGMT: 0)
    formatter.dateFormat = "yyyyMMdd-HHmmss"

    return formatter.string(from: date)
  }
}
