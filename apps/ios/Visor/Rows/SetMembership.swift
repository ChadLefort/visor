import SwiftUI

extension Binding {
  func contains<Member: Hashable & Sendable>(_ member: Member) -> Binding<Bool> where Value == Set<Member> {
    Binding<Bool>(
      get: { wrappedValue.contains(member) },
      set: { on in
        if on { wrappedValue.insert(member) } else { wrappedValue.remove(member) }
      })
  }
}
