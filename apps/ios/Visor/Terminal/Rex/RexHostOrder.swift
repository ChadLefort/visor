import VisorKit

struct RexHostOrder {
  let saved: [String]

  init(_ stored: String) { saved = stored.split(separator: "\n").map(String.init) }

  static func stored(_ order: [String]) -> String { order.joined(separator: "\n") }

  func sorted<Machine>(_ machines: [Machine], id: (Machine) -> String) -> [Machine] {
    RexOrder.sorted(machines, by: saved, id: id)
  }
}
