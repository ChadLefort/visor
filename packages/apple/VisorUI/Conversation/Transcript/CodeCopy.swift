import SwiftUI

extension View {
  func copiesCode(_ code: String) -> some View {
    #if os(macOS)
      modifier(CodeCopy(code: code))
    #else
      self
    #endif
  }
}

#if os(macOS)
  private struct CodeCopy: ViewModifier {
    let code: String
    @State private var hovering = false
    @State private var copied = false

    func body(content: Content) -> some View {
      content
        .overlay(alignment: .topTrailing) {
          Button {
            Clipboard.copy(code)
            copied = true
          } label: {
            Image(systemName: copied ? "checkmark" : "doc.on.doc")
              .font(.system(size: 11, weight: .semibold))
              .foregroundStyle(copied ? Palette.green : Palette.muted)
              .frame(width: 26, height: 26)
              .background(Palette.panel, in: .rect(cornerRadius: 7))
              .overlay(RoundedRectangle(cornerRadius: 7).stroke(Palette.borderSubtle))
          }
          .buttonStyle(.plain)
          .hint(copied ? "Copied" : "Copy code")
          .padding(6)
          .opacity(hovering || copied ? 1 : 0)
        }
        .onHover { inside in
          hovering = inside

          if !inside { copied = false }
        }
        .onChange(of: code) {
          copied = false
          hovering = false
        }
    }
  }
#endif
