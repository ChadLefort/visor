import Foundation

public enum ServerRanges {
  public static var all: [String] { Contract.shared.serverRanges }
  public static var overview: [String] { Contract.shared.serverOverviewRanges }

  public static func label(_ range: String) -> String {
    Contract.shared.beszel.rangeLabels[range] ?? range
  }

  public static func span(_ range: String) -> String {
    Contract.shared.beszel.rangeSpans[range] ?? range
  }

  public static func isShort(_ range: String) -> Bool {
    range == "1h" || range == "12h" || range == "24h"
  }
}
