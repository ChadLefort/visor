import SwiftUI

struct Folded: RawRepresentable {
  var ids: Set<String>

  init() { ids = [] }

  init(rawValue: String) { ids = Set(rawValue.split(separator: "\n").map(String.init)) }

  var rawValue: String { ids.sorted().joined(separator: "\n") }

  // oxlint-disable-next-line visor/comments -- SwiftUI finds two bindings made from a key path equal, and never two made from closures
  /// Whether a group is open, as a subscript so a header handed its binding isn't built again when nothing changed.
  subscript(open id: String) -> Bool {
    get { !ids.contains(id) }
    set { if newValue { ids.remove(id) } else { ids.insert(id) } }
  }
}
