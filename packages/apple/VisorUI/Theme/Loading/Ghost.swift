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
  func followsGhost(_ follows: Bool = true) -> some View { environment(\.followsGhost, follows) }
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

struct GhostSection {
  let title: String?
  let rows: [GhostRow]

  init(_ title: String, _ rows: [GhostRow]) {
    self.title = title
    self.rows = rows
  }

  init(_ rows: [GhostRow]) {
    title = nil
    self.rows = rows
  }
}

enum GhostRow {
  case text
  case value(String)
  case toggle(String)
  case button(String)
  case item
  case itemToggle
  case step
  case meter
  case area(CGFloat)
}

struct GhostRows: View {
  let label: String
  var count = 4
  var row = GhostRow.text

  var body: some View {
    ForEach(0..<count, id: \.self) { GhostRowView(row: row, index: $0, label: $0 == 0 ? label : nil) }
  }
}

struct GhostSections: View {
  let label: String
  let sections: [GhostSection]

  var body: some View {
    ForEach(sections.indices, id: \.self) { place in
      let section = sections[place]
      let offset = sections.prefix(place).reduce(0) { $0 + $1.rows.count }

      Section {
        ForEach(section.rows.indices, id: \.self) { row in
          GhostRowView(row: section.rows[row], index: offset + row, label: offset + row == 0 ? label : nil)
        }
      } header: {
        if let title = section.title { Text(title).ghost(offset) }
      }
    }
  }
}

private struct GhostRowView: View {
  let row: GhostRow
  let index: Int
  let label: String?

  #if os(macOS)
    private static let toggle = CGSize(width: 40, height: 24)
    private static let button = CGSize(width: 104, height: ControlHeight.regular)
    private static let mark: CGFloat = 32
  #else
    private static let toggle = CGSize(width: 51, height: 31)
    private static let button = CGSize(width: 76, height: 20)
    private static let mark: CGFloat = 28
  #endif

  var body: some View {
    content
      .lineLimit(1)
      .frame(maxWidth: .infinity, alignment: .leading)
      .ghost(index, label: label)
      .listRowBackground(Palette.panel)
  }

  @ViewBuilder private var content: some View {
    switch row {
    case .text: GhostLines(index: index)
    case .value(let title): LabeledContent(title) { Text(GhostSamples.line(index).prefix(16)) }
    case .toggle(let title): LabeledContent(title) { bone(Self.toggle) }
    case .button(let title): LabeledContent(title) { bone(Self.button) }
    case .item:
      HStack(spacing: 12) {
        AvatarBone(size: Self.mark)
        GhostLines(index: index)
        Spacer(minLength: 24)
        bone(CGSize(width: Self.button.width, height: 20))
      }
    case .itemToggle:
      HStack {
        GhostLines(index: index)
        Spacer(minLength: 24)
        bone(Self.toggle)
      }
    case .step:
      HStack(spacing: 10) {
        bone(CGSize(width: 16, height: 16))
        Text(GhostSamples.line(index))
        Spacer(minLength: 24)
        Text("12s").font(.caption)
      }
    case .meter:
      VStack(spacing: 8) {
        LabeledContent(String(GhostSamples.line(index).prefix(14))) { Text("42%") }
        bone(CGSize(width: CGFloat.infinity, height: 6))
      }
    case .area(let height): RoundedRectangle(cornerRadius: 12).fill(Palette.border.opacity(0.5)).frame(height: height)
    }
  }

  private func bone(_ size: CGSize) -> some View {
    Capsule().fill(Palette.border).frame(maxWidth: size.width).frame(height: size.height)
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

// oxlint-disable-next-line visor/comments -- SwiftUI may run a TextRenderer off the main thread, where the theme store can't be read, so the color comes in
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
  private static let breath = 0.8
  private static let wait = Duration.milliseconds(110)

  let wave: Int
  let label: String?
  @Environment(\.self) private var environment
  @Environment(\.accessibilityReduceMotion) private var still
  @Environment(\.windowVisibility) private var window
  @Environment(\.followsGhost) private var follows
  @State private var shown = false
  @State private var bright = false

  func body(content: Content) -> some View {
    content
      .textRenderer(Bones(color: Palette.border))
      .saturation(0)
      .colorMultiply(Palette.border.hue(in: environment))
      .opacity(still || bright ? 1 : 0.45)
      .opacity(shown || follows ? 1 : 0)
      .allowsHitTesting(false)
      .accessibilityElement(children: .ignore)
      .accessibilityLabel(label ?? "")
      .accessibilityHidden(label == nil)
      .background { if label != nil, !still { GhostLeaving(shown: shown || follows ? 1 : 0) } }
      // oxlint-disable-next-line visor/comments -- a List drops animations started as its row appears, so both start a turn later
      .task {
        withAnimation(.easeOut(duration: still ? 0 : 0.26).delay(0.15)) { shown = true }
      }
      .task(id: !still && window.visible) {
        bright = false

        guard !still, window.visible else { return }

        // oxlint-disable-next-line visor/comments -- SwiftUI never ends a repeatForever whose view left a lazy stack, so each breath is an animation of its own
        var next = SuspendingClock.now + Self.wait * wave

        while (try? await Task.sleep(until: next, clock: .suspending)) != nil {
          withAnimation(.easeInOut(duration: Self.breath)) { bright.toggle() }
          next += .seconds(Self.breath)
        }
      }
  }
}

#if os(macOS)
  private typealias NativeView = NSView
  private typealias NativeScroll = NSScrollView
  private typealias NativeRepresentable = NSViewRepresentable
#else
  private typealias NativeView = UIView
  private typealias NativeScroll = UIScrollView
  private typealias NativeRepresentable = UIViewRepresentable
#endif

// oxlint-disable-next-line visor/comments -- SwiftUI's animation would slide a List's rows, so Core Animation fades from what the ghost's place last drew to what it draws now
private struct GhostLeaving: View, Animatable {
  var shown: Double
  @State private var marker = GhostMarker()

  var animatableData: Double {
    get { shown }
    set { shown = newValue }
  }

  var body: some View {
    // oxlint-disable-next-line visor/comments -- a List hides a removed row and keeps its views in the window, so the marker hears of it from here
    Placed(marker: marker, shown: shown).onDisappear { marker.leave() }
  }

  private struct Placed: NativeRepresentable {
    let marker: GhostMarker
    let shown: Double

    #if os(macOS)
      func makeNSView(context: Context) -> GhostMarker { marker }
      func updateNSView(_ marker: GhostMarker, context: Context) { marker.shown = shown }
    #else
      func makeUIView(context: Context) -> GhostMarker { marker }
      func updateUIView(_ marker: GhostMarker, context: Context) { marker.shown = shown }
    #endif
  }
}

private final class GhostMarker: NativeView {
  var shown = 0.0
  private var seen = false
  private var around = NSPointerArray.weakObjects()

  #if os(macOS)
    private var onScreen: Bool { !visibleRect.isEmpty }

    override func hitTest(_ point: NSPoint) -> NSView? { nil }

    override func viewWillMove(toWindow next: NSWindow?) {
      super.viewWillMove(toWindow: next)

      if next == nil { seen = onScreen }
    }

    override func viewDidMoveToWindow() {
      super.viewDidMoveToWindow()
      moved()
    }
  #else
    private var onScreen: Bool { window.map { $0.bounds.intersects(convert(bounds, to: $0)) } ?? false }

    override func point(inside point: CGPoint, with event: UIEvent?) -> Bool { false }

    override func willMove(toWindow next: UIWindow?) {
      super.willMove(toWindow: next)

      if next == nil { seen = onScreen }
    }

    override func didMoveToWindow() {
      super.didMoveToWindow()
      moved()
    }
  #endif

  private func moved() {
    guard window != nil else { return leave() }

    around = .weakObjects()

    for view in sequence(first: self as NativeView, next: \.superview) {
      around.addPointer(Unmanaged.passUnretained(view).toOpaque())
    }
  }

  func leave() {
    if window != nil { seen = onScreen }

    let left = around.allObjects.compactMap { $0 as? NativeView }.first { $0.window != nil }

    guard seen, let left else { return }

    let page: NativeView = sequence(first: left, next: \.superview).first { $0 is NativeScroll } ?? left
    let layer: CALayer? = page.layer

    layer?.crossfade(from: shown, for: Motion.crossfadeDuration)
  }
}

extension Color {
  fileprivate func hue(in environment: EnvironmentValues) -> Color {
    let own = resolve(in: environment)
    let most = max(own.red, own.green, own.blue)

    guard most > 0 else { return .white }

    return Color(
      .sRGB, red: Double(own.red / most), green: Double(own.green / most), blue: Double(own.blue / most))
  }
}

extension CALayer {
  func crossfade(from shown: Double = 1, for duration: TimeInterval) {
    guard shown > 0, animation(forKey: kCATransition) == nil else { return }

    let fade = CATransition()

    fade.type = .fade
    fade.duration = duration * shown
    fade.timingFunction = CAMediaTimingFunction(name: .easeInEaseOut)
    add(fade, forKey: kCATransition)
  }
}
