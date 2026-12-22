import SwiftUI

struct SearchInBar<Field: View>: ViewModifier {
  let enabled: Bool
  let field: () -> Field

  init(text _: Binding<String>, enabled: Bool, field: @escaping () -> Field) {
    self.enabled = enabled
    self.field = field
  }

  func body(content: Content) -> some View {
    content.pinnedBar(.top) {
      if enabled { field().frame(maxWidth: 480, alignment: .leading).frame(maxWidth: .infinity, alignment: .leading) }
    }
  }
}
