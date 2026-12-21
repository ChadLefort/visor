import SwiftUI

extension View {
  /// Draws this view as a loading placeholder, as the web's skeletons do: the screen's own rows and
  /// cards with sample content redacted into bones, breathing in a wave down the screen. `wave` is its
  /// place in that wave. It shows after a beat, so a quick load never flashes, holds still with Reduce
  /// Motion, and takes no taps. VoiceOver reads only `label`, so give it to one ghost on a screen.
  func ghost(_ wave: Int = 0, label: String? = nil) -> some View {
    modifier(Ghost(wave: wave, label: label))
  }

  func ghostRow(_ index: Int, label: String) -> some View {
    ghost(index, label: index == 0 ? label : nil)
  }
}

struct GhostRows: View {
  let label: String
  var count = 4
  var offset = 0

  var body: some View {
    ForEach(offset..<offset + count, id: \.self) { index in
      GhostLines(index: index)
        .ghost(index, label: index == offset && !label.isEmpty ? label : nil)
        .listRowBackground(Palette.panel)
    }
  }
}

struct GhostSections: View {
  let label: String
  var rows = [2, 4]

  var body: some View {
    ForEach(rows.indices, id: \.self) { section in
      let offset = rows.prefix(section).reduce(0, +)

      Section {
        GhostRows(label: section == 0 ? label : "", count: rows[section], offset: offset)
      } header: {
        GhostTitle(section: section, wave: offset)
      }
    }
  }
}

struct GhostCardSections: View {
  let label: String
  let rows: [Int]

  var body: some View {
    ForEach(rows.indices, id: \.self) { section in
      let offset = rows.prefix(section).reduce(0, +)

      GhostTitle(section: section, wave: offset).cardTitle()

      SwipeCard(inset: 16) {
        ForEach(offset..<offset + rows[section], id: \.self) { index in
          GhostLines(index: index).ghostRow(index, label: label).cardRowSurface()
        }
      }
    }
  }
}

private struct GhostTitle: View {
  let section: Int
  let wave: Int

  var body: some View {
    Text(GhostSamples.line(section + 2)).lineLimit(1).frame(maxWidth: 120, alignment: .leading).ghost(wave)
  }
}

private struct GhostLines: View {
  let index: Int

  var body: some View {
    VStack(alignment: .leading, spacing: 3) {
      Text(GhostSamples.line(index)).lineLimit(1)
      Text(GhostSamples.line(index + 3)).font(.caption).lineLimit(1)
    }
  }
}

// oxlint-disable-next-line visor/comments -- SwiftUI may run a TextRenderer off the main thread
// SwiftUI can draw text off the main thread, where the theme store can't be read, so the color comes in.
private struct Bones: TextRenderer {
  let color: Color

  func draw(layout: Text.Layout, in context: inout GraphicsContext) {
    for line in layout {
      let bounds = line.typographicBounds.rect
      let height = (bounds.height * 0.55).rounded()
      let bone = CGRect(x: bounds.minX, y: bounds.midY - height / 2, width: bounds.width, height: height)

      context.fill(Capsule().path(in: bone), with: .color(color))
    }
  }
}

private struct Ghost: ViewModifier {
  let wave: Int
  let label: String?
  @Environment(\.accessibilityReduceMotion) private var still
  @Environment(\.windowVisibility) private var window
  @State private var shown = false
  @State private var bright = false

  func body(content: Content) -> some View {
    content
      .textRenderer(Bones(color: Palette.border))
      .saturation(0)
      .opacity(still || bright ? 1 : 0.45)
      .opacity(shown ? 1 : 0)
      .allowsHitTesting(false)
      .accessibilityElement(children: .ignore)
      .accessibilityLabel(label ?? "")
      .accessibilityHidden(label == nil)
      .onAppear {
        withAnimation(.easeOut(duration: 0.26).delay(0.15)) { shown = true }
      }
      .onChange(of: !still && window.visible, initial: true) { _, breathing in
        if breathing {
          withAnimation(.easeInOut(duration: 0.8).repeatForever().delay(Double(wave) * 0.11)) { bright = true }
        } else {
          bright = false
        }
      }
  }
}
