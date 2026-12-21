import SwiftUI

struct Folded: RawRepresentable {
  var ids: Set<String>

  init() { ids = [] }

  init(rawValue: String) { ids = Set(rawValue.split(separator: "\n").map(String.init)) }

  var rawValue: String { ids.sorted().joined(separator: "\n") }
}

extension Binding where Value == Folded {
  func open(_ id: String) -> Binding<Bool> {
    Binding<Bool> {
      !wrappedValue.ids.contains(id)
    } set: { open in
      if open { wrappedValue.ids.remove(id) } else { wrappedValue.ids.insert(id) }
    }
  }
}
