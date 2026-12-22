import SwiftUI

extension Binding {
  func presents<Item: Identifiable & Sendable>(_ item: Item) -> Binding<Bool> where Value == Item? {
    Binding<Bool>(
      get: { wrappedValue?.id == item.id },
      set: { shown in
        if !shown, wrappedValue?.id == item.id { wrappedValue = nil }
      })
  }
}
