import SwiftUI
import VisorKit

struct PickChips: View {
  let conversation: String
  private let picks = PendingPicks.shared
  @State private var marking: PendingPicks.Item?

  var body: some View {
    let items = picks.items(conversation)

    if !items.isEmpty {
      ScrollView(.horizontal) {
        HStack(spacing: Space.xs) {
          ForEach(items) { item in
            PickChip(item: item) {
              marking = item
            } remove: {
              withAnimation(.snappy) { picks.remove(item.id, from: conversation) }
            }
          }
        }
        .padding(.vertical, 2)
      }
      .scrollIndicators(.hidden)
      .accessibilityElement(children: .contain)
      .accessibilityLabel("Picked from the browser")
      .coversScreen(item: $marking) { item in
        ImageMarkupView(attachment: item.image) { picks.mark(item.id, in: conversation, as: $0) }
      }
    }
  }
}

private struct PickChip: View {
  let item: PendingPicks.Item
  let open: () -> Void
  let remove: () -> Void
  @State private var hovering = false

  var body: some View {
    let label = item.pick.label

    HStack(spacing: 0) {
      Button(action: open) {
        HStack(spacing: Space.xs) {
          thumbnail

          Text(label)
            .font(item.pick.kind == .element ? .mono(12) : .system(size: 12, weight: .medium))
            .foregroundStyle(Palette.text)
            .lineLimit(1)
            .truncationMode(.middle)

          if item.marked {
            Image(systemName: "pencil.tip").font(.system(size: 11, weight: .semibold)).foregroundStyle(Palette.red)
              .accessibilityLabel("Marked up")
          }
        }
        .padding(.leading, Space.xxs)
        .padding(.trailing, Space.xs)
        .frame(maxWidth: 260, alignment: .leading)
        .contentShape(.capsule)
      }
      .buttonStyle(.plain)
      .help("Mark up \(label)")
      .accessibilityLabel("Mark up \(label)")

      Button(action: remove) {
        Image(systemName: "xmark").font(.system(size: 10, weight: .bold)).foregroundStyle(Palette.muted)
          .frame(width: 24, height: 24)
          .contentShape(.circle)
      }
      .buttonStyle(.plain)
      .help("Remove \(label)")
      .accessibilityLabel("Remove \(label)")
      .padding(.trailing, Space.xxs)
    }
    .frame(height: 36)
    .controlGlass(in: .capsule, tint: hovering ? Palette.text.opacity(0.08) : nil)
    .onHover { hovering = $0 }
    .itemActions {
      Button("Mark Up…", systemImage: "pencil.tip.crop.circle", action: open)
      Button("Remove", systemImage: "xmark", role: .destructive, action: remove)
    }
  }

  @ViewBuilder private var thumbnail: some View {
    if let data = item.image.bytes, let image = PlatformImage(data: data) {
      Image(platform: image).resizable().scaledToFill()
        .frame(width: 40, height: 28)
        .clipShape(.rect(cornerRadius: 6))
    } else {
      Image(systemName: "display").font(.system(size: 12)).foregroundStyle(Palette.dim).frame(width: 40, height: 28)
    }
  }
}
