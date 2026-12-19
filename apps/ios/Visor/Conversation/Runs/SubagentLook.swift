import SwiftUI
import VisorKit

enum SubagentLook {
  static let side: CGFloat = 16
  static let top: CGFloat = 12
  static let gap: CGFloat = 16
}

struct SubagentTask: View {
  let assignment: String
  @Binding var expanded: Bool

  var body: some View {
    DisclosureGroup(isExpanded: $expanded) {
      MarkdownText(text: assignment)
        .padding(.top, 6)
    } label: {
      Text("Assignment")
        .font(.footnote.weight(.semibold))
        .foregroundStyle(Palette.muted)
    }
    .tint(Palette.muted)
    .padding(14)
    .frame(maxWidth: .infinity, alignment: .leading)
    .background(Palette.panelDark, in: .rect(cornerRadius: 14))
  }
}

struct SubagentReplyField: View {
  let prompt: String
  @Binding var text: String
  let sending: Bool
  let error: String?
  let send: () async -> Void

  var body: some View {
    VStack(alignment: .leading, spacing: 6) {
      if let error {
        Text(error)
          .font(.caption)
          .foregroundStyle(Palette.red)
          .padding(.horizontal, 8)
      }

      HStack {
        TextField(prompt, text: $text)
          .textFieldStyle(.plain)
          .padding(.horizontal, 16)
          .padding(.vertical, 12)
          .glassEffect(Palette.glass.interactive(), in: .capsule)
          .disabled(sending)
        Button("Send", systemImage: "arrow.up") {
          Task { await send() }
        }
        .labelStyle(.iconOnly)
        .buttonStyle(.glassProminent)
        .foregroundStyle(Palette.onAccent)
        .buttonBorderShape(.circle)
        .disabled(sending || text.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty)
      }
    }
    .padding(.horizontal, 16)
  }
}
