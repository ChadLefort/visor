import SwiftUI
import VisorKit

enum PanePick: String, CaseIterable, Identifiable {
  case chat, terminal, work, todos, calendar, jira, code, sites, device, github, servers

  var id: String { rawValue }

  var place: Place? { Place(rawValue: rawValue) }

  var title: String {
    switch self {
    case .chat: "New chat"
    case .terminal: "Terminal"
    case .device: "Simulator"
    default: place?.title ?? ""
    }
  }

  var icon: Image {
    switch self {
    case .chat: Image(systemName: "bubble.left")
    case .terminal: Image(systemName: "terminal")
    case .device: Image(systemName: "iphone")
    default: place?.paneIcon ?? Image(systemName: "questionmark")
    }
  }

  var digit: String? {
    guard let at = Self.allCases.firstIndex(of: self), at < 10 else { return nil }

    return "\((at + 1) % 10)"
  }
}

struct PanePlaceGrid: View {
  static let columns = 5

  let entries: [PanePickerEntry]
  let selected: String?
  @Binding var hovered: String?
  let open: (PanePickerEntry) -> Void

  var body: some View {
    LazyVGrid(columns: Array(repeating: GridItem(.flexible(), spacing: 8), count: Self.columns), spacing: 8) {
      ForEach(entries) { entry in
        Button {
          open(entry)
        } label: {
          PanePlaceTile(entry: entry, selected: entry.id == selected, hovered: entry.id == hovered)
        }
        .buttonStyle(.plain)
        .disabled(!entry.offered)
        .onHover { hovered = $0 ? entry.id : hovered == entry.id ? nil : hovered }
        .id(entry.id)
      }
    }
  }
}

private struct PanePlaceTile: View {
  let entry: PanePickerEntry
  let selected: Bool
  let hovered: Bool

  var body: some View {
    let shape = RoundedRectangle(cornerRadius: 12, style: .continuous)

    VStack(spacing: 8) {
      PanePickerMark(mark: entry.mark, size: 20).foregroundStyle(selected ? Palette.accent : Palette.muted)

      Text(entry.title).font(.system(size: 12.5, weight: .medium)).foregroundStyle(Palette.text).lineLimit(1)
    }
    .frame(maxWidth: .infinity)
    .frame(height: 74)
    .background(fill, in: shape)
    .overlay { shape.strokeBorder(selected ? Palette.accent.opacity(0.6) : Palette.text.opacity(0.07)) }
    .overlay(alignment: .topTrailing) {
      if let digit = entry.digit {
        Text(digit)
          .font(.mono(10.5, weight: .medium))
          .foregroundStyle(Palette.dim)
          .padding(.top, 6)
          .padding(.trailing, 7)
      }
    }
    .contentShape(shape)
    .opacity(entry.offered ? 1 : 0.4)
    .animation(DeskMotion.hover, value: selected)
    .animation(DeskMotion.hover, value: hovered)
    .accessibilityElement(children: .combine)
    .accessibilityAddTraits(selected ? .isSelected : [])
    .accessibilityHint(entry.digit.map { "Press \($0)" } ?? "")
  }

  private var fill: Color {
    if selected { return Palette.accent.opacity(0.12) }

    return Palette.text.opacity(hovered && entry.offered ? 0.06 : 0.03)
  }
}
