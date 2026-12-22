import SwiftUI
import VisorKit

struct LinkedConversationBanner: View {
  let conversation: String
  let pane: PaneID
  let kind: String
  @Environment(PaneStore.self) private var store

  var body: some View {
    let state = store.conversationState(for: conversation)

    if let notice = state.notice {
      HStack(spacing: Space.sm) {
        Image(systemName: "link.badge.plus")
          .font(.system(size: 12))
          .foregroundStyle(Palette.yellow)

        Text("\(notice). Detach to keep as an ordinary \(kind) pane.")
          .font(.system(size: 12))
          .foregroundStyle(Palette.text)
          .lineLimit(1)
          .truncationMode(.tail)

        Spacer(minLength: 0)

        Button("Detach") { store.detachLinkedConversation(in: pane) }
          .buttonStyle(.plain)
          .font(.system(size: 12, weight: .medium))
          .foregroundStyle(Palette.accent)

        Button("Close") { store.close(pane) }
          .buttonStyle(.plain)
          .font(.system(size: 12, weight: .medium))
          .foregroundStyle(Palette.muted)
      }
      .padding(.horizontal, Space.md)
      .padding(.vertical, Space.xs)
      .background(Palette.yellow.opacity(0.1))
      .overlay(alignment: .bottom) { Divider().overlay(Palette.borderSubtle) }
    }
  }
}
