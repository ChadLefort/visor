import SwiftUI

struct InputSheet: View {
  @Environment(\.dismiss) private var dismiss
  let title: String
  let placeholder: String
  let action: String
  let allowsEmpty: Bool
  let done: (String) -> Void
  @State private var text: String
  #if !os(macOS)
    @State private var height: CGFloat?
  #endif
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

  #if os(macOS)
    var body: some View {
      PopoverPanel {
        PopoverHeading(title)

        TextField(placeholder, text: $text)
          .boardField()
          .focused($focused)
          .onSubmit(confirm)
          .padding(.horizontal, Space.xxs)

        HStack {
          Spacer()
          Button(action, action: confirm)
            .buttonStyle(BoardButtonStyle(prominent: true))
            .disabled(!takes)
        }
        .padding(Space.xxs)
        .padding(.top, Space.xs)
      }
      .onAppear { focused = true }
    }
  #else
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
      .drawer(height.map { [.height($0)] } ?? [.medium])
      .onAppear { focused = true }
    }
  #endif

  private func confirm() {
    guard takes else { return }

    done(trimmed)
    dismiss()
  }
}
