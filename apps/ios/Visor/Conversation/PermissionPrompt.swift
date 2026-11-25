import SwiftUI
import VisorKit

/// What the chat's agent asks before it goes on, with the answers it offers and a way to decline.
/// It takes the composer's place until the owner answers.
struct PermissionPrompt: View {
  let request: PermissionRequest
  /// Whether an answer is on its way, which holds the rest until it's sent or comes back.
  let sending: Bool
  let answer: (String?) -> Void

  var body: some View {
    VStack(alignment: .leading, spacing: 6) {
      HStack(alignment: .firstTextBaseline, spacing: 8) {
        Image(systemName: "checkmark.shield").foregroundStyle(Palette.accent)
        Text(request.title).font(.body.weight(.semibold)).foregroundStyle(Palette.text)
      }
      .padding(.horizontal, 6)
      .padding(.vertical, 4)
      .accessibilityAddTraits(.isHeader)

      ForEach(request.options) { option in
        choice(option.label) { answer(option.id) }
      }

      choice(PermissionRequest.decline) { answer(nil) }
    }
    .padding(10)
    .composerSurface()
    .padding(.horizontal, 12)
    .padding(.bottom, 6)
  }

  private func choice(_ label: String, action: @escaping () -> Void) -> some View {
    Button(action: action) {
      HStack {
        Text(label).font(.body.weight(.medium)).foregroundStyle(Palette.text)

        Spacer(minLength: 0)
      }
      .padding(.horizontal, 12)
      .padding(.vertical, 8)
      .frame(minHeight: 48)
      .row()
      .contentShape(.rect)
    }
    .buttonStyle(.plain)
    .disabled(sending)
    .opacity(sending ? 0.6 : 1)
  }
}
