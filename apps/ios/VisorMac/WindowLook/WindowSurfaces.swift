import AppKit
import SwiftUI

extension View {
  func windowBackdrop() -> some View {
    containerBackground(for: .window) { WindowBackdrop() }
      .toolbarBackgroundVisibility(.hidden, for: .windowToolbar)
  }

  // oxlint-disable-next-line visor/comments -- NavigationStack keeps the page below drawn
  /// A stack keeps the page below drawn.
  func pageBackdrop() -> some View {
    background { WindowBackdrop().ignoresSafeArea() }
  }

  func controlGlass(in shape: some Shape, tint: Color? = nil) -> some View {
    modifier(ControlGlass(shape: shape, tint: tint))
  }

  func glassPanel(radius: CGFloat, tint: Double) -> some View {
    modifier(GlassPanel(radius: radius, tint: tint))
  }
}

private struct GlassPanel: ViewModifier {
  let radius: CGFloat
  let tint: Double
  @Environment(\.accessibilityReduceTransparency) private var plain

  func body(content: Content) -> some View {
    let shape = RoundedRectangle(cornerRadius: radius, style: .continuous)
    let level = plain ? .solid : WindowLook.shared.glass

    content
      .background(Palette.panel.opacity(level == .solid ? 1 : tint), in: shape)
      .glassEffect(level == .clear ? .clear : level == .solid ? .identity : .regular, in: shape)
      .overlay { shape.strokeBorder(Palette.text.opacity(0.12)) }
  }
}

extension Palette {
  static var borderStrong: Color { border.mix(with: text, by: 0.1) }
}

enum WindowLayer {
  static var sidebar: Color { Palette.bg.mix(with: Palette.text, by: 0.045) }
  static var card: Color { Palette.bg.mix(with: Palette.panel, by: 0.92) }
}

extension View {
  func windowSurface(_ solid: Color, in shape: some Shape) -> some View {
    modifier(WindowSurface(solid: solid, shape: shape))
  }
}

private struct WindowSurface<S: Shape>: ViewModifier {
  let solid: Color
  let shape: S
  @Environment(\.accessibilityReduceTransparency) private var plain

  func body(content: Content) -> some View {
    content.background(solid.opacity(plain ? 1 : WindowLook.shared.opacity), in: shape)
  }
}

struct WindowBackdrop: View {
  @Environment(\.accessibilityReduceTransparency) private var plain

  var body: some View {
    let opacity = plain ? 1 : WindowLook.shared.opacity

    ZStack {
      if opacity < 1 { BehindWindowBlur() }

      Palette.bg.opacity(opacity)
    }
  }
}

private struct ControlGlass<S: Shape>: ViewModifier {
  let shape: S
  let tint: Color?
  @Environment(\.accessibilityReduceTransparency) private var plain
  @Environment(\.glassDepth) private var depth

  func body(content: Content) -> some View {
    let level = plain ? .solid : WindowLook.shared.glass

    content
      .environment(\.glassDepth, depth + 1)
      // oxlint-disable-next-line visor/comments -- macOS greys tinted glass in an inactive window
      // Tinted glass greys out in a window that isn't key, so a tint is also painted under it to keep a main action
      // the accent.
      .background(tint ?? (level == .solid ? solid : .clear), in: shape)
      .overlay { if level == .solid { shape.stroke(Palette.text.opacity(0.08)).allowsHitTesting(false) } }
      .glassEffect(glass(level), in: shape)
  }

  // oxlint-disable-next-line visor/comments -- Liquid Glass on glass renders lighter
  /// Glass on glass reads lighter by itself.
  private var solid: Color {
    switch depth {
    case 0: Palette.panel
    case 1: Palette.panelLight
    default: Palette.panelLight.mix(with: Palette.text, by: 0.06)
    }
  }

  private func glass(_ level: GlassLevel) -> Glass {
    switch level {
    case .clear: Glass.clear.tint(tint ?? Palette.panel.opacity(0.2)).interactive()
    case .regular: (tint.map { Glass.regular.tint($0) } ?? Palette.glass).interactive()
    case .solid: .identity
    }
  }
}

extension EnvironmentValues {
  @Entry var glassDepth = 0
}

private struct BehindWindowBlur: NSViewRepresentable {
  func makeNSView(context: Context) -> NSVisualEffectView {
    let view = NSVisualEffectView()

    view.blendingMode = .behindWindow
    view.material = .underWindowBackground
    view.state = .active

    return view
  }

  func updateNSView(_ view: NSVisualEffectView, context: Context) {}
}
