import SwiftUI

extension View {
  /// Draws this view as a loading placeholder, as the web's skeletons do: the screen's own rows and
  /// cards with sample content redacted into bones, breathing in a wave down the screen. `wave` is its
  /// place in that wave. It shows after a beat, so a quick load never flashes, holds still with Reduce
  /// Motion, and takes no taps. VoiceOver reads only `label`, so give it to one ghost on a screen:
  /// what's around that one crossfades to what loaded as it goes.
  func ghost(_ wave: Int = 0, label: String? = nil) -> some View {
    modifier(Ghost(wave: wave, label: label))
  }

  func ghostRow(_ index: Int, label: String) -> some View {
    ghost(index, label: index == 0 ? label : nil)
  }
}

extension View {
  /// For a view that opens with a ghost where another ghost already was, so its own starts out shown.
  func followsGhost() -> some View { environment(\.followsGhost, true) }
}

extension EnvironmentValues {
  @Entry fileprivate var followsGhost = false
}

struct AvatarBone: View {
  let size: CGFloat

  var body: some View {
    RoundedRectangle(cornerRadius: size * 0.24, style: .continuous).fill(Palette.border)
      .frame(width: size, height: size)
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

struct GhostTitle: View {
  let section: Int
  let wave: Int

  var body: some View {
    Text(GhostSamples.line(section + 2)).lineLimit(1).frame(maxWidth: 120, alignment: .leading).ghost(wave)
  }
}

struct GhostLines: View {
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
  static let wait = 0.15

  let wave: Int
  let label: String?
  @Environment(\.accessibilityReduceMotion) private var still
  @Environment(\.windowVisibility) private var window
  @Environment(\.followsGhost) private var follows
  @State private var shown = false
  @State private var bright = false

  func body(content: Content) -> some View {
    content
      .textRenderer(Bones(color: Palette.border))
      .saturation(0)
      .opacity(still || bright ? 1 : 0.45)
      .opacity(shown || follows ? 1 : 0)
      .allowsHitTesting(false)
      .accessibilityElement(children: .ignore)
      .accessibilityLabel(label ?? "")
      .accessibilityHidden(label == nil)
      .background { if label != nil, !still { GhostLeaving() } }
      .onAppear {
        withAnimation(.easeOut(duration: still ? 0 : 0.26).delay(Self.wait)) { shown = true }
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

// oxlint-disable-next-line visor/comments -- SwiftUI animates List rows in and out by sliding them
/// Crossfades from a ghost to what loaded in its place. SwiftUI's own animation would slide a list's rows, so Core
/// Animation fades what the ghost sat in from what it last drew to what it draws now, however the two are laid out.
#if os(macOS)
  private struct GhostLeaving: NSViewRepresentable {
    func makeNSView(context: Context) -> Marker { Marker() }

    func updateNSView(_ marker: Marker, context: Context) {}

    final class Marker: NSView {
      private var came = 0.0
      private var around: [NSView] = []

      override func hitTest(_ point: NSPoint) -> NSView? { nil }

      override func viewWillMove(toWindow next: NSWindow?) {
        super.viewWillMove(toWindow: next)

        guard next == nil else {
          came = CACurrentMediaTime()
          return
        }

        around = visibleRect.isEmpty ? [] : Array(sequence(first: self as NSView, next: \.superview))
      }

      override func viewDidMoveToWindow() {
        super.viewDidMoveToWindow()

        guard window == nil else { return }

        let left = around.first { $0.window != nil }

        around = []
        (left as? NSScrollView ?? left?.enclosingScrollView ?? left)?.layer?.crossfade(since: came)
      }
    }
  }
#else
  private struct GhostLeaving: UIViewRepresentable {
    func makeUIView(context: Context) -> Marker { Marker() }

    func updateUIView(_ marker: Marker, context: Context) {}

    final class Marker: UIView {
      private var came = 0.0
      private var around: [UIView] = []

      override func point(inside point: CGPoint, with event: UIEvent?) -> Bool { false }

      override func willMove(toWindow next: UIWindow?) {
        super.willMove(toWindow: next)

        guard next == nil else {
          came = CACurrentMediaTime()
          return
        }

        let seen = window.map { $0.bounds.intersects(convert(bounds, to: $0)) } ?? false

        around = seen ? Array(sequence(first: self as UIView, next: \.superview)) : []
      }

      override func didMoveToWindow() {
        super.didMoveToWindow()

        guard window == nil else { return }

        let left = around.first { $0.window != nil }

        around = []
        (left.flatMap { sequence(first: $0, next: \.superview).first { $0 is UIScrollView } } ?? left)?
          .layer.crossfade(since: came)
      }
    }
  }
#endif

extension CALayer {
  /// Nothing to fade from when the ghost left before its wait was over, and a fade already running takes in the change.
  fileprivate func crossfade(since came: Double) {
    guard CACurrentMediaTime() - came > Ghost.wait, animation(forKey: kCATransition) == nil else { return }

    let fade = CATransition()

    fade.type = .fade
    fade.duration = Motion.crossfadeDuration
    fade.timingFunction = CAMediaTimingFunction(name: .easeInEaseOut)
    add(fade, forKey: kCATransition)
  }
}
