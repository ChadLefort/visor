import SwiftUI
import VisorKit

struct RunFolds: RawRepresentable {
  private var chosen: [String: Bool] = [:]

  init() {}

  init(rawValue: String) {
    for line in rawValue.split(separator: "\n") { chosen[String(line.dropFirst())] = line.first == "+" }
  }

  var rawValue: String {
    chosen.map { "\($0.value ? "+" : "-")\($0.key)" }.sorted().joined(separator: "\n")
  }

  subscript(key: String) -> Bool? {
    get { chosen[key] }
    set { chosen[key] = newValue }
  }
}
