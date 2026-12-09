import Foundation

// oxlint-disable-next-line visor/comments -- ported from the shared TypeScript rule
/// A Beszel system's status line and meter tone, ported from `packages/shared/src/integrations/beszel-format.ts`.
public enum ServerText {
  public enum Tone: String, Sendable {
    case normal, warning, danger
  }

  struct Rules: Decodable, Sendable {
    let warnPercent: Double
    let fullPercent: Double
    let statusText: [String: String]
  }

  public static func status(_ status: ServerStatus, uptime: Double?) -> String {
    if status == .up, let uptime { return self.uptime(uptime) }

    return Contract.shared.beszel.statusText[status.rawValue] ?? status.rawValue.capitalized
  }

  static func uptime(_ seconds: Double) -> String {
    let (count, unit) =
      seconds >= 86_400
      ? (Int(seconds / 86_400), "day")
      : seconds >= 3600 ? (Int(seconds / 3600), "hour") : (max(1, Int(seconds / 60)), "minute")

    return "Up \(count) \(unit)\(count == 1 ? "" : "s")"
  }

  public static func tone(_ percent: Double) -> Tone {
    let rules = Contract.shared.beszel

    if percent >= rules.fullPercent { return .danger }

    return percent >= rules.warnPercent ? .warning : .normal
  }
}
