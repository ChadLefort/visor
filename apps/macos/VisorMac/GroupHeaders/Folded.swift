import SwiftUI

struct Folded: RawRepresentable {
  var ids: Set<String>

  init() { ids = [] }

  init(rawValue: String) { ids = Set(rawValue.split(separator: "\n").map(String.init)) }

  var rawValue: String { ids.sorted().joined(separator: "\n") }

  // oxlint-disable-next-line visor/comments -- SwiftUI finds bindings made from a key path equal, never ones made from closures, so a header handed this isn't rebuilt for nothing
  subscript(open id: String) -> Bool {
    get { !ids.contains(id) }
    set { if newValue { ids.remove(id) } else { ids.insert(id) } }
  }
}
