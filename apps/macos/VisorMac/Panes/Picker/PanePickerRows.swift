import SwiftUI
import VisorKit

struct PanePickerHeading: View {
  let title: String

  var body: some View {
    Text(title)
      .font(.system(size: 11.5, weight: .semibold))
      .textCase(.uppercase)
      .tracking(0.46)
      .foregroundStyle(Palette.dim)
      .padding(.horizontal, 18)
      .accessibilityAddTraits(.isHeader)
  }
}

/// Keeps its own hover, so the pointer redraws the row it is over and not the picker.
struct PanePickerButton<Label: View>: View {
  let action: () -> Void
  @ViewBuilder let label: (Bool) -> Label
  @State private var hovered = false

  var body: some View {
    Button(action: action) { label(hovered) }
      .buttonStyle(.plain)
      .onHover { hovered = $0 }
  }
}

struct PanePickerRow: View {
  static let height = 36.0

  let entry: PanePickerEntry
  let title: AttributedString
  let lit: Bool
  @Environment(VimFocus.self) private var vimFocus

  var body: some View {
    let shape = RoundedRectangle(cornerRadius: 10, style: .continuous)

    HStack(spacing: 10) {
      PanePickerMark(mark: entry.mark, size: 15).foregroundStyle(Palette.dim)

      Text(title)
        .font(.system(size: 13.5))
        .foregroundStyle(Palette.text)
        .frame(minWidth: 80, maxWidth: .infinity, alignment: .leading)

      if let digit = entry.digit {
        Text(digit).font(.mono(10.5, weight: .medium)).foregroundStyle(Palette.dim).fixedSize()
      } else if let kind = entry.kind {
        Text(kind)
          .font(.system(size: 12.5))
          .foregroundStyle(Palette.dim)
          .truncationMode(.head)
          .layoutPriority(1)
      }
    }
    .lineLimit(1)
    .padding(.horizontal, 10)
    .frame(height: Self.height)
    .background(Palette.text.opacity(lit ? 0.06 : 0), in: shape)
    .vimFocusRing(lit && vimFocus.showsRing, in: shape)
    .contentShape(shape)
    .opacity(entry.offered ? 1 : 0.4)
    .animation(DeskMotion.hover, value: lit)
    .accessibilityElement(children: .combine)
    .accessibilityHint(entry.digit.map { "Press \($0)" } ?? "")
  }
}

struct PanePickerMark: View {
  let mark: PanePickerEntry.Mark
  let size: Double

  var body: some View {
    Group {
      switch mark {
      case .icon(let image): PaneIcon(image: image, size: size)
      case .status(let ticket): StatusIcon(ticket: ticket)
      case .project(let project): ProjectIcon(project: project, size: size)
      }
    }
    .frame(width: size, height: size)
    .accessibilityHidden(true)
  }
}

struct PaneWaiting: View {
  var reason: String?

  var body: some View {
    VStack(spacing: 10) {
      MascotMark(halo: 0).frame(width: 30, height: 30)

      VStack(spacing: 4) {
        if let reason, !reason.isEmpty {
          Text(reason).font(.system(size: 13, weight: .medium)).foregroundStyle(Palette.muted)
        }

        Text("Type to pick what goes here").font(.system(size: 13)).foregroundStyle(Palette.dim)
      }
    }
    .multilineTextAlignment(.center)
    .padding(.horizontal, 12)
    .frame(maxWidth: .infinity, maxHeight: .infinity)
    .accessibilityElement(children: .combine)
  }
}
