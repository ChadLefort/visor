import SwiftUI
import VisorKit

struct PanePickerBar: View {
  let origin: PaneModel.Origin?
  let replacing: Bool
  let wide: Bool
  let open: () -> Void
  let cancel: () -> Void
  @Environment(Keyboard.self) private var keyboard
  @Environment(PaneStore.self) private var paneStore

  var body: some View {
    let keys = keyboard.preferences.keys
    let down = origin?.side.axis == .column
    let other = down ? "panes.split-right" : "panes.split-down"

    HStack(spacing: 14) {
      if replacing {
        HStack(spacing: 6) {
          Image(systemName: "arrow.left.arrow.right")
            .font(.system(size: 14))
            .foregroundStyle(Palette.accent)
            .accessibilityHidden(true)

          Text("Change content")
        }
        .fixedSize()
      } else if origin != nil {
        HStack(spacing: 6) {
          Image(systemName: down ? "rectangle.split.1x2" : "rectangle.split.2x1")
            .font(.system(size: 14))
            .foregroundStyle(Palette.accent)
            .accessibilityHidden(true)

          Text(down ? "Split down" : "Split right")
        }
        .fixedSize()
      }

      Spacer(minLength: 8)

      PaneKeyHint(title: "Open in pane", caps: KeyChord.plain("Enter").caps, run: open)

      if replacing {
        PaneKeyHint(title: "Cancel", caps: KeyChord.plain("Escape").caps, run: cancel)
      } else if origin != nil {
        if wide, let chord = keys.sequences(other).first(where: { $0.count == 1 })?.first {
          PaneKeyHint(title: down ? "Split right" : "Split down", caps: chord.caps) {
            paneStore.split(down ? .right : .down)
          }
        }

        PaneKeyHint(title: "Cancel", caps: KeyChord.plain("Escape").caps, run: cancel)
      }
    }
    .font(.system(size: 12.5))
    .foregroundStyle(Palette.muted)
    .lineLimit(1)
    .padding(.horizontal, 14)
    .frame(height: 44)
    .overlay(alignment: .top) { Palette.text.opacity(0.07).frame(height: 1) }
  }
}

extension KeyChord {
  static func plain(_ key: String) -> KeyChord { KeyChord(mod: false, ctrl: false, alt: false, shift: false, key: key) }

  var caps: [String] {
    let label = macLabel
    let held = label.prefix { "⌃⌥⇧⌘".contains($0) }

    return held.map { String($0) } + [String(label.dropFirst(held.count))]
  }
}

private struct PaneKeyHint: View {
  let title: String
  let caps: [String]
  let run: () -> Void
  @State private var hovered = false

  var body: some View {
    Button(action: run) {
      HStack(spacing: 6) {
        Text(title).foregroundStyle(hovered ? Palette.text : Palette.muted)

        ForEach(caps, id: \.self) { PaneKeyCap(text: $0, tint: hovered ? Palette.text : Palette.muted) }
      }
      .contentShape(.rect)
    }
    .buttonStyle(.plain)
    .fixedSize()
    .onHover { hovered = $0 }
    .animation(DeskMotion.hover, value: hovered)
    .accessibilityLabel("\(title), \(caps.joined())")
  }
}

struct PaneKeyCap: View {
  let text: String
  var tint = Palette.muted

  var body: some View {
    let shape = RoundedRectangle(cornerRadius: 5, style: .continuous)

    Text(text)
      .font(.system(size: 11, weight: .medium))
      .foregroundStyle(tint)
      .padding(.horizontal, 5)
      .frame(minWidth: 20, minHeight: 20)
      .background(Palette.text.opacity(0.08), in: shape)
      .overlay { shape.strokeBorder(Palette.text.opacity(0.1)) }
  }
}
