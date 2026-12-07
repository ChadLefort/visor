import SwiftUI

struct InputSheet: View {
  @Environment(\.dismiss) private var dismiss
  let title: String
  let placeholder: String
  let action: String
  let allowsEmpty: Bool
  let done: (String) -> Void
  @State private var text: String
  @State private var height: CGFloat?
  @FocusState private var focused: Bool

  init(
    _ title: String, text: String = "", placeholder: String, action: String = "Rename", allowsEmpty: Bool = false,
    done: @escaping (String) -> Void
  ) {
    self.title = title
    self.placeholder = placeholder
    self.action = action
    self.allowsEmpty = allowsEmpty
    self.done = done
    _text = State(initialValue: text)
  }

  private var trimmed: String { text.trimmingCharacters(in: .whitespaces) }

  private var takes: Bool { allowsEmpty || !trimmed.isEmpty }

  var body: some View {
    VStack(spacing: 20) {
      HStack {
        Button("Cancel", systemImage: "xmark") { dismiss() }
          .buttonStyle(.glass)

        Spacer()
        Text(title).font(.headline).foregroundStyle(Palette.text)
        Spacer()

        Button(action, systemImage: "checkmark", action: confirm)
          .buttonStyle(.glassProminent)
          .tint(Palette.accent)
          .disabled(!takes)
      }
      .labelStyle(.iconOnly)
      .buttonBorderShape(.circle)
      .controlSize(.large)

      TextField(placeholder, text: $text)
        .focused($focused)
        .submitLabel(.done)
        .onSubmit(confirm)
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

    done(trimmed)
    dismiss()
  }
}
