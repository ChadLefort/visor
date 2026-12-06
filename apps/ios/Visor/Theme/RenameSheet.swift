import SwiftUI

struct RenameSheet: View {
  @Environment(\.dismiss) private var dismiss
  let title: String
  let placeholder: String
  let whenEmpty: String?
  let rename: (String) -> Void
  @State private var name: String
  @State private var height: CGFloat?
  @FocusState private var focused: Bool

  init(
    _ title: String, name: String, placeholder: String, whenEmpty: String? = nil,
    rename: @escaping (String) -> Void
  ) {
    self.title = title
    self.placeholder = placeholder
    self.whenEmpty = whenEmpty
    self.rename = rename
    _name = State(initialValue: name)
  }

  private var trimmed: String { name.trimmingCharacters(in: .whitespaces) }

  private var takes: Bool { whenEmpty != nil || !trimmed.isEmpty }

  var body: some View {
    VStack(spacing: 20) {
      HStack {
        Button("Cancel", systemImage: "xmark") { dismiss() }
          .buttonStyle(.glass)

        Spacer()
        Text(title).font(.headline).foregroundStyle(Palette.text)
        Spacer()

        Button("Rename", systemImage: "checkmark", action: confirm)
          .buttonStyle(.glassProminent)
          .tint(Palette.accent)
          .disabled(!takes)
      }
      .labelStyle(.iconOnly)
      .buttonBorderShape(.circle)
      .controlSize(.large)

      VStack(alignment: .leading, spacing: 12) {
        TextField(placeholder, text: $name)
          .focused($focused)
          .submitLabel(.done)
          .onSubmit(confirm)

        if let whenEmpty {
          Divider().overlay(Palette.border)
          Text(whenEmpty).font(.footnote).foregroundStyle(Palette.muted)
        }
      }
      .padding(16)
      .background(Palette.panel, in: .rect(cornerRadius: 18))
    }
    .padding(20)
    .onGeometryChange(for: CGFloat.self) {
      $0.size.height
    } action: {
      height = $0
    }
    .presentationDetents(height.map { [.height($0)] } ?? [.medium])
    .onAppear { focused = true }
  }

  private func confirm() {
    guard takes else { return }

    rename(trimmed)
    dismiss()
  }
}
