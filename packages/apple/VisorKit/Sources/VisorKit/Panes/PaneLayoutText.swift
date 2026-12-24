import Foundation

public struct PaneLayoutText: Equatable, Sendable {
  public let root: PaneNode
  public let leaves: [PaneID: String]
  public let focused: PaneID?

  public init?(_ text: String) {
    var parser = Parser(text: Array(text.filter { !$0.isWhitespace }))

    guard let (node, _) = parser.child(), parser.at == parser.text.count else { return nil }

    root = node.normalized()
    leaves = parser.leaves
    focused = parser.focused
  }

  /// Each tab's layout, with nothing for a tab that names none.
  public static func tabs(_ text: String) -> [PaneLayoutText?] {
    text.split(separator: ";", omittingEmptySubsequences: false).map { PaneLayoutText(String($0)) }
  }

  private struct Parser {
    let text: [Character]
    var at = 0
    var leaves: [PaneID: String] = [:]
    var focused: PaneID?

    mutating func child() -> (PaneNode, Double?)? {
      guard let node = split() ?? leaf() else { return nil }

      return (node, share())
    }

    private mutating func split() -> PaneNode? {
      let axis: PaneAxis

      if take("row(") { axis = .row } else if take("column(") { axis = .column } else { return nil }

      var children: [PaneNode] = []
      var shares: [Double?] = []

      repeat {
        guard let (node, share) = child() else { return nil }

        children.append(node)
        shares.append(share)
      } while take(",")

      guard take(")") else { return nil }

      let given = shares.compactMap(\.self).reduce(0, +)
      let unset = shares.count(where: { $0 == nil })
      let rest = unset > 0 ? max(1 - given, 0.05 * Double(unset)) / Double(unset) : 0

      return .split(axis: axis, children: children, shares: shares.map { $0 ?? rest })
    }

    private mutating func leaf() -> PaneNode? {
      let start = at

      while at < text.count, !",()@*".contains(text[at]) { at += 1 }

      guard at > start else { return nil }

      let pane = PaneID()

      leaves[pane] = String(text[start..<at])

      if take("*") { focused = pane }

      return .leaf(pane)
    }

    private mutating func share() -> Double? {
      guard take("@") else { return nil }

      let start = at

      while at < text.count, text[at].isNumber || text[at] == "." { at += 1 }

      return Double(String(text[start..<at])).flatMap { $0 > 0 ? $0 : nil }
    }

    private mutating func take(_ word: String) -> Bool {
      guard text[at...].starts(with: word) else { return false }

      at += word.count

      return true
    }
  }
}
