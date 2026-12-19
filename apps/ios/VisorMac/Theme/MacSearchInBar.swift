import SwiftUI

struct SearchInBar<Field: View>: ViewModifier {
  @Binding var text: String
  let enabled: Bool
  let field: () -> Field

  func body(content: Content) -> some View {
    content.pinnedBar(.top) {
      if enabled { field().frame(maxWidth: 480, alignment: .leading).frame(maxWidth: .infinity, alignment: .leading) }
    }
  }
}
