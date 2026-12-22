import SwiftUI

#if os(macOS)
  extension View {
    func controlGlass(in shape: some Shape, tint: Color? = nil, interactive: Bool = true) -> some View {
      modifier(ControlGlass(shape: shape, tint: tint, paper: nil, interactive: interactive))
    }

    func paperGlass(_ paper: Color, in shape: some Shape) -> some View {
      modifier(ControlGlass(shape: shape, tint: nil, paper: paper, interactive: true))
    }
  }

  private struct ControlGlass<S: Shape>: ViewModifier {
    let shape: S
    let tint: Color?
    let paper: Color?
    let interactive: Bool
    @Environment(\.accessibilityReduceTransparency) private var plain
    @Environment(\.glassDepth) private var depth
    @Environment(\.onGlass) private var onGlass
    @Environment(\.colorScheme) private var scheme

    func body(content: Content) -> some View {
      let level = GlassLook.shared.level.drawn(plain: plain)
      let nested = level != .solid && (onGlass || depth > 0)
      let edged = level == .solid || scheme == .light && !nested && tint == nil

      content
        .environment(\.glassDepth, depth + 1)
        // oxlint-disable-next-line visor/comments -- macOS greys tinted glass in an inactive window
        // Tinted glass greys out in a window that isn't key, so a tint is also painted under it to keep a main action
        // the accent.
        .background(
          tint ?? (level == .solid ? GlassLevel.solid(depth: depth) : nested ? Palette.text.opacity(0.08) : .clear),
          in: shape
        )
        .background(paper?.opacity(level.wash) ?? .clear, in: shape)
        .overlay { if edged { shape.stroke(GlassLevel.edge(scheme)).allowsHitTesting(false) } }
        // oxlint-disable-next-line visor/comments -- Liquid Glass over Liquid Glass turns milky
        // Glass on glass turns milky, so a control in a glass panel is a plain fill.
        .glassEffect(nested ? .identity : level.control(tint: tint, interactive: interactive), in: shape)
    }
  }

  extension EnvironmentValues {
    @Entry var onGlass = false
  }

  extension Palette {
    static var borderStrong: Color { border.mix(with: text, by: 0.1) }
  }

  enum WindowLayer {
    static var sidebar: Color { Palette.bg.mix(with: Palette.text, by: 0.045) }
    static var card: Color { Palette.bg.mix(with: Palette.panel, by: 0.92) }
  }
#else
  extension View {
    func controlGlass(in shape: some Shape, tint: Color? = nil, interactive: Bool = true) -> some View {
      modifier(ControlGlass(shape: shape, tint: tint, interactive: interactive))
    }
  }

  private struct ControlGlass<S: Shape>: ViewModifier {
    let shape: S
    let tint: Color?
    let interactive: Bool
    @Environment(\.accessibilityReduceTransparency) private var plain
    @Environment(\.glassDepth) private var depth
    @Environment(\.colorScheme) private var scheme

    func body(content: Content) -> some View {
      let level = GlassLook.shared.level.drawn(plain: plain)

      content
        .environment(\.glassDepth, depth + 1)
        .background {
          if level == .solid {
            shape.fill(GlassLevel.solid(depth: depth)).overlay { shape.fill(tint ?? .clear) }
          }
        }
        .glassEffect(level.control(tint: tint, interactive: interactive), in: shape)
        .overlay { if level == .solid { shape.stroke(GlassLevel.edge(scheme)).allowsHitTesting(false) } }
    }
  }
#endif
