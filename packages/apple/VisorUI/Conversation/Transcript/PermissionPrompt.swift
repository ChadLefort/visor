import SwiftUI
import VisorKit

struct PermissionPrompt: View {
  let request: PermissionRequest
  let sending: Bool
  let answer: (String?) -> Void

  var body: some View {
    VStack(alignment: .leading, spacing: 6) {
      HStack(alignment: .firstTextBaseline, spacing: 8) {
        Image(systemName: "checkmark.shield").foregroundStyle(Palette.accent)
        Text(request.title).font(ChatFont.body.weight(.semibold)).foregroundStyle(Palette.text)
      }
      .padding(.horizontal, 6)
      .padding(.vertical, 4)
      .accessibilityAddTraits(.isHeader)

      ForEach(request.options) { option in
        choice(option.label) { answer(option.id) }
      }

      choice(PermissionRequest.decline) { answer(nil) }
    }
    .padding(ComposerLook.prompt)
    .composerSurface()
    .padding(ComposerLook.outer)
  }

  private func choice(_ label: String, action: @escaping () -> Void) -> some View {
    Button(action: action) {
      HStack {
        Text(label).font(ChatFont.body.weight(.medium)).foregroundStyle(Palette.text)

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
